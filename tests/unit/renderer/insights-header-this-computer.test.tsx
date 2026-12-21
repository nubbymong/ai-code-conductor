// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// 2.1.3-beta.42 (lane PARI42, PR 7, D23): the Insights page says in its header that it covers THIS COMPUTER, in the words the
// Tokenomics page uses (tokenomics/tk-labels.ts TK_SCOPE), in both of its states: with reports, and before the first one.
//
// Insights reads the sessions of this computer only (src/main/insights-runner.ts runs Claude Code and Codex on the transcripts here);
// a session on another machine is not read, and the page used to say nothing of it. A state in the header is the way the app
// says it (Tokenomics' header: "This computer"), not a sentence. The words come from the one constant, so the two pages cannot
// drift, and the page's own source holds no second copy of them.
//
// Red before the change: neither header said it.

const noop = () => {}
const STABLE_SUMMARY = {
  kpis: { lifeToDateCostUsd: 0, last7dCostUsd: 0, prev7dCostUsd: 0, cacheEfficiencyPct: 0, cacheSavingsUsd: 0 },
  dailySeries: [],
  modelSplit: [{ model: 'claude-3-5-sonnet', costUsd: 1, tokens: 1 }],
  cacheSplit: { inputUsd: 0, outputUsd: 0, cacheReadUsd: 0, cacheCreateUsd: 0 },
  costByConfig: [],
  heatmap: [],
}

const st = vi.hoisted(() => ({ current: {} as any }))
vi.mock('../../../src/renderer/stores/insightsStore', () => ({
  useInsightsStore: (sel: any) => sel(st.current),
}))

beforeEach(() => {
  ;(globalThis as any).window.electronAPI = {
    insights: {
      getReport: vi.fn().mockResolvedValue(null),
      getKpis: vi.fn().mockResolvedValue(null),
    },
    tokenomics: { summary: vi.fn().mockResolvedValue(STABLE_SUMMARY) },
    shell: { openExternal: vi.fn() },
  }
})

import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react-dom/test-utils'
import InsightsPage from '../../../src/renderer/components/InsightsPage'
import { TK_SCOPE, tkHeaderContext } from '../../../src/renderer/components/tokenomics/tk-labels'

async function renderPage() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(<InsightsPage />) })
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  return { container, root }
}

function baseState(over: Record<string, unknown>) {
  return { selectRun: noop, status: 'idle', statusMessage: '', startInsights: noop, loadCatalogue: noop, error: null, ...over }
}

describe('D23: the Insights header says This computer, as Tokenomics does', () => {
  it('the words are Tokenomics\' own', () => {
    expect(TK_SCOPE).toBe('This computer')
    expect(tkHeaderContext(undefined)).toBe(TK_SCOPE)
  })

  it('with reports: the header names the scope and the count of reports', async () => {
    st.current = baseState({
      catalogue: { runs: [{ id: 'r1', status: 'complete', timestamp: 1716000000000 }, { id: 'r2', status: 'complete', timestamp: 1716000100000 }] },
      selectedRunId: 'r1',
    })
    const { container, root } = await renderPage()
    const text = container.textContent ?? ''
    expect(text).toContain(TK_SCOPE)
    expect(text).toContain('2 reports generated')
    // Once: a header that said it twice would be a sentence in the making.
    expect(text.split(TK_SCOPE)).toHaveLength(2)
    root.unmount(); container.remove()
  })

  it('before the first report: the empty state\'s header names the scope too', async () => {
    st.current = baseState({
      catalogue: { runs: [{ id: 'r1', status: 'failed', timestamp: 1716000000000, error: 'no usage data' }] },
      selectedRunId: null,
    })
    const { container, root } = await renderPage()
    const header = container.querySelector('h1')?.parentElement
    expect(header?.textContent ?? '').toContain(TK_SCOPE)
    expect(container.textContent ?? '').toContain('Last run failed')
    root.unmount(); container.remove()
  })

  it('with no catalogue at all: the same header', async () => {
    st.current = baseState({ catalogue: null, selectedRunId: null })
    const { container, root } = await renderPage()
    expect(container.querySelector('h1')?.parentElement?.textContent ?? '').toContain(TK_SCOPE)
    root.unmount(); container.remove()
  })

  it('the page takes the words from the one constant and holds no second copy', () => {
    const src = readFileSync(join(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'InsightsPage.tsx'), 'utf8').split('\r\n').join('\n')
    expect(src).toMatch(/import \{[^}]*\bTK_SCOPE\b[^}]*\} from '\.\/tokenomics\/tk-labels'/)
    expect(src).not.toMatch(/['"`]This computer['"`]/)
  })
})
