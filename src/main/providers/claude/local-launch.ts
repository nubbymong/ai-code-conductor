import type * as pty from 'node-pty'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { logError, logInfo, logWarn } from '../../debug-logger'
import { readConfig } from '../../config-manager'
import { conductorToolsMasterOn } from '../../conductor-tools-switch'
import { ensureCanvasPlugin } from '../../canvas/canvas-plugin'
import { getGateway } from '../../hooks'
import { injectHooks } from '../../hooks/session-hooks-writer'
import { peekClaudeCliVersion } from '../../claude-cli-version'
import { sessionLaunchedWithoutAppStatusLine, writeLocalSessionMcpConfig, writeLocalSessionSettings } from '../../hooks/per-session-settings'
import { takeKey } from '../../sessions/session-directory'
import { resumableTarget } from '../../restart-resume-target'
import { resumeUnlessFresh } from '../../fresh-conversation'
import { ensureCompanionDir, nodeFsCompanionDeps } from '../../logging/companion-dir'
import { claudeProjectDirName } from '../../logging/transcript-discovery'
import { AGENTS_ENV, LEFT_OUT_ENV, agentsEnvValue, agentsRef, askPromptEnvValue, fitOpeningText, leftOutValue, startsAsExe } from '../../terminal-launch-line'
import { SESSION_NAME_ENV, launchSessionName, sessionNameEnvValue } from '../../session-name-launch'
import { isHomeOrAncestor } from '../../path-utils'
import { describePathForLog } from '../../../shared/safe-text'
import { sendStartNote } from '../../start-notes'
import { OPENING_TEXT_NOT_SENT_NOTE } from '../../../shared/opening-text-note'
import type { LocalLaunchCore, LocalLaunchRequest, LocalLaunchShellOptions, LocalLaunchStarted, ProviderLocalLaunch } from '../types'
import { claudeAgentsObject, claudeLaunchProgram, modelFlag, pickerNodeFor, quoteArgForShell, recoverOrphanResumeLaunch, resolveConfiguredFolderResume, resolveResumeLaunch, resumeNotFoundWord, type PickerAnswer, type ResolveResumeLaunchDeps } from './launch-command'
import { claudeDirectStart, claudeShellLine, claudeShellLineTextRoom, claudeStartWay } from './direct-launch'
import { CLAUDE_SETTINGS, claudeAuthorityEnvVariables } from './managed-launch'
import { carryServersAtStart } from './carried-servers'
import { prepareClaudeStart } from './prepare'
import { getPrimaryProfileId } from '../../account-profiles'

/** The id of the harness this start belongs to: a launch that names another provider is not resumed here. */
const OWN_ID = 'claude'

