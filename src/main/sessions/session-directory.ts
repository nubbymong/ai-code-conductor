/**
 * The session directory (planning #307 phase 3; plan S2.2): one record per
 * tab id, for the session's identity and liveness. A partner terminal is its
 * own record (`<id>-partner`), as before.
 *
 * Before it, five stores each held one part of the same facts and were
 * written on different paths: pty-manager.ts's ptySessions (the process that
 * is the session's), refreshWaitSpawns (a spawn accepted with no process yet)
 * and restartKills (a Restart's kill whose next process has not started), the
 * session registry's live set, and the launch bindings' launchProviders. Now
 * each is a field of the tab's record, written in the same places as before
 * and read through the functions here. No release, no order and no owner
 * changed with the move (plan S2.2): the five facts keep their writers and
 * their lifetimes, and a record holds nothing the five stores did not.
 *
 * A run carries its input (plan S2.4): the launch line's hold, the writes held
 * behind it and the last submitted write, before that pty-manager.ts's
 * launchPendingSessions, pendingWrites and recentWrites, keyed by the tab. A
 * run that stops being its session's process lets them go (nothing writes to
 * it any more, and the kill's cleanup emptied the stores they came from), so
 * a newer run of the tab starts with its own and an old one keeps nothing.
 *
 * Who writes it: only pty-manager.ts (the run, the pending start, the Restart
 * mark), the session registry (the live mark, for pty-manager.ts's two
 * writers) and the launch bindings (the launch's provider). Everyone else
 * reads. The directory names no provider (it holds a ProviderId as a value),
 * and it imports nothing at run time.
 *
 * Not here yet (each comes with its own step of the plan): what a run
 * acquired and the release table (S2.5), the provider and transport parts
 * (S2.7, S2.8), the runs that were replaced or killed and have still to
 * report their exit (S2.5.2), and the run's own identity before its process
 * exists (S2.6).
 */
import type { IPty } from 'node-pty'
import type { BrowserWindow } from 'electron'
import type { ProviderId } from '../../shared/types'

/** Where a run is: `live` while it is its session's process; `detached` once
 *  a write or resize to it failed (not the session's process any more, not
 *  killed, and its exit is still the session's end: P8); `ending` once it was
 *  killed, or replaced by a newer run of its tab with no kill (adoptRun; no
 *  spawn does that today, each opens with killPty); `ended` once its session
 *  ended with it. A label for logs and for
 *  the steps that release by it (S2.5); nothing decides on it yet. A killed
 *  run stays `ending` after its exit is reported, until S2.5.2's
 *  process-gone point marks it. */
export type RunPhase = 'live' | 'detached' | 'ending' | 'ended'

/** A run's input (plan S2.4), written by pty-manager.ts's writePty and its
 *  launch timer only. */
export interface RunInput {
  /** The process is still the bare shell, its launch line queued ~300 ms
   *  behind it: a write is held, not typed into that shell. */
  launchPending: boolean
  /** The writes held meanwhile, replayed in order when the line is written,
   *  dropped when it never is. */
  readonly pending: string[]
  /** The last submitted write and when it went (the 300 ms repeat check,
   *  run-input.ts). */
  lastSubmit: { readonly data: string; readonly at: number } | null
}

/** One process that was its tab's (today's PtySession). */
export interface Run {
  readonly session: SessionRecord
  readonly ptyProcess: IPty
  /** The window of the spawn that started it: its output and its exit go there. */
  readonly window: BrowserWindow
  /** The agent CLI it runs, or null for a plain shell (WP2: a provider
   *  switch-off must see running sessions). */
  readonly agent: ProviderId | null
  /** The app itself started a CLI in this terminal: a local session of an
   *  assistant, or an SSH session whose launch line the app typed, until the
   *  SSH flow sees that CLI end at the shell. Only these get the exit keys
   *  when the app quits (gracefulExitPty); every other terminal is just
   *  closed. The SSH flow writes it after adoption, only while the run is
   *  current. */
  appStartedCli: boolean
  /** A sign-in tab on this computer (aicc_planning#458): the provider whose
   *  CLI the app types into it. The tab is shell-only, so `agent` is null.
   *  Read by countUnleasedAgentSessions alone, so the tab counts as that
   *  provider in use for as long as its process is open, as the CLI setup
   *  terminal does (setup-handlers countCliSetupInUse). Everything that reads
   *  `agent` or `appStartedCli` (the Watchdog, the canvas marker, Ask, channel
   *  messages, the exit keys at quit) still treats the tab as a terminal. */
  readonly signInProvider?: ProviderId
  readonly phase: RunPhase
  /** Its input: with the hold when a launch line is queued behind it, and
   *  nothing held and no submitted write when it is adopted. */
  readonly input: RunInput
}

/** A spawn accepted with no process yet: a profile refresh wait, the project
 *  gate, or a launch pty:spawn is still preparing (today's refreshWaitSpawns
 *  entry). A close or a sweep cancels it; a newer spawn of the id supersedes
 *  it and inherits its parked session end. It holds no writes: a write to a
 *  tab with no process is dropped (pty-manager.ts writePty, plan 1.5 H6). */
