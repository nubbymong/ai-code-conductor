import { ipcMain, BrowserWindow, app } from 'electron'
import { z } from 'zod'
import { spawnPty, writePty, resizePty, killPty, getSshFlow, endSshRemoteDetailed, endSshRemoteForRestart, probeTmuxLive, holdsCodexLaunchLease, codexLaunchLeaseTaken, beginSpawnPreparation, isSessionWritable, isSessionLiveOrStarting, SSHOptions, SshEndTarget, getKeptCodexConversation, getKeptCodexConversationSource, codexRunEnded, codexConversationHeldElsewhere, endAgentRunsInFolder } from '../pty-manager'
import type { CodexLaunch } from '../pty-manager'
import { closeTab } from '../sessions/close-tab'
import { forgetRemoteHelperTab, machineSystems, noteRestoredRemoteTabs, remoteHelperFlowState, remoteHelperLiveness } from '../remote-helper'
import { handOffAskQuestion, submitCliCommand, submitPrompt, type PromptButtonMode } from '../session-input'
import { ensureHelpWorkspace, helpWorkspaceDir, prepareHelpWorkspaceAhead } from '../help-workspace'
import { startWorkOffThreadOnly } from '../start-off-thread'
import { askModAhead, askModForLaunch } from '../ask-conductor/ask-mod'
import { forgetAskLaunch, markAskLaunch } from '../ask-conductor/ask-sessions'
import { noteAskAppState } from '../ask-conductor/app-state-store'
import { ASK_HELP_FOLDER_FAILED } from '../../shared/ask-conductor-provider'
import { getResourcesDirectory } from './setup-handlers'
import { providerIdSchema } from './provider-id-schema'
import { getAccountsService } from '../provider-accounts'
import { awaitCodexHookFolders } from '../codex-hook-folders'
import { getGateway } from '../hooks'
import { providerLaunchRefusal } from '../provider-launch-gate'
import { localSignInProvider } from '../local-sign-in-tab'
import { claimConfigLaunch, settleConfigLaunch, discardConfigLaunch, noteConfigLaunchPreparation, type ConfigLaunchTicket } from '../launch-one-at-a-time'
import { isPartnerPtyId, isHerePartnerOverSsh, PARTNER_HERE_ONLY_MESSAGE } from '../../shared/multi-spawn-rule'
import type { AccountLease, AccountsService } from '../providers/core'
import { providerCapability, tryGetProvider, tryGetProviderPackage } from '../providers/core'
import type { ConversationCarryNotice } from '../../shared/providers'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import { forgetCanvasMarkers } from '../canvas/canvas-marker-delivery'
import { logUserInput, isDebugModeEnabled } from '../debug-capture'
import { logInfo } from '../debug-logger'
import { isValidLegacyVersion } from '../../shared/legacy-version'
import { loadCredential } from '../credential-store'
import { readConfig } from '../config-manager'
import { collectCommandSecrets } from '../command-secrets'
import { bindSshToSavedConfig, argSecretAllowed, findSavedConfig } from '../spawn-credential-binding'
import { logWarn } from '../debug-logger'
import { IPC, ptyReplayAtHolderSizeChannel } from '../../shared/ipc-channels'
import { setHeldLinkNotice, setHeldTerminalLostNotice, setReplayAtHolderSizeNotice, type HandReconnect } from '../session-helper/helper-pty'
import { keptForItsTab, keptTabClosed, keptTabShown, keptTabsComingBack, keptTabsRestored } from '../sessions/kept-launches'
import { getPtyIntegrityMonitor } from '../services/pty-integrity-monitor'
import type { PtyIntegrityReport } from '../../shared/service-health'
import type { SshRuntime, DetachedRemoteLiveness, HostPingResult, DetachedRemote, SshEndRemoteResult, SubmitTextResult, PromptButtonResult } from '../../shared/types'
import { detachedDestinationAgrees, type SshDestinationSource } from '../../shared/detached-destination'
import { remoteFolderRefusal, usualPathUserNameProblem } from '../../shared/remote-names'
import { resolveRemoteOs, withResolvedRemoteOs, type MachineSystem } from '../../shared/remote-os'
import { readDetachedRemotesRegistry } from '../session-state'
import { pingHost } from '../host-ping'
import { noteSessionSpawnForCanvas } from '../canvas/canvas-session-link'
import { codexSessionGuidance } from '../canvas/codex-guidance'
import { appWindowSender } from './trusted-sender'
import { getRegistry } from '../model-registry-service'
import { codexEffortRuns } from '../../shared/model-registry'
import {
  sanitizeRestoredSpawnOptions,
  PERMISSION_MODES,
  EXTRA_ARGS_MAX,
  EXTRA_ARGS_CHARSET_RE,
  extraArgsBaseProblem,
  claudeExtraArgsProblem,
  codexExtraArgsProblem,
  CODEX_MODEL_MAX,
  CODEX_MODEL_RE,
  CODEX_EFFORTS,
  CODEX_PRESETS,
} from '../sanitize-restored-spawn-options'
import { claudeLaunchHostOf, LEFT_OUT_LEAD } from '../../shared/extra-args-marks'
import { startProfileStepsPending, startProfileStepsSettled } from '../account-profiles'
import { scriptFoldersPending, awaitScriptFolders } from '../script-folders'
import { claudeStartLookupPending, awaitClaudeStartLookup } from '../claude-start-lookup'
import { claudeLaunchWalkPending, awaitClaudeLaunchWalk } from '../claude-launch-walk'
import { profileReadPending, awaitProfileRead } from '../login-env'
import { claudeStartWay } from '../claude-direct-launch'
import { claudeOnWindowsKnown, recentClaudeOnWindows } from '../claude-cli-probe'
import { gsudoAnswerKept, gsudoLookAnswered } from '../gsudo-lookup'
import { launchLookupsArmed } from '../launch-lookups-armed'
import {
  spawnFoldersWantHardeningAhead, hardenSpawnFoldersAhead, SPAWN_FOLDERS_WAIT_MS, startTokenFiles, reserveStartTokenFilesNow, startWithoutTokenFiles, giveBackStartTokenFiles,
  type StartTokenFiles,
} from '../spawn-folders-ahead'
import { startSshProgramLookup } from '../ssh-program'
import { dropResumeAtFreshStart } from '../fresh-conversation'
import { forgetLocalClaudeCarry } from '../sessions/local-journal-carries'
import { noteConfigLaunch } from '../config-accounts'

/** SSH options as received from the renderer (no passwords — only configId) */
interface RendererSSHOptions {
  host: string
  port: number
  username: string
  remotePath: string
  postCommand?: string
  /** #242 tier 5: true when this spawn respawns a session that had
   *  previously reached claude-running -- set by the renderer session
   *  store (Session.sshReachedClaudeRunning, never persisted). Forwarded
   *  verbatim into SSHOptions.reconnect; see its doc comment in
   *  pty-manager.ts for how it's consumed. */
  reconnect?: boolean
  /** SSH tmux enhancement (item 1): "Detachable" toggle. Only `false`
   *  disables the tmux-persistence ladder; undefined/true = ON. */
  detachable?: boolean
  /** SSH tmux enhancement (item 3): remote OS. 'windows' selects the Windows
   *  setup path; 'auto'/'unix'/undefined use POSIX unchanged. */
  remoteOs?: 'auto' | 'unix' | 'windows'
  /** Structured container runtime (item e). Declared so the type matches what
   *  actually crosses the seam — the parse result is discarded, so this field
   *  reaches spawnPty from the raw request on the no-configId branch. Shape and
   *  bounds are enforced by `sshSchema` below. */
  runtime?: SshRuntime
}

// host/username are fused into `${username}@${host}` and handed to ssh as
// argv[0]. ssh parses any argv entry beginning with `-` as an OPTION, so a
// leading dash (e.g. `-oProxyCommand=...`) is an argument-injection primitive.
// The host is charset-gated here -- no leading `-`, no whitespace -- and the
// ssh-args builder re-asserts the same as a sink-side backstop (#265).
// `[^-\s]` first char excludes a leading dash and whitespace; `\S*` keeps
// IPv6 (`[::1]`) and internal `-`.
//
// 2.1.3-beta.30 (lane L7 part 2f; the owner's rule of 6 Dec 2026: any legal
// Windows account name and folder works): the user name takes the shared
// rule (shared/remote-names.ts remoteUserNameProblem), which the session
// helper's gates ask too: a space inside it, an apostrophe and letters outside ASCII are
// taken; a leading dash, white space at either end, a control or invisible
// character and what Windows forbids in a user name are still refused. It
// stays one argv entry wherever it goes (ssh-args.ts, remote-helper/ssh-exec.ts).
// Lane L7 part 2f's fix round (the independent review: this door narrowed
// without saying so): the shared rule is asked for a machine the config names
// Windows (remoteOs, below); for any other, what this door took before the
// lane, widened by white space inside the name (usualPathUserNameProblem), so
// a Linux account such as winbind's `CORP+jdoe` still starts here.
const sshFieldRe = /^[^-\s]\S*$/
const sshSchema = z.object({
  host: z.string().min(1).regex(sshFieldRe, 'host has invalid characters'),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1),
  // Gated at the IPC boundary. 2.1.3-beta.30 (lane L7 part 2g, the
  // orchestrator's decision of 6 Dec 2026: the beta takes no more than the
  // owner's rule needs while the adversarial pass waits for #320): by the
  // shared rule (shared/remote-names.ts remoteFolderProblem, asked with
  // remoteOs below): letters of any script, digits, spaces, an apostrophe
  // and `. _ - ~ /`, and on a machine named Windows `\` and a drive letter
  // with its colon at the start; nothing else, no space at either end, no
  // folder of dots alone. A refusal is one sentence that names the
  // character (remoteFolderRefusal), as the New Session dialog shows it.
  // Each sink still quotes the folder for the shell that reads it, a second
  // layer: the session helper's (remote-helper/session.ts) and the old SSH
  // path's setup line (ssh-shim.ts), whose assertSafeRemotePath throws from
  // inside a setTimeout, which would crash main (adversarial review, #188),
  // so the tab is refused first (remote-helper/index.ts usualPathRefusal).
  remotePath: z.string().min(1),
  postCommand: z.string().optional(),
  reconnect: z.boolean().optional(),
  detachable: z.boolean().optional(),
  remoteOs: z.enum(['auto', 'unix', 'windows']).optional(),
  // Structured container runtime. Declared here because the parse RESULT is
  // discarded (see the spawn handler) -- `options` itself is forwarded to
  // spawnPty, so an undeclared field is not stripped, it is waved through. On
  // the no-configId branch this block therefore reached the container-command
  // composer and the End kill-command builder straight off the IPC request, with
  // its TypeScript types unenforced: a numeric or array `container` made
  // `(runtime.container ?? '').trim()` throw a TypeError, and in endSshRemote
  // that throw sat OUTSIDE the executor's try -- skipping the whole remote
  // cleanup, container and tmux and sidecars alike (adversarial review, ADR-009).
  //
  // Types and bounds only. The container NAME/DIR charsets stay with
  // composeRuntimeCommand so a bad value fails into the session's
  // `runtimeInvalid` latch (which explains itself in the UI) rather than as a
  // raw IPC rejection. `type` IS enumerated here: an unrecognised value must
  // never reach a code path that could read it as "not a container" and launch
  // on the bare host.
  runtime: z.object({
    type: z.enum(['host', 'container']),
    engine: z.enum(['docker', 'podman']).optional(),
    container: z.string().max(255).optional(),
    mode: z.enum(['exec', 'start']).optional(),
    sudo: z.boolean().optional(),
    containerDir: z.string().max(4096).optional(),
    // A two-literal pick, enumerated here for the same reason `type` is: it is
    // interpolated into the composed entry command (rc.15 review R1).
    shell: z.enum(['bash', 'sh']).optional(),
  }).optional(),
}).superRefine((s, ctx) => {
  // 2.1.3-beta.31 (plan step L10.2, planning #543): `remoteOs` here is the
  // resolved one: the spawn handler lays Windows over a copy of the request
  // for this check where the tab's machine was added as a Windows machine
  // (shared/remote-os.ts withResolvedRemoteOs), so a config made in the New
  // Session dialog, which names no Remote OS, gets the Windows rules there.
  const user = usualPathUserNameProblem(s.username, s.remoteOs === 'windows')
  if (user) ctx.addIssue({ code: 'custom', path: ['username'], message: `username has invalid characters: ${user}` })
  const folder = remoteFolderRefusal(s.remotePath, s.remoteOs === 'windows')
  if (folder) ctx.addIssue({ code: 'custom', path: ['remotePath'], message: folder })
}).optional()

/** Spawn-option fields that only MAIN may set -- the deferred re-entry of a
 *  managed spawn (`refreshAwaited`) and the project-settings verdict it carries
 *  (`projectGate`). The Zod schema does not declare them and its parse result
 *  is discarded, so they are removed from the renderer's object BY NAME before
 *  it reaches spawnPty; this list is exported so the test that proves the
 *  strip cannot drift from the strip itself. `codexLaunch` (WP2) is a Codex
 *  session's prepared launch -- its account lease, executable and realm
 *  environment -- built below from the accounts service, never sent. */
export const MAIN_INTERNAL_SPAWN_FIELDS = ['refreshAwaited', 'projectGate', 'projectGateDirs', 'codexLaunch'] as const

/** Owner ids of Codex launch leases: one per spawn, so a respawn's new lease
 *  never shares an owner with the one it replaces. */
let codexLaunchSeq = 0

/** P3.6 (row 22): how long a respawn waits for the session's previous Codex
 *  process to end before it carries the conversation. Past it nothing is
 *  carried: what a process still running writes after the copy would be
 *  lost. */
export const CODEX_CARRY_EXIT_WAIT_MS = 5_000

/** ADR-009 round 1 (PR 4): how long an Ask spawn waits for the runs working
 *  in the help folder to end before it is rebuilt. Past it, with one still
 *  running, the spawn starts nothing (fails closed). */
export const ASK_HELP_RUNS_END_WAIT_MS = 5_000
/** 2.1.3-beta.35 (planning #579): how long an Ask Conductor start waits for
 *  its help folder made ready ahead, off the main thread
 *  (prepareHelpWorkspaceAhead), once the runs in it have ended: as long as a
 *  session start waits for its token files (SPAWN_FOLDERS_WAIT_MS). Past it
 *  the start fails closed, as for any rebuild that could not be made. */
export const ASK_HELP_AHEAD_WAIT_MS = SPAWN_FOLDERS_WAIT_MS

/** `work` awaited for at most `ms` (it runs on past that); no timer is left
 *  behind once it has ended. Never rejects. */
