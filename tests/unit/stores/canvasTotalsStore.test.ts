/**
 * canvasTotalsStore -- the number that spans canvases (item 29): open reviews
 * summed over every canvas the session owns, read from `canvas:totals`: one
 * answer for all the window's tabs, with what each may resume.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { CanvasLibraryEntry, ResumableRow } from '../../../src/shared/canvas'

const h = vi.hoisted(() => ({ sessions: [{ id: 's1' }, { id: 's2' }] }))

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: { getState: () => ({ sessions: h.sessions }) },
}))

const { useCanvasTotalsStore, totalsFromEntries } = await import('../../../src/renderer/stores/canvasTotalsStore')
const totals = (window as any).electronAPI.canvas.totals as ReturnType<typeof vi.fn>

/** Main's answer: the same canvases and the same resumables for every session asked about. */
function answers(entries: unknown, resumables: unknown = []): void {
  totals.mockImplementation(async ({ sessionIds }: { sessionIds: string[] }) => ({
    bySessionId: Object.fromEntries(sessionIds.map((id) => [id, { entries, resumables }])),
  }))
}

const entry = (over: Partial<CanvasLibraryEntry>): CanvasLibraryEntry => ({
  canvasId: over.canvasId ?? 'c', versionCount: 1, createdAt: '2026-08-21T00:00:00Z', lastRenderedAt: '2026-08-21T00:00:00Z', ...over,
})

beforeEach(() => {
  useCanvasTotalsStore.getState().reset()
  totals.mockReset()
  answers([])
})

describe('totalsFromEntries', () => {
  it('counts only the canvases this session owns (or is showing), and sums their open reviews', () => {
    const t = totalsFromEntries([
      entry({ canvasId: 'a', ownedByThisSession: true, isActiveForThisSession: true, openReviewCount: 2 }),
      entry({ canvasId: 'b', ownedByThisSession: true, openReviewCount: 0 }),
      entry({ canvasId: 'c', ownedByThisSession: true, openReviewCount: 1 }),
      entry({ canvasId: 'x', openReviewCount: 7 }),                       // someone else's
      entry({ canvasId: 'y', ownedByOpenSession: true, openReviewCount: 3 }), // another open tile's
    ])
    // `resumables` is NOT a fold of the listing — it is a list of its own in the
    // answer and is merged in by `refresh`, so the pure fold
    // leaves it at zero. Asserted rather than relaxed, so a fold that started
    // inventing resumables out of library entries would fail here.
    expect(t).toEqual({ loaded: true, canvases: 3, openReviews: 3, withOpenReviews: 2, unknown: 0, onActive: 2, queue: 0, queueOnActive: 0, queueRows: [], resumables: 0, resumableRows: [] })
  })
  it('keeps "could not tell" apart from "nothing owed": an undefined count is unknown, never zero', () => {
    const t = totalsFromEntries([
      entry({ canvasId: 'a', ownedByThisSession: true, isActiveForThisSession: true, openReviewCount: 1 }),
      entry({ canvasId: 'b', ownedByThisSession: true }), // store unreadable -> count left undefined by main
    ])
    expect(t.canvases).toBe(2)
    expect(t.openReviews).toBe(1)
    expect(t.unknown).toBe(1)
  })
  it('a canvas the session is SHOWING but does not own still counts (the pane is on it)', () => {
    const t = totalsFromEntries([entry({ canvasId: 'a', isActiveForThisSession: true, openReviewCount: 4 })])
    expect(t).toMatchObject({ canvases: 1, openReviews: 4, onActive: 4 })
  })
  it('has no rule of its own for a signed-off canvas: main leaves it out of the answer', () => {
    const t = totalsFromEntries([entry({ canvasId: 'a', ownedByThisSession: true, completed: { by: 'user', at: '2026-08-21T00:00:00Z' } })])
    expect(t.canvases).toBe(1)
  })
  it('empty listing -> loaded, all zeros', () => {
    expect(totalsFromEntries([])).toEqual({ loaded: true, canvases: 0, openReviews: 0, withOpenReviews: 0, unknown: 0, onActive: 0, queue: 0, queueOnActive: 0, queueRows: [], resumables: 0, resumableRows: [] })
  })
})

