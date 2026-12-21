import { BrowserWindow, nativeTheme } from 'electron'
import * as pty from 'node-pty'
import { runChunkedWrite, WRITE_CHUNK_SIZE } from './pty-chunked-write'
import { stripAnsiForSentinel } from './ansi-strip'
import type { AccountLease } from './providers/core'

import { isProviderId, type RealmOwnership, type ProviderId, type ProjectGateResult } from '../shared/providers'
import { spawnAgentPty, spawnPlainPty, whenHeldKnown } from './session-helper/manager'
import type { SSHOptions } from './ssh-options'
import { keptThroughQuit, remoteHelperPty } from './remote-helper'
import type { SessionsProgress } from '../shared/app-steps'
import { setSessionInputPorts, askQuestion as typeAskQuestion, closeRunScreens, resizeRunScreens, sendExitKeys } from './session-input'

import * as os from 'os'

import { logPtyOutput, isDebugModeEnabled } from './debug-capture'
import { openNotIndexedWindow, closeNotIndexedWindow, releaseNotIndexedWindow, keepNotIndexedWindow } from './logging/indexing-gaps'
import { codexFolderKey } from './logging/codex-folder-key'
import { getLogSupervisor, getTranscriptBinder } from './logging/logging-service'
import { getCodexLogBinder } from './logging/codex-log-binder'
import { providerIndexingOff } from './logging/should-register-run'
import { UUID_RE } from './logging/transcript-discovery'
import { captureResumeTarget, noteKillForResume } from './restart-resume-target'
import { resumeUnlessFresh, onFreshStart } from './fresh-conversation'
import { buildResumeTranscriptPath, quoteArgForShell, expandResumeTargetCwd } from './spawn-claude-command'
import { forgetSessionName } from './logging/session-name-sidecar'
import { logInfo, logDebug, logError, logWarn } from './debug-logger'
import { checkDeployedScript } from './script-folders'
import { bundledConptyFailed, BUNDLED_EARLY_EXIT_MS } from './bundled-conpty'
import { guardPtyIo, PTY_IO_FAILED_GRACE_MS, PTY_IO_FAILED_TEXT } from './pty-input-guard'
import { processGone } from './process-alive'
import { writeCliSetupPty, getResourcesDirectory } from './ipc/setup-handlers'
import { teardownVisionSession } from './vision-manager'

import { resolveHostColorScheme } from './providers/host-color-scheme'
import { getProvider, providerCapability, terminalTabEnvOf } from './providers'
import { foldFlatSpawn } from './providers/spawn-part'
import { KEPT_CODEX_CONVERSATIONS_MAX, CODEX_CONTEXT_ROLLOUTS_MAX, CLAUDE_TRANSCRIPTS_MAX } from './providers/types'
import type { SessionProvider, ProviderLocalLaunch, LocalLaunchCore } from './providers/types'
import { resolveCwd, isHomeOrAncestor } from './path-utils'
import { PS_SET_LOCATION, buildTerminalLaunchLine } from './terminal-launch-line'

import { pickerCandidateDirs } from './resume-picker-worktrees'
export { pickerGitPath, _setPickerGitLookupForTest } from './resume-picker-worktrees'

import { windowsPathFolderIsFullyQualified } from './providers/windows-path-names'
import { isShFamilyShell, localSessionShell } from './login-shell'
import { cleanupStatusFile } from './session-signals/status-file'
import { forgetCaptureSlot } from './canvas/canvas-evidence'
import { getGateway } from './hooks'
import { unregisterCodexReviewSession } from './conductor-mcp-server'
import { designatedWorktreeDir } from './canvas/canvas-worktree'
import { CANVAS_CONFIG_ID_RE } from '../shared/canvas'
import { forgetSessionForCanvas, setCanvasCodexConversationLookup } from './canvas/canvas-session-link'
import { disposeSession as disposeCodexReviewUsage } from './codex-review-usage'
import { getProfileConfigDir, setupProfileLinks, getPrimaryProfileId, isValidProfileId, backupProfileHomeToCanonical, syncPrimaryCredentialsWithGlobal, withProfileHome, checkProfileCredentialFolders, assertAccountActive, MANAGED_LAUNCH_REFUSAL, refusalSentenceOrMessage } from './account-profiles'
export { withProfileHome } from './account-profiles'
import { gateManagedLaunchDirs, gatePickerSiblingDirs, recordManagedLaunchPreflight, displayPath } from './managed-launch-diagnostics'
import { stripSpoofableText, describePathForLog } from '../shared/safe-text'
import { clearClaudeAccount, stopWatchingAccountIdentity, getWatchedProfileId } from './claude-account-identity'
import { acquireProfileConsumer, pendingProfileRefresh } from './profile-consumers'
import { providerLaunchRefusal } from './provider-launch-gate'
import { localSignInProvider, localSignInLine, signInTabAccountRefusal, assertSignInTabAccountActive } from './local-sign-in-tab'
import { getAccountsService } from './provider-accounts'
import { updateSessionMeta, clearSessionMeta, markPtySessionAlive, markPtySessionGone, isPtySessionLive } from './session-registry'
import { readConfig, getConfigDir } from './config-manager'
import { getPtyIntegrityMonitor } from './services/pty-integrity-monitor'
import { getWatchdogManager } from './watchdog/watchdog-manager'
import { emitRunOutput, emitSessionOutput, MAIN_LINE, setSessionOutputWatchdog, type RunOutputRoute } from './session-output'

import { walkingEnd, adoptRun, clearPendingStart, currentRun, currentRuns, dropRun, dropSpawnClaims, awaitedEndOf, indexedOf, indexedSessions, isCurrent, keyHeldByNewer, spawnSeq, takeKey, isLiveOrStarting, markRestart, openSession, runFolders, setIndexed, setNotIndexed, setRunFolder, pendingStart, pendingStarts, closeSessionKeys, runningIds, setAccount, holdProfile, takeProfileHold, setPendingStart, takeRestart, beginLaunch, sayLaunch, type LaunchOwnFacts, type ParkedEnd, type PendingStart, type Run, type RunInput } from './sessions/session-directory'
import { repeatOf } from './sessions/run-input'
import { walkCleanup, walkRunEnd, walkSessionEnd, type CleanupCalls, type RunEndCalls, type SessionEndCalls } from './sessions/release-table'
import { armSessionExit, awaitRunEnded, checkWhenGone, closeWhenGone, confirmEndAtGrace, EXIT_GRACE_MS, holdRunFolder, letGoOfRunKeys, onQuitGone, releaseLeaseWhenGone, sessionEndedBeforeExit } from './sessions/process-gone'
import { setLaunchBindingPorts, lifecycleCore, noteLaunchProvider, mintCodexHooks, keepCodexHooks, bindCodexLease, bindCodexPane, bindLoggingRun, unbindLaunchFiles, unbindLaunchProvider, unbindLaunchTelemetry, unbindLaunchRegistrations, takeOverKeptLaunch, removeFailedLaunchFiles, keepServedToken, keptForItsTab, releaseRunFiles, releaseRunToken, type KeptSessionTakenOver } from './sessions/launch-bindings'
import { askSession, contextRolloutOf, conversationHeldByAnother, holdsCodexGatewayToken, hookEventHeard, hookTranscriptTaken, keptConversationOf, keptConversationSourceOf, notIndexedKeysOf, notIndexedWindowsOpened, noteTokenDropped, noteTokenMinted, resumeTargetDropped, resumeTargetKept, resumeTargetOf, resumeTargetTaken, runLease, sessionLease, takeRunLease, transcriptNamed } from './sessions/launch-bindings'

import * as path from 'path'
import * as fs from 'fs'

// The SSH block of a spawn (its own module, so remote-helper/ can read it).
export type { SSHOptions } from './ssh-options'

/** A Codex session's launch, prepared and held in main (WP2, plan A10): the
 *  lease on its account, the executable setup proved (re-verified at
 *  preparation), its realm's environment -- ambient credentials removed,
 *  CODEX_HOME set -- and where that realm writes its transcripts. */
export interface CodexLaunch {
  lease: AccountLease
  executable: string
  env: Record<string, string>
  sessionsDir: string
  /** P3.6 (main only): this launch resumes no kept conversation. A respawn
   *  onto another account from a conversation whose claim was not certain
   *  starts a new one there (pty-handlers carryForRespawn). */
  freshConversation?: boolean
  /** WP2 PR 4, P4.1: the account's Codex folder as the launch prepared it
   *  (for the canvas skills). */
  home?: string
  /** P4.1 review A-2: the account's realm, app-managed or this computer's own
   *  sign-in, so the canvas skills follow the account, not a path compared
   *  against the resources folder's spelling. */
  ownership?: RealmOwnership
}

// WP2 (plan A10): the account lease of each running Codex session, so a
// session in use blocks sign-out, deactivation and switching the provider
// off, is its run part's since S2.7 (providers/codex/lifecycle.ts). Taken over
// right before its PTY spawns; released with the session's resources on a
// natural exit (the cleanup rows), once the process has ended on a kill (a
// close, a sweep, or the killPty a respawn opens with -- the PREVIOUS spawn's
// lease, never the new one), and by a spawn that fails.
/** Every lease pty-manager has taken over, including one it is releasing
 *  once its killed process has ended. */
const takenCodexLeases = new WeakSet<AccountLease>()

/** Running agent sessions of a provider that hold no account lease --
 *  Claude's, whose launch path (A12) takes none yet -- so turning the
 *  provider off can refuse while one runs (WP2 plan, carried forward).
 *  A sign-in tab on this computer counts for the provider it starts, Claude
 *  Code, while it waits (its wait is held as that provider's launch) and for
 *  as long as its PTY is open (Run.signInProvider): the app starts
 *  Claude Code in it. */
export function countUnleasedAgentSessions(providerId: string): number {
  let n = 0
  for (const s of currentRuns()) {
    const runs = s.agent === providerId || s.signInProvider === providerId
    if (runs && !runLease(s)) n++
  }
  // A spawn still waiting (a preparation, a refresh, the project gate) is a
  // session about to start, and is counted too, unless a PTY of the same id is
  // still registered. That PTY is the session this wait replaces (a respawn),
  // and it already speaks for itself: counted above, or held by its Codex
  // lease.
  for (const [id, w] of pendingStarts()) if (w.agent === providerId && !currentRun(id)) n++
  return n
}

/** Whether this session's registered PTY holds exactly this lease. */
export function holdsCodexLaunchLease(sessionId: string, lease: AccountLease): boolean {
  return sessionLease(sessionId) === lease
}

/** Whether pty-manager took this lease over: from then on it releases it on
 *  every path, and pty:spawn must not. */
export function codexLaunchLeaseTaken(lease: AccountLease): boolean {
  return takenCodexLeases.has(lease)
}

/** A killed PTY's process is ended asynchronously. The account stays leased
 *  until it has actually gone -- no sign-out or folder removal beside a Codex
 *  still winding down -- or, if no exit is ever reported, for a bounded grace:
 *  the process-gone point's (sessions/process-gone.ts, releaseLeaseWhenGone). */
export const CODEX_LEASE_EXIT_GRACE_MS = EXIT_GRACE_MS

/** Something drawn on the screen: a character that is neither a space nor a
 *  control (once escape sequences are stripped). */
const DRAWN_ON_SCREEN_RE = /[^\s\x00-\x1f\x7f]/

/** P3.15 round 2 (J5): the bundled ConPTY can also fail after node-pty has
 *  started it (OpenConsole.exe ended at once, or unable to create Codex in
 *  it). Such a session ends within moments having drawn nothing (the console
 *  host's own setup sequences aside), where a real Codex draws its screen at
 *  once, even to say it cannot start. So a Codex PTY under the bundled ConPTY
 *  that ends within BUNDLED_EARLY_EXIT_MS with nothing drawn, and that the app
 *  did not end itself (a close, a Restart, a Switch account), makes the next
 *  launch use the system ConPTY (bundledConptyFailed, said once). The session
 *  is not relaunched. */
function watchBundledConptyEarlyExit(sessionId: string, proc: pty.IPty): void {
  const startedAt = Date.now()
  let drew = false
  let data: { dispose(): void } | null = null
  try { data = proc.onData((d) => { if (!drew && DRAWN_ON_SCREEN_RE.test(stripAnsiForSentinel(d))) drew = true }) } catch { return }
  // The process-gone point's earlyExit row: asked at the exit, before the session's end drops the run.
  const armed = checkWhenGone(proc, sessionId, () => {
    try { data?.dispose() } catch { /* already gone */ }
    if (drew || Date.now() - startedAt > BUNDLED_EARLY_EXIT_MS) return
    if (currentRun(sessionId)?.ptyProcess !== proc) return
    bundledConptyFailed(`a Codex session under it ended within ${BUNDLED_EARLY_EXIT_MS / 1000} s with nothing on screen`)
  })
  if (!armed) { try { data?.dispose() } catch { /* already gone */ } }
}

/** A PTY input or output error as a log line names it: its code, or its message. */
function describePtyIoError(err: NodeJS.ErrnoException | undefined): string {
  return stripSpoofableText(String(err?.code ?? err?.message ?? err), 120)
}

export { PTY_IO_FAILED_GRACE_MS }

/** P3.15 rounds 3 and 4 (K1, P4): a failed write to a session's PTY input, or
 *  an error on its output, never quits the app (pty-input-guard.ts says why
 *  each can happen, and why there is nothing to retry). Said once a side in
 *  the log. A session that has not ended by itself within
 *  PTY_IO_FAILED_GRACE_MS is ended (once), with a line in its terminal saying
 *  why, rather than left taking keys that go nowhere. */
function guardSessionPty(win: BrowserWindow, sessionId: string, run: Run): void {
  const proc = run.ptyProcess
  let ending = false
  guardPtyIo(proc, (side, err) => {
    logWarn(side === 'input'
      ? `[pty] input to session ${sessionId} failed (${describePtyIoError(err)}); it takes no more input`
      : `[pty] output of session ${sessionId} failed (${describePtyIoError(err)})`)
    if (ending) return
    ending = true
    const timer = setTimeout(() => {
      if (!isCurrent(run)) return // it ended, or was replaced, by itself
      logWarn(`[pty] session ${sessionId} did not end within ${PTY_IO_FAILED_GRACE_MS} ms of its ${side} failing: ending it`)
      // Main's own line (session-output.ts MAIN_LINE): sent, never counted or fed. Then the run ends as a write error's (S2.6 H4).
      emitSessionOutput(win, sessionId, PTY_IO_FAILED_TEXT, MAIN_LINE)
      endRun(sessionId, 'io')
    }, PTY_IO_FAILED_GRACE_MS)
    ;(timer as unknown as { unref?: () => void }).unref?.()
  })
}

// rc.15 review R3: a LOCAL spawn whose profile is mid-refresh
// waits for the refresh to settle before its PTY exists. The hold is taken
// BEFORE the wait (so no further rotation can start), the session is known to
// killPty/writePty only through its pending start (session-directory.ts
// PendingStart, beta.34 S2.2) until the real spawn runs, and a kill during the
// wait releases the hold and spawns nothing. Writes that arrive during the wait
// are dropped and logged, never queued: a queued line would replay into a shell
// the user never saw start.

// S2.7: a Codex session's telemetry, the conversation each Codex session is on (P3.5, P3.6, P3.10) and the rollout its
// watcher holds (P3.12) are its run part's and its tab's facts (providers/codex/lifecycle.ts, sessions/session-directory.ts):
// the two tab facts are bounded, the oldest tab's first, by these two (providers/types.ts).
export { KEPT_CODEX_CONVERSATIONS_MAX, CODEX_CONTEXT_ROLLOUTS_MAX }
/** WP2 PR 4, P4.1: the conversation a Codex session is on, for its canvas
 *  link (canvas-session-link.ts, which keeps no import of this module): set
 *  once, here (review A-8). */
setCanvasCodexConversationLookup((sessionId) => getKeptCodexConversation(sessionId)?.uuid)

/**
 * P3.12 round 1 (V1): the sessions whose run is indexed now, with the config
 * and assistant each launched under, so a logging switch turned off stops
 * indexing them at once (applyLoggingSwitches), for both assistants.
 */
// S2.7, second part: the indexed run is a fact of the tab's record in the session directory (setIndexed, indexedOf,
// indexedSessions there), written and let go of at the same moments.

/** P3.12 round 1 (V1): the run of `sessionId` stops being indexed: the worker
 *  drains and retires its transcripts and closes the run ('stopped'); a Codex
 *  session's later claims bind nothing (Claude's are dropped by the worker, as
 *  for a run that ended). The session itself runs on. */
function stopIndexingRun(sessionId: string): void {
  const run = indexedOf(sessionId)
  setIndexed(sessionId, null)
  const now = Date.now()
  // P3.12 (X1): a session goes on not indexed: the conversation it is on, and
  // each it moves to from now, are marked written while not indexed (P3.16
  // M1: a Claude session as a Codex one).
  if (run) markSessionNotIndexed(sessionId, run.provider, now)
  try { getLogSupervisor()?.runEnd(sessionId, now, 'stopped') } catch { /* best-effort */ }
  try { getCodexLogBinder()?.stopIndexing(sessionId) } catch { /* best-effort */ }
  logInfo(`[pty] indexing stopped for ${sessionId}: a logging switch was turned off`)
}

/**
 * P3.12 round 1 (V1): after Settings or the saved configs change. Every
 * indexed run whose indexing is now off (the Settings switch, or its config's
 * own Index conversation logs field: claudeOptions for a Claude run,
 * codexOptions for a Codex one) stops being indexed. A switch turned on
 * applies to sessions started after it (for both assistants: a running
 * session is not indexed again until it is started again).
 */
export function applyLoggingSwitches(): void {
  const held = indexedSessions()
  if (held.length === 0) return
  const settings = readConfig<{ loggingEnabled?: boolean; loggingOffProviders?: unknown }>('settings') ?? {}
  const configs = readConfig<unknown>('configs')
  for (const [sessionId, run] of held) {
    const off = settings.loggingEnabled === false || providerIndexingOff(settings, run.provider) || savedConfigLoggingOff(configs, run.configId, run.provider) === true
    if (off) stopIndexingRun(sessionId)
  }
}

