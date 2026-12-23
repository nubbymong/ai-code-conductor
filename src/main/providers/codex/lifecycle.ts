// 2.1.3-beta.19 section 2: Codex's lifecycle object
// (SessionProvider.lifecycle): what the app makes around a local Codex
// session and drops when it ends. The bodies of bindCodexLaunch,
// registerCodexLaunchTools, codexTakeOver and rewriteKeptCodexHooks are
// sessions/launch-bindings.ts's at cc36c7f3, moved with no change (ADR-021):
// the PTY manager's records come from `core` (providers/types.ts
// LifecycleCore) in place of the bindings' ports. The serving while the tab is
// not shown, the unbind and the description are the Codex halves of
// serveKeptLaunchUnseen, unbindCodexLease and describeLaunch, which now ask
// the session's provider for them instead of testing its launch style.
import * as fs from 'fs'
import * as path from 'path'
import type * as pty from 'node-pty'
import type { BrowserWindow } from 'electron'
import type { ProviderId } from '../../../shared/providers'
import type { AccountLease } from '../core'
import type { KeptRunStart, LaunchedRunPart, LifecycleCore, LifecycleKeptSession, LifecycleTakeOver, ProviderLifecycle, ProviderSpawnCommand, ResumePick, SessionProvider, TelemetryOptions, TelemetrySource } from '../types'
import { CODEX_CONTEXT_ROLLOUTS_MAX, KEPT_CODEX_CONVERSATIONS_MAX } from '../types'
import { normaliseClaudeFolder } from '../../logging/claude-folder-key'
import { UUID_RE } from '../../logging/transcript-discovery'
import { getGateway } from '../../hooks'
import { logError, logInfo, logWarn } from '../../debug-logger'
import { isHomeOrAncestor } from '../../path-utils'
import { decorateStatuslineWithColour } from '../../account-color'
import { deliverStatus } from '../../session-signals/status'
import { emitSessionOutput, type SessionOutputRoute } from '../../session-output'
import { openNotIndexedWindow } from '../../logging/indexing-gaps'
import { getCodexLogBinder } from '../../logging/codex-log-binder'
import { registerClaudeReviewSession } from '../../conductor-mcp-server'
import type { CodexCanvasLaunch } from '../../canvas/codex-canvas-launch'
import { registerCodexCanvasRoots, codexDesignatedWorktree } from '../../canvas/codex-canvas-roots'
import { noteCodexSessionGuidance, forgetCodexSessionGuidance } from '../../canvas/codex-guidance'
import { onCodexSandboxScreen, type CodexSandboxSink } from './session-screen'
import { noteCodexElevatedFailed, noteCodexMxcReading } from './discovery'
import type { CodexWindowsSandbox } from './session-flags'

/** A Codex launch's hook file: the file that hands its gateway token to the
 *  hook, with the way to remove it. */
interface CodexHookFile { hookFile: string; dispose(): void }

/** A Codex launch's conversation and registrations, from the launch. */
export interface CodexLaunchBinding {
  win: BrowserWindow
  sessionId: string
  provider: SessionProvider
  launch: { lease: AccountLease; sessionsDir: string }
  /** Where the CLI runs: the resumed conversation's own folder, else the configured one. */
  codexCwd: string
  /** Taken right before the spawn: where the telemetry's claim window starts. */
  codexSpawnTimestamp: number
  built: Pick<ProviderSpawnCommand, 'resumeId' | 'resumePath' | 'pickFile' | 'pickFolder'> & Pick<TelemetryOptions, 'picked'>
  /** The session's configured project folder, resolved. */
  resolvedCwd: string
  codexCanvas: Pick<CodexCanvasLaunch, 'designatedWorktree' | 'guidance'>
  /** The assistant this run's not-indexed record names (bindLoggingRun marks it so). */
  runProvider: ProviderId
  /** CXSB (2.1.3-beta.35): the Windows sandbox the launch was given, for its
   *  run's sandbox states (codexSandboxSink). Absent (a take-over: its
   *  launch may have been given MXC, but the record kept for it holds no
   *  sandbox; review round 3): the states reach the tab, Codex's MXC refusal
   *  is not read (an accepted gap), and nothing is noted for the next
   *  launch. */
  sandbox?: CodexSandboxLaunch
  /** #847: how this run's reading of its rights begins; absent: at this launch. */
  rights?: NonNullable<TelemetryOptions['rights']>
  /** A take-over's: the Codex version its run was started with. */
  startedVersion?: string
}

/** A launch's Windows sandbox as its run's sink reads it: the account
 *  folder, the sandbox the launch was given (null: none), and the program
 *  and its version, by which an MXC reading is kept. */
export interface CodexSandboxLaunch {
  home: string | undefined
  choice: CodexWindowsSandbox | null
  executable: string
  version: string | null
}

/**
 * A Codex launch's conversation and registrations, once its process has
 * started: the Codex log binder's launch, the folder its watcher matches by,
 * the rollout watch-and-claim telemetry, the claude_review registration, and
 * the Agent Canvas roots and guidance.
 */