export function startClaudeLocalLaunch(localLaunch: LocalLaunchRequest, core: LocalLaunchCore): LocalLaunchStarted {
  const request = localLaunch.prepared
  if (!request) throw new Error('Claude Code starts in the shell the PTY manager prepared for it.')
  const { win, sessionId, resolvedCwd, cols, rows, provider } = localLaunch
  // The manager's own options, passed once: the shared request types the part every start reads, this start the rest.
  const options = localLaunch.options as LocalLaunchShellOptions | undefined
  const { spawnCmd, spawnArgs, finalSpawnEnv, resolvedProfileId, designatedWorktree, askCeiling, recordUnverifiedDirectory } = request
  let ptyProcess: pty.IPty
  let claudeLaunchedAt = 0
  let effectiveLaunchCwd = resolvedCwd
  let resumeUuidForBind: string | null = null
  let typedLine: string | undefined
  const { spawnAgentPty, noteGatewayToken, dropGatewayToken, askLaunchFolderHolds, noteAgentRunFolder } = core
  const { releaseRunFiles, releaseRunToken, removeFailedLaunchFiles, resumeTargetTaken, resourcesDirectory } = core
  const { resolveProgram, getResumePickerPath, assertGatedDirectory, askGitEnvironment } = request
  let localStarted: pty.IPty | undefined
  // Launch Claude Code interactive mode.
  // Spawn a shell first, explicitly cd to the project directory, then run claude.
  // We must cd explicitly because:
  //   1. PowerShell profiles can change the working directory before our command runs
  //   2. WinPTY may not always propagate cwd correctly
  //   3. Spawning claude.cmd directly via pty.spawn fails to propagate cwd on Windows
  // Without the explicit cd, conversations get stored under the wrong project hash
  // and won't appear when the user tries to /resume.
  const { cmd } = resolveProgram(options?.legacyVersion)

  // T8b (bug #5): EXACT-CONVERSATION RESUME.
  //
  // `claude --resume <uuid>` is cwd-SCOPED: it only resolves a conversation
  // from the LAUNCH cwd's mangled ~/.claude/projects/<mangled> folder, and
  // needs both <uuid>.jsonl AND a same-name companion dir there. The CLI only
  // creates that companion dir LAZILY (first subagent/workflow), so a
  // direct-work conversation lacks one — CCC therefore ENSURES it on demand
  // (see below) rather than requiring it. The default resume-picker /
  // newest-in-folder behaviour can also pick a STALE conversation when the
  // live one ran under a DIFFERENT cwd (e.g. a git worktree). So we must do
  // BOTH: pass --resume <uuid> AND override the launch cwd to the directory
  // the conversation actually ran in (read out of the JSONL — the mangled
  // folder name is lossy and not reversible).
  //
  // Effective target precedence (all fail-open):
  //   options.resume          (app-relaunch: persisted on the restored session)
  //   resumeTargetTaken       (in-session Restart / Switch-account: self-captured)
  //
  // The whole override is gated by the pure resolveResumeLaunch() helper:
  // transcript file present AND the RAW target cwd is a real directory
  // (stat'd directly — NOT via the homedir-fallback resolveCwd). A missing
  // companion dir is NO LONGER a gate — the helper creates it best-effort so
  // a direct-work conversation stays resumable. ANY OTHER miss → drop resume
  // entirely and fall back to existing behaviour. We never launch --resume
  // from os.homedir() (a deleted worktree therefore falls back, it does not
  // silently retarget home).
  let resumeUuid: string | undefined = undefined
  let claudeCwd = resolvedCwd
  // Set when a conversation was asked for and found nowhere: this start opens a new one. Whether the tab is told is decided once the launch line is built (below).
  let resumeTargetDropped = false
  // Precedence: the app-relaunch persisted target, else the self-captured one (consumed
  // unconditionally, never for a later spawn of this id); a new conversation (#533) resumes neither.
  const persistedTarget = options?.resume
  const selfCapturedTarget = resumeTargetTaken(sessionId)
  const effectiveTarget = resumableTarget(sessionId, resumeUnlessFresh(options, persistedTarget ?? selfCapturedTarget)) // never a conversation another live tab is on
  if (effectiveTarget && (options?.provider ?? OWN_ID) === OWN_ID) {
    // FIX 1 + FIX 2: the cwd/path existence gate lives in the pure, tested
    // resolveResumeLaunch() helper. It stats the RAW captured cwd directly
    // (no homedir-fallback resolver), so a DELETED worktree → null → fall
    // back to picker/direct. We never launch --resume from os.homedir().
    const resumeReads: ResolveResumeLaunchDeps = {
      existsSync: fs.existsSync,
      statSync: (p) => fs.statSync(p),
      homedir: os.homedir,
      // P3.16a round 2 (Q1): the folder Claude Code names (its real path,
      // on Windows too since fixer 3, F6; past 200 characters, cut with
      // the folder's hash).
      mangleCwdToProjectDir: (cwd) => claudeProjectDirName(cwd),
      projectsRoot: path.join(os.homedir(), '.claude', 'projects'),
      // Best-effort: ensure a direct-work conversation (no subagent/workflow,
      // hence no companion dir from the CLI) is resumable. Never throws.
      ensureCompanionDir: (projectDir, uuid) => { ensureCompanionDir(projectDir, uuid, nodeFsCompanionDeps) },
    }
    const launch = resolveResumeLaunch(effectiveTarget, resumeReads)
    // Tried only when the exact check found nothing; before the deleted-worktree recovery.
    const own = launch ? null : resolveConfiguredFolderResume(effectiveTarget, options?.cwd, resumeReads)
    if (launch) {
      resumeUuid = launch.resumeUuid
      claudeCwd = launch.claudeCwd
      // FIX 4: propagate the override to function scope so the subsequent
      // runStart/registerRun stamp + scan the folder Claude actually ran in.
      effectiveLaunchCwd = claudeCwd
      // Part A: capture the resume uuid at function scope so the registerRun
      // site can bind the exact transcript IMMEDIATELY (deterministic
      // resume-bind), independent of the hooks/statusline/heuristic race.
      resumeUuidForBind = launch.resumeUuid
      logInfo(`[pty] T8b exact resume for ${sessionId}: uuid=${resumeUuid} cwd=${describePathForLog(claudeCwd)} (was ${describePathForLog(resolvedCwd)})`)
    } else if (own) {
      // The exact gate built the transcript's path from the first folder the
      // transcript records, and Claude Code keeps a transcript under the
      // folder the session was LAUNCHED in, which that one can be a subfolder
      // of. The transcript is under the tab's own configured folder: resume
      // it there. The recorded folder is transcript content, never a folder
      // to start in, so it is not searched upward (the launch folder also
      // decides what the canvas serves), and nothing is moved or copied.
      resumeUuid = own.resumeUuid
      claudeCwd = own.claudeCwd
      effectiveLaunchCwd = claudeCwd
      resumeUuidForBind = own.resumeUuid
      logInfo(`[pty] T8b configured-folder resume for ${sessionId}: uuid=${resumeUuid} cwd=${describePathForLog(claudeCwd)} (not resumable in the folder its transcript names, ${describePathForLog(effectiveTarget.cwd)})`)
    } else {
      // #535: the exact gate failed. When the ONLY reason is a deleted
      // worktree cwd, the conversation transcript still exists under the
      // worktree's mangled project folder — relocate it into the surviving
      // configured cwd's folder and resume there rather than opening fresh.
      const recovered = recoverOrphanResumeLaunch(effectiveTarget, resolvedCwd, {
        existsSync: fs.existsSync,
        statSync: (p) => fs.statSync(p),
        mkdirp: (dir) => { fs.mkdirSync(dir, { recursive: true }) },
        renameFile: (src, dst) => { fs.renameSync(src, dst) },
        copyFile: (src, dst) => { fs.copyFileSync(src, dst) },
        removeFile: (p) => { fs.rmSync(p, { force: true }) },
        pid: () => process.pid,
        warn: (msg) => { logWarn(msg) },
        homedir: os.homedir,
        mangleCwdToProjectDir: (cwd) => claudeProjectDirName(cwd),
        projectsRoot: path.join(os.homedir(), '.claude', 'projects'),
        isHomeOrAncestor,
        ensureCompanionDir: (projectDir, uuid) => { ensureCompanionDir(projectDir, uuid, nodeFsCompanionDeps) },
      })
      if (recovered) {
        resumeUuid = recovered.resumeUuid
        claudeCwd = recovered.claudeCwd
        effectiveLaunchCwd = claudeCwd
        resumeUuidForBind = recovered.resumeUuid
        logInfo(`[pty] T8b ORPHAN-RECOVERED resume for ${sessionId}: uuid=${resumeUuid} relocated to cwd=${describePathForLog(claudeCwd)} (dead worktree was ${describePathForLog(effectiveTarget.cwd)})`)
      } else {
        logInfo(`[pty] T8b resume target dropped for ${sessionId} (fail-open existence check; no orphan recovery) — uuid=${effectiveTarget.uuid} cwd=${describePathForLog(effectiveTarget.cwd)}`)
        resumeTargetDropped = true
      }
    }
  }

  // P4.3 review RASK-1: an Ask launch runs in the help folder just
  // rebuilt; a conversation that ran in another folder is not resumed
  // (claude --resume finds a conversation only from its own folder).
  // Checked for every resume, the same spelling included (PR 4 final VM
  // run): the folder holds by its real path, as the second harness's local launch does.
  if (options?.isAsk === true && (resumeUuid !== undefined || claudeCwd !== resolvedCwd)) {
    if (resumeUuid !== undefined && !askLaunchFolderHolds(claudeCwd, resolvedCwd)) {
      logInfo(`[pty] Ask ${sessionId}: its conversation ran in another folder; started afresh in the help folder`)
      resumeUuid = undefined
      resumeUuidForBind = null
    }
    claudeCwd = resolvedCwd
    effectiveLaunchCwd = resolvedCwd
  }

  // The directory the CLI will actually run in, after the resume decision.
  assertGatedDirectory(options, claudeCwd, 'resume directory', recordUnverifiedDirectory)
  // Asked once: the launch line below starts the picker exactly when this
  // spawn's agent templates were written for it.
  const pickerScript = getResumePickerPath(!!options?.useResumePicker)
  // Read the app settings ONCE for this spawn: the way it starts, and the
  // settings, MCP and canvas-plugin blocks below, all key off them, and
  // reading fresh per spawn is what lets a Settings toggle apply to the
  // next session without an app restart.
  const appSettings = readConfig<{ disableClaudeWorkflows?: boolean; statusLineEnabled?: boolean; startClaudeInPowerShell?: boolean }>('settings')
  // #556: on Windows a native claude.exe starts directly, with no PowerShell under the tab (direct-launch.ts).
  const startWay = claudeStartWay({ platform: os.platform(), claudeBin: cmd, startInPowerShell: appSettings?.startClaudeInPowerShell === true, sessionId })
  // #513: a resume-list launch says if its script was ready (if not, the direct line runs); never its path.
  logInfo(`[pty-manager] Launching Claude ${startWay.direct ? 'directly in PTY:' : `via shell in PTY: ${spawnCmd} ->`} ${cmd} cwd=${describePathForLog(claudeCwd)} (resumePicker=${!!options?.useResumePicker}${options?.useResumePicker ? `, pickerScript=${pickerScript ? 'ready' : 'not ready'}` : ''}, resume=${resumeUuid ?? 'none'})`)
  // What the resume list asks of this computer (the node that runs it), asked ONCE for this start and as if the list were
  // asked for: the program the agent templates are written for, the line or direct start below, and the word a tab whose
  // conversation is nowhere is told all read this one answer, so they cannot disagree. A launch that neither asks for the
  // list nor lost its conversation asks nothing, as before. A restored tab does not ask for the list, yet its toast's Pick
  // one would, so it is judged by the same question as a restarted one.
  const listAsked = !!options?.useResumePicker
  const listAnswer: PickerAnswer | undefined = listAsked || resumeTargetDropped
    ? pickerNodeFor({ useResumePicker: true, pickerScript, resumeUuid, platform: os.platform(), direct: startWay.direct })
    : undefined
  // This session's agent templates, as the one object keyed by name that
  // Claude Code's --agents takes; a set it would not take is refused here,
  // before anything starts (claudeAgentsObject). Windows: they ride the
  // session's environment, written for the program the launch line starts
  // (agentsEnvValue), and the line names the variable only, so Claude Code
  // gets the JSON whole. Elsewhere they stay on the line (agentsFlag
  // below), single-quoted for the sh family. A direct start (#556): one argument.
  const agentTemplates = options?.agentsConfig && options.agentsConfig.length > 0 ? claudeAgentsObject(options.agentsConfig) : null
  if (agentTemplates && os.platform() === 'win32' && !startWay.direct) {
    finalSpawnEnv[AGENTS_ENV] = agentsEnvValue(agentTemplates, claudeLaunchProgram({
      claudeBin: cmd, useResumePicker: listAsked, pickerScript, resumeUuid, pickerAnswer: listAnswer,
    }))
  }
  // 2.1.3-beta.34 (lane NS): the tab's name, handed to Claude Code at every
  // start (a fresh one, a Restart, a resume, a carried conversation, an
  // account switch), never typed into a running session
  // (session-name-launch.ts). A direct start (#556): its own argument. A
  // line typed into the shell: only a reference to the session's
  // variable, set here before the shell starts.
  const sessionName = launchSessionName(options)
  if (sessionName !== null && !startWay.direct) {
    const nameValue = sessionNameEnvValue(sessionName, os.platform() === 'win32', cmd)
    if (nameValue !== null) finalSpawnEnv[SESSION_NAME_ENV] = nameValue
  }
  // The opening text, written for the Claude Code this launch starts: the shell's environment was built before it was looked up.
  const openingText = options?.isAsk === true || options?.startFrom === true ? options.askPrompt : undefined
  if (openingText && finalSpawnEnv.CCC_ASK_PROMPT !== undefined) finalSpawnEnv.CCC_ASK_PROMPT = askPromptEnvValue(openingText, os.platform() === 'win32', cmd)

  // Switch account: the MCP servers the new account does not have go with it, before its Claude Code reads them (carried-servers.ts).
  if (resolvedProfileId) carryServersAtStart(sessionId, provider.id, resolvedProfileId, claudeCwd, logInfo)

  const startClaudePty = (file: string, args: string | string[], env: Record<string, string>): pty.IPty => {
    claudeLaunchedAt = Date.now()
    const started = spawnAgentPty({ sessionId, kind: 'claude' }, file, args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: claudeCwd,
      env,
      useConpty: true
    })
    localStarted = started
    request.started(started)
    // ADR-009 round 1 (PR 4): where this run works, until it has ended.
    noteAgentRunFolder(started, sessionId, claudeCwd)
    // 2.1.3-beta.19 section 2: its bindings, by Claude Code's lifecycle object.
    provider.lifecycle?.bind({ sessionId, resolvedProfileId, claudeCwd, resolvedCwd, designatedWorktree }, core)
    return started
  }
  // An opening text on a line cmd.exe reads (Claude Code is not an .exe; a resume and the resume list carry none) is cut to
  // the room the rest of that line leaves, which is known once the options are built; the shell holds the text from its start.
  const fitsText = os.platform() === 'win32' && !startWay.direct && !startsAsExe(cmd) && !listAsked && !resumeUuid && finalSpawnEnv.CCC_ASK_PROMPT !== undefined
  // The one account fact of this start, asked here once for the three places below that differ by account: whether it
  // runs on an account the person added. This computer's own account (the primary, named by the tab or taken because it
  // names none) keeps the person's own settings file and shell files as they stand, as Claude Code has them outside the
  // app. Where the account list does not read there is no primary to name, so every account is an added one.
  const addedAccount = resolvedProfileId !== undefined && resolvedProfileId !== getPrimaryProfileId()
  // On an added account, a shell's own files run after this environment is made, so the typed line clears what decides
  // who signs in (leftOutValue); a direct start leaves the profile's such names out instead (claudeDirectStart).
  const leftOut = addedAccount && !startWay.direct ? leftOutValue(claudeAuthorityEnvVariables(), Object.keys(finalSpawnEnv), os.platform()) : null
  if (leftOut !== null) finalSpawnEnv[LEFT_OUT_ENV] = leftOut
  // The shell now, its line typed below, as before; a direct start (#556) and a start whose text is cut once its options are built.
  const shellPty = startWay.direct || fitsText ? null : startClaudePty(spawnCmd, spawnArgs, finalSpawnEnv)

  // Explicitly cd to the project directory, then launch Claude.
  // The cd is critical — it ensures Claude sees the correct project directory
  // regardless of PowerShell profile scripts or PTY cwd propagation issues.
  // The command string + cwd escaping is built by the pure
  // buildClaudeLaunchCommand() helper (claudeShellLine below); it uses `claudeCwd` (the
  // resume-target override when active, else resolvedCwd).

  // Build extra CLI flags (--effort, --settings). The tab's name is not
  // one of them: it goes on as `--name` through the variable set above
  // (or as its own argument on a direct start), never as text on this
  // line. Claude Code takes it at its start (2.1.332: its prompt box's
  // border and its terminal title, capture runs 48125486280 and
  // 48139820044); the v1.3.2 split was the line's quoting, not the option.
  let extraFlags = ''
  if (options?.effortLevel) {
    extraFlags += ` --effort ${options.effortLevel}`
  }
  // MUST be quoted (#144): 1M-context ids contain brackets (`opus[1m]`),
  // which zsh treats as a glob class and aborts the whole launch line.
  // modelFlag builds the entire flag so this site cannot interpolate the
  // raw value by accident. (--effort / --permission-mode need no quoting:
  // their IPC guards — a `^[a-zA-Z0-9_-]+$` charset and a fixed enum —
  // exclude every glob and shell metacharacter.)
  const mFlag = modelFlag(options?.model, os.platform() === 'win32')
  if (mFlag) extraFlags += ` ${mFlag}`
  // Per-config permission mode. 'default'/'' => no flag (Claude's own default).
  if (options?.permissionMode && options.permissionMode !== 'default') {
    extraFlags += ` --permission-mode ${options.permissionMode}`
  }
  // The user's extra CLI args are placed LAST, after the app's own options
  // (below, after --plugin-dir).

  // What this run is given that can report a move to another conversation, read from what was written for it: the
  // Hooks Gateway's hooks in its settings file, or the app's status line there; only where the file is passed.
  let hooksGiven = false
  let reportsMoves = false

  // P7.7.2: seed a per-session settings file for hooks/statusLine
  // overrides. P7.7.3: also seed a per-session MCP config file
  // (--mcp-config), because claude.exe ignores mcpServers in --settings
  // and reads it ONLY from --mcp-config or ~/.claude.json (appSettings: read once, above).
  // Built-in tools master (onboarding p6 / Settings): also gates the
  // canvas workflow plugin + pre-allowed canvas tools — without the
  // conductor MCP entry there is nothing for either to talk to. Read
  // through the one checked read: off while the settings cannot be read
  // (conductor-tools-switch.ts).
  const conductorOn = conductorToolsMasterOn()
  try {
    // v1.5.12: thread the CCC AppSettings.disableClaudeWorkflows flag
    // through so Claude Code's dynamic-workflow feature can be killed
    // at the per-session level without the user hand-editing
    // ~/.claude/settings.json.
    const disableWorkflows = !!appSettings?.disableClaudeWorkflows
    // Master status-line switch (onboarding p4 / Settings -> Status line):
    // absent means ON (pre-upgrade configs). Off = no resourcesDir, so the
    // per-session clone gets no statusLine key and Claude runs without the
    // bundled script. Sessions already running keep theirs until restarted.
    const statusLineOn = appSettings?.statusLineEnabled !== false
    const sesPath = takeKey(sessionId, 'launchFiles', () => writeLocalSessionSettings(sessionId, {
      disableWorkflows,
      resourcesDir: statusLineOn ? resourcesDirectory() : undefined,
      // SEC-BATCH FLAG (2026-08-14): pre-allow CCC's own canvas tools so
      // the render->review loop doesn't stall in approval prompts (the VM
      // transcript lost 11 minutes to one). Additive allow only — a user
      // deny still wins under Claude's permission semantics.
      allowCanvasTools: conductorOn,
      // An added account: the user's part is what that account's copy takes (session-settings.ts).
      accountSettings: addedAccount ? CLAUDE_SETTINGS : undefined,
    }), () => releaseRunFiles(sessionId))
    // injectHooks rewrites the per-session settings file to point Claude's
    // hook events at our local gateway, which drives the session attention
    // pulse, statusline ingest, and conversation logging. Skipped only when
    // the gateway is down (port-bind failure, etc.) so Claude still spawns
    // cleanly.
    const gw = getGateway()
    const gwStatus = gw?.status()
    if (gw && gwStatus?.listening && gwStatus.port) {
      try {
        const secret = takeKey(sessionId, 'gatewayToken', () => gw.registerSession(sessionId), () => releaseRunToken(sessionId))
        // P3.10 round 1 (B1): this token is a Claude launch's.
        noteGatewayToken(sessionId, false)
        hooksGiven = injectHooks({ sessionId, settingsPath: sesPath, port: gwStatus.port, secret, cwd: claudeCwd, claudeVersion: peekClaudeCliVersion() })
      } catch (err) {
        logError(`[pty] Failed to inject hooks for ${sessionId}: ${(err as Error)?.message ?? err}`)
      }
    }
    // Only pass --settings if the file was actually written. The per-session
    // writers fail closed now (no insecure fallback), so a transient write
    // failure can leave no file -- and claude exits 1 on a missing --settings
    // path. Omit the flag instead so the session still launches on defaults.
    if (fs.existsSync(sesPath)) {
      extraFlags += ` --settings ${quoteArgForShell(sesPath, os.platform() === 'win32')}`
      reportsMoves = hooksGiven || !sessionLaunchedWithoutAppStatusLine(sessionId)
    } else {
      logWarn(`[pty] per-session settings not written for ${sessionId}; launching without --settings`)
    }
  } catch (err) {
    logError(`[pty] Failed to seed per-session settings for ${sessionId}: ${(err as Error)?.message ?? err}`)
  }
  try {
    const mcpCfgPath = writeLocalSessionMcpConfig(sessionId, conductorOn)
    // Only pass --mcp-config if the file exists: the writer fails closed, and
    // claude exits 1 on a missing --mcp-config path. Omit it on a write
    // failure so the session still launches (without built-in conductor tools).
    if (fs.existsSync(mcpCfgPath)) {
      extraFlags += ` --mcp-config ${quoteArgForShell(mcpCfgPath, os.platform() === 'win32')}`
    } else {
      logWarn(`[pty] per-session MCP config not written for ${sessionId}; launching without --mcp-config`)
    }
  } catch (err) {
    logError(`[pty] Failed to seed per-session MCP config for ${sessionId}: ${(err as Error)?.message ?? err}`)
  }

  // Agent Canvas workflow plugin (P6 seed): the skill that drives the
  // render->review loop so the user never has to know a tool name.
  // Session-scoped via --plugin-dir (nothing written to ~/.claude).
  // Every session runs the installed Claude Code (a version pinned in an
  // older release is not used, 2.1.1-beta.3), so a config that still
  // carries a pin gets the flag too, as any other does.
  if (conductorOn) {
    try {
      // existsSync for the same reason --settings and --mcp-config check:
      // a flag pointing at a missing path is at best ignored and at worst
      // exits the CLI, and this one is appended to every session.
      const pluginDir = ensureCanvasPlugin()
      if (pluginDir && fs.existsSync(pluginDir)) {
        extraFlags += ` --plugin-dir ${quoteArgForShell(pluginDir, os.platform() === 'win32')}`
      }
    } catch (err) {
      logWarn(`[pty] canvas plugin unavailable for ${sessionId}: ${(err as Error)?.message ?? err}`)
    }
  }

  // Advanced escape hatch: extra CLI args (IPC-charset-guarded, no shell
  // metacharacters, CCC-managed flags rejected at the IPC seam), placed by
  // the launch builder AFTER every option of the app's own (--settings,
  // --mcp-config, --plugin-dir): an option among them that takes a value
  // can never take one of the app's options as that value, and one left
  // without a value makes Claude Code stop and say so. On Windows each word
  // is single-quoted there, so PowerShell hands each one to Claude Code as
  // written (claudeUserArgsOnLine). An Ask Conductor launch carries none:
  // its `-- <question>` stays the last thing on the line.
  let userArgs: string | undefined
  if (options?.extraArgs && options.extraArgs.trim()) {
    if (options?.isAsk === true) logWarn(`[pty] ${sessionId}: an Ask Conductor launch carries no extra CLI arguments; they were not placed`)
    else userArgs = options.extraArgs.trim()
  }

  // The agent templates: on Windows by reference to the variable set before
  // the spawn, read off the env this spawn actually got (as askPrompt
  // below), so the line names the variable exactly when it is set.
  const agentsFromEnv = os.platform() === 'win32' && finalSpawnEnv[AGENTS_ENV] !== undefined
  let agentsFlag = ''
  if (agentsFromEnv) {
    logInfo(`[pty] Agents for ${sessionId}: --agents ${agentsRef()} (${finalSpawnEnv[AGENTS_ENV].length} characters in the session environment)`)
  } else if (agentTemplates && !startWay.direct) {
    const agentsJson = JSON.stringify(agentTemplates)
    // Through the shared helper. Agent templates are free text a user
    // types (and JSON from the resources dir), so a curly apostrophe in a
    // description is ORDINARY PROSE — it broke launches by accident long
    // before anyone crafted one deliberately. The old hand-inlined
    // doubling escaped U+0027 only, and this value is concatenated
    // straight into the same launch line the quoting fix hardened.
    agentsFlag = ` --agents ${quoteArgForShell(agentsJson, os.platform() === 'win32')}`
    logInfo(`[pty] Agents for ${sessionId}: ${agentTemplates.length} given on the command line (${agentsFlag.length} characters)`)
  }

  // The launch (direct-launch.ts). #556, a direct start: Claude Code
  // itself, once its options are built, with nothing typed and so nothing
  // held (the end of spawnPty releases the input hold). Otherwise the line
  // typed into the shell. A refusal before a process started takes back what
  // this launch set up for it, as the manager's catch does once one has.
  const tell = (word: string): void => { sendStartNote(win, sessionId, word) }
  let textNotSent = false
  try {
    if (startWay.direct) {
      const direct = claudeDirectStart({
        way: startWay, env: finalSpawnEnv, claudeBin: cmd, extraFlags, userArgs, agents: agentTemplates, name: sessionName, sessionId,
        useResumePicker: listAsked, pickerScript, pickerAnswer: listAnswer, resumeUuid,
        askGit: askCeiling ? (env) => askGitEnvironment(env, askCeiling, os.platform()) : null,
        // On an added account, the profile does not set what decides who signs in.
        leftOut: addedAccount ? claudeAuthorityEnvVariables() : [],
      })
      ptyProcess = startClaudePty(direct.file, direct.args, direct.env)
    } else {
      const line = {
        platform: os.platform(), cwd: claudeCwd, claudeBin: cmd, extraFlags, agentsFlag, agentsFromEnv, env: finalSpawnEnv,
        userArgs, useResumePicker: listAsked, pickerScript, pickerAnswer: listAnswer, resumeUuid, sessionId,
      }
      if (fitsText) {
        const text = finalSpawnEnv.CCC_ASK_PROMPT
        const fitted = fitOpeningText(text, claudeShellLineTextRoom(line))
        if (fitted === null) { delete finalSpawnEnv.CCC_ASK_PROMPT; textNotSent = true } else finalSpawnEnv.CCC_ASK_PROMPT = fitted
        if (fitted !== text) logWarn(`[pty] ${sessionId}: the command line has room for ${fitted?.length ?? 0} of the opening text's ${text.length} characters`)
      }
      // The 300 ms wait and its guard (the run still the registered one) are the manager's: it holds the run.
      typedLine = claudeShellLine(line)
      ptyProcess = shellPty ?? startClaudePty(spawnCmd, spawnArgs, finalSpawnEnv)
    }
  } catch (err) {
    if (!localStarted) { dropGatewayToken(sessionId); removeFailedLaunchFiles(sessionId) }
    throw err
  }
  if (textNotSent) tell(OPENING_TEXT_NOT_SENT_NOTE)
  // A conversation nowhere starts a new one, and the tab says so in its toast, unless the resume list is what starts. One of
  // two fixed words, from the one answer the line was built from (resumeNotFoundWord), the same for a restored tab and a
  // restarted one: the list can start here (the toast offers Pick one), or it cannot (its script is not deployed, or on
  // Windows there is no node.exe to run it: the toast has no action, as the press could only start another empty
  // conversation). macOS and Linux: the session's shell finds node itself and says so in the terminal when it cannot.
  const notFound = resumeTargetDropped && listAnswer ? resumeNotFoundWord({ asked: listAsked, answer: listAnswer }) : null
  if (notFound) tell(notFound)
  return { ptyProcess, launchedAt: claudeLaunchedAt, launchCwd: effectiveLaunchCwd, conversation: resumeUuidForBind, reportsMoves, typedLine }
}

/** Claude Code's local launch group (SessionProvider.localLaunch). */
export const CLAUDE_LOCAL_LAUNCH: ProviderLocalLaunch = Object.freeze({ prepare: prepareClaudeStart, start: startClaudeLocalLaunch, carriesStartFrom: true })
