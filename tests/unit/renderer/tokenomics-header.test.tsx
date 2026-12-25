// @vitest-environment jsdom
/**
 * 2.1.3-beta.34 (TK): the Tokenomics page header, as the user meets it, with
 * the real page frame.
 *
 * B2/B3: no page shows a Sentinel finding any more. Its header used to carry
 * a badge with the finding's own sentence, from a filter the Sentinel panel
 * had stopped using, so a leftover note the panel no longer listed sat there
 * for months. The title-bar Sentinel part is the one place a finding shows
 * (it is on every page and opens the panel, where the detail and Mute live).
 * Here the Sentinel store holds both a leftover tagged for this page and a
 * breaking finding tagged for it that the panel lists, with Sentinel on: the
 * header names neither.
 *
 * Host-safe: jsdom and the real stores; the preload API is faked and the
 * dashboard's parts are stand-ins.
 */
import { createElement } from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { TkAccountPresent, TkIndexStatus, TkSummary } from '../../../src/shared/types'
import type { SentinelStateSnapshot } from '../../../src/shared/sentinel-types'

const part = vi.hoisted(() => (name: string) => () => createElement('div', { 'data-part': name }))
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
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

import TokenomicsPage from '../../../src/renderer/components/TokenomicsPage'
import { useTokenomicsStore } from '../../../src/renderer/stores/tokenomicsStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { useSentinelStore } from '../../../src/renderer/stores/sentinelStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const T0 = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
const SUMMARY: TkSummary = {
  kpis: { lifeToDateCostUsd: 1234.5, last7dCostUsd: 10, prev7dCostUsd: 5, cacheEfficiencyPct: 50, cacheSavingsUsd: 1, lifeToDateTokens: T0, last7dTokens: T0 },
  kpisByProvider: {} as TkSummary['kpisByProvider'],
  dailySeries: [],
  modelSplit: [],
  unpriced: [],
  cacheSplit: { inputUsd: 1, outputUsd: 1, cacheReadUsd: 1, cacheCreateUsd: 1 },
  costByConfig: [],
  heatmap: [],
}
const PRESENT: TkAccountPresent[] = [{ provider: 'claude', accountKey: '' }]
const COMPLETE: TkIndexStatus = { firstIndexComplete: true, indexing: false, filesDone: 1, filesTotal: 1, eventsTotal: 1, lastIndexAt: 1 }
const api = {
  indexStatus: vi.fn(async (): Promise<TkIndexStatus> => COMPLETE),
  onIndexStatus: vi.fn(() => () => {}),
  onIndexProgress: vi.fn(() => () => {}),
  onIndexComplete: vi.fn(() => () => {}),
  summary: vi.fn(async () => SUMMARY),
  sessions: vi.fn(async () => ({ rows: [], nextCursor: null })),
  accounts: vi.fn(async () => PRESENT),
  sessionDetail: vi.fn(async () => null),
  rescan: vi.fn(async () => ({ ok: true as const })),
}

/** A leftover of the analysis before the rebuild, tagged for this page. */
const LEFTOVER_SENTENCE = 'Opus 4.7 is now available; the model registry already covers it.'
/** A breaking finding tagged for this page that the panel lists. */
const BREAKING_SENTENCE = 'Needs Claude Code 9.9.9+ for the usage index.'
const SNAP: SentinelStateSnapshot = {
  lastSeenCcVersion: '2.1.251', analyzing: false, lastAnalysisAt: 1, lastAnalysisError: null,
  findings: [
    { id: 'cc:2.1.177:4', kind: 'compat', severity: 'info', title: 'Opus 4.7 added', evidence: '- Added Opus 4.7', affectedFeature: 'tokenomics', badgeText: LEFTOVER_SENTENCE, status: 'open', createdAt: 1 },
    { id: 'minver:tk-index', kind: 'compat', severity: 'high', title: 'Claude Code 2.1.251 is older than required for: tokenomics', evidence: 'index contract', affectedFeature: 'tokenomics', badgeText: BREAKING_SENTENCE, status: 'open', createdAt: 2 },
  ],
}

