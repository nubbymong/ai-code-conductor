// A canvas marker line into a Claude Code session, typed only at Claude
// Code's READY, EMPTY prompt.
//
// A marker line is typed only at Claude Code's ready, empty prompt, held until
// then, in order, and ended with its run, as the status strip's controls type
// only there. 2.1.3-beta.31 (plan D9): it is never dropped
// for being held long. Past CLAUDE_MARKER_HOLD_MS the app's record of the
// decision is told, once, that it is still held and why (the prompt has not
// read ready and empty), and it is read every CLAUDE_MARKER_SLOW_POLL_MS from
// then on. 2.1.3-beta.37: that is never reported as not sent (it was not):
// the tab's and the canvas's decision notices read the record, which says it
// waits, and the line typed by hand as well would reach the agent twice.
// A marker ended untyped (its run gone, or refused) is told to its canvas as not sent,
// and the app's record of the decision keeps it (canvas/decision-inbox.ts).
// Main holds no reading of a Claude session's screen here, so it asks the
// renderer, whose terminal shows it; a run screen that reads its holder's
// screen hands its own reader (ClaudeMarkerReader).
//
// THE ONE DOOR (2.1.3-beta.31, plan D6). Before each type request the marker
// is claimed from the app's record of the decision (setClaudeMarkerDoor): a
// decision a hook reply carries, or that a holder has handed, is never typed.
// `wait` reads again; `done` ends the hold (it arrived another way); `go`
// types it, and a line that is then not typed goes back (release), to its
// holder when the tab's hooks go there.
//
// THE RULE. The same reading the status strip's Compact, model and effort
// controls type through (src/shared/claude-screen.ts, read by
// src/renderer/providers/claude/prompt.ts on the session's own terminal). For each
// marker, in order, one at a time per session:
//  1. ask the renderer to READ the screen (a probe, nothing typed);
//  2. only when it reads Claude Code's ready, empty prompt, wait
//     CLAUDE_MARKER_SECOND_READ_MS, check the run is still the one the marker
//     was handed for, and ask the renderer to TYPE the line, which it does
//     only if the screen still reads ready and empty at that moment (and no
//     line was typed into the session in the last second);
//  3. anything else (a question, a running turn, text at the prompt, a view
//     of the history, a screen it does not recognise, no answer at all): type
//     nothing, wait CLAUDE_MARKER_POLL_MS and read again.
// Fail closed: a marker is HELD until the prompt reads ready and empty, and is
// never typed on any other reading. It is held while its run lives; past
// CLAUDE_MARKER_HOLD_MS from when its turn in the chain begins the record is
// told once that it is still held (unless a type request went unanswered:
// that waits for a probe to answer, so it never reports a line the renderer
// may have typed). It ends untyped when its run ends (the session's markers
// die with it, as the queue's do), when the session's markers are cleared,
// or when the renderer refuses the request as not well formed (no later read
// changes that). An ended marker is never typed later by this chain
// (except one whose type request was already sent when its session's markers
// were cleared: see below), and never dropped unseen: it goes, with the canvas
// it was filed on, to the canvas wiring's not-delivered report
// (setClaudeMarkerUndelivered), and the canvas says on that review that it was
// not sent, and why (a marker with no canvas named, which only a direct caller
// hands in, is logged).
//
// When the session's markers are cleared (forgetClaudeMarkers, at its
// session's end or restart), every marker still held for it is reported there
// at once, in the order handed in, not at its next read, so the canvas wiring
// can tell these before the ones its queue holds (filed after them). Its own
// run then stops at its next check, asks the renderer for nothing more and
// reports nothing more. That includes a marker whose type request is still
// unanswered: the run it may reach is ending, so it is reported as the session
// gone, as when its run ends first (typeClaudeMarkerWhenReady). That request
// was already on its way, so the renderer may still type the line after the
// canvas has been told it was not sent; main only logs that answer.
//
// A RUN is the session's terminal process, not Claude Code's own: a new run of
// the terminal (a restart) never receives a marker held for the one before,
// but a Claude Code started again by hand in the same terminal does, once its
// prompt reads ready and empty, within the bound.
//
// GIVEN BACK TO THE QUEUE. A held marker does not spend its bound here while
// an agent turn runs that the session's canvas marker queue can see (Claude
// Code's hook stream). It is offered back to that queue
// (setClaudeMarkerHoldAgain) once any of these has happened since it was
// handed in:
//  - a line was typed ahead of it (that line starts a turn);
//  - a marker ahead of it was given back (this one, filed after it, follows
//    it to the queue rather than being typed ahead of it; it may have been
//    handed in after the line was typed, before the queue read the turn
//    open);
//  - a turn began: Claude Code's UserPromptSubmit reached the queue
//    (noteClaudeMarkerTurnBegun), for example when the user sends text they
//    had typed at the prompt, or for a line typed just before this marker
//    was handed in.
// The queue takes it only while it reads a turn open. It then waits there,
// in order, for the turn's Stop under the queue's own fallback bound, and is
// handed in again with a bound of its own. The markers behind one given back
// are offered in turn straight away, before any hook event can reach the
// queue, so it still reads the turn open and takes each, in order. A marker
// is offered back only while no type request of its own is unanswered (it is
// handed in again under a new id, so one the renderer may have typed is
// never offered), and only while its run lives. From then on it is the
// queue's. With no hook stream no turn reads open or is reported begun, and
// nothing is given back.
//
// Each marker has one id, the same on every request for it, so a marker the
// renderer typed whose answer came after main stopped waiting is not typed a
// second time. A line the same as one still held for the session, filed on
// the same canvas, is collapsed into it, as the queue collapses an identical
// pending line; the same words filed on another canvas are another marker,
// typed in their turn (two canvases of one session can file the same words).
//
// ITS ENTER (2.1.3-beta.19 section 6.1). The renderer types the line and its
// Enter in one write, but for a tab through the session helper on its
// machine: the holder there hands each write to Claude Code as one read, and
// Claude Code (2.1.332, measured) takes a control character as a key only in
// a read shorter than 64 characters, so a longer line would be typed and not
// sent. For such a tab the Claude Code package hands in its own Enter
// (ClaudeMarkerEnter); every request for the marker then says enterApart, the
// renderer types the line alone, and once it answers typed the chain hands
// the line to that Enter, which types Enter as its own write once the line
// has gone, and only while the run is still the one the line went to. The
// next marker of the session waits for it. When that run ends first (End or
// close, Restart, a quit, Leave running), the line was typed and not sent:
// the canvas is told it was not sent, the session gone (once, as any other
// dropped marker). 2.1.3-beta.25: an SSH Persistent tab
// through the helper (kept until it is ended) that is closed, restarted or
// quit in that gap lets go of its session only once that Enter went, so the
// note is sent; while it waits, the Enter says it still goes (its
// `stillGoes`), clearing the session's markers does not tell the canvas
// about it, and only an Enter that then does not go (the wait's bound
// passed) is told, as the session gone.
//
// The renderer half is one main -> renderer request and one reply, id
// correlated, with a timeout (as canvas-snapshot-broker.ts does): this module
// owns the pending map and the timeout; the IPC layer moves the bytes.

