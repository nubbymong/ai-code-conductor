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
// can show it on the review it belongs to. A Claude Code session's write
// answers nothing at once (or, with no run to type into, not delivered, the
// session gone): it hands the line to canvas/claude-marker-typing.ts, which
// holds it and types it only at Claude Code's ready, empty prompt, and which
// hands a marker it drops untyped (still held after its bound, its run ended,
// or refused) to the same `onUndelivered` itself, installed below at boot. A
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
// answer (claude-marker-typing.ts). 2.1.3-beta.25 (aicc_planning#484): a
// Claude Code marker whose line is typed in an SSH Persistent tab through the
// session helper, and whose Enter still goes as that tab lets go of its
// session, is not told then: it is sent, or told once its Enter did not go.
//
// 2.1.3-beta.31 (aicc_planning#536; plan section 3.4, D6, D9): every
// decision filed here goes first into the app's record of it
// (decision-inbox.ts), which is its one door: the typing chain claims a
// Claude Code marker there before it types it, and a decision a hook reply
// carried is never typed. A decision is never dropped: one still undelivered
// when its run ends stays in the record and is handed to the typing again at
// the session's next SessionStart (a new run, or `/clear`); a marker whose
// write answered not delivered (the other provider's composer door) is
// written again at the session's next Stop.
//
// Not every marker that does not reach the agent reaches a canvas. These are
// dropped with a log line only, and no canvas is told:
//  - the markers the queue drops, the oldest first, when more than
//    MARKER_QUEUE_MAX wait;
//  - a marker whose write answers later (a Codex session's, waiting for
//    Codex's prompt) and has not answered when its session ends:
//    forgetCanvasMarkers clears its awaiting record before that answer
//    arrives, so the not delivered answer that follows (the session gone,
//    once the run's screen is closed) tells no canvas;
//  - a marker filed with no canvas named (only direct callers;
//    canvas:agentMarker always names one), wherever it is dropped.

import { CanvasMarkerQueue, MARKER_QUEUE_MAX, type HookEventFrom } from './canvas-marker-queue'
import { forgetClaudeMarkers, noteClaudeMarkerTurnBegun, setClaudeMarkerDoor, setClaudeMarkerHoldAgain, setClaudeMarkerUndelivered, type ClaudeMarkerDoor } from './claude-marker-typing'
import { decisionInbox, decisionKeyOf } from './decision-inbox'
import { logInfo, logWarn } from '../debug-logger'
import type { CanvasMarkerUndelivered, SubmitTextResult } from '../../shared/types'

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
   * it the feature loses the turn boundary, not the report: a marker that is
   * then not typed within its bound is still told to its canvas as not sent
   * (onUndelivered). `from` carries the event's agent id and tool name, so
   * the queue can tell the main agent's turn from its agents' tool calls
   * (aicc_planning#409; canvas-marker-queue.ts noteHookEvent).
   */
  subscribe?: (cb: (sessionId: string, event: string, from?: HookEventFrom) => void) => void
  /** P4.1: a marker that did not reach the agent, with the canvas it was
   *  filed on: one the submit primitive did not deliver, a Claude Code
   *  marker claude-marker-typing.ts dropped untyped (still held after its
   *  bound, its run ended, its session's markers cleared, or refused) or that
   *  had no run to go to, or one the queue still held when its session ended
   *  or restarted. Never called for a delivered or typed one, except a Claude
   *  Code marker whose type request was already sent when its session's
   *  markers were cleared: it is told at the clear and may still be typed
   *  (see the header). */
  onUndelivered?: (u: CanvasMarkerUndelivered) => void
}

let queue: CanvasMarkerQueue | null = null

/** 2.1.3-beta.31 (plan D9): per session, the markers whose write answered
 *  not delivered while the session lived (the other provider's composer
 *  door), written again at its next Stop, in order. Never more than
 *  MARKER_QUEUE_MAX; the same line about the same canvas once. */
const again = new Map<string, Array<{ line: string; canvasId?: string }>>()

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

/** 2.1.3-beta.31 (plan D6): the app's record as the typing chain's door. */
const recordDoor: ClaudeMarkerDoor = {
  claim: async (sessionId, line, canvasId) => decisionInbox()?.claim(sessionId, decisionKeyOf(canvasId, line)) ?? 'go',
  typed: (sessionId, line, canvasId) => decisionInbox()?.delivered(sessionId, decisionKeyOf(canvasId, line), 'typed'),
  release: (sessionId, line, canvasId, reason) => decisionInbox()?.release(sessionId, decisionKeyOf(canvasId, line), reason),
  settled: (sessionId, line, canvasId) => {
    const inbox = decisionInbox()
    return inbox !== null && inbox.settled(sessionId, decisionKeyOf(canvasId, line))
  },
  late: (sessionId, line, canvasId, reason) => decisionInbox()?.setReason(sessionId, decisionKeyOf(canvasId, line), reason),
}

/** 2.1.3-beta.31: every decision of the session the app keeps, undelivered
 *  and held by no claim, handed to the typing again (a new run, `/clear`,
 *  Send again). The queue and the typing chain each fold a line they hold
 *  already into the one they hold. */
function handAgain(sessionId: string): number {
  const inbox = decisionInbox()
  if (!inbox || !queue) return 0
  let n = 0
  for (const item of inbox.list(sessionId)) {
    if (item.place !== 'app' || item.state !== 'waiting') continue
    queue.deliver(sessionId, item.line, item.canvasId)
    n++
  }
  return n
}

/** The marker writes still awaiting an answer, per session. The canvas a
 *  marker was filed on travels with its own write (ADR-009 round 1: never
 *  looked up by the line, which two canvases of one session can share); this
 *  only says the session has not ended since, so a late answer for a session
 *  that ended tells no canvas. Each entry goes with its answer. */
