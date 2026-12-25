// @vitest-environment jsdom
/**
 * TK1 (2.1.3-beta.39): the Tokenomics page tells main when it is on screen.
 *
 * The page's start (the store's init) says it is on screen BEFORE it asks for
 * the index status, so main holds the service first and the answer comes
 * from a worker that is watching. Its end (dispose: the page closed, hidden
 * by the page host, Tokenomics switched off in Settings, or the window
 * closed) says it is not. Off in Settings asks main for nothing, this
 * included. A main that refuses or does not know the channel leaves the page
 * working as before. The page and the Settings panel are not edited: the
 * store's init and dispose carry it.
 *
 * Host-safe: jsdom and the real stores; the preload API is faked and the
 * dashboard's parts are stand-ins.
 */
import { createElement, type ReactNode } from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { TkIndexStatus, TkSummary } from '../../../src/shared/types'

const part = vi.hoisted(() => (name: string) => () => createElement('div', { 'data-part': name }))
vi.mock('../../../src/renderer/components/tokenomics/KpiRow', () => ({ KpiRow: part('kpi') }))
vi.mock('../../../src/renderer/components/tokenomics/CostOverTimeChart', () => ({ CostOverTimeChart: part('chart') }))
vi.mock('../../../src/renderer/components/tokenomics/ModelCacheDonut', () => ({ ModelCacheDonut: part('donut') }))
vi.mock('../../../src/renderer/components/tokenomics/CostByConfig', () => ({ CostByConfig: part('by-config') }))
vi.mock('../../../src/renderer/components/tokenomics/SessionsTable', () => ({ SessionsTable: part('sessions') }))
vi.mock('../../../src/renderer/components/tokenomics/SessionDetailDrawer', () => ({ SessionDetailDrawer: part('drawer') }))
vi.mock('../../../src/renderer/components/tokenomics/ActivityHeatmap', () => ({ ActivityHeatmap: part('heatmap') }))
vi.mock('../../../src/renderer/components/tokenomics/FilterBar', () => ({ FilterBar: part('filters') }))
vi.mock('../../../src/renderer/components/tokenomics/GitHubCopilotCard', () => ({ GitHubCopilotCard: part('copilot') }))
vi.mock('../../../src/renderer/components/tokenomics/IndexingState', () => ({ IndexingState: part('indexing') }))
vi.mock('../../../src/renderer/components/PageFrame', () => ({
  default: ({ children }: { children: ReactNode }) => children,
}))

import TokenomicsPage from '../../../src/renderer/components/TokenomicsPage'
import { PageHost } from '../../../src/renderer/components/PageHost'
import { useTokenomicsStore } from '../../../src/renderer/stores/tokenomicsStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { useGitHubStore } from '../../../src/renderer/stores/githubStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const T0 = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
const SUMMARY = {
  kpis: { lifeToDateCostUsd: 20, last7dCostUsd: 2, prev7dCostUsd: 1, cacheEfficiencyPct: 50, cacheSavingsUsd: 1, lifeToDateTokens: T0, last7dTokens: T0 },
  kpisByProvider: {}, dailySeries: [], modelSplit: [], unpriced: [],
  cacheSplit: { inputUsd: 1, outputUsd: 1, cacheReadUsd: 1, cacheCreateUsd: 1 }, costByConfig: [], heatmap: [],
} as unknown as TkSummary
const COMPLETE: TkIndexStatus = { firstIndexComplete: true, indexing: false, filesDone: 1, filesTotal: 1, eventsTotal: 1, lastIndexAt: 1 }

const unsubs = { status: vi.fn(), progress: vi.fn(), complete: vi.fn() }
const api = {
  setOnScreen: vi.fn(async (_onScreen: boolean): Promise<void> => {}),
  indexStatus: vi.fn(async (): Promise<TkIndexStatus> => COMPLETE),
  onIndexStatus: vi.fn((_cb: unknown) => unsubs.status),
  onIndexProgress: vi.fn((_cb: unknown) => unsubs.progress),
  onIndexComplete: vi.fn((_cb: unknown) => unsubs.complete),
  summary: vi.fn(async (_f?: unknown) => SUMMARY),
  sessions: vi.fn(async () => ({ rows: [], nextCursor: null })),
  accounts: vi.fn(async () => []),
  sessionDetail: vi.fn(async () => null),
  rescan: vi.fn(async () => ({ ok: true })),
}
const github = { getAiUsage: vi.fn(async () => ({ report: null, status: 'ok', cycle: null })) }
/** The say-so calls, in order, as true or false. */
const said = (): boolean[] => api.setOnScreen.mock.calls.map((c) => c[0])

