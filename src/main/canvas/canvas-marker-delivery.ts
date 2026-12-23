// The live wiring for the canvas marker queue (#580).
//
// Kept apart from `canvas-marker-queue.ts` on purpose: the queue is the RULE
// (pure, no Electron, no PTY, unit-testable flat) and this is the singleton
// around it.
//
// Nothing heavy is imported HERE either, and that is deliberate rather than
// tidy: the IPC handler that calls `deliverCanvasMarker` lives in
// canvas-handlers.ts, and a static import of pty-manager (or the hooks gateway)
// from there drags `electron.app` into every canvas handler test that mocks
// Electron minimally. So both ends are INJECTED at boot from src/main/index.ts,
// where those modules already live.
//
// WP2 PR 4, P4.1: a Codex session's markers go through the submit primitive
// (src/main/providers/codex/composer-submit.ts), whose answer comes later and
// may be "not delivered" (no ready prompt within the queue's own bound, a
// prompt on screen, a write never drawn). The wiring's `write` may therefore
// answer with a promise of that result, and a marker that was not delivered
// is handed to `onUndelivered` with the canvas it was filed on, so the canvas
// can show it on the review it belongs to (2.1.3-beta.37: except a busy or
// question-on-screen answer while its session lives, in a session whose main
// agent's hook events have been heard, which waits for the next Stop and is
// told only to the record: WAITS_FOR_NEXT_STOP and `heard`; in a session that
// has sent none, no Stop comes, so it is told to its canvas and the record
// says nothing sends it again). A Claude Code session's write
// answers nothing at once (or, with no run to type into, not delivered, the
// session gone): it hands the line to canvas/claude-marker-typing.ts, which
// holds it and types it only at Claude Code's ready, empty prompt, and which
// hands a marker it drops untyped (its run ended, or refused) to the same
// `onUndelivered` itself, installed below at boot; one still held after its
// bound is not dropped, and is not reported (2.1.3-beta.37: the record says
// it waits). A
// Claude Code marker is given back to the queue when, since it was handed on,
// a marker ahead of it was typed or given back, or a turn began (Claude
// Code's UserPromptSubmit, which the hook stream below passes on to
// claude-marker-typing.ts after the queue has read it), and a turn reads
// open. It goes through the queue's holdAgain, also installed below, and is
// handed on again at that turn's Stop or the queue's fallback. So a Claude
// Code marker handed on by the queue is typed, told to its canvas, or held by
// the queue again.
//
// When a session ends or restarts (forgetCanvasMarkers), a marker still held
// for it is told to `onUndelivered` as well (the session gone), once: first
// each Claude Code marker held at its prompt, at once and in the order handed
// in, then each marker the queue holds, held again or not, for any assistant,
// in order. That is the order they were filed in. Main writes none of them
// after that, and asks the renderer to type none of them. The exception is a
// Claude Code marker whose type request was already sent (at most one per
// session, the one at the head of its chain): the renderer may still type it.
// Its canvas is told it was not sent all the same, and main logs the late
// answer (claude-marker-typing.ts). 2.1.3-beta.25: a
// Claude Code marker whose line is typed in an SSH Persistent tab through the
// session helper, and whose Enter still goes as that tab lets go of its
// session, is not told then: it is sent, or told once its Enter did not go.
// A marker whose write is on its way then (a Codex session's, waiting for
// Codex's prompt) is told by its own late answer, which comes within one read
// of the session's end: not delivered, or failed, is told once, as the session
// gone; delivered tells nothing, because the note arrived. Nothing is said for
// it at the end itself, so "not sent" is never shown for a note that was sent.
//
// 2.1.3-beta.31 (plan section 3.4, D6, D9): every
// decision filed here goes first into the app's record of it
// (decision-inbox.ts), which is its one door: the typing chain claims a
// Claude Code marker there before it types it, the composer door of a
// provider that reads no hook reply claims it before it writes it (fix round
// 1), and a decision a hook reply carried is never typed. A decision is never
// dropped: a marker whose write answered not delivered (the composer door),
// and one the queue's cap pushed out (fix round 1), is written again at the
// session's next Stop, unless the record has it delivered by then
// (2.1.3-beta.37: a "not now" answer only in a session whose main agent's hook
// events have been heard; with none heard there is no Stop; and not one whose
// notice hands the line to the user, not drawn or too tall, HANDED_TO_USER, nor
// a question that came up after the line was typed, which is told as not drawn:
// TYPED_BEFORE_THE_PROMPT. The record keeps each, with Send again, and
// canvas_inbox lists it).
//
// The teardown invariant stands with the record live (fix round 1, review
// BLOCKER 2; sessions/launch-bindings.ts, adversarial review 2026-09-01,
// HIGH): a decision still undelivered when its session ends is kept in the
// record, ENDED, and is never handed to the next run on its own, not at its
// SessionStart nor at any later event. It comes back only by the word of the
// conversation it was filed in (the holder of a take-over of the session kept
// running that still lists it, fix round 2: that list only;
// onDecisionsResumed) or by the user's Send again (sendDecisionAgain); Copy is
// the canvas's.
//
// Not every marker that does not reach the agent reaches a canvas. These are
// dropped from the queue with a log line only, and no canvas is told (the
// record keeps each one, with its reason):
//  - the markers the queue drops, the oldest first, when more than
//    MARKER_QUEUE_MAX wait (fix round 1: written again at the next Stop);
//  - a marker filed with no canvas named (only direct callers;
//    canvas:agentMarker always names one), wherever it is dropped.

