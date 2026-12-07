/**
 * 2.1.3-beta.31 (planning #536, RC2; plan section 3.4, lane L7): the visible
 * failure. The session's canvas decisions that have not reached its agent,
 * from the app's record (decision-inbox.ts), for the tab's mark and the Agent
 * Canvas's notice (shared/canvas-decision-notice.ts), and the user's two
 * actions on one:
 *
 *  - Send again (canvas-marker-delivery.ts sendDecisionAgain): a claim, then
 *    typed as soon as the prompt reads ready. An ENDED one comes back to the
 *    session running in the tab now; that is the user's word, and only theirs.
 *  - Dismiss, after Copy: the decision leaves the record (DecisionInbox
 *    remove). The renderer offers it only once the line is copied, so the
 *    user holds the decision before the app lets it go. A claim after that
 *    answers "done", so the app does not type it later.
 *
 * Listed: every decision the record keeps undelivered with a failure reason
 * (shared DECISION_FAILURE_REASONS), or ENDED. One on its way (waiting or
 * offered; a reason that only says why it has no hook reply to ride, typed at
 * the idle prompt as usual) is not a failure. Both actions act only on a
 * listed decision of that session; any other key is refused, so neither can
 * reach a decision that is on its way now, nor another session's.
 */
import { decisionInbox, isDelivered, type DecisionInboxRecordItem } from './decision-inbox'
import { sendDecisionAgain } from './canvas-marker-delivery'
import { DECISION_FAILURE_REASONS, DECISION_NOTICES_MAX, type CanvasDecisionNotice } from '../../shared/canvas-decision-notice'

function failing(sessionId: string): DecisionInboxRecordItem[] {
  const inbox = decisionInbox()
  if (!inbox) return []
  return inbox.list(sessionId).filter((i) => !isDelivered(i.state) && (i.ended === true || (typeof i.reason === 'string' && DECISION_FAILURE_REASONS.has(i.reason))))
}

/** The session's decisions that have not reached its agent, oldest first. */
export function decisionNoticesFor(sessionId: string): CanvasDecisionNotice[] {
  return failing(sessionId).slice(0, DECISION_NOTICES_MAX).map((i) => ({
    key: i.key,
    line: i.line,
    ...(i.reason ? { reason: i.reason } : {}),
    ended: i.ended === true,
    ...(i.canvasId ? { canvasId: i.canvasId } : {}),
  }))
}

const listed = (sessionId: string, key: string): boolean => failing(sessionId).some((i) => i.key === key)

/** Send again: true when it was handed to the typing. */
export function sendDecisionNoticeAgain(sessionId: string, key: string): boolean {
  if (!listed(sessionId, key)) return false
  return sendDecisionAgain(sessionId, key)
}

/** Dismiss after Copy: true when it left the record. */
export function dismissDecisionNotice(sessionId: string, key: string): boolean {
  const inbox = decisionInbox()
  if (!inbox || !listed(sessionId, key)) return false
  inbox.remove(sessionId, key)
  return true
}