/** P3.12 round 1 (V1) and round 2 (W3): a saved config's own Index
 *  conversation logs field for an assistant (claudeOptions for Claude,
 *  codexOptions for Codex), read from the configs as saved now: true when it
 *  is off, false when on, undefined when the config is not saved. */
function savedConfigLoggingOff(configs: unknown, configId: string | undefined, provider: 'claude' | 'codex'): boolean | undefined {
  if (!configId || !Array.isArray(configs)) return undefined
  const config = (configs as Array<{ id?: unknown; claudeOptions?: { loggingEnabled?: unknown }; codexOptions?: { loggingEnabled?: unknown } } | null>)
    .find((c) => !!c && c.id === configId)
  if (!config) return undefined
  const own = provider === 'codex' ? config.codexOptions : config.claudeOptions
  return own?.loggingEnabled === false
}

/**
 * P3.12 (X1, Z1): the local Codex sessions running while not indexed (logging
 * off in Settings or in their config, or before the notice naming Codex was
 * seen), each with the moment it became not indexed (its launch, the switch-off,
 * or, taken over, when the update let go of it). Every conversation such a session is on is marked written while
 * not indexed (indexing-gaps.ts) from that moment, not from its claim of the
 * conversation (Codex writes the first records before the claim), so no later
 * run, from any tab, indexes what was written then. Cleared when a launch of
 * the session begins.
 *
 * P3.16 (M1): a local Claude session the same way (logging off in Settings or
 * in its config, or before the indexing notice was seen). Round 1 (N1, N2):
 * it marks every transcript of its projects folder it names (its hooks and
 * status line, or its exact resume at launch), each from the moment it became
 * not indexed and each until the session ends; while it has named none it
 * marks its whole projects folder (claude-folder-key.ts), so a session whose
 * transcript is never named still leaves out what it wrote. Each entry keeps
 * the assistant the session runs, so a session's conversation is the one of
 * its own assistant. Only a run the logging switches and rules leave out is
 * not indexed (shouldRegisterRun), not one whose log service is missing.
 */
// S2.7, second part: the mark is a fact of the tab's record in the session directory (setNotIndexed, notIndexedOf
// there), written and let go of at the same moments.

/** P3.16 (M1): the transcript each local Claude session is on, the latest its
 *  hooks or status line named (or its exact resume at launch), canonical, for
 *  the windows above. Gone at the session's teardown; bounded. */
// S2.7, second part: the transcript and the folder are Claude Code's run part's (providers/claude/session-part.ts),
// each bounded, the oldest run's first, by this (providers/types.ts).
export { CLAUDE_TRANSCRIPTS_MAX }

/** P3.16 round 1 (N1, N4): each local Claude session's projects folder, the
 *  canonical one its transcripts are bound under (from its launch folder);
 *  only a `<uuid>.jsonl` directly in it is taken as the session's transcript.
 *  Set at its launch, gone at its teardown; bounded. */
// (the run part's folder, beside its transcript: providers/claude/session-part.ts)

/** `since`: the moment the session became not indexed; `now`: this moment. */
function markSessionNotIndexed(sessionId: string, provider: 'claude' | 'codex', since: number, now: number = since): void {
  setNotIndexed(sessionId, { since, provider })
  if (provider === 'codex') {
    // PR-level ADR-009 round 1 (C1): the folder it runs in is marked from
    // this moment until the session ends (a cover: its claims and a claim let
    // go leave it open), so a rollout its own watcher never claims (another
    // tab took it by folder and time; Codex began it inside the session, its
    // /new or a backtrack, with no hook to say so) is left out by that
    // folder, as a Claude session's projects folder is. Written at once.
    // Round 2 (K2): the folder in every realm, so a Sign in again's copy of
    // such a rollout is left out too. Fails closed: an indexed Codex session
    // of any account in the same folder has its turns left out meanwhile (a
    // recorded limit). Round 2 (K1) and fixer 7b (N1): a folder spelled more
    // than one way (as launched, its real path, its name on disk) is marked
    // by each spelling, whichever one a rival session's rollout records.
    const keys = notIndexedKeysOf(sessionId, provider) // S2.7: its run part's folders (C1) and its tab's rollout
    for (const folder of keys.folders) {
      try { keepNotIndexedWindow(sessionId, codexFolderKey(folder), since, now, { writeNow: true, cover: true }) } catch { /* best-effort */ }
    }
    const held = keys.rollout
    if (held) { try { openNotIndexedWindow(sessionId, held, since, now) } catch { /* best-effort */ } }
    return
  }
  // A Claude session's first window is written at once: the transcript it is
  // on, or while it has named none, its projects folder (S2.7, second part:
  // its run part's, by the provider it runs: providers/claude/session-part.ts).
  notIndexedWindowsOpened(sessionId, provider, since, now)
}

/** P3.12 (Y1): the session no longer holds a conversation while not indexed
 *  (it ends, relaunches or lets the claim go): its windows close.
 *  PR-level ADR-009 round 1 (C1): `coversStay` for a Codex session that let
 *  its claim go and runs on: its folder window stays open. */
function endSessionNotIndexed(sessionId: string, now: number, opts: { coversStay?: boolean } = {}): void {
  try { closeNotIndexedWindow(sessionId, now, opts) } catch { /* best-effort */ }
}

/** P3.12 (row 65): the rollout a Codex session's watcher holds (and its
 *  realm's sessions folder), for the GitHub Session Context; null when none. */
export function codexRolloutForSessionContext(sessionId: string): { path: string; sessionsDir: string } | null {
  return contextRolloutOf(sessionId)
}

// P3.10 (rows 43, 46, 47, 63): a Codex launch's hook file, its hooked and heard marks, the conversation it resumed by
// id, its refused-path mark and the last rollout its hook named are its run part's since S2.7, and the record that
// the session's latest gateway token is a Codex launch's is the Codex package's (providers/codex/lifecycle.ts).

/** A Codex run's two raw writers, its pane's and its colour answer's, for its launch and its take-over (S16 step 5); the session input check counts them here. */
function codexRunWriters(codexRun: pty.IPty): { write: (data: string) => void; writeColourAnswer: (bytes: string) => void } {
  return { write: (data) => codexRun.write(data), writeColourAnswer: (bytes) => codexRun.write(bytes) }
}

/** P3.10 round 1 (B1): the session's gateway token was just minted, by a
 *  Codex launch or not. */
function noteGatewayToken(sessionId: string, codex: boolean): void {
  noteTokenMinted(sessionId, codex ? 'codex' : CLAUDE_SHELL_PROVIDER)
}

/** P3.10 round 1 (B1, B2): the session's gateway token goes -- its process
 *  exited, a quit's kill ended it, its spawn failed, or its launch sends no hook. */
function dropGatewayToken(sessionId: string): void {
  try { getGateway()?.unregisterSession(sessionId) } catch { /* the gateway may have stopped */ }
  noteTokenDropped(sessionId)
}

/**
 * P3.10: a hook of Codex session `sessionId` (authenticated by the gateway
 * with that session's token) named `rolloutPath` as the transcript it is on.
 * True when the session is a Codex one -- its PTY runs Codex, or (round 1,
 * B1) its registered token is a Codex launch's, killed or not -- so the
 * caller hands the path to no Claude sink (the Claude transcript binder, the
 * Claude account attribution). This session's own hooks count as heard
 * (round 1, S4); its telemetry claims the rollout exactly (checked there: a
 * rollout inside the realm whose session_meta names the id in its name).
 * Another session's inferred claim of it is proved wrong only by a
 * conversation this one STARTED (noteCodexHookEvent, round 1, B4).
 */
export function noteCodexHookTranscript(sessionId: string, rolloutPath: string): boolean {
  return hookTranscriptTaken(sessionId, rolloutPath)
}

/**
 * P3.10 round 1 (B4): proof that another session's inferred claim is wrong
 * comes only from a conversation this session's own Codex STARTED: its
 * SessionStart hook with `source: startup`. No other session's Codex can
 * have written that rollout, so another session that took it by folder and
 * time took the wrong one: it is let go and never taken by inference again
 * (telemetry refuteInferredClaim). A conversation this session RESUMED
 * (`source: resume`: the TUI's own /resume, a resume by id, a pick) may be
 * another tab's own new conversation, which that tab's Codex made and may
 * still be writing, so it proves nothing about the others. The path must be
 * the one this session's own watch took from its hook: the gateway hands the
 * transcript path over (noteCodexHookTranscript) before the event itself.
 */
export function noteCodexHookEvent(e: { sessionId?: unknown; event?: unknown; payload?: unknown }): void {
  hookEventHeard(e)
}

/** P3.10 (round 1, B5): where a hook's (or a status's) transcript path goes: nowhere while an update's kept session waits for its tab's take-over
 *  (B1e: the take-over binds first, as the update's kept session needs), else the watch of a provider that takes the session as its own (hookTranscriptTaken:
 *  the second provider's, noteCodexHookTranscript), else the run part the tab's id reaches is told, then the caller's sinks, the account
 *  attribution and the transcript binder, as before P3.10. S2.7, second part: the route names no provider. */
export function routeHookTranscriptPath(sessionId: string, transcriptPath: string, sinks: { attribute: (sessionId: string, transcriptPath: string) => void; bind: (sessionId: string, transcriptPath: string) => void }): void {
  if (keptForItsTab(sessionId) || hookTranscriptTaken(sessionId, transcriptPath)) return
  // P3.16 (M1): the conversation the session's run is on, for the windows
  // written while not indexed (whether or not the binder indexes it).
  transcriptNamed(sessionId, transcriptPath)
  sinks.attribute(sessionId, transcriptPath)
  sinks.bind(sessionId, transcriptPath)
}

/** P3.10: whether `sessionId` runs Codex now (a live PTY started as a Codex
 *  session). The attention source maps Codex's own hook events with it. */
export function isCodexPtySession(sessionId: string): boolean {
  return currentRun(sessionId)?.agent === 'codex'
}

/** A folder as spelled, with its separators normalised (on Windows `/` is
 *  `\`; a run of them is one, a UNC path keeps its leading pair) and no
 *  trailing separator. Nothing else is changed: no case folding, no `.` or
 *  `..` resolved, no link followed. */
function folderSpelling(p: string, platform: NodeJS.Platform = process.platform): string {
  const win = platform === 'win32'
  const sep = win ? '\\' : '/'
  let s = win ? p.replace(/\//g, '\\') : p
  const lead = s.startsWith(sep + sep) && win ? sep + sep : s.startsWith(sep) ? sep : ''
  s = lead + s.slice(lead.length).split(sep).filter((part, i, all) => part !== '' || i === all.length - 1).join(sep)
  while (s.length > lead.length && s.endsWith(sep) && !(win && /^[A-Za-z]:\\$/.test(s))) s = s.slice(0, -1)
  return s
}

/**
 * WP2 PR 4, P4.3 review RASK-1: an Ask launch runs in the help folder main has
 * just rebuilt (pty:spawn makes it the launch's folder), on either assistant,
 * never in a conversation's own folder elsewhere. Whether `folder` (where a
 * resumed conversation ran) is that folder: both are read as the volume
 * names them (the native real path), then compared by their exact spelling
 * (folderSpelling, never case-folded). On a case-insensitive volume a folder
 * named in other letters comes back in its on-disk case and holds (the PR 4
 * final VM run: a resources setting spelled in other letters); on a
 * case-sensitive one such a folder is another folder (ADR-009 round 1,
 * U4.11). A real path that cannot be read holds nothing. A conversation of
 * any other folder is not resumed: the launch starts fresh in the help folder.
 */
function askLaunchFolderHolds(folder: string | undefined, launchFolder: string): boolean {
  if (typeof folder !== 'string' || !folder) return false
  let ran: string
  let launch: string
  try {
    ran = fs.realpathSync.native(folder)
    launch = fs.realpathSync.native(launchFolder)
  } catch {
    return false
  }
  return folderSpelling(ran) === folderSpelling(launch)
}

/** For ending runs, the same folder however it is spelled: by the real path
 *  when it exists, case-folded where names are (Windows, macOS). Ending one
 *  run too many is the safe side. */
function sameFolderForEnding(folder: string, target: string): boolean {
  const canon = (p: string): string => {
    let out: string
    try { out = fs.realpathSync.native(p) } catch { out = path.resolve(p) }
    return process.platform === 'win32' || process.platform === 'darwin' ? out.toLowerCase() : out
  }
  const f = canon(folder)
  const t = canon(target)
  return f === t || f.startsWith(t.endsWith(path.sep) ? t : t + path.sep)
}

/**
 * ADR-009 round 1 (PR 4): before the help folder is rebuilt for an Ask launch,
 * every local agent run (either assistant) started in it, or in a folder
 * inside it, is ended -- the tab's own previous run included -- with the
 * session's own kill (endRun with `folder`, as killPty ends a run, without cancelling a
 * spawn the session is preparing), and its exit is waited for: nothing that
 * is still running writes into the folder after it is rebuilt. A run already
 * killed (a Restart's kill does not wait) is waited for too. True when every
 * such run has ended within `timeoutMs` (one whose process id is gone by then
 * counts as ended: its exit was not reported); false when one is still
 * running, and then the caller starts nothing.
 */
export async function endAgentRunsInFolder(folder: string, timeoutMs: number): Promise<boolean> {
  // The runs' folders are on their processes' end records in the session directory (plan S2.5.2), each until its exit.
  const runs = runFolders().filter((end) => end.folder !== null && sameFolderForEnding(end.folder, folder))
  for (const end of runs) {
    if (end.sessionId !== null && currentRun(end.sessionId)?.ptyProcess === end.proc) {
      logInfo(`[pty] Session ${end.sessionId} runs in the help folder; it is ended before the folder is rebuilt`)
      endRun(end.sessionId, 'folder')
    }
  }
  if (runs.length === 0) return true
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), Math.max(0, timeoutMs)) })
  let allEnded: boolean
  try {
    allEnded = await Promise.race([Promise.all(runs.map((end) => end.exited)).then(() => true), late])
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (allEnded) return true
  const running = runs.filter((end) => end.folder !== null && !processGone(end.proc.pid))
  for (const end of runs) if (!running.includes(end)) setRunFolder(end, null)
  if (running.length > 0) logWarn(`[pty] ${running.length} run(s) in the help folder did not end within ${timeoutMs} ms`)
  return running.length === 0
}

/** P3.6's doubt about conversation `uuid` goes from the record above. Unguarded: the P3.10 rule (a session's own hook
 *  named it, and no live launch resumed it by id: round 1, S4) is the provider package's since S2.7, asked first (its
 *  clearDoubtFromHook). Named for what it does (S2.7 review round 1); clearCodexDoubtFromHook before, guarded here. */
function dropConversationDoubt(uuid: string): void {
  if (typeof uuid !== 'string') return
  uncertainCodexConversations.delete(uuid.toLowerCase())
}

/** The conversation a Codex session is on, for session:save (P3.5). */
export function getKeptCodexConversation(sessionId: string): { uuid: string; cwd: string } | undefined {
  return keptConversationOf(sessionId)
}

/** P3.6 (row 22): the conversation a Codex session is on and the account it
 *  ran under, for a Switch account to carry it into another account; none
 *  unless both are known. `uncertain`: its claim could have been another
 *  session's (see uncertainCodexConversations), so it is never carried.
 *  P3.10 `unconfirmed`: it is only inferred, though this session's own
 *  hooks have been heard (round 1, S4: keyed to the session, not its
 *  account) -- Codex runs them for this session and names the conversation
 *  it is on with every event, yet not this one, so it may be another
 *  writer's: never carried either. A session whose own hooks are not heard
 *  (the review declined or not answered, the gateway off, no hook given)
 *  keeps P3.6's rules. */
export function getKeptCodexConversationSource(sessionId: string): { uuid: string; cwd: string; accountId: string; uncertain: boolean; unconfirmed: boolean } | undefined {
  return keptConversationSourceOf(sessionId)
}

// P3.6 (ADR-009 round 1, B1; owner decision): conversations whose claim was
// not certain -- two new sessions in one folder of one realm, started within
// the claim window, can take each other's rollout (P3.5's recorded limit,
// until P3.10's exact claim). P3.5's claim, Restart and relaunch are
// unchanged; a Switch account never carries or brings up to date one of
// these, and starts a new conversation on the new account instead. Kept by
// conversation id, so a relaunch that resumes one keeps it uncertain: main
// saves the list with the session state and reads it back when the state is
// loaded. Bounded, the oldest first out.
export const UNCERTAIN_CODEX_CONVERSATIONS_MAX = 512
const uncertainCodexConversations = new Set<string>()

function markCodexConversationUncertain(uuid: string): void {
  if (typeof uuid !== 'string' || !UUID_RE.test(uuid)) return
  const key = uuid.toLowerCase()
  uncertainCodexConversations.delete(key)
  uncertainCodexConversations.add(key)
  while (uncertainCodexConversations.size > UNCERTAIN_CODEX_CONVERSATIONS_MAX) {
    const oldest = uncertainCodexConversations.values().next().value
    if (oldest === undefined) break
    uncertainCodexConversations.delete(oldest)
  }
}

/** The conversations whose claim was not certain, for the session state. */
export function uncertainCodexConversationIds(): string[] {
  return [...uncertainCodexConversations]
}

/** The list the session state saved (on load): anything that is not a
 *  conversation id is ignored. */
export function rememberUncertainCodexConversations(ids: unknown): void {
  if (!Array.isArray(ids)) return
  for (const id of ids.slice(-UNCERTAIN_CODEX_CONVERSATIONS_MAX)) if (typeof id === 'string') markCodexConversationUncertain(id)
}

/** The same, from a loaded session state (session-durability's read-back
 *  at load, before any restored session respawns): the list saved in it,
 *  whatever else it holds. Nothing for anything but a state. */
export function rememberUncertainCodexConversationsFrom(state: unknown): void {
  if (!state || typeof state !== 'object') return
  rememberUncertainCodexConversations((state as { codexUncertainConversations?: unknown }).codexUncertainConversations)
}

