import { ipcMain, BrowserWindow, app, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { spawnPty, writePty, resizePty, killPty, holdsCodexLaunchLease, codexLaunchLeaseTaken, beginSpawnPreparation, isSessionLiveOrStarting, SSHOptions, getKeptCodexConversation, getKeptCodexConversationSource, codexRunEnded, codexConversationHeldElsewhere, endAgentRunsInFolder } from '../pty-manager'
import type { CodexLaunch } from '../pty-manager'
import { closeTab } from '../sessions/close-tab'
import { beforeFolder, beforeLocalNetwork } from '../mac-permission'
import { beginCopy, copyGap, copyHolderSize, copyOf, copySize } from '../session-copy'
import { currentRun, partOf } from '../sessions/session-directory'
import { noteUserKeys } from '../sessions/run-input'
import type { LaunchedRunPart } from '../providers/types'
import { endLeftTmuxSession, endRemoteTmuxTab, forgetRemoteHelperTab, isRemoteHelperTab, machineSystems, noteRestoredRemoteTabs, pressRemoteTab, remoteHelperFlowState, remoteReachView, setRemoteReachSink } from '../remote-helper'
import { handOffAskQuestion, cancelAskQuestion, submitCliCommand, submitPrompt, type PromptButtonMode } from '../session-input'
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
import { providerCapability, requestPartProblems, tryGetProvider, tryGetProviderPackage } from '../providers/core'
import type { ConversationCarryNotice } from '../../shared/providers'
import { DEFAULT_PROVIDER_ID, unavailableAssistantMessage, unavailableAssistantOf, unknownAssistantOf } from '../../shared/providers/ids'
import { forgetCanvasMarkers } from '../canvas/canvas-marker-delivery'
import { logInfo } from '../debug-logger'
import { forStart } from '../log-scope'
import { noteStartFailed, noteStartRefused, noteTabStarted, type StartFailure } from '../log-marks'
import type { StartAsked } from '../log-facts'
import { loadCredential } from '../credential-store'
import { readConfig } from '../config-manager'
import { collectCommandSecrets } from '../command-secrets'
import { bindSshToSavedConfig, argSecretAllowed, findSavedConfig } from '../spawn-credential-binding'
import { logWarn } from '../debug-logger'
import { IPC, ptyEarlierChannel, ptyReplayAtHolderSizeChannel } from '../../shared/ipc-channels'
import { setHeldLinkNotice, setHeldTerminalLostNotice, setLinkRetryNotice, setNotHeldNotice, setReplayAtHolderSizeNotice, setReplayGapNotice, takeNotHeldNote, type HandReconnect } from '../session-helper/helper-pty'
import { sendStartNote } from '../start-notes'
import { CLI_CHECK_WAITING_NOTE } from '../../shared/cli-check-note'
import { heldTerminalForItsTab, keptForItsTab, keptTabClosed, keptTabShown, keptTabsComingBack, keptTabsRestored } from '../sessions/kept-launches'
import { getPtyIntegrityMonitor } from '../services/pty-integrity-monitor'
import type { PtyIntegrityReport } from '../../shared/service-health'
import type { SshRuntime, SshEndRemoteResult, SubmitTextResult, PromptButtonResult } from '../../shared/types'
import { detachedDestinationAgrees, normalizeSshPort } from '../../shared/detached-destination'
import { remoteFolderRefusal, usualPathUserNameProblem, SSH_HOST_RE } from '../../shared/remote-names'
import { withResolvedRemoteOs, type MachineSystem } from '../../shared/remote-os'
import { readDetachedRemotesRegistry } from '../session-state'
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
import { dropResumeAtFreshStart, startsWhenStarted } from '../fresh-conversation'
import { carryForgotten } from '../sessions/carry-doors'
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
// The host is charset-gated here (SSH_HOST_RE) -- no leading `-`, no whitespace -- and the
// session helper's ssh (remote-helper/ssh-exec.ts) re-asserts the same as a
// sink-side backstop (#265).
// `[^-\s]` first char excludes a leading dash and whitespace; `\S*` keeps
// IPv6 (`[::1]`) and internal `-`.
//
// 2.1.3-beta.30 (lane L7 part 2f; the owner's rule of 6 Dec 2026: any legal
// Windows account name and folder works): the user name takes the shared
// rule (shared/remote-names.ts remoteUserNameProblem), which the session
// helper's gates ask too: a space inside it, an apostrophe and letters outside ASCII are
// taken; a leading dash, white space at either end, a control or invisible
// character and what Windows forbids in a user name are still refused. It
// stays one argv entry wherever it goes (remote-helper/ssh-exec.ts).
// Lane L7 part 2f's fix round (the independent review: this door narrowed
// without saying so): the shared rule is asked for a machine the config names
// Windows (remoteOs, below); for any other, what this door took before the
// lane, widened by white space inside the name (usualPathUserNameProblem), so
// a Linux account such as winbind's `CORP+jdoe` still starts here.
const sshSchema = z.object({
  host: z.string().min(1).regex(SSH_HOST_RE, 'host has invalid characters'),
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
  // layer: the session helper's (remote-helper/session.ts), whose launch is
  // refused for a folder it cannot take (remote-helper/index.ts).
  remotePath: z.string().min(1),
  postCommand: z.string().optional(),
  reconnect: z.boolean().optional(),
  detachable: z.boolean().optional(),
  remoteOs: z.enum(['auto', 'unix', 'windows']).optional(),
  // Structured container runtime. Declared here because the parse RESULT is
  // discarded (see the spawn handler) -- `options` itself is forwarded to
  // spawnPty, so an undeclared field is not stripped, it is waved through. On
  // the no-configId branch this block therefore reached the container-command
  // composer straight off the IPC request, with its TypeScript types
  // unenforced: a numeric or array `container` made
  // `(runtime.container ?? '').trim()` throw a TypeError (adversarial review, ADR-009).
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
  // 2.1.3-beta.31 (plan step L10.2): `remoteOs` here is the
  // resolved one: the spawn handler lays Windows over a copy of the request
  // for this check where the tab's machine was added as a Windows machine
  // (shared/remote-os.ts withResolvedRemoteOs), so a config made in the New
  // Session dialog, which names no Remote OS, gets the Windows rules there.
  const user = usualPathUserNameProblem(s.username, s.remoteOs === 'windows')
  if (user) ctx.addIssue({ code: 'custom', path: ['username'], message: `username has invalid characters: ${user}` })
  const folder = remoteFolderRefusal(s.remotePath, s.remoteOs === 'windows')
  if (folder) ctx.addIssue({ code: 'custom', path: ['remotePath'], message: folder })
}).optional()

/** The checker's refusal of a start as one line, each field by its path. */
function startRefusalLine(err: z.ZodError): string {
  return err.issues.map((i) => {
    const why = i.message.replace(/\s*[\r\n]+\s*/g, ' ')
    return i.path.length ? `${i.path.join('.')}: ${why}` : why
  }).join('; ')
}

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
/** 2.1.3-beta.35: how long an Ask Conductor start waits for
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

/** beta.32 lane L3b: the tabs Resume restored (pty:tabsRestored)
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
 * beta.32 lane L3b: whether a local Claude Code session start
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
  // only shells the session helper carries (always, from 2.1.3-beta.44). A
  // sign-in tab, an install or update command tab and the first-run install
  // terminal leave it out, so they always start straight under the app. It
  // only chooses between two ways of starting the same local shell.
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
  // LOGS40: "Start from this", a new tab opened on a conversation whose harness file is gone, with the text main built
  // from the log (askPrompt, by the route above). A flag and nothing else: it makes the opening text stay (below) and
  // sets no coordinate of the spawn. Only a boolean.
  startFrom: z.boolean().optional(),
  // What the window names this start: main sends it back with the pty:exit that
  // ends the start, so a view can drop the end of a run it has since replaced
  // (public issue 908). It goes to no command line, file or log, only back to
  // the window that sent it; a short tag of letters, digits and a dot.
  startMark: z.string().regex(/^[A-Za-z0-9.]{1,40}$/).optional(),
  // 2.1.3-beta.19 section 1.2: the tab's saved mark, its session kept by the
  // session helper until it is ended (session-persistence.ts SavedSession.remoteVia).
  // It lets the tab skip the two checks made
  // for a new session only (logind, and its config under tmux), because its
  // session is held already (remote-helper/route.ts); every other check of the
  // route still applies to it.
  remoteVia: z.literal('helper').optional(),
  // 2.1.3-beta.20 section 3.1.4 (shared/host-accounts.ts HOST_SIGN_IN_SPAWN_FIELD):
  // a sign-in tab, the CLI's own sign-in for `profileId` in that account's folder
  // on the tab's machine, through the session helper only (remote-helper/index.ts
  // signInPty). Only `true`; it does nothing without `ssh`.
  remoteAccountSignIn: z.literal(true).optional(),
  // A sign-in tab on this computer (useAddAccount,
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
  // assertSignInTabAccountActive).
  localAccountSignIn: z.literal(true).optional(),
  // 2.1.3-beta.42 (lane REACH41, PR 4): a start that can only attach. The window sends it for a start that must never
  // launch a program on a machine: a press on a left-running card, a Re-attach, and the start that follows a helper update
  // the app's own try ran (renderer/utils/attachOnly.ts). Main reads it as "this start attaches to the session its machine
  // keeps for this tab, or says there is none, and starts nothing" (remote-helper/index.ts startThroughHelper,
  // session.ts RemoteDriver.attachOnly). It can only TAKE a start's rights away, never add one, so the door is strict: a
  // literal `true` (false, a string or a number is refused, not read as absent), only with `ssh` and the tab's kept mark
  // (`remoteVia`: a tab its machine keeps), and never with a Terminal only or partner tab, or a sign-in tab of either kind:
  // none of them has a kept session to attach to. A route that is not a kept one (a container and its step, a tab under
  // tmux) is refused in main (index.ts), where the route is known.
  attachOnly: z.literal(true).optional(),
  // Session kind flag: an Ask Conductor one-shot. Used only to keep a watchdog
  // off that ephemeral surface (#266 MAJOR-5); no spawn coordinate.
  isAsk: z.boolean().optional(),
  // Task 9: per-config logging opt-out (DEFAULT-TRUE; only false disables).
  loggingEnabled: z.boolean().optional(),
  useResumePicker: z.boolean().optional(),
  // Plan D32: start a new conversation, resuming none. main
  // reads it only through resumeUnlessFresh (fresh-conversation.ts), so it
  // can only remove a resume, never add one. 'when-started' (a config's New
  // conversation each time) is the same, once the start is real.
  freshConversation: z.union([z.boolean(), z.literal('when-started')]).optional(),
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
  // Review fix round (NIT): the words' rule (the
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
  // 2.1.3-beta.42 (lane REACH41, PR 4): see `attachOnly` above. One issue, on the field.
  if (opts && opts.attachOnly === true) {
    const why = !opts.ssh
      ? 'it is for a tab on another machine'
      : opts.remoteVia !== 'helper'
        ? 'it is for a tab its machine keeps (the kept mark)'
        : opts.shellOnly === true || opts.plainTerminal === true
          ? 'a Terminal only tab keeps no session to attach to'
          : opts.remoteAccountSignIn === true || opts.localAccountSignIn === true
            ? 'a sign-in tab starts a program, it does not attach'
            : null
    if (why) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `attachOnly is refused: ${why}`, path: ['attachOnly'] })
  }
  // The words' rule, against the kind of machine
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
// remote), into filenames on the remote, and into the status line command
// (a string Claude runs via `sh -c` on every statusline refresh). Real ids are
// CSPRNG hex (src/shared/id.ts), so this only ever rejects a caller that already
// controls the renderer or local config — a defence-in-depth gate, not an
// embargoed bug. Exported so the
// boundary contract is unit-tested against the real schema.
export const sessionIdSchema = z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/, 'session id has invalid characters')

// A saved config's own id (CSPRNG hex from shared/id.ts) and the credential-key
// charset. One definition, shared by every handler that turns a renderer-named
// configId into a keychain read + an ssh exec, so they cannot drift apart.
const configIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9]+$/, 'configId has invalid characters')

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
// a tab under tmux). It names nothing to kill; only `true` is taken.
const endRemoteSchema = z.union([
  sessionIdSchema,
  z.object({ sessionId: sessionIdSchema, configId: configIdSchema.optional(), restart: z.literal(true).optional() }),
])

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

/** A hold on the way to a spawn that takes this long or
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

/** `pty:tabsRestored`'s payload: the tabs Resume restored,
 *  each its id and (B1d) a local agent tab's configured folder, a bounded
 *  string as pty:spawn's resume folder is (main resolves it as a launch's
 *  folder: resolveCwd, then the canvas store's own floors). 2.1.3-beta.40
 *  (lane LEG39, PR 6): no config id (`tmuxConfigId`) is taken any more, which
 *  named a restored SSH Persistent tab's config for the old path's tmux
 *  reading; this strict schema refuses a payload that carries one. */
const tabsRestoredSchema = z.array(z.object({ id: sessionIdSchema, cwd: z.string().min(1).max(4096).optional() }).strict()).max(1000)

/** `pty:tabsComingBack`'s payload: the ids of the tabs an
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
 *  2.1.3-beta.22 (ADR-032). */
const promptSubmitSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  text: z.string().min(1).max(PROMPT_BUTTON_MAX_CHARS),
  /** #853: the number the preload hears "waiting" back by. */
  waitId: z.number().int().positive().optional(),
}).strict()

