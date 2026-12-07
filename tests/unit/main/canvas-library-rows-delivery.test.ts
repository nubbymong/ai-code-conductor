// 2.1.3-beta.31 (planning #536, RC2; lane L7 fix round 1, review MINOR): the
// Library's and the front page's owed words come from review state ("N notes
// with the agent"), and a submitted round whose decision never reached the
// agent is not with it. buildLibraryRows words such a round by delivery when
// the app's record still holds its decision undelivered
// (undeliveredReviewsOf), and decision-notices.ts reads those review ids out
// of the record (undeliveredReviewsByCanvas), ENDED ones included, delivered
// ones and approvals not.
// Mutants this must catch: the words left as "with the agent" for a round the
// record holds undelivered; a delivered decision still counted; an approval's
// key read as a review.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const CANVAS = '0123456789abcdef01234567'
const SID = 'tab-one'

const h = vi.hoisted(() => ({ canvases: [] as unknown[], snapshot: null as unknown }))
vi.mock('../../../src/main/canvas/canvas-store', () => ({ listCanvasesForLibrary: () => h.canvases }))
vi.mock('../../../src/main/canvas/canvas-review-store', () => ({ getReviewSnapshotForCanvas: () => h.snapshot }))
vi.mock('../../../src/main/canvas/canvas-marker-delivery', () => ({ sendDecisionAgain: () => true }))

const { buildLibraryRows } = await import('../../../src/main/canvas/canvas-library-rows')
const { startDecisionInbox, decisionInbox, _resetDecisionInboxForTest } = await import('../../../src/main/canvas/decision-inbox')
const { undeliveredReviewsByCanvas } = await import('../../../src/main/canvas/decision-notices')
const { reviewMarkerLineFor, approvalMarkerLineFor } = await import('../../../src/shared/canvas-marker-line')

const AT = '2026-12-06T10:00:00.000Z'

/** One canvas whose round R1 (one open note, on a rejected v1) is with the agent. */
function withAgentCanvas(): void {
  h.canvases = [{
    state: {
      canvasId: CANVAS,
      sessionId: SID,
      title: 'Machines page',
      versions: [{ id: 'v1', mode: 'design', createdAt: AT, source: { mode: 'design', html: '<p>x</p>' }, verdict: { state: 'rejected', at: AT, by: 'user' } }],
    },
    createdAt: AT,
    ownedByThisSession: true,
    isActiveForThisSession: true,
  }]
  h.snapshot = {
    reviews: [{ id: 'R1', versionId: 'v1', status: 'submitted' }],
    annotations: [{ id: 'a1', reviewId: 'R1', versionId: 'v1', state: 'open', scope: 'general', note: 'the header wraps' }],
  }
}

beforeEach(() => {
  _resetDecisionInboxForTest()
  startDecisionInbox({ route: () => ({ route: 'none', why: 'gateway-no-reply' }), takesHookReply: () => true })
  withAgentCanvas()
})

describe('the owed words follow delivery', () => {
  it('a round with the agent: "with the agent"; one whose decision the record holds undelivered: "not yet with the agent"', () => {
    expect(buildLibraryRows({ askingSessionId: SID }).rows[0].owed).toBe('1 note with the agent')
    const rows = buildLibraryRows({ askingSessionId: SID, undeliveredReviewsOf: (id) => (id === CANVAS ? new Set(['R1']) : undefined) }).rows
    expect(rows[0].owed).toBe('1 note not yet with the agent')
    // Another round's decision undelivered does not change this one's words.
    expect(buildLibraryRows({ askingSessionId: SID, undeliveredReviewsOf: () => new Set(['R2']) }).rows[0].owed).toBe('1 note with the agent')
  })
})

describe("the record's undelivered reviews, per canvas", () => {
  it('a review decision not delivered (ENDED too) counts; a delivered one and an approval do not', async () => {
    const inbox = decisionInbox()!
    const r1 = inbox.file(SID, reviewMarkerLineFor('R1', 1, CANVAS), CANVAS, undefined, { reviewId: 'R1' }).key
    inbox.file(SID, approvalMarkerLineFor('v1', CANVAS), CANVAS, undefined, { versionId: 'v1', verdict: 'approved' })
    expect(undeliveredReviewsByCanvas()).toEqual(new Map([[CANVAS, new Set(['R1'])]]))
    inbox.sessionEnded(SID)
    expect(undeliveredReviewsByCanvas().get(CANVAS)).toEqual(new Set(['R1']))
    // Delivered (Send again, then typed): it no longer counts.
    expect(inbox.unpark(SID, r1)).toBe(true)
    await expect(inbox.claim(SID, r1)).resolves.toBe('go')
    inbox.delivered(SID, r1, 'typed')
    expect(undeliveredReviewsByCanvas().get(CANVAS)).toBeUndefined()
  })
})
