// 2.1.3-beta.31 (planning #536, RC2; plan section 3.4, lane L7): the visible
// failure, main's half (canvas/decision-notices.ts) over the app's real record
// (decision-inbox.ts). Listed (fix round 1, review MAJOR 1; plan section 3.4,
// "Shown while held: yes" on every route): every decision the record has not
// delivered, waiting with its route's reason (S21, S25) or the holder's,
// offered, failed, or ENDED. Send again reaches the typing
// (sendDecisionAgain) for a listed decision, ENDED ones included, never for
// one offered; Dismiss after Copy removes a listed decision from the record
// (its first caller of remove()), claiming one on its way first, after which
// a claim answers "done" and nothing types it. Neither acts on another
// session's, nor on a key the notice does not list.
// A closed tab (fix round 1, review MAJOR 3): its ENDED decisions are listed for
// the front page of the project's other tabs (closedTabDecisionNoticesFor):
// another session's, not running, on a canvas the asker's Library shows; and
// Dismiss removes one at once.
// Mutants this must catch: ENDED items left out of the list; a waiting
// (gateway-off) decision left out; Send again for one offered; Dismiss that
// does not remove, or that removes one a claim holds without claiming it;
// either action on a key the notice does not list.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const sendAgain = vi.hoisted(() => vi.fn((_sid: string, _key: string) => true))
vi.mock('../../../src/main/canvas/canvas-marker-delivery', () => ({ sendDecisionAgain: sendAgain }))

const { startDecisionInbox, decisionInbox, _resetDecisionInboxForTest } = await import('../../../src/main/canvas/decision-inbox')
const { decisionNoticesFor, sendDecisionNoticeAgain, dismissDecisionNotice, closedTabDecisionNoticesFor } = await import('../../../src/main/canvas/decision-notices')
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
  it('one on its way is listed with its route\'s reason (gateway-off, S25); one that failed, with its own', async () => {
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    // Its reason says this tab has no hook reply to ride: it is typed at the
    // idle prompt, and shown while it waits, with why.
    expect(inbox().get(SID, a)?.reason).toBe('gateway-off')
    expect(decisionNoticesFor(SID)).toEqual([{ key: a, line: REVIEW, reason: 'gateway-off', ended: false, canvasId: CANVAS }])
    inbox().setReason(SID, a, 'busy-timeout')
    expect(decisionNoticesFor(SID)).toEqual([{ key: a, line: REVIEW, reason: 'busy-timeout', ended: false, canvasId: CANVAS }])
    expect(decisionNoticesFor(OTHER)).toEqual([])
  })

  it('each route\'s word is listed as the record keeps it (S21, S25)', () => {
    for (const why of ['usual-ssh', 'gateway-off', 'gateway-no-reply', 'no-gateway-hooks', 'restart-once', 'holder-no-inbox'] as const) {
      _resetDecisionInboxForTest()
      startDecisionInbox({ route: () => ({ route: 'none', why }), takesHookReply: () => true })
      const k = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
      expect(decisionNoticesFor(SID), why).toEqual([{ key: k, line: REVIEW, reason: why, ended: false, canvasId: CANVAS }])
    }
  })

  it('one offered in a reply is listed as offered; one with the holder, as with the holder', async () => {
    _resetDecisionInboxForTest()
    startDecisionInbox({ route: () => ({ route: 'gateway' }), takesHookReply: () => true })
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    expect(decisionNoticesFor(SID)).toEqual([{ key: a, line: REVIEW, ended: false, canvasId: CANVAS }])
    expect(inbox().replyFor(SID, 'Stop')?.keys).toEqual([a])
    expect(decisionNoticesFor(SID)).toEqual([{ key: a, line: REVIEW, ended: false, offered: true, canvasId: CANVAS }])
    // A holder that takes the put: the item is with it.
    _resetDecisionInboxForTest()
    startDecisionInbox({ route: () => ({ route: 'gateway' }), takesHookReply: () => true })
    const port = {
      put: vi.fn(async (key: string) => [{ key, state: 'held' as const, offers: 0 }]),
      take: vi.fn(async (keys: string[]) => keys.map((key) => ({ key, was: 'held' as const }))),
      list: vi.fn(async () => []),
      routed: () => true,
    }
    await inbox().attachHolder(SID, port)
    const h = inbox().file(SID, APPROVAL, CANVAS, undefined, { versionId: 'v3', verdict: 'approved' })
    await h.settled
    expect(decisionNoticesFor(SID)).toEqual([{ key: h.key, line: APPROVAL, ended: false, withHolder: true, canvasId: CANVAS }])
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

  it('for one waiting on its way: handed to the typing too', () => {
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    expect(sendDecisionNoticeAgain(SID, a)).toBe(true)
    expect(sendAgain).toHaveBeenCalledWith(SID, a)
  })

  it('never for one offered (a reply that carries it is open), another session\'s, or a key the notice does not list', () => {
    _resetDecisionInboxForTest()
    startDecisionInbox({ route: () => ({ route: 'gateway' }), takesHookReply: () => true })
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    inbox().replyFor(SID, 'Stop')
    expect(inbox().get(SID, a)?.state).toBe('offered')
    expect(sendDecisionNoticeAgain(SID, a)).toBe(false)
    expect(sendDecisionNoticeAgain(OTHER, a)).toBe(false)
    expect(sendDecisionNoticeAgain(SID, `${CANVAS}:R9`)).toBe(false)
    expect(sendAgain).not.toHaveBeenCalled()
  })
})