function bindCodexLaunch(binding: CodexLaunchBinding, core: LifecycleCore): void {
  const { notIndexedOf, dropNotIndexed, markCodexConversationUncertain, endSessionNotIndexed } = core
  const keepCodexConversation = (id: string, conversation: { uuid: string; cwd: string }, accountId?: string, how?: { inferred: boolean }): void => keepConversation(id, conversation, accountId, how, core)
  const clearCodexDoubtFromHook = (uuid: string): void => clearDoubtFromHook(uuid, core)
  const noteCodexContextRollout = (id: string, rollout: { path: string; sessionsDir: string } | null): void => noteContextRollout(id, rollout, core)
  const { win, sessionId, provider, launch, codexCwd, codexSpawnTimestamp, built, resolvedCwd, codexCanvas, runProvider } = binding
  // CXSB (2.1.3-beta.35, Part 3): Codex's sandbox screens reach this tab as its state.
  watchCodexRunSandbox(win, sessionId, binding.sandbox ?? null)
  // P3.12 (row 31): whatever an earlier launch of this session claimed is
  // not this run's; this launch's claims are held until its run is
  // recorded (a resume claims at once, inside ingestSessionTelemetry).
  getCodexLogBinder()?.beginLaunch(sessionId)
  // P3.12 (X1): this launch is not yet known as not indexed (its own run
  // block says, below); a claim it makes before that is not marked.
  dropNotIndexed(sessionId)
  // PR-level ADR-009 round 1 (C1): the folder this launch runs in (its
  // watcher matches a new rollout by it), for its folder window when it is
  // not indexed.
  noteFolder(sessionId, codexCwd, core)
  // P3.12 round 1 (B2): a launch on another account (Switch Account) is on
  // another account's folder: the rollout recorded for the Session
  // Context goes until this launch claims one.
  const contextBefore = contextRolloutOf(sessionId, core)
  if (contextBefore && contextBefore.sessionsDir !== launch.sessionsDir) core.dropTabFact(sessionId, OWN_ID, ROLLOUT)
  // #847: the lines of this run alone say what it may do; when it began is
  // kept with it, so a session kept through an app update counts its own.
  const runPart = building(sessionId, core)
  if (runPart) {
    runPart.cliVersion = binding.sandbox?.version ?? binding.startedVersion
    runPart.rights = binding.rights?.unknownStart ? undefined : { since: binding.rights?.since ?? codexSpawnTimestamp, ...(binding.rights?.keepsFullAccess ? { full: true as const } : {}), ...(runPart.cliVersion ? { version: runPart.cliVersion } : {}) }
  }
  // Start rollout watch-and-claim telemetry. Updates are dispatched to the
  // renderer (statusline:update) identically to how Claude statusline
  // updates flow through the status fan-out (session-signals/status.ts). (Tokenomics is no longer fed
  // from telemetry ticks — the indexing worker reads raw transcripts.)
  const codexTelSrc = provider.ingestSessionTelemetry(
    sessionId,
    // The realm's own transcripts: a managed account never writes to ~/.codex.
    // P3.5: the resumed conversation is claimed wherever it is, the
    // picker's pick through its file, and the tab keeps what is claimed.
    {
      cwd: codexCwd,
      spawnTimestamp: codexSpawnTimestamp,
      sessionsDir: launch.sessionsDir,
      ...(binding.rights ? { rights: binding.rights } : {}),
      ...(built.resumeId ? { resumeId: built.resumeId } : {}),
      ...(built.resumeId && built.resumePath ? { resumePath: built.resumePath } : {}),
      ...(built.pickFile ? { pickFile: built.pickFile, pickFolder: built.pickFolder, ...(built.picked ? { picked: built.picked } : {}) } : {}),
      onClaim: (claimed) => {
        keepCodexConversation(sessionId, { uuid: claimed.id, cwd: claimed.cwd }, launch.lease.accountId, { inferred: claimed.exact !== true })
        // P3.6: a claim that could have been another session's.
        if (claimed.certain !== true) markCodexConversationUncertain(claimed.id)
        // P3.10: the session's own hook named it: this session is on it,
        // as Codex says, which clears P3.6's doubt -- unless a live launch
        // resumed it by id (clearCodexDoubtFromHook).
        else if (claimed.fromHook === true) clearCodexDoubtFromHook(claimed.id)
      },
      // The picker decided again after a claim: the session is no longer
      // on it. Round 1 (Q3): nor is the path its hook last named taken
      // as read (the same path again is handed to the watch).
      onRelease: () => {
        core.dropTabFact(sessionId, OWN_ID, KEPT)
        const part = reached(sessionId, core)
        if (part) part.lastHookRollout = undefined
      },
      // P3.6 (VM finding V2): on a conversation another session holds
      // (picked, resumed by id, or named by its hook): recorded as this
      // session's too, so a Switch refuses it as in use and says so.
      onShared: (shared) => {
        keepCodexConversation(sessionId, { uuid: shared.id, cwd: shared.cwd }, launch.lease.accountId, { inferred: shared.exact !== true })
        if (shared.fromHook === true) clearCodexDoubtFromHook(shared.id)
      },
      // P3.12 (rows 31, 32, 65): the rollout claimed, as the watcher
      // checked it (its realm, a plain rollout file), or null when let
      // go: the session's logs and name file (the Codex log binder) and
      // its GitHub Session Context read the conversation from this alone.
      onRollout: (rollout) => {
        noteCodexContextRollout(sessionId, rollout)
        // P3.12 (X1, Z1): a conversation a session not indexed is on: its
        // window opens when the session became not indexed, not now.
        // PR-level ADR-009 round 1 (C1): a claim let go closes the
        // conversation's window only; the folder's stays open.
        const notIndexed = notIndexedOf(sessionId)
        if (notIndexed?.provider === runProvider) {
          if (rollout) { try { openNotIndexedWindow(sessionId, rollout.path, notIndexed.since, Date.now()) } catch { /* best-effort */ } }
          else endSessionNotIndexed(sessionId, Date.now(), { coversStay: true })
        }
        getCodexLogBinder()?.noteRollout(sessionId, rollout)
      },
    },
    (data) => {
      // Copilot review on PR #31 (p9.17): decorate at the send site so
      // the renderer receives accountColour. decorateStatuslineWithColour
      // is a no-op when the payload carries no accountEmail (Codex
      // telemetry currently does not), so this is safe + future-proof.
      // Tokenomics no longer ingests from telemetry ticks (the worker
      // indexes raw transcripts on its own timer); only the renderer send
      // remains.
      const decorated = decorateStatuslineWithColour(data)
      if (!win.isDestroyed()) win.webContents.send('statusline:update', decorated)
    },
  )
  const part = building(sessionId, core)
  if (part) part.telemetry = codexTelSrc
  registerCodexLaunchTools({ sessionId, resolvedCwd, codexCanvas })
}

/** CXSB: the session's run tells its sandbox states to this launch's sink;
 *  its screen is read for Codex's MXC refusal only when the launch was given
 *  MXC (review round 2). */
export function watchCodexRunSandbox(win: Pick<BrowserWindow, 'isDestroyed' | 'webContents'>, sessionId: string, launch: CodexSandboxLaunch | null): void {
  onCodexSandboxScreen(sessionId, codexSandboxSink(win, launch), { mxc: launch?.choice === 'mxc' })
}

