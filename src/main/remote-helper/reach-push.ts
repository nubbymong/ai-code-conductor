/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): what the window is told of the machines that tabs wait for (src/shared/reach-view.ts).
 *
 * Main works the view out from the owner of the tries (reach.ts `machines`) and the tabs' standings (index.ts), and sends it on
 * change only, to the app's window only. A try that is open reads Checking, and main holds that word for at least a second so
 * that a try that is over in a few milliseconds can still be seen. The timer that holds it is the owner's own clock (a ReachClock
 * handed in), and its callback only works the view out again: it makes no try and starts nothing.
 */

import type { ReachMachineView, ReachClock } from './reach'
import { sameReachView, type ReachView, type ReachViewMachine, type ReachViewState } from '../../shared/reach-view'

/** A try that was open is read as Checking for at least this long. */
export const REACH_CHECKING_HOLD_MS = 1000

export interface ReachPushDeps {
  clock: ReachClock
  /** The machines with a wait on them or that are not up (Reach.machines). */
  machines(): ReachMachineView[]
  /** Where each tab stands (waiting, taken, ended, launch not made, and of those waiting, the ones that need a Check alone): tab ids only. */
  tabs(): Pick<ReachView, 'waiting' | 'taken' | 'ended' | 'notMade' | 'check'>
  /** The left-running cards the owner's look settled (reach-cards.ts view): ids only. Left out, or empty, the view has no cards part. */
  cards?(): { ready: string[]; ended: string[] }
  /** Said to the app's window when the view changed. */
  send(view: ReachView): void
}

export interface ReachPush {
  /** Something changed: work the view out, and send it if it differs from the last one sent. */
  changed(): void
  /** The view now (what a window that reloaded reads). */
  current(): ReachView
  stop(): void
}

export function createReachPush(deps: ReachPushDeps): ReachPush {
  /** When each machine last showed a try open, so that it reads Checking until the hold is over. */
  const checkingUntil = new Map<string, number>()
  const stood = new Map<string, { state: ReachViewState; since: number }>()
  let last: ReachView | null = null
  let timer: unknown
  let stopped = false

  /** Whether machine `did`'s Checking is still held. A hold with more than its own length to run was set before the clock
   *  was set back: kept, the word would stay for as long as the step was, so it is over. */
  function held(did: string, now: number): boolean {
    const left = (checkingUntil.get(did) ?? 0) - now
    if (left > 0 && left <= REACH_CHECKING_HOLD_MS) return true
    checkingUntil.delete(did)
    return false
  }

  function stateOf(m: ReachMachineView, now: number): ReachViewState | null {
    if (m.mode === 'needs-check') return 'needs-check'
    const open = m.busy
    if (open) checkingUntil.set(m.did, now + REACH_CHECKING_HOLD_MS)
    if (open || held(m.did, now)) return 'checking'
    if (m.mode === 'out') return m.quick ? 'reconnecting' : 'unreachable'
    return null
  }

  function work(now: number): ReachView {
    const machines: ReachViewMachine[] = []
    const seen = new Set<string>()
    for (const m of deps.machines()) {
      const state = stateOf(m, now)
      if (state === null) continue
      seen.add(m.did)
      const before = stood.get(m.did)
      const since = before && before.state === state ? before.since : now
      stood.set(m.did, { state, since })
      // PR 6: this computer's address towards a machine that is out, when it is not the one its record remembers (a machine that needs a Check says nothing of it).
      const changed = state !== 'needs-check' && m.changed ? { was: m.changed.was, now: m.changed.now } : undefined
      machines.push({ did: m.did, state, ...(m.how ? { how: m.how } : {}), since, ...(m.nextAt !== null ? { nextAt: m.nextAt } : {}), ...(changed ? { changed } : {}) })
    }
    // A machine that is no longer in the owner's list but whose Checking is held for a moment more still reads Checking.
    for (const did of checkingUntil.keys()) {
      if (seen.has(did) || !held(did, now)) continue
      const before = stood.get(did)
      const since = before && before.state === 'checking' ? before.since : now
      stood.set(did, { state: 'checking', since })
      machines.push({ did, state: 'checking', since })
      seen.add(did)
    }
    for (const did of [...stood.keys()]) if (!seen.has(did)) stood.delete(did)
    machines.sort((a, b) => (a.did < b.did ? -1 : a.did > b.did ? 1 : 0))
    const t = deps.tabs()
    let cards: ReachView['cards']
    try {
      const c = deps.cards?.()
      if (c && (c.ready.length > 0 || c.ended.length > 0)) cards = { ready: [...c.ready].sort(), ended: [...c.ended].sort() }
    } catch { /* a card list that cannot be read costs the view its cards part and nothing else */ }
    return { machines, waiting: [...t.waiting].sort(), taken: [...t.taken].sort(), ended: [...t.ended].sort(), notMade: [...t.notMade].sort(), ...(t.check && t.check.length > 0 ? { check: [...t.check].sort() } : {}), ...(cards ? { cards } : {}) }
  }

  /** `now` is the reading the view was worked from, so that every Checking it holds is given its timer. */
  function arm(view: ReachView, now: number): void {
    if (timer !== undefined) { deps.clock.clearTimer(timer); timer = undefined }
    // A held Checking ends by itself: the view is worked out again then.
    let soonest = Infinity
    for (const m of view.machines) if (m.state === 'checking') soonest = Math.min(soonest, checkingUntil.get(m.did) ?? now)
    if (soonest === Infinity || soonest <= now) return
    timer = deps.clock.setTimer(() => { timer = undefined; changed() }, soonest - now)
  }

  function changed(): void {
    if (stopped) return
    // One reading of the clock for the view and for its timer. Read twice, a timer that fired a millisecond early and a clock
    // that moved on between the two readings left a Checking on the window with nothing armed to end it.
    const now = deps.clock.now()
    const view = work(now)
    arm(view, now)
    if (last !== null && sameReachView(last, view)) return
    last = view
    try { deps.send(view) } catch { /* the window's own */ }
  }

  return {
    changed,
    current: () => last ?? work(deps.clock.now()),
    stop: () => {
      stopped = true
      if (timer !== undefined) { deps.clock.clearTimer(timer); timer = undefined }
    },
  }
}