import { randomId } from '../../shared/id'
import { CLAUDE_MARKER_REFUSED } from '../../shared/canvas-marker-line'
import type { CanvasMarkerUndelivered, ClaudeMarkerAnswer, ClaudeMarkerAsk, ClaudeMarkerMode, SubmitNotDeliveredReason } from '../../shared/types'
import { MARKER_FALLBACK_FLUSH_MS } from './canvas-marker-queue'
import { logInfo, logWarn } from '../debug-logger'

/** How often a held marker's prompt is read again. */
export const CLAUDE_MARKER_POLL_MS = 1_000
/** Ready means ready on two reads this far apart: a frame half drawn, or a
 *  question arriving just as the prompt is read, is not taken for it. */
export const CLAUDE_MARKER_SECOND_READ_MS = 300
/** How long one request waits for the renderer's answer (a window that is
 *  reloading or gone answers nothing). No answer is not ready. */
export const CLAUDE_MARKER_ANSWER_MS = 5_000
/** How long one marker is read every CLAUDE_MARKER_POLL_MS while the prompt
 *  does not read ready and empty, from when its turn in the session's chain
 *  begins. After it the marker is still held (2.1.3-beta.31, plan D9: never
 *  dropped), the app's record is told once why, and it is read every
 *  CLAUDE_MARKER_SLOW_POLL_MS. The marker queue's own fallback bound, reused
 *  on purpose: it is also the bound the other provider's marker submit waits
 *  (session-input's submitMarker), so the canvas notice's "for two minutes"
 *  holds for every session. */
export const CLAUDE_MARKER_HOLD_MS = MARKER_FALLBACK_FLUSH_MS
/** 2.1.3-beta.31: how often a marker still held past CLAUDE_MARKER_HOLD_MS
 *  reads its prompt again (plan section 3.4: once a second for the first two
 *  minutes, every ten seconds after). */
export const CLAUDE_MARKER_SLOW_POLL_MS = 10_000

/** One request to the renderer, as the IPC layer sends it. False when there
 *  was no window to send it to. */