async function waitAtMost(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms)
    ;(timer as { unref?: () => void }).unref?.()
  })
  try {
    await Promise.race([work.then(() => undefined, () => undefined), late])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** P3.6 (ADR-009 round 1, A6): how long a respawn waits for the copy itself.
 *  A copy of the largest rollout takes well under a second on a local disk;
 *  a volume that stops answering must not hold the session's start. Past it
 *  the respawn goes on without the conversation (the failed-carry words),
 *  and the copy stops at its next step, leaving nothing behind. */
export const CODEX_CARRY_TIMEOUT_MS = 60_000

/** The failed-carry words (realm-folders' own for an io-failed copy). */
const CARRY_FAILED_WORDS = "The conversation could not be copied into the other Codex account's folder, so it was not carried over."

/** A respawn's carry: the conversation it was for, and why it did not come
 *  along (`resumed` is settled by the spawn). */
interface RespawnCarry {
  uuid: string
  notice?: Omit<ConversationCarryNotice, 'resumed'>
  /** The launch resumes no kept conversation: it starts a new one. */
  fresh?: boolean
}

/** The words for a conversation whose claim was not certain (P3.6, owner
 *  decision on ADR-009 round 1, B1). */
const UNCERTAIN_WORDS = 'Another session started in the same folder at about the same time, so the app could not be sure which conversation was this one, and did not carry it over.'
/** P3.10: the claim was only inferred, though Codex's hooks run for this
 *  very session (round 1, S4: keyed to the session; its hooks name the
 *  conversation it is on with every event, and did not name this one). True
 *  whatever other tabs of the account chose in Codex's review. */
const UNCONFIRMED_WORDS = 'Codex did not confirm that this session is on this conversation, so the app could not be sure it was this session\'s, and did not carry it over.'

/**
 * P3.6 (row 22; ADR-009 thesis 3): a Codex session respawned on another
 * account (a Switch account restarts it on the new one, as Claude's does)
 * carries the conversation it is on into that account: kill, carry, spawn.
 * The conversation and the account it ran under are main's own record of
 * THIS session (pty-manager's kept conversation), and the destination is the
 * account this very launch was prepared on; nothing the renderer sends names
 * a conversation, a path or another session. The copy waits for the
 * session's previous process to have ended (bounded), so nothing it wrote
 * after the copy is lost. Undefined when there is nothing to carry (no
 * conversation known, or already on that account), and when this spawn is
 * no longer the session's (`current`: closed, swept or superseded, before
 * or during the wait): it starts nothing, and never holds the realms against
 * the spawn that replaced it, which carries for itself. The copy is told the
 * same (it stops at its next step, even once it holds the realms), and it is
 * given CODEX_CARRY_TIMEOUT_MS. A conversation another open session is on
 * is never carried (ADR-009 round 1, B1): copying it would fork it, and
 * bringing a copy of it up to date would put this session's turns into the
 * rollout the other is writing.
 */
async function carryForRespawn(sessionId: string, accountId: string, service: Pick<AccountsService, 'carryConversation'>, current: () => boolean): Promise<RespawnCarry | undefined> {
  // Final once the old run was killed: killPty stops its status line, so
  // nothing claims another conversation for it meanwhile.
  const kept = getKeptCodexConversationSource(sessionId)
  if (!kept || kept.accountId === accountId || !current()) return undefined
  // Its claim could have been another session's (two new sessions in one
  // folder, P3.5's recorded limit until P3.10's exact claim): never carried,
  // and not resumed on the new account either, which starts a new one.
  if (kept.uncertain) {
    logWarn(`[pty] Session ${sessionId}: its conversation's claim was not certain, so it was not carried into the new account; a new one starts there`)
    return { uuid: kept.uuid, fresh: true, notice: { code: 'conversation-uncertain', message: UNCERTAIN_WORDS } }
  }
  // P3.10: Codex's hooks run for this very session (round 1, S4), yet none
  // named the conversation it is kept on: that was only inferred, and could
  // be another writer's.
  if (kept.unconfirmed) {
    logWarn(`[pty] Session ${sessionId}: Codex did not confirm its conversation, so it was not carried into the new account; a new one starts there`)
    return { uuid: kept.uuid, fresh: true, notice: { code: 'conversation-uncertain', message: UNCONFIRMED_WORDS } }
  }
  const ended = await codexRunEnded(sessionId, CODEX_CARRY_EXIT_WAIT_MS)
  if (!current()) return undefined
  if (!ended) {
    logWarn(`[pty] Session ${sessionId}: its previous Codex run had not ended, so its conversation was not carried into the new account`)
    return { uuid: kept.uuid, notice: { code: 'busy', message: "The session's previous run had not ended yet, so its conversation was not carried over." } }
  }
  if (codexConversationHeldElsewhere(sessionId, kept.uuid)) {
    logWarn(`[pty] Session ${sessionId}: another open session is on its conversation, so it was not carried into the new account`)
    // Nor resumed on the new account (ADR-009 round 2, C1): the other
    // session may be on it there, and two sessions would write one rollout.
    return { uuid: kept.uuid, fresh: true, notice: { code: 'in-use', message: 'Another open session is on this conversation, so it was not carried over.' } }
  }
  let expired = false
  const live = (): boolean => !expired && current()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>((resolve) => { timer = setTimeout(() => { expired = true; resolve('late') }, CODEX_CARRY_TIMEOUT_MS) })
  let r: Awaited<ReturnType<AccountsService['carryConversation']>> | null | 'late'
  try {
    r = await Promise.race([service.carryConversation({ accountId }, { uuid: kept.uuid, cwd: kept.cwd, accountId: kept.accountId }, { current: live }).catch(() => null), late])
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (r === 'late') {
    logWarn(`[pty] Session ${sessionId}: its conversation took too long to copy into the new account, so it was not carried`)
    return { uuid: kept.uuid, notice: { code: 'io-failed', message: CARRY_FAILED_WORDS } }
  }
  if (r && r.ok) {
    logInfo(`[pty] Session ${sessionId}: its conversation was carried into the new account (${r.carried})`)
    return { uuid: kept.uuid }
  }
  logWarn(`[pty] Session ${sessionId}: its conversation was not carried into the new account (${r ? r.code : 'internal'})`)
  return { uuid: kept.uuid, notice: r ? { code: r.code, message: r.message } : { code: 'internal', message: 'The conversation could not be carried over.' } }
}

/** WP2: shell-only SSH sessions, by id (spawned as such by pty:spawn), and
 *  those among them whose "Launch Claude" main accepted. pty-manager
 *  registers a shell-only session with no provider, and types `claude` into
 *  it later (after setup and staging, up to minutes), so without this a
 *  switch-off in that window would be accepted with Claude about to start.
 *  An accepted launch counts as Claude in use until the session's PTY is
 *  gone (pruned when counted), it is killed, or the id is spawned again. */
const sshShellSessions = new Set<string>()
const sshClaudeLaunches = new Set<string>()

/** Shell-only SSH sessions whose "Launch Claude" was accepted and whose PTY
 *  is still running: Claude in use there, for the switch-off rule
 *  (provider-in-use.ts). */
export function countSshClaudeLaunches(): number {
  for (const id of sshClaudeLaunches) if (!isSessionWritable(id)) sshClaudeLaunches.delete(id)
  return sshClaudeLaunches.size
}

/** planning #556 (beta.32 lane L3b): the tabs Resume restored (pty:tabsRestored)
 *  whose first start has not been asked for yet. Only such a start is held for
 *  the first reading of the PowerShell profile (holdForProfileRead in
 *  pty:spawn): that reading begins at the app's start, and a tab restored then
 *  asks for its start within a second or two of it. An id leaves at its first
 *  pty:spawn and at pty:kill, so a new tab, a Restart and any later start are
 *  never held for it. At most RESTORED_TABS_KEPT ids, the oldest dropped
 *  first, whatever the renderer sends. */
const restoredTabsNotStarted = new Set<string>()
const RESTORED_TABS_KEPT = 1000

function noteRestoredTabsNotStarted(ids: readonly string[]): void {
  for (const id of ids) {
    restoredTabsNotStarted.delete(id)
    restoredTabsNotStarted.add(id)
  }
  for (const id of restoredTabsNotStarted) {
    if (restoredTabsNotStarted.size <= RESTORED_TABS_KEPT) break
    restoredTabsNotStarted.delete(id)
  }
}

/**
 * planning #556 (beta.32 lane L3b): whether a local Claude Code session start
 * would start directly once the PowerShell profile's reading is in hand, by
 * the launch's own rule (claude-direct-launch.ts claudeStartWay, asked with
 * the reading taken as in hand): the switch "Start in PowerShell" off (the
 * settings, read as the launch reads them), and the Claude Code the launch
 * runs a native claude.exe named by its full path. False for an npm install
 * (claude.cmd, claude.bat) and with the switch on: those go through
 * PowerShell whatever the reading says. Undefined while that Claude Code is
 * not known yet (the start's look for it, or the walk of PATH, has not
 * answered). Asked only while the first reading runs, which is on Windows
 * only (login-env.ts profileReadPending), so the rule is asked for Windows.
 * Walks nothing: it reads the answer the launch reads
 * (claude-cli-probe.ts recentClaudeOnWindows). Never throws: anything that
 * goes wrong is false, and the start is not held.
 */
function claudeStartWouldGoDirect(): boolean | undefined {
  try {
    const startInPowerShell = readConfig<{ startClaudeInPowerShell?: boolean }>('settings')?.startClaudeInPowerShell === true
    if (startInPowerShell) return false
    if (!claudeOnWindowsKnown(process.env)) return undefined
    const claudeBin = recentClaudeOnWindows(process.env)
    if (!claudeBin) return undefined
    return claudeStartWay({ platform: 'win32', claudeBin, startInPowerShell, profile: () => ({ ok: true, reading: null }) }).direct
  } catch {
    return false
  }
}

export const spawnOptionsSchema = z.object({
  cwd: z.string().optional(),
  cols: z.number().int().positive().optional(),
  rows: z.number().int().positive().optional(),
  ssh: sshSchema,
  shellOnly: z.boolean().optional(),
  // 2.1.3-beta.6: a Terminal only tab or a partner terminal (TerminalView), the
  // only shell the session helper may carry when its setting is on. A sign-in
  // tab, an install or update command tab and the first-run install terminal
  // leave it out, so they always start straight under the app. It only chooses
  // between two ways of starting the same local shell.
  plainTerminal: z.boolean().optional(),
  // Terminal-only launcher: a command the USER authored, typed into their own
  // shell on their own machine — running it IS the feature, so a charset guard
  // would be the wrong control (it is not a privilege boundary being crossed).
  // Bounds are defence-in-depth against an oversized payload. The secret VALUE
  // never appears here: only `hasSecretArg` crosses the IPC seam, and main
  // resolves the value from the OS keychain (see the spawn handler).
  terminalOptions: z.object({
    command: z.string().max(4096).optional(),
    args: z.string().max(4096).optional(),
    hasSecretArg: z.boolean().optional(),
    elevated: z.boolean().optional(),
    // The transient install/update tab (commandTerminal.ts) asks for NONE of
    // the command-button secrets: they are left out of the environment its
    // install script inherits. That keeps them out of the script's way; it is
    // not a boundary against a script running as the same user. A renderer
    // can only ask for fewer secrets with it, never more, so honouring what it
    // sends is safe. On Windows the mark also keeps a shell-only tab's program
    // lookup to the folders PATH names in full; that too can only narrow what
    // the tab finds, so honouring it as sent is still safe.
    noCommandSecrets: z.boolean().optional(),
  }).optional(),
  configId: z.string().optional(),
  configLabel: z.string().max(100).optional(),
  // ADR-009 adversarial review (Lens B/D): pty-manager reads a TOP-LEVEL
  // `options.elevated` (`options?.elevated ?? options?.terminalOptions?.elevated`)
  // to wrap the launch in sudo/gsudo. It was declared only under terminalOptions,
  // so the raw options spread let a renderer set the top-level field with no
  // type check -- an undeclared field forcing an elevation prompt on a config
  // that never asked for one. Declared here so the schema validates it.
  elevated: z.boolean().optional(),
  // Ask Conductor's opening question. Bounded, NOT charset-guarded, for the same
  // reason as agentsConfig below: this is a natural-language sentence the user
  // typed, so rejecting metacharacters would break the feature for anyone who
  // writes "what's the $ cost?" while stopping no attack.
  //
  // The real control is that the value never becomes command TEXT: it is placed
  // in the spawn env as CCC_ASK_PROMPT and the launch line carries only
  // `$env:CCC_ASK_PROMPT` / `"$CCC_ASK_PROMPT"` (askPromptRef). That removes the
  // SHELL's parse — but on Windows it does not remove the child's, because
  // PowerShell re-serialises native arguments into one command line and
  // CommandLineToArgvW re-splits it. askPromptEnvValue (terminal-launch-line.ts)
  // is what makes the value survive that, and it is the injection boundary for
  // this field. The bound here is defence in depth against an oversized payload.
  //
  // Guards on this field must REJECT (`.refine`), never sanitise: the spawn
  // handler builds its options from the raw object and discards the parse
  // result, so a `.transform()` here would read as a sanitiser and do nothing.
  askPrompt: z.string().max(8000).optional(),
  // 2.1.3-beta.19 section 1.2: the tab's saved mark, its session kept by the
  // session helper until it is ended (session-persistence.ts SavedSession.remoteVia).
  // It keeps a tab off the usual SSH path, and lets it skip the two checks made
  // for a new session only (logind, and its config under tmux), because its
  // session is held already (remote-helper/route.ts); every other check of the
  // route still applies to it.
  remoteVia: z.literal('helper').optional(),
  // 2.1.3-beta.20 section 3.1.4 (shared/host-accounts.ts HOST_SIGN_IN_SPAWN_FIELD):
  // a sign-in tab, the CLI's own sign-in for `profileId` in that account's folder
  // on the tab's machine, through the session helper only (remote-helper/index.ts
  // signInPty: never the usual SSH path). Only `true`; it does nothing without `ssh`.
  remoteAccountSignIn: z.literal(true).optional(),
  // nubbymong/aicc_planning#458: a sign-in tab on this computer (useAddAccount,
  // useReauthAccount). With shellOnly and no SSH, main starts the installed
  // Claude Code in the tab (pty-manager, with local-sign-in-tab.ts
  // localSignInLine), so the user only signs in there (when it asks, or with
  // /login). Only `true`. It starts nothing but Claude Code, and only under
  // the account the spawn names and main finds set up here, as a Claude tab's
  // launch is: a sign-in tab with no such account starts nothing
  // (pty-manager, with local-sign-in-tab's SIGN_IN_NO_ACCOUNT_REFUSAL when it
  // names none and SIGN_IN_REMOVED_ACCOUNT_REFUSAL when the one it names is
  // not set up here), so Claude Code never runs in it on this computer's own
  // Claude sign-in. Nor on an account that is inactive: pty-manager refuses
  // that tab before anything starts (local-sign-in-tab's
  // assertSignInTabAccountActive, nubbymong/aicc_planning#463).
  localAccountSignIn: z.literal(true).optional(),
  // Session kind flag: an Ask Conductor one-shot. Used only to keep a watchdog
  // off that ephemeral surface (#266 MAJOR-5); no spawn coordinate.
  isAsk: z.boolean().optional(),
  // Task 9: per-config logging opt-out (DEFAULT-TRUE; only false disables).
  loggingEnabled: z.boolean().optional(),
  useResumePicker: z.boolean().optional(),
  // planning #533 (plan D32): start a new conversation, resuming none. main
  // reads it only through resumeUnlessFresh (fresh-conversation.ts), so it
  // can only remove a resume, never add one.
  freshConversation: z.boolean().optional(),
  legacyVersion: z.object({
    enabled: z.boolean(),
    version: z.string(),
  }).refine((lv) => !lv.enabled || isValidLegacyVersion(lv.version), {
    // P0.3. Since 2.1.1-beta.3 no launch uses the version: a Claude Code
    // version pinned in an older release is not used, and the launch starts
    // the installed Claude Code. An enabled pin must still be strict semver,
    // so a malformed one is refused here rather than carried on. Disabled
    // configs may carry a stale or empty version; leave those alone.
    path: ['version'],
    message: 'legacyVersion.version must be valid semver when enabled',
  }).optional(),
  // Bounded, not charset-guarded. `prompt` and `description` are free-form
  // natural language -- a metacharacter charset here would break the feature
  // for anyone writing an ordinary English sentence, so it is the wrong control.
  //
  // The real control is that this value never reaches a shell as command TEXT:
  // it is JSON-stringified and single-quote-escaped for the launch shell, and
  // scripts/resume-picker.js re-spawns with shell:false so there is no second,
  // unescaped parse (see buildSpawnTarget there -- shell:true on Windows
  // concatenated argv into a cmd.exe command line, which made this field a
  // command-execution path). These bounds are defence in depth against an
  // oversized payload, not the injection boundary.
  agentsConfig: z.array(z.object({
    name: z.string().max(200),
    description: z.string().max(2000),
    prompt: z.string().max(100_000),
    model: z.string().max(64).optional(),
    tools: z.array(z.string().max(200)).max(200).optional(),
  })).max(200).optional(),
  // PERMISSIVE by design (spec 2026-06-11 §4): a registry-validated enum here
  // re-creates the restore crash — capping at low/medium/high made a restored
  // xhigh/max/ultracode session throw. Unknown levels flow through to the
  // Sentinel observe seam in effort-tracker instead of being rejected at spawn.
  // Charset guard = injection defense: value is shell-interpolated UNQUOTED at
  // spawn (pty-manager.ts:1137 local, :563 SSH) — mirrors the resume.uuid guard.
  effortLevel: z.string().min(1).max(32).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  // Shell-interpolated UNQUOTED at spawn. Constrained to the CLI's own --permission-mode
  // choices (+ 'default'/'' meaning "emit no flag") so an arbitrary string can never
  // reach the shell. 'default'/'' are accepted but not emitted.
  // The value list lives in sanitize-restored-spawn-options.ts so the fail-open
  // sanitizer drops exactly what this parse would reject — never more, never
  // less (#413 review, S2).
  permissionMode: z.enum(PERMISSION_MODES).optional().or(z.literal('')),
  // Advanced escape hatch, shell-interpolated UNQUOTED at spawn. Charset guard blocks
  // every shell metacharacter (; | & $ ` ( ) < > ' " * ? ~ ! % ^ newline), leaving only
  // characters that make up ordinary flags/paths. The refine rejects CCC-managed flags
  // so extraArgs can't clobber --model/--effort/--permission-mode/--settings/etc.
  //
  // The managed-flag refine runs on a BACKSLASH-COLLAPSED copy of the value, not
  // on the raw text. The value is emitted unquoted, and POSIX shells strip
  // unquoted backslashes at word expansion -- so a spelling like `--setting\s`
  // matched no literal flag, passed the refine, and arrived at the CLI as the
  // real `--settings`, substituting CCC's per-session settings file. A Claude
  // settings file carries `hooks`, i.e. arbitrary commands.
  //
  // Collapsing rather than banning the character: Windows users legitimately
  // pass backslash paths through this escape hatch (pinned by an existing test),
  // and on Windows the launch shell is PowerShell, where backslash is not an
  // escape character. So the character is harmless where it is needed and only
  // its shell-stripping behaviour has to be accounted for.
  //
  // BRACKETS ARE BANNED FROM THE CHARSET, not collapsed. The value is emitted
  // unquoted, so a POSIX shell pathname-expands an unquoted bracket group:
  // `--setting[s]` is a glob matching a file literally named `--settings`, and
  // if one exists in the session's cwd -- a cloned repo can ship one -- the
  // shell hands the CLI the real flag. That is the same substitution the
  // backslash collapse closes.
  //
  // Collapsing brackets the way backslashes are collapsed does NOT work, and
  // the difference matters: a backslash is an ESCAPE (deleting it reproduces
  // exactly what the shell yields), whereas a bracket group is a PATTERN, so
  // there is no single normalised string to match against. Verified in a real
  // shell with `--settings` present in cwd -- every one of these expands to
  // `--settings`, while stripping just the bracket characters leaves
  // `--settingr-t` / `--settinga-z` / `--setting!x`, none of which match:
  //     --setting[s]  --setting[r-t]  --setting[a-z]  --setting[!x]
  // Since the charset admits no other glob metacharacter (`*` and `?` are
  // already excluded), dropping `[` and `]` removes pathname expansion from
  // this hatch entirely. A literal bracket in a path is the cost; nothing in
  // an ordinary flag or path needs one.
  // Cap, charset and rule are shared with the fail-open sanitizer (see the
  // permissionMode note above) — the collapse/trailing-backslash analysis
  // stays here, the values live in src/shared/extra-args.ts (re-exported by
  // sanitize-restored-spawn-options.ts), which the session dialog reads too.
  // aicc_planning #544 part 2, review fix round (NIT): the words' rule (the
  // backslash-collapsed match above, and everything else the table refuses)
  // is the object's check below, which also sees the launch's permission
  // mode and machine, so each refusal is ONE issue with its own reason; the
  // field keeps the cap, the charset and the trailing backslash.
  extraArgs: z.string().max(EXTRA_ARGS_MAX).regex(EXTRA_ARGS_CHARSET_RE).refine(
    // Reject a trailing backslash outright: it turns the SSH launch line into
    // a shell line continuation, which hangs the session on a `>` prompt
    // waiting for input that never comes.
    (v) => !v.endsWith('\\'),
    { message: 'extraArgs must not end in a backslash' },
  ).optional(),
  disableAutoMemory: z.boolean().optional(),
  enableCodexReview: z.boolean().optional(),
  // T8b (bug #5): app-relaunch exact-conversation resume target.
  // FIX 4: the uuid is interpolated UNQUOTED into the spawn shell command, so
  // constrain it to the canonical UUID format (not just a bounded string) as a
  // defense-in-depth guard against shell injection. cwd stays a bounded string.
  resume: z.object({
    uuid: z.string().regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/),
    cwd: z.string().min(1).max(4096),
  }).optional(),
  // Single-quoted at BOTH spawn sites via modelFlag() (#144); this charset is
  // defence-in-depth, not the primary control. Line numbers deliberately omitted --
  // the previous comment carried stale ones and said UNQUOTED, the opposite of the code.
  // Legit values: 'opus', 'opus[1m]', 'fable', 'sonnet', 'haiku', or versioned ids like 'claude-opus-4-8'.
  // '' is the DEFAULT for "no override" (sessionStore.model is non-optional; TerminalView
  // passes it verbatim) and must stay accepted — emission already skips empty (`if (options?.model)`).
  model: z.string().max(64).regex(/^[a-zA-Z0-9._[\]-]+$/).optional().or(z.literal('')),
  profileId: z.string().optional(),
  // One of the app's provider ids (provider-id-schema.ts).
  provider: providerIdSchema.optional(),
  codexOptions: z.object({
    // Bounded and charset-limited like the Claude model above: it becomes a
    // launch argument. The value list lives in sanitize-restored-spawn-options.ts
    // so the fail-open sanitizer drops exactly what this parse would reject.
    model: z.string().max(CODEX_MODEL_MAX).regex(CODEX_MODEL_RE).optional().or(z.literal('')),
    // An allowlist, never a free string: it becomes `-c model_reasoning_effort=<value>`.
    // The list lives with the sanitizer, which drops exactly what this rejects (P3.8).
    reasoningEffort: z.enum(CODEX_EFFORTS).optional(),
    // P3.8 (L2; round 2, PM1): 'plan' launches read-only, as 'read-only' does,
    // then Codex's own /plan is typed into its first ready prompt (renderer,
    // lib/codexComposer.ts).
    permissionsPreset: z.enum(CODEX_PRESETS),
    // P3.11 (row 62): the extraArgs field for Codex -- the same cap and
    // charset, plus Codex's own refusals (the flags the app sets, the account,
    // provider and endpoint settings, and a word Codex reads as a command);
    // one rule (src/shared/extra-args.ts) for the dialog, this parse, the
    // sanitizer (which drops exactly what this rejects, on every spawn) and the
    // launch builder. Each word becomes one argument.
    extraArgs: z.string().max(EXTRA_ARGS_MAX).regex(EXTRA_ARGS_CHARSET_RE).superRefine((v, ctx) => {
      const problem = codexExtraArgsProblem(v)
      if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `the Codex extra CLI arguments are refused: ${problem}` })
    }).optional(),
  }).optional(),
  // WP2 (plan A10): the Codex account the session runs under -- an opaque
  // registry id, validated by the accounts service. Absent = the provider
  // default. Codex only.
  providerAccountId: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/).optional(),
  // This launch's acknowledgement that it may use an unverified sign-in
  // (design 5.5). Per launch; Codex only.
  acknowledgeRealmOnly: z.boolean().optional(),
  // 2.1.3-beta.37 (ADR-041 decision 8): `providerAccountId` is the provider
  // default, named only to carry this launch's acknowledgement (the renderer's
  // resolveLaunchAccount). A strict boolean; only `true` counts, and only
  // while main's own registry names that account the provider default
  // (isProviderDefaultAccount). Registry-provider sessions only, refused on any
  // other as the account and the acknowledgement are. Its one effect: the
  // config accounts record leaves that account out. It changes nothing of the
  // launch.
  accountFromDefault: z.boolean().optional(),
}).superRefine((opts, ctx) => {
  if (opts?.provider === 'codex' && !opts.codexOptions) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'codexOptions required when provider is "codex"',
      path: ['codexOptions'],
    })
  }
  // aicc_planning #544 part 2: the words' rule, against the kind of machine
  // the launch runs on (a drive path is a folder of the session's own on a Mac or Linux
  // machine: the request's remote OS here is the resolved one, as the spawn
  // handler lays it over a copy for this check; this computer's own for a
  // local launch). The same rule the dialog and the sanitizer apply. Only
  // once the field's own checks passed (cap, charset, trailing backslash), so
  // a refusal is one issue, with its own reason (review fix round, NIT).
  if (opts && typeof opts.extraArgs === 'string' && extraArgsBaseProblem(opts.extraArgs) === null) {
    const host = claudeLaunchHostOf(opts.ssh, process.platform, [])
    const problem = claudeExtraArgsProblem(opts.extraArgs, { host })
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `extraArgs are refused: ${problem}`, path: ['extraArgs'] })
  }
  // Review round 3 (NIT 2, fixed in round 4): the marker rides with the two
  // fields it qualifies, so it is refused with them.
  const registryOnly = opts ? (['providerAccountId', 'acknowledgeRealmOnly', 'accountFromDefault'] as const).find((k) => opts[k] !== undefined) : undefined
  if (opts && opts.provider !== 'codex' && registryOnly) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'providerAccountId, acknowledgeRealmOnly and accountFromDefault are for Codex sessions only',
      path: [registryOnly],
    })
  }
}).optional()