import { CanvasMarkerQueue, MARKER_QUEUE_MAX, type HookEventFrom } from './canvas-marker-queue'
import { forgetClaudeMarkers, noteClaudeMarkerTurnBegun, setClaudeMarkerDoor, setClaudeMarkerHoldAgain, setClaudeMarkerUndelivered, type ClaudeMarkerDoor } from './claude-marker-typing'
import { decisionInbox, decisionKeyOf, isDelivered, onDecisionsResumed, type DecisionRef } from './decision-inbox'
import { logInfo, logWarn } from '../debug-logger'
import type { CanvasMarkerUndelivered, SubmitNotDeliveredReason, SubmitTextResult } from '../../shared/types'
import { BUSY_TURN_END_REASON, NO_TURN_EVENTS_REASON, QUESTION_TURN_END_REASON } from '../../shared/canvas-decision-notice'

export interface CanvasMarkerWiring {
  /** Deliver one line to the session's agent (main appends the submit key).
   *  A Codex session's write answers later, with whether it was delivered.
   *  `canvasId` is the canvas the marker was filed on, when one was named. */
  write: (sessionId: string, line: string, canvasId?: string) => void | Promise<SubmitTextResult>
  /**
   * Subscribe to Claude Code's own hook stream — the turn boundary. Optional:
   * with hooks disabled there is no boundary to observe, no turn ever reads as
   * open, and every marker is handed on immediately (for Claude Code, still
   * typed only at its ready, empty prompt; claude-marker-typing.ts). Without
   * it the feature loses the turn boundary, not the report: a marker that
   * then ends untyped (its run ended, or it was refused) is still told to its
   * canvas as not sent (onUndelivered); one still held past its bound is not,
   * the record says it waits (2.1.3-beta.37). `from` carries the event's
   * agent id and tool name, so
   * the queue can tell the main agent's turn from its agents' tool calls
   * (canvas-marker-queue.ts noteHookEvent).
   */
  subscribe?: (cb: (sessionId: string, event: string, from?: HookEventFrom) => void) => void
  /** P4.1: a marker that did not reach the agent, with the canvas it was
   *  filed on: one the submit primitive did not deliver (not one answered
   *  busy-timeout or prompt-on-screen while its session lives, in a session
   *  whose main agent's hook events have been heard: it is written again at
   *  the next Stop, and the record says it waits, 2.1.3-beta.37), a
   *  Claude Code marker claude-marker-typing.ts dropped untyped (its run
   *  ended, its session's markers cleared, or refused; never one still held
   *  past its bound, 2.1.3-beta.37) or that
   *  had no run to go to, one the queue still held when its session ended
   *  or restarted, or one whose write was on its way then and answered not
   *  delivered, or failed. Never called for a delivered or typed one, except
   *  a Claude Code marker whose type request was already sent when its session's
   *  markers were cleared: it is told at the clear and may still be typed
   *  (see the header). */
  onUndelivered?: (u: CanvasMarkerUndelivered) => void
  /** #880: a marker to be written again at the session's next Stop, so its tab says it waits. */
  onWaiting?: (sessionId: string, line: string, canvasId: string) => void
  /** #880: a marker that will not be written and that no canvas is told of (the agent pulled it, or its session ended
   *  while it waited for a Stop): its tab takes the waiting word away. */
  onOver?: (sessionId: string, line: string, canvasId: string) => void
  /**
   * 2.1.3-beta.37 (recheck round 4): whether the app holds a run for the
   * session now (its PTY). Optional. Given, a main-agent hook event counts as
   * the session being heard only while a run is held, so a late event of a
   * run that has ended cannot make the next run of the same tab id count as
   * heard before it has sent anything (a not-now answer would then wait for a
   * Stop that never comes). Absent, every session counts as live.
   */
  live?: (sessionId: string) => boolean
}

