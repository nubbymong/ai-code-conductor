/**
 * 2.1.3-beta.31 (planning #536, lane L7): canvas:agentMarker carries the
 * decision its line tells (`ref`: a review id, or a version id with its
 * verdict), so the app's decision record keys it by its canvas and review
 * rather than by the line's words; and a line that names a canvas must name
 * the one the marker is filed on (the one its session owns, checked first).
 * Fix round 1 (review MINOR): a ref that names another decision than its
 * line names is refused ('ref-mismatch'), and the record keys a line of the
 * new shapes by what it names when no ref came (decisionKeyOf reads
 * markerRefOf first), so one review is never filed under two keys.
 * Mutants this must catch: the ref dropped on its way to the record; a line
 * naming another canvas delivered; a ref of another shape let through; a ref
 * that disagrees with its line let through; the new review line keyed by a
 * digest of its words.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { IPC } from '../../../src/shared/ipc-channels'
import { approvalMarkerLineFor, reviewMarkerLineFor } from '../../../src/shared/canvas-marker-line'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn),
    on: () => {},
  },
  BrowserWindow: vi.fn(),
}))

const link = vi.hoisted(() => ({ allowed: vi.fn(() => ({ ok: true }) as { ok: true } | { ok: false; reason: string }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', async (importOriginal) => {
  const real = (await importOriginal()) as Record<string, unknown>
  return { ...real, canvasArtifactMutationAllowed: (...a: unknown[]) => link.allowed(...(a as [])) }
})

/** Every argument the record and queue were handed. */
const delivery = vi.hoisted(() => ({ deliver: vi.fn((..._a: unknown[]) => 'sent' as const) }))
vi.mock('../../../src/main/canvas/canvas-marker-delivery', () => ({
  deliverCanvasMarker: (...a: unknown[]) => delivery.deliver(...a),
  forgetCanvasMarkers: vi.fn(),
  startCanvasMarkerQueue: vi.fn(),
}))

const { registerCanvasHandlers } = await import('../../../src/main/ipc/canvas-handlers')
const { decisionKeyOf } = await import('../../../src/main/canvas/decision-inbox')

const SID = 'a1b2c3d4e5f6a7b8c9d0e1f2'
const CID = 'c1c2c3c4c5c6c7c8c9c0d1d2'
const OTHER = 'd1d2d3d4d5d6d7d8d9d0e1e2'
const APP_FRAME = {}
const APP_WIN = { isDestroyed: () => false, webContents: { mainFrame: APP_FRAME, send: () => {} } }
const APP_EVENT = { sender: APP_WIN.webContents, senderFrame: APP_FRAME }
const invoke = (args: unknown): unknown => handlers.get(IPC.CANVAS_AGENT_MARKER)!(APP_EVENT as never, args)

beforeEach(() => {
  handlers.clear()
  vi.clearAllMocks()
  link.allowed.mockReturnValue({ ok: true })
  registerCanvasHandlers(() => APP_WIN as never)
})

describe('the decision rides along to the record', () => {
  it('a review\'s ref, as the renderer names it', async () => {
    const line = reviewMarkerLineFor('R3', 5, CID)
    expect(await invoke({ sessionId: SID, canvasId: CID, line, ref: { reviewId: 'R3' } })).toEqual({ delivery: 'sent' })
    expect(delivery.deliver).toHaveBeenCalledWith(SID, line, CID, { reviewId: 'R3' })
  })

  it('an approval\'s ref, as the renderer names it', async () => {
    const line = approvalMarkerLineFor('v3', CID)
    await invoke({ sessionId: SID, canvasId: CID, line, ref: { versionId: 'v3', verdict: 'approved' } })
    expect(delivery.deliver).toHaveBeenCalledWith(SID, line, CID, { versionId: 'v3', verdict: 'approved' })
  })

  it('read out of a line of the new shapes when no ref came', async () => {
    await invoke({ sessionId: SID, canvasId: CID, line: reviewMarkerLineFor('R12', 1, CID) })
    expect(delivery.deliver).toHaveBeenLastCalledWith(SID, reviewMarkerLineFor('R12', 1, CID), CID, { reviewId: 'R12' })
    await invoke({ sessionId: SID, canvasId: CID, line: approvalMarkerLineFor('v9', CID) })
    expect(delivery.deliver).toHaveBeenLastCalledWith(SID, approvalMarkerLineFor('v9', CID), CID, { versionId: 'v9', verdict: 'approved' })
  })

  it('a line of another shape with no ref goes as before, keyed by the record from its words', async () => {
    const line = 'Approved v7 on the canvas · canvas_version_verdict recorded'
    await invoke({ sessionId: SID, canvasId: CID, line })
    expect(delivery.deliver).toHaveBeenCalledWith(SID, line, CID)
  })
})