// Charset-gate the session id (#265; independently reached by #242 F2). It is
// interpolated into the remote setup script (base64'd and piped to `node` on the
// remote), into filenames on the remote, and into ssh-shim's statusLine.command
// (a string Claude runs via `sh -c` on every statusline refresh). Real ids are
// CSPRNG hex (src/shared/id.ts), so this only ever rejects a caller that already
// controls the renderer or local config — a defence-in-depth gate, not an
// embargoed bug. ssh-shim re-sanitises via safeSid as a backstop. Exported so the
// boundary contract is unit-tested against the real schema.
export const sessionIdSchema = z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/, 'session id has invalid characters')

// SSH Persistent (resume liveness) input. `configId` matches the credential-key
// charset (the config's own id); `sessionIds` are bounded and each is a CCC id.
// The ids are never interpolated into the remote command — safeSid sanitizes them
// for LOCAL name matching — so this schema is a bound/DoS guard, and the
// argv-injection defence lives at buildSshExecArgs (host/user from the saved
// config only).
// A saved config's own id (CSPRNG hex from shared/id.ts) and the credential-key
// charset. One definition, shared by every handler that turns a renderer-named
// configId into a keychain read + an ssh exec, so they cannot drift apart.
const configIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9]+$/, 'configId has invalid characters')

const checkDetachedLiveSchema = z.object({
  configId: configIdSchema,
  sessionIds: z.array(sessionIdSchema).max(64),
})

// SSH_END_REMOTE input, in two shapes (Phase 3.5).
//
//   'sess-abc'                            — a LIVE session: main already holds
//                                           its target from spawn.
//   { sessionId, configId? }              — a DETACHED remote from the resume
//                                           registry: no live target exists, so
//                                           the handler rebuilds one from the
//                                           SAVED config named by `configId`.
//
// The bare-string form is kept because the End-vs-Leave dialog still sends it;
// a union means one channel, one place the target is resolved, and one surface
// to audit — rather than two handlers that could disagree about what may be
// killed. Neither id ever reaches the remote command: the tmux target is
// derived LOCALLY as `ccc-<safeSid(sessionId)>` (buildRemoteTmuxKillCommand),
// and host/user/port come only from the saved config.
//
// `restart` (2.1.3-beta.34): the End is a Restart's first step (restartRun.ts,
// a tab under tmux); main marks the session's Restart before End runs
// (endSshRemoteForRestart), so its ssh client's own exit after End reads as
// the Restart's. It names nothing to kill; only `true` is taken.
const endRemoteSchema = z.union([
  sessionIdSchema,
  z.object({ sessionId: sessionIdSchema, configId: configIdSchema.optional(), restart: z.literal(true).optional() }),
])

// SSH Persistent (resume liveness, tier 1) input. A bound/DoS guard only — the
// authoritative host validation is isValidPingHost inside host-ping.ts (charset,
// leading-dash, length), which runs before any spawn and is what the unit tests
// assert against. Both layers reject; neither sanitises-and-continues.
const pingHostSchema = z.object({ host: z.string().min(1).max(255) })

/**
 * The hosts `ssh:pingHost` will probe: the host of some SAVED SSH config, and
 * nothing else (adversarial review, 2026-09-01 — MAJOR/DoS).
 *
 * The charset gate (isValidPingHost) proves a host is safe to put in an argv.
 * It does not answer whether this app has any business dialling it, and the
 * pre-fix handler took the host straight off the renderer — so a compromised
 * renderer had an unauthenticated outbound probe primitive: ICMP echo plus a
 * TCP:22 knock at any address that passes a charset, i.e. an internal port
 * scanner and a beacon, driven from the user's machine and their network
 * position.
 *
 * The trust rule is not new; it is the one both SSH siblings on this channel
 * already apply. `ssh:endRemote` and `ssh:checkDetachedLive` resolve host, user
 * and port ONLY from `readConfig('configs')` — the renderer names an id and
 * never a destination. Ping is keyed by HOST rather than by config id (several
 * configs share one box and one echo serves them all), so it cannot take an id;
 * matching the SET of saved hosts is the same rule expressed for that key.
 *
 * Case-insensitive, because DNS is and the same box may be saved as `Pi.local`
 * in one config and `pi.local` in another. Fails CLOSED on a missing or
 * malformed configs file: an empty allowlist means nothing is probed, which
 * costs a pill and never a packet.
 */
function savedSshPingHosts(): Set<string> {
  const out = new Set<string>()
  const configs = readConfig('configs')
  if (!Array.isArray(configs)) return out
  for (const entry of configs) {
    if (!entry || typeof entry !== 'object') continue
    const cfg = entry as { sessionType?: unknown; sshConfig?: { host?: unknown } | null }
    if (cfg.sessionType !== 'ssh') continue
    const host = cfg.sshConfig?.host
    if (typeof host === 'string' && host.length > 0) out.add(host.toLowerCase())
  }
  return out
}

/**
 * Concurrency ceiling for tier-1 pings, counted across every caller.
 *
 * `pingHost` spawns `ping.exe`/`ping` — a real process, per call — and the
 * pre-fix handler had no bound at all: a renderer loop was thousands of live
 * subprocesses, which is a local DoS on the user's own machine well before it
 * is anything else. Eight is comfortably above the legitimate load (the
 * scheduler pings one DISTINCT HOST per 90s tick; a fleet of eight boxes left
 * running is already an unusual registry) and far below the level at which
 * process creation hurts.
 */
const PING_MAX_IN_FLIGHT = 8

/**
 * In-flight probes, keyed by lowercased host — the dedupe half of the bound.
 *
 * Two callers asking about the same box get the SAME probe rather than two
 * subprocesses, which is both cheaper and more correct (they cannot disagree
 * about one host at one instant). Only when eight DISTINCT hosts are already in
 * flight does the ninth get refused, so the cap can never be reached by
 * hammering one host.
 */
const pingInFlightByHost = new Map<string, Promise<HostPingResult>>()

/** Test seam: the module-level in-flight map outlives a single handler call. */
export function _resetPingInFlightForTest(): void {
  pingInFlightByHost.clear()
}

/**
 * #54: is `sessionId` recorded in the persisted resume registry at a DIFFERENT
 * destination than `ssh` (the saved config, as it is now) reaches? The main-side
 * twin of the renderer's `matchDetachedRemotes` rule, applied where the config
 * id becomes a host to dial: a renderer that names a config whose destination
 * was edited after the session was left running must not have main probe, or
 * kill, on the NEW host under the OLD session's name. A session the registry
 * does not know is not checked -- there is nothing to compare, and the guard is
 * strictly additive to the config-only trust rule. Callers checking several
 * sessions pass one `registry` read so the file is parsed once, not per id.
 *
 * Threat model, stated plainly (adversarial pass on #598): the registry is the
 * renderer's OWN persisted state, so this guards against a STALE or EDITED
 * config -- the user changed where a saved config points after leaving a
 * session running on it -- not against a hostile renderer, which could name any
 * host it likes through pty:spawn regardless. What stays true against any
 * caller is the credential rule below: the secret dialled is always the named
 * config's own, never another config's.
 */
function recordedDestinationMoved(
  sessionId: string,
  ssh: SshDestinationSource,
  registry: readonly DetachedRemote[] = readDetachedRemotesRegistry(),
): boolean {
  const entry = registry.find((e) => e.sessionId === sessionId)
  return !!entry && !detachedDestinationAgrees(entry, ssh)
}

/**
 * Rebuild an End-remote target from the SAVED config on disk (Phase 3.5).
 *
 * The one place a DETACHED remote's connection details come from, and every
 * field is read from main's own state: host/user/port from the config file,
 * password and sudo password from that config's OWN keychain slots (the same
 * `<id>` / `<id>_sudo` keys pty:spawn uses), the container runtime from the
 * saved SSH block. The caller passes an id; it does not pass a host, a
 * credential, or a command — the same trust rule as bindSshToSavedConfig, and
 * the same shape SSH_CHECK_DETACHED_LIVE already relies on.
 *
 * `undefined` for an unknown id, a non-SSH config, or a config with no SSH
 * block: End then has no target and no-ops, which is the correct fail-closed
 * answer — there is no host to reach, so there is nothing to guess at.
 *
 * The runtime rides along deliberately. Without it a detached CONTAINER
 * session's kill would drop the tmux client and leave claude running inside the
 * container forever — #572's one-hop-deeper orphan, reached by the detached
 * road instead of the live one.
 */