let queue: CanvasMarkerQueue | null = null

/** The wiring's onOver, for a marker's end that neither the queue nor the typing chain says. */
let overHeard: CanvasMarkerWiring['onOver']

function sayOver(sessionId: string, line: string, canvasId: string | undefined): void {
  if (!canvasId) return
  try { overHeard?.(sessionId, line, canvasId) } catch { /* the window is gone */ }
}

/** 2.1.3-beta.31 (plan D9): per session, the markers whose write answered
 *  not delivered while the session lived (the other provider's composer
 *  door), and (fix round 1) the markers the queue's cap pushed out, written
 *  again at its next Stop, in order, unless the record has them delivered
 *  or ended by then. Never more than MARKER_QUEUE_MAX; the same line about
 *  the same canvas once. */
const again = new Map<string, Array<{ line: string; canvasId?: string }>>()

/** 2.1.3-beta.37: the answers that only mean "not now" (the session was busy,
 *  or a question was on screen), each with the record's reason for it while it
 *  waits. A marker with one of them, while its session lives, in a session
 *  whose main agent's hook events have been heard (`heard`), is written again
 *  at the next Stop and is not reported to its canvas as not sent. Recheck
 *  round 4: the record keeps its OWN reason (busy-turn-end, question-turn-end),
 *  never busy-timeout or prompt-on-screen, whose words promise the line goes in
 *  as soon as the prompt reads ready: the composer door reads the user's own
 *  draft in the input box as "busy", and then only the next turn's end, or
 *  Send again, writes it. The others (a line too tall for the prompt, text the
 *  prompt cannot take, a line that may still be in the prompt) will not clear
 *  by waiting, or say what to do, so they are told as before. */
const WAITS_FOR_NEXT_STOP: ReadonlyMap<SubmitNotDeliveredReason, string> = new Map<SubmitNotDeliveredReason, string>([
  ['busy-timeout', BUSY_TURN_END_REASON],
  ['prompt-on-screen', QUESTION_TURN_END_REASON],
])

/** 2.1.3-beta.37 (recheck MINOR; exactly once wins): the answers whose notice
 *  hands the line to the user (not drawn: send it or clear it in the session;
 *  too tall: type it in yourself). Such a marker is not written again at the
 *  next Stop: the user's copy and the Stop's write both reached the agent (a
 *  too-tall line fits once the pane is taller). Send again and canvas_inbox
 *  remain. Text the prompt cannot take is still written again: that write
 *  fails the same way every time. */
const HANDED_TO_USER: ReadonlySet<SubmitNotDeliveredReason> = new Set<SubmitNotDeliveredReason>(['not-drawn', 'too-tall'])

/** 2.1.3-beta.37 (recheck round 5, MINOR; exactly once wins): the reason a
 *  "not now" answer is kept and told under when the composer door says the line
 *  was already written (`typed`): a question came up as it was typed, before it
 *  was confirmed or before the take-back, and nothing was taken back, so the
 *  line may still be in the input box. It is the user's then, as a line that
 *  was not drawn is (HANDED_TO_USER): the same reason and words, and not
 *  written again at the next Stop, where it would reach the agent twice once
 *  the user submits the copy in the box. */
