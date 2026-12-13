/**
 * 2.1.3-beta.31 (planning #536, RC2; plan section 3.4, lane L7): a canvas
 * decision (a submitted review, an approval) that has not reached the agent,
 * as the session's tab and the Agent Canvas show it: the line, the reason in
 * plain words, Send again and Copy, and Dismiss once it is copied.
 *
 * Main lists them from the app's decision record (main/canvas/decision-
 * notices.ts): every decision the record has not delivered (plan section
 * 3.4, "Shown while held: yes" on every route): one waiting, with the reason
 * it waits (the route's, S21 and S25: why this tab has no delivery at the
 * turn's end), one offered (a reply that carries it is open: on its way, so
 * Copy and no Send again), one whose delivery failed
 * (DECISION_FAILURE_REASONS), and one ENDED (its session, or the app's last
 * run, ended first). It leaves the list when it reaches the agent. The
 * renderer checks what it is given here (parseDecisionNotices) before it
 * shows a word of it.
 *
 * Everything shown is the app's own: the marker line the app built, and a
 * reason word the record keeps. A reason this file does not know is shown as
 * "it has not been delivered yet", never as the word itself.
 */

export interface CanvasDecisionNotice {
  /** The record's key: the canvas id with the review id, or with the version
   *  and its verdict (session-helper/protocol.ts INBOX_KEY_RE). */
  key: string
  /** The marker line the app built (shared/canvas-marker-line.ts). */
  line: string
  /** Why it has not reached the agent: one word from the record. */
  reason?: string
  /** Its session, or the app's last run, ended before it was delivered: only
   *  the user's Send again delivers it now. */
  ended: boolean
  /** A reply that carries it to the agent is open now: on its way, so it is
   *  not sent again (a claim would wait for that reply's word). */
  offered?: boolean
  /** It is with the session's helper, which hands it in at the turn's end. */
  withHolder?: boolean
  /** The canvas it was filed on. */
  canvasId?: string
}

/** Most notices one session lists (its inbox keeps at most 32 items). */
export const DECISION_NOTICES_MAX = 32

/**
 * Fix round 1 (review MAJOR 3; plan section 3.4, "If that tab has ended, the
 * canvas says so and offers Copy"): an ENDED decision of a tab that is closed
 * (its session runs no more), on a canvas of this project. It has no tab and
 * no canvas pane of its own, so the canvas front page of the project's other
 * tabs shows it, with Copy and Dismiss after Copy, and no Send again: no
 * session of its conversation runs any more.
 */
export interface ClosedTabDecisionNotice extends CanvasDecisionNotice {
  /** The closed tab's session id: Dismiss names it (canvas:decisionDismiss). */
  sessionId: string
}

/** As the canvas channels' session id (ipc/canvas-handlers.ts sessionIdSchema). */
const SESSION_RE = /^[A-Za-z0-9_-]{1,128}$/

/** As the record's key pattern (INBOX_KEY_RE), restated: shared code reads no
 *  main module. */
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/
const REASON_RE = /^[a-z][a-z-]{0,39}$/
const CANVAS_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
/** INBOX_LINE_MAX and CANVAS_MARKER_MAX_LINE. */
const LINE_MAX = 400
// eslint-disable-next-line no-control-regex -- matching the control range IS the point
const CONTROL_RE = /[\u0000-\u001F\u007F-\u009F]/

/** One session's notices as main sends them, checked: anything else is not
 *  shown. */
export function parseDecisionNotices(raw: unknown): CanvasDecisionNotice[] {
  if (!Array.isArray(raw)) return []
  const out: CanvasDecisionNotice[] = []
  for (const r of raw.slice(0, DECISION_NOTICES_MAX)) {
    if (!r || typeof r !== 'object') continue
    const n = r as Record<string, unknown>
    if (typeof n.key !== 'string' || !KEY_RE.test(n.key)) continue
    if (typeof n.line !== 'string' || n.line.length === 0 || [...n.line].length > LINE_MAX || CONTROL_RE.test(n.line)) continue
    const notice: CanvasDecisionNotice = { key: n.key, line: n.line, ended: n.ended === true }
    if (n.offered === true) notice.offered = true
    if (n.withHolder === true) notice.withHolder = true
    if (typeof n.reason === 'string' && REASON_RE.test(n.reason)) notice.reason = n.reason
    if (typeof n.canvasId === 'string' && CANVAS_RE.test(n.canvasId)) notice.canvasId = n.canvasId
    out.push(notice)
  }
  return out
}

