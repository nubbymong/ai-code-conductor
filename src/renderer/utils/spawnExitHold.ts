// src/renderer/utils/spawnExitHold.ts
//
// WP2 commit 6 (docs/wp2/plan.md, "For commit 6 (renderer)"): which pty:exit
// events a terminal view may act on while it is starting the session's PTY.
//
// pty:exit is keyed by session id only, so a view also hears the end of the
// run its start replaces: the old PTY's late exit (killPty dropped its entry
// before the process ended), or the synthetic exit killPty sends for a replaced
// spawn that was still being prepared. Acted on, either marked the LIVE session
// exited (public issue 908).
//
// So an exit NAMES the start it ends: the view sends a mark with its pty:spawn
// and main sends that mark back with the exit that ends that start. A view that
// is done starting drops an exit of a start that a later one has taken over,
// however late it arrives (the answer to pty:spawn and the pty:exit event
// travel on two separate pipes: neither is promised to arrive first).
//
// While the view's own spawn is pending or in flight an exit is HELD, and one of
// the session's current start is never replaced by one told after it, whether the
// view made that start or adopts it. A view that goes on to call pty:spawn
// itself no longer counts anything it held before as its own start's: the
// next exit told replaces it. When the spawn settles:
//   - it started a PTY: the held exit was the replaced run's, and is dropped,
//     unless it names this very start (its run ended before the answer came);
//   - it started nothing (main answered { started: false }, or the user
//     declined the launch): the session has no PTY, so it ends;
//   - this view started nothing but might not be the only one (a spawn that
//     failed, a start left to another path): a held exit ends the session,
//     exactly as it would have before the hold.
// Pure: the view owns one per mount, and does what `settle` returns.

export type SpawnHoldState = 'none' | 'pending' | 'in-flight' | 'settled'

/** How this view's own start ended. */
export type SpawnOutcome =
  /** Its spawn started a PTY. */
  | 'started'
  /** Nothing started, and nothing else will: the session ends. */
  | 'nothing-started'
  /** This view started nothing (its spawn failed, or it left the start to
   *  another path): a held exit is the session's. */
  | 'no-spawn-here'

/** This window's own part of a start's mark: a reload counts its starts from
 *  the first again, and main may still end one the window before it made. */
const WINDOW_MARK = Math.random().toString(36).slice(2, 10)

/** The mark of the start holding `token` (ptyTracker.markSpawned), as sent with
 *  its pty:spawn. */
export function startMarkOf(token: number): string {
  return `${WINDOW_MARK}.${token}`
}

/** Whether an exit that names `mark` is of a start a later one of the session
 *  has taken over; `current` is the session's current token. Unknown either
 *  way (an exit that names none, a session with no start on record): no. */
export function isEarlierStartExit(mark: string | undefined, current: number | undefined): boolean {
  return mark !== undefined && current !== undefined && mark !== startMarkOf(current)
}

export interface SpawnExitHold {
  readonly state: SpawnHoldState
  /** The start the held exit names, when it names one. */
  readonly heldMark: string | undefined
  /** An exit arrived: true = act on it now; false = it is held. `current` is
   *  the session's current token (ptyTracker.currentSpawnToken). */
  exit(code: number, mark?: string, current?: number): boolean
  /** The view is calling pty:spawn. */
  begin(): void
  /** The view's own start ended. `end`: mark the session exited now (with
   *  the held exit's code, when there was one). A second settle does
   *  nothing. */
  settle(outcome: SpawnOutcome): { end: boolean; code: number | null }
}

/** `willSpawn`: this view is about to start the session's PTY (it is not
 *  remounting onto one that is already running). */
export function createSpawnExitHold(willSpawn: boolean): SpawnExitHold {
  let state: SpawnHoldState = willSpawn ? 'pending' : 'none'
  let held: number | null = null
  let heldMark: string | undefined
  /** The held exit is of the session's current start. */
  let heldCurrent = false
  return {
    get state() { return state },
    get heldMark() { return heldMark },
    exit(code, mark, current) {
      if (state !== 'pending' && state !== 'in-flight') return true
      // One of the current start is kept over a replaced run's told after it.
      if (!heldCurrent) {
        held = code
        heldMark = mark
        heldCurrent = mark !== undefined && current !== undefined && mark === startMarkOf(current)
      }
      return false
    },
    begin() {
      if (state === 'pending' || state === 'none') state = 'in-flight'
      // What was held before this view's own spawn is not that spawn's.
      heldCurrent = false
    },
    settle(outcome) {
      if (state === 'settled') return { end: false, code: null }
      const code = held
      const currentEnded = heldCurrent
      state = 'settled'
      held = null
      heldMark = undefined
      heldCurrent = false
      if (outcome === 'started') return currentEnded ? { end: true, code } : { end: false, code: null }
      if (outcome === 'nothing-started') return { end: true, code }
      return { end: code !== null, code }
    },
  }
}

/** The line a terminal shows when its process has ended: the exit code when
 *  it is known, else no code (P3.15 round 1, F3). Under node-pty's bundled
 *  ConPTY the end is reported when the console host closes, which can come
 *  before the process's own exit code is known; the line then said "code
 *  undefined". */
export function processExitLine(code: unknown): string {
  return typeof code === 'number' && Number.isFinite(code) ? `[Process exited with code ${code}]` : '[Process exited]'
}