type Sender = (ask: ClaudeMarkerAsk) => boolean

/** The canvas wiring's not-delivered report (canvas-marker-delivery.ts). */
type Undelivered = (u: CanvasMarkerUndelivered) => void

/** The canvas marker queue's holdAgain (canvas-marker-delivery.ts): takes a
 *  marker back while the session's turn reads open (true), else takes
 *  nothing (false). */
type HoldAgain = (sessionId: string, line: string, canvasId: string | undefined) => boolean

/** 2.1.3-beta.31 (plan D6): the app's record of the decision a marker tells,
 *  its one door (canvas-marker-delivery.ts installs canvas/decision-inbox.ts
 *  here at boot). Every member names the marker by its session, line and
 *  canvas, as the record keys it. */
export interface ClaudeMarkerDoor {
  /** May it be typed now: `go` (claimed until typed or released), `wait`
   *  (a hook reply that carries it is open, or another claim holds it), or
   *  `done` (it arrived another way, or the record has no such decision). */
  claim(sessionId: string, line: string, canvasId: string | undefined): Promise<'go' | 'wait' | 'done'>
  /** A claimed marker was typed (and its Enter went, for a helper tab). */
  typed(sessionId: string, line: string, canvasId: string | undefined): void
  /** A claimed marker was not typed: it goes back, with why when known. */
  release(sessionId: string, line: string, canvasId: string | undefined, reason?: string): void
  /** It arrived another way (a hook reply, a pull), or left the record. */
  settled(sessionId: string, line: string, canvasId: string | undefined): boolean
  /** Still held past the bound, with why (the tab's notice). */
  late(sessionId: string, line: string, canvasId: string | undefined, reason: string): void
}

interface Pending {
  resolve: (answer: ClaudeMarkerAnswer | null) => void
  timer: ReturnType<typeof setTimeout>
}

let sender: Sender | null = null
let undelivered: Undelivered | null = null
let holdAgain: HoldAgain | null = null
let door: ClaudeMarkerDoor | null = null
const pending = new Map<string, Pending>()

/** Installed by the IPC layer, which owns the window handle. */
export function setClaudeMarkerSender(fn: Sender | null): void {
  sender = fn
}

/** Installed by the canvas wiring at boot (startCanvasMarkerQueue): where a
 *  dropped marker is reported, with the canvas it was filed on. */
export function setClaudeMarkerUndelivered(fn: Undelivered | null): void {
  undelivered = fn
}

/** Installed by the canvas wiring at boot (startCanvasMarkerQueue): where a
 *  held marker is given back while a turn runs (see GIVEN BACK TO THE QUEUE
 *  above). */
export function setClaudeMarkerHoldAgain(fn: HoldAgain | null): void {
  holdAgain = fn
}

/** Installed by the canvas wiring at boot (startCanvasMarkerQueue): the
 *  app's record of each decision, asked before a marker is typed. */
export function setClaudeMarkerDoor(fn: ClaudeMarkerDoor | null): void {
  door = fn
}

/** Ask the renderer to read (probe) or type at the session's Claude Code
 *  prompt, for the marker `markerId`. `enterApart`: the line is typed alone
 *  and main types its Enter (see ITS ENTER above); the request says so only
 *  then. Resolves its answer, or null when there was no window or no answer
 *  in CLAUDE_MARKER_ANSWER_MS. Never rejects. */
export function askClaudePrompt(sessionId: string, mode: ClaudeMarkerMode, line: string, markerId: string, enterApart = false): Promise<ClaudeMarkerAnswer | null> {
  if (!sender) return Promise.resolve(null)
  const requestId = randomId()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(requestId)
      resolve(null)
    }, CLAUDE_MARKER_ANSWER_MS)
    ;(timer as { unref?: () => void }).unref?.()
    pending.set(requestId, { resolve, timer })
    let sent = false
    try { sent = sender?.({ requestId, sessionId, markerId, mode, line, ...(enterApart ? { enterApart: true } : {}) }) === true } catch { sent = false }
    if (!sent) {
      clearTimeout(timer)
      pending.delete(requestId)
      resolve(null)
    }
  })
}

/** Whatever arrived on the answer channel. An unknown, late or malformed
 *  answer is dropped. */