/**
 * CXSB (2.1.3-beta.35, Part 3): where a run's sandbox states go. The tab's
 * state on the session status path it already has (statusline:update,
 * `sandboxState`, set by main alone: the sentinel path drops every object a
 * payload names), and the notes the next launch's choice reads. One of
 * Codex's sandbox screens after a launch the app gave the administrator
 * sandbox notes that it failed for the account's folder (until its marker
 * changes, as a setup that completes rewrites it). After one given MXC, any
 * sandbox state, its refusal to run a command in MXC included, marks this
 * machine's reading of that program not available, kept for the next starts
 * (discovery.ts noteCodexMxcReading, `session`), with Codex's own words in
 * the log. The non-admin sandbox needs no setup, so nothing is noted for it.
 * Codex's words never go to the tab. An MXC refusal after a launch not
 * given MXC, or with no record of its sandbox (a take-over, whose launch
 * may have been given MXC: review round 3), is dropped: neither sent nor
 * noted (review round 2; the run's screen reads it only after one given
 * MXC).
 */
export function codexSandboxSink(win: Pick<BrowserWindow, 'isDestroyed' | 'webContents'>, launch: CodexSandboxLaunch | null): CodexSandboxSink {
  let logged = false
  return (sessionId, state) => {
    if (state?.kind === 'mxc-unavailable' && launch?.choice !== 'mxc') return
    if (state && launch) {
      try {
        if (launch.choice === 'elevated' && launch.home) noteCodexElevatedFailed(launch.home)
        if (launch.choice === 'mxc' && launch.version) {
          noteCodexMxcReading(launch.executable, launch.version, { available: false, denyRead: false, build: null, source: 'session', detail: state.detail ?? `Codex showed its sandbox ${state.kind}` })
        }
        if ((launch.choice === 'elevated' || launch.choice === 'mxc') && !logged) {
          logged = true
          const what = state.kind === 'mxc-unavailable' ? `Codex could not run a command in MXC (${state.detail ?? 'its words not read'})` : 'Codex showed its sandbox setup'
          logWarn(`[codex-sandbox] ${sessionId}: ${what} after a launch given the ${launch.choice === 'mxc' ? 'MXC' : 'administrator'} sandbox; the next launch is chosen without it`)
        }
      } catch { /* a note never stops the tab's state */ }
    }
    if (!win.isDestroyed()) win.webContents.send('statusline:update', { sessionId, sandboxState: state ? { kind: state.kind, since: state.since } : null })
  }
}

/**
 * A Codex launch's registrations (bindCodexLaunch; and
 * B1d: a session kept for a restored tab not shown yet): the claude_review
 * registration, and the Agent Canvas roots and guidance.
 */
function registerCodexLaunchTools(binding: Pick<CodexLaunchBinding, 'sessionId' | 'resolvedCwd' | 'codexCanvas'>): void {
  const { sessionId, resolvedCwd, codexCanvas } = binding
  // WP2 commit 5b: a local Codex session may ask for a Claude review of
  // its configured project directory, never home or above it (the
  // codex_review rule, #188) -- and never the directory a resumed
  // conversation's rollout names (P3.5), which is transcript content, the
  // same line the Agent Canvas root holds for a Claude Code session (providers/claude/lifecycle.ts). Whether the tool is
  // offered is decided per MCP connection; killPty's unregister (run
  // before every spawn) clears this, so a respawn re-decides.
  if (isHomeOrAncestor(resolvedCwd)) {
    logWarn(`[pty] claude_review NOT registered for ${sessionId}: the project directory resolves to (or above) the home directory. Set a real project directory to enable review.`)
  } else {
    registerClaudeReviewSession(sessionId, resolvedCwd)
  }
  // WP2 PR 4, P4.1 (row 51): the Agent Canvas serving roots, by the
  // Claude branch's rule (canvas/codex-canvas-roots.ts): the configured
  // project directory and the designated worktree, never `codexCwd` or any
  // folder a rollout recorded. killPty's revoke (run before every spawn)
  // and the session's cleanup clear them. And what this launch carried of
  // the skills, for the canvas page's line (whatever route the builder
  // took: every route lists the account's own skills folder).
  registerCodexCanvasRoots(sessionId, resolvedCwd, codexCanvas.designatedWorktree)
  if (codexCanvas.guidance) noteCodexSessionGuidance(sessionId, codexCanvas.guidance)
  else forgetCodexSessionGuidance(sessionId)
}

/**
 * A Codex take-over's own bindings (B1.2), as its launch makes them, with no
 * launch: its hook file written again in its own folder (the release's record)
 * with this run's gateway port and a token minted for the take-over, when the
 * Hooks gateway is on and listening (the forwarder reads the file at every
 * event; mintCodexHooks's rule, the file in place of a new folder), unless
 * its launch sent its hook events through its holder (2.1.3-beta.18, the
 * record's mark: they come through the take-over's attach); the lease
 * of the account it runs on (the tab's launch was prepared on that one); the
 * conversation it is on, for the tab; its pane and colour answers
 * (bindCodexPane: a held run is read from its holder's screen); its data
 * handler, as its local launch's (local-launch.ts; the colour answers take only live queries:
 * the session helper takes the replay's queries out); the Ask mark; and its
 * telemetry, review registration and Agent Canvas roots (bindCodexLaunch), the
 * telemetry claiming the saved conversation by its id, or for a launch through
 * the resume list through its kept pick file.
 */
