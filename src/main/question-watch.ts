// src/main/question-watch.ts
// When the app reads a session's screen for a question (#861). Neither CLI says
// when a permission is given, so the screen says it: it is read only while a
// question waits and something can have ended it (a key into the session, or an
// event that names no answer), for a CLI that can ask before its first hook,
// from a run's open until its composer is seen, and once for a session this app
// did not start (watchKeptScreen), or at a turn's end after something was
// refused (#882, the watch then kept until the user's next prompt). The read is at the next
// output of the session, one in QUESTION_READ_DELAY_MS at most; what is drawn
// while it is read brings one more, once for each key or event. After a key
// that finds a question no read has shown, it reads on its own for
// KEY_READ_FOR_MS. A session with no watch costs the data path, and a key, one
// look at a map. A key never waits for a read. What is read, and what a
// reading means, are the caller's (attention-source.ts). It loads the output
// pipeline alone, which it asks to be told of each chunk. A session's watch is
// let go of with its questions, by the release table's row idleMarks
// (attention-source.ts holds it).
import { setSessionOutputScreenWatch } from './session-output'
import type { ScreenQuestionReading } from './providers/types'

export const QUESTION_READ_DELAY_MS = 500
/** The reads in a row that gave nothing (a pane not drawn in time, a holder's
 *  read that failed) asked again on their own, before the next output is waited
 *  for: what answers a question may be the last thing drawn. */
const MISSES_ASKED_AGAIN = 6
/** The readings that said nothing of a waiting question (none while it had not
 *  been seen on the screen, neither, or no reading at all), before the reading
 *  stops until a key or an event. */
const UNSEEN_READS = 10
/** A screen that still shows a question this soon after a key may not show the
 *  key's answer yet (a slow link, with other output drawing), so it is read at
 *  the next output too. */
const KEY_SETTLE_MS = 2000
/** After a key that finds an open question no read has shown yet: how long the
 *  screen is read on its own, and in how many reads at most. It may have been
 *  answered before any read saw it. */
const KEY_READ_FOR_MS = 3000
const KEY_READS = 6

/** What a reading led to: read again at the next output ('again'), the same but
 *  not for ever ('unseen': it said nothing of a waiting question), once more on
 *  its own after the delay ('once'), or nothing more until something else
 *  happens ('done'). */
export type QuestionVerdict = 'done' | 'again' | 'unseen' | 'once'

export interface QuestionWatchState {
  /** The run's composer has not been seen yet (a CLI that asks before its first
   *  hook). */
  start: boolean
  /** A session this app did not start, until a hook tells of a question: a
   *  question on its screen may be one no event will tell of. */
  unheard?: boolean
  /** Something was refused since the user's last prompt (#882), 'agent' where a
   *  sub-agent's was: the screen may hold a box no hook tells of. */
  refused?: 'main' | 'agent'
  /** One screen without a question, while more than one was open. */
  noneOnce: boolean
  /** More than one question has been open while this watch stood. */
  many: boolean
  /** Set for the last of a key's own reads: the questions raised up to this
   *  mark that no read has shown are over if this one shows none. */
  unseenOver?: number
}

export interface QuestionWatchDeps {
  read: () => Promise<ScreenQuestionReading | null>
  /** The mark of the questions raised so far: a reading asked after it can
   *  speak of those alone. */
  asOf: () => number
  /** Whether a question of the hooks is open that no read has shown yet. */
  unseen: () => boolean
  apply: (reading: ScreenQuestionReading, asOf: number, state: QuestionWatchState) => QuestionVerdict
}

interface Watch {
  deps: QuestionWatchDeps
  state: QuestionWatchState
  armed: boolean
  timer: ReturnType<typeof setTimeout> | null
  reading: boolean
  /** Counts what armed it: a read asked before the latest may not show it. */
  cause: number
  drawn: boolean
  /** The one more read for something drawn during a read is used, until the
   *  next key or event. */
  redrawn: boolean
  /** A read is wanted without waiting for more to be drawn. */
  soon: boolean
  misses: number
  unseen: number
  keyAt: number
  /** The reads a key brought that are still to make, and the mark of the
   *  questions raised by then. */
  byKey: { left: number; asOf: number } | null
}