/** 2.1.3-beta.25 plan phase 3: `pty:submitCommand`'s
 *  payload: the session and a command line; strict. Which lines are typed is
 *  the session's package's own list (session-input submitCliCommand,
 *  controlLine): this only bounds what is handed to it. */
const cliCommandSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  command: z.string().min(1).max(200),
  waitId: z.number().int().positive().optional(),
}).strict()

/** #853: tells the window that the text of its call `waitId` waits, for a
 *  call that asked to be told; with `false` (#904), that it is being typed
 *  and can no longer be taken back. */
function tellWaiting(e: IpcMainInvokeEvent, waitId: number | undefined): [(canTakeBack?: boolean) => void] | [] {
  if (waitId === undefined) return []
  return [(canTakeBack) => {
    try {
      if (e.sender.isDestroyed()) return
      if (canTakeBack === false) e.sender.send(IPC.PTY_SUBMIT_WAITING, waitId, false)
      else e.sender.send(IPC.PTY_SUBMIT_WAITING, waitId)
    } catch { /* the window is going */ }
  }]
}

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
 *  (S34). */
interface SpawnClaim {
  ticket?: ConfigLaunchTicket; spawnCalled?: boolean; extraArgsLeftOut?: string; withoutAppTools?: boolean; keptAtStart?: boolean
  /** #849: why a start that throws started nothing, for its line in the log; absent: by whether pty-manager was asked. */
  why?: StartFailure
}