export function resolveClaudeMarkerAnswer(raw: unknown): void {
  if (typeof raw !== 'object' || raw === null) return
  const answer = raw as Partial<ClaudeMarkerAnswer>
  if (typeof answer.requestId !== 'string') return
  const waiting = pending.get(answer.requestId)
  if (!waiting) return
  pending.delete(answer.requestId)
  clearTimeout(waiting.timer)
  const reason = typeof answer.reason === 'string' ? answer.reason.slice(0, 200) : undefined
  // ADR-032: a 'read' answers a placeholder count, a small whole number only.
  const images = typeof answer.images === 'number' && Number.isInteger(answer.images) && answer.images >= 0 && answer.images < 1000 ? answer.images : undefined
  const said = { ...(answer.takes === true ? { takes: true } : {}), ...(answer.draft === true ? { draft: true } : {}), ...(answer.turn === true ? { turn: true } : {}), ...(answer.aboveComposer === true ? { aboveComposer: true } : {}) }
  waiting.resolve({ requestId: answer.requestId, ok: answer.ok === true, ...(reason !== undefined ? { reason } : {}), ...(images !== undefined ? { images } : {}), ...said })
}

export interface ClaudeMarkerTypingDeps {
  /** One request to the renderer (askClaudePrompt in the app). */
  ask: (mode: ClaudeMarkerMode) => Promise<ClaudeMarkerAnswer | null>
  /** Still the run the marker was handed for, and its markers not cleared. */
  live: () => boolean
  sleep: (ms: number) => Promise<void>
  /** The clock the hold bound is read on (Date.now in the app). */
  now?: () => number
  log?: (msg: string) => void
  /** Give the marker back to the canvas marker queue now, if that is right
   *  for it (queueClaudeMarkerLine). True when the queue took it: the hold
   *  then ends, nothing typed. Asked before each read while the run lives
   *  and no type request of this marker is unanswered. */
  giveBack?: () => boolean
  /** 2.1.3-beta.31 (plan D6): the one door. Asked after a ready read and its
   *  second-read wait, before the type request: `go` types, `wait` reads
   *  again, `done` ends the hold as 'delivered'. Absent: `go`. */
  claim?: () => Promise<'go' | 'wait' | 'done'>
  /** A claim that is not followed by a typed line goes back (the type was
   *  refused, the screen changed, the run ended), with why when known. */
  release?: (reason?: string) => void
  /** True once the decision arrived another way: the hold ends as
   *  'delivered', nothing typed. Asked before each read. */
  settled?: () => boolean
  /** Told once, when the prompt has not read ready and empty within
   *  CLAUDE_MARKER_HOLD_MS (plan D9): the marker is still held. */
  late?: () => void
  /** Told once, the first time a probe says a running turn holds the line (#880). */
  waiting?: () => void
}

/** How a marker's hold ended. 2.1.3-beta.31: never for being held long
 *  (plan D9); `delivered`: it arrived another way (a hook reply, a pull). */
export type ClaudeMarkerOutcome = 'typed' | 'gone' | 'refused' | 'given-back' | 'delivered'

/**
 * Type one marker line at Claude Code's ready, empty prompt, holding it until
 * the prompt reads so (see the rule above). Resolves 'typed'; 'gone' when its
 * run ended or its session's markers were cleared first; 'refused' when the
 * renderer refused the request as not well formed; 'given-back' when
 * deps.giveBack took it; 'delivered' when the decision arrived another way
 * (deps.settled, or the door's claim answered `done`). Never for being held
 * long (2.1.3-beta.31, plan D9): past CLAUDE_MARKER_HOLD_MS deps.late is told
 * once and it reads every CLAUDE_MARKER_SLOW_POLL_MS. Never rejects.
 */