const TYPED_BEFORE_THE_PROMPT: SubmitNotDeliveredReason = 'not-drawn'

/** 2.1.3-beta.37 (recheck MAJOR): the sessions whose main agent's hook events
 *  have been heard since their run began here (the subscribe callback), so a
 *  main-agent Stop will come to write a marker again. A session that has sent
 *  none (the app's Hooks gateway off, or its assistant's hooks not trusted for
 *  the account) gets no Stop: a "not now" answer there is told to its canvas,
 *  is not written again, and the record says so (NO_TURN_EVENTS_REASON).
 *  Cleared with the session's other stores (forgetCanvasMarkers). Added to
 *  only while the app holds a run for the session (CanvasMarkerWiring.live),
 *  so a late event of an ended run does not make the next run heard. */
const heard = new Set<string>()

function writeAgainLater(sessionId: string, line: string, canvasId: string | undefined): void {
  const list = again.get(sessionId) ?? []
  if (list.some((m) => m.line === line && m.canvasId === canvasId)) return
  if (list.length >= MARKER_QUEUE_MAX) {
    logWarn(`[canvas-marker] ${sessionId}: ${MARKER_QUEUE_MAX} markers already wait for its next Stop; this one stays in the decision record only`)
    return
  }
  list.push({ line, ...(canvasId !== undefined ? { canvasId } : {}) })
  again.set(sessionId, list)
}

/** The record's key for a marker the queue or the chain carries (fix round
 *  1, review NIT: the key the record filed it under, never the line read
 *  again; decisionKeyOf before boot). */
const keyFor = (sessionId: string, line: string, canvasId: string | undefined): string =>
  decisionInbox()?.keyOf(sessionId, line, canvasId) ?? decisionKeyOf(canvasId, line)

/** 2.1.3-beta.31 (plan D6): the app's record as the typing chain's door. */
const recordDoor: ClaudeMarkerDoor = {
  claim: async (sessionId, line, canvasId) => decisionInbox()?.claim(sessionId, keyFor(sessionId, line, canvasId)) ?? 'go',
  typed: (sessionId, line, canvasId) => decisionInbox()?.delivered(sessionId, keyFor(sessionId, line, canvasId), 'typed'),
  release: (sessionId, line, canvasId, reason) => decisionInbox()?.release(sessionId, keyFor(sessionId, line, canvasId), reason),
  settled: (sessionId, line, canvasId) => {
    const inbox = decisionInbox()
    return inbox !== null && inbox.settled(sessionId, keyFor(sessionId, line, canvasId))
  },
  late: (sessionId, line, canvasId, reason) => decisionInbox()?.setReason(sessionId, keyFor(sessionId, line, canvasId), reason),
}

/** Fix round 1: every decision of the session the record keeps, undelivered
 *  and not ENDED, handed to the typing again, after a take-over of the
 *  session kept running brought its ended ones back (onDecisionsResumed).
 *  Never at a SessionStart (see the header). The queue and the typing chain
 *  each fold a line they hold already into the one they hold, and the
 *  record's claim keeps any one from being delivered twice. */
function handAgain(sessionId: string): number {
  const inbox = decisionInbox()
  if (!inbox || !queue) return 0
  let n = 0
  for (const item of inbox.list(sessionId)) {
    if (isDelivered(item.state) || item.ended) continue
    queue.deliver(sessionId, item.line, item.canvasId)
    n++
  }
  return n
}

/** Whether the record has a marker delivered, or ENDED: then it is not
 *  written again at a Stop. A marker the record does not have (before boot,
 *  a direct caller's) goes as before. */
function noLongerOwed(sessionId: string, line: string, canvasId: string | undefined): boolean {
  const inbox = decisionInbox()
  const item = inbox?.get(sessionId, keyFor(sessionId, line, canvasId))
  return item !== undefined && (isDelivered(item.state) || item.ended === true)
}

