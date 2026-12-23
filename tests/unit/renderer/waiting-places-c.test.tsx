// @vitest-environment jsdom
/**
 * The places that wait, drawn in their waiting state (#823, WAIT42 PR 3): the pages (Insights, the usage page and
 * its table, the browser pane, the canvas pane, Setup). Each shows the part, in the form the registry
 * (waiting-places.test.tsx) names, with the word the place has, the light running, and none of the old looks.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import React from 'react'
import { act } from 'react'
import { startKit, putApi, expectPart, type Kit } from './waiting-places-kit'

let kit: Kit
afterEach(() => { kit.end() })

describe('Insights', () => {
  const run = { id: 'r1', timestamp: 1_700_000_000_000, status: 'complete', provider: 'claude' }
  async function page(state: Record<string, unknown>, api: Record<string, unknown> = {}) {
    putApi({ insights: { getReport: () => new Promise(() => undefined), getKpis: () => new Promise(() => undefined), ...api }, accountProfiles: { authInfo: async () => [] } })
    const { useInsightsStore } = await import('../../../src/renderer/stores/insightsStore')
    useInsightsStore.setState({ status: 'idle', statusMessage: null, error: null, batchActive: false, catalogue: { runs: [] } as never, selectedRunId: null, loadCatalogue: vi.fn(async () => undefined), ...state } as never)
    const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true } as never)
    const InsightsPage = (await import('../../../src/renderer/components/InsightsPage')).default
    await kit.draw(<InsightsPage />)
  }

  it('a run under way on a page with no report yet: a column with the step it is on', async () => {
    kit = startKit()
    await page({ status: 'extracting_kpis' })
    await kit.tick(300)
    expectPart(kit.host, 'column', 'Extracting KPIs', 'insights-wait')
  })

  it('a run under way beside the reports: the New run button\'s word with the line on its edge, there at once', async () => {
    kit = startKit()
    await page({ status: 'running', statusMessage: 'Reading sessions', catalogue: { runs: [run] }, selectedRunId: 'r1' })
    expectPart(kit.host, 'edge', 'Reading sessions', 'insights-run-wait')
  })

  it('a run under way that has no step to name yet: the New run button says Running, and the column says Generating insights', async () => {
    kit = startKit()
    await page({ status: 'running', catalogue: { runs: [run] }, selectedRunId: 'r1' })
    expectPart(kit.host, 'edge', 'Running', 'insights-run-wait')
    kit.end()
    kit = startKit()
    await page({ status: 'running' })
    await kit.tick(300)
    expectPart(kit.host, 'column', 'Generating insights', 'insights-wait')
  })

  it('a report that is read: a column in the middle of the page', async () => {
    kit = startKit()
    await page({ catalogue: { runs: [run] }, selectedRunId: 'r1' })
    await kit.tick(300)
    expectPart(kit.host, 'column', 'Loading report', 'insights-load-wait')
  })
})

describe('the usage page', () => {
  it('the summary on its way: one column where the cards will be', async () => {
    kit = startKit()
    const COMPLETE = { firstIndexComplete: true, indexing: false, filesDone: 1, filesTotal: 1, eventsTotal: 1, lastIndexAt: 1 }
    putApi({ tokenomics: { indexStatus: async () => COMPLETE, summary: () => new Promise(() => undefined), sessions: () => new Promise(() => undefined), accounts: () => new Promise(() => undefined) } })
    const { useTokenomicsStore } = await import('../../../src/renderer/stores/tokenomicsStore')
    const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true } as never)
    useTokenomicsStore.setState({ summary: null, accounts: [], indexStatus: COMPLETE, filter: { range: 'all' }, sessions: [], selected: null, nextCursor: null, error: null, loadingSummary: true } as never)
    const TokenomicsPage = (await import('../../../src/renderer/components/TokenomicsPage')).default
    await kit.draw(<TokenomicsPage />)
    await kit.tick(300)
    expectPart(kit.host, 'column', 'Loading', 'tk-summary-wait')
  })
})