/**
 * Review round 2: a local Claude Code start whose token files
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
 * S34; review fix round, MAJOR: a start that left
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
 * 2.1.3-beta.44: a tab's start the session helper did not take says so in its
 * answer, in the words of the line, for the tab to show. Only an answer that
 * started something carries it.
 */
export function withNotHeld<R>(result: R, note: string | undefined): R | { started: true; notHeld: string } {
  if (!note) return result
  if (result === undefined || result === null) return { started: true as const, notHeld: note }
  if (typeof result === 'object' && (result as { started?: unknown }).started === true) return { ...(result as object), notHeld: note } as R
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
 * it. From 2.1.3-beta.43 (#877) a Terminal only tab whose plain terminal the
 * helper holds is answered so too: the window waits for that terminal's own
 * screen before it counts the tab back.
 */
export function withKeptAtStart<R>(result: R, kept: boolean): R | { started: true; keptAtStart: true } {
  if (!kept) return result
  if (result === undefined || result === null) return { started: true as const, keptAtStart: true as const }
  if (typeof result === 'object' && (result as { started?: unknown }).started === true) return { ...(result as object), keptAtStart: true } as R
  return result
}

/** #849: what a start was asked with, for the app log's fields. The account is the one the request names. A start
 *  that names none says none: which it runs on the start itself decides, and the tab's record says once it has. */
function startAsked(options: { ssh?: RendererSSHOptions; configLabel?: string; profileId?: string; providerAccountId?: string } | undefined): StartAsked {
  if (!options || typeof options !== 'object') return {}
  const ssh = options.ssh
  return {
    config: typeof options.configLabel === 'string' ? options.configLabel : undefined,
    ...(ssh ? { remote: { user: ssh.username, host: String(ssh.host), port: ssh.port } } : { machine: 'local' }),
    account: options.providerAccountId ?? options.profileId,
  }
}

/** A size of a terminal from the window, else `d`: a whole number from 1 to 10,000. */
function sizeOr(n: unknown, d: number): number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 10_000 ? n : d
}

export function registerPtyHandlers(getWindow: () => BrowserWindow | null): void {
  // 2.1.3-beta.9: on Windows, ssh.exe is looked for
  // off the event loop from here on: now, every SSH_PROGRAM_RECHECK_MS, after
  // each PATH refresh, and when a start finds no answer kept. An SSH start
  // runs that answer while it is under SSH_PROGRAM_KEEP_MS old, and walks
  // PATH in place as before otherwise (ssh-program.ts).
  startSshProgramLookup()

  // #848: a take-over's replay that came after a gap is said to the copy too.
  setReplayGapNotice((sessionId) => copyGap(sessionId))

  // 2.1.3-beta.15, plan section C8 (planned for beta.14): a restored terminal
  // whose tab is at another size than its holder is told that size and its
  // replay's length just before the replay, on the window its output goes to
  // (the one its spawn was given), so the tab writes the replay at that size
  // and is fitted after it.
  setReplayAtHolderSizeNotice((sessionId, notice) => {
    const win = getWindow()
    if (!win || win.isDestroyed()) return false
    win.webContents.send(ptyReplayAtHolderSizeChannel(sessionId), notice)
    // #848: the copy draws that chunk at the holder's size too (the word that the old screen is over is no size).
    if (!('over' in notice)) copyHolderSize(sessionId, notice)
    return true
  })

  // 2.1.3-beta.24: a tab whose held terminal could not be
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

  // 2.1.3-beta.44: a start the session helper did not take, known only after its
  // answer (the set-up failed while the tab waited): said in the tab's toast.
  setNotHeldNotice((sessionId, sentence) => {
    const win = getWindow()
    if (win) sendStartNote(win, sessionId, sentence)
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

  // 2.1.3-beta.40 (lane STAT40; the approved "Title bar statuses" v1): a tab's own
  // terminal, on this computer or on another machine, says that it starts to
  // attach again, is attached again, or gave up (retrying, back, gaveup), to the
  // app's window only, on one channel, so the title bar names the machine and the
  // session that were lost (renderer/lib/linkRetry.ts). Only the tab's id, the
  // terminal's number and the word go; nothing from the terminal.
  setLinkRetryNotice((sessionId, word, terminal) => {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    win.webContents.send(IPC.PTY_LINK_RETRY, { sessionId, terminal, word })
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
  // 2.1.3-beta.42 (REACH41 PR 5): and the press on a left-running card names the card's id; main resolves it from the cards it read
  // from its own saved state to a machine this app has added (remote-helper/cards-note.ts pressCard), and an id it did not hand out
  // answers `gone`. The window names no machine, address or command.
  ipcMain.handle(IPC.PTY_RECONNECT_HELD, async (e, id: unknown): Promise<HandReconnect> => {
    if (!fromApp(e)) return 'gone'
    if (typeof id !== 'string' || id.length === 0 || id.length > 200) return 'gone'
    const { getSessionHelper } = await import('../session-helper/manager')
    // This computer's own held tabs first; a tab of another machine is the owner's (remote-helper pressRemoteTab): it only attaches
    // or says what the tab's own control is, and starts nothing.
    const local = getSessionHelper()?.reconnectTab(id) ?? 'gone'
    return local !== 'gone' ? local : pressRemoteTab(id)
  })

  // 2.1.3-beta.42 (lane REACH41, PR 3): the machines tabs wait for and the tabs that wait, were taken, ended or never launched, to the
  // app's window only, on change only (shared/reach-view.ts); one read for a window that reloaded. Tab ids and words go, with ONE exception: PR 6's `changed`, this computer's own two
  // addresses towards a machine that is out (shown in this window only, never in a log and never to a machine; shared/reach-view.ts).
  setRemoteReachSink((view) => {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    win.webContents.send(IPC.REMOTE_REACH, view)
  })
  ipcMain.handle(IPC.REMOTE_REACH_READ, (e) => (fromApp(e) ? remoteReachView() : null))

  // WP2 PR 4, P4.3 (row 53): a question for a LIVE Ask session, typed through
  // its run screen (session-input handOffAskQuestion), never the question and
  // Enter in one write. Only a running session that launched as Ask takes
  // one; the app's window only.
  ipcMain.handle(IPC.ASK_CONDUCTOR_HAND_OFF, async (e, args: unknown): Promise<SubmitTextResult> => {
    if (!fromApp(e)) return { delivered: false, reason: 'session-gone' }
    const parsed = askHandOffSchema.safeParse(args)
    if (!parsed.success) return { delivered: false, reason: 'refused-text' }
    const win = getWindow()
    if (!win || win.isDestroyed()) return { delivered: false, reason: 'session-gone' }
    return handOffAskQuestion(win, parsed.data.sessionId, parsed.data.question)
  })

  // 2.1.3-beta.44: a question still waiting for its prompt is taken back; the app's window only.
  ipcMain.handle(IPC.ASK_CONDUCTOR_CANCEL, (e, args: unknown): boolean => {
    if (!fromApp(e)) return false
    const parsed = askHandOffSchema.safeParse(args)
    return parsed.success ? cancelAskQuestion(parsed.data.sessionId, parsed.data.question) : false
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
  // window only; the text is never logged. Since 2.1.3-beta.22 (ADR-032)
  // it carries no image path: the image branch was the
  // path route's, deleted with it, and a payload naming one is refused.
  /** #853: how each running prompt call that may wait is taken back, by the
   *  number its sender gave it. */
  const takeBacks = new Map<number, () => void>()
  ipcMain.on(IPC.PTY_SUBMIT_DROP, (e, waitId: unknown) => {
    if (fromApp(e) && typeof waitId === 'number') takeBacks.get(waitId)?.()
  })
  ipcMain.handle(IPC.PTY_SUBMIT_PROMPT, async (e, args: unknown): Promise<PromptButtonResult> => {
    if (!fromApp(e)) return { outcome: 'not-sent', reason: 'session-gone' }
    const parsed = promptSubmitSchema.safeParse(args)
    if (!parsed.success) return { outcome: 'not-sent', reason: 'refused-text' }
    if (isPartnerPtyId(parsed.data.sessionId)) return { outcome: 'not-sent', reason: 'session-gone' }
    const { sessionId, text, waitId } = parsed.data
    const [waiting] = tellWaiting(e, waitId)
    if (waitId === undefined) return submitPrompt(sessionId, text, promptButtonMode())
    let wanted = true
    const takeBack = (): void => { wanted = false }
    takeBacks.set(waitId, takeBack)
    try {
      return await submitPrompt(sessionId, text, promptButtonMode(), waiting, () => wanted)
    } finally {
      if (takeBacks.get(waitId) === takeBack) takeBacks.delete(waitId)
    }
  })

  // 2.1.3-beta.25 plan phase 3: one of the CLI's own control lines from the
  // status strip or the command bar: main types it by the run screen's rule,
  // reading the run's screen (its pane here, its holder's on another machine;
  // session-input submitCliCommand), never as a raw write. The app's window
  // only; only the lines the session's package lists; a partner terminal's id
  // is refused (it runs no CLI).
  ipcMain.handle(IPC.PTY_SUBMIT_COMMAND, async (e, args: unknown): Promise<SubmitTextResult> => {
    if (!fromApp(e)) return { delivered: false, reason: 'session-gone' }
    const parsed = cliCommandSchema.safeParse(args)
    if (!parsed.success) return { delivered: false, reason: 'refused-text' }
    if (isPartnerPtyId(parsed.data.sessionId)) return { delivered: false, reason: 'session-gone' }
    return submitCliCommand(parsed.data.sessionId, parsed.data.command, ...tellWaiting(e, parsed.data.waitId))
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
    /** A sign-in tab on this computer (spawnOptionsSchema.localAccountSignIn). */
    localAccountSignIn?: true
    /** 2.1.3-beta.42 (lane REACH41, PR 4): a start that can only attach (spawnOptionsSchema.attachOnly). */
    attachOnly?: true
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
    /** A new tab that starts from a conversation's text (spawnOptionsSchema.startFrom): askPrompt stays. */
    startFrom?: boolean
    /** The window's name for this start (spawnOptionsSchema.startMark). */
    startMark?: string
    loggingEnabled?: boolean
    useResumePicker?: boolean
    /** Plan D32: start a new conversation; resume none. 'when-started': the same, once the start is real. */
    freshConversation?: boolean | 'when-started'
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
      permissionsPreset: import('../../shared/types').CodexPermissionsPreset
      /** #852: what a conversation this start resumes is given (CodexOptions). */
      resumePermissions?: 'standard'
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
    // 2.1.3-beta.31 (plan step L10.2; decision D11): the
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
    // Review fix round: the extra CLI arguments are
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
      // The harness's own fields of the request (the second half of the door):
      // each registered harness takes the fields it owns from the request and
      // checks them with its own schema, and the session's own harness is asked
      // for the fields it cannot start without (SessionProvider.spawnPart).
      const partProblems = requestPartProblems(options, options?.provider ?? DEFAULT_PROVIDER_ID)
      if (partProblems.length) throw new Error(partProblems.join('; '))
    } catch (err) {
      claim.why = 'invalid parameters'
      const why = err instanceof z.ZodError ? startRefusalLine(err) : err instanceof Error ? err.message : String(err)
      throw new Error(`Invalid parameters: ${why}`)
    }
    // L5.2; plan D32: a start that asks for a new conversation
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
    // Except a sign-in tab on this computer: the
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

    // WP2: a spawn that is to run on another machine is refused HERE, before
    // anything is installed, loaded or leased for it, when its provider's
    // sessions do not run there -- by the provider's `session.ssh` capability,
    // not its name, so every provider is asked the same question. Asked about
    // the provider an SSH launch starts and, for a terminal tab over SSH,
    // about the one it names when it names one. With no accounts service to
    // ask, the registry's own declaration answers, so a provider that declares
    // sessions on another machine is not refused for want of the service, and
    // one that declares none (or is not registered) still is.
    // 2.1.3-beta.25 phase 2: Codex declares them, through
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
      if (refused) {
        claim.why = 'refused for a session on another machine'
        throw new Error(`${tryGetProviderPackage(remoteProvider)?.displayName ?? remoteProvider} session refused: ${refused.message}`)
      }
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
    // On Windows, a local Claude Code session start waits,
    // as a prepared spawn, while what its spawn needs owner-only is made
    // ready off the main thread (spawn-folders-ahead.ts): since 2.1.3-beta.35
    // the owner-only files its token files are written into
    // (hooks/session-token-files.ts; ~/.claude itself is not made owner-only
    // by anyone), and the canvas plugin's tree. The spawn's own writers start
    // no icacls: a token with no such file ready is not written, and a plugin
    // not ready is left out of that launch. Only a session start writes
    // them: a sign-in tab counts as a Claude Code launch above, but it is
    // terminal-only and writes none of them, so it never waits for them.
    const startWritesSpawnFolders = localClaudeLaunch && !options?.shellOnly
    // Review round 2: the start sets aside every owner-only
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
    // beta.32 lane L3b: on Windows, the first start of a tab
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
    // On a Mac, the notice comes after the connection is checked against the saved config.
    const plainShell = options?.shellOnly === true && isPartnerPtyId(sessionId)
    const bound = options?.ssh && options.configId ? bindSshToSavedConfig(options.ssh, options.configId, readConfig('configs'), { plainShell }) : null
    if (bound && !bound.ok) {
      logWarn(`[pty] SSH spawn refused: ${bound.reason}`)
      claim.why = 'its connection does not match a saved config'
      throw new Error(`SSH spawn refused: does not match a saved config (${bound.reason})`)
    }
    // On a Mac, a start waits, as a prepared spawn, for the notice said once before macOS asks
    // about its guarded folder, or about the local network its machine is on.
    const macNotice = options?.ssh ? beforeLocalNetwork(options.ssh.host, win) : beforeFolder(options?.cwd, win)
    const preparation = codexSession || askSpawn || holdForStartSteps || holdForScripts || holdForClaudeLookup || holdForGsudo || holdForSpawnFolders || holdForProfileRead || macNotice ? beginSpawnPreparation(win, sessionId, launchProvider, options?.startMark) : null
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
        // Conductor, or one that starts from a conversation's text (startFrom),
        // on either assistant (each branch holds the same rule); on any other it
        // is dropped here, and the log says so in a fixed sentence, never the question.
        if (resolvedOptions.askPrompt !== undefined && resolvedOptions.isAsk !== true && resolvedOptions.startFrom !== true) {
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
      if (bound?.ok && options?.configId) {
        // #86: the partner terminal of an SSH session is a PLAIN shell on the
        // config's own host: bound to the same saved host, port and user, with
        // no post-connect command, no container runtime and no persistence
        // (bindSshToSavedConfig's plainShell). The sudo secret exists only for
        // a post-connect command, which a plain shell never runs, so it is not
        // read for one.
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

      // The holds decided above, side by side, so a launch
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
      // A start's token files (`start`) are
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
      if (macNotice) holds.push(heldFor(sessionId, 'the notice before macOS asks', macNotice, () => false))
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
          // 2.1.3-beta.45: a slow check of the CLI says on the tab that it waits.
          onWaiting: () => { const win = getWindow(); if (win) sendStartNote(win, sessionId, CLI_CHECK_WAITING_NOTE) },
        })
        if (!prepared.ok) {
          claim.why = `its account was refused (${prepared.code})`
          throw new Error(`Codex session refused: ${prepared.message}`)
        }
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
        // to carry. Plan D32: nor does one that starts a new
        // conversation (freshConversation): nothing is copied into the
        // other account.
        if (!options?.resume && !options?.useResumePicker && !options?.freshConversation) carry = await carryForRespawn(sessionId, prepared.lease.accountId, service, () => !preparation || preparation.current)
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
      // writers start no icacls (a token with no owner-only
      // file ready is not written, the session starts without it). Before the walk
      // below, not after it, so the walk is asked once this wait is over too.
      //
      // Its token files are asked again here too:
      // topped up from what is to hand, else waited for, whatever is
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
        // back; one closed or superseded does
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

      // A config's New conversation each time, on this computer: the door's own
      // checks are behind, so from here the start begins one as any such start
      // does, for what is told of it too. A start refused after this lets go of
      // nothing: the drop is at the adoption. A session the helper kept for the tab is
      // taken over by its own record, with its conversation, whatever this
      // says, so its saved conversation stays on the start and on the labels.
      const startsNewHere = !options?.ssh && startsWhenStarted(resolvedOptions)
      if (startsNewHere) resolvedOptions = { ...resolvedOptions!, freshConversation: true, ...(keptForItsTab(sessionId) ? {} : { resume: undefined }) }

      // Canvas continuity: stamp this session's work identity so it can find
      // (and resume) work stranded by a previous session of the same
      // conversation / project (the VM "repush" bug, 2026-08-14). The folder
      // and the conversation are LOCAL sessions' only — an SSH session's cwd
      // names a path on the REMOTE machine, so it is left out (2.1.3-beta.42,
      // PARI42 PR 6, D48: the rest — the config's name and id and the
      // account — is stamped for both, so the canvas work of a session on
      // another machine is named as a local one's is). These stamps LABEL a
      // canvas (ordering, the resume list, the audit line); they never
      // authorize a read.
      noteSessionSpawnForCanvas(sessionId, {
        ...(options?.ssh ? {} : { cwd: resolvedOptions?.resume?.cwd ?? options?.cwd, resumeUuid: resolvedOptions?.resume?.uuid }),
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
        // 2.1.3-beta.35: then, once nothing runs there, the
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
      // Review round 2: a start whose token files could not be
      // made (the batch failed, logged by session-token-files.ts) goes on
      // without them, and its tab says so (`withoutAppTools`).
      if (startWritesSpawnFolders && startWithoutTokenFiles(sessionId)) claim.withoutAppTools = true
      // 2.1.3-beta.38 (lane PICKM38): read just before the spawn, where the
      // take-over of a session the helper kept for this tab is decided; from
      // 2.1.3-beta.43 (#877), of a plain terminal it holds too.
      if (keptForItsTab(sessionId) || (options?.plainTerminal === true && heldTerminalForItsTab(sessionId))) claim.keptAtStart = true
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
      // #852: the chosen preset, also where a resumed conversation is given other
      // rights on top of it, here or on another machine. None for a session this
      // computer's helper kept for the tab, which launched nothing: the tab keeps
      // what it had. A start on another machine is answered the chosen preset.
      const chosen = options?.provider === 'codex' && !options?.shellOnly && claim.keptAtStart !== true ? resolvedOptions?.codexOptions : undefined
      // #847: with it, the version of the CLI the launch resolved here (a session on a machine is told by its driver).
      const cliVersion = claim.keptAtStart !== true && !options?.shellOnly ? (partOf(sessionId)?.part as LaunchedRunPart | undefined)?.cliVersion : undefined
      const launched = chosen || cliVersion !== undefined ? { ...(chosen ? { codexPreset: chosen.permissionsPreset } : {}), ...(cliVersion !== undefined ? { cliVersion } : {}) } : undefined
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

  // #849: a tab id that is not one (`named` false) is counted as no tab's start, and no line of this door writes it.
  const startAtTheDoor = (sessionId: string, named: boolean, options?: Parameters<typeof spawnSession>[2]) => forStart(named ? sessionId : undefined, startAsked(options), async () => {
    const claim: SpawnClaim = {}
    // #848: the window starts an empty terminal here, so the copy of what it is sent starts empty, before any line of
    // this start. A spawn with no size is given pty-manager's own.
    if (named) beginCopy(sessionId, sizeOr(options?.cols, 120), sizeOr(options?.rows, 30))
    // #849: a start that fails or is refused within pty:spawn is said here; one that waited first is said by pty-manager.ts.
    const inLog = named ? sessionId : '(not a tab id)'
    try {
      // 2.1.3-beta.43: an assistant this version does not have starts nothing, and says so before anything is started.
      const missing = unavailableAssistantOf(options)
      if (missing !== undefined) { claim.why = 'its assistant is not in this version'; throw new Error(unavailableAssistantMessage(missing)) }
      // A Terminal only entry that names one is a terminal: nothing of that assistant goes with its start.
      if (unknownAssistantOf(options?.provider) !== undefined) options = { ...options, provider: undefined, providerAccountId: undefined, profileId: undefined }
      // S34: only a spawn pty-manager took says
      // its saved arguments were left out.
      const result = await spawnSession(sessionId, claim, options)
      if (result && typeof result === 'object' && 'refused' in result && result.refused) noteStartRefused(inLog, result.refused.code)
      // #849: a start on another account than the tab's last one is a mark, with a line of its own. Only one that
      // was made: a refused or superseded start leaves the tab's last one as it was.
      if ((result as { started?: boolean } | undefined)?.started !== false) noteTabStarted(sessionId)
      const answer = withKeptAtStart(withWithoutAppTools(withExtraArgsLeftOut(result, claim.spawnCalled ? claim.extraArgsLeftOut : undefined), claim.spawnCalled === true && claim.withoutAppTools === true), claim.spawnCalled === true && claim.keptAtStart === true)
      return withNotHeld(answer, claim.spawnCalled ? takeNotHeldNote(currentRun(sessionId)?.ptyProcess) : undefined)
    } catch (err) {
      noteStartFailed(inLog, claim.why ?? (claim.spawnCalled ? 'the start failed' : 'a step before the start failed'), err)
      throw err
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

  ipcMain.handle('pty:spawn', (_event, sessionId: string, options?: Parameters<typeof spawnSession>[2]) => startAtTheDoor(sessionId, sessionIdSchema.safeParse(sessionId).success, options))

  ipcMain.on('pty:write', (_event, sessionId: string, data: string) => {
    // #853: what the app typed is never typed again once the user has pressed a key since.
    noteUserKeys(sessionId, data)
    writePty(sessionId, data)
  })

  // #848: `nudge` is true for the shorter size of a repaint nudge only, which is no size of the window's terminal.
  ipcMain.on('pty:resize', (_event, sessionId: string, cols: number, rows: number, nudge?: unknown) => {
    resizePty(sessionId, cols, rows)
    if (sizeOr(cols, 0) > 0 && sizeOr(rows, 0) > 0) copySize(sessionId, cols, rows, nudge === true)
  })

  ipcMain.on('pty:kill', (_event, sessionId: string, reason?: unknown) => {
    // P3.16a round 2 (Q5): a Restart's kill (its next process follows) is not
    // the session's end; any other kill is a close: the tab's close (plan
    // S2.5.2, closeTab: its run's end as a close, then what the tab holds).
    // Only the exact string 'restart' is a Restart's. 'stop' (the sandbox
    // setup's Stop) is a close whose tab stays on screen: what the window showed
    // for it is kept (release-table.ts, staysWithTab).
    if (reason === 'restart') killPty(sessionId, { reason: 'restart' })
    else closeTab(sessionId, reason === 'stop')
    // 2.1.3-beta.17 A2: a remote tab whose start failed is over already, so killPty does not reach it.
    // 2.1.3-beta.19: a Restart keeps the path the tab started on; a close forgets it.
    forgetRemoteHelperTab(sessionId, reason === 'restart')
    // #580: nothing left to deliver a queued canvas marker to. Logged loudly if
    // any were still held, because that is a verdict the agent never heard.
    forgetCanvasMarkers(sessionId)
    // 2.1.3-beta.34: the Ask Conductor mark goes with the tab (a Restart's
    // spawn marks its launch again).
    if (typeof sessionId === 'string') forgetAskLaunch(sessionId)
    // A closed tab never takes over the session an update
    // kept for it (a restored tab not shown yet): it is ended now. A
    // Restart's tab starts again and takes it over then.
    if (reason !== 'restart' && typeof sessionId === 'string') keptTabClosed(sessionId)
    // Lane L3b: a restored tab killed before its first start
    // is no longer one the profile's first reading holds.
    if (typeof sessionId === 'string') restoredTabsNotStarted.delete(sessionId)
    // A closed tab's switch carries nothing any more.
    if (reason !== 'restart' && typeof sessionId === 'string') carryForgotten(sessionId)
  })

  // Resume restored these tabs, and a tab is shown and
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
    // Lane L3b: each tab's first start may wait for the
    // profile's first reading (restoredTabsNotStarted). The renderer sends
    // this in the same turn its store takes the tabs, before any of their
    // views is mounted and asks for its start (session-persistence.ts).
    if (parsed.success) noteRestoredTabsNotStarted(parsed.data.map(({ id }) => id))
  })
  // The start after an update the user chose Save sessions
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

  // #848: a tab's earlier lines (session-copy.ts), in parts then the end, on the tab's own channel. All in one turn,
  // so no output of the session comes between them: a chunk the window gets after the end is not in them. The app's
  // window only, and a tab it has (a copy is there from the tab's spawn until its close).
  ipcMain.on(IPC.PTY_EARLIER, (e, id: unknown, all?: unknown) => {
    if (!fromApp(e)) return
    const parsed = sessionIdSchema.safeParse(id)
    if (!parsed.success) return
    const copy = copyOf(parsed.data, all === true)
    if (!copy) return
    const channel = ptyEarlierChannel(parsed.data)
    for (const part of copy.parts) e.sender.send(channel, { kind: 'part', ...part })
    e.sender.send(channel, { kind: 'end', word: copy.word, alternate: copy.alternate })
  })

  ipcMain.on(IPC.PTY_INTEGRITY_REPORT, (_event, report: PtyIntegrityReport) => {
    getPtyIntegrityMonitor()?.recordRendererReport(report)
  })

  // The manual flow's three actions (Run command, Launch Claude, Skip) acted on the old SSH path's flow controller, which
  // 2.1.3-beta.40 (lane LEG39, PR 6) deleted. A tab through the session helper has no manual flow: its states are never
  // awaiting-*, so the overlay shows it no button for them. The channels stay so a stale click resolves; they are removed
  // with the overlay's manual states (a renderer and preload change, left for a later run).
  for (const channel of [IPC.SSH_FLOW_RUN_POSTCOMMAND, IPC.SSH_FLOW_LAUNCH_CLAUDE, IPC.SSH_FLOW_SKIP]) {
    ipcMain.handle(channel, async (_event, sessionId: string) => { sessionIdSchema.parse(sessionId) })
  }

  ipcMain.handle(IPC.SSH_FLOW_GET_STATE, async (_event, sessionId: string) => {
    sessionIdSchema.parse(sessionId)
    // 2.1.3-beta.19: a kept tab's names the machine that keeps it.
    return remoteHelperFlowState(sessionId) ?? { state: 'connecting' }
  })

  // End of a session left running. Two cases, both through the migration's ender (upgrade/end-left-tmux.ts) over the machine's
  // own sign-in, and nothing else is ended here:
  //  1. the session helper's own tab attached to its session under tmux (endRemoteTmuxTab, by the tab's standing);
  //  2. a session an earlier build (or an Under tmux tab's Leave running) left under tmux with NO tab open, named by the
  //     Left running card's Remove with the saved config's id: the machine is the added one that config reaches (never
  //     a host the renderer names), refused where the app has no record of that session left running, or the config now
  //     reaches a different destination than the record's (#54), and answered 'no-target' where that machine is not added (the window then says how to end it by hand).
  // The invoke is ORDER-SENSITIVE: nothing may yield (no await) before case 1's question is answered, or the renderer's pty
  // kill, sent right after the End call, is handled first and the tab's standing is gone (end-remote-helper-tab.test.ts and
  // end-remote-tmux-tab.test.ts pin this); case 2 reads the saved config and the registry in the same turn. A tab the helper
  // holds ends with its own close, and 2.1.3-beta.40 (lane LEG39, PR 6) deleted the old SSH path, whose End reached a host
  // over a second connection (and, for a container, its own way in by name): nothing of that is rebuilt here, so the answer
  // for such a tab, or for a Restart's End of any other tab, is 'no-target'. The renderer supplies a session id (and, for a
  // Restart's End, `restart`; for a left-running card, the config id) and nothing else; it can neither name a host nor a
  // session to kill.
  ipcMain.handle(IPC.SSH_END_REMOTE, async (_event, payload: unknown): Promise<SshEndRemoteResult> => {
    const parsed = endRemoteSchema.parse(payload)
    const sessionId = typeof parsed === 'string' ? parsed : parsed.sessionId
    const underTmux = endRemoteTmuxTab(sessionId)
    if (underTmux) return underTmux
    const configId = typeof parsed === 'string' ? undefined : parsed.configId
    if (!configId || isRemoteHelperTab(sessionId) || (typeof parsed !== 'string' && parsed.restart === true)) return { outcome: 'no-target' }
    const saved = findSavedConfig(readConfig('configs'), configId)
    if (!saved || saved.sessionType !== 'ssh' || !saved.sshConfig) return { outcome: 'no-target' }
    const s = saved.sshConfig
    const left = readDetachedRemotesRegistry().find((e) => e.sessionId === sessionId)
    if (!left || !detachedDestinationAgrees(left, s)) {
      // No record of it left running, or the config no longer points where it was left (#54): ending through it would reach
      // the machine it points at NOW. Nothing runs; the window says where the session is and how to end it there.
      logWarn(`[ssh] endRemote refused for session ${sessionId}: ${left ? `config ${configId} now reaches a different destination than the one the session was left on` : 'there is no record of it left running'}`)
      return { outcome: 'no-target' }
    }
    return endLeftTmuxSession({ host: s.host, port: normalizeSshPort(s.port), username: s.username }, sessionId)
  })

  // 2.1.3-beta.42 (REACH41 PR 5): ssh:checkDetachedLive and ssh:pingHost are gone. The window asked main, at the word of the renderer, to
  // dial a machine (a list read over ssh) or to ping a host; the cards now read what main says of each machine (the one reach view,
  // remote-helper/reach.ts), and a press names a card main read from its own saved state (PTY_RECONNECT_HELD, by the card's id).
}

/** beta.34 S2.1.2: whether each of this module's
 *  per-tab stores holds `sessionId`, for the teardown ledger only
 *  (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function ptyHandlerTabStoresForTest(sessionId: string): Readonly<Record<string, boolean>> {
  return { restoredTabsNotStarted: restoredTabsNotStarted.has(sessionId) }
}