function codexTakeOver(b: LifecycleTakeOver, launch: { lease: AccountLease; sessionsDir: string }, proc: pty.IPty, kept: LifecycleKeptSession, launchCwd: string, core: LifecycleCore): void {
  const { codexRunWriters, settleServedToken, bindCodexLease, bindCodexPane } = core
  const { sessionId, resolvedCwd, win } = b
  const part = building(sessionId, core)
  const provider = b.launch.provider
  // 2.1.3-beta.18 (ADR-030 S12): a launch whose hook events went through its
  // holder (its record's mark) runs its forwarder from its own environment,
  // which names the holder and never this file: nothing is written again, and
  // its events come through the take-over's attach. Without the mark (its
  // hooks were on the Hooks gateway, or 2.1.3-beta.17 or earlier kept it) the
  // file is written again with this run's port and a new token, as before.
  const throughHolder = kept.hooks === 'holder'
  let hookFile = throughHolder ? null : rewriteKeptCodexHooks(sessionId, kept.hookFolder, provider, core)
  // S2.7 review round 1 (NIT): a file written again is kept by this provider's part; on a spawn whose part is another
  // provider's (none can be: since S2.7's second part each provider's part is made by its own launch's bind) nothing
  // would keep it or its token, so it goes at once, as one not written.
  if (hookFile && !part) {
    try { hookFile.dispose() } catch { /* best-effort */ }
    core.dropGatewayToken(sessionId)
    hookFile = null
  }
  // B1e: its token is now written over the one it was served with, if any; not written, that one goes.
  settleServedToken(sessionId, hookFile !== null)
  if (hookFile && part) {
    part.hookFile = hookFile
    part.hooked = true
  }
  // Its hook events are its own through its holder: its hook names its transcript as a launch's does.
  if (throughHolder && part) part.hooked = true
  // Not written again: the file names the last run's port and token, so its
  // folder goes now, as a kept session's does once it is no longer kept.
  if (kept.hookFolder && !part?.hookFile) {
    try { provider.removeSessionHookFolder?.(kept.hookFolder) } catch { /* best-effort; the sweep remains */ }
  }
  logInfo(`[pty-manager] Codex hooks for ${sessionId}: ${throughHolder ? 'on, through its holder (its launch sent them there), so its hook file is not written again' : part?.hooked ? 'on, its kept hook file written again' : 'off (its launch had none, the Hooks gateway is off or not listening, or its hook file could not be written again)'}`)
  bindCodexLease(sessionId, launch.lease)
  if (kept.conversation) keepConversation(sessionId, { uuid: kept.conversation, cwd: launchCwd }, launch.lease.accountId, { inferred: false }, core)
  const runScreen = provider.runScreen
  const colorQueries = bindCodexPane({ sessionId, codexRun: proc, runScreen, cols: b.cols, rows: b.rows, ...codexRunWriters(proc), version: kept.run?.version })
  // Its output through the one output pipeline (session-output.ts), as its
  // local launch's: the generation guard, then the colour queries answered in
  // main taken out (a chunk of nothing else is dropped whole), the count, the
  // Watchdog, its run screen and the send.
  const output: SessionOutputRoute = {
    current: () => core.isCurrentProcess(sessionId, proc),
    prepare: (raw) => colorQueries.filter(raw),
    dropEmpty: true,
    screen: runScreen,
  }
  proc.onData((rawData) => { emitSessionOutput(win, sessionId, rawData, output) })
  if (part) part.ask = b.isAsk === true
  // #871: a record with no run start (an earlier version wrote it) says nothing of the mode until Codex writes a line, so the tab
  // is told it is not known before any line is read, by the delivery a run's facts from another machine take.
  if (!kept.run) {
    deliverStatus({ sessionId, rights: { unknown: true } }, () => win, { usageIsThisComputers: true })
  }
  bindCodexLaunch({
    win, sessionId, provider, launch, codexCwd: launchCwd, codexSpawnTimestamp: Date.now(),
    // A launch through the resume list: its kept pick file
    // and folder, as the launch bound them, so the list's next decision is
    // read; the conversation it is on (else the decision read last) first.
    built: kept.pick
      ? { pickFile: kept.pick.file, pickFolder: kept.pick.folder, ...(kept.conversation ? { picked: { id: kept.conversation } } : kept.pick.decided ? { picked: kept.pick.decided } : {}) }
      : kept.conversation ? { resumeId: kept.conversation } : {},
    resolvedCwd, codexCanvas: { designatedWorktree: codexDesignatedWorktree(resolvedCwd, sessionId), guidance: null }, runProvider: b.launch.id,
    // #847: the kept run's own start; a record with none leaves the mode unknown until a line says it.
    rights: kept.run ? { since: kept.run.since, ...(kept.run.full ? { keepsFullAccess: true } : {}) } : { unknownStart: true },
    startedVersion: kept.run?.version,
  }, core)
}

/**
 * A kept Codex session's hook file written again in its own folder with this
 * run's gateway port and a token minted for it, when the Hooks gateway is on
 * and listening (its take-over's, and B1d its serving while its tab is not
 * shown). The file, or null when it was not written: then no token is left
 * for it (one minted is dropped). Nothing is recorded of the file here.
 * 2.1.3-beta.18: asked only for a session whose record has no mark that its
 * hook events go through its holder (one 2.1.3-beta.17 or earlier kept, or
 * one whose hooks were on the Hooks gateway).
 */
function rewriteKeptCodexHooks(sessionId: string, hookFolder: string | null, provider: SessionProvider, core: LifecycleCore): CodexHookFile | null {
  const { noteGatewayToken, dropGatewayToken } = core
  const gw = getGateway()
  const gwStatus = gw?.status()
  if (!hookFolder || !gw || !gwStatus?.listening || !gwStatus.port || !provider.rewriteSessionHooks) return null
  let hookFile: CodexHookFile | null = null
  try {
    const secret = gw.registerSession(sessionId)
    noteGatewayToken(sessionId, true)
    hookFile = provider.rewriteSessionHooks(hookFolder, sessionId, gwStatus.port, secret)
  } catch (err) {
    logError(`[pty] Failed to write the kept Codex session's hook file again for ${sessionId}: ${(err as Error)?.message ?? err}`)
  }
  if (!hookFile) dropGatewayToken(sessionId)
  return hookFile
}