/** P3.6 (row 22; ADR-009 round 1, B1): whether another session with a
 *  running Codex process (it holds its account lease) is on conversation
 *  `uuid`, as main recorded it. A Switch account never copies or brings up
 *  to date a conversation another open session is on: that would fork it,
 *  or put this session's turns into the rollout the other is writing. */
export function codexConversationHeldElsewhere(sessionId: string, uuid: string): boolean {
  return conversationHeldByAnother(sessionId, uuid)
}

// P3.6 (row 22; quality round 1): a Switch account carries the conversation
// only once the session's previous Codex process has ended, so nothing it
// writes after the copy is lost. A kill of a leased run arms the run-ended
// settle (sessions/process-gone.ts, awaitRunEnded): the kill's awaited end
// settles true when its process reports its end, and false once the grace
// passed with no end reported; from then on the run counts as over, as its
// lease does (lines such a run writes later can be missed). A later kill of
// the session is the one waited for (the session directory's `awaitedEnd`).

/** P3.6: true when this session has no Codex run still going: none live,
 *  and none killed whose end is awaited (the last one killed reported its
 *  end, or its grace passed before this was asked). Waits at most
 *  `timeoutMs` for an awaited end: false when a run is live (never killed),
 *  when its end is not reported in that time, or when its grace passes
 *  first with no end reported. */