function endTargetFromSavedConfig(configId: string, sessionId: string): SshEndTarget | undefined {
  const saved = findSavedConfig(readConfig('configs'), configId)
  if (!saved || saved.sessionType !== 'ssh' || !saved.sshConfig) return undefined
  const s = saved.sshConfig
  if (recordedDestinationMoved(sessionId, s)) {
    // The config no longer points where this session was left (#54). Ending
    // through it would kill `ccc-<sessionId>` on whatever host it points at NOW
    // -- a different machine -- and leave the real remote running. No target:
    // End no-ops, and the resume surface's orphan dialog says how to end it
    // on the host it is actually on.
    logWarn(`[ssh] endRemote refused for session ${sessionId}: config ${configId} now reaches a different destination than the one the session was left on`)
    return undefined
  }
  // host/user/port and the credential(s) are read for the SAME id here. What
  // keeps the two in agreement is config-handlers' config:save guard: a renderer
  // that rewrites this config's host/username/port has its `<id>` / `<id>_sudo`
  // credentials dropped in that same save, so after a malicious rewrite these
  // loadCredential calls return null and there is nothing to misdirect. No guard
  // is needed HERE (the secret is simply gone); do not weaken that upstream drop.
  return {
    username: s.username,
    host: s.host,
    port: Number(s.port),
    password: loadCredential(configId) ?? undefined,
    runtime: s.runtime,
    sudoPassword: loadCredential(configId + '_sudo') ?? undefined,
    // A Windows host is cleaned up with the Windows command (no tmux there).
    // 2.1.3-beta.31 (plan step L10.2, planning #543): Windows too where the
    // config names none and its machine was added as a Windows machine
    // (shared/remote-os.ts), so a session left running there is not sent
    // the POSIX clean-up.
    remoteOs: resolveRemoteOs(s, machineSystems()),
  }
}

/** P4.1 review A-2: the realm ownership of the account a launch prepared, from
 *  the accounts snapshot (its `external` flag is the realm's ownership);
 *  undefined when it cannot be told. */
function codexAccountOwnership(service: AccountsService, accountId: string): 'conductor-managed' | 'external-default' | undefined {
  try {
    const account = service.snapshot().accounts.find((a) => a.id === accountId)
    return account ? (account.external ? 'external-default' : 'conductor-managed') : undefined
  } catch {
    return undefined
  }
}

/** 2.1.3-beta.37 (ADR-041 decision 8, review round 4): whether `accountId` is
 *  the provider's default account as MAIN's own registry has it: the account
 *  chooseSessionAccount (shared/providers/registry.ts) names for a start that
 *  names none, so active and marked default. The renderer's marker
 *  (accountFromDefault) is honoured only on this answer, never on its own
 *  word. Never throws: an answer main cannot read is no. */
function isProviderDefaultAccount(service: AccountsService | null, providerId: string, accountId: string): boolean {
  try {
    return service !== null && service.snapshot().accounts.some((a) => a.id === accountId && a.providerId === providerId && a.lifecycle === 'active' && a.isProviderDefault)
  } catch {
    return false
  }
}

/** aicc_planning#513: a hold on the way to a spawn that takes this long or
 *  longer is said in one line, so a slow first tab can be read from the
 *  app's log. Longer than a warm start's usual holds (the scripts folders'
 *  check takes 1.0 to 1.6 s from its start, and a tab restored at start asks
 *  part way into it), so a usual start writes none. */
export const SPAWN_HOLD_LOG_MS = 1000

/** One hold on the way to a spawn (pty:spawn), timed. Once `wait` has
 *  settled, one line says the hold's name, how long it took, and whether
 *  what it waited for was still pending then (`stillWaiting()`: the wait ran
 *  out its bound, or ended with no answer kept): only when it was, or when
 *  the hold took SPAWN_HOLD_LOG_MS or longer. The words say no more than
 *  that: a hold no longer pending may have answered, failed, or passed a
 *  deadline of its own. The line carries the session id and the hold's
 *  name, nothing else. Rejects only when `wait` does (no hold here does). */
async function heldFor(sessionId: string, hold: string, wait: Promise<unknown>, stillWaiting: () => boolean): Promise<void> {
  const began = performance.now()
  try {
    await wait
  } finally {
    const ms = Math.round(performance.now() - began)
    try {
      const pending = stillWaiting()
      if (pending || ms >= SPAWN_HOLD_LOG_MS) {
        logInfo(`[spawn] Session ${sessionId}: held ${ms} ms for ${hold} (${pending ? 'still pending when the wait ended' : 'no longer pending'})`)
      }
    } catch { /* the launch goes on all the same */ }
  }
}

/** WP2 PR 4, P4.1: `canvas:sessionGuidance`'s payload: one session id. */
const sessionGuidanceSchema = z.object({ sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/) }).strict()

/** aicc_planning#423: `pty:tabsRestored`'s payload: the tabs Resume restored,
 *  each its id and (B1d) a local agent tab's configured folder, a bounded
 *  string as pty:spawn's resume folder is (main resolves it as a launch's
 *  folder: resolveCwd, then the canvas store's own floors). 2.1.3-beta.19
 *  section 1.2: a restored SSH Persistent tab with no mark with its config's
 *  id (`tmuxConfigId`), so that config reads as under tmux before the tab
 *  spawns (remote-helper/index.ts noteRestoredRemoteTabs). */
const tabsRestoredSchema = z.array(z.object({ id: sessionIdSchema, cwd: z.string().min(1).max(4096).optional(), tmuxConfigId: configIdSchema.optional() }).strict()).max(1000)

/** aicc_planning#515: `pty:tabsComingBack`'s payload: the ids of the tabs an
 *  after-update restore brings back, named at the startup load, bounded as
 *  pty:tabsRestored's list is. Ids alone: it only takes a kept session's time
 *  limit off; the restore's own pty:tabsRestored brings the rest. */
const tabsComingBackSchema = z.array(sessionIdSchema).max(1000)

/** WP2 PR 4, P4.3: `askConductor:handOff`'s payload: the Ask session and the
 *  question, bounded as the pty:spawn schema bounds askPrompt. */
const askHandOffSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  question: z.string().min(1).max(8000),
}).strict()

/** #333: the longest prompt button text main types in one press: far above
 *  any prompt a button holds, and a bound on what one message can ask main to
 *  write (about five seconds of writePty's 256-unit slices, 12 ms apart). */
export const PROMPT_BUTTON_MAX_CHARS = 100_000

/** #333: `pty:submitPrompt`'s payload: the session and a prompt button's
 *  text, checked as askConductor:handOff checks its question. Strict: the
 *  `image` path 2.1.3-beta.16 X1.2 added is refused since its deletion in
 *  2.1.3-beta.22 (ADR-032, aicc_planning#459). */
const promptSubmitSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  text: z.string().min(1).max(PROMPT_BUTTON_MAX_CHARS),
}).strict()

/** 2.1.3-beta.25 plan phase 3 (aicc_planning#481): `pty:submitCommand`'s
 *  payload: the session and one of the two CLI commands the status strip and
 *  the command bar type (CliBarCommand), exactly; strict. */
const cliCommandSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  command: z.enum(['/compact', '/model']),
}).strict()

/** #333: Settings, Custom Commands, "Prompt buttons": type only when the
 *  saved settings say exactly 'type'; anything else sends (the default). */
export function promptButtonModeIn(settings: unknown): PromptButtonMode {
  return !!settings && typeof settings === 'object' && (settings as Record<string, unknown>).commandPromptButtons === 'type' ? 'type' : 'send'
}

/** The setting as saved now, read at each press; an unreadable settings file
 *  sends. */
function promptButtonMode(): PromptButtonMode {
  try {
    return promptButtonModeIn(readConfig<Record<string, unknown>>('settings'))
  } catch {
    return 'send'
  }
}

/** One pty:spawn call's own record: the one-at-a-time gate's ticket and
 *  whether the call reached pty-manager's spawn (P3.13), and the note for a
 *  Claude Code session's saved extra CLI arguments a start left out
 *  (aicc_planning #544 part 2, S34). */
interface SpawnClaim { ticket?: ConfigLaunchTicket; spawnCalled?: boolean; extraArgsLeftOut?: string; withoutAppTools?: boolean; keptAtStart?: boolean }

/**
 * Review round 2 (planning #579): a local Claude Code start whose token files
 * could not be made (the batch of owner-only files made for it failed:
 * session-token-files.ts reserveSessionTokenFiles, which logs why) started
 * without the app's hooks and tools, and says so in its answer, for its tab
 * to show as a state with a Restart (utils/startedWithoutAppTools.ts). Only
 * an answer that started something carries it.
 */
export function withWithoutAppTools<R>(result: R, without: boolean): R | { started: true; withoutAppTools: true } {
  if (!without) return result
  if (result === undefined || result === null) return { started: true as const, withoutAppTools: true as const }
  if (typeof result === 'object' && (result as { started?: unknown }).started === true) return { ...(result as object), withoutAppTools: true } as R
  return result
}

/**
 * aicc_planning #544 part 2 (S34; review fix round, MAJOR): a start that left
 * a session's saved extra CLI arguments out (the restore step drops what the
 * rule refuses, on every spawn; `extraArgs` is the Claude Code field) says so
 * in its answer, with the rule's own reason after LEFT_OUT_LEAD, for a Claude
 * Code tab to show once in the launch-note place above its terminal (the
 * owner's rule: a fallback says why on screen, not only in the log). Only an
 * answer that started something carries it: one that started nothing says
 * its own refusal.
 */
export function withExtraArgsLeftOut<R>(result: R, note: string | undefined): R | { started: true; extraArgsLeftOut: string } {
  if (!note) return result
  if (result === undefined || result === null) return { started: true as const, extraArgsLeftOut: note }
  if (typeof result === 'object' && (result as { started?: unknown }).started === true) return { ...(result as object), extraArgsLeftOut: note } as R
  return result
}

/**
 * 2.1.3-beta.38 (lane PICKM38; ADR-053, review fix): a start made while the
 * session helper kept a session for this tab (keptForItsTab) may have taken
 * that session over instead of launching a CLI: the CLI it runs is the one
 * the helper kept, whose version this start did not resolve (an app update
 * can have changed the installed one since). Its answer says so, one checked
 * boolean in the object, for the window to record no version for the run, so
 * the status strip's Model and Effort answer the picker until the next start
 * that launches one (Restart). Only an answer that started something carries
 * it.
 */
export function withKeptAtStart<R>(result: R, kept: boolean): R | { started: true; keptAtStart: true } {
  if (!kept) return result
  if (result === undefined || result === null) return { started: true as const, keptAtStart: true as const }
  if (typeof result === 'object' && (result as { started?: unknown }).started === true) return { ...(result as object), keptAtStart: true } as R
  return result
}