/** Codex's lifecycle object. */
export const CODEX_LIFECYCLE: ProviderLifecycle<CodexLaunchBinding> = Object.freeze<ProviderLifecycle<CodexLaunchBinding>>({
  bind: bindCodexLaunch,
  // A Codex take-over needs its launch's preparation: its lease names the account.
  keptAccount: (b: LifecycleTakeOver) => (b.codexLaunch?.lease ? { account: b.codexLaunch.lease.accountId ?? null } : null),
  takeOver: (b: LifecycleTakeOver, proc: pty.IPty, kept: LifecycleKeptSession, launchCwd: string, core: LifecycleCore): string | undefined => {
    codexTakeOver(b, b.codexLaunch!, proc, kept, launchCwd, core)
    return undefined
  },
  serveUnseen: (kept, provider, resolvedCwd, core) => {
    const { sessionId } = kept
    // 2.1.3-beta.18: one whose hook events go through its holder (its
    // record's mark) has them taken by its keeper; its file is not written.
    if (kept.hooks !== 'holder') rewriteKeptCodexHooks(sessionId, kept.hookFolder, provider, core)
    registerCodexLaunchTools({ sessionId, resolvedCwd, codexCanvas: { designatedWorktree: codexDesignatedWorktree(resolvedCwd, sessionId), guidance: null } })
  },
  /** WP2: the Codex session's account lease (its run part's). */
  unbind: (sessionId, core) => {
    const part = reached(sessionId, core)
    const codexLease = part?.lease
    if (part && codexLease) {
      part.lease = undefined
      codexLease.release()
    }
  },
  /** Its claim (the conversation it is on), the tab's account while its run
   *  holds its lease (S2.7.4: the lease's account, as the lease's bind wrote
   *  it on the tab's record), its hook folder, and a launch through the
   *  resume list's pick. */
  describe: (sessionId, core) => {
    const part = reached(sessionId, core)
    const hookFile = part?.hookFile?.hookFile
    let pick: ResumePick | null = null
    try { pick = part?.telemetry?.pick?.() ?? null } catch { pick = null }
    return { conversation: keptOf(sessionId, core)?.uuid ?? null, account: part?.lease ? core.accountOf(sessionId)?.id ?? null : null, hookFolder: hookFile ? path.dirname(hookFile) : null, ...(pick ? { pick } : {}), ...(part?.rights ? { run: part.rights } : {}) }
  },
  partLease: (part) => (part as OwnRunPart).lease,
  takePartLease: (part) => {
    const own = part as OwnRunPart
    const lease = own.lease
    own.lease = undefined
    return lease
  },
  holdLease: (sessionId, lease, core) => { const part = building(sessionId, core); if (part) part.lease = lease },
  holdHooks: (sessionId, hookFile, core) => {
    const part = building(sessionId, core)
    if (!part) return
    part.hookFile = hookFile
    part.hooked = true
  },
  forgetHooks: (sessionId, core) => forgetHooks(sessionId, core),
  // A token its own launch minted is its mark; another provider's launch's token replaces it (types.ts gatewayTokenMinted).
  gatewayTokenMinted: (sessionId, minter) => { if (minter === OWN_ID) gatewayTokens.add(sessionId); else gatewayTokens.delete(sessionId) },
  gatewayTokenDropped: (sessionId) => { gatewayTokens.delete(sessionId) },
  holdsGatewayToken: (sessionId) => gatewayTokens.has(sessionId),
  hookTranscript: (sessionId, transcriptPath, core) => hookTranscript(sessionId, transcriptPath, core),
  hookEvent: (e, core) => hookEvent(e, core),
  unbindTelemetry: (sessionId, keptForUpdate, core) => unbindTelemetry(sessionId, keptForUpdate, core),
  isAsk: (sessionId, core) => reached(sessionId, core)?.ask === true,
  dropAsk: (sessionId, core) => { const part = reached(sessionId, core); if (part) part.ask = false },
  keptConversation: (sessionId, core) => { const kept = keptOf(sessionId, core); return kept ? { uuid: kept.uuid, cwd: kept.cwd } : undefined },
  keptConversationSource: (sessionId, core) => keptConversationSource(sessionId, core),
  contextRollout: (sessionId, core) => contextRolloutOf(sessionId, core),
  conversationsOpenElsewhere: (sessionId, accountId, core) => conversationsOpenElsewhere(sessionId, accountId, core),
  conversationHeldElsewhere: (sessionId, uuid, core) => conversationHeldElsewhere(sessionId, uuid, core),
  notIndexedKeys: (sessionId, core) => ({ folders: reached(sessionId, core)?.folders ?? [], rollout: contextRolloutOf(sessionId, core)?.path }),
  factsForTest: (sessionId, core) => factsForTest(sessionId, core),
})

// ---------------------------------------------------------------------------
// S2.7 (the unified session, phase 3): this provider's run part and tab facts. Before
// S2.7, thirteen per-session stores of pty-manager.ts keyed by the tab's id;
// their bodies moved here whole. The run part is the session directory's
// RunPart.part for this provider's runs (opaque there and in pty-manager.ts);
// the two tab facts are in the tab's slot; the gateway token mark is the one
// per-session set kept here (gatewayTokens below says why).
// ---------------------------------------------------------------------------

/** The id this package's run parts and tab facts are kept under. */
const OWN_ID: ProviderId = 'codex'

/**
 * What this provider keeps for one run (S2.7): before S2.7, ten stores of
 * pty-manager.ts keyed by the tab's id, each named beside its field. Made by
 * the spawn under way before its process exists, so a failed launch's unwind
 * (and a take-over's) reaches it by the tab's id; the run's from its adoption.
 * The cleanup rows reach it after the kill or the session's end dropped the
 * run (the walk's run). Only this folder reads it.
 */
interface OwnRunPart extends LaunchedRunPart {
  /** codexLaunchLeases (WP2, plan A10): the account lease, from right before
   *  the spawn until the kill (its process's end holds it from then on:
   *  sessions/process-gone.ts) or the session's end (unbind). */
  lease: AccountLease | undefined
  /** codexTelemetrySources: its rollout watch-and-claim telemetry, until the
   *  teardown's second part stops it. */
  telemetry: TelemetrySource | undefined
  /** codexHookFiles (P3.10): the file that hands its gateway token to its
   *  hooks, until it is disposed (forgetHooks), or let go of for an update. */
  hookFile: CodexHookFile | undefined
  /** codexHookedLaunches: its launch was given the app's hooks (a take-over's
   *  go through its holder, or its file was written again). */
  hooked: boolean
  /** codexHooksHeard (round 1, S4): its own launch's hooks have been heard:
   *  Codex runs them for this very session. */
  hooksHeard: boolean
  /** codexResumedById (S4): the conversation it resumed by id (lower case),
   *  whose P3.6 doubt no hook clears. */
  resumedId: string | undefined
  /** codexRefusedHookLogged (N1): a refused path was said once for this launch. */
  refusedLogged: boolean
  /** lastCodexHookRollout: the last rollout its hook named that its watch
   *  took, so the frequent events cost one comparison. */
  lastHookRollout: string | undefined
  /** #878: rollouts its hooks named that the user did not start (a
   *  sub-agent's, Codex's own): each is read once a launch. */
  others: Set<string>
  /** codexAskSessions (P4.3): it runs as Ask Conductor. */
  ask: boolean
  /** codexFolders (C1; round 2, K1, K2; fixer 7b, N1): its folder's
   *  spellings, the launch one first, for its folder window when not indexed. */
  folders: string[] | undefined
  /** #847: when this run began, kept with it for a take-over (describe). */
  rights: KeptRunStart | undefined
}

