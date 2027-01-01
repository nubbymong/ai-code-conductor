// What Claude Code's start on this computer does before its program runs (SessionProvider.localLaunch.prepare): the
// account it runs on, the wait for a sign-in being renewed, the project check and its folders, the account's home in
// its variables, Ask Conductor's Git limit and the variables its session reads. The PTY manager holds and starts.
import * as os from 'os'
import * as path from 'path'
import { logWarn } from '../../debug-logger'
import { checkDeployedScript } from '../../script-folders'
import { assertAccountActive } from '../../account-profiles'
import { accountHomeEnv, assertGatedDirectory, logAccountStart, projectCheckHold, refreshHold, setStartFolders, startSettings } from '../../start-preparation'
import { pickerCandidateDirs } from '../../resume-picker-worktrees'
import { resumeUnlessFresh } from '../../fresh-conversation'
import { expandResumeTargetCwd, isHomeOrAncestor } from '../../path-utils'
import { designatedWorktreeDir } from '../../canvas/canvas-worktree'
import { foldFlatSpawn } from '../spawn-part'
import { windowsPathFolderIsFullyQualified } from '../windows-path-names'
import type { LocalLaunchCore, LocalLaunchPreparation, LocalLaunchRequest, LocalLaunchShellOptions, SessionProvider } from '../types'

/** What a session naming an account that is no longer set up here is told (no id, no path): it starts nothing rather
 *  than run on another one. */
export const REMOVED_ACCOUNT_REFUSAL = 'This session\'s Claude account is no longer set up here. Choose an account for it and start it again.'

export function prepareClaudeStart(request: LocalLaunchRequest, core: LocalLaunchCore): LocalLaunchPreparation {
  const { sessionId, provider, resolvedCwd, cols, rows } = request
  const options = request.options as LocalLaunchShellOptions | undefined
  const { settings, hostColorScheme } = startSettings()
  // Classic copy and paste defaults on.
  const classicTerminalCopyPaste = settings?.classicTerminalCopyPaste !== false
  // Clickable question options (CC >= 2.1.195) default OFF.
  const clickableQuestions = settings?.clickableQuestions === true
  // Background tasks/agents disabled by default so a stray Ctrl+B / bg can't strand a session.
  const disableBackgroundTasks = settings?.disableBackgroundTasks !== false
  // Review R-3: as Codex's local launch, an opening question is honoured only on a launch made as Ask Conductor or as the Logs
  // page's Start from this (startFrom); pty:spawn drops it first from any other, and on any other it is ignored, with a fixed sentence.
  const askPrompt = options?.isAsk === true || options?.startFrom === true ? options?.askPrompt : undefined
  if (options?.askPrompt && options?.isAsk !== true && options?.startFrom !== true) logWarn(`[pty-manager] Claude ${sessionId}: an opening question on a launch that is not Ask Conductor's is ignored`)
  // The session's flat fields are folded into the shared part and Claude Code's own part (foldFlatSpawn).
  const { cmd, args, env: spawnEnv } = provider.buildSpawnCommand(foldFlatSpawn(provider.spawnPart, {
    sessionId, cwd: options?.cwd, cols, rows,
    legacyVersion: options?.legacyVersion, effortLevel: options?.effortLevel, disableAutoMemory: options?.disableAutoMemory,
    model: options?.model, useResumePicker: options?.useResumePicker, agentsConfig: options?.agentsConfig,
    classicTerminalCopyPaste, clickableQuestions, disableBackgroundTasks,
    hostColorScheme, askPrompt,
  }))
  const named = options?.profileId
  const account = startAccount(sessionId, named, core)
  const renewal = refreshHold(account, options?.refreshAwaited)
  if (renewal) return renewal
  // Ask Conductor: git stops at the help folder's parent, for the session, the picker it may run, and the picker list
  // its launch is checked for (askGitCeiling). A session that is not Ask's is unchanged.
  const askCeiling = options?.isAsk === true ? askGitCeiling(resolvedCwd, os.platform()) : undefined
  if (account && options?.projectGate === undefined) {
    // The resume target's folder is gated with the configured one: an exact resume relaunches the CLI there, and the
    // resume decision itself cannot run twice across a hold, so the target is only looked at here. The resume list's
    // candidates join the set the same way (pickerCandidateDirs).
    const pickerEnv = askCeiling ? askGitEnvironment(process.env, askCeiling, os.platform()) : process.env
    return projectCheckHold(account, gateDirs(sessionId, resolvedCwd, options, core),
      options?.useResumePicker ? () => pickerCandidateDirs(resolvedCwd, pickerEnv) : null)
  }
  // Every session runs the installed Claude Code (`resolveProgram`): a version pinned in an older release is not used
  // (2.1.1-beta.3), so the preflight checks the floor against the installed CLI, as for any launch.
  const { home, env: finalSpawnEnv, recordUnverifiedDirectory } = accountHomeEnv({ sessionId, account, env: spawnEnv, options, cwd: resolvedCwd })
  // Ask Conductor's git environment (askGitEnvironment): its ceiling, in one spelling, and none of the variables that
  // name a repository.
  if (askCeiling) {
    const askEnv = askGitEnvironment(finalSpawnEnv, askCeiling, os.platform())
    for (const k of Object.keys(finalSpawnEnv)) if (!(k in askEnv)) delete finalSpawnEnv[k]
    finalSpawnEnv.GIT_CEILING_DIRECTORIES = askCeiling
  }
  // Session isolation + Agent Canvas (ADR-016): the app DESIGNATES where this session's guard worktree lives --
  // `<worktree base>/<session-short>`, derived from the CONFIGURED project directory and the app's own session id,
  // never from anything the agent writes -- tells the guard through CCC_SESSION_WORKTREE, and (once the project itself
  // is registered as a served root) designates the same path as a pending canvas root, so a mockup the agent writes
  // into its own worktree is renderable by htmlPath. Null when the project is not a primary git checkout (the guard has
  // nothing to anchor to there either).
  const designatedWorktree = !isHomeOrAncestor(resolvedCwd) ? designatedWorktreeDir(resolvedCwd, sessionId) : null
  setStartFolders(finalSpawnEnv, options?.projectGateDirs, designatedWorktree)
  // The account identity is captured once, after the program starts, from this account (never re-read).
  logAccountStart(sessionId, named, account, options?.shellOnly, home)
  return {
    kind: 'ready',
    account,
    designatedWorktree,
    prepared: {
      spawnCmd: cmd, spawnArgs: args, finalSpawnEnv, resolvedProfileId: account, designatedWorktree, askCeiling, recordUnverifiedDirectory,
      resolveProgram: (legacyVersion) => startProgram(provider, legacyVersion),
      getResumePickerPath: (forResumeList) => resumePickerPath(core, forResumeList),
      assertGatedDirectory,
      askGitEnvironment,
    },
  }
}