export function registerPtyHandlers(getWindow: () => BrowserWindow | null): void {
  // 2.1.3-beta.9 (planning #310, item 5): on Windows, ssh.exe is looked for
  // off the event loop from here on: now, every SSH_PROGRAM_RECHECK_MS, after
  // each PATH refresh, and when a start finds no answer kept. An SSH start
  // runs that answer while it is under SSH_PROGRAM_KEEP_MS old, and walks
  // PATH in place as before otherwise (ssh-program.ts).
  startSshProgramLookup()

  // 2.1.3-beta.15, plan section C8 (planned for beta.14) (aicc_planning#392): a restored terminal
  // whose tab did not reach its holder's size is told that size and its
  // replay's length just before the replay, on the window its output goes to
  // (the one its spawn was given), so the tab writes the replay at that size
  // and is fitted after it.
  setReplayAtHolderSizeNotice((sessionId, notice) => {
    const win = getWindow()
    if (!win || win.isDestroyed()) return false
    win.webContents.send(ptyReplayAtHolderSizeChannel(sessionId), notice)
    return true
  })

  // 2.1.3-beta.24 (aicc_planning#473): a tab whose held terminal could not be
  // attached again is told so just before its exit, on the same window, so it
  // starts again on its own and resumes its conversation
  // (renderer/utils/heldTerminalLost.ts) instead of staying ended. One channel
  // with the terminal's id, which the renderer hears whether or not a view of
  // that terminal is listening (a pane not shown yet).
  setHeldTerminalLostNotice((sessionId) => {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    win.webContents.send(IPC.PTY_HELD_TERMINAL_LOST, sessionId)
  })

  // 2.1.3-beta.34 (the approved "Restart session" mockup v2): a tab's own
  // terminal on this computer that the session helper holds says its link to
  // its holder (up, off, none), on one channel to the same window, so its
  // status line draws Reconnect beside Restart (renderer/utils/heldLink.ts).
  setHeldLinkNotice((sessionId, link, terminal) => {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    win.webContents.send(IPC.PTY_HELD_LINK, { sessionId, link, terminal })
  })

  // WP2 PR 4, P4.1 (row 51): whether a Codex session's launch carried the
  // canvas and vision skills' guidance with the tools, for the canvas page's
  // one line. A pure read of main's own launch record; the app's window only.
  const fromApp = appWindowSender(getWindow)
  ipcMain.handle(IPC.CANVAS_SESSION_GUIDANCE, (e, args: unknown) => {
    if (!fromApp(e)) return null
    const parsed = sessionGuidanceSchema.safeParse(args)
    if (!parsed.success) return null
    return codexSessionGuidance(parsed.data.sessionId)
  })

  // 2.1.3-beta.34 (the approved "Restart session" mockup v2): the status
  // line's Reconnect on a tab on this computer that the session helper holds,
  // its link off. Only the tab's own id crosses (no program, path or
  // argument), from the app's window only; its terminal attaches again to the
  // session its holder kept (manager.ts reconnectTab), and nothing is ended
  // or started here. Anything else answers `gone`. The manager is imported
  // at the press (as pty-manager already loaded it), so these handlers do not
  // load it, and node-pty with it, by themselves.
  ipcMain.handle(IPC.PTY_RECONNECT_HELD, async (e, id: unknown): Promise<HandReconnect> => {
    if (!fromApp(e)) return 'gone'
    if (typeof id !== 'string' || id.length === 0 || id.length > 200) return 'gone'
    const { getSessionHelper } = await import('../session-helper/manager')
    return getSessionHelper()?.reconnectTab(id) ?? 'gone'
  })

  // WP2 PR 4, P4.3 (row 53): a question for a LIVE Ask session on Codex,
  // typed through the run screen and its submit primitive (session-input
  // handOffAskQuestion), never the raw question and Enter. Only a running
  // Codex session that launched as Ask takes one; the app's window only.
  ipcMain.handle(IPC.ASK_CONDUCTOR_HAND_OFF, async (e, args: unknown): Promise<SubmitTextResult> => {
    if (!fromApp(e)) return { delivered: false, reason: 'session-gone' }
    const parsed = askHandOffSchema.safeParse(args)
    if (!parsed.success) return { delivered: false, reason: 'refused-text' }
    const win = getWindow()
    if (!win || win.isDestroyed()) return { delivered: false, reason: 'session-gone' }
    return handOffAskQuestion(win, parsed.data.sessionId, parsed.data.question)
  })

  // 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the window's
  // newest app state, for the Conductor MCP server's read-only app_state
  // tool. The app's window only; kept as the allowlist rebuilds it
  // (ask-conductor/app-state-store.ts), never logged.
  ipcMain.handle(IPC.ASK_CONDUCTOR_STATE, (e, state: unknown): boolean => {
    if (!fromApp(e)) return false
    return noteAskAppState(state)
  })

  // 2.1.3-beta.10 (#333): a command bar prompt button's text for the agent in
  // a session's main pane, typed by one rule for every session (session-input
  // submitPrompt). Main reads the Send or Type it only setting itself; the
  // renderer passes only the session and the text. A partner terminal's id is
  // refused: its buttons are shell lines, which keep pty:write. The app's
  // window only; the text is never logged. Since 2.1.3-beta.22 (ADR-032,
  // aicc_planning#459) it carries no image path: the image branch was the
  // path route's, deleted with it, and a payload naming one is refused.
  ipcMain.handle(IPC.PTY_SUBMIT_PROMPT, async (e, args: unknown): Promise<PromptButtonResult> => {
    if (!fromApp(e)) return { outcome: 'not-sent', reason: 'session-gone' }
    const parsed = promptSubmitSchema.safeParse(args)
    if (!parsed.success) return { outcome: 'not-sent', reason: 'refused-text' }
    if (isPartnerPtyId(parsed.data.sessionId)) return { outcome: 'not-sent', reason: 'session-gone' }
    return submitPrompt(parsed.data.sessionId, parsed.data.text, promptButtonMode())
  })

  // 2.1.3-beta.25 plan phase 3 (aicc_planning#481): Compact (the status
  // strip) or the model pill (the command bar) on a Codex session on another
  // machine through the session helper: main types the command by the run
  // screen's rule, reading the holder's screen there (session-input
  // submitCliCommand), never as a raw write. The app's window only; only
  // /compact and /model; a partner terminal's id is refused (it runs no CLI).
  ipcMain.handle(IPC.PTY_SUBMIT_COMMAND, async (e, args: unknown): Promise<SubmitTextResult> => {
    if (!fromApp(e)) return { delivered: false, reason: 'session-gone' }
    const parsed = cliCommandSchema.safeParse(args)
    if (!parsed.success) return { delivered: false, reason: 'refused-text' }
    if (isPartnerPtyId(parsed.data.sessionId)) return { delivered: false, reason: 'session-gone' }
    return submitCliCommand(parsed.data.sessionId, parsed.data.command)
  })

  // The body of pty:spawn. `claim` holds the one-at-a-time gate's ticket for this
  // call (P3.13), and whether the call reached pty-manager's spawn: the handler
  // registered below discards the ticket when the call ends, so a spawn that
  // throws or returns early leaves nothing pending, unless pty-manager already
  // holds the session (see there).
  const spawnSession = async (sessionId: string, claim: SpawnClaim, options?: {
    cwd?: string
    cols?: number
    rows?: number
    /** 2.1.3-beta.19: the tab's saved mark (spawnOptionsSchema.remoteVia). */
    remoteVia?: 'helper'
    /** 2.1.3-beta.20 section 3.1.4: a sign-in tab (spawnOptionsSchema.remoteAccountSignIn). */
    remoteAccountSignIn?: true
    /** nubbymong/aicc_planning#458: a sign-in tab on this computer (spawnOptionsSchema.localAccountSignIn). */
    localAccountSignIn?: true
    ssh?: RendererSSHOptions
    shellOnly?: boolean
    /** A Terminal only tab or a partner terminal (spawnOptionsSchema.plainTerminal). */
    plainTerminal?: boolean
    terminalOptions?: { command?: string; args?: string; hasSecretArg?: boolean; elevated?: boolean; noCommandSecrets?: boolean }
    /** Main-process only — resolved from the OS keychain below and explicitly
     *  cleared from whatever the renderer sent. Never accepted from outside. */
    terminalSecret?: string
    /** Main-process only, like terminalSecret: command-button secrets for a
     *  SHELL spawn, keyed by command id. Stripped from whatever the renderer
     *  sent and rebuilt from the keychain below. */
    commandSecrets?: Record<string, string>
    configId?: string
    configLabel?: string
    /** Ask Conductor's opening question (see spawnOptionsSchema.askPrompt). */
    askPrompt?: string
    /** An Ask Conductor session (session.kind === 'ask'; spawnOptionsSchema.isAsk). */
    isAsk?: boolean
    loggingEnabled?: boolean
    useResumePicker?: boolean
    /** planning #533 (plan D32): start a new conversation; resume none. */
    freshConversation?: boolean
    legacyVersion?: { enabled: boolean; version: string }
    agentsConfig?: Array<{ name: string; description: string; prompt: string; model?: string; tools?: string[] }>
    // Widened to string — the Zod schema's charset guard is the real contract.
    effortLevel?: string
    permissionMode?: string
    extraArgs?: string
    disableAutoMemory?: boolean
    enableCodexReview?: boolean
    resume?: { uuid: string; cwd: string }
    model?: string
    profileId?: string
    provider?: 'claude' | 'codex'
    codexOptions?: {
      model?: string
      reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra'
      permissionsPreset: 'read-only' | 'standard' | 'auto' | 'unrestricted' | 'plan'
      /** P3.11 (row 62): checked by the schema (codexExtraArgsProblem). */
      extraArgs?: string
    }
    providerAccountId?: string
    acknowledgeRealmOnly?: boolean
    /** The account named is the provider default's, for its acknowledgement
     *  only (spawnOptionsSchema.accountFromDefault). */
    accountFromDefault?: boolean
    /** Main-process only (see MAIN_INTERNAL_SPAWN_FIELDS): deleted from what
     *  the renderer sent and built below from the accounts service. */
    codexLaunch?: CodexLaunch
  }) => {
    // Command buttons v1 (ADR-040): this computer's partner of a session on
    // another machine (`<id>-partner-here`) is a plain shell HERE. With an
    // ssh block it is refused at the door, before the request is read,
    // repaired or parsed and before anything is spawned or loaded; the
    // launch gate below refuses the same shape (launch-one-at-a-time.ts).
    if (isHerePartnerOverSsh(sessionId, options)) {
      logWarn("[pty] a spawn of this computer's partner carried an ssh block; refused")
      return { started: false as const, refused: { code: 'partner-needs-session' as const, providerId: options?.provider ?? DEFAULT_PROVIDER_ID, message: PARTNER_HERE_ONLY_MESSAGE } }
    }
    // 2.1.3-beta.31 (plan step L10.2, planning #543; decision D11): the
    // remote OS of an SSH spawn is its config's own Windows, else Windows
    // where its machine was added as a Windows machine, else the config's
    // own value (shared/remote-os.ts). Nothing in the app sets a config's
    // Remote OS, so a config made in the New Session dialog names none. The
    // added machines are read once for this spawn, and only for an SSH one.
    let systems: MachineSystem[] | undefined
    const systemsNow = (): MachineSystem[] => (systems ??= machineSystems())
    // The door's folder and user-name rules (sshSchema's superRefine) read
    // the request's own value, so the resolved one is laid over a copy of
    // the request for that check. The request itself goes on as sent: the
    // one-at-a-time rule below compares a partner terminal's block with the
    // one its session was started with, as the renderer sent both. Read
    // before the repair below (which never touches `ssh`, and keeps its
    // object), as the extra CLI arguments' rule reads the machine too.
    const doorSsh = options?.ssh ? withResolvedRemoteOs(options.ssh, systemsNow()) : undefined
    // #397 Group 5: repair persisted fields fail-open BEFORE the strict parse, so a
    // corrupt session-state.json cannot abort the whole spawn (the session never
    // launched). Dropped/floored values never reach the shell; the rest still parses.
    // aicc_planning #544 part 2, review fix round: the extra CLI arguments are
    // read against the kind of machine the launch runs on (the resolved remote
    // OS, or this computer's), and a start that leaves them out says why (S34;
    // the handler below adds it to the answer). `extraArgs` is the Claude Code
    // field, so only a Claude Code tab shows it; a Terminal only tab never
    // runs it, so it is not said there.
    const runsAgent = options?.shellOnly !== true
    options = sanitizeRestoredSpawnOptions(options, logInfo, {
      host: claudeLaunchHostOf(doorSsh, process.platform, []),
      extraArgsLeftOut: (why) => { if (runsAgent) claim.extraArgsLeftOut = `${LEFT_OUT_LEAD} ${why}` },
    })
    try {
      sessionIdSchema.parse(sessionId)
      spawnOptionsSchema.parse(doorSsh !== options?.ssh ? { ...options, ssh: doorSsh } : options)
    } catch (err) {
      throw new Error(`Invalid parameters: ${err instanceof Error ? err.message : String(err)}`)
    }
    // planning #533 (L5.2; plan D32): a start that asks for a new conversation
    // lets go of the conversation the tab was on HERE, before the provider rule,
    // the one-at-a-time rule or anything else can refuse it, so a refused start
    // leaves nothing for a later plain Restart to carry on with. It only ever
    // removes what main keeps for the tab (fresh-conversation.ts).
    dropResumeAtFreshStart(sessionId, options)
    // P3.8 round 1 (J2): a Codex session starts on an effort its model runs.
    // A saved config launched from the list skips the dialog that drops one
    // it cannot run, so the launch drops it too: the model's own default then
    // applies. Only ever removes (the value was allowlisted above).
    if (options?.provider === 'codex' && options.codexOptions?.reasoningEffort
        && !codexEffortRuns(getRegistry(), options.codexOptions.model, options.codexOptions.reasoningEffort)) {
      logInfo(`[pty] ${sessionId}: the Codex effort is not one its model runs; starting on the model default`)
      options = { ...options, codexOptions: { ...options.codexOptions, reasoningEffort: undefined } }
    }

    const win = getWindow()
    if (!win) throw new Error('No window available')

    // WP2: main refuses every launch of a provider that is switched off
    // (provider-launch-gate.ts), before anything is installed, prepared,
    // leased or spawned. This is the one path a new launch, a restored
    // session, a Restart, Ask Conductor and a multi-spawn all take
    // (TerminalView's spawn), and the one an SSH session that runs Claude on
    // the remote takes -- a reattach included: its ladder starts a fresh
    // `claude --continue` when the remote session is gone, which main cannot
    // know beforehand, so it is refused too (the remote session is left
    // running, to reattach once the provider is on). A shell-only SSH
    // session's "Launch Claude" is refused at SSH_FLOW_LAUNCH_CLAUDE below.
    // Answered, never thrown: the renderer says why in the tab and keeps the
    // session.
    //
    // The boundary: a terminal-only session runs no provider and is never
    // refused. It runs whatever the user types, `claude` included; that is the
    // user's own command in their own shell, not a launch the app starts.
    // Except a sign-in tab on this computer (nubbymong/aicc_planning#458): the
    // app starts Claude Code in it, so it is a launch of the provider the
    // rule gives (local-sign-in-tab.ts, which asks the provider registry:
    // Claude Code's alone) for this rule and for the holds below (the Claude
    // Code lookup above all, so its line names the Claude Code found without
    // a walk of PATH in place). It counts as Claude Code in use while it
    // waits and while it runs, so switching Claude Code off is refused all
    // that time: while a hold below keeps it waiting (beginSpawnPreparation
    // is handed this same launchProvider), while pty-manager holds it for the
    // project check, and for as long as its PTY is open (pty-manager
    // registers it with `signInProvider`). pty-manager asks the same rule
    // before it starts Claude Code in the tab: never in an elevated one.
    const signInProvider = localSignInProvider(options)
    const localSignIn = signInProvider !== null
    const launchProvider = options?.shellOnly ? signInProvider : (options?.provider ?? 'claude')
    if (launchProvider) {
      const refused = providerLaunchRefusal(launchProvider)
      if (refused) return { started: false as const, refused }
    }
    // P3.13 (row 72): a config that is not Multi Spawn runs one copy at a
    // time, and main holds it to that here, as the renderer's own launch
    // surfaces do. Asked and, when it passes, claimed in this same tick,
    // before anything is installed, prepared, leased or spawned, so a second
    // copy asked for meanwhile finds the first (launch-one-at-a-time.ts). The
    // provider rule above comes first: a provider that is off says so.
    const configClaim = claimConfigLaunch(sessionId, options, { savedConfigs: () => readConfig('configs'), isLive: (id) => isSessionLiveOrStarting(id) })
    if ('refused' in configClaim) return { started: false as const, refused: configClaim.refused }
    claim.ticket = configClaim.ticket
    // A new spawn of this id replaces whatever ran under it before: an
    // accepted SSH "Launch Claude" of the old PTY no longer counts.
    sshClaudeLaunches.delete(sessionId)
    if (options?.shellOnly && options.ssh) sshShellSessions.add(sessionId)
    else sshShellSessions.delete(sessionId)

    // WP2: a spawn that is to run on another machine is refused HERE, before
    // anything is installed, loaded or leased for it, when its provider's
    // sessions do not run there -- by the provider's `session.ssh` capability,
    // not its name, so every provider is asked the same question. Asked about
    // the provider an SSH launch starts and, for a terminal tab over SSH,
    // about the one it names when it names one. With no accounts service to
    // ask, the registry's own declaration answers, so a provider that declares
    // sessions on another machine is not refused for want of the service, and
    // one that declares none (or is not registered) still is.
    // 2.1.3-beta.25 phase 2 (aicc_planning#481): Codex declares them, through
    // the session helper only (pty-manager's SSH branch never starts it the
    // usual way). Nothing of this computer's Codex is prepared for such a
    // spawn: no account lease, realm or executable here. It runs on its Codex
    // account signed in on the machine (its providerAccountId, bound there by
    // remote-helper/index.ts, plan phase 4), or on the machine's own sign-in.
    const codexSession = options?.provider === 'codex' && !options.shellOnly && !options.ssh
    const remoteProvider = options?.ssh ? (options.provider ?? launchProvider) : null
    if (remoteProvider) {
      const service = getAccountsService()
      const refused = service ? service.remoteLaunchRefusal(remoteProvider)
        : providerCapability(remoteProvider, 'session.ssh').enabled ? null : { message: 'Accounts are not ready yet.' }
      if (refused) throw new Error(`${tryGetProviderPackage(remoteProvider)?.displayName ?? remoteProvider} session refused: ${refused.message}`)
    }

    // A spawn that awaits work in main first -- a Codex account launch, the
    // holds below -- is registered with pty-manager for the wait, so a
    // close, a sweep or a newer spawn of this session supersedes it (see
    // beginSpawnPreparation). A spawn that awaits nothing goes straight on.
    // A Claude Code version pinned in an older release is not used
    // (2.1.1-beta.3): every launch runs the installed Claude Code, so nothing
    // is installed or checked for the pin, and a launch never waits for it.
    // ADR-009 round 1 (PR 4): an Ask spawn waits too, for the runs in the help
    // folder to end before it is rebuilt (below); while it waits, the end of
    // the tab's own previous run is this spawn's to supersede, as a prepared
    // Codex spawn's is.
    const askSpawn = options?.isAsk === true && !options.shellOnly
    // A local Claude session that names no account runs on the primary
    // account (pty-manager). While the start's profile steps, which make the
    // first one from the user's own sign-in, are still to run, it waits for
    // them as a prepared spawn (a close or a newer spawn of the tab
    // supersedes it meanwhile), so it starts on that account.
    const holdForStartSteps = launchProvider === 'claude' && !options?.ssh && !options?.profileId && startProfileStepsPending()
    // A local Claude Code or Codex launch while the start's check of the
    // resources folder's scripts folders, and the deploys into them, still
    // run (script-folders.ts) waits for them, bounded, as a prepared spawn,
    // so a tab restored at start gets its status line, resume list and hooks;
    // past the bound (SCRIPT_FOLDERS_LAUNCH_WAIT_MS, counted from this
    // launch's own ask) it starts without them. A sign-in tab is not held for
    // them: its line runs no script of the app's (local-sign-in-tab.ts
    // localSignInLine: no --settings, so no status line of the app's, and no
    // resume list).
    const holdForScripts = launchProvider !== null && !options?.shellOnly && !options?.ssh && scriptFoldersPending()
    // On Windows, while the start still looks for Claude Code
    // (claude-start-lookup.ts: its walk of PATH and, when that finds none,
    // the PATH refresh, the first Claude Code lookup and the version probe):
    // a local Claude launch waits for it, bounded, as a prepared spawn, so a
    // tab restored at start names the Claude Code they find; past the bound,
    // and once the start's deadline has passed, it resolves as any launch.
    //
    // And at any later time (claude-launch-walk.ts): a local Claude launch
    // with no recent answer about Claude Code to read (or, when it opens the
    // resume list, about node.exe) would walk PATH for it in place, where a
    // folder on a share that does not answer holds the whole main process.
    // It waits instead, as a prepared spawn, for that walk made off the
    // event loop, at most until the walk's deadline, then names what the
    // walk found or is refused: as before when Claude Code is in no folder,
    // and saying so when a PATH folder did not answer in time. With a recent
    // answer kept, the usual case, nothing is held.
    //
    // Whenever the resume list is asked for, whether or not a conversation
    // to resume is named too: a named one whose transcript or folder is
    // gone is dropped by the PTY manager, and the launch then opens the
    // list after all (a restored tab asks for both).
    const localClaudeLaunch = launchProvider === 'claude' && !options?.ssh
    const opensResumeList = options?.useResumePicker === true
    const holdForClaudeLookup = localClaudeLaunch && (claudeStartLookupPending() || claudeLaunchWalkPending(opensResumeList))
    // 2.1.3-beta.5: an elevated terminal on Windows starts gsudo by its full
    // path. With no answer about gsudo.exe kept, it waits, bounded, as a
    // prepared spawn, for the look made once off the event loop (gsudo-lookup.ts),
    // so PATH is not walked for it in place, where a folder on a share that
    // does not answer holds the whole main process.
    const elevatedWindowsShell = options?.shellOnly === true && !options.ssh && process.platform === 'win32'
      && ((options as { elevated?: boolean }).elevated ?? options.terminalOptions?.elevated) === true
    const holdForGsudo = elevatedWindowsShell && launchLookupsArmed() && !gsudoAnswerKept()
    // aicc_planning#451: on Windows, a local Claude Code session start waits,
    // as a prepared spawn, while what its spawn needs owner-only is made
    // ready off the main thread (spawn-folders-ahead.ts): since 2.1.3-beta.35
    // (planning #579) the owner-only files its token files are written into
    // (hooks/session-token-files.ts; ~/.claude itself is not made owner-only
    // by anyone), and the canvas plugin's tree. The spawn's own writers start
    // no icacls: a token with no such file ready is not written, and a plugin
    // not ready is left out of that launch. Only a session start writes
    // them: a sign-in tab counts as a Claude Code launch above, but it is
    // terminal-only and writes none of them, so it never waits for them.
    const startWritesSpawnFolders = localClaudeLaunch && !options?.shellOnly
    // Review round 2 (planning #579): the start sets aside every owner-only
    // file its spawn and its holder's launch will write a token into, now
    // when they are to hand; otherwise it is held for them below, and starts
    // only once it has them or the batch made for them failed
    // (spawn-folders-ahead.ts). Tabs started together (a restore, Start the
    // rest) each get every file. Round 3: a tab whose session the update kept
    // sets aside a whole start's too: its take-over can be refused (another
    // account, the helper updating), and the start then goes on as a fresh
    // launch that writes them all.
    const tokenStart: StartTokenFiles | undefined = startWritesSpawnFolders ? startTokenFiles(sessionId) : undefined
    const holdForSpawnFolders = startWritesSpawnFolders && (spawnFoldersWantHardeningAhead() || !reserveStartTokenFilesNow(tokenStart!))
    // planning #556 (beta.32 lane L3b): on Windows, the first start of a tab
    // Resume restored, asked while the FIRST reading of the PowerShell profile
    // runs (login-env.ts), would go through PowerShell for the tab's whole
    // life (PROFILE_NOT_READ_YET). It waits for that reading instead, bounded
    // (PROFILE_FIRST_READ_WAIT_MS), as a prepared spawn, and starts directly
    // with it; past the bound it goes through PowerShell (D27). Only a start
    // that would go direct (claudeStartWouldGoDirect): with the switch "Start
    // in PowerShell" on, or an npm claude.cmd, a start goes through PowerShell
    // whatever the reading says, and is not held for it. A start whose Claude
    // Code is not known yet is held for the start's look for it (above), and
    // asked again once that has answered (the hold below). A new tab, a
    // Restart and any later start are never held for the reading
    // (restoredTabsNotStarted); nor are a sign-in tab and a terminal-only tab,
    // which start no Claude Code session; nor is a tab a session the update
    // kept waits for (keptForItsTab): that start takes the running session
    // over and makes no PowerShell decision, so the reading is never used. An
    // answer not known yet with no look for it under way is not held either:
    // there is nothing to wait for before the rule can be asked.
    const restoredStart = restoredTabsNotStarted.delete(sessionId)
    const profileReadCouldMatter = startWritesSpawnFolders && restoredStart && profileReadPending() && !keptForItsTab(sessionId)
    const wouldGoDirect = profileReadCouldMatter ? claudeStartWouldGoDirect() : false
    const holdForProfileRead = wouldGoDirect === true || (wouldGoDirect === undefined && holdForClaudeLookup)
    const preparation = codexSession || askSpawn || holdForStartSteps || holdForScripts || holdForClaudeLookup || holdForGsudo || holdForSpawnFolders || holdForProfileRead ? beginSpawnPreparation(win, sessionId, launchProvider) : null
    // PR-level ADR-009 round 1 (B1): once that preparation is cancelled or
    // superseded, this spawn's ticket stops counting as one under way.
    if (preparation) noteConfigLaunchPreparation(configClaim.ticket, () => preparation.current)
    /** For a launch that was held and is still wanted (its preparation is
     *  the current one): why its provider may not start now, asked again
     *  after a wait, or null. A launch that was not held has waited for
     *  nothing since the rule at the top; one closed or superseded starts
     *  nothing anyway, and is not asked about. */
    const heldLaunchSwitchedOff = (): ReturnType<typeof providerLaunchRefusal> => (preparation?.current && launchProvider ? providerLaunchRefusal(launchProvider) : null)
    let codexLease: AccountLease | undefined
    let carry: RespawnCarry | undefined
    try {
      // Resolve SSH credentials in the main process (never transit through renderer).
      // terminalSecret is stripped up front: this object is forwarded to spawnPty
      // verbatim (the zod parse result is intentionally discarded), so a field the
      // schema doesn't declare would otherwise flow straight through from the
      // renderer. Only the keychain lookup below may set it.
      // rc.15 review R3: refreshAwaited is main-internal (the deferred re-entry
      // after a profile refresh wait) -- a renderer that set it would skip the wait.
      // The same for projectGate, the project-settings verdict the deferred
      // re-entry carries: a renderer that sent `projectGate: { status: 'clean' }`
      // reached spawnPty with the gate already "answered" and the launch went
      // ahead in a directory nobody had scanned (adversarial review, BLOCKER).
      // Every main-internal re-entry field is deleted here, by name, because the
      // parse result is discarded and the raw object is what spawnPty receives.
      let resolvedOptions: typeof options = options ? { ...options, terminalSecret: undefined, commandSecrets: undefined } : options
      if (resolvedOptions) {
        for (const mainInternal of MAIN_INTERNAL_SPAWN_FIELDS) delete (resolvedOptions as Record<string, unknown>)[mainInternal]
        // Review R-3: an opening question rides only a launch made as Ask
        // Conductor, on either assistant (each branch of pty-manager holds
        // the same rule); on any other it is dropped here, and the log says
        // so in a fixed sentence, never the question.
        if (resolvedOptions.askPrompt !== undefined && resolvedOptions.isAsk !== true) {
          logWarn(`[pty] Session ${sessionId}: an opening question on a launch that is not Ask Conductor's is dropped`)
          delete (resolvedOptions as Record<string, unknown>).askPrompt
        }
      }
      // An SSH block is bound to the config it names, ON DISK: the request must be
      // that config's own (host/port/username/remotePath/postCommand) or the spawn
      // is refused. Main trusting the renderer to pair a config's stored password
      // with the host the renderer chose let a compromised renderer point a
      // config's password at an attacker host (private advisory, 2026-08-22). The
      // resolved block is built FROM the saved config, so nothing the renderer
      // added rides along; credentials are injected only for a bound spawn.
      if (options?.ssh && options.configId) {
        // #86: the partner terminal of an SSH session is a PLAIN shell on the
        // config's own host: bound to the same saved host, port and user, with
        // no post-connect command, no container runtime and no persistence
        // (bindSshToSavedConfig's plainShell). The sudo secret exists only for
        // a post-connect command, which a plain shell never runs, so it is not
        // read for one.
        const plainShell = options.shellOnly === true && isPartnerPtyId(sessionId)
        const bound = bindSshToSavedConfig(options.ssh, options.configId, readConfig('configs'), { plainShell })
        if (!bound.ok) {
          logWarn(`[pty] SSH spawn refused: ${bound.reason}`)
          throw new Error(`SSH spawn refused: does not match a saved config (${bound.reason})`)
        }
        // bindSshToSavedConfig pins the spawn to the SAVED config's host/user/port;
        // the credential invalidation in config-handlers (config:save) is what keeps
        // that saved identity honest, dropping `<id>` / `<id>_sudo` the moment a
        // renderer rewrites the host/username/port. So a redirected credential is
        // already gone before it could be loaded here — no extra guard at this read.
        const password = loadCredential(options.configId) ?? undefined
        const sudoPassword = plainShell ? undefined : loadCredential(options.configId + '_sudo') ?? undefined
        // 2.1.3-beta.31 (plan step L10.2): the bound block is rebuilt from
        // the saved config and copies its Remote OS (spawn-credential-binding.ts),
        // so the resolved one is laid over it again. From here the usual
        // path's setup pick, its folder refusal, the tmux rule, the partner
        // folder and a live session's End follow it without edits.
        const sshWithCreds: SSHOptions = { ...withResolvedRemoteOs(bound.ssh, systemsNow()), password, sudoPassword }
        resolvedOptions = { ...resolvedOptions, ssh: sshWithCreds }
      } else if (options?.ssh) {
        // No configId: nothing is loaded from the keychain, so there is no stored
        // secret to misdirect. Runs unbound with no credentials, as before,
        // with the remote OS the door checked it by (2.1.3-beta.31, L10.2).
        const sshNoCreds: SSHOptions = { ...withResolvedRemoteOs(options.ssh, systemsNow()), password: undefined, sudoPassword: undefined }
        resolvedOptions = { ...resolvedOptions, ssh: sshNoCreds }
      }

      // Terminal-only secret argument: resolved HERE, in main, straight from the OS
      // keychain — the value never transits the renderer and is never persisted to
      // the config file (same posture as the SSH credentials above). Injected only
      // when the SAVED config is terminal-only with a secret on record AND the
      // requested command line is the saved one, so a compromised renderer cannot
      // borrow a config's secret for a command line of its own (private advisory,
      // 2026-08-22).
      if (options?.shellOnly && options.configId && options.terminalOptions?.hasSecretArg
          && argSecretAllowed(options.terminalOptions, options.configId, readConfig('configs'))) {
        const argSecret = loadCredential(options.configId + '_argsecret') ?? undefined
        if (argSecret) resolvedOptions = { ...resolvedOptions, terminalSecret: argSecret }
      }

      // Command-button secrets: every LOCAL shell spawn (the partner pane, or the
      // main pane of a terminal-only config) gets the secrets of the commands
      // visible to it -- the Global ones, plus its config's when it has one -- as
      // env vars, so a button can type a reference instead of the value. Resolved
      // HERE from the commands file on disk and the keychain; the renderer's copy
      // of the commands list is never consulted, because it could name any id it
      // liked. No secrets for a Claude spawn (a reference typed into the TUI is
      // just text to Claude) and none for an SSH spawn (the env never leaves this
      // PC, and decrypting for it would be for nothing). A shell with no config
      // (Ask Conductor's partner) still gets the Global ones: a Global button runs
      // in every session it can run in (ADR-018 D5), and without this it would
      // type a reference to nothing. (ADR-009 pass on #386.) Except the
      // transient install/update tab, which asks for none
      // (terminalOptions.noCommandSecrets): the install script it runs is a
      // third party's, so the secrets are left out of the environment it
      // inherits. That keeps them out of its way; it is not a boundary against
      // a script running as the same user. Asking can only take secrets away,
      // so it is honoured as sent. A sign-in tab gets none either: it runs
      // Claude Code, and none go to a Claude spawn (localSignIn above).
      if (options?.shellOnly && !options.ssh && !localSignIn && options.terminalOptions?.noCommandSecrets !== true) {
        const secrets = collectCommandSecrets(readConfig('commands'), options.configId, loadCredential)
        if (Object.keys(secrets).length > 0) resolvedOptions = { ...resolvedOptions, commandSecrets: secrets }
      }

      // The holds decided above, side by side (aicc_planning#513), so a launch
      // waits for the longest of them, not for their sum: each waits for work
      // of its own that none of the others reads or writes (the scripts
      // folders, the start's profile steps, the start's look for Claude Code,
      // the spawn's folders, the look for gsudo.exe). One after another, a
      // first tab at start paid every bound in turn. The price, decided in
      // #513 (CONTEXT.d/2026-12-03-b28-snap-d1-holds.md): pty-manager reads
      // the scripts at the spawn, not when their wait ends. One after
      // another, the other holds came after a scripts wait that ran out its
      // bound, and a check that ended while they ran still reached the
      // launch. Side by side, that time is the saving: a check that ends in
      // it no longer reaches the launch, which starts without its scripts
      // unless the hook folders' wait below covers it.
      // The start's look and the launch's own walk of PATH stay one after the
      // other (the start can bring PATH up to date, and the walk is for the
      // PATH it leaves). What can have changed while they ran is asked again
      // below, once all of them are over (the spawn's folders, the walk of
      // PATH). Each is timed (heldFor). The scripts folders come before a
      // Codex launch's own wait for its hook folders below: the start wires
      // those only after the scripts folders' check and the deploys
      // (index.ts). When the scripts wait saw them end, the hook folders' wait
      // covers its own work alone; when it ran out its bound first, the hook
      // folders' wait, bounded from its own call, covers what is left of the
      // check and the deploys too.
      //
      // The session folders have one bound for the whole launch,
      // SPAWN_FOLDERS_WAIT_MS across every wait it makes for them (its hold
      // here and the ask again below), never a fresh one per ask: the ask
      // again joins the same work (the same icacls runs, the same rebuild of
      // the plugin), so a fresh bound would hold a start whose work did not
      // answer twice as long for it. A launch whose wait ran out its bound is
      // not held for them again; one whose folders were done in time, and
      // came to want doing again while it waited for a longer hold, waits at
      // most what is left. Counted as time spent waiting for the folders, not
      // from the first wait's start: before #513 the folders' one wait came
      // after every other hold, so a launch held for a longer one still had
      // folders wanted by then done off the main thread, and it still does.
      //
      // A start's token files (`start`, review round 2, planning #579) are
      // not cut short by that bound: the wait for them ends once they are set
      // aside or the batch made for them failed, with a bound of its own
      // (session-token-files.ts TOKEN_FILES_WAIT_MS).
      let spawnFoldersWaitLeftMs = SPAWN_FOLDERS_WAIT_MS
      const waitForSpawnFolders = async (start: StartTokenFiles | undefined): Promise<void> => {
        const began = performance.now()
        let inTime = false
        await heldFor(sessionId, "the session folders' owner-only step",
          hardenSpawnFoldersAhead(spawnFoldersWaitLeftMs, start).then((ended) => { inTime = ended }), () => !inTime)
        spawnFoldersWaitLeftMs = inTime ? Math.max(0, spawnFoldersWaitLeftMs - (performance.now() - began)) : 0
      }
      const holds: Array<Promise<void>> = []
      if (holdForScripts) holds.push(heldFor(sessionId, "the scripts folders' check", awaitScriptFolders(), scriptFoldersPending))
      if (holdForStartSteps) holds.push(heldFor(sessionId, "the start's profile steps", startProfileStepsSettled(), startProfileStepsPending))
      const claudeLookupHold = holdForClaudeLookup ? (async () => {
        await heldFor(sessionId, "the start's look for Claude Code", awaitClaudeStartLookup(), claudeStartLookupPending)
        await heldFor(sessionId, 'the walk of PATH', awaitClaudeLaunchWalk(opensResumeList), () => claudeLaunchWalkPending(opensResumeList))
      })() : null
      if (claudeLookupHold) holds.push(claudeLookupHold)
      if (holdForSpawnFolders) holds.push(waitForSpawnFolders(tokenStart))
      // The first reading of the PowerShell profile (holdForProfileRead
      // above), once the Claude Code this start runs is known: the rule is
      // asked again after the look for it (and the switch read again), so a
      // claude.cmd it names, a switch turned on meanwhile, or a session kept
      // for the tab meanwhile, waits for no reading. Bounded from here
      // (PROFILE_FIRST_READ_WAIT_MS); the reading itself began at the app's
      // start and has its own bound.
      if (holdForProfileRead) {
        holds.push((async () => {
          if (claudeLookupHold) await claudeLookupHold
          if (claudeStartWouldGoDirect() !== true || keptForItsTab(sessionId)) return
          await heldFor(sessionId, 'the first read of the PowerShell profile', awaitProfileRead(), profileReadPending)
        })())
      }
      // The elevated terminal's look for gsudo.exe (holdForGsudo above),
      // bounded by its own deadline; past it the launch is refused by
      // buildClaudeLocalSpawn, never by a walk in place.
      if (holdForGsudo) holds.push(heldFor(sessionId, 'the look for gsudo.exe', gsudoLookAnswered(), () => !gsudoAnswerKept()))
      // Only when something holds: a launch held for nothing goes on in the
      // same tick, as before, so a copy asked for in the same tick finds it
      // started (the one-at-a-time rule, launch-one-at-a-time.ts).
      if (holds.length > 0) await Promise.all(holds)

      // WP2 (plan A10): a Codex session runs in its account's realm -- the
      // account the request names, else the provider default -- validated,
      // leased and prepared by the accounts service, which refuses visibly
      // rather than fall back to another account or the ambient home. The
      // lease passes to pty-manager with the spawn; until pty-manager takes it,
      // a failure here releases it. A Codex session here is one on this
      // computer only (codexSession: an SSH spawn of Codex runs on its
      // machine's own sign-in, 2.1.3-beta.25 phase 2), so none below is remote.
      if (codexSession) {
        const service = getAccountsService()
        if (!service) throw new Error('Codex session refused: accounts are not ready yet.')
        const prepared = await service.prepareLaunch({
          kind: 'session',
          providerId: 'codex',
          ownerId: `${sessionId}:${++codexLaunchSeq}`,
          sessionId,
          ...(options?.providerAccountId !== undefined ? { providerAccountId: options.providerAccountId } : {}),
          ...(options?.acknowledgeRealmOnly === true ? { acknowledgeRealmOnly: true } : {}),
          remote: false,
        })
        if (!prepared.ok) throw new Error(`Codex session refused: ${prepared.message}`)
        codexLease = prepared.lease
        resolvedOptions = {
          ...resolvedOptions,
          codexLaunch: {
            lease: prepared.lease, executable: prepared.executable, env: prepared.env, sessionsDir: prepared.sessionsDir,
            // WP2 PR 4, P4.1: the account's Codex folder, for the launch's
            // canvas skills (question 5).
            home: prepared.home,
            // Review A-2: app-managed or this computer's own sign-in.
            ownership: codexAccountOwnership(service, prepared.lease.accountId),
          },
        }
        // P3.6 (row 22): a respawn of this session on another account
        // carries the conversation it is on into that account first, once
        // its previous process has ended (carryForRespawn). Only when the
        // launch resumes the kept conversation (pty-manager's rule): one
        // that names its own (a restored tab) or opens the picker has none
        // to carry. planning #533 (plan D32): nor does one that starts a new
        // conversation (freshConversation): nothing is copied into the
        // other account.
        if (!options?.resume && !options?.useResumePicker && options?.freshConversation !== true) carry = await carryForRespawn(sessionId, prepared.lease.accountId, service, () => !preparation || preparation.current)
        if (carry?.fresh) resolvedOptions = { ...resolvedOptions, codexLaunch: { ...resolvedOptions!.codexLaunch!, freshConversation: true } }
        // P3.10 round 4 (P1): a local launch waits, bounded, for the hook
        // folders (prepared asynchronously; a no-op while ready), so a tab
        // restored at start has its hooks; past the bound it starts without.
        // Round 5 (G4): only while the Hooks gateway listens (otherwise the
        // launch gets no hooks whatever the folders).
        if (getGateway()?.status()?.listening === true) await awaitCodexHookFolders()
        // 2.1.3-beta.5: on macOS and Linux a launch that opens the resume list
        // runs it on the node the user's login shell names. That shell is asked
        // once, here, off the event loop, and the launch reads the answer kept
        // (providers/codex/spawn.ts resolveNodeExe), where it used to start
        // the shell in place and hold the main process for as long as its
        // start-up files took. Asked through the provider, nothing on Windows.
        if (options?.useResumePicker === true && process.platform !== 'win32') {
          await tryGetProvider('codex')?.warmResumeListNode?.()
        }
        // 2.1.3-beta.6: a launch that resumes a conversation compares the
        // folder it ran in with the tab's folder by real path too (a
        // symlinked folder, a Windows junction), and checks that the tab's
        // folder is a folder and not the home folder or above it. The real
        // paths and those checks are asked of the disk here, off the event
        // loop and each bounded, and the launch reads the answer kept
        // (providers/codex/rollout-lookup.ts warmCodexResume). The walk of
        // the sessions folder itself is synchronous, as it was in the
        // builder; it is made here once, and again in the builder only if
        // the answer was not read. The conversation is the one pty-manager
        // resumes: the request's own, else on a restart the one the tab is on
        // (never after the picker, or a respawn that starts a new
        // conversation). Best-effort: with no answer kept the launch
        // compares the exact spelling and asks the disk in place, as before.
        if (options?.isAsk !== true) {
          try {
            const resumeTarget = options?.resume ?? (options?.useResumePicker || carry?.fresh === true ? undefined : getKeptCodexConversation(sessionId))
            if (resumeTarget) await tryGetProvider('codex')?.warmResumeLookup?.(resumeTarget, prepared.sessionsDir, sessionId, options?.cwd)
          } catch { /* the exact spelling then */ }
        }
      }

      // Every hold above is over by here, so nothing starts for a tab closed
      // meanwhile (the check below).
      //
      // The spawn's folders (holdForSpawnFolders above), made owner-only off
      // the main thread before the spawn writes into them. Asked again here,
      // as the walk below is, for a session start held for any wait above,
      // not only one held for this: what was true when the hold was decided
      // can have changed while the launch waited for something else (a
      // folder's ten minutes as proven have run out, or another start has
      // begun the plugin's rebuild, which this one then joins rather than
      // wiping the tree under it at its spawn). Only what is still wanted is
      // done, and nothing once all of it is done. It waits at most what is
      // left of the launch's one bound for its folders (spawnFoldersWaitLeftMs
      // above: SPAWN_FOLDERS_WAIT_MS, one icacls run's time limit and as long
      // again, less what its hold above waited), and not at all when that
      // hold ran out the bound; past it the launch goes on, and the spawn's
      // writers start no icacls (planning #579: a token with no owner-only
      // file ready is not written, the session starts without it). Before the walk
      // below, not after it, so the walk is asked once this wait is over too.
      //
      // Its token files are asked again here too (review round 2, planning
      // #579): topped up from what is to hand, else waited for, whatever is
      // left of the folders' bound; not again once this start's batch has
      // failed.
      if (preparation && startWritesSpawnFolders) {
        const tokensNow = startTokenFiles(sessionId)
        const tokensShort = !startWithoutTokenFiles(sessionId) && !reserveStartTokenFilesNow(tokensNow)
        if (tokensShort || (spawnFoldersWaitLeftMs > 0 && spawnFoldersWantHardeningAhead())) await waitForSpawnFolders(tokensShort ? tokensNow : undefined)
      }
      // Then the launch's own walk of PATH, when it has one to make by now:
      // an answer the start kept meanwhile is read, and nothing is walked.
      // Asked again here, after every wait above, for any launch held for
      // any of them: an answer that was recent when the hold was decided
      // can have run out while the launch waited for something else. Never
      // side by side with the start's own look: that one first, then this.
      if (preparation && localClaudeLaunch) await heldFor(sessionId, 'the walk of PATH', awaitClaudeLaunchWalk(opensResumeList), () => claudeLaunchWalkPending(opensResumeList))

      // Closed, swept or superseded while it was prepared: start nothing, and
      // SAY so. The renderer holds any pty:exit that arrives while its own
      // spawn is in flight (the replaced run's late or synthetic exit), and
      // applies it only when this request started nothing -- which, without
      // this answer, it cannot tell from a spawn that went ahead.
      //
      // Or its provider was switched off while it was held. The rule at the
      // top was asked before every wait above, and they can take most of a
      // minute between them (the scripts folders, the start's steps and its
      // own wait, the walk of PATH): a launch still wanted asks it again
      // here, after the last of them, and one that is refused now starts
      // nothing and says why, as at the top (provider-launch-gate.ts).
      const switchedOff = heldLaunchSwitchedOff()
      if (preparation && (!preparation.current || switchedOff)) {
        if (!switchedOff) logInfo(`[pty] Session ${sessionId}: closed or superseded while its spawn was prepared -- not spawning`)
        // A start refused while it is still the tab's newest gives its set
        // back (review round 3, planning #579); one closed or superseded does
        // not: a newer start of the tab shares the set by its session id.
        if (switchedOff && startWritesSpawnFolders) giveBackStartTokenFiles(sessionId)
        codexLease?.release()
        preparation.abandon()
        return switchedOff ? { started: false as const, refused: switchedOff } : { started: false as const }
      }

      // Agent Canvas UAT roots are NOT registered here any more (adversarial
      // review, 2026-08-15 — BLOCKER 1). This site registered the RAW
      // `options.cwd` and `options.resume.cwd` strings, neither of which had been
      // through `resolveCwd` or `isHomeOrAncestor`, so a config whose
      // workingDirectory was '.', empty or stale allowlisted the home directory
      // and `~/.ssh`, `~/.claude`, `~/.aws` became servable. Worse,
      // `resume.cwd` is read verbatim out of a transcript JSONL
      // (transcript-discovery.getCwdFromTranscript), a file the agent can WRITE —
      // so the model named its own allowlist entry.
      //
      // Registration now happens in pty-manager, after the spawn, against
      // `resolveCwd(options.cwd)` — the session's CONFIGURED project directory —
      // with the same home-directory refusal codex_review has carried since #188.
      // Explicitly NOT the post-resume-override launch cwd: that value is
      // `target.cwd`, i.e. transcript content, so registering it would have
      // laundered the same model-chosen path through a different file (second
      // pass, 2026-08-15). Only the configured directory may become a served root.
      if (!options?.ssh) {
        // Canvas continuity: stamp this session's work identity so it can find
        // (and resume) work stranded by a previous session of the same
        // conversation / project (the VM "repush" bug, 2026-08-14). LOCAL
        // sessions only — an SSH session's cwd names a path on the REMOTE
        // machine. These stamps LABEL a canvas (ordering, the resume list, the
        // audit line); they never authorize a read.
        noteSessionSpawnForCanvas(sessionId, {
          cwd: options?.resume?.cwd ?? options?.cwd,
          resumeUuid: options?.resume?.uuid,
          // The config's display name, for the Testing pack's generated title
          // (M3). A label like the two above it: it names a run for the user and
          // authorizes nothing.
          configLabel: options?.configLabel,
          // The config's STABLE id (M4). It is what lets the Library resolve the
          // config's CURRENT name at read time, so renaming a config renames
          // every row rather than leaving frozen labels behind. A lookup key into
          // the user's own configs.json — never a serving or authorization key,
          // and the canvas layer re-checks its shape before recording it.
          configId: options?.configId,
          // The ACCOUNT this session runs, for the audit line. Only the profile's
          // DISPLAY NAME is ever resolved from it (never the email), and only for
          // a profile session — see accountDisplayNameFor. Display metadata: the
          // account decides nothing about a canvas (ADR-017).
          profileId: options?.profileId,
        })
      }

      // WP2 PR 4, P4.3 (row 53): every Ask Conductor launch reads the help
      // folder as exactly the app's own files. A Codex session may write there
      // (Codex grants its sandbox the working folder, and the session that
      // answers its first-launch screens holds no preset: PB8, 9.6 items 21
      // and 22), so the folder is rebuilt here, in main, before EVERY Ask
      // spawn of either assistant -- a first launch, a revive, a Restart,
      // Past discussions, an account switch's remount, a restored tab -- and
      // nothing a session wrote reaches the next. Fails closed: no rebuild, no
      // launch. Last before the spawn, after every wait above.
      if (askSpawn) {
        const resourcesDir = getResourcesDirectory()
        // 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the work
        // ahead of the Ask Conductor mod (Claude Code's version: main's, when
        // that already takes the mod, else read afresh; the mod's folder
        // hardened off the main thread), bounded, beside the wait below and
        // settled with it (ask-mod.ts askModAhead).
        const askAhead = localClaudeLaunch ? askModAhead(resourcesDir) : null
        // ADR-009 round 1 (PR 4): first every run still working in the help
        // folder (either assistant, the tab's own previous run included) is
        // ended and its end waited for, bounded, so nothing writes there once
        // it is rebuilt. One still running at the bound: nothing starts, with
        // the same fixed sentence.
        let ended = false
        try { ended = await endAgentRunsInFolder(helpWorkspaceDir(resourcesDir), ASK_HELP_RUNS_END_WAIT_MS) } catch { ended = false }
        // 2.1.3-beta.35 (planning #579): then, once nothing runs there, the
        // folder is made ready ahead with its hardening off the main thread
        // (help-workspace.ts prepareHelpWorkspaceAhead; armed on Windows
        // only, else nothing), bounded, so the rebuild below starts no icacls.
        if (ended && startWorkOffThreadOnly()) await waitAtMost(prepareHelpWorkspaceAhead(resourcesDir, { appVersion: app.getVersion() }), ASK_HELP_AHEAD_WAIT_MS)
        const askClaudeVersion = askAhead ? await askAhead : null
        // That wait is the last one: closed or superseded during it, or
        // the provider switched off during it, starts nothing, as above.
        const offNow = heldLaunchSwitchedOff()
        if (preparation && (!preparation.current || offNow)) {
          if (!offNow) logInfo(`[pty] Session ${sessionId}: closed or superseded while the help folder's runs ended -- not spawning`)
          if (offNow && startWritesSpawnFolders) giveBackStartTokenFiles(sessionId)
          codexLease?.release()
          preparation.abandon()
          return offNow ? { started: false as const, refused: offNow } : { started: false as const }
        }
        if (!ended) {
          logWarn(`[pty] Session ${sessionId}: a run in the help folder did not end in time; Ask Conductor does not start`)
          throw new Error(ASK_HELP_FOLDER_FAILED)
        }
        let helpDir: string
        try {
          helpDir = ensureHelpWorkspace(resourcesDir, { appVersion: app.getVersion(), atSessionStart: true })
        } catch {
          // A fixed sentence (review RASK-2): ensureHelpWorkspace has logged
          // the cause by its code; the error's own message never reaches the
          // tab or the log.
          throw new Error(ASK_HELP_FOLDER_FAILED)
        }
        // Review RASK-1: and it starts in the folder just rebuilt, whatever
        // folder the tab kept (a Restart, Past discussions, a remount or a
        // restored tab reuse the one it was opened in, which a move of the
        // resources folder leaves behind, unrebuilt, or gone). pty-manager
        // holds a resumed conversation to it too (askLaunchFolderHolds).
        resolvedOptions = { ...resolvedOptions, cwd: helpDir }
        // 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): an Ask
        // Conductor launch on Claude Code on this computer is marked as one
        // (ask-conductor/ask-sessions.ts), with the mod's folder rebuilt for it
        // when its Claude Code takes the mod (ask-mod.ts askModForLaunch); the
        // spawn hands that folder to this session alone. An older or unread
        // Claude Code, or a folder not written, starts plain Ask Conductor.
        // The version is main's last reading when that takes the mod, else the
        // one read afresh ahead (askAhead), or main's past its wait; the
        // folder carries the app's version for the welcome.
        if (localClaudeLaunch) {
          markAskLaunch(sessionId, askModForLaunch({ claudeVersion: askClaudeVersion, resourcesDir, appVersion: app.getVersion() }))
        } else forgetAskLaunch(sessionId)
      } else forgetAskLaunch(sessionId)
      // Review round 2 (planning #579): a start whose token files could not be
      // made (the batch failed, logged by session-token-files.ts) goes on
      // without them, and its tab says so (`withoutAppTools`).
      if (startWritesSpawnFolders && startWithoutTokenFiles(sessionId)) claim.withoutAppTools = true
      // 2.1.3-beta.38 (lane PICKM38): read just before the spawn, where the
      // take-over of a session the helper kept for this tab is decided.
      if (keptForItsTab(sessionId)) claim.keptAtStart = true
      claim.spawnCalled = true
      if (preparation) preparation.spawn(resolvedOptions)
      else spawnPty(win, sessionId, resolvedOptions)
      // P3.13: pty-manager took the spawn the one-at-a-time gate passed. Only this
      // spawn's own ticket is settled; a spawn refused or thrown before here
      // changes nothing the gate holds.
      settleConfigLaunch(configClaim.ticket)
      // 2.1.3-beta.37 (crash recovery, phase 2): a start on This computer of
      // a config, on an account it names, is that config's last account here
      // (config-accounts.ts); a Switch account's restart is one such start. A
      // restored tab's first start only fills an empty entry, unless it names
      // another account than its saved tab did (picked at the restore). Read
      // only: the launch itself is not changed, and the record never stops
      // it. A terminal only tab, Ask Conductor and an SSH start note nothing
      // here (a start through the session helper notes its own there). A
      // registry account named only as the provider default, to carry its
      // acknowledgement (accountFromDefault), is no choice: it is left out, so
      // the config goes on following the default (ADR-041 decision 8). Main
      // honours that marker only when the account is the provider default as
      // main's own registry has it; any other marked start is noted as the
      // choice it is.
      if (!options?.ssh && options?.shellOnly !== true && options?.isAsk !== true && options?.configId && !isPartnerPtyId(sessionId)) {
        try {
          const fromDefault = options.accountFromDefault === true && options.providerAccountId !== undefined && launchProvider !== null
            && isProviderDefaultAccount(getAccountsService(), launchProvider, options.providerAccountId)
          const chosenAccount = fromDefault ? undefined : options.providerAccountId
          noteConfigLaunch({ configId: options.configId, providerId: launchProvider, profileId: options.profileId, providerAccountId: chosenAccount, seedOnly: restoredStart, sessionId })
        } catch { /* a launch is never stopped by the record */ }
      }
      // P3.8 round 3 (PB1): the permissions preset this run launched with,
      // main's record of what it started, so the renderer's pill compares a
      // choice for the next start with what is running.
      const launched = options?.provider === 'codex' && !options?.shellOnly && resolvedOptions?.codexOptions
        ? { codexPreset: resolvedOptions.codexOptions.permissionsPreset }
        : undefined
      // P3.6: what the terminal says when the conversation did not come
      // along whole, from what the launch actually did (it resumed that
      // conversation, from a copy already in the account, or started anew).
      if (carry) {
        const resumed = getKeptCodexConversation(sessionId)?.uuid === carry.uuid
        if (carry.notice) return { started: true as const, carry: { ...carry.notice, resumed }, ...(launched ? { launched } : {}) }
        if (!resumed) return { started: true as const, carry: { code: 'conversation-missing' as const, message: 'The conversation was copied into that account, but the new session did not resume it.', resumed: false }, ...(launched ? { launched } : {}) }
      }
      if (launched) return { started: true as const, launched }
    } catch (err) {
      if (codexLease) {
        // Registered, but the spawn failed after that: a Codex PTY is running
        // that the renderer was told failed. End it; its lease goes with it.
        if (holdsCodexLaunchLease(sessionId, codexLease)) killPty(sessionId)
        // Never taken over by pty-manager: this lease is ours to release.
        else if (!codexLaunchLeaseTaken(codexLease)) codexLease.release()
      }
      preparation?.abandon()
      throw err
    }
  }

  ipcMain.handle('pty:spawn', async (_event, sessionId: string, options?: Parameters<typeof spawnSession>[2]) => {
    const claim: SpawnClaim = {}
    try {
      // aicc_planning #544 part 2 (S34): only a spawn pty-manager took says
      // its saved arguments were left out.
      const result = await spawnSession(sessionId, claim, options)
      return withKeptAtStart(withWithoutAppTools(withExtraArgsLeftOut(result, claim.spawnCalled ? claim.extraArgsLeftOut : undefined), claim.spawnCalled === true && claim.withoutAppTools === true), claim.spawnCalled === true && claim.keptAtStart === true)
    } finally {
      // P3.13 (round 3): a ticket still pending now belongs to a spawn that
      // pty-manager did not take (it threw, or returned early). Forget it. A
      // ticket settled on the way is already gone, so this does nothing then.
      // Round 4: except a spawn that reached pty-manager and left its session
      // live or starting (it returned early on a wait): that counts as a copy
      // (settled). A throw after the PTY was registered ends that run and its
      // session first (S2.6 H3), so its ticket is forgotten here too. A spawn
      // that never reached it is forgotten even when the same session id is
      // live (a forged same-id spawn must not re-point it).
      if (claim.ticket) {
        if (claim.spawnCalled && isSessionLiveOrStarting(sessionId)) settleConfigLaunch(claim.ticket)
        else discardConfigLaunch(claim.ticket)
      }
    }
  })

  ipcMain.on('pty:write', (_event, sessionId: string, data: string) => {
    if (isDebugModeEnabled()) {
      logUserInput(sessionId, data, 'inputBar')
    }
    writePty(sessionId, data)
  })

  ipcMain.on('pty:resize', (_event, sessionId: string, cols: number, rows: number) => {
    resizePty(sessionId, cols, rows)
  })

  ipcMain.on('pty:kill', (_event, sessionId: string, reason?: unknown) => {
    // P3.16a round 2 (Q5): a Restart's kill (its next process follows) is not
    // the session's end; any other kill is a close: the tab's close (plan
    // S2.5.2, closeTab: its run's end as a close, then what the tab holds).
    // Only the exact string 'restart' is a Restart's.
    if (reason === 'restart') killPty(sessionId, { reason: 'restart' })
    else closeTab(sessionId)
    // 2.1.3-beta.17 A2: a remote tab whose start failed is over already, so killPty does not reach it.
    // 2.1.3-beta.19: a Restart keeps the path the tab started on; a close forgets it.
    forgetRemoteHelperTab(sessionId, reason === 'restart')
    sshClaudeLaunches.delete(sessionId)
    sshShellSessions.delete(sessionId)
    // #580: nothing left to deliver a queued canvas marker to. Logged loudly if
    // any were still held, because that is a verdict the agent never heard.
    forgetCanvasMarkers(sessionId)
    // 2.1.3-beta.34: the Ask Conductor mark goes with the tab (a Restart's
    // spawn marks its launch again).
    if (typeof sessionId === 'string') forgetAskLaunch(sessionId)
    // aicc_planning#423: a closed tab never takes over the session an update
    // kept for it (a restored tab not shown yet): it is ended now. A
    // Restart's tab starts again and takes it over then.
    if (reason !== 'restart' && typeof sessionId === 'string') keptTabClosed(sessionId)
    // planning #556 (lane L3b): a restored tab killed before its first start
    // is no longer one the profile's first reading holds.
    if (typeof sessionId === 'string') restoredTabsNotStarted.delete(sessionId)
    // aicc_planning#570: a closed tab's switch carries nothing any more.
    if (reason !== 'restart' && typeof sessionId === 'string') forgetLocalClaudeCarry(sessionId)
  })

  // aicc_planning#423: Resume restored these tabs, and a tab is shown and
  // starts now (the renderer's session-persistence.ts and TerminalView). A
  // session an update kept for a restored tab not on screen waits for that
  // tab with no time limit until it is shown (session-helper/manager.ts
  // restoredTabs and tabShown, through kept-launches.ts), and (B1d) is served
  // its Conductor tool calls meanwhile, with its tab's folder for its canvas
  // roots. The app's window only.
  ipcMain.on(IPC.PTY_TABS_RESTORED, (e, tabs: unknown) => {
    if (!fromApp(e)) return
    const parsed = tabsRestoredSchema.safeParse(tabs)
    if (parsed.success) keptTabsRestored(parsed.data.map(({ id, cwd }) => (cwd === undefined ? { id } : { id, cwd })))
    // 2.1.3-beta.19: an SSH Persistent tab restored with no mark reads as
    // tmux, and so does its config, from now on (not only once it spawns).
    if (parsed.success) noteRestoredRemoteTabs(parsed.data)
    // planning #556 (lane L3b): each tab's first start may wait for the
    // profile's first reading (restoredTabsNotStarted). The renderer sends
    // this in the same turn its store takes the tabs, before any of their
    // views is mounted and asks for its start (session-persistence.ts).
    if (parsed.success) noteRestoredTabsNotStarted(parsed.data.map(({ id }) => id))
  })
  // aicc_planning#515: the start after an update the user chose Save sessions
  // for names at its startup load the tabs its restore brings back once the
  // release notes close. A session the update kept for one of them is taken
  // off its time limit now, and nothing more: its serving starts at the
  // restore's own pty:tabsRestored, when the tab is in the renderer's store
  // (session-helper/manager.ts tabsComingBack). The app's window only.
  ipcMain.on(IPC.PTY_TABS_COMING_BACK, (e, ids: unknown) => {
    if (!fromApp(e)) return
    const parsed = tabsComingBackSchema.safeParse(ids)
    if (parsed.success) keptTabsComingBack(parsed.data)
  })
  ipcMain.on(IPC.PTY_TAB_SHOWN, (e, id: unknown) => {
    if (!fromApp(e)) return
    const parsed = sessionIdSchema.safeParse(id)
    if (parsed.success) keptTabShown(parsed.data)
  })

  ipcMain.on(IPC.PTY_INTEGRITY_REPORT, (_event, report: PtyIntegrityReport) => {
    getPtyIntegrityMonitor()?.recordRendererReport(report)
  })

  // SSH manual-flow controller — renderer drives stage transitions.
  //
  // #86: the partner shell of an SSH session is a PLAIN shell on the host,
  // and that is why the one-at-a-time rule does not count it. It never runs
  // the config's post-connect command and never becomes Claude: main refuses
  // both here, whatever the renderer asks, so the shell the rule let through
  // stays a shell. Typed by the user in that shell, anything
  // is theirs to run, as in any terminal.
  ipcMain.handle(IPC.SSH_FLOW_RUN_POSTCOMMAND, async (_event, sessionId: string) => {
    sessionIdSchema.parse(sessionId)
    if (isPartnerPtyId(sessionId)) {
      logWarn(`[ssh] ${sessionId}: post-connect command refused: a partner shell runs none`)
      return
    }
    getSshFlow(sessionId)?.runPostCommand()
  })

  // "Launch Claude" on the remote starts Claude: a shell-only SSH session's
  // one way to it (pty:spawn never refuses a shell), and a manual-flow Claude
  // session's retry. Refused while Claude Code is off, before the flow writes
  // anything; answered, so the overlay says why. Once accepted for a
  // shell-only session, it counts as Claude in use (countSshClaudeLaunches)
  // in the same step as the check, so a switch-off cannot slip in before the
  // flow types `claude`. A Claude session is counted by pty-manager already.
  ipcMain.handle(IPC.SSH_FLOW_LAUNCH_CLAUDE, async (_event, sessionId: string) => {
    sessionIdSchema.parse(sessionId)
    // #86: a partner shell never becomes Claude (above): nothing is written
    // and nothing is counted. No screen offers it; the overlay is gone once
    // the partner reaches its shell.
    if (isPartnerPtyId(sessionId)) {
      logWarn(`[ssh] ${sessionId}: Launch Claude refused: a partner shell stays a plain shell`)
      return
    }
    const refused = providerLaunchRefusal('claude')
    if (refused) return { refused }
    if (sshShellSessions.has(sessionId)) sshClaudeLaunches.add(sessionId)
    getSshFlow(sessionId)?.launchClaude()
  })

  ipcMain.handle(IPC.SSH_FLOW_SKIP, async (_event, sessionId: string) => {
    sessionIdSchema.parse(sessionId)
    getSshFlow(sessionId)?.skip()
  })

  ipcMain.handle(IPC.SSH_FLOW_GET_STATE, async (_event, sessionId: string) => {
    sessionIdSchema.parse(sessionId)
    // 2.1.3-beta.17 A2: a tab through the session helper has no SSH flow, and the overlay is not shown for it.
    // 2.1.3-beta.19: a kept tab's names the machine that keeps it.
    return getSshFlow(sessionId)?.getState() ?? remoteHelperFlowState(sessionId) ?? { state: 'connecting' }
  })

  // SSH tmux enhancement (item 4): deliberately END a persistent remote session
  // (tmux kill-session + sidecar cleanup over a SEPARATE ssh exec). The renderer
  // still tears down the local PTY itself (killSessionPty) after this resolves.
  //
  // Phase 3.5 adds the DETACHED branch: a remote the user LEFT RUNNING has no
  // live target in main (killPty dropped it, and a restart never had one), so
  // when the payload names a `configId` the target is rebuilt from the SAVED
  // config exactly as SSH_CHECK_DETACHED_LIVE does — host/user/port off the
  // config on disk, secrets straight from that config's own keychain slots. The
  // renderer supplies two ids and nothing else; it can neither name a host nor
  // name the tmux session to kill (that is `ccc-<safeSid(sessionId)>`, derived
  // locally in buildRemoteTmuxKillCommand).
  //
  // Best-effort throughout: an unknown config, a non-SSH config, an unreachable
  // host and an already-dead session all end the same way — nothing thrown at
  // the renderer, which drops the registry entry regardless.
  //
  // The invoke resolves with what End did (SshEndRemoteResult) once the exec
  // finishes; the input is still validated by endRemoteSchema before anything
  // else runs. End reads its target the moment it is called, here, so the
  // renderer callers do not wait for this result before tearing the local
  // session down; they only show the one outcome that needs the user
  // ('container-needs-sudo', readSshEndRemoteResult + the End notice). That
  // makes the call below ORDER-SENSITIVE: nothing may yield (no await) before
  // it, or the renderer's pty kill, sent right after the End call, is handled
  // first, drops the live target, and End finds nothing to end
  // (end-remote-detached-fallback.test.ts pins this).
  ipcMain.handle(IPC.SSH_END_REMOTE, async (_event, payload: unknown): Promise<SshEndRemoteResult> => {
    const parsed = endRemoteSchema.parse(payload)
    const sessionId = typeof parsed === 'string' ? parsed : parsed.sessionId
    const configId = typeof parsed === 'string' ? undefined : parsed.configId
    const fallback = configId ? endTargetFromSavedConfig(configId, sessionId) : undefined
    return typeof parsed !== 'string' && parsed.restart === true
      ? endSshRemoteForRestart(sessionId, fallback)
      : endSshRemoteDetailed(sessionId, fallback)
  })

  // SSH Persistent (resume liveness): is a set of DETACHED `ccc-<sessionId>` tmux
  // sessions still alive on a config's host? The connection target is built
  // ENTIRELY from the SAVED config named by `configId` (host/user/port) with the
  // password from that config's keychain slot — never from the renderer, which
  // supplies only the config id and the candidate session ids. The ids reach the
  // remote host only via safeSid-matched NAMES (probeTmuxLive), never the command.
  // Fail-open: an unknown/non-SSH config, or any exec failure, returns
  // 'unverified' (not "dead"), so a host that is merely asleep is never mistaken
  // for a wiped session.
  ipcMain.handle(IPC.SSH_CHECK_DETACHED_LIVE, async (_event, payload: unknown): Promise<DetachedRemoteLiveness> => {
    const { configId, sessionIds } = checkDetachedLiveSchema.parse(payload)
    const saved = findSavedConfig(readConfig('configs'), configId)
    if (!saved || saved.sessionType !== 'ssh' || !saved.sshConfig) {
      return { outcome: 'unverified', liveSessionIds: [] }
    }
    const s = saved.sshConfig
    // #54: never ask host B about a session that was left on host A. The
    // renderer does not file such a probe any more (matchDetachedRemotes
    // excludes a retargeted entry), so this is the main-side backstop: one
    // queried session recorded elsewhere makes the WHOLE answer 'unverified'
    // (fail-open -- nothing is pruned, nothing is probed on the wrong host)
    // rather than a 'verified' list that would read the missing id as dead.
    const registry = readDetachedRemotesRegistry()
    if (sessionIds.some((id) => recordedDestinationMoved(id, s, registry))) {
      logWarn(`[ssh] checkDetachedLive answered unverified for config ${configId}: a queried session is recorded at a different destination than the config reaches now`)
      return { outcome: 'unverified', liveSessionIds: [] }
    }
    // Same guarantee as pty:spawn / endTargetFromSavedConfig: the config:save
    // credential invalidation drops `<id>` when this config's host/username/port
    // is rewritten, so a redirected password is gone before this read. No extra
    // guard needed here.
    // 2.1.3-beta.19 section 1.2: a session the session helper keeps (a
    // 'helper' entry) is asked of its machine's list mode, one exec, not of
    // tmux. Both halves must answer for the whole to be verified (fail-open).
    const kept = new Set(registry.filter((e) => e.mux === 'helper').map((e) => e.sessionId))
    const keptIds = sessionIds.filter((id) => kept.has(id))
    const tmuxIds = sessionIds.filter((id) => !kept.has(id))
    const target = { username: s.username, host: s.host, port: Number(s.port) }
    const viaList = keptIds.length > 0 ? await remoteHelperLiveness(target, keptIds) : null
    if (viaList && tmuxIds.length === 0) return viaList
    const password = loadCredential(configId) ?? undefined
    const viaTmux = await probeTmuxLive({ ...target, password }, tmuxIds)
    if (!viaList) return viaTmux
    if (viaList.outcome !== 'verified' || viaTmux.outcome !== 'verified') return { outcome: 'unverified', liveSessionIds: [] }
    return { outcome: 'verified', liveSessionIds: [...viaList.liveSessionIds, ...viaTmux.liveSessionIds] }
  })

  // SSH Persistent (resume liveness, TIER 1): is a host answering at all? No ssh,
  // no auth, no credential read — one ICMP echo with a TCP:22 fallback. The
  // renderer supplies the host because the reachability tier is keyed by HOST,
  // not by config (several configs share one box, and one ping serves them all);
  // nothing here is interpolated into a shell, and host-ping.ts refuses anything
  // outside its strict charset before a process is spawned.
  //
  // TWO BOUNDS on top of that charset gate (adversarial review, 2026-09-01):
  //
  //  1. SCOPE. The host must be the host of some SAVED SSH config — the same
  //     trust rule ssh:endRemote and ssh:checkDetachedLive already apply, which
  //     resolve their destination from `readConfig('configs')` and never from
  //     the payload. Without it a compromised renderer owns an outbound probe
  //     primitive (ICMP + a TCP:22 knock at any charset-valid address) running
  //     from the user's machine and network position. An unlisted host is
  //     answered — not thrown at — because the caller is the reachability
  //     scheduler and a throw there is an unhandled rejection every tick; the
  //     `reason` names why so a log can tell it apart from a dead host.
  //
  //  2. CAP. `pingHost` spawns a real `ping` process per call and had no bound,
  //     so a renderer loop was thousands of live subprocesses. Probes are
  //     deduped by host (two callers asking about one box share one probe) and
  //     the number of DISTINCT hosts in flight is capped; over the cap the call
  //     is answered `busy` rather than spawning. Demote-only semantics make both
  //     refusals safe: a not-reachable answer costs a pill, never data.
  //
  // See savedSshPingHosts / PING_MAX_IN_FLIGHT above.
  ipcMain.handle(IPC.SSH_PING_HOST, async (_event, payload: unknown): Promise<HostPingResult> => {
    const { host } = pingHostSchema.parse(payload)
    const key = host.toLowerCase()
    if (!savedSshPingHosts().has(key)) {
      logWarn(`[host-ping] refused a host that is not in any saved SSH config — never spawned`)
      return { host, reachable: false, via: 'none', reason: 'host-not-in-configs' }
    }
    const existing = pingInFlightByHost.get(key)
    if (existing) return existing
    if (pingInFlightByHost.size >= PING_MAX_IN_FLIGHT) {
      return { host, reachable: false, via: 'none', reason: 'busy' }
    }
    // pingHost never throws by contract; the catch is the belt for a future
    // regression, so one bad probe cannot leave a permanent entry in the map.
    const probe = pingHost(host).catch((): HostPingResult => ({
      host, reachable: false, via: 'none', reason: 'probe-failed',
    }))
    pingInFlightByHost.set(key, probe)
    try {
      return await probe
    } finally {
      pingInFlightByHost.delete(key)
    }
  })
}

/** beta.34 S2.1.2 (planning #307 phase 3): whether each of this module's
 *  per-tab stores holds `sessionId`, for the teardown ledger only
 *  (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function ptyHandlerTabStoresForTest(sessionId: string): Readonly<Record<string, boolean>> {
  return { restoredTabsNotStarted: restoredTabsNotStarted.has(sessionId) }
}
