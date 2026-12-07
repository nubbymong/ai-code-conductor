/**
 * 2.1.3-beta.31 (planning #536, lane L7): canvas:agentMarker carries the
 * decision its line tells (`ref`: a review id, or a version id with its
 * verdict), so the app's decision record keys it by its canvas and review
 * rather than by the line's words; and a line that names a canvas must name
 * the one the marker is filed on (the one its session owns, checked first).
 * Mutants this must catch: the ref dropped on its way to the record; a line
 * naming another canvas delivered; a ref of another shape let through.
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