const awaiting = new Map<string, Set<object>>()

/** The queue's write: the wiring's, with a later answer followed up. */
function writeThrough(wiring: CanvasMarkerWiring, sessionId: string, line: string, canvasId: string | undefined): void {
  const answer = wiring.write(sessionId, line, canvasId)
  if (!answer || typeof (answer as Promise<SubmitTextResult>).then !== 'function') return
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
  void (answer as Promise<SubmitTextResult>).then(
    (result) => {
      const stillHeld = settle()
      if (!result || result.delivered !== false) {
        // 2.1.3-beta.31: delivered through its composer door.
        if (result) { try { decisionInbox()?.delivered(sessionId, decisionKeyOf(canvasId, line), 'typed') } catch { /* the record's own */ } }
        return
      }
      // 2.1.3-beta.31 (plan D9): never dropped. While its session lives it is
      // written again at its next Stop; the record keeps it with the reason.
      try { decisionInbox()?.setReason(sessionId, decisionKeyOf(canvasId, line), result.reason) } catch { /* the record's own */ }
      if (stillHeld) writeAgainLater(sessionId, line, canvasId)
      if (!canvasId || !stillHeld) {
        logWarn(`[canvas-marker] a marker for ${sessionId} was not delivered (${result.reason}); ${canvasId ? 'the session ended or its markers were cleared since' : 'no canvas was named for it'}, so no canvas is told`)
        return
      }
      logInfo(`[canvas-marker] a marker for ${sessionId} was not delivered (${result.reason})`)
      try { wiring.onUndelivered?.({ sessionId, canvasId, line, reason: result.reason }) } catch { /* the window is gone */ }
    },
    () => { settle() },
  )
}

/** A marker the queue still held when its session ended or restarted: told
 *  to its canvas as not sent (the session gone), as the chain tells one of
 *  its own. A marker with no canvas named (only direct callers;
 *  canvas:agentMarker always names one) tells no canvas. */
function tellForgotten(wiring: CanvasMarkerWiring, sessionId: string, line: string, canvasId: string | undefined): void {
  if (!canvasId) {
    logWarn(`[canvas-marker] ${sessionId}: no canvas was named for a marker held when its session ended, so no canvas is told`)
    return
  }
  try { wiring.onUndelivered?.({ sessionId, canvasId, line, reason: 'session-gone' }) } catch { /* the window is gone */ }
}

/** Wire the queue to the PTY and the hook stream. Called once, at boot. */
export function startCanvasMarkerQueue(wiring: CanvasMarkerWiring): void {
  if (queue) return
  queue = new CanvasMarkerQueue({
    write: (sessionId, line, canvasId) => writeThrough(wiring, sessionId, line, canvasId),
    forgotten: (sessionId, line, canvasId) => tellForgotten(wiring, sessionId, line, canvasId),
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
      // 2.1.3-beta.31 (plan D9): a marker whose write was not delivered goes
      // again at the main agent's next Stop.
      if (event === 'Stop' && mainAgent) {
        const list = again.get(sessionId)
        again.delete(sessionId)
        for (const m of list ?? []) queue?.deliver(sessionId, m.line, m.canvasId)
      }
      // A new run or `/clear`: the decisions the record keeps for the tab and
      // no claim holds go to the typing again (plan section 3.4: the inbox
      // is keyed by the tab, not by the CLI's session id).
      if (event === 'SessionStart') {
        const n = handAgain(sessionId)
        if (n > 0) logInfo(`[canvas-marker] ${sessionId}: ${n} decision(s) the record keeps for this tab handed to the typing again at its SessionStart`)
      }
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
export function deliverCanvasMarker(sessionId: string, line: string, canvasId?: string): 'sent' | 'queued' | 'unwired' {
  if (!queue) return 'unwired'
  const canvas = typeof canvasId === 'string' && canvasId ? canvasId : undefined
  // 2.1.3-beta.31 (plan D6): into the app's record first, which puts it into
  // the tab's holder when the tab's hooks go there, whatever the queue reads
  // of the turn.
  try { decisionInbox()?.file(sessionId, line, canvas) } catch (err) { logWarn(`[canvas-marker] ${sessionId}: the decision record did not take a marker: ${(err as Error).message}`) }
  return queue.deliver(sessionId, line, canvas)
}

/**
 * 2.1.3-beta.31 (plan section 3.4, visible failure): Send again for one of
 * the tab's decisions the record keeps undelivered (the tab's notice, the
 * canvas front page). It goes to the typing as a new filing would, and is
 * typed once the prompt reads ready, after a claim; one a hook reply carries
 * now, or a holder handed, is not typed. False when the record has no such
 * decision undelivered, or before boot.
 */
export function sendDecisionAgain(sessionId: string, key: string): boolean {
  const item = decisionInbox()?.get(sessionId, key)
  if (!item || !queue || item.state === 'handed' || item.state === 'typed' || item.state === 'pulled') return false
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
 *  the queue's, in the order held. Idempotent: a second call finds
 *  nothing. */
export function forgetCanvasMarkers(sessionId: string): void {
  forgetClaudeMarkers(sessionId)
  queue?.forget(sessionId)
  awaiting.delete(sessionId)
  again.delete(sessionId)
  // 2.1.3-beta.31 (plan D9): the record keeps what was not delivered, with
  // the reason, and hands it to the typing again at the tab's next start.
  try { decisionInbox()?.sessionEnded(sessionId) } catch { /* the record's own */ }
}

/** Test seam. */
export function _resetCanvasMarkerQueueForTest(): void {
  queue = null
  awaiting.clear()
  again.clear()
  setClaudeMarkerUndelivered(null)
  setClaudeMarkerHoldAgain(null)
  setClaudeMarkerDoor(null)
}