export async function typeClaudeMarkerWhenReady(deps: ClaudeMarkerTypingDeps): Promise<ClaudeMarkerOutcome> {
  const ask = async (mode: ClaudeMarkerMode): Promise<ClaudeMarkerAnswer | null> => {
    try { return await deps.ask(mode) } catch { return null }
  }
  const now = (): number => {
    try { return deps.now ? deps.now() : Date.now() } catch { return Date.now() }
  }
  const giveBack = (): boolean => {
    try { return deps.giveBack?.() === true } catch { return false }
  }
  const settled = (): boolean => {
    try { return deps.settled?.() === true } catch { return false }
  }
  const claim = async (): Promise<'go' | 'wait' | 'done'> => {
    if (!deps.claim) return 'go'
    try { return await deps.claim() } catch { return 'wait' }
  }
  // A claim this hold took and has not yet settled: given back (release) when
  // the line was not typed, kept while a type request is unanswered.
  let claimed = false
  const release = (reason?: string): void => {
    if (!claimed) return
    claimed = false
    try { deps.release?.(reason) } catch { /* the record's own */ }
  }
  const holdUntil = now() + CLAUDE_MARKER_HOLD_MS
  let toldLate = false
  let lastReason: string | undefined
  let waiting = deps.waiting
  // A type request that got no answer may still have been typed (its answer
  // late). It is never told late until a probe answers, because a probe for
  // a marker the renderer typed reads as typed: the notice never reports a
  // line that may have been typed. A run that ends first still ends the hold
  // as 'gone', reported as the session gone, even though the renderer may
  // have typed the line into that run meanwhile: the run it reached is over.
  // Nor is the marker given back until a probe answers.
  let typeUnanswered = false
  for (;;) {
    if (!deps.live()) { release('session-gone'); return 'gone' }
    if (!typeUnanswered && settled()) { release(); return 'delivered' }
    if (!typeUnanswered && giveBack()) return 'given-back'
    const probe = await ask('probe')
    if (!deps.live()) { release('session-gone'); return 'gone' }
    if (probe?.ok === true) {
      // With a type request unanswered, the claim it took is still held, and
      // the request goes again under it (the renderer types a marker id once).
      // The type request below decides typeUnanswered for this pass.
      await deps.sleep(CLAUDE_MARKER_SECOND_READ_MS)
      if (!deps.live()) { release('session-gone'); return 'gone' }
      const may = claimed ? 'go' : await claim()
      if (may === 'done') return 'delivered'
      if (may === 'go') {
        claimed = true
        if (!deps.live()) { release('session-gone'); return 'gone' }
        const typed = await ask('type')
        if (typed?.ok === true) { claimed = false; return 'typed' }
        if (typed?.reason === CLAUDE_MARKER_REFUSED) { release('refused-text'); return 'refused' }
        typeUnanswered = typed === null
        // Not typed (the screen changed at the type): it goes back now. One
        // unanswered keeps its claim until a probe answers.
        if (!typeUnanswered) release()
        lastReason = typed?.reason ?? 'no answer'
      } else {
        lastReason = 'claimed elsewhere'
      }
    } else {
      if (probe?.reason === CLAUDE_MARKER_REFUSED) { release('refused-text'); return 'refused' }
      if (probe !== null) {
        typeUnanswered = false
        release()
      }
      if (probe?.turn === true) {
        try { waiting?.() } catch { /* the caller's own */ }
        waiting = undefined
      }
      const reason = probe?.reason ?? 'no answer'
      // One line each time the reason changes, not one a second.
      if (reason !== lastReason) {
        try { deps.log?.(`held: ${reason}`) } catch { /* a log line never breaks the rule */ }
      }
      lastReason = reason
    }
    const late = now() >= holdUntil
    if (late && !typeUnanswered && !toldLate) {
      toldLate = true
      try { deps.late?.() } catch { /* the record's own */ }
    }
    await deps.sleep(late ? CLAUDE_MARKER_SLOW_POLL_MS : CLAUDE_MARKER_POLL_MS)
  }
}

/** One marker still held for a session: its line, the canvas it was filed on,
 *  the not-delivered report installed when it was handed in, and whether that
 *  report has been told about it already (forgetClaudeMarkers tells it at
 *  once; its run then reports nothing more). */
interface HeldMarker {
  line: string
  canvasId: string | undefined
  tell: Undelivered | null
  told: boolean
  /** 2.1.3-beta.25: while its line is typed and its Enter not yet, whether
   *  that Enter still goes although its run is ending (ClaudeMarkerEnter's
   *  stillGoes). */
  enterGoes?: () => boolean
}

/** Per session: the markers in flight, one at a time, in the order handed in;
 *  the markers still held (not yet typed or dropped), in the order handed in,
 *  each keyed by its line and the canvas it was filed on (heldKey); how many
 *  markers have been typed; how many have been given back to the queue; how
 *  many turns the queue has seen begin; and a generation that clearing the
 *  session's markers moves on. `entering` is the marker whose line is typed
 *  and whose Enter (a helper tab's, see ITS ENTER above) is not yet: it has
 *  left `held`, and forgetClaudeMarkers tells it first. */
interface SessionChain {
  generation: number
  chain: Promise<unknown>
  held: Map<string, HeldMarker>
  entering: HeldMarker | null
  typed: number
  givenBack: number
  turnsBegun: number
}

const chains = new Map<string, SessionChain>()

/** A held marker's key: its line and the canvas it was filed on (none when
 *  the caller named none), as the queue keys its own collapse. */
const heldKey = (line: string, canvasId: string | undefined): string => JSON.stringify([line, canvasId ?? null])

const sleep = (ms: number): Promise<void> => new Promise((resolve) => {
  const t = setTimeout(resolve, Math.max(0, ms))
  ;(t as { unref?: () => void }).unref?.()
})