const newPart = (): OwnRunPart => ({
  lease: undefined, telemetry: undefined, hookFile: undefined, hooked: false, hooksHeard: false,
  resumedId: undefined, refusedLogged: false, lastHookRollout: undefined, others: new Set(), ask: false, folders: undefined, rights: undefined, cliVersion: undefined,
})

/** The part a read or a release by the tab's id reaches (the walk's run, the
 *  current run, the spawn under way), when it is this provider's. */
function reached(sessionId: string, core: LifecycleCore): OwnRunPart | undefined {
  const found = core.partOf(sessionId)
  return found?.id === OWN_ID ? (found.part as OwnRunPart) : undefined
}

/** The part a launch or a take-over writes before its adoption: the one it
 *  made already, else the spawn under way's, made now. */
function building(sessionId: string, core: LifecycleCore): OwnRunPart | undefined {
  return reached(sessionId, core) ?? (core.spawnPartOf(sessionId, OWN_ID, newPart) as OwnRunPart | undefined)
}

/** Every current run's part, then every spawn under way's, with its tab's id. */
const allParts = (core: LifecycleCore): Array<[string, OwnRunPart]> => core.partsOf(OWN_ID) as Array<[string, OwnRunPart]>

// P3.5 (rows 34, 35): the conversation each Codex session is on -- the one its
// status line claimed, or the one an exact resume started -- as the transcript
// binder knows each Claude tab's. A tab fact (S2.7, the tab's slot): NOT let go
// of by the kill; a Restart kills first and resumes it after, a launch that
// resumes nothing lets it go. session:save persists it (session-resume-enrich),
// so a relaunch resumes it too. Only a conversation id is kept. Bounded, the
// oldest tab's first (a closed tab's entry is never used again).
// P3.6 (row 22): with it, the account of the launch that resumed or claimed
// it (its lease's), which a Switch account carries it from; never persisted.
// P3.10: `inferred` -- the conversation was taken by folder and time (a new
// one), not known (a resume by id, a pick, or the session's own hook).
// Round 1 (S4): `hooksHeard` -- this session's own launch's hooks had been
// heard when it took it, or have been since: Codex runs them for this very
// session (a tab that declined Codex's review sends none, whatever another
// tab of the same account chose).
const KEPT = 'keptConversation'
interface KeptConversation { uuid: string; cwd: string; accountId?: string; inferred?: boolean; hooksHeard?: boolean }
// P3.12 (row 65): the rollout each Codex session's watcher holds (claimed, or
// read beside another tab), for its GitHub Session Context, as Claude's reads
// the newest transcript of its project folder. The watcher checked it is a
// plain rollout file of the session's own realm (the loader checks again).
// Replaced by the next claim, gone when a claim is let go, kept after the
// process ends (the tab still shows that conversation); bounded. A tab fact.
const ROLLOUT = 'contextRollout'

const keptOf = (sessionId: string, core: LifecycleCore): KeptConversation | undefined => core.tabFact(sessionId, OWN_ID, KEPT) as KeptConversation | undefined

/**
 * codexGatewayTokens (P3.10 round 1, B1; round 2, R8): the sessions whose
 * latest gateway token this provider's launch minted, until that session's
 * end (or another launch's token replaces it). It decides that a hook's
 * transcript path is this provider's, and outlives both the run and the
 * token itself, which a kill unregisters at once: a hook already on its way
 * when the token went is still never a Claude sink. The one per-session set
 * kept here (S2.7, Q3): it is neither a run's (it outlives the run) nor a tab
 * fact (it ends with the session), and it marks a session served while its
 * tab is not shown, which has no run; the session directory's key table
 * records which run holds the token, not which provider minted it. S2.10
 * placed it: it stays here, on the session contract's list
 * (tests/wp1/session-contract.json), under no held row.
 */
const gatewayTokens = new Set<string>()

/** The conversation a Codex session is on (keptCodexConversations' write). */
export function keepConversation(sessionId: string, conversation: { uuid: string; cwd: string }, accountId: string | undefined, how: { inferred: boolean } | undefined, core: LifecycleCore): void {
  if (typeof conversation.uuid !== 'string' || !UUID_RE.test(conversation.uuid) || typeof conversation.cwd !== 'string') return
  core.setTabFact(sessionId, OWN_ID, KEPT, {
    uuid: conversation.uuid,
    cwd: conversation.cwd,
    ...(typeof accountId === 'string' && accountId ? { accountId } : {}),
    ...(how?.inferred ? { inferred: true } : {}),
    ...(reached(sessionId, core)?.hooksHeard ? { hooksHeard: true } : {}),
  } satisfies KeptConversation, KEPT_CODEX_CONVERSATIONS_MAX)
}

/** The tab's kept conversation goes (a launch that resumes nothing). */
export function dropConversation(sessionId: string, core: LifecycleCore): void {
  core.dropTabFact(sessionId, OWN_ID, KEPT)
}

/** The tab's kept conversation, whole (its launch resumes it). */
export function keptConversationOf(sessionId: string, core: LifecycleCore): KeptConversation | undefined {
  return keptOf(sessionId, core)
}

function noteContextRollout(sessionId: string, rollout: { path: string; sessionsDir: string } | null, core: LifecycleCore): void {
  core.dropTabFact(sessionId, OWN_ID, ROLLOUT)
  if (!rollout || typeof rollout.path !== 'string' || typeof rollout.sessionsDir !== 'string') return
  core.setTabFact(sessionId, OWN_ID, ROLLOUT, { path: rollout.path, sessionsDir: rollout.sessionsDir }, CODEX_CONTEXT_ROLLOUTS_MAX)
}

