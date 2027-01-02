// @vitest-environment jsdom
// What the Tokenomics page and its settings show for made-up figures, held byte for byte (tests/fixtures/
// figures-records): the labels, groups, notices and tooltips, the rendered filter bar, KPI row, chart, sessions table,
// session drawer and settings list, for every shape of figures the page gets, one with usage of an assistant the app
// has no package for among them.
//
// Host-safe: jsdom and the real stores, the preload API faked.
import '../../../src/renderer/providers/compose-at-load'
import { createElement } from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { expectRecord } from '../../fixtures/figures-records/record'
import {
  tkAccountLabel, tkAccountColourKey, tkAccountGroups, tkCostTooltip, tkUnpricedNotice, tkRereadNotice, tkKpiSplit, tkProvidersWithData,
  tkParseAccountValue, tkAccountValue, tkSeriesInRange, tkHeaderContext, tkFilesFailedNotice, tkTokenBreakdown,
} from '../../../src/renderer/components/tokenomics/tk-labels'
import { useTokenomicsStore } from '../../../src/renderer/stores/tokenomicsStore'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { FilterBar } from '../../../src/renderer/components/tokenomics/FilterBar'
import { KpiRow } from '../../../src/renderer/components/tokenomics/KpiRow'
import { CostOverTimeChart } from '../../../src/renderer/components/tokenomics/CostOverTimeChart'
import { SessionsTable } from '../../../src/renderer/components/tokenomics/SessionsTable'
import { SessionDetailDrawer } from '../../../src/renderer/components/tokenomics/SessionDetailDrawer'
import { TokenomicsSettings } from '../../../src/renderer/components/settings/TokenomicsSettings'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
// Days and hours are of local time.
process.env.TZ = 'UTC'

// ── Made-up accounts and figures ──────────────────────────────────────────────

const SNAPSHOT: any = {
  revision: 1,
  providers: [],
  identities: [
    { id: 'id-one', friendlyName: 'One', colourKey: 'slate-blue' },
    { id: 'id-two', friendlyName: 'Two', colourKey: 'pink' },
    { id: 'id-three', friendlyName: 'Three' },
    { id: 'id-four', friendlyName: 'Four', colourKey: 'violet' },
  ],
  accounts: [
    { id: 'acct-one', providerId: 'claude', identityId: 'id-one', lifecycle: 'active', authMethod: 'browser', external: false },
    { id: 'acct-key', providerId: 'codex', identityId: 'id-two', lifecycle: 'active', authMethod: 'apiKey', external: false },
    { id: 'acct-old', providerId: 'codex', identityId: 'id-three', lifecycle: 'archived', authMethod: 'browser', external: false },
    { id: 'acct-aaa', providerId: 'claude', identityId: 'id-four', lifecycle: 'active', authMethod: 'browser', external: false },
  ],
}
const present = (provider: string, accountKey: string): any => ({ provider, accountKey })
const CLAUDE_PRESENT = [present('claude', ''), present('claude', 'claude:acct-one'), present('claude', 'claude:acct-aaa'), present('claude', 'claude:acct-gone')]
const CODEX_PRESENT = [present('codex', ''), present('codex', 'codex:external'), present('codex', 'codex:acct-key'), present('codex', 'codex:acct-old')]
const OTHER_PRESENT = [present('other', ''), present('other', 'other:acct-x'), present('other', 'other:external')]

const T = (input: number, output = 0, cacheRead = 0, cacheWrite = 0): any => ({ input, output, cacheRead, cacheWrite, total: input + output + cacheRead + cacheWrite })
const K = (v: number, tokens = 1000): any => ({ lifeToDateCostUsd: v, last7dCostUsd: v / 10, prev7dCostUsd: v / 20, cacheEfficiencyPct: 40 + (v % 7), cacheSavingsUsd: v / 100, lifeToDateTokens: T(tokens, 2), last7dTokens: T(tokens / 10, 1) })
const day = (d: string, claude: number, codex: number): any => ({ day: d, costUsd: claude + codex, byProvider: { claude, codex }, tokens: T((claude + codex) * 100), tokensByProvider: { claude: claude * 100, codex: codex * 100 } })

function figures(claude: number, codex: number, over: Record<string, unknown> = {}): any {
  return {
    kpis: K(claude + codex, (claude + codex) * 10),
    kpisByProvider: { claude: K(claude, claude * 10), codex: K(codex, codex * 10) },
    dailySeries: [day('2026-12-30', claude / 2, codex / 4), day('2026-12-31', claude / 2, codex / 2)],
    modelSplit: [],
    unpriced: [],
    cacheSplit: { inputUsd: 1, outputUsd: 1, cacheReadUsd: 1, cacheCreateUsd: 1 },
    costByConfig: [{ configId: 'cfg-a', label: 'Alpha', costUsd: claude, sessions: 1 }, { configId: null, label: 'External / no config', costUsd: codex, sessions: 1 }],
    heatmap: [],
    ...over,
  }
}