type Dropped = Exclude<ClaudeMarkerOutcome, 'typed' | 'given-back' | 'delivered'>

/** What the canvas is told about a marker that ended untyped, in the
 *  not-delivered reasons it already shows (its notice's words for each). */
const DROP_REASON: Record<Dropped, SubmitNotDeliveredReason> = {
  gone: 'session-gone',
  refused: 'refused-text',
}

/** The log line's words for each. */
const DROP_WORDS: Record<Dropped, string> = {
  gone: 'the session ended or its markers were cleared',
  refused: 'the renderer refused it as not well formed',
}

/** 2.1.3-beta.31 (plan D9): what the app's record is told, once, about a
 *  marker still held past CLAUDE_MARKER_HOLD_MS: the prompt has not read
 *  ready and empty. It is still held, and typed when it does; 2.1.3-beta.37:
 *  never reported as not sent (see the header). */
const LATE_REASON: SubmitNotDeliveredReason = 'busy-timeout'

/** 2.1.3-beta.31 (plan D14): a run screen's own reading of the prompt, for a
 *  tab whose holder's screen it reads (run-screen.ts): a probe reads it, a
 *  type reads it again and types the line when it still reads ready and
 *  empty. Each answers as the renderer does (ok, or why not). */
export interface ClaudeMarkerReader {
  probe(): Promise<ClaudeMarkerAnswer | null>
  type(): Promise<ClaudeMarkerAnswer | null>
}

/** Tell the canvas a marker it filed was not sent. A marker with no canvas
 *  named (only direct callers; canvas:agentMarker always names one) tells no
 *  canvas, as the other provider's not-delivered path does. */
function reportDropped(tell: Undelivered | null, sessionId: string, canvasId: string | undefined, line: string, reason: SubmitNotDeliveredReason): void {
  if (!canvasId) {
    logWarn(`[canvas-marker] ${sessionId}: no canvas was named for the dropped marker, so no canvas is told`)
    return
  }
  if (!tell) {
    logWarn(`[canvas-marker] ${sessionId}: no canvas wiring to tell about the dropped marker`)
    return
  }
  try { tell({ sessionId, canvasId, line, reason }) } catch { /* the window is gone */ }
}

/** 2.1.3-beta.19 section 6.1: a marker's Enter as its own write, for a tab
 *  through the session helper on its machine (see ITS ENTER above), handed
 *  the line the renderer has just typed alone. It types Enter once that line
 *  has gone, and only while the run is still the one the line went to.
 *  Resolves true when the Enter was typed, false when the run had ended.
 *  2.1.3-beta.25: `stillGoes`, when given, is true while
 *  that Enter still goes although its run is ending (an SSH Persistent tab
 *  through the helper lets go of its session only once it went). */
export type ClaudeMarkerEnter = ((typedLine: string) => Promise<boolean>) & { readonly stillGoes?: () => boolean }

/**
 * Hand one marker line to the session's chain: typed at Claude Code's ready,
 * empty prompt after every marker handed in before it (the queue's order is
 * kept). `runLive` says whether the run the marker was handed for is still
 * the session's terminal process. `canvasId` is the canvas the marker was
 * filed on, when the caller named one. `enter`, when given, types the
 * marker's Enter as its own write after the renderer typed the line alone
 * (see ITS ENTER above); the next marker of the session waits for it. Without
 * it the renderer types the line and its Enter in one write, as before. A
 * line the same as one still held for
 * the session and filed on the same canvas is collapsed into it; the same
 * line about another canvas is held and typed as its own marker. A marker
 * dropped untyped (see the rule above) is reported once, with its canvas, to
 * the not-delivered report installed when it was handed in. A marker behind a
 * line typed since it was handed in, or behind a marker given back since
 * then, or held when a turn began since then, is given back to the queue
 * while a turn reads open (see GIVEN BACK TO THE QUEUE above), through the
 * holdAgain installed when it was handed in. Returns at once. Its one caller
 * is the Claude Code package's run screen (its marker member,
 * providers/claude/run-screen.ts, since 2.1.3-beta.18 section 4), which the
 * session input module's submitMarker asks for a Claude Code session only.
 */