/** P3.12 (row 65): the rollout a Codex session's watcher holds (and its realm's
 *  sessions folder), for the GitHub Session Context; null when none. */
function contextRolloutOf(sessionId: string, core: LifecycleCore): { path: string; sessionsDir: string } | null {
  const r = core.tabFact(sessionId, OWN_ID, ROLLOUT) as { path: string; sessionsDir: string } | undefined
  return r ? { path: r.path, sessionsDir: r.sessionsDir } : null
}

/** PR-level ADR-009 round 1 (C1): the folder the launch runs in, which its
 *  watcher matches a new rollout by, for its folder window when not indexed.
 *  Round 2 (K1): with the folder's real path when it differs (a folder
 *  reached through a link), the one a session_meta records off Windows (Codex
 *  records its working folder with the links resolved). Round 2 (K2): the
 *  folder alone, whatever the realm (codex-folder-key.ts). Fixer 7b (N1): and
 *  the folder as the OS names it on disk, when that is another key (on a
 *  macOS volume that ignores case, a session_meta records the folder's own
 *  case). Each spelling with a key of its own, the launch one first. */
function noteFolder(sessionId: string, cwd: string, core: LifecycleCore): void {
  const part = building(sessionId, core)
  if (!part) return
  part.folders = undefined
  if (typeof cwd !== 'string' || !cwd) return
  // The real path as the app names a Claude projects folder from it (since
  // fixer 3, F6): Node's JS realpathSync; and the one realpathSync.native
  // gives (the OS's own name, its case included; the case is not folded off
  // Windows, since a volume can tell case apart). Each is the folder as given
  // when it cannot be read.
  const realOr = (read: () => string): string => { try { return read() } catch { return cwd } }
  const folders = [cwd]
  for (const real of [realOr(() => fs.realpathSync(cwd)), realOr(() => fs.realpathSync.native(cwd))]) {
    if (!folders.some((f) => normaliseClaudeFolder(f) === normaliseClaudeFolder(real))) folders.push(real)
  }
  part.folders = folders
}

/** The run's resumed-by-id conversation keeps its doubt (round 1, S4). */
export function noteResumedById(sessionId: string, conversation: string, core: LifecycleCore): void {
  const part = building(sessionId, core)
  if (part) part.resumedId = conversation.toLowerCase()
}

/** The Ask mark (P4.3), set or cleared by a launch for its own run. */
export function markAsk(sessionId: string, ask: boolean, core: LifecycleCore): void {
  const part = building(sessionId, core)
  if (part) part.ask = ask
}

/** A launch that failed (local-launch.ts): its Ask mark, and its lease when it
 *  is still `lease`, go from its part; the lease itself is the launch's to let
 *  go. A telemetry its bind started is stopped here, as the teardown stops one
 *  (unbindTelemetry: the sessions reading beside it re-check), because its part
 *  goes with the spawn's claims and no later teardown by the tab's id reaches
 *  it. Before S2.7 the tab's next teardown stopped it (a named deviation). */
export function unwindFailedLaunch(sessionId: string, lease: AccountLease, core: LifecycleCore): void {
  const part = reached(sessionId, core)
  if (!part) return
  part.ask = false
  if (part.lease === lease) part.lease = undefined
  unbindTelemetry(sessionId, false, core)?.()
}

/** P3.10: the launch's hook file (its token) and its hooked mark go with the
 *  session's resources (forgetCodexHooks); the gateway's token goes on exit. */
export function forgetHooks(sessionId: string, core: LifecycleCore): void {
  const part = reached(sessionId, core)
  if (!part) return
  const file = part.hookFile
  if (file) {
    part.hookFile = undefined
    try { file.dispose() } catch { /* best-effort */ }
  }
  part.hooked = false
  part.hooksHeard = false
  part.resumedId = undefined
  part.refusedLogged = false
  part.lastHookRollout = undefined
  part.others = new Set()
}

/** P3.10: a session's own hook named conversation `uuid`: P3.6's doubt
 *  about it goes -- unless a live launch resumed it by id (round 1, S4:
 *  this tab's or another's). That was the app's own choice from a record
 *  that may be in doubt, and a hook proves only which conversation the
 *  hooked tab is on, not that record. */
function clearDoubtFromHook(uuid: string, core: LifecycleCore): void {
  if (typeof uuid !== 'string') return
  const key = uuid.toLowerCase()
  for (const [, part] of allParts(core)) if (part.resumedId === key) return
  core.dropConversationDoubt(key)
}

/** P3.10 round 1 (V2): the conversations other open Codex tabs are on (they
 *  hold their account lease), as main recorded them, for the resume picker
 *  to say one is open in another tab. Round 2 (R10): only tabs on the same
 *  account as this launch -- Codex's writer lock is per account folder, and a
 *  conversation carried to another account keeps its id, so the same id open
 *  on another account is no lock here. */
export function conversationsOpenElsewhere(sessionId: string, accountId: string | undefined, core: LifecycleCore): string[] {
  const leased = new Set(allParts(core).filter(([, part]) => part.lease !== undefined).map(([id]) => id))
  const out: string[] = []
  for (const [other, value] of core.tabFacts(OWN_ID, KEPT)) {
    const kept = value as KeptConversation
    if (other === sessionId || !leased.has(other)) continue
    if (!accountId || kept.accountId !== accountId) continue
    out.push(kept.uuid)
  }
  return out
}

/** P3.6 (row 22; ADR-009 round 1, B1): whether another session with a
 *  running Codex process (it holds its account lease) is on conversation
 *  `uuid`, as main recorded it. */
function conversationHeldElsewhere(sessionId: string, uuid: string, core: LifecycleCore): boolean {
  const want = String(uuid).toLowerCase()
  const leased = new Set(allParts(core).filter(([, part]) => part.lease !== undefined).map(([id]) => id))
  for (const [other, value] of core.tabFacts(OWN_ID, KEPT)) {
    if (other !== sessionId && (value as KeptConversation).uuid.toLowerCase() === want && leased.has(other)) return true
  }
  return false
}