const row = (sessionId: string, provider: string, model: string, accountKey: string, costUsd: number | null, over: Record<string, unknown> = {}): any => ({
  sessionId, provider, configId: 'cfg-a', configLabel: 'Alpha', model, costUsd, unpricedTokens: costUsd === null ? 5 : 0,
  inTok: 1500, outTok: 250, cacheReadTok: 12_000, cacheCreateTok: 40, msgCount: 3, lastTs: Date.parse('2026-12-31T09:30:00Z'), accountKey, ...over,
})
const CLAUDE_ROWS = [row('s-claude', 'claude', 'claude-opus-4-8', 'claude:acct-one', 12.5), row('s-claude-none', 'claude', 'claude-sonnet-4-6', '', 0.4, { configId: null, configLabel: '' })]
const CODEX_ROWS = [row('s-codex-key', 'codex', 'gpt-5.5', 'codex:acct-key', 1.25), row('s-codex-own', 'codex', 'gpt-5.3-codex', 'codex:external', 150), row('s-codex-none', 'codex', 'gpt-9.9-terra', '', null)]
const OTHER_ROWS = [row('s-other', 'other', 'other-model-1', 'other:acct-x', 2), row('s-other-none', 'other', 'other-model-1', '', null)]
const detail = (r: any): any => ({ ...r, firstTs: Date.parse('2026-12-30T08:00:00Z'), projectDir: 'C:/demo/alpha', byModel: [{ model: r.model, costUsd: r.costUsd, inTok: r.inTok, outTok: r.outTok, cacheReadTok: r.cacheReadTok, cacheCreateTok: r.cacheCreateTok, msgCount: r.msgCount }] })

interface Case { present: any[]; summary: any; rows: any[]; filter?: any; excluded?: string[]; rowsDrawn?: boolean }

const CASES: Record<string, Case> = {
  'one assistant, claude': { present: CLAUDE_PRESENT, summary: figures(100, 0), rows: CLAUDE_ROWS },
  'one assistant, codex': { present: CODEX_PRESENT, summary: figures(0, 30), rows: CODEX_ROWS },
  'both': { present: [...CLAUDE_PRESENT, ...CODEX_PRESENT], summary: figures(100, 30), rows: [...CLAUDE_ROWS, ...CODEX_ROWS] },
  'both, and usage of an assistant with no package': {
    present: [...CLAUDE_PRESENT, ...CODEX_PRESENT, ...OTHER_PRESENT],
    // Its usage is in the totals and in no split.
    summary: figures(100, 30, { kpis: K(132, 1320), unpriced: [{ model: 'other-model-1', provider: 'other', tokens: 5 }] }),
    rows: [...CLAUDE_ROWS, ...CODEX_ROWS, ...OTHER_ROWS],
    excluded: ['other:acct-x', 'codex:acct-key', 'claude:acct-one', 'unmarked'],
    rowsDrawn: true,
  },
  'only an assistant with no package': { present: OTHER_PRESENT, summary: figures(0, 0, { kpis: K(2, 20) }), rows: OTHER_ROWS },
  'nothing': { present: [], summary: figures(0, 0, { costByConfig: [], dailySeries: [] }), rows: [], rowsDrawn: true },
  'no price for one assistant': {
    present: [...CLAUDE_PRESENT, ...CODEX_PRESENT],
    summary: figures(100, 0, { unpriced: [{ model: 'gpt-9.9-terra', provider: 'codex', tokens: 220_000 }, { model: '<synthetic>', provider: 'claude', tokens: 0 }, { model: 'made-up-model-9', provider: 'claude', tokens: 1_400_000 }], dailySeries: [{ day: '2026-12-31', costUsd: 100, byProvider: { claude: 100, codex: 0 }, tokens: T(5000), tokensByProvider: { claude: 4000, codex: 1000 } }] }),
    rows: [...CLAUDE_ROWS, CODEX_ROWS[2]],
  },
  'an assistant chosen': { present: [...CLAUDE_PRESENT, ...CODEX_PRESENT], summary: figures(0, 30), rows: CODEX_ROWS, filter: { range: '7d', provider: 'codex' } },
  'an account chosen': { present: [...CLAUDE_PRESENT, ...CODEX_PRESENT], summary: figures(100, 0), rows: CLAUDE_ROWS, filter: { range: '30d', account: { provider: 'claude', key: 'claude:acct-one' } } },
}

// ── Rendering ─────────────────────────────────────────────────────────────────

let container: HTMLDivElement | null = null
let root: Root | null = null
function unmount(): void {
  if (!root) return
  act(() => { root!.unmount() })
  container!.remove()
  root = null
  container = null
}
afterEach(unmount)