let stopResumed: (() => void) | null = null

/** The marker writes still awaiting an answer, per session. The canvas a
 *  marker was filed on travels with its own write (ADR-009 round 1: never
 *  looked up by the line, which two canvases of one session can share); this
 *  only says the session has not ended since. A late answer for a session
 *  that ended says so itself: see writeThrough. Each entry goes with its
 *  answer. */
const awaiting = new Map<string, Set<object>>()

/**
 * The queue's write: the wiring's, with a later answer followed up. Fix round
 * 1 (review MINOR): the composer door of a provider whose CLI reads no hook
 * reply writes as soon as it is handed a line, so it takes the record's
 * claim first (claimHere): a marker delivered already, or one whose write is
 * on its way (Send again, a Stop's write again, a filing behind it), is not
 * written again. The claim is settled by the write's answer. A Claude Code
 * marker's write hands the line to the typing chain, which claims at the
 * prompt.
 */
function writeThrough(wiring: CanvasMarkerWiring, sessionId: string, line: string, canvasId: string | undefined): void {
  const inbox = decisionInbox()
  const key = keyFor(sessionId, line, canvasId)
  const door = inbox !== null && inbox.get(sessionId, key) !== undefined && inbox.routeOf(sessionId).why === 'composer' ? inbox : null
  if (door) {
    const may = door.claimHere(sessionId, key)
    if (may !== 'go') {
      logInfo(`[canvas-marker] ${sessionId}: a marker is not written again: ${may === 'done' ? 'it was delivered' : 'a write of it is on its way, or it waits for the user (its session ended)'}`)
      // #880: one delivered already waits no longer. A write on its way says its own end.
      if (may === 'done') sayOver(sessionId, line, canvasId)
      return
    }
  }
  let answer: void | Promise<SubmitTextResult>
  try {
    answer = wiring.write(sessionId, line, canvasId)
  } catch (err) {
    door?.release(sessionId, key)
    throw err
  }
  if (!answer || typeof (answer as Promise<SubmitTextResult>).then !== 'function') {
    door?.release(sessionId, key)
    return
  }
  const token = {}
  let tokens = awaiting.get(sessionId)
  if (!tokens) {
    tokens = new Set()
    awaiting.set(sessionId, tokens)
  }
  tokens.add(token)
  const settle = (): boolean => {
    const current = awaiting.get(sessionId)
    const held = !!current?.delete(token)
    if (current && current.size === 0) awaiting.delete(sessionId)
    return held
  }
  // A promise that fails is read as the answer the Codex door gives for an error of its own, so one road tells it: a
  // forgotten note's canvas, and a live session's canvas and record.
  void (answer as Promise<SubmitTextResult>).catch((): SubmitTextResult => ({ delivered: false, reason: 'session-gone' })).then(
    (result) => {
      const stillHeld = settle()
      if (!result || result.delivered !== false) {
        // 2.1.3-beta.31: delivered through its composer door.
        try {
          if (result) decisionInbox()?.delivered(sessionId, key, 'typed')
          else door?.release(sessionId, key)
        } catch { /* the record's own */ }
        return
      }
      // 2.1.3-beta.31 (plan D9): never dropped. While its session lives it is
      // written again at its next Stop; the record keeps it with the reason.
      // 2.1.3-beta.37 (recheck MAJOR): a "not now" answer waits for that Stop
      // only in a session whose main agent's hook events have been heard. In
      // one that has sent none no Stop comes: it is not written again (one
      // typed by hand would otherwise reach the agent twice once a Stop did
      // come), the record says nothing sends it again, and its canvas is told.
      // Recheck round 5: a question that came up AFTER the line was written
      // (`typed`) is not the question that was up before anything was: the line
      // may be in the input box, so it is told, kept and left as a not-drawn one.
      const reason: SubmitNotDeliveredReason = result.typed === true && WAITS_FOR_NEXT_STOP.has(result.reason) ? TYPED_BEFORE_THE_PROMPT : result.reason
      const waitReason = WAITS_FOR_NEXT_STOP.get(reason)
      const notNow = waitReason !== undefined
      const waits = notNow && heard.has(sessionId)
      const kept = waitReason === undefined ? reason : waits ? waitReason : NO_TURN_EVENTS_REASON
      try {
        if (door) door.release(sessionId, key, kept)
        else decisionInbox()?.setReason(sessionId, key, kept)
      } catch { /* the record's own */ }
      // 2.1.3-beta.37 (recheck MINOR): one handed to the user is theirs now.
      const writtenAgain = notNow ? waits : !HANDED_TO_USER.has(reason)
      if (stillHeld && writtenAgain) writeAgainLater(sessionId, line, canvasId)
      if (!stillHeld) {
        // Its session ended, or its markers were cleared, while it waited: this
        // answer is the one thing left that knows it did not arrive.
        logInfo(`[canvas-marker] a marker for ${sessionId} was not delivered (${reason}) after its session ended or its markers were cleared`)
        tellForgotten(wiring, sessionId, line, canvasId)
        return
      }
      if (!canvasId) {
        logWarn(`[canvas-marker] a marker for ${sessionId} was not delivered (${reason}); no canvas was named for it, so no canvas is told`)
        return
      }
      if (waits) {
        // 2.1.3-beta.37: it is written again at the next Stop (above), and the
        // record keeps the reason, so its notices say it waits. Reporting it to
        // the canvas as not sent ended "you can type it into the session
        // yourself", and a hand-typed copy plus the Stop's write reached the
        // agent twice.
        logInfo(`[canvas-marker] a marker for ${sessionId} waits for the session's next Stop (${reason}); no canvas is told it was not sent`)
        try { wiring.onWaiting?.(sessionId, line, canvasId) } catch { /* the window is gone */ }
        return
      }
      logInfo(`[canvas-marker] a marker for ${sessionId} was not delivered (${reason}${reason !== result.reason ? `, answered ${result.reason} after it was typed` : ''})`)
      try { wiring.onUndelivered?.({ sessionId, canvasId, line, reason }) } catch { /* the window is gone */ }
    },
  )
}