describe('the Tokenomics page tells main when it is on screen (TK1)', () => {
  let container: HTMLDivElement
  let root: Root
  const settle = async (): Promise<void> => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
  const setSettings = (over: Record<string, unknown>): void => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...over } as typeof DEFAULT_SETTINGS, isLoaded: true })
  }
  const show = async (shown: boolean): Promise<void> => {
    await act(async () => { root.render(createElement(PageHost, { shown }, createElement(TokenomicsPage))) })
    await settle()
  }

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    ;(window as any).electronAPI = { ...((window as any).electronAPI ?? {}), tokenomics: api, github }
    for (const f of Object.values(api)) f.mockClear()
    for (const f of Object.values(unsubs)) f.mockClear()
    api.setOnScreen.mockImplementation(async () => {})
    api.indexStatus.mockImplementation(async () => COMPLETE)
    useGitHubStore.setState({ aiUsage: null, aiUsageStatus: 'pending', aiUsageCycle: null })
    useTokenomicsStore.setState({ summary: null, accounts: [], indexStatus: null, filter: { range: 'all' }, sessions: [], selected: null, nextCursor: null, error: null, rescanning: false, _unsubs: [] })
    setSettings({})
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })

  it('opening says on screen first, once, and asks for the status after', async () => {
    await show(true)
    expect(said()).toEqual([true])
    expect(api.indexStatus).toHaveBeenCalledTimes(1)
    expect(api.setOnScreen.mock.invocationCallOrder[0]).toBeLessThan(api.indexStatus.mock.invocationCallOrder[0])
    // The page reads on, as it did.
    expect(container.querySelector('[data-part="kpi"]')).not.toBeNull()
  })

  it('closing says it is not on screen, and nothing is said after', async () => {
    await show(true)
    act(() => { root.unmount() })
    await settle()
    expect(said()).toEqual([true, false])
    expect(unsubs.status).toHaveBeenCalledTimes(1)
    expect(unsubs.progress).toHaveBeenCalledTimes(1)
    expect(unsubs.complete).toHaveBeenCalledTimes(1)
    // Mounted again for the next case's unmount.
    root = createRoot(container)
  })

  it('hidden by the page host says it is not on screen; shown again says it is', async () => {
    await show(true)
    expect(said()).toEqual([true])
    await show(false)
    expect(said()).toEqual([true, false])
    await show(true)
    expect(said()).toEqual([true, false, true])
    expect(api.setOnScreen.mock.invocationCallOrder[2]).toBeLessThan(api.indexStatus.mock.invocationCallOrder[1])
  })

  // The reader's place in the list (2.1.3-beta.40, One page tab): a hide and a
  // show runs the page's start again, which only reads the figures afresh; it
  // does not send the list back to its first page.
  describe('the rows the reader loaded (Load more) are kept across a hide and a show', () => {
    /** 120 rows in main's order; a row's cost is its place, until a case changes it. */
    const ALL = Array.from({ length: 120 }, (_, i) => ({ sessionId: `r${String(i).padStart(3, '0')}`, costUsd: i }))
    /** As main answers: `limit` rows after the cursor (its row place), and the cursor of the next. */
    const paged = async (q: { cursor?: { lastTs: number } | null; limit?: number }) => {
      const from = q.cursor ? q.cursor.lastTs : 0
      const rows = ALL.slice(from, from + (q.limit ?? 50))
      const next = from + rows.length
      return { rows, nextCursor: next < ALL.length ? { lastTs: next, sessionId: ALL[next - 1].sessionId } : null }
    }
    const rows = () => useTokenomicsStore.getState().sessions as unknown as Array<{ sessionId: string; costUsd: number }>
    const loadMore = async (): Promise<void> => { await act(async () => { await useTokenomicsStore.getState().loadMore() }); await settle() }

    beforeEach(() => {
      ALL.forEach((r, i) => { r.costUsd = i })
      api.sessions.mockImplementation(paged as never)
    })

    it('a page that is hidden and shown again has the rows it had, read afresh; only the figures change', async () => {
      await show(true)
      expect(rows()).toHaveLength(50)
      await loadMore()
      expect(rows()).toHaveLength(100)
      await show(false)
      // A row changed while the page was hidden.
      ALL[3].costUsd = 999
      await show(true)
      await settle()
      expect(rows().map((r) => r.sessionId)).toEqual(ALL.slice(0, 100).map((r) => r.sessionId))
      expect(rows()[3].costUsd).toBe(999)
      // The rest is still there to load.
      expect(useTokenomicsStore.getState().nextCursor).not.toBeNull()
      await loadMore()
      expect(rows()).toHaveLength(120)
      expect(useTokenomicsStore.getState().nextCursor).toBeNull()
    })

    it('more rows than one answer holds (past 200) are read in turn: the whole list is back', async () => {
      ALL.push(...Array.from({ length: 180 }, (_, i) => ({ sessionId: `r${String(120 + i).padStart(3, '0')}`, costUsd: 120 + i })))
      try {
        await show(true)
        for (let i = 0; i < 4; i++) await loadMore()
        expect(rows()).toHaveLength(250)
        await show(false)
        await show(true)
        await settle()
        expect(rows()).toHaveLength(250)
      } finally {
        ALL.length = 120
      }
    })

    it('a page closed and opened again starts from the first page', async () => {
      await show(true)
      await loadMore()
      expect(rows()).toHaveLength(100)
      act(() => { root.unmount() })
      await settle()
      root = createRoot(container)
      await show(true)
      await settle()
      expect(rows()).toHaveLength(50)
    })

    it('a pass that ends while the page is on screen reads the figures again and keeps the rows', async () => {
      await show(true)
      await loadMore()
      expect(rows()).toHaveLength(100)
      ALL[0].costUsd = 777
      const onComplete = api.onIndexComplete.mock.calls[0][0] as (e: { drained: boolean; firstIndex: boolean; filesFailed: number }) => void
      await act(async () => { onComplete({ drained: true, firstIndex: false, filesFailed: 0 }) })
      await settle()
      expect(rows()).toHaveLength(100)
      expect(rows()[0].costUsd).toBe(777)
    })

    it('a filter changed starts from the first page, as it always did', async () => {
      await show(true)
      await loadMore()
      expect(rows()).toHaveLength(100)
      await act(async () => { useTokenomicsStore.getState().setRange('7d') })
      await settle()
      expect(rows()).toHaveLength(50)
    })
  })

  // A list read in turn (past 200 rows is more than one answer) is one read
  // that takes time: a newer read must not be overwritten by it, and a page
  // that left must not go on asking.
  describe('a list read in turn: the newest read wins, and a hidden page asks for nothing more', () => {
    type Q = { from?: number; cursor?: { lastTs: number } | null; limit?: number }
    /** 300 rows for "all", and 300 rows for the last 7 days (the filter says which by its `from`). */
    const rowsOf = (tag: string) => Array.from({ length: 300 }, (_, i) => ({ sessionId: `${tag}${String(i).padStart(3, '0')}`, costUsd: i }))
    const ALL_ROWS = rowsOf('all-')
    const WEEK_ROWS = rowsOf('wk-')
    /** Main answers one question at a time, first in, first out, each after a short wait. */
    let chain: Promise<unknown> = Promise.resolve()
    const fifo = <T,>(fn: () => T): Promise<T> => {
      const p = chain.then(() => new Promise<void>((r) => setTimeout(r, 15))).then(fn)
      chain = p.catch(() => {})
      return p
    }
    const answer = async (q: Q) => {
      const src = q.from !== undefined ? WEEK_ROWS : ALL_ROWS
      const from = q.cursor ? q.cursor.lastTs : 0
      const rows = src.slice(from, from + (q.limit ?? 50))
      const next = from + rows.length
      return { rows, nextCursor: next < src.length ? { lastTs: next, sessionId: src[next - 1].sessionId } : null }
    }
    const rows = () => useTokenomicsStore.getState().sessions as unknown as Array<{ sessionId: string }>
    const wait = async (ms: number): Promise<void> => { await act(async () => { await new Promise((r) => setTimeout(r, ms)) }) }

    beforeEach(() => {
      chain = Promise.resolve()
      api.sessions.mockImplementation(((q: Q) => fifo(() => answer(q))) as never)
      api.summary.mockImplementation(((f: { from?: number }) => fifo(() => ({ ...SUMMARY, tag: f.from !== undefined ? '7d' : 'all' }))) as never)
    })

    afterEach(() => {
      api.sessions.mockImplementation((async () => ({ rows: [], nextCursor: null })) as never)
      api.summary.mockImplementation((async () => SUMMARY) as never)
    })

    /** The page open with 300 rows loaded, then hidden: the next show reads them back in turn (200, then 100). */
    const openWith300Hidden = async (): Promise<void> => {
      await show(true)
      // The first page has landed (on a loaded runner it takes longer than any fixed wait): loadMore does nothing before it.
      await act(async () => { await vi.waitFor(() => expect(useTokenomicsStore.getState().nextCursor).toBeTruthy()) })
      for (let i = 0; i < 5; i++) { await act(async () => { await useTokenomicsStore.getState().loadMore() }); await wait(20) }
      expect(rows()).toHaveLength(300)
      await show(false)
    }

    it('a filter changed while the rows are read back shows the new filter, not the older answer', async () => {
      await openWith300Hidden()
      await show(true)
      await act(async () => { useTokenomicsStore.getState().setRange('7d') })
      await wait(600)
      const s = useTokenomicsStore.getState()
      expect(s.filter.range).toBe('7d')
      expect((s.summary as unknown as { tag: string }).tag).toBe('7d')
      expect(rows()[0].sessionId).toBe('wk-000')
      expect(rows()).toHaveLength(50)
    })

    it('a page hidden while the rows are read back sends no more reads after it said it is off screen', async () => {
      await openWith300Hidden()
      await show(true)
      const atHide = api.sessions.mock.calls.length
      await show(false)
      await wait(600)
      // The read that was already asked for answers; nothing is asked after the hide.
      expect(atHide).toBeGreaterThan(0)
      expect(api.sessions.mock.calls.length).toBe(atHide)
      expect(said().at(-1)).toBe(false)
    })
  })

  // Round 2 of the review: dropping every older read, even one with the same
  // filter, starved the page. A pass can end every 0.75 s while sessions write;
  // if a read takes longer than that, every read was overtaken and nothing was
  // ever shown. An answer is dropped only when it is wrong to show (the filter
  // changed since it was asked, or the page left); a pass that ends while a
  // read of the same filter runs asks for ONE more read when it ends, so main
  // is never asked for two at once.
  describe('passes that end faster than one read: the figures still move, one read at a time', () => {
    type Ask = { tag: string; answer: () => void }
    let asks: Ask[] = []
    let live = 0
    let peak = 0
    let n = 0
    const complete = (): void => {
      const cb = api.onIndexComplete.mock.calls.at(-1)![0] as (e: { drained: boolean; firstIndex: boolean; filesFailed: number }) => void
      cb({ drained: true, firstIndex: false, filesFailed: 0 })
    }
    const tag = (): string | undefined => (useTokenomicsStore.getState().summary as unknown as { tag?: string } | null)?.tag
    /** Main answers the summary only when the test says so (the rows come at once). */
    const hold = (): void => {
      api.summary.mockImplementation((() => new Promise((resolve) => {
        live++
        peak = Math.max(peak, live)
        const t = `read-${++n}`
        asks.push({ tag: t, answer: () => { live--; resolve({ ...SUMMARY, tag: t }) } })
      })) as never)
    }
    const answerOldest = async (): Promise<void> => { await act(async () => { asks.shift()!.answer() }); await settle() }

    beforeEach(() => { asks = []; live = 0; peak = 0; n = 0 })
    afterEach(() => { api.summary.mockImplementation((async () => SUMMARY) as never) })

    it('four passes during one read ask for one more read, not four, and each answer is shown in turn', async () => {
      await show(true)
      hold()
      const before = api.summary.mock.calls.length
      await act(async () => { complete(); complete(); complete(); complete() })
      // One read is running; the other three passes are one more to come.
      expect(api.summary.mock.calls.length - before).toBe(1)
      await answerOldest()
      // The read that was running is not dropped: its figures are shown.
      expect(tag()).toBe('read-1')
      // The one more read was asked for after it ended, and only one.
      expect(api.summary.mock.calls.length - before).toBe(2)
      await act(async () => { complete() })
      expect(api.summary.mock.calls.length - before).toBe(2)
      await answerOldest()
      expect(tag()).toBe('read-2')
      // And the pass that came during that one is the last read.
      expect(api.summary.mock.calls.length - before).toBe(3)
      await answerOldest()
      expect(tag()).toBe('read-3')
      expect(api.summary.mock.calls.length - before).toBe(3)
      expect(peak).toBe(1)
      const s = useTokenomicsStore.getState()
      expect(s.loadingSummary).toBe(false)
      expect(s.loadingSessions).toBe(false)
    })

    it('a filter changed while a read runs: the older answer is dropped and the new read starts at once', async () => {
      await show(true)
      hold()
      await act(async () => { complete() })
      await act(async () => { useTokenomicsStore.getState().setRange('7d') })
      // Not held back behind the older read.
      expect(asks).toHaveLength(2)
      await act(async () => { asks[0].answer() })
      await settle()
      expect(tag()).not.toBe('read-1')
      await act(async () => { asks[1].answer() })
      await settle()
      expect(tag()).toBe('read-2')
      expect(useTokenomicsStore.getState().loadingSessions).toBe(false)
    })

    it('a page that left drops what it was reading and lets go of the spinner', async () => {
      await show(true)
      hold()
      await act(async () => { complete(); complete() })
      await show(false)
      await act(async () => { asks[0].answer() })
      await settle()
      expect(tag()).not.toBe('read-1')
      // The read that was running answered; no other read was asked, before the hide or after it.
      expect(asks).toHaveLength(1)
      expect(useTokenomicsStore.getState().loadingSummary).toBe(false)
      expect(useTokenomicsStore.getState().loadingSessions).toBe(false)
    })

    // Review round 3 (a nit of the recheck): a read that only a pass started, with
    // rows already shown, is not a reason to disable Load more. If every read takes
    // longer than the gap between passes, the next one starts the moment the last
    // ends, and the button would read Loading for as long as passes keep coming.
    describe('a read that only a pass started leaves Load more usable', () => {
      const ALL = Array.from({ length: 120 }, (_, i) => ({ sessionId: `r${String(i).padStart(3, '0')}`, costUsd: i }))
      const paged = async (q: { cursor?: { lastTs: number } | null; limit?: number }) => {
        const from = q.cursor ? q.cursor.lastTs : 0
        const rows = ALL.slice(from, from + (q.limit ?? 50))
        const next = from + rows.length
        return { rows, nextCursor: next < ALL.length ? { lastTs: next, sessionId: ALL[next - 1].sessionId } : null }
      }
      const rows = () => useTokenomicsStore.getState().sessions as unknown as Array<{ sessionId: string }>
      const flags = () => { const st = useTokenomicsStore.getState(); return { summary: st.loadingSummary, sessions: st.loadingSessions } }
      beforeEach(() => { api.sessions.mockImplementation(paged as never) })
      afterEach(() => { api.sessions.mockImplementation((async () => ({ rows: [], nextCursor: null })) as never) })

      it('with rows shown, a pass reads the figures again and Load more stays usable while it does', async () => {
        await show(true)
        expect(rows()).toHaveLength(50)
        hold()
        await act(async () => { complete() })
        expect(asks).toHaveLength(1)
        expect(flags()).toEqual({ summary: true, sessions: false })
        await answerOldest()
        expect(tag()).toBe('read-1')
        expect(flags()).toEqual({ summary: false, sessions: false })
      })

      it('passes one after another, each read taking its time: Load more is usable at every look', async () => {
        await show(true)
        hold()
        const looks: boolean[] = []
        for (let i = 0; i < 4; i++) {
          await act(async () => { complete() })
          looks.push(flags().sessions)
          await answerOldest()
          looks.push(flags().sessions)
        }
        expect(looks).toEqual(Array(8).fill(false))
      })

      it('Load more pressed during such a read: the rows it added are still there when the read answers', async () => {
        await show(true)
        hold()
        await act(async () => { complete() })
        await act(async () => { await useTokenomicsStore.getState().loadMore() })
        expect(rows()).toHaveLength(100)
        await answerOldest()
        // The figures are the read's, the list is the one the reader built: 100 rows, and the rest still to load.
        expect(tag()).toBe('read-1')
        expect(rows()).toHaveLength(100)
        expect(rows().map((r) => r.sessionId)).toEqual(ALL.slice(0, 100).map((r) => r.sessionId))
        expect(useTokenomicsStore.getState().nextCursor).toEqual({ lastTs: 100, sessionId: ALL[99].sessionId })
        // The next pass reads all 100 back.
        await act(async () => { complete() })
        await answerOldest()
        expect(rows()).toHaveLength(100)
      })

      it('a read that begins with no rows shown still reads Loading, and so does a changed filter', async () => {
        useTokenomicsStore.setState({ sessions: [], nextCursor: null })
        hold()
        await show(true)
        expect(flags().sessions).toBe(true)
        await answerOldest()
        expect(flags()).toEqual({ summary: false, sessions: false })
        expect(rows()).toHaveLength(50)
        await act(async () => { useTokenomicsStore.getState().setRange('7d') })
        expect(flags().sessions).toBe(true)
        await answerOldest()
        expect(flags().sessions).toBe(false)
      })

      it('a changed filter reads the first page: the rows the reader loaded are not kept for it', async () => {
        await show(true)
        hold()
        await act(async () => { useTokenomicsStore.getState().setRange('7d') })
        await answerOldest()
        expect(rows()).toHaveLength(50)
      })
    })

    it('Load more answered for a filter that was changed meanwhile adds nothing to the new list', async () => {
      await show(true)
      let answerMore: () => void = () => {}
      api.sessions.mockImplementation(((q: { cursor?: unknown; from?: number }) => q.cursor
        ? new Promise((resolve) => { answerMore = () => resolve({ rows: [{ sessionId: 'late-1' }], nextCursor: null }) })
        : Promise.resolve({ rows: [{ sessionId: q.from !== undefined ? 'wk-1' : 'all-1' }], nextCursor: q.from !== undefined ? null : { lastTs: 1, sessionId: 'all-1' } })) as never)
      await act(async () => { await useTokenomicsStore.getState().refresh() })
      await settle()
      let more!: Promise<void>
      await act(async () => { more = useTokenomicsStore.getState().loadMore() })
      await act(async () => { useTokenomicsStore.getState().setRange('7d') })
      await settle()
      await act(async () => { answerMore(); await more })
      expect((useTokenomicsStore.getState().sessions as unknown as Array<{ sessionId: string }>).map((r) => r.sessionId)).toEqual(['wk-1'])
      api.sessions.mockImplementation((async () => ({ rows: [], nextCursor: null })) as never)
    })
  })

  it('switched off in Settings says nothing, and asks main for nothing', async () => {
    setSettings({ tokenomicsEnabled: false })
    await show(true)
    expect(said()).toEqual([])
    expect(api.indexStatus).not.toHaveBeenCalled()
  })

  it('switched off while the page is open lets go; switched on again holds again', async () => {
    await show(true)
    expect(said()).toEqual([true])
    await act(async () => { setSettings({ tokenomicsEnabled: false }) })
    await settle()
    expect(said()).toEqual([true, false])
    await act(async () => { setSettings({ tokenomicsEnabled: true }) })
    await settle()
    expect(said()).toEqual([true, false, true])
  })

  it('a page closed before main has answered says it is not on screen after it said it is, and subscribes to nothing', async () => {
    let answer: (s: TkIndexStatus) => void = () => {}
    api.indexStatus.mockImplementation(() => new Promise<TkIndexStatus>((res) => { answer = res }))
    await show(true)
    act(() => { root.unmount() })
    await settle()
    expect(said()).toEqual([true, false])
    await act(async () => { answer(COMPLETE) })
    await settle()
    expect(api.onIndexStatus).not.toHaveBeenCalled()
    root = createRoot(container)
  })

  it('a main that refuses the say-so, or has no such channel, leaves the page reading as before', async () => {
    api.setOnScreen.mockImplementation(async () => { throw new Error('not from the app window') })
    await show(true)
    expect(container.querySelector('[data-part="kpi"]')).not.toBeNull()
    expect(api.summary).toHaveBeenCalledTimes(1)
    delete (api as { setOnScreen?: unknown }).setOnScreen
    try {
      await show(false)
      await show(true)
      expect(api.indexStatus).toHaveBeenCalledTimes(2)
    } finally {
      ;(api as { setOnScreen?: unknown }).setOnScreen = vi.fn(async (_onScreen: boolean): Promise<void> => {})
    }
  })
})