/** The page's markup, a tag to a line; React's made ids are numbered in order of meeting. */
function lines(): string[] {
  const ids = new Map<string, string>()
  const html = container!.innerHTML.replace(/«r[0-9a-z]+»|_r_[0-9a-z]+_|:r[0-9a-z]+:/g, (id) => {
    if (!ids.has(id)) ids.set(id, `ID${ids.size + 1}`)
    return ids.get(id)!
  })
  return html.split(/(?=<)/)
}

function mount(el: ReturnType<typeof createElement>): void {
  unmount()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root!.render(el) })
}

const click = (testId: string | null, text?: string): void => {
  const within = testId ? container!.querySelector(`[data-testid="${testId}"]`)! : container!
  const button = [...within.querySelectorAll('button')].find((b) => !text || b.textContent === text)!
  act(() => { button.click() })
}

async function shown(c: Case): Promise<Record<string, unknown>> {
  const filter = c.filter ?? { range: 'all' }
  useProviderAccountsStore.setState({ snapshot: SNAPSHOT, loaded: true })
  useTokenomicsStore.setState({ summary: c.summary, accounts: c.present, filter, sessions: c.rows, selected: null, nextCursor: null, loadingSessions: false, loadingMore: false })
  ;(window as any).electronAPI = { ...((window as any).electronAPI ?? {}), tokenomics: { accounts: async () => c.present } }
  useSettingsStore.setState((s: any) => ({ settings: { ...s.settings, tokenomicsEnabled: true, tokenomicsExcludedAccounts: c.excluded ?? [] } }) as any)

  const chosen = filter.provider ?? filter.account?.provider
  const providers = tkProvidersWithData(c.present)
  const split = tkKpiSplit(c.summary, c.present, chosen)
  const series = tkSeriesInRange(split?.providers, c.summary.dailySeries)
  const tokenSeries = tkSeriesInRange(split?.providers, c.summary.dailySeries, 'tokens')
  const keys = [...new Set(c.present.map((a) => a.accountKey as string))]
  const labels = {
    providers,
    groups: tkAccountGroups(c.present, SNAPSHOT),
    groupsChosen: chosen ? tkAccountGroups(c.present, SNAPSHOT, chosen) : null,
    split: split ? { providers: split.providers, noPrice: split.noPrice } : null,
    series: series ?? null,
    tokenSeries: tokenSeries ?? null,
    accounts: keys.map((k) => ({ key: k, label: tkAccountLabel(SNAPSHOT, k), colour: tkAccountColourKey(SNAPSHOT, k) })),
    values: c.present.map((a) => ({ value: tkAccountValue(a.provider, a.accountKey), read: tkParseAccountValue(tkAccountValue(a.provider, a.accountKey)) })),
    tooltips: c.rows.map((r) => tkCostTooltip(r.provider, r.accountKey, SNAPSHOT, r.costUsd)),
    unpriced: tkUnpricedNotice(c.summary.unpriced),
    header: tkHeaderContext(c.summary.kpis.lifeToDateCostUsd, c.summary.machines),
    tokens: tkTokenBreakdown(c.summary.kpis.lifeToDateTokens),
  }

  const page: Record<string, unknown> = { labels }
  mount(createElement(FilterBar))
  page.filterBar = lines()
  mount(createElement(KpiRow, { kpis: c.summary.kpis, split }))
  page.kpis = lines()
  mount(createElement(CostOverTimeChart, { data: c.summary.dailySeries, series, tokenSeries }))
  page.chart = lines()
  if (tokenSeries) {
    click(null, 'Tokens')
    page.chartTokens = lines()
  }
  // A row and its drawer are drawn from the row alone: drawn once, for the case that holds every kind of row.
  if (c.rowsDrawn) {
    mount(createElement(SessionsTable))
    page.sessions = lines()
    page.drawers = c.rows.map((r) => {
      useTokenomicsStore.setState({ selected: detail(r) })
      mount(createElement(SessionDetailDrawer))
      return lines()
    })
    useTokenomicsStore.setState({ selected: null })
  }
  mount(createElement(TokenomicsSettings))
  await act(async () => { await Promise.resolve() })
  page.settings = lines()
  unmount()
  return page
}

describe('what the page shows for made-up figures', () => {
  it('is the record', async () => {
    const out: Record<string, unknown> = {}
    for (const [name, c] of Object.entries(CASES)) out[name] = await shown(c)
    out.notices = [
      tkRereadNotice({ stage: 'reread', done: 3, total: 12 }),
      tkRereadNotice({ stage: 'reread', done: 0, total: 0, counting: true }),
      tkRereadNotice({ stage: 'rebuild', done: 5, total: 20 }),
      tkRereadNotice(null),
      tkFilesFailedNotice(0),
      tkFilesFailedNotice(1),
      tkFilesFailedNotice(4),
      tkHeaderContext(null, true),
      tkHeaderContext(12.5, true),
    ]
    expectRecord('page.json', out)
  })
})