describe('the queue (#364): review-needed + verdict-owed, one derivation', () => {
  it('C1: the queue is open versions ONLY — a round still open never counts', () => {
    const t = totalsFromEntries([
      entry({ canvasId: 'a', title: 'Tips', ownedByThisSession: true, isActiveForThisSession: true, openReviewCount: 1, awaitingReview: true, awaitingReviewAt: '2026-08-23T10:00:00Z' }),
      // A round with notes still open is not user debt (a submit carries the
      // verdict; piles settle on load) — b must NOT queue.
      entry({ canvasId: 'b', title: 'Sidebar', ownedByThisSession: true, openReviewCount: 1, lastRenderedAt: '2026-08-23T11:00:00Z' }),
      entry({ canvasId: 'c', ownedByThisSession: true, openReviewCount: 0 }),
    ])
    expect(t.queue).toBe(1)
    expect(t.queueOnActive).toBe(1)
    expect(t.queueRows.map((r) => `${r.canvasId}:${r.kind}`)).toEqual(['a:review'])
    expect(t.queueRows[0]).toMatchObject({ kind: 'review', at: '2026-08-23T10:00:00Z', onActive: true })
  })

  it('a canvas with a ready render AND an older open round counts ONCE (#470)', () => {
    const t = totalsFromEntries([
      entry({ canvasId: 'a', ownedByThisSession: true, isActiveForThisSession: true, openReviewCount: 1, awaitingReview: true, awaitingReviewAt: '2026-08-23T10:00:00Z' }),
    ])
    expect(t.queue).toBe(1)
    expect(t.queueOnActive).toBe(1)
    // One row per owing canvas, so the pill and the list agree; the ready
    // render (the newest ask) is the row shown.
    expect(t.queueRows).toHaveLength(1)
    expect(t.queueRows[0]).toMatchObject({ kind: 'review', at: '2026-08-23T10:00:00Z' })
  })

  it("someone else's canvas never enters the queue", () => {
    const t = totalsFromEntries([entry({ canvasId: 'x', awaitingReview: true })])
    expect(t.queue).toBe(0)
    expect(t.queueRows).toEqual([])
  })

  it('review-needed counts even when the review store is unreadable — it comes from the canvas record', () => {
    const t = totalsFromEntries([
      entry({ canvasId: 'a', ownedByThisSession: true, awaitingReview: true, awaitingReviewAt: '2026-08-23T10:00:00Z' }), // no counts joined
    ])
    expect(t.queue).toBe(1)
    expect(t.unknown).toBe(1)
  })

  it('rounds waiting on the AGENT do not count: openReviewCount alone moves nothing', () => {
    const t = totalsFromEntries([
      entry({ canvasId: 'a', ownedByThisSession: true, openReviewCount: 3 }),
    ])
    expect(t.queue).toBe(0)
  })
})

describe('refresh', () => {
  const of = (id: string) => useCanvasTotalsStore.getState().bySessionId[id]
  const owing = [entry({ canvasId: 'a', ownedByThisSession: true, openReviewCount: 2 })]

  it('asks main about the tab that asked alone, every open tab named as on screen', async () => {
    answers(owing)
    await useCanvasTotalsStore.getState().refresh('s1')
    expect(totals).toHaveBeenCalledTimes(1)
    expect(totals).toHaveBeenCalledWith({ sessionIds: ['s1'], openTileSessionIds: ['s1', 's2'] })
    expect(of('s1')).toMatchObject({ loaded: true, canvases: 1, openReviews: 2 })
    expect(of('s2'), 'another tab is not answered for').toBeUndefined()
  })
  it('a failed read keeps what was known rather than zeroing it', async () => {
    answers(owing)
    await useCanvasTotalsStore.getState().refresh('s1')
    totals.mockRejectedValue(new Error('boom'))
    await useCanvasTotalsStore.getState().refresh('s1')
    expect(of('s1').openReviews).toBe(2)
  })
  it('a failed FIRST read marks the tab that asked loaded (so its button stops asking) with zeros', async () => {
    totals.mockRejectedValue(new Error('boom'))
    await useCanvasTotalsStore.getState().refresh('s1')
    expect(of('s1')).toMatchObject({ loaded: true, openReviews: 0 })
    expect(of('s2'), 'a tab that did not ask may still ask').toBeUndefined()
  })
  it('an answer that is not one is a failed read', async () => {
    totals.mockResolvedValue(null)
    await useCanvasTotalsStore.getState().refresh('s1')
    expect(of('s1')).toMatchObject({ loaded: true, canvases: 0 })
  })
  it('lists that are not lists read as empty, not as a crash', async () => {
    answers(null, null)
    await useCanvasTotalsStore.getState().refresh('s1')
    expect(of('s1')).toMatchObject({ loaded: true, canvases: 0, resumables: 0, resumableRows: [] })
  })
})