/** A marker the queue still held, or whose write was still on its way, when its
 *  session ended or restarted: told to its canvas as not sent (the session
 *  gone), as the chain tells one of its own. A marker with no canvas named
 *  (only direct callers; canvas:agentMarker always names one) tells no
 *  canvas. */
function tellForgotten(wiring: CanvasMarkerWiring, sessionId: string, line: string, canvasId: string | undefined): void {
  if (!canvasId) {
    logWarn(`[canvas-marker] ${sessionId}: no canvas was named for a marker held when its session ended, so no canvas is told`)
    return
  }
  try { wiring.onUndelivered?.({ sessionId, canvasId, line, reason: 'session-gone' }) } catch { /* the window is gone */ }
}

/** Whether the app holds a run for the session (CanvasMarkerWiring.live); a
 *  wiring that gives no answer, or one that fails, is read as: not held, so a
 *  session is never taken for heard on a guess. Absent: every session is. */
function runHeld(wiring: CanvasMarkerWiring, sessionId: string): boolean {
  if (!wiring.live) return true
  try { return wiring.live(sessionId) === true } catch { return false }
}

/** Wire the queue to the PTY and the hook stream. Called once, at boot. */
export function startCanvasMarkerQueue(wiring: CanvasMarkerWiring): void {
  if (queue) return
  overHeard = wiring.onOver
  queue = new CanvasMarkerQueue({
    write: (sessionId, line, canvasId) => writeThrough(wiring, sessionId, line, canvasId),
    forgotten: (sessionId, line, canvasId) => tellForgotten(wiring, sessionId, line, canvasId),
    // Fix round 1 (review MINOR): a marker the queue's cap pushed out keeps
    // its decision in the record, with the reason, and goes again at the
    // session's next Stop.
    overflowed: (sessionId, line, canvasId) => {
      try { decisionInbox()?.setReason(sessionId, keyFor(sessionId, line, canvasId), 'queue-full') } catch { /* the record's own */ }
      writeAgainLater(sessionId, line, canvasId)
    },
  })
  // Fix round 1: a take-over of a session kept running brought its ended
  // decisions back: they go to the typing again.
  stopResumed = onDecisionsResumed((sessionId) => {
    const n = handAgain(sessionId)
    if (n > 0) logInfo(`[canvas-marker] ${sessionId}: ${n} decision(s) its session kept running had undelivered handed to the typing again at its take-over`)
  })
  // A Claude Code marker dropped untyped is told to its canvas through the
  // same report (claude-marker-typing.ts calls it with the canvas).
  setClaudeMarkerUndelivered(wiring.onUndelivered ? (u) => wiring.onUndelivered?.(u) : null)
  // A Claude Code marker given back while a turn runs waits here, not at the
  // prompt, while that turn reads open.
  setClaudeMarkerHoldAgain((sessionId, line, canvasId) => queue?.holdAgain(sessionId, line, canvasId) ?? false)
  // 2.1.3-beta.31 (plan D6): the typing chain claims each decision from the
  // app's record before it types it.
  setClaudeMarkerDoor(recordDoor)
  if (wiring.subscribe) {
    wiring.subscribe((sessionId, event, from) => {
      queue?.noteHookEvent(sessionId, event, { agentId: from?.agentId, toolName: from?.toolName })
      // A turn began: a Claude Code marker waiting at the prompt goes back to
      // the queue, which now reads that turn open, rather than spending its
      // bound during it. Told after the queue has read the event.
      if (event === 'UserPromptSubmit') noteClaudeMarkerTurnBegun(sessionId)
      const mainAgent = !(typeof from?.agentId === 'string' && from.agentId !== '')
      // 2.1.3-beta.37 (recheck MAJOR): this session's main agent sends hook
      // events, so its Stop will come. Not on its SessionEnd: that is its
      // last, and may come after its session's stores were cleared.
      if (mainAgent && event !== 'SessionEnd' && runHeld(wiring, sessionId)) heard.add(sessionId)
      // 2.1.3-beta.31 (plan D9): a marker whose write was not delivered, or
      // that the queue's cap pushed out, goes again at the main agent's next
      // Stop; one the record has delivered (a Send again, a pull) or ended
      // by then does not (fix round 1, review MINOR).
      if (event === 'Stop' && mainAgent) {
        const list = again.get(sessionId)
        again.delete(sessionId)
        for (const m of list ?? []) {
          if (noLongerOwed(sessionId, m.line, m.canvasId)) {
            sayOver(sessionId, m.line, m.canvasId)
            continue
          }
          queue?.deliver(sessionId, m.line, m.canvasId)
        }
      }
      // Fix round 1 (review BLOCKER 2): nothing the record keeps is handed
      // to the typing at a SessionStart. A marker held across `/clear` (the
      // same process) is still in the queue or the chain; one whose session
      // ended is ENDED, and never goes into the next run on its own.
    })
    logInfo('[canvas-marker] watching the hook stream for agent turn boundaries')
  } else {
    logInfo('[canvas-marker] no hook stream, so markers are handed on immediately (for Claude Code, still typed only at its ready, empty prompt)')
  }
}

