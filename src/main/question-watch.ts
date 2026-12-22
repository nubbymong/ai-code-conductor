// src/main/question-watch.ts
// When the app reads a session's screen for a question (#861). Neither CLI says
// when a permission is given, so the screen says it: it is read only while a
// question waits and something can have ended it (a key into the session, or an
// event that names no answer), and, for a CLI that can ask before its first
// hook, from a run's open until its composer is seen. The read is at the next
// output of the session, one in QUESTION_READ_DELAY_MS at most; a session with
// no watch costs the data path one look at a map. What is read, and what a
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
/** The readings that showed none while no question had yet been seen on the
 *  screen, before the reading stops until something else happens. */
const UNSEEN_READS = 10
/** A screen that still shows a question this soon after a key may not show the
 *  key's answer yet (a slow link, with other output drawing), so it is read at
 *  the next output too. */
const KEY_SETTLE_MS = 2000

/** What a reading led to: read again at the next output ('again'), the same but
 *  not for ever ('unseen': no question was seen on the screen yet), once more on
 *  its own after the delay ('once'), or nothing more until something else
 *  happens ('done'). */
export type QuestionVerdict = 'done' | 'again' | 'unseen' | 'once'

export interface QuestionWatchState {
  /** The run's composer has not been seen yet (a CLI that asks before its first
   *  hook). */
  start: boolean
  /** One screen without a question, while more than one was open. */
  noneOnce: boolean
  /** More than one question was open since one was last on the screen. */
  many: boolean
}

export interface QuestionWatchDeps {
  read: () => Promise<ScreenQuestionReading | null>
  /** The mark of the questions raised so far: a reading asked after it can
   *  speak of those alone. */
  asOf: () => number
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
  /** A read is wanted without waiting for more to be drawn. */
  soon: boolean
  misses: number
  unseen: number
  keyAt: number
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
  let got: ScreenQuestionReading | null
  try { got = await w.deps.read() } catch { got = null }
  w.reading = false
  if (watches.get(sessionId) !== w) return
  if (!got) {
    w.drawn ||= before
    if (++w.misses <= MISSES_ASKED_AGAIN) schedule(sessionId, w)
    return
  }
  w.misses = 0
  let verdict: QuestionVerdict
  try { verdict = w.deps.apply(got, asOf, w.state) } catch { verdict = 'done' }
  if (watches.get(sessionId) !== w) return
  const gaveUp = verdict === 'unseen' && ++w.unseen >= UNSEEN_READS
  const soonAfterKey = got.shows === 'question' && Date.now() - w.keyAt < KEY_SETTLE_MS
  // The one more reading a verdict asks for waits for no output.
  if (verdict === 'once') w.soon = true
  w.armed = (verdict !== 'done' && !gaveUp) || w.cause !== cause || soonAfterKey || w.soon
  // What was drawn while it was read, or came to be seen, is read in turn.
  if (w.armed && (w.drawn || w.soon)) schedule(sessionId, w)
}

/** Read the session's screen from its next output on. `now`: a question just
 *  came, which may be drawn already, so it is also read once without waiting
 *  for more. `start`: a run's open, watched until its composer is seen. `open`:
 *  the questions its hooks have open. */
export function watchQuestionScreen(sessionId: string, deps: QuestionWatchDeps, how: { now?: boolean; start?: boolean; open?: number } = {}): void {
  let w = watches.get(sessionId)
  if (!w || how.start) {
    if (w?.timer) clearTimeout(w.timer)
    w = { deps, state: { start: how.start === true, noneOnce: false, many: false }, armed: true, timer: null, reading: false, cause: 0, drawn: false, soon: false, misses: 0, unseen: 0, keyAt: Number.NEGATIVE_INFINITY }
    watches.set(sessionId, w)
  }
  w.deps = deps
  w.armed = true
  w.cause++
  w.unseen = 0
  w.misses = 0
  if ((how.open ?? 0) > 1) w.state.many = true
  if (how.now) {
    w.state.noneOnce = false
    w.soon = true
    schedule(sessionId, w)
  }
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
  w.unseen = 0
  w.misses = 0
}

/** The session's terminal drew something. */
export function questionScreenOutput(sessionId: string): void {
  const w = watches.get(sessionId)
  if (!w) return
  w.drawn = true
  if (w.armed) schedule(sessionId, w)
}
setSessionOutputScreenWatch(questionScreenOutput)

/** No question waits any more: the watch goes, unless a run's start is watched. */
export function stopQuestionWatch(sessionId: string): void {
  if (watches.get(sessionId)?.state.start) return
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