export async function codexRunEnded(sessionId: string, timeoutMs: number): Promise<boolean> {
  if (sessionLease(sessionId)) return false
  const ending = awaitedEndOf(sessionId)?.ended
  if (!ending) return true
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs) })
  try {
    return await Promise.race([ending, late])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// T8b (bug #5): exact-conversation resume target captured at the TOP of a
// respawn (in-session Restart / Switch-account), keyed by sessionId. Captured
// BEFORE killPty so the live conversation's uuid + its real cwd are read off
// the just-bound transcript before the old run's async endRun clears the
// binder map. Consumed (and deleted) once in the Claude launch builder, and
// deleted in killPty so a stale target can never leak into an unrelated future
// spawn. Fail-open: a null/missing entry => unchanged existing resume behaviour.
// S2.7, second part: the target is the Claude Code tab slot's (providers/claude/session-part.ts), through the launch
// bindings' doors, at the same three moments: kept after the spawn's own kill, read and let go of by the launch that
// follows (resumeTargetTaken: one lookup that returns the target and lets go of it; the spawn under way still holds
// the tab's record, so the record is not settled), let go of at every later kill (the cleanup's resumeTarget row) and
// by a start that asks for a new conversation (resumeTargetDropped: lets go of it and settles the record). Read with
// resumeTargetOf. S2.10: the doors are called by their own names (the three pass-throughs here went).
onFreshStart(resumeTargetDropped) // a new conversation lets go of the captured target, even when its start is refused

/**
 * Resolve the claude command for PTY usage: the installed Claude Code. On
 * Windows, the full path found in PATH's folders (claude.exe, then
 * claude.cmd, then claude.bat); elsewhere, for a login shell outside the sh
 * family that reports the PATH it builds, the full path found in that PATH,
 * else `claude`. A Claude Code version pinned in an older release
 * (`legacyVersion`) is not used (2.1.1-beta.3; resolveClaudeBinary says so in
 * the log); it is passed on only for that log line.
 */
export function resolveClaudeForPty(legacyVersion?: { enabled: boolean; version: string }): { cmd: string; args: string[] } {
  // Through the registered provider (WP2 PR 4), whose resolveBinary is
  // resolveClaudeBinary and never answers null; a provider that did would be
  // a defect, said here rather than passed on as a missing command.
  const resolved = getProvider('claude').resolveBinary(legacyVersion)
  if (!resolved) throw new Error('the Claude provider resolved no executable')
  return resolved
}

/**
 * Resolve path to the resume-picker.js script, deployed to
 * ResourcesDirectory/scripts/ by deployClaudeResumePickerScript(). Taken only
 * when a launch may run it (script-folders.ts checkDeployedScript): a plain
 * file with one name (isPlainScriptFile), in a scripts folder made this
 * user's alone in this run. Anything else there (a directory, a link or a
 * hard link, whatever left it there, a deploy that failed included; or a
 * folder that is not this user's alone) is refused, and Claude Code starts
 * directly, as when the picker is not deployed, never running that object.
 * Asked on every local launch; the refusal is said, in one warning, only for
 * a launch that asked for the resume list (`forResumeList`).
 */
function getResumePickerPath(forResumeList: boolean): string | null {
  try {
    const scriptPath = path.join(getResourcesDirectory(), 'scripts', 'resume-picker.js')
    const check = checkDeployedScript(scriptPath)
    if (check.ok) return scriptPath
    if (forResumeList && !check.absent) logWarn(`[pty-manager] ${check.why}; the resume list is skipped and Claude Code starts directly`)
  } catch { /* resources dir may not be configured yet */ }
  return null
}

/** The spawn options `pty:spawn` builds field by field (see pty-handlers). */
type SpawnPtyOptions = NonNullable<Parameters<typeof spawnPtyResolved>[2]>

/**
 * Spawn (or respawn) the PTY of a session.
 *
 * rc.15 review R3 (quality round 3, M1): a spawn of an id whose EARLIER spawn
 * is still parked on a refresh wait supersedes that wait. The wait is cancelled
 * here (its hold goes with it; nothing spawns from it) and the teardown it may
 * be carrying -- the exit of the PTY that earlier spawn replaced, suppressed as
 * stale -- is carried over to THIS spawn rather than run: this spawn is the
 * session's next process, and running it now would send the renderer a
 * pty:exit for a session about to get its PTY and wipe the canvas stamps
 * pty:spawn wrote a moment ago. If this spawn waits too, the new wait carries
 * it (a cancel or a failed re-entry still ends the session once); if it spawns
 * now, its PTY's own exit ends the session and the carried teardown is
 * dropped, exactly as a replaced PTY's exit is ignored once its successor is
 * live. If it THROWS before it has a PTY (node-pty refused, a bad cwd), nothing
 * else would end the session the carried teardown was for, so it runs here,
 * once, before the error goes on to the caller.
 */
/**
 * Tell the renderer, readably, that a DEFERRED spawn failed.
 *
 * The synchronous path rejects the `pty:spawn` invoke and the renderer renders
 * an error. A deferred spawn's invoke has already resolved, so its only signal
 * was `pty:exit -1`, which renders as a generic grey "[Process exited with code
 * -1]". The same fault -- including a refused account-isolation control --
 * therefore surfaced at two different severities depending only on whether a
 * credential refresh happened to be in flight (adversarial review, MAJOR 7).
 *
 * Writing the reason to the terminal first is what makes the two paths match:
 * the message is the error's own text, and for the refusal it names the host
 * control that was not applied. Exported so it has a test without standing up a
 * real PTY.
 */
export function emitDeferredSpawnFailure(
  win: Pick<BrowserWindow, 'isDestroyed'> & { webContents: Pick<BrowserWindow['webContents'], 'send'> },
  sessionId: string,
  err: unknown,
): void {
  if (win.isDestroyed()) return
  writeDeferredSpawnFailureReason(win, sessionId, err)
  win.webContents.send(`pty:exit:${sessionId}`, -1)
}

/**
 * The reason line of a DEFERRED spawn that failed, on its own: the red line
 * emitDeferredSpawnFailure writes, without the exit that follows it there.
 * For a failed launch whose session is ended by something else (the teardown
 * of the process it replaced, or that process's own end still to come), so
 * the terminal says why first and the window is still told of one exit.
 */
export function writeDeferredSpawnFailureReason(
  win: Pick<BrowserWindow, 'isDestroyed'> & { webContents: Pick<BrowserWindow['webContents'], 'send'> },
  sessionId: string,
  err: unknown,
): void {
  // CONTROL CHARACTERS OUT. On the refusal path the text is this app's own; on
  // the deferred path `err` is whatever the spawn threw, and a node-pty error
  // embeds argv and cwd -- so a directory name containing ESC would write raw
  // escape sequences into a terminal the user is reading as program output, and
  // into the session transcript with it (adversarial round 4). The message is
  // prose either way, so nothing legitimate is lost.
  //
  // C1 AS WELL AS C0. The first version of this stripped 0x00-0x1F and DEL and
  // stopped there, which closes the 7-bit door and leaves the 8-bit one open:
  // U+009B is CSI, U+009D is OSC and U+009C is ST as single code points, NTFS
  // permits all three in a file name, and xterm parses them. A directory named
  // with an OSC 8 sequence would have rendered a clickable link of the
  // attacker's choosing in the terminal and the transcript (adversarial round 5).
  //
  // ...and the Unicode characters that are not controls at all but spoof just
  // as well: the bidi overrides and isolates (U+202A-202E, U+2066-2069), which
  // make the text DISPLAY in a different order from its content, and the line
  // and paragraph separators (U+2028/2029), which let a path fake a second,
  // separate message on its own line. Cosmetic rather than control-sequence
  // injection, so a smaller blast radius -- and the same one-line fix.
  const raw = refusalSentenceOrMessage((err as Error)?.message ?? String(err))
  const why = stripSpoofableText(raw, 500)
  // Red, and bracketed so it cannot be mistaken for program output. Main's own
  // line (session-output.ts MAIN_LINE): sent, never counted or fed.
  emitSessionOutput(win, sessionId, `\r\n\x1b[31m${why}\x1b[0m\r\n`, MAIN_LINE)
}

/** What a Claude session naming an account that is no longer set up here is
 *  told (no id, no path): it starts nothing rather than run on another one. */
export const REMOVED_ACCOUNT_REFUSAL = 'This session\'s Claude account is no longer set up here. Choose an account for it and start it again.'

/**
 * The directories a managed spawn of `sessionId` may end up running in, for
 * the project gate: the configured one, plus -- for an interactive Claude
 * session with a resume target -- the target's own directory, which the exact
 * resume in the Claude branch relaunches the CLI in. The target is only PEEKED
 * here (the branch consumes it later, once), and its cwd is expanded exactly
 * as `resolveResumeLaunch` will expand it, so the gate and the launch spell
 * the same directory. Mirrors the branch's own conditions: a Claude provider,
 * not a plain shell, and a target that either was persisted or has a
 * transcript binder to have come from.
 */
function managedLaunchGateDirs(sessionId: string, resolvedCwd: string, options: SpawnPtyOptions | undefined): string[] {
  const dirs = [resolvedCwd]
  if (options?.shellOnly || options?.ssh || (options?.provider ?? 'claude') !== 'claude') return dirs
  const target = resumeUnlessFresh(options, options?.resume ?? resumeTargetOf(sessionId)) // a new conversation gates no target folder
  if (!target?.cwd) return dirs
  if (!options?.resume && !getTranscriptBinder()) return dirs
  const resumeCwd = expandResumeTargetCwd(target.cwd, os.homedir())
  if (resumeCwd !== resolvedCwd) dirs.push(resumeCwd)
  return dirs
}

/** A managed launch that will run the resume PICKER in the terminal. */
function managedPickerLaunch(options: SpawnPtyOptions | undefined): boolean {
  return !!options?.useResumePicker && !options.shellOnly && !options.ssh && (options.provider ?? 'claude') === 'claude'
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

/**
 * The verdict a managed spawn carries is a verdict FOR the directories the
 * gate scanned -- and nothing else. The deferred re-entry recomputes its
 * working directory from disk (`resolveCwd` collapses a missing path to the
 * home directory), and the Claude branch may relaunch in the resume target's
 * directory; a directory that appeared or vanished between the gate and the
 * spawn therefore ran under a verdict formed for a different one, with the
 * choke point's own "named a directory but no verdict" guard satisfied
 * because a verdict WAS present (adversarial re-attack, MAJOR). So the
 * directory actually used, at both points, must be one of the gated set, or
 * the launch is refused in the same words as any other refusal.
 */
function assertGatedDirectory(
  options: SpawnPtyOptions | undefined,
  actual: string,
  what: string,
  /** Records the refusal as a preflight finding before it is thrown, so the
   *  Accounts panel shows it as it shows every other refusal (spec review). */
  record: (directory: string) => void,
): void {
  if (options?.projectGate === undefined) return
  const gated = options.projectGateDirs ?? []
  const same = (a: string, b: string): boolean => path.resolve(a) === path.resolve(b)
  if (gated.some((d) => same(d, actual))) return
  const shown = displayPath(actual)
  try { record(shown) } catch { /* a diagnostic never decides a launch */ }
  throw new Error(`${MANAGED_LAUNCH_REFUSAL}: the ${what} (${shown}) is not a directory the project-settings gate checked for this launch -- it changed while the launch was being checked; start the session again`)
}

/**
 * How spawnPty starts a provider's local session.
 *
 * `direct` runs the provider's CLI as the PTY's own program (it owns its
 * screen), from the launch pty:spawn prepared for it, by the provider's own
 * package: its local launch group (SessionProvider.localLaunch, 2.1.3-beta.19
 * section 2). A provider whose registered package has that group and no row
 * here is direct.
 *
 * `claude-shell` is Claude Code's own launch and no other provider's: a shell
 * is opened and Claude Code's launch line is typed into it. Claude Code's
 * package has the local launch group too (its start, providers/claude/
 * local-launch.ts, which the branch below calls), and it keeps its row: the
 * prologue is still the manager's (the account the session runs under, the
 * deferrals, the profile home's variables, the shell it builds), so the
 * conformance table names that as its tab row until the prologue moves. A row
 * of this style under any other id is not a way to start that id
 * (launchStyleOf).
 */
export type LocalLaunchStyle = 'direct' | 'claude-shell'

/** The one provider `claude-shell` starts. */
const CLAUDE_SHELL_PROVIDER: ProviderId = 'claude'

/**
 * The rows: Claude Code's shell launch, until the local cutover. Every other
 * provider has no row and is started by its package's local launch group, or
 * refused when its package has none (localLaunchOf), never started the way
 * another provider is.
 */
export const LOCAL_LAUNCH_STYLE: Readonly<Partial<Record<ProviderId, LocalLaunchStyle>>> = Object.freeze({ claude: 'claude-shell' })

let localLaunchStyles: Readonly<Record<string, LocalLaunchStyle>> = LOCAL_LAUNCH_STYLE
/** Test-only, never set by the app: the lookup takes a row as the rows hold
 *  it, in place of launchStyleOf's answer (an id with no row is looked up as
 *  the app looks it up). */
let lookupTakesRowsAsHeld = false
/**
 * Test-only: the rows launches are looked up in (null restores the app's own).
 *
 * `asHeld` makes the lookup take each row as the rows hold it, without
 * launchStyleOf's check of whose row it is. Two lines keep Claude Code's
 * launch to Claude Code, the lookup and the branch that runs it, and the
 * lookup always answers first: this is the one way a test can hand that
 * branch a row the lookup would have refused, and see the branch refuse it by
 * itself. Restored with the rows (null).
 */
export function _setLocalLaunchStylesForTest(rows: Readonly<Record<string, LocalLaunchStyle>> | null, asHeld = false): void {
  localLaunchStyles = rows ?? LOCAL_LAUNCH_STYLE
  lookupTakesRowsAsHeld = rows !== null && asHeld
}

/**
 * How `id` is started on this computer by the rows in `rows` (the app's own
 * when absent), or undefined when there is no way to start it. A row names
 * Claude Code's shell launch, under Claude Code's id alone: any other row is
 * no way to start its id (a row never hands over a package's group). With no
 * row of its own, `direct` when its registered package has a local launch
 * group, else none. Reads the rows and the registry only.
 */
export function launchStyleOf(id: unknown, rows: Readonly<Record<string, LocalLaunchStyle>> = localLaunchStyles): LocalLaunchStyle | undefined {
  if (typeof id !== 'string') return undefined
  if (!Object.hasOwn(rows, id)) return isProviderId(id) && hasLocalLaunchGroup(id) ? 'direct' : undefined
  const style: unknown = rows[id]
  return style === 'claude-shell' && id === CLAUDE_SHELL_PROVIDER ? style : undefined
}

/** Whether `id`'s registered package has a local launch group (SessionProvider.localLaunch). */
function hasLocalLaunchGroup(id: ProviderId): boolean {
  try { return getProvider(id).localLaunch !== undefined } catch { return false }
}

/**
 * Whether `id`'s sessions start on this computer: its `session.launch`
 * capability as the accounts service resolves it (localLaunchRefusal: this
 * platform, and the experimental declarations the owner enabled), so the PTY
 * manager and the service give one answer. With no accounts service to ask,
 * the registry's own declaration answers, with nothing experimental enabled.
 */
function startsSessionsHere(id: ProviderId): boolean {
  const service = getAccountsService()
  return service ? service.localLaunchRefusal(id) === null : providerCapability(id, 'session.launch').enabled
}

/** What a launch naming an assistant this app has no way to start is told.
 *  The id is shown as it may be: it reaches a terminal and the log. */
function notStartable(requested: unknown): Error {
  return new Error(`This session's assistant ("${stripSpoofableText(String(requested), 60)}") is not one this app can start. Nothing was started.`)
}

/** The provider a local launch starts, and how spawnPty starts it: `local`,
 *  its package's local launch group when no row names its launch. */
interface LocalLaunch {
  id: ProviderId
  provider: SessionProvider
  style: LocalLaunchStyle
  local?: ProviderLocalLaunch
}

/**
 * The provider a LOCAL launch starts, looked up in the provider registry by
 * the id the session names. Asked once per spawn, and never for an SSH launch
 * or a terminal tab, which start no provider here.
 *
 * Throws when the id is not one this app knows, when no provider is
 * registered for it, when spawnPty has no way to start it (launchStyleOf), or
 * when its sessions do not start on this computer (startsSessionsHere: its
 * `session.launch` capability). The throw is the spawn's own failure path:
 * pty:spawn rejects with the sentence, and a launch that was held writes it
 * to the terminal. Nothing starts for a refused launch, and never another
 * provider in its place.
 */
function localLaunchOf(requested: unknown): LocalLaunch {
  if (!isProviderId(requested)) throw notStartable(requested)
  let provider: SessionProvider
  try { provider = getProvider(requested) } catch { throw notStartable(requested) }
  const rowed = Object.hasOwn(localLaunchStyles, requested)
  const style = lookupTakesRowsAsHeld && rowed ? localLaunchStyles[requested] : launchStyleOf(requested)
  if (!style) throw notStartable(requested)
  if (!startsSessionsHere(requested)) {
    throw new Error(`${stripSpoofableText(String(provider.displayName || requested), 60)} cannot start sessions on this computer. Nothing was started.`)
  }
  return { id: requested, provider, style, ...(rowed || !provider.localLaunch ? {} : { local: provider.localLaunch }) }
}

/**
 * The provider `options` starts on this computer (localLaunchOf, which throws
 * for one it refuses), or null for a launch that starts none here: an SSH
 * launch, which is not asked and keeps its own branch, and a terminal tab.
 *
 * Asked by every caller of spawnPtyResolved (through localLaunchForSpawn)
 * BEFORE anything of the session is touched, and handed down: a launch that
 * is refused here has taken no held launch's place, ended no running process
 * and read or changed no conversation to resume.
 */
function localLaunchFor(options: SpawnPtyOptions | undefined): LocalLaunch | null {
  return options?.ssh || options?.shellOnly ? null : localLaunchOf(options?.provider ?? 'claude')
}

/**
 * localLaunchFor, as each caller of spawnPtyResolved asks it for `sessionId`.
 *
 * A launch that is refused never reaches spawnPtyResolved, which is where a
 * Restart's mark is cleared for every launch that does (the session directory's). So a
 * refused one clears it here: no process follows the one the Restart ended,
 * and that process's exit is the session's end on the Services page, with
 * its event, and not a count started again.
 *
 * When that exit came first it took the mark, and started the count again
 * for the launch that was to follow. The refusal then finds no mark, and
 * nothing of the session left that could end it later (no running process,
 * no other launch of it waiting on a profile refresh or a preparation), so
 * the refusal is the session's end there. Either order, one end: the
 * monitor logs an end only for a session it lists, so a session that was
 * never listed, or whose end is already logged, gets none here. A refused
 * launch that finds a process running, or another launch of the session
 * waiting, has taken neither's place and ends nothing.
 *
 * An SSH launch and a terminal tab are answered "none" without a throw, so
 * nothing is cleared or ended for them here.
 *
 * The re-entry after a wait asks through here like the others. The pass that
 * parked it cleared the mark, and the kill that sets one cancels the wait, so
 * there is none to clear by then, and its own wait is over: one refused here
 * ends the session as above, once, whether or not the process it replaced
 * has reported its end.
 */
function localLaunchForSpawn(sessionId: string, options: SpawnPtyOptions | undefined): LocalLaunch | null {
  try {
    return localLaunchFor(options)
  } catch (err) {
    if (!takeRestart(sessionId) && !isLiveOrStarting(sessionId)) {
      getPtyIntegrityMonitor()?.endSession(sessionId)
    }
    throw err
  }
}

/**
 * Hold a managed spawn until `pending` settles, then re-enter `spawnPty` with
 * the options `next` builds from the settled value.
 *
 * Two waits use this: the profile-refresh wait (rc.15 review R3) and the
 * project-settings gate (2026-09-22). Both hold the profile first, so no token
 * rotation can begin while the spawn is deferred; both carry the teardown of
 * the PTY this spawn replaced; both surface a failed re-entry in the terminal
 * rather than as a bare exit code (adversarial review, MAJOR 7). When two waits
 * chain, the second takes its hold synchronously inside the first's re-entry,
 * before the first's `finally` releases -- so the profile is held across both.
 */
function deferSpawnUntil<T>(
  win: BrowserWindow,
  sessionId: string,
  profileId: string,
  parkedEnd: ParkedEnd | undefined,
  pending: Promise<T>,
  why: string,
  next: (settled: T) => SpawnPtyOptions,
  agent: 'claude' | 'codex' | null = 'claude',
): void {
  const release = acquireProfileConsumer(profileId, { maxAgeMs: Infinity })
  let cancelled = false
  // The self-captured resume target is read off the transcript binder at the
  // top of EVERY entry and stored after that entry's killPty. The re-entry is
  // an entry: its killPty clears the target the first pass stored, and its own
  // capture finds nothing because the first pass's kill has ended the old run
  // by then -- so a deferred managed relaunch silently lost its exact resume,
  // on every Restart and every account switch (adversarial re-attack, MAJOR).
  // The target the first pass captured -- and gated -- is carried here and
  // re-entered as the persisted target, which wins by the branch's own rule.
  const carriedResume = resumeTargetOf(sessionId)
  setPendingStart(sessionId, {
    cancel: () => { cancelled = true; clearPendingStart(sessionId); release() },
    // Carried over from the wait this spawn superseded (see spawnPty).
    parkedEnd, seq: spawnSeq(sessionId),
    window: win,
    agent,
  })
  logInfo(`[profiles] session ${sessionId}: ${why}`)
  // A failed re-entry, or a wait that itself failed, with no PTY registered:
  // end the session the replaced PTY's exit was told to leave alone, or tell
  // a fresh session's renderer that the start ended. A throw AFTER the
  // adoption ended its run and the session itself (S2.6 H3): its reason only.
  //
  // Every way out says WHY in the terminal before the exit, and the window is
  // told of ONE exit, whichever of three states the session is in:
  //  - the process this launch replaced has ended and left its teardown to
  //    the wait (a Restart, a Switch Account): the reason, then that
  //    teardown, whose pty:exit is the session's;
  //  - that process was ended and has still to report its end (the session
  //    is recorded as live, with no PTY and no teardown handed over): the
  //    reason now and no exit from here, because its end is the session's end
  //    and sends the exit when it arrives;
  //  - the session had no process (a first launch): the reason and the
  //    start's own `pty:exit -1`.
  const failed: { sessionEnded?: true } = {}
  const failWithoutPty = (wait: { parkedEnd?: ParkedEnd } | undefined, err: unknown): void => {
    if (currentRun(sessionId)) return
    if (failed.sessionEnded) { writeDeferredSpawnFailureReason(win, sessionId, err); return }
    if (wait?.parkedEnd) {
      writeDeferredSpawnFailureReason(win, sessionId, err)
      finishParkedEnd(wait.parkedEnd)
    } else if (!win.isDestroyed()) {
      // ADR-009 round 3 (Codex finding 3): a FRESH deferred spawn has no
      // predecessor teardown. Its pty:spawn IPC already resolved, so without
      // a notification the renderer is left with a blank terminal treated as
      // spawned (no error/exit handler fires). Tell it the start ended and
      // drop the canvas stamp the spawn handler wrote before spawnPty ran.
      forgetSessionForCanvas(sessionId)
      if (isPtySessionLive(sessionId)) {
        logError(`[profiles] session ${sessionId}: deferred spawn failed with no PTY while the process it replaced has still to report its end -- the reason is written now, and that end tells the renderer`)
        writeDeferredSpawnFailureReason(win, sessionId, err)
        return
      }
      logError(`[profiles] session ${sessionId}: fresh deferred spawn failed with no PTY -- notifying the renderer the start ended`)
      // Say WHY, in the terminal, before the exit code. On the synchronous
      // path a spawn failure rejects the pty:spawn invoke and the renderer
      // shows a readable error; here the invoke has already resolved, so
      // the same failure would arrive as a bare `pty:exit -1` (adversarial
      // review, MAJOR 7). The text is the error's own, which on the
      // refusal path names the settings file and key that refused the
      // launch -- never a value.
      emitDeferredSpawnFailure(win, sessionId, err)
    }
  }
  void pending.then((settled) => {
    if (cancelled) return
    const wait = pendingStart(sessionId)
    clearPendingStart(sessionId)
    // ADR-009 (Lens C, U13): the window can be destroyed while the wait holds
    // (app quit, a renderer crash) -- never spawn a PTY into a gone window. End
    // the session its predecessor's exit deferred, release the hold, and stop.
    if (win.isDestroyed()) {
      logInfo(`[profiles] session ${sessionId}: window destroyed during the wait -- not spawning`)
      if (wait?.parkedEnd) finishParkedEnd(wait.parkedEnd)
      release()
      return
    }
    try {
      // The launch rule was asked before this wait (pty:spawn asks it before
      // spawnPty runs), and the wait can be long: asked again now, for a held
      // launch that starts a provider, so one switched off meanwhile, or a
      // setting that can no longer be read, starts nothing
      // (provider-launch-gate.ts; no answer is never a yes). Refused: the same
      // exit as a re-entry that failed, with the rule's own sentence. A
      // terminal tab (`agent` null) starts no provider and is not asked.
      const refused = agent ? providerLaunchRefusal(agent) : null
      if (refused) {
        logInfo(`[profiles] session ${sessionId}: its launch was refused when the wait ended (${refused.code}) -- not spawning`)
        failWithoutPty(wait, new Error(refused.message))
        return
      }
      // Re-enter through spawnPtyResolved with the teardown this wait carries,
      // NOT through spawnPty: the pending start that spawnPty would read it
      // from was cleared above (clearPendingStart), so a re-entry deferred AGAIN (a
      // refresh wait followed by the project gate) would start its second
      // wait with no teardown, and a final spawn that then failed without a
      // PTY would tell the renderer the session exited while never ending the
      // session it replaced -- 697d3448 reopened by the second wait (found by
      // the test rework of 2026-09-22).
      const nextOptions = next(settled)
      const reentry = carriedResume && !nextOptions.resume ? { ...nextOptions, resume: carriedResume } : nextOptions
      spawnPtyResolved(win, sessionId, reentry, wait?.parkedEnd, localLaunchForSpawn(sessionId, reentry), failed)
    } catch (err) {
      logError(`[profiles] session ${sessionId}: the spawn after the wait failed: ${(err as Error)?.message ?? err}`)
      dropSpawnClaims(sessionId) // S2.6 H1: a failure before the adoption leaves no claim (none after it: adopted)
      failWithoutPty(wait, err)
    } finally {
      release()
    }
  }, (err) => {
    // The WAIT rejected. Neither wait can today -- the gate returns and never
    // throws, the refresh wait settles either way -- but a hold with no
    // rejection path is a hold that leaks the moment one of them learns to:
    // the profile stays held for ever, the replaced session is never ended and
    // the renderer sits on a blank terminal it believes is spawned
    // (adversarial review, MINOR). Same exit as a failed re-entry: release,
    // tear down or notify, and say why.
    if (cancelled) return
    const wait = pendingStart(sessionId)
    clearPendingStart(sessionId)
    logError(`[profiles] session ${sessionId}: the wait before the spawn failed: ${(err as Error)?.message ?? err}`)
    try {
      if (win.isDestroyed()) { if (wait?.parkedEnd) finishParkedEnd(wait.parkedEnd) }
      else failWithoutPty(wait, err)
    } finally {
      release()
    }
  })
}

/** A spawn pty:spawn is still preparing in main -- awaiting a Codex account
 *  launch (a CLI status check, discovery) or one of the other holds
 *  pty:spawn names -- before spawnPty can run. See beginSpawnPreparation. */
export interface SpawnPreparation {
  /** Still this session's newest spawn: not cancelled (a close, a sweep),
   *  not superseded (a newer spawn), and its window still there. */
  readonly current: boolean
  /** Run the prepared spawn in spawnPty's place, carrying the teardown of
   *  the PTY it replaces. Only while current. */
  spawn(options?: SpawnPtyOptions): void
  /** The preparation failed or is being abandoned: end the session a
   *  replaced PTY's exit left to it. A no-op once cancelled or superseded --
   *  the close or the newer spawn did that. */
  abandon(): void
}

/** Register a spawn main is preparing as a WAIT, on the same contract as a
 *  refresh wait (the session directory's pending start): a close or a sweep cancels it (killPty,
 *  killAllPty -- with a synthetic exit when it replaced nothing), a newer
 *  spawn of the same session supersedes it and inherits the replaced PTY's
 *  teardown, writes meanwhile are dropped rather than queued, and the
 *  replaced PTY's late exit is handed to it rather than taken for the end of
 *  the session being prepared. Without this a tab closed during the
 *  preparation still got its PTY -- a Codex one holding its account lease
 *  until the app quit -- and the older of two spawns could win (ADR-009 pass
 *  on WP2 commit 4). */
export function beginSpawnPreparation(win: BrowserWindow, sessionId: string, agent: 'claude' | 'codex' | null): SpawnPreparation {
  const superseded = pendingStart(sessionId)
  const parkedEnd = superseded?.parkedEnd
  if (superseded) {
    logInfo(`[pty] Session ${sessionId} was still waiting to spawn; this spawn supersedes that wait`)
    superseded.cancel()
  }
  let cancelled = false
  const entry: PendingStart = {
    cancel: () => {
      cancelled = true
      clearPendingStart(sessionId, entry)
    },
    parkedEnd, seq: spawnSeq(sessionId),
    window: win,
    agent,
  }
  setPendingStart(sessionId, entry)
  const isNewest = (): boolean => !cancelled && pendingStart(sessionId) === entry && !win.isDestroyed()
  return {
    get current() { return isNewest() },
    spawn(options) {
      if (!isNewest()) throw new Error('this spawn was cancelled or superseded while it was prepared')
      clearPendingStart(sessionId)
      const parked = entry.parkedEnd
      const failed: { sessionEnded?: true } = {}
      try {
        spawnPtyResolved(win, sessionId, options, parked, localLaunchForSpawn(sessionId, options), failed)
      } catch (err) {
        dropSpawnClaims(sessionId) // S2.6 H1: a failure before the adoption leaves no claim (none after it: adopted)
        if (parked && !currentRun(sessionId) && !failed.sessionEnded) {
          logInfo(`[pty] Session ${sessionId}: the prepared spawn failed before it had a PTY -- ending the session its predecessor's exit was told to leave alone`)
          finishParkedEnd(parked)
        }
        throw err
      }
    },
    abandon() {
      if (pendingStart(sessionId) !== entry) return
      clearPendingStart(sessionId)
      cancelled = true
      if (entry.parkedEnd) finishParkedEnd(entry.parkedEnd)
    },
  }
}

export function spawnPty(win: BrowserWindow, sessionId: string, options?: SpawnPtyOptions): void {
  // First of all, before this spawn takes an earlier one's place: the
  // provider a local launch starts (localLaunchFor). A launch refused here
  // throws now and has changed nothing of the session; a Restart it was to
  // follow is followed by no process (localLaunchForSpawn).
  const localLaunch = localLaunchForSpawn(sessionId, options)
  const supersededWait = pendingStart(sessionId)
  const parkedEnd = supersededWait?.parkedEnd
  if (supersededWait) {
    logInfo(`[pty] Session ${sessionId} was still waiting to spawn (a profile refresh or a preparation); this spawn supersedes that wait`)
    supersededWait.cancel()
  }
  const failed: { sessionEnded?: true } = {}
  try {
    spawnPtyResolved(win, sessionId, options, parkedEnd, localLaunch, failed)
  } catch (err) {
    dropSpawnClaims(sessionId) // S2.6 H1: a failure before the adoption leaves no claim (none after it: adopted)
    if (parkedEnd && !currentRun(sessionId) && !failed.sessionEnded) { // a throw after the adoption ended it itself (H3)
      logInfo(`[pty] Session ${sessionId}: the superseding spawn failed before it had a PTY -- ending the session its predecessor's exit was told to leave alone`)
      finishParkedEnd(parkedEnd)
    }
    throw err
  }
}

/** S2.8: a launch's own facts (session-directory.ts LaunchFacts), from its options alone, read before its spawn: the
 *  configured folder resolved (never a resume's), the folder its tab is labelled with (the resume's, else the config's
 *  as given), the resume's id, the config's id (only one CANVAS_CONFIG_ID_RE passes) and its label. */
function launchOwnFacts(options: { cwd?: string; ssh?: unknown; resume?: { uuid: string; cwd: string }; configId?: unknown; configLabel?: string } | undefined, configuredFolder: string): LaunchOwnFacts {
  const configId = options?.configId
  return {
    ...(options?.ssh ? {} : { machine: 'local' as const }),
    configuredFolder,
    labelFolder: options?.resume?.cwd ?? options?.cwd,
    resumeUuid: options?.resume?.uuid,
    configId: typeof configId === 'string' && CANVAS_CONFIG_ID_RE.test(configId) ? configId : undefined,
    configLabel: options?.configLabel,
  }
}
/** S2.8: the worktree the app designates for an agent launch on this computer, by the take-over's rule (the Claude Code
 *  branch computes its own once, below, by the same rule). The second provider's own start computes it too, by its own
 *  rule (its canvas roots module), which answers a throw with none: a say of a fact never fails a start, so this
 *  answers none as well. launch-facts.test.ts pins the two equal. */
function launchWorktree(configuredFolder: string, sessionId: string): string | null {
  if (isHomeOrAncestor(configuredFolder)) return null
  try { return designatedWorktreeDir(configuredFolder, sessionId) } catch { return null }
}

function spawnPtyResolved(
  win: BrowserWindow,
  sessionId: string,
  options: undefined | {
    cwd?: string
    cols?: number
    rows?: number
    ssh?: SSHOptions
    shellOnly?: boolean; plainTerminal?: boolean // plainTerminal: a Terminal only tab or a partner terminal, which the session helper may carry
    /** A sign-in tab on this computer (pty:spawn's localAccountSignIn): with
     *  shellOnly and no SSH, the tab starts the installed Claude Code itself
     *  (buildClaudeSignInLine), so the user only signs in, when it asks or
     *  with /login. */
    localAccountSignIn?: true
    /** Terminal-only launcher: command + args run once when the shell opens.
     *  `noCommandSecrets` marks the install or update tab the app opens to run
     *  its own line (openCommandTerminal). */
    terminalOptions?: { command?: string; args?: string; hasSecretArg?: boolean; elevated?: boolean; noCommandSecrets?: boolean }
    /** Secret argument resolved from the OS keychain in the IPC handler (main only). */
    terminalSecret?: string
    /** Command-button secrets for this shell, keyed by command id (main only). */
    commandSecrets?: Record<string, string>
    /** Ask Conductor's opening question. Travels in the spawn ENV; the launch
     *  line carries only a reference to it (see askPromptRef). */
    askPrompt?: string
    /** True when this session is an Ask Conductor one-shot (session.kind ===
     *  'ask'). Threaded explicitly rather than inferred from askPrompt, which
     *  is empty for a question-less Ask launch and cleared on every restart
     *  (#266 MAJOR-5): those inferences armed a watchdog on an ephemeral,
     *  badge-less surface. */
    isAsk?: boolean
    startFrom?: boolean // the Logs page's Start from this: a tab that keeps askPrompt as an Ask launch does, and is no Ask session
    elevated?: boolean
    configLabel?: string
    /** Config id that owns the session. Stamped onto the session-log row for per-config filtering. */
    configId?: string
    /**
     * Task 9: per-config logging opt-out. DEFAULT-TRUE — only an explicit `false`
     * disables run registration for this session (the global settings flag and
     * shellOnly/ssh/provider gates still apply). The SessionDialog UI toggle that
     * binds this is a later task (T16); this field is plumbed end-to-end now.
     */
    loggingEnabled?: boolean
    useResumePicker?: boolean
    legacyVersion?: { enabled: boolean; version: string }
    agentsConfig?: Array<{ name: string; description: string; prompt: string; model?: string; tools?: string[] }>
    // Widened to string — the IPC schema's charset guard (/^[a-zA-Z0-9_-]+$/) is the real contract.
    effortLevel?: string
    // Per-config permission mode -> `--permission-mode`. 'default'/'' => no flag.
    // IPC schema constrains to the CLI's own mode choices.
    permissionMode?: string
    // Advanced escape hatch appended verbatim to the claude command. IPC schema
    // charset-guards it (no shell metacharacters) and rejects CCC-managed flags.
    extraArgs?: string
    disableAutoMemory?: boolean
    model?: string
    /** Per-session account isolation: spawn claude under this profile's CLAUDE_CONFIG_DIR. */
    profileId?: string
    /** MAIN-INTERNAL (rc.15 review R3): set by the deferred re-entry after a
     *  profile refresh wait. Never accepted from the renderer -- pty:spawn builds
     *  its options object field by field and does not copy this one. */
    refreshAwaited?: boolean
    /** MAIN-INTERNAL (2026-09-22): the project-settings gate's verdict for the
     *  working directory, set by the deferred re-entry after the gate answers.
     *  `undefined` means "not gated yet"; never accepted from the renderer. */
    projectGate?: ProjectGateResult
    /** MAIN-INTERNAL: the directories `projectGate` is a verdict FOR, as the
     *  gate spelled them. The re-entry re-derives its working directory from
     *  disk, and a directory that appeared, vanished or was re-pointed during
     *  the deferral would otherwise run under a verdict formed for another
     *  one (adversarial re-attack, MAJOR): the spawn refuses any directory
     *  not in this set. Never accepted from the renderer. */
    projectGateDirs?: string[]
    /** v1.5 P6: when true, register session into MCP server's codex_review opt-in set. */
    enableCodexReview?: boolean
    /**
     * T8b (bug #5): app-relaunch exact-conversation resume. The renderer passes
     * the persisted {uuid,cwd} on a restored session so the respawn resumes the
     * SAME conversation it was on at quit (not the newest in the cwd's folder).
     * In-session Restart/Switch DO NOT set this — main self-captures via
     * the tab slot's resume target (resumeTargetTaken). Fail-open: ignored if the transcript/cwd no longer exist.
     * Codex (P3.5): the same field, resumed with `codex resume <id>` when the
     * conversation's rollout is in the launch's realm; a Restart resumes the
     * tab's kept conversation (its tab fact since S2.7).
     */
    resume?: { uuid: string; cwd: string }
    provider?: 'claude' | 'codex'
    codexOptions?: {
      model?: string
      reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra'
      permissionsPreset: 'read-only' | 'standard' | 'auto' | 'unrestricted' | 'plan'
      /** P3.11 (row 62): the IPC schema checks it; buildCodexSpawn again. */
      extraArgs?: string
    }
    /** MAIN-INTERNAL (WP2, plan A10): the Codex session's prepared launch --
     *  its account lease, executable and realm environment. Set only by
     *  pty:spawn in main; never accepted from the renderer. */
    codexLaunch?: CodexLaunch
  },
  /** MAIN-INTERNAL: the session end parked on a superseded wait (see
   *  spawnPty): carried to this spawn's own wait if it parks; dropped once its
   *  PTY is registered. */
  parkedEnd: ParkedEnd | undefined,
  /** MAIN-INTERNAL: the provider a LOCAL launch starts, looked up in the
   *  registry by the caller before this runs (localLaunchFor: an id that is
   *  not registered, or whose provider declares no session launches, was
   *  refused there and never reaches here). Null for an SSH launch, which is
   *  not asked and takes its own branch below unchanged, and for a terminal
   *  tab, which starts no provider. */
  localLaunch: LocalLaunch | null,
  failed: { sessionEnded?: true } = {}, // S2.6 H3: a throw after the adoption ended the session; a caller writes its reason only
): void {
  // P3.16a round 2 (Q5): a Restart's mark is for the exit of the process it
  // ended before this spawn; this spawn's own process ends as any other does.
  // Here, so every way a spawn starts clears it (spawnPty, a prepared spawn,
  // the re-entry after a refresh wait; fixer 3, F2).
  takeRestart(sessionId)
  logInfo(`[pty] Spawning PTY for session ${sessionId} (ssh=${!!options?.ssh}, shellOnly=${!!options?.shellOnly}, cwd=${options?.cwd ? describePathForLog(options.cwd) : 'default'})`)

  // T8b (bug #5): a Restart / Switch account reuses this id. The live
  // conversation's resume target is read HERE, before killPty, while the binder
  // still holds it, else the one the Restart's kill read (a held session's exit
  // clears the bind before this spawn): restart-resume-target.ts. Only for
  // Claude non-shell, non-SSH sessions. Kept (the Claude Code tab slot) AFTER
  // killPty (whose cleanup row lets go of it), so a fresh capture survives its own kill.
  const capturedResumeTarget = captureResumeTarget(sessionId, !options?.ssh && !options?.shellOnly && (options?.provider ?? 'claude') === 'claude')

  killPty(sessionId)
  openSession(sessionId) // S2.6 H1: before this spawn acquires anything; its keys are claimed in the record's key table

  if (capturedResumeTarget) {
    resumeTargetKept(sessionId, capturedResumeTarget)
    logInfo(`[pty] T8b captured resume target for ${sessionId}: uuid=${capturedResumeTarget.uuid} cwd=${describePathForLog(capturedResumeTarget.cwd)}`)
  }

  const cols = options?.cols || 120
  const rows = options?.rows || 30

  let ptyProcess: pty.IPty, takenOver: KeptSessionTakenOver | null, run: Run | null = null // S16 step 5: a kept session its restored tab takes over (launch-bindings.ts)
  // P3.12 round 6 (Z1): when this launch's Codex process was started (taken before
  // its spawn): the moment the session became not indexed, when it launched so.
  let codexLaunchedAt: number | undefined
  // P3.16 (M1): the same for this launch's Claude process. A take-over sets both: when the update let go of it.
  let claudeLaunchedAt: number | undefined

  // Hoisted to function scope so the shared post-spawn tail (session-log capture)
  // can read them for EVERY branch (a tab on another machine / codex / claude / shell-only). They were
  // previously declared inside the codex/claude branches and so were out of scope
  // at capture?.start() in the tail -> a latent ReferenceError on spawn-with-logging.
  const resolvedCwd = resolveCwd(options?.cwd)
  // S2.8: this launch's own facts, read before its spawn; its route and a remote tab's machine are said by the place
  // that decides each, and its run is given them all at its adoption (session-directory.ts LaunchFacts).
  beginLaunch(sessionId, launchOwnFacts(options, resolvedCwd))
  // FIX 4: the directory Claude is ACTUALLY launched in. Defaults to the
  // configured resolvedCwd, but the Claude branch overrides it to the resume
  // target's real cwd (claudeCwd) when an exact-resume applies. runStart()'s
  // projectCwd + the heuristic binder's registerRun() must use THIS so the run
  // is stamped with — and the 20s fallback scans — the folder Claude ran in.
  let effectiveLaunchCwd = resolvedCwd
  // Part A: the resume uuid an exact-resume applied (function-scoped so the
  // deterministic resume-bind at the registerRun site below can see it). Null
  // unless the Claude branch resolved an exact-resume launch.
  let resumeUuidForBind: string | null = null
  let resolvedProfileId: string | undefined = undefined
  // A sign-in tab on this computer whose Claude Code line was built (the
  // shell-only branch below): the provider it
  // starts. Its PTY is registered with it (`signInProvider`), so it counts as
  // that provider in use for as long as it is open (countUnleasedAgentSessions).
  let signInPtyProvider: ProviderId | null = null

  // The launch line's hold (RunInput.launchPending, plan S2.4): a PTY exists
  // ~300 ms before its launch line is written, a bare shell all that time, and
  // a write landing there with a trailing `\r` ran as a SHELL COMMAND (an Ask
  // Conductor question executed by PowerShell). So the run is adopted with the
  // hold and writePty holds its writes on it; the launch timer releases them
  // here, in order, or drops them when the launch never landed (the run was
  // killed or replaced inside the window, or the write threw). The hold is the
  // run's own: a newer run of the tab has its own, which this timer never touches.
  let launchWriteScheduled = false
  const releaseLaunchHold = () => {
    const input = run?.input
    if (!input) return
    input.launchPending = false
    if (!input.pending.length) return
    logInfo(`[pty] Replaying ${input.pending.length} buffered write(s) for ${sessionId}`)
    for (const data of input.pending) {
      // Same chunking rule the live path uses: a paste larger than
      // WRITE_CHUNK_SIZE overflows/truncates ConPTY's input buffer if written in
      // one go. Holding a write must not change how it is delivered.
      if (data.length > WRITE_CHUNK_SIZE) writeChunked(run, data)
      else ptyProcess.write(data)
    }
    input.pending.length = 0
  }
  const abandonLaunchHold = () => {
    const input = run?.input
    if (!input) return
    input.launchPending = false
    if (input.pending.length > 0) logWarn(`[pty] Dropping ${input.pending.length} held write(s) for ${sessionId}: launch never completed`)
    input.pending.length = 0
  }

  if (options?.ssh) {
    // Every tab on another machine goes through the session helper, or starts nothing and says why (remote-helper/index.ts).
    // 2.1.3-beta.40 (lane LEG39, PR 6): the old SSH path that stood here is deleted.
    ptyProcess = remoteHelperPty(win, sessionId, options, cols, rows)
  } else if (localLaunch && (takenOver = takeOverKeptLaunch({ win, sessionId, launch: localLaunch, resolvedCwd, cols, rows, codexLaunch: options?.codexLaunch, profileId: options?.profileId, isAsk: options?.isAsk === true }))) {
    ({ ptyProcess, launchCwd: effectiveLaunchCwd, conversation: resumeUuidForBind, profileId: resolvedProfileId, since: claudeLaunchedAt } = takenOver); codexLaunchedAt = claudeLaunchedAt
    sayLaunch(sessionId, { route: 'local-helper', designatedWorktree: launchWorktree(resolvedCwd, sessionId) }) // S2.8: the helper hands its kept session back
    if (options?.provider === undefined) options = { ...options, provider: localLaunch.id } // as the Claude Code branch does: its options name the provider looked up
  } else if (localLaunch?.local) {
    // 2.1.3-beta.19 section 2: a provider whose CLI is the
    // terminal's own program starts by its package's local launch group
    // (SessionProvider.localLaunch; localLaunchOf gives it to an id no row
    // names, whose package has one). This branch names no provider: the
    // group is the session's own provider's, given the provider the lookup
    // found, and this run's records and doors (localLaunchCore).
    sayLaunch(sessionId, { designatedWorktree: launchWorktree(resolvedCwd, sessionId) }) // S2.8: said before the spawn (its route: its spawnAgentPty's)
    ;({ ptyProcess, launchedAt: codexLaunchedAt } = localLaunch.local.start({ win, sessionId, id: localLaunch.id, provider: localLaunch.provider, options, resolvedCwd, cols, rows }, localLaunchCore))
  } else {
    // Local session — delegate binary + env construction to the provider.
    // The post-spawn shell-write (cd + claude command) stays here; only the
    // bare shell + env comes from the provider.
    // Reached by a session whose row is `claude-shell`, which is Claude Code
    // and no other provider (launchStyleOf), with the provider the registry
    // holds for it, and by a terminal tab, which starts no provider: its shell
    // is the one the Claude Code package builds, as before. Every other id took
    // its package's local launch group above, or was refused by the lookup
    // before anything of the session was touched (localLaunchOf). The branch
    // says the same of itself: what follows is Claude Code's launch, so a
    // launch of any other style or id stops here.
    if (localLaunch && (localLaunch.style !== 'claude-shell' || localLaunch.id !== CLAUDE_SHELL_PROVIDER)) throw notStartable(localLaunch.id)
    // A session that names no provider starts Claude Code (the lookup's
    // answer for it). From here on its options name the provider that was
    // looked up, so everything after reads one answer: the run this launch is
    // registered as, for the log, is that provider's, as it is for a session
    // that names it. On this local branch only, and only for a launch that
    // starts a provider: a terminal tab's options, and an SSH launch's, are
    // never changed.
    if (localLaunch && options?.provider === undefined) options = { ...options, provider: localLaunch.id }
    const shellOnly = options?.shellOnly
    // A sign-in tab on this computer: the
    // provider it starts, or null. local-sign-in-tab.ts says which spawn is
    // one, why the app starts Claude Code in it, and on which account.
    const signInProvider = localSignInProvider(options)
    const signInTab = signInProvider !== null
    const provider = localLaunch ? localLaunch.provider : getProvider('claude')
    // Read classicTerminalCopyPaste + theme fresh on every spawn (default true /
    // dark when absent). The theme drives COLORFGBG so Claude's startup theme
    // auto-detection matches CCC; 'system' follows the OS via nativeTheme.
    const claudeSpawnSettings = readConfig<{ classicTerminalCopyPaste?: boolean; theme?: string; clickableQuestions?: boolean; disableBackgroundTasks?: boolean }>('settings')
    const classicTerminalCopyPaste = claudeSpawnSettings?.classicTerminalCopyPaste !== false
    // Clickable question options (CC >= 2.1.195) default OFF in CCC.
    const clickableQuestions = claudeSpawnSettings?.clickableQuestions === true
    // Background tasks/agents disabled by default so a stray Ctrl+B / bg can't strand a session.
    const disableBackgroundTasks = claudeSpawnSettings?.disableBackgroundTasks !== false
    const hostColorScheme = resolveHostColorScheme(
      claudeSpawnSettings?.theme,
      nativeTheme.shouldUseDarkColors,
    )
    // Review R-3: as Codex's local launch, an opening question is honoured only on a launch made as Ask Conductor or as the Logs
    // page's Start from this (startFrom); pty:spawn drops it first from any other, and on any other it is ignored, with a fixed sentence.
    const claudeAskPrompt = options?.isAsk === true || options?.startFrom === true ? options?.askPrompt : undefined
    if (options?.askPrompt && options?.isAsk !== true && options?.startFrom !== true) logWarn(`[pty-manager] Claude ${sessionId}: an opening question on a launch that is not Ask Conductor's is ignored`)
    // The flat fields folded into the shared part and the session's own part (foldFlatSpawn); a shell also carries the tab variables.
    const { cmd: spawnCmd, args: spawnArgs, env: spawnEnv } = provider.buildSpawnCommand(foldFlatSpawn(provider.spawnPart, {
      sessionId, cwd: options?.cwd, cols, rows,
      shellOnly: options?.shellOnly,
      elevated: options?.elevated ?? options?.terminalOptions?.elevated,
      // The install or update tab finds what its line starts only in the
      // folders PATH names in full on Windows (buildClaudeLocalSpawn).
      fullyQualifiedLookup: options?.shellOnly === true && options?.terminalOptions?.noCommandSecrets === true,
      // A sign-in tab's shell is the Claude session's launcher (buildClaudeLocalSpawn).
      signIn: signInTab,
      terminalSecret: options?.terminalSecret, commandSecrets: options?.commandSecrets,
      legacyVersion: options?.legacyVersion, effortLevel: options?.effortLevel, disableAutoMemory: options?.disableAutoMemory,
      model: options?.model, useResumePicker: options?.useResumePicker, agentsConfig: options?.agentsConfig,
      classicTerminalCopyPaste, clickableQuestions, disableBackgroundTasks,
      hostColorScheme, askPrompt: claudeAskPrompt,
    }), shellOnly ? terminalTabEnvOf(claudeSpawnSettings) : undefined)
    const wantProfileId = options?.profileId
    // Validate before the join. This is the FOURTH site with the resolver shape,
    // and the only one that is inline rather than a named function, which is why
    // it was missed when the other three were guarded. `pty:spawn` types
    // profileId as `z.string().optional()` — a type check, not a charset one — so
    // a renderer-supplied `../x` reaches here. Without this, getProfileConfigDir
    // throws and the spawn hard-fails; with it, a crafted id is treated as an
    // account that is not set up here, below, and getProfileConfigDir's throw
    // stays genuinely unreachable.
    if (wantProfileId && isValidProfileId(wantProfileId) && fs.existsSync(getProfileConfigDir(wantProfileId))) {
      if (signInTab) assertSignInTabAccountActive(wantProfileId, sessionId); else if (!shellOnly) assertAccountActive(wantProfileId, sessionId)
      resolvedProfileId = wantProfileId
    } else if (signInTab) {
      // A sign-in tab whose account is not set up here, or that names none,
      // starts nothing: never on another account, nor on this computer's own
      // Claude sign-in (local-sign-in-tab.ts signInTabAccountRefusal).
      throw new Error(signInTabAccountRefusal(sessionId, wantProfileId))
    } else if (wantProfileId && !shellOnly) {
      // A Claude session runs on the account it names or not at all: never on
      // another account in its place. A deferred start writes this sentence to
      // the terminal (emitDeferredSpawnFailure); a direct one refuses pty:spawn.
      logWarn(`[profiles] session ${sessionId}: the account it names is not set up here (folder missing, or not an account id); the session is not started`)
      throw new Error(REMOVED_ACCOUNT_REFUSAL)
    } else if (wantProfileId) {
      logWarn(`[profiles] session ${sessionId}: profile dir missing or invalid for profileId=${wantProfileId}; the terminal opens without an account`)
    }
    // Clobber-proofing: a non-shell Claude session never runs on the bare global
    // home -- fall back to the captured primary profile.
    if (!shellOnly && !resolvedProfileId) {
      const primary = getPrimaryProfileId()
      if (primary && fs.existsSync(getProfileConfigDir(primary))) resolvedProfileId = primary
    }
    // rc.15 review R3: if the usage page is rotating this
    // profile's token right now, a PTY that starts would read the credential
    // generation being replaced -- and registering it afterwards cannot retract
    // the in-flight POST. Both local paths, the profile-pinned shell and the
    // interactive session, wait it out exactly as the background consumers do:
    // hold first (no further rotation can begin), wait, then re-enter with the
    // flag set; the pre-wait hold is released once the real spawn has taken its
    // own (shell-only) or is watched (interactive). No pending refresh: the
    // synchronous spawn below, exactly as before.
    //
    // The provider a held launch starts, for deferSpawnUntil: asked the launch
    // rule again when its wait ends, and counted as a session about to start
    // meanwhile. A sign-in tab starts Claude Code (signInProvider above), so
    // it is held as that provider's launch; any other terminal tab starts none.
    const heldAgent = localLaunch ? localLaunch.id : signInProvider
    if (resolvedProfileId && !options?.refreshAwaited) {
      const pending = pendingProfileRefresh(resolvedProfileId)
      if (pending) {
        deferSpawnUntil(win, sessionId, resolvedProfileId, parkedEnd, pending,
          `profile ${resolvedProfileId} is mid-refresh -- holding the spawn until it settles`,
          () => ({ ...options, refreshAwaited: true }),
          heldAgent)
        return
      }
    }
    // THE PROJECT GATE (managed launches, layer 3). Before a session runs in a
    // managed account's realm, its working directory's own settings files are
    // checked for a credential helper, an account pin, a provider switch or an
    // endpoint redirect. The check is asynchronous and bounded (it must never
    // block the main thread on a dead share -- see managed-launch-diagnostics),
    // so the spawn is DEFERRED exactly as it is for a refresh wait, and re-enters
    // with the verdict. withProfileHome then enforces it: a refusal throws, and
    // on this deferred path the throw is what emitDeferredSpawnFailure prints
    // in red in the terminal, file and key named, before the exit code. The
    // verdict is main-internal: pty:spawn never copies it from the renderer.
    //
    // EVERY directory the spawn can land in is gated, not just the configured
    // one. The Claude branch below relaunches an exact resume in the
    // conversation's OWN directory -- the persisted `options.resume.cwd` or the
    // self-captured transcript target -- which for a session that ran in its
    // designated worktree differs from `resolvedCwd` every time. Gating only
    // `resolvedCwd` therefore checked a directory the resumed CLI did not run
    // in and left the one it did unchecked (adversarial review, BLOCKER). The
    // resume decision itself stays where it is: it consumes the captured
    // target and may relocate a transcript, so it cannot run twice across a
    // deferral. The candidate is PEEKED here, not consumed, and spelled the way
    // the launch will spell it; the two verdicts merge into one.
    // Ask Conductor: git stops at the help folder's parent, for the session,
    // the picker it may run, and the picker list its launch is checked for
    // (askGitCeiling). A session that is not Ask's is unchanged.
    const askCeiling = options?.isAsk === true ? askGitCeiling(resolvedCwd, os.platform()) : undefined
    if (resolvedProfileId && options?.projectGate === undefined) {
      const gateDirs = managedLaunchGateDirs(sessionId, resolvedCwd, options)
      const gateProfileId = resolvedProfileId
      // The picker's candidates join the set (see pickerCandidateDirs); the
      // verdict and the FULL set the picker may relaunch in travel together.
      // The launch's own folders decide the launch; each OTHER worktree is
      // gated on its own, and only a clean one joins the set: a sibling that
      // refuses (another agent's worktree, say) is left out of the set and
      // does not refuse the launch (gatePickerSiblingDirs, which logs each
      // folder left out).
      const pickerEnv = askCeiling ? askGitEnvironment(process.env, askCeiling, os.platform()) : process.env
      const pending = (managedPickerLaunch(options) ? pickerCandidateDirs(resolvedCwd, pickerEnv) : Promise.resolve<string[]>([]))
        .then(async (candidates) => {
          // Windows: the account's sign-in folders are checked owner-only (once a
          // run, asynchronously) while the launch is held here, so the launch
          // below reads their verdict instead of finding none (account-profiles).
          // The project scans run alongside that check, as they did before the
          // siblings were split out: the launch's own folders first, then each
          // sibling, one scan slot throughout. A refused launch starts nothing,
          // so its siblings are not worth a scan. The launch's own folders go
          // into the set as gatePickerSiblingDirs hands them back (`launch`):
          // the configured folder always, the resume target's only when a
          // folder is there once the gate has answered, so a folder made at an
          // absent target later is outside the set and a launch into it is
          // refused (assertGatedDirectory).
          const [{ verdict, handed }] = await Promise.all([
            gateManagedLaunchDirs(gateDirs).then(async (v) => ({
              verdict: v,
              handed: v.status === 'refused' ? { launch: gateDirs, clean: [] as string[] } : await gatePickerSiblingDirs(gateDirs, candidates),
            })),
            checkProfileCredentialFolders(gateProfileId),
          ])
          const dirs = [...new Set([...handed.launch, ...handed.clean])]
          return { verdict, dirs }
        })
      deferSpawnUntil(win, sessionId, resolvedProfileId, parkedEnd, pending,
        `checking the project settings in ${gateDirs.map(describePathForLog).join(' and ')}${managedPickerLaunch(options) ? ' and every worktree the resume picker may open' : ''} before the managed launch`,
        ({ verdict, dirs }) => ({ ...options, refreshAwaited: true, projectGate: verdict, projectGateDirs: dirs }),
        heldAgent)
      return
    }
    // Home selection (Bug 2): EVERY session of an account -- shell-only (plain
    // shells + the add-account login flow) AND interactive Claude -- runs in the
    // account's shared PROFILE home. That way concurrent sessions of one account
    // share ONE rotating-OAuth credential store and coordinate token refreshes the
    // way a normal single-account install does. The old per-session-home model gave
    // each session a private COPY of the credential; the first refresh rotated the
    // token and invalidated every other copy, forcing a re-auth on resume.
    // Auth-outside-CCC fix: before a session reads the primary account's profile
    // home, pull a fresher global token (e.g. a /login the user ran OUTSIDE CCC)
    // into it so this session starts on the live token. Primary-only + email-guarded;
    // no-op otherwise.
    try { syncPrimaryCredentialsWithGlobal() } catch { /* best-effort */ }
    let home: string | null = null
    if (resolvedProfileId) {
      try { setupProfileLinks(resolvedProfileId) } catch (e) { logWarn(`[profiles] session ${sessionId}: home refresh failed: ${e}`) }
      home = getProfileConfigDir(resolvedProfileId)
    }
    // Layer 4 (the preflight report on this launch) is recorded by
    // withProfileHome itself, from the launch CONTEXT passed here. It used to be
    // a separate call on this line -- which reported the PTY path and none of
    // the other four (adversarial review, MAJOR 9). `cwd` is passed so the
    // report can name project-owned settings the host control is suppressing;
    // the files themselves are never read for anything else and never modified.
    // Every session runs the installed Claude Code (resolveClaudeForPty below):
    // a version pinned in an older release is not used (2.1.1-beta.3), so the
    // preflight checks the floor against the installed CLI, as for any launch.
    const recordUnverifiedDirectory = (directory: string): void => {
      if (home && resolvedProfileId) recordManagedLaunchPreflight(sessionId, resolvedProfileId, home, spawnEnv, options?.projectGate ?? null, 'launch', { launchDirectoryUnverified: directory })
    }
    assertGatedDirectory(options, resolvedCwd, 'working directory', recordUnverifiedDirectory)
    const finalSpawnEnv = withProfileHome(spawnEnv, home, { launchId: sessionId, cwd: resolvedCwd, probe: false, projectGate: options?.projectGate ?? null })
    // Give the resume-picker (run inside this PTY) the CONFIG dir so it can read
    // session-state.json and label conversations with their CCC work name
    // (customName). Read-only, best-effort — never block the spawn (#130).
    try { finalSpawnEnv.CCC_CONFIG_DIR = getConfigDir() } catch { /* best-effort */ }
    // Ask Conductor's git environment (askGitEnvironment): its ceiling, in
    // one spelling, and none of the variables that name a repository.
    if (askCeiling) {
      const askEnv = askGitEnvironment(finalSpawnEnv, askCeiling, os.platform())
      for (const k of Object.keys(finalSpawnEnv)) if (!(k in askEnv)) delete finalSpawnEnv[k]
      finalSpawnEnv.GIT_CEILING_DIRECTORIES = askCeiling
    }
    // The directories this launch's verdict covers, for the resume picker: it
    // relaunches the CLI in the chosen conversation's worktree and must not
    // step outside the gated set (see pickerCandidateDirs). Only a managed
    // launch carries one; an unmanaged picker is not gated and gets nothing --
    // not even a value inherited from CCC's own environment (a dev CCC started
    // inside a managed tile), which would make its picker refuse retargets for
    // a gate that never ran (the same rule as CCC_SESSION_WORKTREE below).
    if (options?.projectGateDirs) finalSpawnEnv.CCC_GATED_DIRS = JSON.stringify(options.projectGateDirs)
    else delete finalSpawnEnv.CCC_GATED_DIRS
    // Session isolation + Agent Canvas (ADR-016): CCC DESIGNATES where this
    // session's guard worktree lives — `<worktree base>/<ccc-session-short>`,
    // derived from the CONFIGURED project directory and CCC's own session id,
    // never from anything the agent writes — tells the guard through
    // CCC_SESSION_WORKTREE, and (below, once the project itself is registered
    // as a served root) designates the same path as a pending canvas root, so
    // a mockup the agent writes into its own worktree is renderable by
    // htmlPath. Interactive Claude sessions only: the canvas is bound to those.
    // Null when the project is not a primary git checkout (the guard has
    // nothing to anchor to there either).
    const designatedWorktree = !shellOnly && !isHomeOrAncestor(resolvedCwd)
      ? designatedWorktreeDir(resolvedCwd, sessionId)
      : null
    sayLaunch(sessionId, { designatedWorktree }) // S2.8: this launch's facts (its route: its spawn's)
    // Set only when THIS session designates; otherwise DELETE any value inherited
    // from CCC's own environment (a dev CCC launched from inside a guarded tile
    // inherits the outer tile's CCC_SESSION_WORKTREE — it must not leak into a
    // shell-only / home-project / non-designated session and misdirect its guard).
    if (designatedWorktree) finalSpawnEnv.CCC_SESSION_WORKTREE = designatedWorktree
    else delete finalSpawnEnv.CCC_SESSION_WORKTREE
    logInfo(`[profiles] session ${sessionId} account spawn: requestedProfileId=${wantProfileId ?? '(none)'} resolvedProfileId=${resolvedProfileId ?? '(none/bare-global)'} shellOnly=${shellOnly} USERPROFILE=${home ?? '(real home)'}`)
    // Reliable, drift-immune account identity: capture once at spawn from the
    // session's profile (or the default ~/.claude.json), never re-read.
    // B3: capture is deferred until AFTER the interactive Claude pty.spawn
    // succeeds (see below) so a spawn throw can't leak the per-session map entry,
    // and shell-only sessions (no Claude) never capture.

    // C item (completion plan, section 7; fixed in P3.10): everything from the
    // spawn to the data hook can throw (a quoting refusal, a store refusing a
    // root, a settings read), and a throw here used to leave the process just
    // started running untracked: no session entry, no exit handler, never
    // killed. It is now ended, with what this spawn had taken, and the throw
    // goes on to the caller as before (Codex's local launch does the same).
    let localStarted: pty.IPty | undefined
    try {
    if (shellOnly) {
      logInfo(`[pty-manager] Launching shell-only PTY: ${spawnCmd} ${spawnArgs.join(' ')} cwd=${describePathForLog(resolvedCwd)}${options?.elevated ? ' (elevated)' : ''}`)

      // A sign-in tab's line (signInTab above), built BEFORE the shell starts
      // and only under the account's own home (local-sign-in-tab.ts
      // localSignInLine), so a line that cannot be built starts nothing.
      const signInLine = signInTab
        ? localSignInLine({ sessionId, home, platform: os.platform(), cwd: resolvedCwd, claudeBin: () => resolveClaudeForPty().cmd })
        : null
      signInPtyProvider = signInLine !== null ? signInProvider : null

      ptyProcess = spawnPlainPty({ sessionId, elevated: (options?.elevated ?? options?.terminalOptions?.elevated) === true, plain: options?.plainTerminal === true }, spawnCmd, spawnArgs, {
        name: 'xterm-256color',
        cols,
        rows,
        cwd: resolvedCwd,
        env: finalSpawnEnv,
        useConpty: true
      })
      localStarted = ptyProcess

      // Explicitly cd to ensure the shell is in the right directory
      // (PowerShell profiles can change cwd before the user sees the prompt)
      const isWin = os.platform() === 'win32'
      // Through the shared helper, NOT a local re-escape. This line is the
      // shell-only twin of the Claude launch path and carries the identical
      // value (resolveCwd of the config's workingDirectory) into the identical
      // PowerShell construct — so the hand-rolled ASCII-only doubling here was
      // the same injection, reachable the same way, and it fires on the `cd`
      // before any binary runs. -LiteralPath because Set-Location otherwise
      // treats its argument as a WILDCARD: a real directory named `proj[1m]`
      // never matches, and the session silently starts in the wrong place.
      const cdCmd = isWin
        ? `${PS_SET_LOCATION} -LiteralPath ${quoteArgForShell(resolvedCwd, true)}`
        : `cd ${quoteArgForShell(resolvedCwd, false)} 2>/dev/null; clear`
      // Off Windows the line above is sh syntax, quoted the sh way: it is typed
      // only into a sh-family shell. The tab's shell is the user's own login
      // shell (localSessionShell, as Alt+V classifies it; an elevated tab runs
      // the same shell under sudo); any other shell gets no line and starts in
      // the folder anyway, the PTY's own working folder. A held terminal this tab took over (the session helper) gets neither line.
      const typeCdLine = isWin || isShFamilyShell(localSessionShell(process.env, os.platform()))

      // Terminal-only first-run command. `{secret}` becomes a REFERENCE to the
      // CCC_ARG_SECRET env var (set from the keychain in buildClaudeLocalSpawn),
      // never the secret itself — see terminal-launch-line.ts for the contract.
      const launchLine = buildTerminalLaunchLine(options?.terminalOptions, isWin)

      launchWriteScheduled = true
      setTimeout(() => whenHeldKnown(ptyProcess, (held) => {
        // Liveness guard: a kill / Restart / app-quit can land in this wait (300ms, then
        // whether a take-over held) — writing to a dead or already-replaced PTY here would throw
        // inside the timer (uncaught in main). Only write when our PTY is still
        // the registered one.
        if (!isCurrent(run)) { abandonLaunchHold(); return }
        try {
          // A sign-in tab types its Claude Code line alone, as its start
          // command, through the start command's own write below (no new
          // write: the session input ownership test's allow-list only
          // shrinks): the line carries its own change of folder, so the tab
          // types no folder line, and its shell is the Claude session's
          // launcher, so any first-run command is not typed.
          if (typeCdLine && !held && signInLine === null) ptyProcess.write(cdCmd + '\r')
          // Queued straight after the cd: the shell runs them in order, so the
          // command always starts in the configured directory.
          const startLine = signInLine !== null ? signInLine : launchLine
          if (startLine && !held) {
            if (signInLine !== null) logInfo(`[pty-manager] sign-in tab ${sessionId}: starting Claude Code so the account can sign in`)
            else logInfo(`[pty-manager] shell-only first-run command for ${sessionId}: ${launchLine}`)
            ptyProcess.write(startLine + '\r')
          }
          releaseLaunchHold()
        } catch { abandonLaunchHold() /* session died mid-launch */ }
      }), 300)
    } else {
      // Claude Code's start: its package's local launch group (providers/claude/local-launch.ts), given the shell and
      // the variables this branch prepared above; it answers what it launched and the line to type after its wait.
      // A package that has no such group is no way to start it: refused, nothing started.
      if (!provider.localLaunch) throw notStartable(provider.id)
      const started = provider.localLaunch.start({
        win, sessionId, id: provider.id, provider, options, resolvedCwd, cols, rows,
        prepared: {
          spawnCmd, spawnArgs, finalSpawnEnv, resolvedProfileId, designatedWorktree, askCeiling, recordUnverifiedDirectory,
          started: (proc) => { localStarted = proc },
          resolveProgram: resolveClaudeForPty, getResumePickerPath, assertGatedDirectory, askGitEnvironment,
        },
      }, localLaunchCore)
      ptyProcess = started.ptyProcess
      claudeLaunchedAt = started.launchedAt
      effectiveLaunchCwd = started.launchCwd ?? effectiveLaunchCwd
      resumeUuidForBind = started.conversation ?? null
      if (started.typedLine !== undefined) {
        const escapedCmd = started.typedLine
        launchWriteScheduled = true
        setTimeout(() => {
          // Liveness guard (see shell-only branch): the 300ms launch-write can race a kill / Restart / app-quit;
          // writing to a dead/replaced PTY from this timer would crash main. Only write when our PTY is still registered.
          if (!isCurrent(run)) { abandonLaunchHold(); return }
          try {
            ptyProcess.write(escapedCmd + '\r')
            releaseLaunchHold()
          } catch { abandonLaunchHold() /* session died mid-launch */ }
        }, 300)
      }
    }

    // beta.33 lane S1: through the one output pipeline (session-output.ts).
    // rc.15 review R9: a restart replaces this id's
    // PTY synchronously and node-pty still delivers the old process's late
    // output; it must not reach the new terminal, its integrity monitor or its
    // watchdog (the run's own check, S2.3 emitRunOutput). The Watchdog (#235)
    // feed is a no-op unless armed (shell-only sessions never are, see below).
    // A terminal or sign-in tab starts no provider here, so feeds no run screen.
    const localOutput: RunOutputRoute = { screen: localLaunch?.provider.runScreen }
    ptyProcess.onData((data) => { emitRunOutput(run, data, localOutput) })
    } catch (err) {
      if (localStarted) {
        logWarn(`[pty] Local spawn for ${sessionId} failed after its process started; the process is ended (${(err as Error)?.message ?? err})`)
        try { localStarted.kill() } catch { /* already gone */ }
        dropGatewayToken(sessionId)
        removeFailedLaunchFiles(sessionId)
        try { walkCleanup(CLEANUP_ROWS, sessionId) } catch { /* best-effort */ }
        try { clearClaudeAccount(sessionId) } catch { /* best-effort */ }
        try { stopWatchingAccountIdentity(sessionId) } catch { /* best-effort */ }
      }
      throw err
    }
  }

  // appStartedCli: a local provider session starts its CLI here (localLaunch is
  // null for a terminal tab and for SSH). A sign-in tab stays a
  // terminal here (agent null, appStartedCli false), and `signInProvider`
  // makes it count as the provider it starts in use while it is open
  // (Run.signInProvider).
  const launchAgent = options?.provider ?? 'claude'
  run = adoptRun(sessionId, { ptyProcess, window: win, agent: options?.shellOnly ? null : launchAgent, appStartedCli: localLaunch !== null, ...(signInPtyProvider !== null ? { signInProvider: signInPtyProvider } : {}) }, launchWriteScheduled)
  const exiting = run // S2.6 H3: its exit point armed first; a throw before the live mark ends it as `failed`, then the session
  try {
    armSessionExit(exiting, (exitCode) => runExited(exiting, exitCode))
    openSession(sessionId) // the session's keys and the tab (opened by the spawn; again if its session ended since)
    // 2.1.3-beta.19 section 2: whose lifecycle object its teardown's first part asks.
    if (localLaunch) noteLaunchProvider(sessionId, localLaunch.id)
    // S2.7.4: a plain shell runs on the profile it was started under, under
    // its tab's provider; with none, no account is known.
    if (options?.shellOnly) setAccount(sessionId, resolvedProfileId ? { provider: launchAgent, id: resolvedProfileId } : null)
    // #48: a shell-only session pinned to a profile (a plain shell, or the
    // add-account /login shell) runs in that profile's credential home for its
    // whole life, but by design never captures an identity (B3), so it was
    // invisible to isProfileInUseByLiveSession -- the usage page could rotate
    // the token under a /login in progress, and the account could be deleted
    // under an open shell. Its run holds a transient-consumer ref instead
    // (S2.7.4: the run's, session-directory.ts Run.profileHold), taken only
    // after pty.spawn succeeded, mirroring B3 for the identity capture (a spawn
    // throw must not leave a ref nothing will ever release), and let go of on
    // both exit paths by the cleanup row profileHold: the kill's, or the
    // session's end. Interactive Claude sessions are not held here: the
    // identity capture covers them.
    if (options?.shellOnly && resolvedProfileId) holdProfile(run, acquireProfileConsumer(resolvedProfileId, { maxAgeMs: Infinity }))
    // P3.15 rounds 3 and 4 (K1, P4): every session's PTY, of every kind: an
    // error on its input or its output never quits the app.
    guardSessionPty(win, sessionId, run)
    updateSessionMeta({ id: sessionId, label: options?.configLabel ?? sessionId, cwd: options?.cwd, provider: options?.provider ?? 'claude' })
    // Watchdog (#235): any interactive Claude session on this computer arms here at spawn (the PTY runs claude directly).
    // A tab on another machine arms later, from the helper's own tab (remote-helper/): at spawn its PTY carries the
    // handshake (auth prompts, remote-controlled MOTD), which the watchdog must never be in a position to type into.
    // Never a bare shell (shellOnly), or an Ask Conductor one-shot (#266
    // MAJOR-5: an ephemeral ask surface must not grow a retry badge). No-op when
    // the feature is off (default). feedData already flows for every session.
    // P3.10 (row 43): a LOCAL Codex session too, with Codex's own patterns
    // (watchdog/codex-patterns.ts); a Codex session on another machine is the
    // session helper's (remote-helper/index.ts), and is not watched yet.
    const watchdogProvider = options?.provider ?? 'claude'
    if (!options?.shellOnly && !options?.ssh && (watchdogProvider === 'claude' || watchdogProvider === 'codex')) {
      getWatchdogManager()?.startWatchdog(sessionId, {
        provider: watchdogProvider,
        ssh: false,
        shellOnly: false,
        // Explicit kind flag (#266 MAJOR-5), never the askPrompt heuristic: that
        // was false for a question-less Ask launch and after every restart.
        ask: options?.isAsk === true,
        cols: options?.cols,
        rows: options?.rows,
      })
    }

    const { logSup, codexLocalRun } = bindLoggingRun({
      sessionId, options, localLaunch, effectiveLaunchCwd, resumeUuidForBind, resolvedProfileId, codexLaunchedAt, claudeLaunchedAt,
      runProvider: (options?.provider ?? 'claude') === 'codex' ? 'codex' : 'claude',
      codexRunProvider: !options?.ssh && !options?.shellOnly && (options?.provider ?? 'claude') === 'codex',
      claudeRunProvider: !options?.ssh && !options?.shellOnly && (options?.provider ?? 'claude') === 'claude',
      provider: options?.provider ?? 'claude',
    })
    // The session's end ends its logging run (finishSession's loggingRun row).
    run.logSup = logSup
    // Logs v2 (Task 8): arm the heuristic transcript-discovery fallback for this run.
    // The exact sources (hooks + statusline) bind first; if neither has bound ~20s
    // later, the binder scans ~/.claude/projects for the newest matching JSONL.
    // Gated on logSup (the consolidated shouldRegisterRun decision) + a known cwd,
    // and on a Claude run (P3.12: a Codex run is registered too, and has its own).
    if (logSup && effectiveLaunchCwd && !codexLocalRun) {
      // FIX 4: register with the effective launch cwd so the 20s heuristic
      // fallback scans the folder Claude ran in (the resume override when active).
      const binder = getTranscriptBinder()
      takeKey(sessionId, 'binderRun', () => binder?.registerRun(sessionId, effectiveLaunchCwd, Date.now()), () => endBinderRun(sessionId))
      // Part A: DETERMINISTIC RESUME-BIND. When an exact-resume applied we already
      // know the conversation's uuid + the real launch cwd, so we can bind that
      // exact transcript IMMEDIATELY — no waiting for the hooks/statusline exact
      // sources or the 20s heuristic. This fixes the observed first-/resumed-session
      // `nt=0` race at boot (the exact sources lose to boot wiring; the heuristic's
      // one-shot didn't recover it). Routed through notifyTranscriptPath so the
      // existing debounce + idempotent canonicalize apply; a stale path just no-ops.
      if (binder && resumeUuidForBind) {
        const resumePath = buildResumeTranscriptPath(effectiveLaunchCwd, resumeUuidForBind)
        if (resumePath) {
          logInfo(`[binder] resume-bind sid=${sessionId} path=${resumePath}`)
          binder.notifyTranscriptPath(sessionId, resumePath)
        }
      }
    }

    // Debug capture only — the transcripts worker tails Claude's own transcript
    // files, so PTY bytes are no longer recorded for logging.
    ptyProcess.onData((data) => {
      if (isDebugModeEnabled()) {
        logPtyOutput(sessionId, data)
      }
    })

    // A PTY IS RUNNING FOR THIS ID, marked last (the canvas ownership lease reads this fact, not the metadata map).
    markPtySessionAlive(sessionId)
    if (parkedEnd) letGoOfParkedKeys(parkedEnd) // S2.6 H1: the start landed; the replaced runs' keys it did not take go
  } catch (err) {
    failAdoptedRun(exiting, err)
    failed.sessionEnded = true
    throw err
  }
}

/**
 * A run's process reported its exit: the session's end, by the rule that
 * decides whether it is one. The restart race: the renderer's Restart kills
 * the old process and spawns again with the SAME id, and node-pty reports the
 * old exit asynchronously, after the new run is the record's. Ending the
 * session then would delete the NEW run's settings file, unregister its hook
 * secret and drop its run, so:
 *  - this run is still its session's (or the session has no run and no start
 *    pending): the session's end, at once;
 *  - a start of the id is pending (rc.15 review R3: a respawn waiting for its
 *    profile's refresh, the project gate or a preparation): the exit is stale
 *    only if that start lands, so the end is parked on it (ADR-009 Lens C:
 *    the first one parked is kept; a second only swapped which exit code the
 *    one pty:exit carried), and run by its cancel or a failure with no process;
 *  - a newer run took over: stale, nothing runs and the tab is not told
 *    (rc.14 review F8: the event is keyed by id only, so the tab would mark
 *    the LIVE replacement exited). The current run's own exit tells it.
 */
function runExited(run: Run, exitCode: number): void {
  const sessionId = run.session.id
  // P3.15 round 2 (J1): under node-pty's bundled ConPTY a Codex that quits by
  // itself can end before its exit code is known: said as unknown.
  const exitCodeKnown = typeof exitCode === 'number' && Number.isFinite(exitCode)
  logInfo(`[pty] PTY exited for session ${sessionId} with code ${exitCodeKnown ? exitCode : 'unknown'}`)
  const current = currentRun(sessionId)
  const pendingWait = current ? undefined : pendingStart(sessionId)
  const weAreCurrent = current ? current.ptyProcess === run.ptyProcess : !pendingWait
  if (weAreCurrent) {
    finishSession(run, exitCode)
    return
  }
  if (pendingWait) {
    logInfo(`[pty] Exit of the replaced PTY for ${sessionId} while its respawn waits for a profile refresh -- teardown handed to the wait`)
    if (!pendingWait.parkedEnd) pendingWait.parkedEnd = { run, exitCode }
    // S2.6 H1: a later exit the start does not keep (the first one parked is the session's end if the start does not land;
    // either may be the older run). Its run's keys wait with the parked end: not let go of now (the start has not claimed
    // anything yet, and a release of the launch files goes by the tab's id), but when the start lands, or before that end.
    else (pendingWait.parkedEnd.later ??= []).push(run)
    return
  }
  logInfo(`[pty] Stale exit for ${sessionId} — newer PTY has taken over, skipping cleanup and exit notification`)
  letGoOfRunKeys(run) // S2.6 H1: what it still holds of the five keys (the newer run did not take them again)
}

/** S2.6 H3: a launch that threw after its adoption: the run ends as `failed` (killed), then the session's end, once. */
function failAdoptedRun(run: Run, err: unknown): void {
  logWarn(`[pty] Spawn for ${run.session.id} failed after its process was adopted; the process is ended (${(err as Error)?.message ?? err})`)
  endRun(run.session.id, 'failed')
  sessionEndedBeforeExit(run)
  finishSession(run, -1)
}

// Large writes to WinPTY/ConPTY can overflow the console input buffer,
// causing truncation. Only chunk large writes (pastes); keystrokes go straight
// through. Constants + the crash-safe loop live in pty-chunked-write.ts (pure,
// unit-tested without the pty-manager dependency graph).
function writeChunked(run: Run | null, data: string): void {
  // R-010: re-check each chunk that the run is still current (a respawn replaces
  // it under the same sessionId) and try/catch the write inside the helper, so a
  // write to a killed/replaced PTY from the timer can never throw an uncaught
  // exception in main. Mirrors session-input's writeEnvelopeChunked.
  runChunkedWrite(data, {
    write: (slice) => run?.ptyProcess.write(slice),
    isAlive: () => isCurrent(run),
  })
}

/** The CLI setup terminal's 300 ms repeat check: it is the setup screen's, not a tab, so it has no run to carry it. */
const cliSetupSubmits: Pick<RunInput, 'lastSubmit'> = { lastSubmit: null }

// 2.1.3-beta.9 A1, A2: the session input module (./session-input) types for
// the app (the Watchdog's retry, a canvas marker, Ask Conductor's question, a
// channel message, the quit keys) through these ports; it imports nothing here.
setSessionInputPorts({
  write: (sessionId, data) => writePty(sessionId, data),
  run: (sessionId) => currentRun(sessionId)?.ptyProcess,
  // No tab is wrapped in tmux by the app now: a tab under tmux is attached to by the session helper, which says so itself.
  tmuxWrapped: () => false,
  providerOf: (sessionId) => { const s = currentRun(sessionId); return s ? s.agent ?? (s.appStartedCli ? 'claude' : null) : null },
  isAskSession: (sessionId) => askSession(sessionId),
})
// beta.33 lane S1: the Watchdog's feed of every tab's output (session-output.ts loads no Watchdog).
setSessionOutputWatchdog((sessionId, data) => { getWatchdogManager()?.feedData(sessionId, data) })
setLaunchBindingPorts({
  takenCodexLeases,
  noteGatewayToken, dropGatewayToken, markCodexConversationUncertain, dropConversationDoubt, conversationUncertain: (uuid) => uncertainCodexConversations.has(uuid),
  endSessionNotIndexed, savedConfigLoggingOff, markSessionNotIndexed, noteAgentRunFolder: holdRunFolder, codexRunWriters,
  closeCodexRunScreen: (sessionId) => closeRunScreens(sessionId), ledgerStores: { uncertainCodexConversations }, // beta.33 S2.1.1: the teardown ledger's reader only (launch-bindings.ts sessionStoresForTest)
})
/** 2.1.3-beta.19 section 2: what a provider's local launch group is handed
 *  (SessionProvider.localLaunch): its lifecycle core (the launch bindings'),
 *  and this module's records and doors a launch uses, so no package imports
 *  this module. */
const localLaunchCore: LocalLaunchCore = {
  ...lifecycleCore(), bindCodexLease, bindCodexPane, mintCodexHooks, keepCodexHooks, takenCodexLeases, releaseCodexLeaseOnExit: releaseLeaseWhenGone,
  closeRunScreens, typeAskQuestion, askLaunchFolderHolds, spawnAgentPty, noteAgentRunFolder: holdRunFolder, watchBundledConptyEarlyExit,
  // What Claude Code's start takes back and reads (providers/claude/local-launch.ts). Each is read when it is called, so
  // a test that stands in for one of these modules is touched only by a launch that asks.
  releaseRunFiles: (id) => releaseRunFiles(id), releaseRunToken: (id) => releaseRunToken(id), removeFailedLaunchFiles: (id) => removeFailedLaunchFiles(id),
  resumeTargetTaken: (id) => resumeTargetTaken(id), resourcesDirectory: () => getResourcesDirectory(),
}

export function writePty(sessionId: string, data: string): void {
  // Focus-report chunks (RC8): xterm emits the DECSET-1004 focus events
  // (\x1b[I focus-in, \x1b[O focus-out) as standalone writes when a session
  // pane gains or loses focus — i.e. on every session click/switch, for BOTH
  // sides of the switch. Claude Code's TUI enables 1004 and answers with a
  // small redraw, which must not count as the session "waking" from silence.
  // Arm the watchdog's activation grace so that redraw is excluded from sleep
  // bookkeeping. EXACT match only (user keystrokes and pastes never arrive as
  // exactly one of these two chunks), and the write itself is never altered,
  // blocked, or delayed by this.
  if (data === '\x1b[I' || data === '\x1b[O') {
    getWatchdogManager()?.noteRedrawTrigger(sessionId)
  }
  // rc.15 review R3, plan S2.4 H6: a tab with no process is given nothing. A
  // spawn still waiting (a profile refresh, the project check, a preparation)
  // has no shell the line was typed for, and a replay into the next one would
  // be a command the user never saw run; every spawn opens with its own kill,
  // so a write held for a later process was never replayed either
  // (tests/unit/sessions/run-input.test.ts, H6). Dropped and logged by its
  // size, never its text, BEFORE the duplicate-submit suppressor, so a
  // dropped line does not arm it against the user's own resend.
  const session = currentRun(sessionId)
  if (!session && sessionId !== '__cli_setup__') {
    logInfo(`[pty] Dropped write for ${sessionId} (${Buffer.byteLength(data)} bytes): ${pendingStart(sessionId) ? 'its spawn has not started' : 'it has no process'}`)
    return
  }
  // The 300 ms repeat check (sessions/run-input.ts): a double send of the
  // same submitted line is suppressed; keystrokes and escapes never are.
  const repeat = repeatOf(session?.input ?? cliSetupSubmits, data, Date.now())
  if (repeat !== null) {
    // Do NOT log the payload content — it can contain user prompts,
    // credentials, or other sensitive text that we don't want in log files.
    // Only log the metadata needed to diagnose the source of the duplicate.
    logInfo(`[pty] DUPLICATE SUBMIT SUPPRESSED for ${sessionId} (${repeat}ms apart, ${Buffer.byteLength(data)} bytes)`)
    return
  }

  try {
    if (!session) {
      writeCliSetupPty(data)
    } else if (!session.input.launchPending) {
      if (data.length > WRITE_CHUNK_SIZE) {
        writeChunked(session, data)
      } else {
        session.ptyProcess.write(data)
      }
    } else {
      // The PTY exists but is still the bare shell waiting for its launch
      // line (the run's hold, spawnPtyResolved): writing now would hand the
      // text to THAT shell, so it is held and replayed once the line is written.
      session.input.pending.push(data)
      logInfo(`[pty] Buffered write for ${sessionId} (launch line still pending, ${session.input.pending.length} pending)`)
    }
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code
    // S2.6 H4: a broken pipe ends the run (killed, its rows let go; its exit is the session's end), never left running.
    if (code === 'EPIPE' || code === 'EIO') endRun(sessionId, 'io')
    else throw err
  }
}

export function resizePty(sessionId: string, cols: number, rows: number): void {
  try {
    currentRun(sessionId)?.ptyProcess.resize(cols, rows)
    getPtyIntegrityMonitor()?.recordResizeApplied(sessionId, cols, rows)
    // Keep the watchdog's rendered pane wrapping like the real one (#266).
    getWatchdogManager()?.noteResize(sessionId, cols, rows)
    // WP2 PR 4, P4.1: and each provider's run screen's reading of it (Codex's).
    resizeRunScreens(sessionId, cols, rows)
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'EPIPE' || code === 'EIO') endRun(sessionId, 'io') // S2.6 H4, as a write's; any other resize error is ignored
  }
}

/** The cleanup rows (T3) of the release table (sessions/release-table.ts, where each row's why is written): what a run held,
 *  by session id. Walked at every kill, again at the session's end, and by a local spawn that fails after its process
 *  started; each call is a no-op when there is nothing to release. Not here on purpose: the held rows (S2.9), whose
 *  features say what a tab holds where they take it (release-table.ts hold). */
const CLEANUP_ROWS: CleanupCalls = {
  profileHold: (id) => { takeProfileHold(id)?.() },
  launchProvider: (id) => unbindLaunchProvider(id),
  integrityCount: (id) => getPtyIntegrityMonitor()?.resetSession(id),
  statusFile: (id) => cleanupStatusFile(id),
  resumeTarget: (id) => resumeTargetDropped(id),
  telemetry: (id) => unbindLaunchTelemetry(id),
  registrations: (id) => unbindLaunchRegistrations(id),
  // SECURITY (adversarial review, FINDING 1): unconditionally, at every kill too, so no Watchdog outlives its run.
  watchdog: (id) => { try { getWatchdogManager()?.stopWatchdog(id) } catch { /* best-effort teardown */ } },
}

/** The transcript binder's run for the session goes: its session-end row's call, and the release its key's claim gives
 *  (S2.6 H1), one function. */
function endBinderRun(sessionId: string): void { getTranscriptBinder()?.endRun(sessionId) }

/** What the session's end reads first, handed to each of its rows. The watched profile is read by the account-capture row,
 *  before the watch's stop clears it, for the profile backup after it. */
interface SessionEnd {
  readonly id: string
  readonly run: Run
  readonly exitCode: number
  readonly exitCodeKnown: boolean
  profileId: string | undefined
}

/** The session's end rows (T5) of the release table (sessions/release-table.ts: each row's why), in finishSession's order,
 *  the cleanup rows walked again between them. Each its own try (R1); a keyed row leaves a key a newer run holds (H1). */
const SESSION_END_ROWS: SessionEndCalls<SessionEnd> = {
  sessionRun: ({ id }) => dropRun(id, 'ended'),
  sessionMeta: ({ id }) => clearSessionMeta(id),
  liveMark: ({ id }) => markPtySessionGone(id),
  loggingRun: ({ id, run, exitCode, exitCodeKnown }) => { run.logSup?.runEnd(id, Date.now(), !exitCodeKnown || exitCode === 0 ? 'exited' : 'crashed') },
  indexedRun: ({ id }) => { setIndexed(id, null) },
  transcriptBinder: ({ id, run }) => { if (!keyHeldByNewer(run, 'binderRun')) endBinderRun(id) },
  logBinder: ({ id }) => { getCodexLogBinder()?.endRun(id) },
  sessionName: ({ id }) => forgetSessionName(id),
  // P3.16a round 2 (Q5): a Restart's mark (its next process not started yet) restarts the count quietly.
  servicesRecord: ({ id }) => { if (takeRestart(id)) getPtyIntegrityMonitor()?.resetSession(id); else getPtyIntegrityMonitor()?.endSession(id) },
  launchFiles: ({ id, run }) => unbindLaunchFiles(id, (key) => keyHeldByNewer(run, key)),
  reviewSession: ({ id }) => unregisterCodexReviewSession(id),
  reviewUsage: ({ id }) => disposeCodexReviewUsage(id),
  accountCapture: (end) => { end.profileId = getWatchedProfileId(end.id); if (!keyHeldByNewer(end.run, 'accountCapture')) clearClaudeAccount(end.id) },
  accountWatch: ({ id, run }) => { if (!keyHeldByNewer(run, 'accountWatch')) stopWatchingAccountIdentity(id) },
  profileBackup: ({ run, profileId }) => { if (profileId && !keyHeldByNewer(run, 'accountWatch')) { try { backupProfileHomeToCanonical(profileId) } catch { /* best-effort */ } } },
  credentialSync: ({ run }) => { if (!keyHeldByNewer(run, 'accountWatch')) { try { syncPrimaryCredentialsWithGlobal() } catch { /* best-effort */ } } },
  vision: ({ id }) => { try { teardownVisionSession(id) } catch { /* best-effort */ } },
  canvasLink: ({ id }) => forgetSessionForCanvas(id),
  captureTime: ({ id }) => forgetCaptureSlot(id),
  sessionKeys: ({ id }) => closeSessionKeys(id),
  exitNotice: ({ id, run, exitCode }) => {
    if (run.window.isDestroyed()) {
      logDebug(`[pty] Window already destroyed, skipping exit notification for ${id}`)
      return
    }
    run.window.webContents.send(`pty:exit:${id}`, exitCode)
  },
}

/** The session's end (T5): every session-end row of the release table once, in its order, with the cleanup rows walked
 *  again at T3's place. Reads the window and the logging run from the run whose exit it is. */
function finishSession(run: Run, exitCode: number): void {
  const exitCodeKnown = typeof exitCode === 'number' && Number.isFinite(exitCode)
  walkingEnd(run, () => walkSessionEnd(SESSION_END_ROWS, CLEANUP_ROWS, { id: run.session.id, run, exitCode, exitCodeKnown, profileId: undefined }))
}

/** S2.6 H1: the keys the runs a parked end carries (its own, and the later exits it did not keep) still hold, each run's
 *  let go of by the release its claim gave: when the start they waited on landed (its own claims replaced what they
 *  share), or just before the session's end of that parked end (a key a newer run of the carried ones holds would be
 *  left by that end's rows). A run holds the keys of its own identity only (takeRunKeys): nothing of a newer run's. */
function letGoOfParkedKeys(parked: ParkedEnd): void {
  for (const run of parked.later?.splice(0) ?? []) letGoOfRunKeys(run)
  letGoOfRunKeys(parked.run)
}

/** The session's end a start that did not land hands to its parked end (S2.5.2): its carried runs' keys first, then the
 *  end of the run whose exit was parked, once. */
function finishParkedEnd(parked: ParkedEnd): void {
  for (const run of parked.later?.splice(0) ?? []) letGoOfRunKeys(run)
  finishSession(parked.run, parked.exitCode)
}

/** P3.16a round 2 (Q5): a session a Restart killed whose next process has not
 *  started yet carries the record's Restart mark (session-directory.ts). The
 *  exit of the process it ended restarts the Services count quietly instead of
 *  ending the session there. Set by a Restart's kill, cleared by the next spawn
 *  of the id, by a local launch of the id that is refused before it starts
 *  (localLaunchForSpawn: no process follows) or by a close, taken by that exit;
 *  bounded here (an id past the bound just ends as a close would). */
export const RESTART_KILLS_MAX = 512

/** Why a kill came: a Restart's (the `pty:kill` IPC; its next process
 *  follows), a close (the session's end) or a sweep's (`quit`: killAllPty, a quit's
 *  pending starts and forced kills). Absent: a spawn's own kill of the process it replaces. */
export interface KillPtyOptions { reason?: 'restart' | 'close' | 'quit' }

export function killPty(sessionId: string, opts: KillPtyOptions = {}): void {
  noteKillForResume(sessionId, opts.reason === 'quit' ? undefined : opts.reason) // T8b: a Restart's kill reads the conversation first (restart-resume-target.ts)
  if (opts.reason === 'restart') markRestart(sessionId, RESTART_KILLS_MAX)
  else if (opts.reason === 'close') takeRestart(sessionId)
  // rc.15 review R3: a spawn still waiting for its profile's refresh has no PTY
  // yet -- cancel the wait (its hold goes with it); there is nothing else to kill.
  const waiting = pendingStart(sessionId)
  if (waiting) {
    logInfo(`[pty] Session ${sessionId} was still waiting to spawn (a profile refresh or a preparation); the spawn is cancelled`)
    waiting.cancel()
    // The replaced PTY's exit, if it already arrived, was left to this spawn to
    // supersede; with the spawn cancelled it ends the session now (once).
    if (waiting.parkedEnd) {
      finishParkedEnd(waiting.parkedEnd)
    } else if (!waiting.window.isDestroyed()) {
      // ADR-009 round 2 (Lens C2): a FRESH parked wait (no predecessor PTY) has
      // no teardown to run, so nothing tells the renderer its card is done. On a
      // killAllPty that does not quit the app (a failed update-installer launch
      // re-throws without app.exit), that card is stranded on a starting spinner.
      // Emit a synthetic exit so it always resolves. Not reached on the supersede
      // path (the entry is deleted before killPty) or the destroyed-window path.
      logInfo(`[pty] Session ${sessionId}: parked spawn cancelled with no PTY -- notifying the renderer the start ended`)
      waiting.window.webContents.send(`pty:exit:${sessionId}`, -1)
    }
  }
  endRun(sessionId, opts.reason ?? 'replaced')
}

/** Why a run ends (plan 2.4). Only `close` and `restart` change what happens; `replaced` covers every kill with no reason (a
 *  spawn's own kill of the process it replaces, and the failed-launch kill in ipc/pty-handlers.ts), and `folder`
 *  (endAgentRunsInFolder), `quit` (sweeps), `io` (a write/resize error: S2.6 H4), `failed` (S2.6 H3) do what it does. */
type EndWhy = 'close' | 'restart' | 'replaced' | 'folder' | 'quit' | 'io' | 'failed'
/** What endRun reads before the kill head, handed to each of its rows. */
interface RunEnd { readonly id: string; readonly why: EndWhy; readonly run: Run | null }

/** The kill head (T2), the kill and the kill tail (T4) rows of the release table (sessions/release-table.ts, each row's why). */
const RUN_END_ROWS: RunEndCalls<RunEnd> = {
  windDown: ({ id, run }) => {
    if (!run) return
    // WP2: a killed Codex PTY keeps its account lease until its process has ended (the process-gone point's lease row),
    // so the cleanup finds none.
    const lease = takeRunLease(run)
    if (lease) releaseLeaseWhenGone(run.ptyProcess, lease)
    // P3.12 (K1), P3.16 (M1): its not-indexed window stays open until its exit is reported or the grace passes, then closes
    // (only that window). P3.6: a leased run's end is what a Switch account's carry waits for. (None opened for a shell or SSH.)
    let closeWindow: ((ts: number) => void) | null = null
    try { closeWindow = releaseNotIndexedWindow(id) } catch { /* best-effort */ }
    const close = closeWindow ? (): void => closeWindow?.(Date.now()) : null
    if (lease) awaitRunEnded(run, close)
    else if (close) closeWhenGone(run.ptyProcess, close)
  },
  // P3.10 round 2 (R8), B1e: a Codex launch's token now, not one served while its tab was not shown (launch-bindings.ts keepServedToken).
  gatewayToken: ({ id }) => {
    if (!holdsCodexGatewayToken(id) || keepServedToken(id)) return
    try { getGateway()?.unregisterSession(id) } catch { /* the gateway may have stopped */ }
  },
  kill: ({ id, run }) => {
    if (!run) return
    try { run.ptyProcess.kill() } catch (err) { logError(`[pty] Error killing PTY ${id}:`, err) }
    dropRun(id, 'ending')
    confirmEndAtGrace(run) // S2.6 H2: its session ends at the grace when its exit is never reported and it is gone
  },
  // P3.16a round 2 (Q5): a close with no process left to report its end ends the Services record now.
  integrityEnd: ({ id, why, run }) => { if (!run && why === 'close') getPtyIntegrityMonitor()?.endSession(id) },
}

/** The end of a run (plan S2.5.1): every row of the release table, in its order, by session id; windDown and kill do nothing
 *  without a run. A tab with no run walks the table too (a cancelled start, a process already ended: its cleanup and kill
 *  tail). Leaves a pending start in place (ADR-009 round 1: endAgentRunsInFolder ends a run while its own respawn waits);
 *  killPty cancels one first. */
function endRun(sessionId: string, why: EndWhy): void {
  const end: RunEnd = { id: sessionId, why, run: currentRun(sessionId) }
  if (end.run) logInfo(`[pty] Killing PTY for session ${sessionId}`)
  walkingEnd(end.run, () => walkRunEnd(RUN_END_ROWS, CLEANUP_ROWS, end))
}

export function killAllPty(): void {
  // ADR-009 adversarial review (Lens C, R3 BLOCKER U13): a spawn parked on a
  // profile-refresh wait has no run yet (only a pending start), so a sweep of
  // the runs alone left its Infinity hold alive AND let its deferred spawn start a real
  // PTY behind an already-destroyed window (the darwin window-all-closed sweep,
  // the update-install teardown). killPty(id) cancels a parked wait, so sweep
  // the union. Snapshot the ids first: killPty changes both lists.
  const [running, waiting] = [runningIds(), pendingStarts().map(([id]) => id)]
  const ids = new Set<string>([...running, ...waiting])
  logInfo(`[pty] Killing all PTYs (${running.length} active, ${waiting.length} parked on a refresh wait)`)
  // The app often exits before node-pty reports these ends, so each session's own files go now, not at its exit,
  // bar a session an update keeps (S16 step 4). A Codex launch's record stays until its exit (P3.10 B1, R8).
  for (const id of ids) { killPty(id, { reason: 'quit' }); if (!holdsCodexGatewayToken(id)) unbindLaunchFiles(id) }
}

/**
 * End a session when the app quits: its exit keys for a CLI the app started, a plain
 * close for every other terminal.
 * Returns a promise that resolves when the PTY exits, or after the timeout's
 * forced kill, which removes the session's own files at once.
 */
export function gracefulExitPty(sessionId: string, timeoutMs = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    const entry = currentRun(sessionId)
    if (!entry) {
      resolve() // Already gone
      return
    }

    // Attach exit listener BEFORE writing to avoid race condition (the process-gone point's quitWait row)
    onQuitGone(entry.ptyProcess, () => {
      clearTimeout(timeout)
      dropRun(sessionId, 'ended')
      resolve()
    })

    const timeout = setTimeout(() => {
      // Timeout: a forced kill. The quit goes on before node-pty reports this end, so the files go now.
      logInfo(`[pty-manager] Graceful exit timeout for ${sessionId}, force killing`)
      killPty(sessionId, { reason: 'quit' }); if (!holdsCodexGatewayToken(sessionId)) unbindLaunchFiles(sessionId)
      resolve()
    }, timeoutMs)

    // Only a terminal the app itself started a CLI in gets the exit keys (a local session of an assistant). Anything else
    // is a terminal the user drives: a Terminal only tab, a sign-in tab. Exit keys typed there land in whatever the user
    // is running. Closing the PTY ends it as a closed terminal ends.
    if (!entry.appStartedCli || !entry.agent) {
      logInfo(`[pty-manager] ${sessionId} runs no CLI the app started -- closing it (no exit keys)`)
      try { entry.ptyProcess.kill() } catch { /* already gone */ }
      return
    }

    // The keys its provider package names (B3).
    sendExitKeys(sessionId, entry.ptyProcess, entry.agent)
  })
}