describe('the Tokenomics header (2.1.3-beta.34, TK)', () => {
  let container: HTMLDivElement
  let root: Root
  const settle = async (): Promise<void> => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
  /** The header strip: the page frame's first row. */
  const header = (): string => (container.firstElementChild?.firstElementChild?.textContent ?? '')

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    ;(window as any).electronAPI = { ...((window as any).electronAPI ?? {}), tokenomics: api }
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, sentinelEnabled: true } as typeof DEFAULT_SETTINGS, isLoaded: true })
    useSentinelStore.setState({ snap: SNAP })
    useTokenomicsStore.setState({ summary: null, accounts: [], indexStatus: null, filter: { range: 'all' }, sessions: [], selected: null, nextCursor: null, error: null, _unsubs: [] })
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
    useSentinelStore.setState({ snap: null })
  })

  it('carries no Sentinel finding, a leftover or a breaking one, with Sentinel on (B2, B3)', async () => {
    await act(async () => { root.render(createElement(TokenomicsPage)) })
    await settle()
    expect(header()).toContain('Tokenomics')
    expect(container.textContent).not.toContain(LEFTOVER_SENTENCE)
    expect(container.textContent).not.toContain(BREAKING_SENTENCE)
    expect(container.textContent).not.toContain('Opus 4.7 added')
    expect(container.textContent).not.toContain('older than required')
  })

  // TK3: the page counts the usage on this computer only (another machine's
  // sessions, over SSH or through the session helper, are not read yet), and
  // its header says so as a state: This computer, never a sentence.
  it('says its scope as a state, This computer, before and beside the life-to-date cost (TK3)', async () => {
    const DOT = String.fromCharCode(0xb7)
    await act(async () => { root.render(createElement(TokenomicsPage)) })
    await settle()
    expect(header()).toContain(`This computer ${DOT} $1234.50 life-to-date`)
    // Before the figures are in: the scope alone.
    act(() => { useTokenomicsStore.setState({ summary: null }) })
    expect(header()).toMatch(/This computer$/)
  })

  it('says This computer and machines only while the figures hold usage of a machine', async () => {
    useHostAccountsStore.setState({ machines: [{ did: 'a'.repeat(32), label: 'build-box', target: 'dev@build-box.lan:22' }] as never })
    await act(async () => { root.render(createElement(TokenomicsPage)) })
    await settle()
    expect(header()).toContain(`This computer ${String.fromCharCode(0xb7)} $1234.50 life-to-date`)
    useHostAccountsStore.setState({ machines: [] })
    act(() => { useTokenomicsStore.setState({ summary: { ...useTokenomicsStore.getState().summary!, machines: true } }) })
    expect(header()).toContain(`This computer and machines ${String.fromCharCode(0xb7)} $1234.50 life-to-date`)
  })

  it('says nothing of its scope while Tokenomics is off (TK3)', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, sentinelEnabled: true, tokenomicsEnabled: false } as typeof DEFAULT_SETTINGS, isLoaded: true })
    await act(async () => { root.render(createElement(TokenomicsPage)) })
    await settle()
    expect(header()).toBe('Tokenomics')
    expect(container.textContent).not.toContain('This computer')
    // TK9 (#565): the off panel is its state and its action, no explanation.
    expect(container.querySelector('[data-testid="tk-off"]')?.textContent).toBe('Tokenomics is offTurn on')
  })

  it('says the transcripts it could not read as a state (TK9)', async () => {
    api.indexStatus.mockImplementationOnce(async () => ({ ...COMPLETE, filesFailed: 2 }))
    await act(async () => { root.render(createElement(TokenomicsPage)) })
    await settle()
    expect(container.textContent).toContain('2 transcripts not read')
    expect(container.textContent).not.toContain('could not be read')
  })
})