export function queueClaudeMarkerLine(sessionId: string, line: string, runLive: () => boolean, canvasId?: string, enter?: ClaudeMarkerEnter, reader?: ClaudeMarkerReader, waiting?: (over?: boolean) => void): void {
  let entry = chains.get(sessionId)
  if (!entry) {
    entry = { generation: 0, chain: Promise.resolve(), held: new Map(), entering: null, typed: 0, givenBack: 0, turnsBegun: 0 }
    chains.set(sessionId, entry)
  }
  const mine = entry
  const key = heldKey(line, canvasId)
  if (mine.held.has(key)) {
    logInfo(`[canvas-marker] ${sessionId}: a marker the same as one still held for Claude Code, for the same canvas, was collapsed into it`)
    return
  }
  const tell = undelivered
  const record: HeldMarker = { line, canvasId, tell, told: false }
  mine.held.set(key, record)
  const generation = mine.generation
  const markerId = randomId()
  const back = holdAgain
  const theDoor = door
  const typedBefore = mine.typed
  const givenBackBefore = mine.givenBack
  const turnsBegunBefore = mine.turnsBegun
  const live = (): boolean => {
    if (chains.get(sessionId) !== mine || mine.generation !== generation) return false
    try { return runLive() } catch { return false }
  }
  // Offered back only once, since it was handed in, a marker ahead of it was
  // typed (its turn runs) or given back (it waits in the queue, and this one
  // follows it there), or a turn began (it runs while this one waits); the
  // queue takes it only while a turn reads open. Only the marker at the head
  // of the chain is typed or given back, so those two counts move, after this
  // one was handed in, only for a marker ahead of it; the turns count moves
  // for every turn the queue sees begin in the session.
  const giveBack = (): boolean => back !== null
    && (mine.typed !== typedBefore || mine.givenBack !== givenBackBefore || mine.turnsBegun !== turnsBegunBefore)
    && live() && back(sessionId, line, canvasId) === true
  // Fix round 1 (review MINOR): the record was told it is still held past
  // the bound. Its typing later is the record's change (typed, its reason
  // cleared), which onDecisionInboxChanged tells the tab and the canvas; the
  // log says so here.
  let toldLate = false
  const run = async (): Promise<void> => {
    let result: ClaudeMarkerOutcome = 'gone'
    try {
      result = await typeClaudeMarkerWhenReady({
        ask: (mode) => reader
          ? (mode === 'type' ? reader.type() : reader.probe())
          : askClaudePrompt(sessionId, mode, line, markerId, enter !== undefined),
        live,
        sleep,
        now: () => Date.now(),
        log: (msg) => logInfo(`[canvas-marker] ${sessionId}: a marker for Claude Code is ${msg}`),
        giveBack,
        ...(waiting ? { waiting } : {}),
        ...(theDoor
          ? {
              claim: () => theDoor.claim(sessionId, line, canvasId),
              release: (reason?: string) => theDoor.release(sessionId, line, canvasId, reason),
              settled: () => theDoor.settled(sessionId, line, canvasId),
            }
          : {}),
        late: () => {
          toldLate = true
          logWarn(`[canvas-marker] ${sessionId}: a marker for Claude Code is still held: its prompt did not read ready and empty within ${CLAUDE_MARKER_HOLD_MS} ms; it is typed when it does`)
          // 2.1.3-beta.37: the record says it waits, and why; it is not
          // reported as not sent (reportDropped), which told the canvas the
          // agent did not get it and to type it in by hand.
          try { theDoor?.late(sessionId, line, canvasId, LATE_REASON) } catch { /* the record's own */ }
        },
      })
    } finally {
      mine.held.delete(key)
      // Typed or dropped: the tab no longer says that it waits. One back in the queue still does.
      waiting?.(result !== 'given-back')
    }
    if (result === 'typed') {
      mine.typed++
      logInfo(`[canvas-marker] ${sessionId}: a marker was typed at Claude Code's ready prompt${record.told ? ' as its session\'s markers were cleared (it was already reported as not sent, the session gone)' : ''}`)
      if (enter) {
        let entered = false
        // Its held entry went in the finally above: while its Enter waits,
        // forgetClaudeMarkers finds it here, and tells it before the markers
        // filed after it.
        mine.entering = record
        if (enter.stillGoes) record.enterGoes = enter.stillGoes
        try { entered = await enter(line) } catch { entered = false }
        record.enterGoes = undefined
        if (mine.entering === record) mine.entering = null
        if (!entered) {
          logWarn(`[canvas-marker] ${sessionId}: a marker's line was typed alone, and its Enter was not: the run it went to ended first`)
          // The line was typed and not sent: the decision goes back to the
          // app's record, which keeps it.
          try { theDoor?.release(sessionId, line, canvasId, 'session-gone') } catch { /* the record's own */ }
          // Told here only when forgetClaudeMarkers has not told it already
          // (the run ended without its markers being cleared).
          if (!record.told) { record.told = true; reportDropped(tell, sessionId, canvasId, line, DROP_REASON.gone) }
          return
        }
      }
      try { theDoor?.typed(sessionId, line, canvasId) } catch { /* the record's own */ }
      if (toldLate) logInfo(`[canvas-marker] ${sessionId}: a marker the decision record was told is still held was typed after all; the record says so`)
      return
    }
    if (result === 'delivered') {
      logInfo(`[canvas-marker] ${sessionId}: a held marker was not typed: its decision reached the agent another way (a hook's reply, or a pull)${toldLate ? '; the decision record was told it is still held, and says it arrived' : ''}`)
      return
    }
    if (result === 'given-back') {
      mine.givenBack++
      logInfo(`[canvas-marker] ${sessionId}: a held marker was given back and waits in the queue for the turn to end (one ahead of it was typed or given back, or a turn began)`)
      return
    }
    // Reported once, when the session's markers were cleared: never twice.
    if (record.told) return
    logWarn(`[canvas-marker] ${sessionId}: a held marker was dropped, untyped: ${DROP_WORDS[result]}`)
    reportDropped(tell, sessionId, canvasId, line, DROP_REASON[result])
  }
  const next = mine.chain.then(run, run)
  mine.chain = next.catch(() => undefined)
}