export interface PendingStart {
  readonly cancel: () => void
  /** The session end of the process this spawn replaced, whose exit arrived
   *  while the start was pending and was handed to it (the first one is
   *  kept). Run by the cancel and by a start that fails with no process;
   *  carried over, not run, by a spawn that supersedes this one; dropped when
   *  the start lands. */
  abandonedTeardown?: () => void
  /** The window the spawn was for. ADR-009 round 2 (Lens C2): when killPty
   *  cancels a start that has no parked session end (a fresh spawn that never
   *  had a process, the common case), it sends a synthetic pty:exit through
   *  this window, so the card never strands on a starting spinner (a
   *  killAllPty that does not quit the app: the update-install path re-throws
   *  on a failed installer launch). Not on the supersede path, which clears
   *  the start before killPty runs, or with the window destroyed. */
  readonly window: BrowserWindow
  /** The agent the start will run (null: a plain shell), so turning a
   *  provider off sees a start that has not landed yet. */
  readonly agent?: ProviderId | null
}

/** One tab's record. */
export interface SessionRecord {
  readonly id: string
  /** The session has not ended: set where a run is adopted and cleared by
   *  the session's end, through the session registry's markPtySessionAlive and
   *  markPtySessionGone (isPtySessionLive). A stored fact, not "a run exists":
   *  it stays true from a kill to the exit, across a Restart, after a write
   *  error and with a parked session end. */
  readonly live: boolean
  /** A spawn accepted with no process yet. */
  readonly starting: PendingStart | null
  /** The process that is the session's now. */
  readonly run: Run | null
  /** 0: no Restart is pending. Otherwise a Restart killed the session's
   *  process and its next one has not started yet, and the number is the
   *  order the mark was made in (the bound drops the oldest). */
  readonly restartMark: number
  /** The provider the tab's local launch (or take-over) started, until the
   *  first part of its teardown (the launch bindings' unbindLaunchProvider). */
  readonly launchProvider: ProviderId | null
}

/** A record's fields, writable here, and the order its run and its pending
 *  start were first held in: the runs and the pending starts are listed in
 *  that order, as the two maps they replace iterated (a map keeps a key's
 *  place when it is set again, and puts it last when it was deleted first). */
type Slots = { -readonly [K in keyof SessionRecord]: SessionRecord[K] } & { runOrder: number; startOrder: number }
type RunSlots = { -readonly [K in keyof Run]: Run[K] }

const records = new Map<string, Slots>()
let clock = 0

function slots(id: string): Slots {
  let r = records.get(id)
  if (!r) {
    r = { id, live: false, starting: null, run: null, restartMark: 0, launchProvider: null, runOrder: 0, startOrder: 0 }
    records.set(id, r)
  }
  return r
}

/** A record that holds nothing goes, so the directory keeps no more than the
 *  five stores it replaces did. A run of it keeps pointing at it, and is
 *  never current again (isCurrent). */
function settle(r: Slots): void {
  if (!r.live && !r.starting && !r.run && r.restartMark === 0 && !r.launchProvider && records.get(r.id) === r) records.delete(r.id)
}

// ---------------------------------------------------------------------------
// Reading.
// ---------------------------------------------------------------------------

export function session(id: string): SessionRecord | undefined { return records.get(id) }

/** The process that is the session's now. */
export function currentRun(id: string): Run | null { return records.get(id)?.run ?? null }

/** Whether this run is still its session's process: not replaced by a newer
 *  run, killed, or dropped after a write error. The one check that refuses a
 *  run's late output and writes. session-output.ts's emitRunOutput writes this
 *  rule out (it may only import this module's types): change the two together
 *  (tests/unit/sessions/run-output.test.ts pins that they agree). */
export function isCurrent(run: Run | null | undefined): run is Run { return !!run && run.session.run === run }

/** Every session's current run, in the order each was first held. */
export function currentRuns(): Run[] {
  return [...records.values()].filter((r) => r.run).sort((a, b) => a.runOrder - b.runOrder).map((r) => r.run as Run)
}

/** The ids with a current run (getActivePtySessionIds), in the same order. */
export function runningIds(): string[] { return currentRuns().map((run) => run.session.id) }

/** The session has not ended (isPtySessionLive). */
export function isLive(id: string): boolean { return records.get(id)?.live === true }

/** Main holds the session, running or on its way: a run, or a pending start. */
export function isLiveOrStarting(id: string): boolean {
  const r = records.get(id)
  return !!r && (r.run !== null || r.starting !== null)
}

/** The current run of each tab, by its id, in the shape of the map it
 *  replaces (pty-manager.ts's ptySessions): read-only, for the four
 *  comparisons outside pty-manager.ts (the two providers' take-overs, the
 *  second provider's local launch, and the launch bindings' pane), until
 *  S2.7 hands them isCurrent. */