describe('Dismiss after Copy', () => {
  it('removes the decision from the record; a later claim answers "done", so nothing types it', async () => {
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    inbox().sessionEnded(SID)
    await expect(dismissDecisionNotice(SID, a)).resolves.toBe(true)
    expect(inbox().get(SID, a)).toBeUndefined()
    expect(decisionNoticesFor(SID)).toEqual([])
    await expect(inbox().claim(SID, a)).resolves.toBe('done')
  })

  it('one waiting is claimed first, then removed; one a claim holds (being typed) stays', async () => {
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    const b = inbox().file(SID, APPROVAL, CANVAS, undefined, { versionId: 'v3', verdict: 'approved' }).key
    // b is being typed: the typing's claim holds it.
    await expect(inbox().claim(SID, b)).resolves.toBe('go')
    await expect(dismissDecisionNotice(SID, b)).resolves.toBe(false)
    expect(inbox().get(SID, b)).toBeDefined()
    await expect(dismissDecisionNotice(SID, a)).resolves.toBe(true)
    expect(inbox().get(SID, a)).toBeUndefined()
  })

  it('one with the session helper is taken back from it before it leaves the record', async () => {
    _resetDecisionInboxForTest()
    startDecisionInbox({ route: () => ({ route: 'gateway' }), takesHookReply: () => true })
    const take = vi.fn(async (keys: string[]) => keys.map((key) => ({ key, was: 'held' as const })))
    const port = {
      put: vi.fn(async (key: string) => [{ key, state: 'held' as const, offers: 0 }]),
      take,
      list: vi.fn(async () => []),
      routed: () => true,
    }
    await inbox().attachHolder(SID, port)
    const h = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' })
    await h.settled
    expect(inbox().get(SID, h.key)?.place).toBe('holder')
    await expect(dismissDecisionNotice(SID, h.key)).resolves.toBe(true)
    expect(take).toHaveBeenCalledWith([h.key])
    expect(inbox().get(SID, h.key)).toBeUndefined()
  })

  it('never removes another session\'s, nor a key the notice does not list', async () => {
    const a = inbox().file(SID, REVIEW, CANVAS, undefined, { reviewId: 'R3' }).key
    await expect(dismissDecisionNotice(OTHER, a)).resolves.toBe(false)
    await expect(dismissDecisionNotice(SID, `${CANVAS}:R9`)).resolves.toBe(false)
    expect(inbox().get(SID, a)).toBeDefined()
  })
})

describe("a closed tab's decisions, for the front page of the project's other tabs", () => {
  const OTHER_CANVAS = 'fedcba9876543210fedcba98'
  const visible = (id: string) => id === CANVAS

  it('another session that runs no more: its ENDED decision on a canvas the asker sees is listed, with its session id', async () => {
    const a = inbox().file(OTHER, APPROVAL, CANVAS, undefined, { versionId: 'v3', verdict: 'approved' }).key
    inbox().sessionEnded(OTHER)
    expect(closedTabDecisionNoticesFor(SID, () => false, visible)).toEqual([
      { key: a, line: APPROVAL, reason: 'session-gone', ended: true, canvasId: CANVAS, sessionId: OTHER },
    ])
    // Dismiss, after Copy, by that session's id: it leaves the record.
    await expect(dismissDecisionNotice(OTHER, a)).resolves.toBe(true)
    expect(closedTabDecisionNoticesFor(SID, () => false, visible)).toEqual([])
  })

  it("not listed: the asker's own, one whose session still runs, one not ENDED, one on a canvas the asker does not see", () => {
    inbox().file(SID, APPROVAL, CANVAS, undefined, { versionId: 'v3', verdict: 'approved' })
    inbox().sessionEnded(SID)
    inbox().file(OTHER, REVIEW, CANVAS, undefined, { reviewId: 'R3' })
    expect(closedTabDecisionNoticesFor(SID, () => false, visible)).toEqual([])
    inbox().sessionEnded(OTHER)
    expect(closedTabDecisionNoticesFor(SID, (s) => s === OTHER, visible)).toEqual([])
    inbox().file('tab-three', reviewMarkerLineFor('R1', 1, OTHER_CANVAS), OTHER_CANVAS, undefined, { reviewId: 'R1' })
    inbox().sessionEnded('tab-three')
    expect(closedTabDecisionNoticesFor(SID, () => false, visible).map((n) => n.sessionId)).toEqual([OTHER])
  })
})
