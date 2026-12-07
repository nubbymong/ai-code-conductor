// 2.1.3-beta.31 (planning #536, RC2; plan section 3.4, lane L7): the visible
// failure, main's half (canvas/decision-notices.ts) over the app's real record
// (decision-inbox.ts). Listed: each decision the record keeps undelivered
// with a reason, or ENDED; one merely on its way is not. Send again reaches
// the typing (sendDecisionAgain) for a listed decision, ENDED ones included;
// Dismiss after Copy removes a listed decision from the record (its first
// caller of remove()), after which a claim answers "done" and nothing types
// it. Neither acts on a decision on its way, nor on another session's.
// Mutants this must catch: ENDED items left out of the list; Dismiss that does
// not remove; either action on a key the notice does not list.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const sendAgain = vi.hoisted(() => vi.fn((_sid: string, _key: string) => true))
vi.mock('../../../src/main/canvas/canvas-marker-delivery', () => ({ sendDecisionAgain: sendAgain }))

const { startDecisionInbox, decisionInbox, _resetDecisionInboxForTest } = await import('../../../src/main/canvas/decision-inbox')
const { decisionNoticesFor, sendDecisionNoticeAgain, dismissDecisionNotice } = await import('../../../src/main/canvas/decision-notices')
const { reviewMarkerLineFor, approvalMarkerLineFor } = await import('../../../src/shared/canvas-marker-line')

const SID = 'tab-one'
const OTHER = 'tab-two'
const CANVAS = '0123456789abcdef01234567'
const REVIEW = reviewMarkerLineFor('R3', 5, CANVAS)
const APPROVAL = approvalMarkerLineFor('v3', CANVAS)

beforeEach(() => {
  _resetDecisionInboxForTest()
  sendAgain.mockClear()
  // No holder and no gateway: every decision is the app's, waiting.
  startDecisionInbox({ route: () => ({ route: 'none', why: 'gateway-off' }), takesHookReply: () => true })
})

const inbox = () => decisionInbox()!

describe('the list', () => {
  it('one on its way is not a failure; one with a reason is, with that reason', async () => {
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    // Its reason says only that this tab has no hook reply to ride: it is
    // typed at the idle prompt as usual, so it is on its way, not failed.
    expect(inbox().get(SID, a)?.reason).toBe('gateway-off')
    expect(decisionNoticesFor(SID)).toEqual([])
    inbox().setReason(SID, a, 'busy-timeout')
    expect(decisionNoticesFor(SID)).toEqual([{ key: a, line: REVIEW, reason: 'busy-timeout', ended: false, canvasId: CANVAS }])
    expect(decisionNoticesFor(OTHER)).toEqual([])
  })

  it('an ENDED one (its session ended first) is listed, with session-gone', () => {
    const a = inbox().file(SID, APPROVAL, CANVAS, undefined, { versionId: 'v3', verdict: 'approved' }).key
    inbox().sessionEnded(SID)
    expect(decisionNoticesFor(SID)).toEqual([{ key: a, line: APPROVAL, reason: 'session-gone', ended: true, canvasId: CANVAS }])
  })

  it('a delivered one is not listed', async () => {
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    inbox().setReason(SID, a, 'busy-timeout')
    await expect(inbox().claim(SID, a)).resolves.toBe('go')
    inbox().delivered(SID, a, 'typed')
    expect(decisionNoticesFor(SID)).toEqual([])
  })
})

describe('Send again', () => {
  it('for an ENDED decision: handed to the typing (a claim, typed once the prompt is ready)', () => {
    const a = inbox().file(SID, APPROVAL, CANVAS, undefined, { versionId: 'v3', verdict: 'approved' }).key
    inbox().sessionEnded(SID)
    expect(sendDecisionNoticeAgain(SID, a)).toBe(true)
    expect(sendAgain).toHaveBeenCalledWith(SID, a)
  })

  it('never for one on its way, another session\'s, or a key the notice does not list', () => {
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    expect(sendDecisionNoticeAgain(SID, a)).toBe(false)
    inbox().setReason(SID, a, 'queue-full')
    expect(sendDecisionNoticeAgain(OTHER, a)).toBe(false)
    expect(sendDecisionNoticeAgain(SID, `${CANVAS}:R9`)).toBe(false)
    expect(sendAgain).not.toHaveBeenCalled()
  })
})

describe('Dismiss after Copy', () => {
  it('removes the decision from the record; a later claim answers "done", so nothing types it', async () => {
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    inbox().sessionEnded(SID)
    expect(dismissDecisionNotice(SID, a)).toBe(true)
    expect(inbox().get(SID, a)).toBeUndefined()
    expect(decisionNoticesFor(SID)).toEqual([])
    await expect(inbox().claim(SID, a)).resolves.toBe('done')
  })

  it('never removes one on its way, nor another session\'s', () => {
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    expect(dismissDecisionNotice(SID, a)).toBe(false)
    inbox().setReason(SID, a, 'busy-timeout')
    expect(dismissDecisionNotice(OTHER, a)).toBe(false)
    expect(inbox().get(SID, a)).toBeDefined()
  })
})