/**
 * Gracefully exit all PTY sessions.
 * Returns when all have exited or timed out.
 *
 * 2.1.3-beta.42 (WAIT42 PR 5, #823): `progress`, one optional callback, tells the cover of a close how far the quit is. It is called once with the whole
 * count BEFORE the first session is asked to end (a session its machine keeps, an SSH Persistent tab's, is let go of and not ended: it is counted in
 * `kept` and left out of `total`), then after each session's own promise with one more closed. A session force killed at the cap is closed too. A
 * callback that throws stops nothing; with none given nothing is said and the quit is what it was.
 */
export async function gracefulExitAllPty(timeoutMs = 5000, progress?: (p: SessionsProgress) => void): Promise<void> {
  // ADR-009 adversarial review (Lens C, R3 BLOCKER U13): cancel any spawn parked
  // on a refresh wait first -- it has no PTY to end, but left armed its
  // deferred spawn would start a PTY after this graceful shutdown returns. A
  // cancel releases the hold and ends the session its predecessor's exit was
  // told to leave alone.
  for (const [id] of pendingStarts()) killPty(id, { reason: 'quit' })
  const sessionIds = runningIds()
  if (sessionIds.length === 0) return

  logInfo(`[pty-manager] Gracefully exiting ${sessionIds.length} sessions...`)
  // Said before anything is asked of a session, so the cover has the right word while the first of them is still ending.
  const kept = new Set(sessionIds.filter((id) => keptThroughQuit(currentRun(id)?.ptyProcess)))
  const say = (closed: number): void => {
    try { progress?.({ total: sessionIds.length - kept.size, closed, kept: kept.size }) } catch { /* a word on a cover never stops a quit */ }
  }
  let closed = 0
  say(closed)
  await Promise.all(sessionIds.map(async (id) => {
    await gracefulExitPty(id, timeoutMs)
    if (!kept.has(id)) say(++closed)
  }))
  logInfo('[pty-manager] All sessions exited')
}

/**
 * Get list of active session IDs
 */
export function getActivePtySessionIds(): string[] {
  return runningIds()
}

// A session is writable for channel delivery iff a live PTY handle exists for
// it. The renderer status enum is UI-only; PTY presence is authoritative.
export function isSessionWritable(sessionId: string): boolean {
  return currentRun(sessionId) !== null
}

// P3.13: whether main holds this session, running or on its way to running: a
// PTY, or a spawn parked on a profile refresh, the project gate or a launch
// preparation (a pending start). The one-at-a-time rule (launch-one-at-a-time.ts)
// counts a copy of a config from the moment its spawn is accepted, so a second
// copy asked for while the first is still preparing is refused too.
export function isSessionLiveOrStarting(sessionId: string): boolean {
  return isLiveOrStarting(sessionId)
}