/** The account a session runs on: the one it names, or not at all -- never another in its place; with none named, the
 *  primary account's profile, so a session never runs on the bare global home. */
function startAccount(sessionId: string, named: string | undefined, core: LocalLaunchCore): string | undefined {
  if (named && core.accountSetUpHere(named)) {
    assertAccountActive(named, sessionId)
    return named
  }
  if (named) {
    // A held start writes this sentence to the terminal; a direct one refuses pty:spawn.
    logWarn(`[profiles] session ${sessionId}: the account it names is not set up here (folder missing, or not an account id); the session is not started`)
    throw new Error(REMOVED_ACCOUNT_REFUSAL)
  }
  return core.primaryAccountSetUpHere()
}

/**
 * The directories a managed start of `sessionId` may end up running in, for the project gate: the configured one, plus
 * -- for a session with a resume target -- the target's own directory, which the exact resume relaunches the CLI in.
 * The target is only PEEKED here (the start consumes it later, once), and its cwd is expanded exactly as
 * `resolveResumeLaunch` will expand it, so the gate and the launch spell the same directory.
 */
function gateDirs(sessionId: string, resolvedCwd: string, options: LocalLaunchShellOptions | undefined, core: LocalLaunchCore): string[] {
  const dirs = [resolvedCwd]
  const target = resumeUnlessFresh(options, options?.resume ?? core.resumeTargetOf(sessionId)) // a new conversation gates no target folder
  if (!target?.cwd) return dirs
  const resumeCwd = expandResumeTargetCwd(target.cwd, os.homedir())
  if (resumeCwd !== resolvedCwd) dirs.push(resumeCwd)
  return dirs
}

