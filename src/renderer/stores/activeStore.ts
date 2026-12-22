import { create } from 'zustand'
import { useSessionStore } from './sessionStore'
import type { DiagnosticsSnapshot } from '../../shared/service-health'

/**
 * Active sessions (the inverse of the sleep moon — owner call, 2026-08-27):
 * an agent session (either assistant) that is working gets the card's working
 * mark. Sourced in the RENDERER from the same `pty:data` bytes the Watchdog
 * observes (`pty-manager` sends them unconditionally per session), so —
 * unlike sleep, which rides the Watchdog and needs it enabled — this works for
 * every agent session out of the box, and the main process is left untouched.
 *
 * The rules (#860):
 *  - SOURCE is raw PTY output. The first chunk that is not a redraw makes its
 *    session working at once; it stays so while its last chunk is within
 *    IDLE_AFTER_MS. The store only re-renders when the working SET changes,
 *    never per chunk.
 *  - ONE CHECK, set only while a session is in the set, for the moment the
 *    next one is due and never sooner than CHECK_EVERY_MS. A session is idle
 *    65 to 75 s after its last chunk.
 *  - WHAT IS NOT WORK: the redraw after a click, a focus change or a resize
 *    (noteActivityGrace), and the echo of the user's own keys (noteUserInput),
 *    which does not start the mark but takes nothing from a working session.
 *  - Sleep is its own window (120 s by default, the user's to lower): a card
 *    asleep never draws working (components/sidebar/cardState.ts cardWorking).
 *  - ATTENTION outranks it, and it is for agent sessions only (either
 *    assistant since P3.10; never a plain shell): both enforced where the bar
 *    renders (SessionRow), not here -- this store only answers "is output moving".
 *  - SUB-FLOWS hold it (2.1.3-beta.32 D52): a session
 *    whose main turn has ended while its background agents or workflows run
 *    redraws their rows only once a minute past the hour, and a row can be
 *    quiet for longer. The Watchdog flags such a session (`hasSubflows`, read
 *    from those rows at its scans); `subflowIds` carries the flag from the
 *    health push, and SessionRow shows the working mark for either set. It
 *    rides the Watchdog, as sleep does, so it needs the Watchdog on.
 */

/** A working session with no output for this long is idle: a minute, and 5 s
 *  so that a timer redrawn once a minute can not make the card flip. */
export const IDLE_AFTER_MS = 65_000
/** The one check is never set for sooner than this. */
export const CHECK_EVERY_MS = 10_000
/** Activation grace (RC8): after a session click/switch or a terminal resize,
 *  the TUI repaints (focus-report response, ConPTY redraw) — output that is a
 *  REDRAW, not work. Chunks within this window of such a trigger are ignored,
 *  so the pill does not flash on a click. Mirrors the main-process grace the
 *  Watchdog applies to the sleep moon. The same window after a key the user
 *  sent holds its echo off an idle session. A working session keeps streaming
 *  past either, and 1 s is nothing against IDLE_AFTER_MS. */
export const ACTIVITY_GRACE_MS = 1000

interface ActiveState {
  /** Session ids that are working: their PTY output moved within the last IDLE_AFTER_MS. */
  activeIds: Set<string>
  /** Session ids the Watchdog reports with running sub-flows (D52, #562). */
  subflowIds: Set<string>
}

export const useActiveStore = create<ActiveState>(() => ({ activeIds: new Set<string>(), subflowIds: new Set<string>() }))

// Module-local, per WORKING session (it holds a stamp exactly while it is in
// activeIds): epoch ms of its last pty:data chunk. Written on the hot path
// (every chunk) so it is a plain Map, never store state.
const lastOutputAt = new Map<string, number>()
// Per-session unsubscribe handles for the pty:data subscriptions we own.
const dataSubs = new Map<string, () => void>()
// Per-session grace deadline (epoch ms): chunks before it are click/resize
// redraws and are not stamped. See ACTIVITY_GRACE_MS.
const graceUntil = new Map<string, number>()
// Per session (epoch ms): until then, output does not start the mark, as it
// may be the echo of a key the user sent. See noteUserInput.
const typedUntil = new Map<string, number>()
let checkTimer: ReturnType<typeof setTimeout> | null = null

/** Arm the activation grace for a session: the next ACTIVITY_GRACE_MS of its
 *  output is treated as a redraw, not activity. TerminalView calls this on the
 *  SAME triggers the main process graces the sleep moon on — a focus-report
 *  write (\x1b[I / \x1b[O, sent by xterm when a pane gains or loses focus, so
 *  both sides of a session switch are covered) and a PTY resize (ConPTY
 *  repaints on resize). */
export function noteActivityGrace(sessionId: string): void {
  graceUntil.set(sessionId, Date.now() + ACTIVITY_GRACE_MS)
}

/** The user sent a key, a paste, a mouse report or a command line into a
 *  session: for ACTIVITY_GRACE_MS its output does not START the working mark
 *  (it may be the echo). It takes nothing from a session already working. */
export function noteUserInput(sessionId: string): void {
  if (!dataSubs.has(sessionId)) return
  typedUntil.set(sessionId, Date.now() + ACTIVITY_GRACE_MS)
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const id of a) if (!b.has(id)) return false
  return true
}

/** Take the sub-flow flag from a Watchdog snapshot (D52, #562). A session
 *  absent from it has no watcher, so no flag. Sets state only on a change. */