/** The closed tabs' notices as main sends them, checked: each an ENDED one
 *  with its session id; anything else is not shown. */
export function parseClosedTabDecisionNotices(raw: unknown): ClosedTabDecisionNotice[] {
  if (!Array.isArray(raw)) return []
  const out: ClosedTabDecisionNotice[] = []
  for (const r of raw.slice(0, DECISION_NOTICES_MAX)) {
    const sessionId = (r as { sessionId?: unknown } | null)?.sessionId
    if (typeof sessionId !== 'string' || !SESSION_RE.test(sessionId)) continue
    const [n] = parseDecisionNotices([r])
    if (!n || !n.ended) continue
    out.push({ key: n.key, line: n.line, ended: true, ...(n.reason ? { reason: n.reason } : {}), ...(n.canvasId ? { canvasId: n.canvasId } : {}), sessionId })
  }
  return out
}

/**
 * 2.1.3-beta.37 (canvas decisions lane, recheck MAJOR): the record's reason
 * for a decision whose session's input box was busy, or showed a question,
 * for the whole wait, in a session that has sent the app no turn event (its
 * hooks not trusted, or the app's Hooks gateway off). No turn's end comes to
 * write it again (main/canvas/canvas-marker-delivery.ts), so its words never
 * say it still waits: only Send again, or the user, puts it in.
 */
export const NO_TURN_EVENTS_REASON = 'no-turn-events'

/**
 * 2.1.3-beta.37 (canvas decisions lane, recheck round 4): the record's reasons
 * for a decision whose session's input box was not free for the whole wait
 * (BUSY_TURN_END_REASON: a turn running, or the user's own draft in the box),
 * or showed a question (QUESTION_TURN_END_REASON), in a session whose turn
 * events the app hears. Only that session's next turn end writes it again
 * (main/canvas/canvas-marker-delivery.ts), so their words say so and never
 * promise it goes in as soon as the prompt reads ready, which is the Claude
 * Code typing chain's busy-timeout, not this wait's.
 */
export const BUSY_TURN_END_REASON = 'busy-turn-end'
export const QUESTION_TURN_END_REASON = 'question-turn-end'

/**
 * The reasons that mean a decision did not get through: the typing's (the
 * prompt not ready in time, a question on screen, a line too tall, not drawn,
 * refused), the delivery's (no turn events, so nothing sends it again), the
 * queue's (full), and the ENDED one. A decision listed with one
 * of these, or ENDED, is a failure: the tab's mark says so in the danger
 * colour.
 *
 * Not here, and still listed (plan section 3.4: a decision that is waiting or
 * offered shows too): the reasons a decision has no hook reply to ride
 * (decision-inbox.ts NoReplyWhy: a usual SSH tab, the gateway off or unable
 * to answer, a holder without the inbox, the hooks switch's
 * no-gateway-hooks, a provider that keeps its input box) and the holder's
 * two (a put it refused, a put it never answered). Each leaves the decision
 * on its way at the idle prompt, or with the holder until it says; the
 * notice says which (S21, S25). If the typing fails, its own reason replaces
 * it.
 */
export const DECISION_FAILURE_REASONS: ReadonlySet<string> = new Set([
  'busy-timeout', 'prompt-on-screen', 'too-tall', 'not-drawn', 'refused-text', NO_TURN_EVENTS_REASON, BUSY_TURN_END_REASON, QUESTION_TURN_END_REASON, 'queue-full', 'session-gone', 'app-restarted',
])

/** The reasons a decision waits on its way, each with its own words below:
 *  the route's (S21, S25) and the holder's two. */
export const DECISION_WAITING_REASONS: ReadonlySet<string> = new Set([
  'usual-ssh', 'gateway-off', 'gateway-no-reply', 'no-gateway-hooks', 'restart-once', 'holder-no-inbox', 'composer',
  'holder-unconfirmed', 'holder-put-failed',
])