const watches = new Map<string, Watch>()

function schedule(sessionId: string, w: Watch): void {
  if (w.timer !== null || w.reading) return
  w.timer = setTimeout(() => {
    w.timer = null
    void readNow(sessionId, w)
  }, QUESTION_READ_DELAY_MS)
  ;(w.timer as { unref?: () => void }).unref?.()
}

async function readNow(sessionId: string, w: Watch): Promise<void> {
  if (watches.get(sessionId) !== w || !w.armed) return
  w.reading = true
  w.soon = false
  const before = w.drawn
  w.drawn = false
  const cause = w.cause
  const asOf = w.deps.asOf()
  const byKey = w.byKey
  if (byKey) byKey.left--
  let got: ScreenQuestionReading | null
  try { got = await w.deps.read() } catch { got = null }
  w.reading = false
  if (watches.get(sessionId) !== w) return
  // The last of a key's reads (a key that came during this one starts afresh).
  const last = byKey !== null && w.byKey === byKey && (byKey.left <= 0 || Date.now() - w.keyAt >= KEY_READ_FOR_MS)
  if (last) w.byKey = null
  if (!got) {
    w.drawn ||= before
    // It says nothing of a waiting question either, and counts the same. A run's start is watched as before.
    if ((!w.state.start || w.state.unheard) && ++w.unseen >= UNSEEN_READS) {
      w.armed = false
      return
    }
    // A key's reads go on by their own count; any other read that gave nothing is asked again a few times.
    if (w.byKey || (!byKey && ++w.misses <= MISSES_ASKED_AGAIN)) schedule(sessionId, w)
    return
  }
  w.misses = 0
  w.state.unseenOver = last ? byKey.asOf : undefined
  let verdict: QuestionVerdict
  try { verdict = w.deps.apply(got, asOf, w.state) } catch { verdict = 'done' }
  if (watches.get(sessionId) !== w) return
  // A reading that said something of the question starts the count again.
  if (verdict !== 'unseen') w.unseen = 0
  // A question is on the screen, so those raised before this read are seen: the usual rule holds for them.
  if (got.shows === 'question' && w.byKey && w.byKey.asOf <= asOf) w.byKey = null
  const gaveUp = verdict === 'unseen' && ++w.unseen >= UNSEEN_READS
  const soonAfterKey = got.shows === 'question' && Date.now() - w.keyAt < KEY_SETTLE_MS
  // The one more reading a verdict asks for, and a key's own reads, wait for no output.
  if (verdict === 'once' || w.byKey) w.soon = true
  const wanted = (verdict !== 'done' && !gaveUp) || w.cause !== cause || soonAfterKey || w.soon
  // Something drawn while it was read is not in what was read: one more read for
  // it. Only one, as a screen that keeps drawing would else be read for as long
  // as the question stands.
  const more = !wanted && !gaveUp && w.drawn && !w.redrawn
  if (more) w.redrawn = true
  w.armed = wanted || more
  // What was drawn while it was read, or came to be seen, is read in turn.
  if (w.armed && (w.drawn || w.soon)) schedule(sessionId, w)
}

/** Read the session's screen from its next output on. `now`: a question just
 *  came, which may be drawn already, so it is also read once without waiting
 *  for more. `start`: a run's open, watched until its composer is seen. `open`:
 *  the questions its hooks have open. `unheard`: with `start`, a session this
 *  app did not start. */