/**
 * Deliver one canvas marker line to a session's agent, now or at the end of the
 * turn in flight. The renderer reaches this through `canvas:agentMarker`.
 * `canvasId` (P4.1): the canvas the marker was filed on, for the notice when
 * a session's marker does not reach the agent (a Codex session's not
 * delivered, a Claude Code session's dropped untyped).
 *
 * Before boot wiring (and in tests that never wire it) there is nothing to
 * deliver to; say so rather than pretending it went out.
 */
export function deliverCanvasMarker(sessionId: string, line: string, canvasId?: string, ref?: DecisionRef): 'sent' | 'queued' | 'unwired' {
  if (!queue) return 'unwired'
  const canvas = typeof canvasId === 'string' && canvasId ? canvasId : undefined
  // 2.1.3-beta.31 (plan D6): into the app's record first, which puts it into
  // the tab's holder when the tab's hooks go there, whatever the queue reads
  // of the turn. `ref` (fix round 1): the canvas's own fields that name the
  // decision, when the caller has them (canvas:agentMarker, lane L7).
  try { decisionInbox()?.file(sessionId, line, canvas, undefined, ref) } catch (err) { logWarn(`[canvas-marker] ${sessionId}: the decision record did not take a marker: ${(err as Error).message}`) }
  return queue.deliver(sessionId, line, canvas)
}