export const runsById: ReadonlyMap<string, Run> = {
  get: (id) => records.get(id)?.run ?? undefined,
  has: (id) => !!records.get(id)?.run,
  get size() { return currentRuns().length },
  forEach: (fn, thisArg) => { byId().forEach(fn, thisArg) },
  entries: () => byId().entries(),
  keys: () => byId().keys(),
  values: () => byId().values(),
  [Symbol.iterator]: () => byId().entries(),
}
function byId(): Map<string, Run> { return new Map(currentRuns().map((run) => [run.session.id, run])) }

// ---------------------------------------------------------------------------
// Writing: pty-manager.ts (the run, the pending start, the Restart mark).
// ---------------------------------------------------------------------------

/** A run that is not its session's process any more lets go of its input
 *  (plan S2.4): nothing writes to it, and a run whose exit is never reported
 *  stays reachable through its listeners, so it must not keep the last line
 *  the user submitted, nor the writes held behind a launch line that will not
 *  be written. The launch timer that finds it so has nothing left to drop. */
function letGoOfInput(run: RunSlots): void {
  run.input.launchPending = false
  run.input.pending.length = 0
  run.input.lastSubmit = null
}

/** A spawned process becomes its session's (pty-manager.ts, at its one
 *  registration), with the launch line's hold when one is queued behind it.
 *  A run it replaces in place is `ending`, as a killed one, and lets go of
 *  its input. */
export function adoptRun(id: string, fields: Pick<Run, 'ptyProcess' | 'window' | 'agent' | 'appStartedCli' | 'signInProvider'>, launchPending = false): Run {
  const r = slots(id)
  const run: RunSlots = { ...fields, session: r, phase: 'live', input: { launchPending, pending: [], lastSubmit: null } }
  if (r.run) { (r.run as RunSlots).phase = 'ending'; letGoOfInput(r.run as RunSlots) }
  else r.runOrder = ++clock
  r.run = run
  return run
}

/** The session's current run, if any, is its process no more (today's
 *  `ptySessions.delete(id)`): `ending` at a kill, `detached` after a write or
 *  resize error, `ended` at the session's end. It lets go of its input. */
export function dropRun(id: string, phase: Exclude<RunPhase, 'live'>): void {
  const r = records.get(id)
  if (!r?.run) return
  ;(r.run as RunSlots).phase = phase
  letGoOfInput(r.run as RunSlots)
  r.run = null
  settle(r)
}

export function pendingStart(id: string): PendingStart | undefined { return records.get(id)?.starting ?? undefined }

export function setPendingStart(id: string, start: PendingStart): void {
  const r = slots(id)
  if (!r.starting) r.startOrder = ++clock
  r.starting = start
}

/** The pending start goes (it landed, was cancelled or superseded); with
 *  `only`, only when that start is still the pending one. */
export function clearPendingStart(id: string, only?: PendingStart): void {
  const r = records.get(id)
  if (!r?.starting || (only !== undefined && r.starting !== only)) return
  r.starting = null
  settle(r)
}

/** Every pending start, with its tab id, in the order each was first held. */
export function pendingStarts(): Array<[string, PendingStart]> {
  return [...records.values()].filter((r) => r.starting).sort((a, b) => a.startOrder - b.startOrder).map((r) => [r.id, r.starting as PendingStart])
}

/** A Restart killed the session's process; its next one has not started.
 *  Marked again, a mark is the newest; past `max` marks the oldest go (an id
 *  past the bound ends as a close would). */
export function markRestart(id: string, max: number): void {
  slots(id).restartMark = ++clock
  const marked = [...records.values()].filter((r) => r.restartMark > 0)
  if (marked.length <= max) return
  marked.sort((a, b) => a.restartMark - b.restartMark)
  for (const r of marked.slice(0, marked.length - max)) { r.restartMark = 0; settle(r) }
}

/** The Restart mark goes: true when there was one (today's
 *  `restartKills.delete(id)`). */
export function takeRestart(id: string): boolean {
  const r = records.get(id)
  if (!r || r.restartMark === 0) return false
  r.restartMark = 0
  settle(r)
  return true
}

export function restartPending(id: string): boolean { return (records.get(id)?.restartMark ?? 0) > 0 }

// ---------------------------------------------------------------------------
// Writing: the session registry and the launch bindings.
// ---------------------------------------------------------------------------

/** The live mark. Called by the session registry's markPtySessionAlive and
 *  markPtySessionGone and from nowhere else; those two are called by
 *  pty-manager.ts alone (where a run is adopted, and at the session's end). */
export function setSessionLive(id: string, live: boolean): void {
  if (live) { slots(id).live = true; return }
  const r = records.get(id)
  if (!r) return
  r.live = false
  settle(r)
}

/** The launch bindings: the provider a local launch (or take-over) started,
 *  or null once its teardown's first part let it go. */
export function setLaunchProvider(id: string, provider: ProviderId | null): void {
  if (provider) { slots(id).launchProvider = provider; return }
  const r = records.get(id)
  if (!r) return
  r.launchProvider = null
  settle(r)
}

export function launchProviderOf(id: string): ProviderId | null { return records.get(id)?.launchProvider ?? null }