/** A turn began in the session: Claude Code's UserPromptSubmit reached the
 *  canvas marker queue (the canvas wiring calls this right after the queue
 *  has read it). Every marker held for the session now is offered back to
 *  the queue before its next read (one further down the chain, before its
 *  first), unless a type request of its own is unanswered, so it waits for
 *  that turn's Stop there rather than spending its bound at the prompt (see
 *  GIVEN BACK TO THE QUEUE above). A marker handed in after this call is not
 *  offered for it. A session with no marker handed in is left as it is. */
export function noteClaudeMarkerTurnBegun(sessionId: string): void {
  const entry = chains.get(sessionId)
  if (entry) entry.turnsBegun++
}

/** The session's run ended, or its markers were cleared: every marker still
 *  held for it, the one whose line is typed and whose Enter is not yet (a
 *  helper tab's) first, is reported as not sent (the session gone) at once,
 *  in the order handed in, and then stops at its next check, asking the renderer
 *  for nothing more and reporting nothing more (a type request already sent
 *  may still be answered, even typed: see the header). Synchronous, so the
 *  caller (forgetCanvasMarkers) can tell these before the markers its queue
 *  holds, which were filed after them. Idempotent: the session's chain is
 *  removed here, so a second call finds nothing. 2.1.3-beta.25:
 *  the one waiting for its Enter is not told while that
 *  Enter still goes (an SSH Persistent tab through the helper lets go of its
 *  session only once it went): it was sent, or its Enter's own answer tells
 *  it. */
export function forgetClaudeMarkers(sessionId: string): void {
  const entry = chains.get(sessionId)
  if (!entry) return
  entry.generation++
  chains.delete(sessionId)
  // The marker waiting for its Enter (a helper tab's) was filed before every
  // marker still held, so it is told first: the canvas hears them in the
  // order filed. The loop marks it told, so its Enter branch never tells it
  // twice. One whose Enter still goes is left to that Enter.
  const entering = entry.entering && !entry.entering.told ? entry.entering : null
  const goes = entering?.enterGoes?.() === true
  if (goes) logInfo(`[canvas-marker] ${sessionId}: a marker's line is typed and its Enter still goes: its tab lets go of the session only once it went`)
  const still = [...(entering && !goes ? [entering] : []), ...entry.held.values()]
  if (still.length === 0) return
  // The first may be the one whose line was typed and whose Enter was not:
  // the log says so.
  const typedFirst = still[0] !== undefined && still[0] === entry.entering
  logWarn(`[canvas-marker] ${sessionId}: ${still.length} marker(s) for Claude Code dropped, not sent${typedFirst ? ' (the first typed, its Enter not)' : ', untyped'}: ${DROP_WORDS.gone}`)
  for (const marker of still) {
    // Marked before it is told, so nothing the report does can tell it twice.
    marker.told = true
    reportDropped(marker.tell, sessionId, marker.canvasId, marker.line, DROP_REASON.gone)
  }
}

/** Test seam. */
export function _resetClaudeMarkerTypingForTest(): void {
  for (const waiting of pending.values()) clearTimeout(waiting.timer)
  pending.clear()
  for (const entry of chains.values()) entry.generation++
  chains.clear()
  sender = null
  undelivered = null
  holdAgain = null
  door = null
}

/** beta.34 S2.1.2: whether `sessionId` has a typing
 *  chain (chains), for the teardown ledger only
 *  (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function markerChainHeldForTest(sessionId: string): boolean {
  return chains.has(sessionId)
}