/**
 * 2.1.3-beta.31 (plan section 3.4, visible failure): Send again for one of
 * the tab's decisions the record keeps undelivered (the tab's notice, the
 * canvas front page). It goes to the typing as a new filing would, and is
 * typed once the prompt reads ready, after a claim; one a hook reply carries
 * now, or a holder handed, is not typed, and (fix round 1) for every
 * provider: the composer door claims it too, so a write of it on its way is
 * not doubled. One whose session ended (ENDED) comes back first: the user
 * asked for it in the run now. False when the record has no such decision
 * undelivered, or before boot.
 */
export function sendDecisionAgain(sessionId: string, key: string): boolean {
  const inbox = decisionInbox()
  const item = inbox?.get(sessionId, key)
  if (!inbox || !item || !queue || isDelivered(item.state)) return false
  if (!inbox.unpark(sessionId, key)) return false
  queue.deliver(sessionId, item.line, item.canvasId)
  return true
}

/** A session's PTY is gone; drop anything still held for it, at Claude
 *  Code's prompt (claude-marker-typing.ts) and in the queue, and tell each
 *  marker's canvas it was not sent (the session gone), once.
 *
 *  ORDER. The canvas is told in the order the decisions were filed, so a user
 *  who retypes the notices from the top sends them in that order. Every
 *  marker held at Claude Code's prompt (a helper tab's marker whose line is
 *  typed and whose Enter is not yet among them) was filed before every marker
 *  the queue holds: the queue hands nothing on while it holds any, and a
 *  marker given back to it takes the markers behind it along
 *  (canvas-marker-queue.ts, holdAgain). So the prompt's are told first, at
 *  once and in the order handed in (the one waiting for its Enter first), then
 *  the queue's, in the order held. A marker whose write is on its way is in
 *  neither: its late answer tells it (writeThrough), after these. Where the
 *  queue holds a copy of that line too (filed or sent again over an open
 *  turn), both are told; the window folds the two into one. Idempotent:
 *  a second call finds nothing. */
export function forgetCanvasMarkers(sessionId: string): void {
  forgetClaudeMarkers(sessionId)
  queue?.forget(sessionId)
  awaiting.delete(sessionId)
  // #880: one that waited for a Stop is in neither the queue nor the chain, so nothing else says it waits no longer.
  for (const m of again.get(sessionId) ?? []) sayOver(sessionId, m.line, m.canvasId)
  again.delete(sessionId)
  // 2.1.3-beta.37: the next run is heard once it sends a hook event itself.
  heard.delete(sessionId)
  // 2.1.3-beta.31 (plan D9): the record keeps what was not delivered, with
  // the reason. Fix round 1 (review BLOCKER 2): ENDED, so nothing hands it to
  // the tab's next run; Send again and Copy are the user's.
  try { decisionInbox()?.sessionEnded(sessionId) } catch { /* the record's own */ }
}

/** Test seam. */
export function _resetCanvasMarkerQueueForTest(): void {
  queue = null
  overHeard = undefined
  stopResumed?.()
  stopResumed = null
  awaiting.clear()
  again.clear()
  heard.clear()
  setClaudeMarkerUndelivered(null)
  setClaudeMarkerHoldAgain(null)
  setClaudeMarkerDoor(null)
}

/** beta.34 S2.1.2: whether each of this module's
 *  per-session stores holds `sessionId` (the queue's own record included),
 *  for the teardown ledger only (tests/unit/sessions/teardown-ledger-part-2.test.ts).
 *  Reads; never writes. */
export function markerStoresForTest(sessionId: string): Readonly<Record<string, boolean>> {
  return { again: again.has(sessionId), awaiting: awaiting.has(sessionId), heard: heard.has(sessionId), queue: queue?.holdsForTest(sessionId) === true }
}
