/**
 * 2.1.3-beta.31 (planning #536, RC2; plan section 3.4, lane L7): a canvas
 * decision (a submitted review, an approval) that has not reached the agent,
 * as the session's tab and the Agent Canvas show it: the line, the reason in
 * plain words, Send again and Copy, and Dismiss once it is copied.
 *
 * Main lists them from the app's decision record (main/canvas/decision-
 * notices.ts): each one the record keeps undelivered with a failure reason
 * (DECISION_FAILURE_REASONS), or ENDED (its session, or the app's last run,
 * ended first). One on its way is not a failure and is not listed. The renderer checks
 * what it is given here (parseDecisionNotices) before it shows a word of it.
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
  /** The canvas it was filed on. */
  canvasId?: string
}

/** Most notices one session lists (its inbox keeps at most 32 items). */
export const DECISION_NOTICES_MAX = 32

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
    if (typeof n.reason === 'string' && REASON_RE.test(n.reason)) notice.reason = n.reason
    if (typeof n.canvasId === 'string' && CANVAS_RE.test(n.canvasId)) notice.canvasId = n.canvasId
    out.push(notice)
  }
  return out
}

/**
 * The reasons that mean a decision did not get through: the typing's (the
 * prompt not ready in time, a question on screen, a line too tall, not drawn,
 * refused), the queue's (full), and the ENDED one. A decision listed with one
 * of these, or ENDED, is a failure the user is told about.
 *
 * Not here: the reasons a decision has no hook reply to ride (decision-inbox.ts
 * NoReplyWhy: a usual SSH tab, the gateway off or unable to answer, a holder
 * without the inbox) and a holder's refusal of a put. Each of those leaves the
 * decision with the app, typed at the idle prompt as usual: on its way, not
 * failed. If that typing fails, the typing's own reason replaces it.
 */
export const DECISION_FAILURE_REASONS: ReadonlySet<string> = new Set([
  'busy-timeout', 'prompt-on-screen', 'too-tall', 'not-drawn', 'refused-text', 'queue-full', 'session-gone', 'app-restarted',
])

/** Why, after "The agent has not got <line>:". Every reason the record keeps
 *  (decision-inbox.ts and the typing's SubmitNotDeliveredReason), in the
 *  words a user reads. */
export const DECISION_REASON_WORDS: Readonly<Record<string, string>> = {
  // The marker is still held, and typed when the prompt reads ready: the
  // words say so, and never tell the user to type it in themselves as well
  // (a second copy would reach the agent too).
  'busy-timeout': 'the session\'s prompt has not been ready for two minutes (a turn still running, or something else on screen). It is still waiting, and goes in as soon as the prompt reads ready',
  'prompt-on-screen': 'the session was showing a question or a prompt. Answer it there; the decision goes in when the prompt is free',
  'too-tall': 'the line is taller than the session\'s prompt at this pane size',
  'not-drawn': 'the app could not confirm it in the agent\'s prompt. If it is still there, send it or clear it in the session',
  'refused-text': 'the line holds characters the session\'s prompt cannot take',
  'queue-full': 'too many decisions were waiting for this session at once',
  'session-gone': 'the session ended, or was restarted, before it got there',
  'app-restarted': 'the app closed, or was updated, before it got there',
}

/** The one sentence for a notice: the line, why, and what Send again does. */
export function decisionNoticeText(n: CanvasDecisionNotice): string {
  const why = (n.reason && Object.prototype.hasOwnProperty.call(DECISION_REASON_WORDS, n.reason))
    ? DECISION_REASON_WORDS[n.reason]
    : 'it has not been delivered yet'
  const tail = n.ended
    ? ' Send again gives it to the session running in this tab now, once its prompt is ready.'
    : ''
  return `The agent has not got "${n.line}": ${why}.${tail}`
}

/** The tab's mark: how many, in words for its tooltip. */
export function decisionTabMarkText(count: number): string {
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