/** Why, after "The agent has not got <line>:". Every reason the record keeps
 *  (decision-inbox.ts and the typing's SubmitNotDeliveredReason), in the
 *  words a user reads. */
export const DECISION_REASON_WORDS: Readonly<Record<string, string>> = {
  // The marker is still held, and typed when the prompt reads ready: the
  // words say so, and never tell the user to type it in themselves as well
  // (a second copy would reach the agent too). That is Claude Code's typing
  // chain, which holds the line past two minutes; the other provider's wait in
  // a session whose turn events are heard has its own reasons below.
  'busy-timeout': 'the session\'s prompt has not been ready for two minutes (a turn still running, or something else on screen). It is still waiting, and goes in as soon as the prompt reads ready',
  'prompt-on-screen': 'the session was showing a question or a prompt. Answer it there; the decision goes in when the prompt is free',
  'too-tall': 'the line is taller than the session\'s prompt at this pane size',
  'not-drawn': 'the app could not confirm it in the agent\'s prompt. If it is still there, send it or clear it in the session',
  'refused-text': 'the line holds characters the session\'s prompt cannot take',
  // The composer door's wait in a session whose turn events are heard: only the
  // next turn's end writes it again, or Send again (the state and the action).
  [BUSY_TURN_END_REASON]: 'the session\'s input box was not free for two minutes. It goes in when the next turn ends, or clear the input box and press Send again',
  [QUESTION_TURN_END_REASON]: 'the session was showing a question. Answer it there. It goes in when the next turn ends, or press Send again once it is answered',
  // Nothing sends it again: the words never say it waits.
  [NO_TURN_EVENTS_REASON]: 'the session\'s prompt was not free for two minutes, and the session sends no turn events, so nothing sends it again on its own',
  'queue-full': 'too many decisions were waiting for this session at once',
  'session-gone': 'the session ended, or was restarted, before it got there',
  'app-restarted': 'the app closed, or was updated, before it got there',
  // The route's reasons (S25): no delivery at the turn's end on this tab, and
  // how to get it where there is a way.
  'usual-ssh': 'this tab is on the usual SSH path, which has no delivery at the turn\'s end. It goes in at the session\'s idle prompt; remote sessions through the session helper get it at the turn\'s end',
  'gateway-off': 'the app\'s hooks gateway was off when this tab started, so the tab has no delivery at the turn\'s end. It goes in at the session\'s idle prompt; turn the hooks gateway on and restart the tab to get it at the turn\'s end',
  'gateway-no-reply': 'the app\'s hooks gateway cannot hand it in at the turn\'s end for this tab, so it goes in at the session\'s idle prompt',
  'no-gateway-hooks': 'this tab\'s hooks reach neither its session helper nor the app\'s hooks gateway, so the tab has no delivery at the turn\'s end. It goes in at the session\'s idle prompt',
  // A holder without the inbox (S21): older than the app's own helper, or not.
  'restart-once': 'this session runs on an older session helper, which cannot hand it in at the turn\'s end. It goes in at the session\'s idle prompt; restart this session once to get it at the turn\'s end',
  'holder-no-inbox': 'this session\'s helper cannot hand it in at the turn\'s end, so it goes in at the session\'s idle prompt',
  'composer': 'it goes in through the session\'s input box when the session is free',
  // The holder's own two.
  'holder-unconfirmed': 'the session helper did not answer when the app handed it over. It is kept until the helper says whether it has it',
  'holder-put-failed': 'the session helper did not take it, so it goes in at the session\'s idle prompt',
}

/** Why a decision on its way with no reason waits: with the session's
 *  helper, or with the app. With the app and no reason is the gateway route
 *  (a local tab not through the helper, the default), whose Stop reply hands
 *  it in at the turn's end (plan 3.4's route table), so its words name that
 *  first and the prompt second. */
const WITH_HOLDER_WORDS = 'the session helper has it, and hands it in at the turn\'s end'
const WITH_APP_WORDS = 'it goes in at the turn\'s end, or when the session\'s prompt is ready'
/** A reason not known here. */
const NOT_YET_WORDS = 'it has not been delivered yet'
/** One offered: a reply that carries it is open. */
const OFFERED_WORDS = 'it is on its way: a reply that carries it to the agent is open now'

