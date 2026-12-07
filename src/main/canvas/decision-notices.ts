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
 *    Not for one offered: a reply that carries it is open, and a claim waits
 *    for that reply's word.
 *  - Dismiss, after Copy: the decision leaves the record (DecisionInbox
 *    remove). The renderer offers it only once the line is copied, so the
 *    user holds the decision before the app lets it go. One that is not
 *    ENDED is claimed first (the holder's take, for one with the session
 *    helper), so no copy of it is left with the helper to hand in later, and
 *    none is being typed; one that cannot be claimed now (offered, being
 *    typed, or with a helper the app cannot reach) is not dismissed. A claim
 *    after that answers "done", so the app does not type it later.
 *
 * Listed (fix round 1, review MAJOR 1; plan section 3.4, "a decision that is
 * waiting or offered shows on the tab and on the canvas front page, with its
 * reason", and the route table's "Shown while held: yes"): every decision the
 * record has not delivered: waiting (with the route's reason, S21 and S25, or
 * the holder's), offered, failed, or ENDED. It leaves the list when it
 * reaches the agent. Both actions act only on a listed decision of that
 * session; any other key is refused.
 *
 * A closed tab (fix round 1, review MAJOR 3; plan section 3.4, "If that tab
 * has ended, the canvas says so and offers Copy"): its ENDED decisions have no
 * tab and no canvas pane of their own, so the canvas front page of the
 * project's other tabs lists them (closedTabDecisionNoticesFor), with Copy and
 * Dismiss after Copy (an ENDED one leaves the record at once), and no Send
 * again: no session of that conversation runs any more. ENDED items are kept
 * with no end (decision-inbox.ts), so without this they would stay in the
 * record, unseen, for good.
 */
import { decisionInbox, isDelivered, type DecisionInboxRecordItem } from './decision-inbox'
import { sendDecisionAgain } from './canvas-marker-delivery'
import { DECISION_NOTICES_MAX, type CanvasDecisionNotice, type ClosedTabDecisionNotice } from '../../shared/canvas-decision-notice'

function undelivered(sessionId: string): DecisionInboxRecordItem[] {
  const inbox = decisionInbox()
  if (!inbox) return []
  return inbox.list(sessionId).filter((i) => !isDelivered(i.state))
}

function noticeOf(i: DecisionInboxRecordItem): CanvasDecisionNotice {
  return {
    key: i.key,
    line: i.line,
    ...(i.reason ? { reason: i.reason } : {}),
    ended: i.ended === true,
    ...(i.state === 'offered' && i.ended !== true ? { offered: true } : {}),
    ...(i.place === 'holder' && i.ended !== true ? { withHolder: true } : {}),
    ...(i.canvasId ? { canvasId: i.canvasId } : {}),
  }
}

/** The session's decisions that have not reached its agent, oldest first. */
export function decisionNoticesFor(sessionId: string): CanvasDecisionNotice[] {
  return undelivered(sessionId).slice(0, DECISION_NOTICES_MAX).map(noticeOf)
}

/** The review ids of each canvas whose decision the record has not
 *  delivered (ENDED ones too: the agent did not get them), for the Library's
 *  owed words (canvas-library-rows.ts undeliveredReviewsOf). */
export function undeliveredReviewsByCanvas(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  const inbox = decisionInbox()
  if (!inbox) return out
  for (const i of inbox.all()) {
    if (isDelivered(i.state) || !i.canvasId || !i.key.startsWith(`${i.canvasId}:`)) continue
    const reviewId = i.key.slice(i.canvasId.length + 1)
    if (!/^R[0-9]{1,9}$/.test(reviewId)) continue
    const set = out.get(i.canvasId) ?? new Set<string>()
    set.add(reviewId)
    out.set(i.canvasId, set)
  }
  return out
}

const listedItem = (sessionId: string, key: string): DecisionInboxRecordItem | undefined =>
  undelivered(sessionId).find((i) => i.key === key)

/** Send again: true when it was handed to the typing. Never for one offered
 *  (a reply that carries it is open). */
export function sendDecisionNoticeAgain(sessionId: string, key: string): boolean {
  const item = listedItem(sessionId, key)
  if (!item || (item.state === 'offered' && item.ended !== true)) return false
  return sendDecisionAgain(sessionId, key)
}

/** Dismiss after Copy: true when it left the record. One not ENDED is
 *  claimed first; one that cannot be claimed now stays (false). */
export async function dismissDecisionNotice(sessionId: string, key: string): Promise<boolean> {
  const inbox = decisionInbox()
  const item = listedItem(sessionId, key)
  if (!inbox || !item) return false
  if (item.ended !== true) {
    const answer = await inbox.claim(sessionId, key)
    // 'wait': a reply that carries it is open, it is being typed, or it is
    // with a helper the app cannot reach now. It stays, shown.
    if (answer === 'wait') return false
  }
  inbox.remove(sessionId, key)
  return true
}

/**
 * The ENDED decisions of tabs that are closed, for the canvas front page of
 * `askingSessionId`'s tab: of sessions other than the asker that run no more
 * (`isSessionLive`: the PTY registry, the canvas Library's oracle), on a
 * canvas the asker's Library shows (`canvasVisible`: this project, under the
 * Library's own privacy rule), oldest first.
 */
export function closedTabDecisionNoticesFor(
  askingSessionId: string,
  isSessionLive: (sessionId: string) => boolean,
  canvasVisible: (canvasId: string) => boolean,
): ClosedTabDecisionNotice[] {
  const inbox = decisionInbox()
  if (!inbox) return []
  const out: ClosedTabDecisionNotice[] = []
  for (const i of inbox.all()) {
    if (out.length >= DECISION_NOTICES_MAX) break
    if (i.sessionId === askingSessionId || i.ended !== true || isDelivered(i.state) || !i.canvasId) continue
    if (isSessionLive(i.sessionId) || !canvasVisible(i.canvasId)) continue
    out.push({ ...noticeOf(i), sessionId: i.sessionId })
  }
  return out
}