export function watchQuestionScreen(sessionId: string, deps: QuestionWatchDeps, how: { now?: boolean; start?: boolean; open?: number; unheard?: boolean } = {}): void {
  let w = watches.get(sessionId)
  if (!w || how.start) {
    if (w?.timer) clearTimeout(w.timer)
    // What was refused is the session's, so a watch begun again keeps it (#882).
    const refused = w?.state.refused
    w = { deps, state: { start: how.start === true, noneOnce: false, many: false, ...(how.unheard ? { unheard: true } : {}), ...(refused ? { refused } : {}) }, armed: true, timer: null, reading: false, cause: 0, drawn: false, redrawn: false, soon: false, misses: 0, unseen: 0, keyAt: Number.NEGATIVE_INFINITY, byKey: null }
    watches.set(sessionId, w)
  }
  w.deps = deps
  w.armed = true
  w.cause++
  w.redrawn = false
  w.unseen = 0
  w.misses = 0
  if ((how.open ?? 0) > 1) w.state.many = true
  if (how.now) {
    w.soon = true
    schedule(sessionId, w)
  }
}

/** A session's watch state, to remember what a later look goes by (#882). With
 *  `make`, a session that has no watch is given one that reads nothing until a
 *  look is asked for. */
export function questionWatchState(sessionId: string, make?: QuestionWatchDeps): QuestionWatchState | undefined {
  if (make && !watches.has(sessionId)) {
    watchQuestionScreen(sessionId, make)
    watches.get(sessionId)!.armed = false
  }
  return watches.get(sessionId)?.state
}

/** A hook has told of a question in this session: its events are heard from now
 *  on, so the watch of a session this app did not start raises none of its
 *  screen's own any more, and goes once no question waits. */
export function questionHooksHeard(sessionId: string): void {
  const state = watches.get(sessionId)?.state
  if (!state?.unheard) return
  state.unheard = false
  state.start = false
}

/** The one door for a session this app did not start and now shows: taken over,
 *  or attached to on another machine. attention-source.ts plugs it in; its
 *  callers need this module alone, and nothing thrown behind it reaches them. */
let keptDoor: ((sessionId: string) => void) | null = null
export function setKeptScreenDoor(door: ((sessionId: string) => void) | null): void {
  keptDoor = door
}
export function watchKeptScreen(sessionId: string): void {
  try { keptDoor?.(sessionId) } catch { /* never into a take-over or an attach */ }
}

/** A terminal's focus reports: what the window sends on its own, no key. */
const FOCUS_REPORTS: ReadonlySet<string> = new Set(['\x1b[I', '\x1b[O'])

/** A key went into the session, from the user or the app: it may answer. */
export function questionScreenKey(sessionId: string, data: string): void {
  const w = watches.get(sessionId)
  if (!w || FOCUS_REPORTS.has(data)) return
  w.keyAt = Date.now()
  w.armed = true
  w.cause++
  w.redrawn = false
  w.unseen = 0
  w.misses = 0
  // A question no read has shown may be answered before one does. The key itself waits for nothing.
  w.byKey = w.deps.unseen() ? { left: KEY_READS, asOf: w.deps.asOf() } : null
  if (w.byKey) schedule(sessionId, w)
}

/** The session's terminal drew something. */
export function questionScreenOutput(sessionId: string): void {
  const w = watches.get(sessionId)
  if (!w) return
  w.drawn = true
  if (w.armed) schedule(sessionId, w)
}
setSessionOutputScreenWatch(questionScreenOutput)

/** No question waits any more: the watch goes, unless a run's start is watched
 *  or something refused may still put a box up. */
export function stopQuestionWatch(sessionId: string): void {
  const state = watches.get(sessionId)?.state
  if (state?.start || state?.refused) return
  forgetQuestionWatch(sessionId)
}

/** The run ended: its watch goes, whatever it watched. */
export function forgetQuestionWatch(sessionId: string): void {
  const w = watches.get(sessionId)
  if (!w) return
  if (w.timer !== null) clearTimeout(w.timer)
  watches.delete(sessionId)
}

/** Test seam: drop every watch. */
export function _clearQuestionWatchesForTest(): void {
  for (const id of [...watches.keys()]) forgetQuestionWatch(id)
}