/** Whether a notice is a failure (the mark's danger colour), not a decision
 *  on its way. */
export function decisionNoticeFailed(n: Pick<CanvasDecisionNotice, 'ended' | 'reason'>): boolean {
  return n.ended || (typeof n.reason === 'string' && DECISION_FAILURE_REASONS.has(n.reason))
}

/** Whether Send again is offered: not while a reply that carries it is open
 *  (main refuses it too: decision-notices.ts). */
export function decisionNoticeSendable(n: Pick<CanvasDecisionNotice, 'offered'>): boolean {
  return n.offered !== true
}

const known = (reason: string | undefined): reason is string =>
  typeof reason === 'string' && Object.prototype.hasOwnProperty.call(DECISION_REASON_WORDS, reason)

/** The one sentence for a notice: the line, why, and what Send again does. */
export function decisionNoticeText(n: CanvasDecisionNotice): string {
  const failed = decisionNoticeFailed(n)
  // A reason this file does not know is never shown as itself.
  let why = NOT_YET_WORDS
  if (n.offered && !failed) why = OFFERED_WORDS
  else if (known(n.reason)) why = DECISION_REASON_WORDS[n.reason]
  else if (n.reason === undefined && !failed) why = n.withHolder ? WITH_HOLDER_WORDS : WITH_APP_WORDS
  const yet = !failed && why !== NOT_YET_WORDS ? ' yet' : ''
  const tail = n.ended
    ? ' Send again gives it to the session running in this tab now, once its prompt is ready.'
    : ''
  return `The agent has not got "${n.line}"${yet}: ${why}.${tail}`
}

/** The sentence for a closed tab's decision (ClosedTabDecisionNotice). */
export function closedTabNoticeText(n: Pick<ClosedTabDecisionNotice, 'line' | 'reason'>): string {
  const why = n.reason === 'app-restarted'
    ? DECISION_REASON_WORDS['app-restarted']
    : 'its tab was closed before it got there'
  return `A closed tab's agent did not get "${n.line}": ${why}. Copy it to give it to an agent yourself; Dismiss once you have it.`
}

/** The tab's mark: how many, in words for its tooltip; `failed` when any of
 *  them did not get through (decisionNoticeFailed). */
export function decisionTabMarkText(count: number, failed = true): string {
  if (!failed) {
    return count === 1
      ? 'A canvas decision is on its way to the agent. Open the Agent Canvas to see why it has not got there yet.'
      : `${count} canvas decisions are on their way to the agent. Open the Agent Canvas to see why they have not got there yet.`
  }
  return count === 1
    ? 'A canvas decision has not reached the agent. Open the Agent Canvas to send it again or copy it.'
    : `${count} canvas decisions have not reached the agent. Open the Agent Canvas to send them again or copy them.`
}

/**
 * Resume's warning (plan section 3.4): resuming another canvas while this tab
 * has one in flight. Resume moves this tab onto the canvas picked; the agent
 * running in this tab has not seen that canvas, so it does not know its plan
 * or its notes until it is told. Null when nothing is in flight here.
 *
 * `inFlightTitle`: the title of this tab's own canvas with something owed;
 * `undelivered`: how many of this tab's decisions have not reached its agent.
 */
export function resumeWarningText(args: { resumeTitle: string; inFlightTitle?: string | null; undelivered: number }): string | null {
  const inFlight = typeof args.inFlightTitle === 'string' && args.inFlightTitle.length > 0
  if (!inFlight && args.undelivered <= 0) return null
  const what: string[] = []
  if (inFlight) what.push(`"${args.inFlightTitle}" in flight`)
  if (args.undelivered > 0) what.push(args.undelivered === 1 ? 'a decision that has not reached its agent' : `${args.undelivered} decisions that have not reached its agent`)
  return `This tab still has ${what.join(' and ')}. Resuming "${args.resumeTitle}" puts it on this tab, and the conversation running here does not know its plan: it has not seen that canvas. Tell the agent what it is for after resuming.`
}