describe('what is refused', () => {
  it('a line naming a canvas other than the one it is filed on, after the ownership check, and nothing delivered', async () => {
    const r = await invoke({ sessionId: SID, canvasId: CID, line: reviewMarkerLineFor('R1', 1, OTHER), ref: { reviewId: 'R1' } })
    expect(link.allowed).toHaveBeenCalledWith(SID, CID)
    expect(r).toEqual({ delivery: 'refused', reason: 'canvas-mismatch' })
    expect(delivery.deliver).not.toHaveBeenCalled()
  })

  it('a ref that names another decision than its line names, and nothing delivered', async () => {
    const review = reviewMarkerLineFor('R3', 5, CID)
    const approval = approvalMarkerLineFor('v3', CID)
    for (const [line, ref] of [
      [review, { reviewId: 'R4' }],
      [review, { versionId: 'v3', verdict: 'approved' }],
      [approval, { versionId: 'v4', verdict: 'approved' }],
      [approval, { reviewId: 'R3' }],
    ] as const) {
      expect(await invoke({ sessionId: SID, canvasId: CID, line, ref }), JSON.stringify(ref)).toEqual({ delivery: 'refused', reason: 'ref-mismatch' })
    }
    expect(delivery.deliver).not.toHaveBeenCalled()
  })

  it('a ref of any other shape is rejected outright', async () => {
    const line = reviewMarkerLineFor('R1', 1, CID)
    for (const ref of [
      { reviewId: 'R1', versionId: 'v1' },
      { reviewId: '1' },
      { versionId: 'v1' },
      { versionId: 'v1', verdict: 'rejected' },
      { versionId: 'v1', verdict: 'approved', extra: true },
      'R1',
    ]) {
      await expect(Promise.resolve().then(() => invoke({ sessionId: SID, canvasId: CID, line, ref }))).rejects.toThrow()
    }
    expect(delivery.deliver).not.toHaveBeenCalled()
  })
})

describe('the record keys a line by what it names when no ref came', () => {
  it('the new review and approval lines, for the canvas they are filed on', () => {
    expect(decisionKeyOf(CID, reviewMarkerLineFor('R3', 5, CID))).toBe(`${CID}:R3`)
    expect(decisionKeyOf(CID, approvalMarkerLineFor('v7', CID))).toBe(`${CID}:v7:approved`)
    // The same key the ref gives, so one review is one item.
    expect(decisionKeyOf(CID, reviewMarkerLineFor('R3', 5, CID))).toBe(decisionKeyOf(CID, 'any words', { reviewId: 'R3' }))
    // A line naming another canvas is not read as this one's review.
    expect(decisionKeyOf(CID, reviewMarkerLineFor('R3', 5, OTHER))).toMatch(new RegExp(`^${CID}:x[0-9a-f]{16}$`))
    // The older words still key as before.
    expect(decisionKeyOf(CID, 'Review #3 - 5 notes - canvas_review R3')).toBe(`${CID}:R3`)
  })
})
