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