/** P3.6 (row 22): the conversation a Codex session is on and the account it ran
 *  under, for a Switch account to carry it; none unless both are known.
 *  `uncertain`: its claim could have been another session's (the core's
 *  record), so it is never carried. P3.10 `unconfirmed`: it is only
 *  inferred, though this session's own hooks have been heard (round 1, S4:
 *  keyed to the session, not its account) -- never carried either. */
function keptConversationSource(sessionId: string, core: LifecycleCore): { uuid: string; cwd: string; accountId: string; uncertain: boolean; unconfirmed: boolean } | undefined {
  const kept = keptOf(sessionId, core)
  if (!kept || !kept.accountId) return undefined
  const unconfirmed = kept.inferred === true && kept.hooksHeard === true
  return { uuid: kept.uuid, cwd: kept.cwd, accountId: kept.accountId, uncertain: core.conversationUncertain(kept.uuid.toLowerCase()), unconfirmed }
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
 * conversation this one STARTED (hookEvent, round 1, B4).
 */
function hookTranscript(sessionId: string, rolloutPath: string, core: LifecycleCore): boolean {
  if (!gatewayTokens.has(sessionId) && core.currentAgent(sessionId) !== OWN_ID) return false
  // A Codex session this launch gave no hooks, or one already torn down:
  // nothing it says is taken.
  const part = reached(sessionId, core)
  if (!part?.hooked) return true
  if (!part.hooksHeard) {
    part.hooksHeard = true
    const kept = keptOf(sessionId, core)
    if (kept) kept.hooksHeard = true
  }
  if (part.lastHookRollout === rolloutPath || part.others.has(rolloutPath)) return true
  const took = part.telemetry?.noteExactRollout?.(rolloutPath) ?? null
  if (took === 'not-the-users') {
    part.others.add(rolloutPath)
    logInfo(`[pty] Codex session ${sessionId}: a hook named a transcript the user did not start (a sub-agent's or Codex's own); the session stays on its conversation`)
    return true
  }
  if (!took) {
    if (!part.refusedLogged) {
      part.refusedLogged = true
      logWarn(`[pty] Codex session ${sessionId}: a hook named a transcript that is not a rollout of its account folder (length ${typeof rolloutPath === 'string' ? rolloutPath.length : 'n/a'}); ignored (said once for this launch)`)
    }
    return true
  }
  part.lastHookRollout = rolloutPath
  return true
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
 * transcript path over (hookTranscript) before the event itself.
 */
function hookEvent(e: { sessionId?: unknown; event?: unknown; payload?: unknown }, core: LifecycleCore): void {
  if (!e || e.event !== 'SessionStart' || typeof e.sessionId !== 'string') return
  const sessionId = e.sessionId
  const part = reached(sessionId, core)
  if (!part?.hooked) return
  const p = e.payload as { source?: unknown; transcript_path?: unknown } | null | undefined
  if (!p || typeof p !== 'object' || p.source !== 'startup') return
  const named = part.lastHookRollout
  if (!named || p.transcript_path !== named) return
  let refuted = false
  for (const [other, otherPart] of allParts(core)) {
    const source = otherPart.telemetry
    if (other === sessionId || !source) continue
    try {
      if (source.refuteInferredClaim?.(named)) {
        refuted = true
        logInfo(`[pty] Codex session ${other}: its inferred conversation is one ${sessionId}'s Codex started (its hook said so); it claims again`)
      }
    } catch { /* one session's watch never breaks another's */ }
  }
  // P3.12 round 1 (B1): this session read that conversation beside the one
  // refuted; it holds it now, and its watcher says so again (its logs bind it).
  if (refuted) {
    try { part.telemetry?.recheckShared?.() } catch { /* best-effort */ }
  }
}

/** The teardown's second part, this provider's half (launch-bindings.ts
 *  unbindLaunchTelemetry): a hook file kept for an update is let go of (so
 *  forgetHooks finds no file to remove) and the folders go now; the answer
 *  stops the telemetry, at the place in the teardown it always went: on a
 *  natural exit the ONLY place that stops the tail poller. */
function unbindTelemetry(sessionId: string, keptForUpdate: boolean, core: LifecycleCore): (() => void) | null {
  const part = reached(sessionId, core)
  if (!part) return null
  if (keptForUpdate) part.hookFile = undefined
  part.folders = undefined
  const tel = part.telemetry
  if (!tel) return null
  return () => {
    try { tel.stop(keptForUpdate ? { keepPickFolder: true } : undefined) } catch { /* noop */ }
    part.telemetry = undefined
    // P3.12 round 2 (Q3): a session reading this one's conversation beside
    // it holds it now (its watcher says so, and its logs bind it).
    for (const [other, otherPart] of allParts(core)) {
      if (other === sessionId || !otherPart.telemetry) continue
      try { otherPart.telemetry.recheckShared?.() } catch { /* one session's watch never breaks another's */ }
    }
  }
}

/** The teardown ledger's reader (launch-bindings.ts sessionStoresForTest):
 *  each fact under the ledger's name, read from the parts the tab's runs
 *  still carry, its slot, and the token mark. */
function factsForTest(sessionId: string, core: LifecycleCore): Record<string, boolean> {
  const parts = core.tabPartsOf(sessionId, OWN_ID) as OwnRunPart[]
  const any = (held: (part: OwnRunPart) => boolean): boolean => parts.some(held)
  return {
    launchLeases: any((p) => p.lease !== undefined), telemetrySources: any((p) => p.telemetry !== undefined), hookFiles: any((p) => p.hookFile !== undefined),
    hookedLaunches: any((p) => p.hooked), hooksHeard: any((p) => p.hooksHeard), gatewayTokens: gatewayTokens.has(sessionId), resumedById: any((p) => p.resumedId !== undefined),
    refusedHookLogged: any((p) => p.refusedLogged), lastHookRollout: any((p) => p.lastHookRollout !== undefined), askSessions: any((p) => p.ask),
    folderSpellings: any((p) => p.folders !== undefined), keptConversations: keptOf(sessionId, core) !== undefined, contextRollouts: contextRolloutOf(sessionId, core) !== null,
  }
}