describe('resumables (M4) — the ownerless work, beside what is owed', () => {
  const of = (id: string) => useCanvasTotalsStore.getState().bySessionId[id]
  const row = (over: Partial<ResumableRow>): ResumableRow => ({
    canvasId: 'r1', title: 'Login flow', kind: 'pack', noteCount: 6,
    lastRenderedAt: '2026-08-28T16:42:00Z', expectedOwnerSessionId: 'gone-1', ...over,
  })

  it('counts what comes back, one row each, in main\'s order', async () => {
    answers([], [row({}), row({ canvasId: 'r2' })])
    await useCanvasTotalsStore.getState().refresh('s1')
    expect(of('s1').resumables).toBe(2)
    expect(of('s1').resumableRows.map((r) => r.canvasId)).toEqual(['r1', 'r2'])
  })

  it('never folds into the queue — spare work is not owed work', async () => {
    answers([], [row({})])
    await useCanvasTotalsStore.getState().refresh('s1')
    expect(of('s1')).toMatchObject({ queue: 0, resumables: 1 })
  })

  it('a failed read keeps both: what is owed and what is spare', async () => {
    answers([entry({ canvasId: 'a', ownedByThisSession: true, awaitingReview: true })], [row({})])
    await useCanvasTotalsStore.getState().refresh('s1')
    totals.mockRejectedValue(new Error('boom'))
    await useCanvasTotalsStore.getState().refresh('s1')
    expect(of('s1')).toMatchObject({ queue: 1, resumables: 1 })
  })
})

describe('scheduleRefresh', () => {
  it('collapses a burst of pushes, for one tab or several, into ONE read', async () => {
    vi.useFakeTimers()
    try {
      const st = useCanvasTotalsStore.getState()
      st.scheduleRefresh('s1'); st.scheduleRefresh('s1'); st.scheduleRefresh('s1')
      st.scheduleRefresh('s2')
      expect(totals).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(200)
      expect(totals).toHaveBeenCalledTimes(1)
      expect(totals).toHaveBeenCalledWith({ sessionIds: ['s1', 's2'], openTileSessionIds: ['s1', 's2'] })
      // A later push asks again, about the tab it names alone.
      st.scheduleRefresh('s2')
      await vi.advanceTimersByTimeAsync(200)
      expect(totals).toHaveBeenCalledTimes(2)
      expect(totals).toHaveBeenLastCalledWith({ sessionIds: ['s2'], openTileSessionIds: ['s1', 's2'] })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a push that names a closed tab\'s session', () => {
  it('asks about every open tab, and never counts the closed one as on screen', async () => {
    const both = { sessionIds: ['s1', 's2'], openTileSessionIds: ['s1', 's2'] }
    vi.useFakeTimers()
    try {
      useCanvasTotalsStore.getState().scheduleRefresh('closed-tab')
      await vi.advanceTimersByTimeAsync(200)
      expect(totals).toHaveBeenCalledWith(both)
      useCanvasTotalsStore.getState().scheduleRefresh('s2')
      useCanvasTotalsStore.getState().scheduleRefresh('closed-tab')
      await vi.advanceTimersByTimeAsync(200)
      expect(totals).toHaveBeenCalledTimes(2)
      expect(totals).toHaveBeenLastCalledWith(both)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('eight tabs at a start', () => {
  it('make one read between them', async () => {
    const totals = vi.fn(async ({ sessionIds }: { sessionIds: string[] }) => ({
      bySessionId: Object.fromEntries(sessionIds.map((id) => [id, { entries: [], resumables: [] }])),
    }))
    ;(window as any).electronAPI.canvas.totals = totals
    h.sessions = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}` }))
    try {
      await Promise.all(h.sessions.map((t) => useCanvasTotalsStore.getState().refresh(t.id)))
      expect(totals).toHaveBeenCalledTimes(1)
      for (const t of h.sessions) expect(useCanvasTotalsStore.getState().bySessionId[t.id]?.loaded).toBe(true)
    } finally {
      h.sessions = [{ id: 's1' }, { id: 's2' }]
    }
  })
})