export function applyWatchdogSubflows(sessions: ReadonlyArray<{ sessionId: string; hasSubflows?: boolean }>): void {
  const next = new Set<string>()
  for (const s of sessions) if (s.hasSubflows === true) next.add(s.sessionId)
  if (!setsEqual(useActiveStore.getState().subflowIds, next)) useActiveStore.setState({ subflowIds: next })
}

/** Write the set the cards read, when it changed, and drop the check with the
 *  last working session. */
function publishWorking(): void {
  const next = new Set(lastOutputAt.keys())
  if (!setsEqual(useActiveStore.getState().activeIds, next)) useActiveStore.setState({ activeIds: next })
  if (next.size === 0 && checkTimer !== null) { clearTimeout(checkTimer); checkTimer = null }
}

/** Set the one check, for when the next working session is due. A check already
 *  set is never later than that: it was set for a stamp no newer than now. */
function armCheck(): void {
  if (checkTimer !== null || lastOutputAt.size === 0) return
  let due = Infinity
  for (const at of lastOutputAt.values()) due = Math.min(due, at + IDLE_AFTER_MS)
  checkTimer = setTimeout(checkIdle, Math.max(CHECK_EVERY_MS, due - Date.now()))
}

function checkIdle(): void {
  checkTimer = null
  const now = Date.now()
  for (const [id, at] of lastOutputAt) if (now - at >= IDLE_AFTER_MS) lastOutputAt.delete(id)
  publishWorking()
  armCheck()
}

/** A chunk of a session's output, on the hot path: the store is written only
 *  when the session starts working. */
function noteOutput(id: string): void {
  const now = Date.now()
  // Inside the activation grace this chunk is a click/resize redraw: never
  // stamp it as activity (RC8).
  if (now < (graceUntil.get(id) ?? 0)) return
  const starts = !lastOutputAt.has(id)
  if (starts && now < (typedUntil.get(id) ?? 0)) return
  lastOutputAt.set(id, now)
  if (starts) { publishWorking(); armCheck() }
}

// One reconcile of the pty:data subscriptions against the live session list:
// subscribe ids we don't yet watch, drop ids that are gone (and their stamp).
function reconcile(ids: readonly string[]): void {
  const api = window.electronAPI?.pty
  if (!api) return
  const live = new Set(ids)
  for (const id of live) {
    if (!dataSubs.has(id)) {
      // A chunk with no text is not output: an SSH tab's status tick is taken
      // out of the stream in main and arrives empty.
      const off = api.onData(id, (data) => { if (data !== '') noteOutput(id) })
      dataSubs.set(id, off)
    }
  }
  for (const [id, off] of dataSubs) {
    if (!live.has(id)) {
      try { off() } catch { /* listener already gone */ }
      dataSubs.delete(id)
      lastOutputAt.delete(id)
      graceUntil.delete(id)
      typedUntil.delete(id)
    }
  }
  publishWorking()
}

// Module-local so setup is idempotent (StrictMode double-invoke / remount) —
// same shape as setupSleepListeners.
let started = false
let sessionUnsub: (() => void) | null = null
let healthUnsub: (() => void) | null = null
let lastIdsKey = ''

/** Wire the PTY-activity tracking once at app start (App.tsx postConfigInit). */
export function setupActiveListeners(): () => void {
  if (started) return teardownActiveListeners
  started = true

  const applyIds = (ids: readonly string[]) => {
    // Cheap identity guard: the session store changes on every keystroke/status
    // tick, but the id LIST rarely does — only reconcile when it actually moved.
    // Newline separator: a session id (randomId, hex) never contains one, so no
    // two distinct lists can collide onto the same key.
    const key = [...ids].sort().join('\n')
    if (key === lastIdsKey) return
    lastIdsKey = key
    reconcile(ids)
  }

  applyIds(useSessionStore.getState().sessions.map((s) => s.id))
  sessionUnsub = useSessionStore.subscribe((state) => applyIds(state.sessions.map((s) => s.id)))

  // D52 (#562): the Watchdog's sub-flow flag, from the same health push the
  // sleep store reads, seeded once from the current snapshot (pushes are
  // flip-driven, as setupSleepListeners says).
  const health = window.electronAPI?.serviceHealth
  if (health) {
    const apply = (snap: DiagnosticsSnapshot | null | undefined) => applyWatchdogSubflows(snap?.watchdog?.sessions ?? [])
    healthUnsub = health.onUpdate(apply)
    void health.get().then(apply).catch(() => {
      /* main gone mid-teardown */
    })
  }

  return teardownActiveListeners
}

/** Tear everything down (tests / teardown). Leaves the store empty. */
export function teardownActiveListeners(): void {
  if (checkTimer !== null) { clearTimeout(checkTimer); checkTimer = null }
  if (sessionUnsub) { try { sessionUnsub() } catch { /* ignore */ } sessionUnsub = null }
  if (healthUnsub) { try { healthUnsub() } catch { /* ignore */ } healthUnsub = null }
  for (const [, off] of dataSubs) { try { off() } catch { /* ignore */ } }
  dataSubs.clear()
  lastOutputAt.clear()
  graceUntil.clear()
  typedUntil.clear()
  lastIdsKey = ''
  started = false
  useActiveStore.setState({ activeIds: new Set<string>(), subflowIds: new Set<string>() })
}