/**
 * Where git stops for an Ask Conductor launch: the help folder's parent, so
 * git looks for a repository in the help folder itself and in no folder above
 * it, wherever the resources folder sits (GIT_CEILING_DIRECTORIES). The
 * session and the resume picker it runs inherit it, and so does the picker
 * list the launch is checked for. GIT_CEILING_DIRECTORIES is a list (`;` on
 * Windows, `:` elsewhere), so a help folder that is not absolute, or whose
 * parent (the resources folder) holds that separator or a control character,
 * cannot be bounded: the launch is refused, saying what to change, in the
 * same sentences an Ask launch on the other provider gives.
 */
export function askGitCeiling(helpFolder: string, platform: NodeJS.Platform): string {
  const win32 = platform === 'win32'
  if (!(win32 ? windowsPathFolderIsFullyQualified(helpFolder) : helpFolder.startsWith('/'))) {
    throw new Error('Cannot start Ask Conductor on Claude Code: its help folder is not an absolute path.')
  }
  const parent = (win32 ? path.win32 : path.posix).dirname(helpFolder)
  const separator = win32 ? ';' : ':'
  if (parent.includes(separator)) {
    throw new Error(`Cannot start Ask Conductor on Claude Code: the resources folder's path holds a '${separator}', which git reads as a list of folders: choose a resources folder whose path has none.`)
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(parent)) {
    throw new Error('Cannot start Ask Conductor on Claude Code: the resources folder\'s path holds a control character: choose a resources folder whose path has none.')
  }
  return parent
}

/** What an Ask Conductor launch's git must not inherit: the variables that
 *  name a repository whatever folder git starts in, and any other spelling of
 *  the ceiling. */
const ASK_GIT_DROPPED: readonly string[] = ['GIT_CEILING_DIRECTORIES', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']

/** `env` as an Ask Conductor launch's git sees it: none of the variables that
 *  name a repository (every spelling on Windows, where names are
 *  case-insensitive; the exact name elsewhere), so git finds a repository
 *  only from where it starts, and GIT_CEILING_DIRECTORIES = `ceiling` in one
 *  spelling. `env` itself is not changed. */
export function askGitEnvironment(env: NodeJS.ProcessEnv, ceiling: string, platform: NodeJS.Platform): NodeJS.ProcessEnv {
  const win32 = platform === 'win32'
  const out: NodeJS.ProcessEnv = {}
  for (const k of Object.keys(env)) if (!ASK_GIT_DROPPED.some((n) => (win32 ? k.toUpperCase() === n : k === n))) out[k] = env[k]
  out.GIT_CEILING_DIRECTORIES = ceiling
  return out
}

/** The installed Claude Code the start runs (the provider's resolveBinary, which never answers null: one that did would
 *  be a defect, said here rather than passed on as a missing command). */
function startProgram(provider: SessionProvider, legacyVersion?: { enabled: boolean; version: string }): { cmd: string; args: string[] } {
  const resolved = provider.resolveBinary(legacyVersion)
  if (!resolved) throw new Error('the Claude provider resolved no executable')
  return resolved
}

/**
 * The path to the resume-picker.js script, deployed to ResourcesDirectory/scripts/ by
 * deployClaudeResumePickerScript(). Taken only when a launch may run it (script-folders.ts checkDeployedScript): a plain
 * file with one name (isPlainScriptFile), in a scripts folder made this user's alone in this run. Anything else there (a
 * directory, a link or a hard link, whatever left it there, a deploy that failed included; or a folder that is not this
 * user's alone) is refused, and Claude Code starts directly, as when the picker is not deployed, never running that
 * object. Asked on every local launch; the refusal is said, in one warning, only for a launch that asked for the resume
 * list (`forResumeList`).
 */
function resumePickerPath(core: LocalLaunchCore, forResumeList: boolean): string | null {
  try {
    const scriptPath = path.join(core.resourcesDirectory(), 'scripts', 'resume-picker.js')
    const check = checkDeployedScript(scriptPath)
    if (check.ok) return scriptPath
    if (forResumeList && !check.absent) logWarn(`[pty-manager] ${check.why}; the resume list is skipped and Claude Code starts directly`)
  } catch { /* resources dir may not be configured yet */ }
  return null
}
