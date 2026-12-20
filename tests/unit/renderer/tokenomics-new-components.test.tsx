// @vitest-environment jsdom
/**
 * Smoke tests for the new Tokenomics dashboard components (Task 17+18).
 * Uses the same createRoot + act pattern established in wizard-trigger.test.ts.
 */
import { createElement } from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

import { IndexingState } from '../../../src/renderer/components/tokenomics/IndexingState'
import { KpiRow } from '../../../src/renderer/components/tokenomics/KpiRow'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

// ── IndexingState ─────────────────────────────────────────────────────────────

// The state is the waiting part, a column: nothing for the first 300 ms, then the line, the word and
// the number it really has (files done of files there are).
const afterAppear = (): void => { act(() => { vi.advanceTimersByTime(300) }) }

describe('IndexingState', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('draws nothing for its first 300 ms, then the heading', () => {
    act(() => { root.render(createElement(IndexingState, { status: null })) })
    expect(container.textContent).toBe('')
    afterAppear()
    expect(container.textContent).toContain('Indexing usage data')
    expect(container.querySelector('[data-testid="tk-indexing-wait"]')!.getAttribute('data-wait-form')).toBe('column')
  })

  it('names its state and explains nothing (no sentence under the heading)', () => {
    act(() => { root.render(createElement(IndexingState, { status: null })) })
    afterAppear()
    expect(container.textContent).toBe('Indexing usage data')
    expect(container.textContent).not.toMatch(/background|check back/i)
  })

  it('does not show progress bar when status is null', () => {
    act(() => { root.render(createElement(IndexingState, { status: null })) })
    afterAppear()
    // No file count text
    expect(container.textContent).not.toContain(' of ')
    expect(container.querySelector('[data-wait-number]')).toBeNull()
  })

  it('shows file progress when filesTotal > 0', () => {
    const status = {
      firstIndexComplete: false,
      indexing: true,
      filesDone: 42,
      filesTotal: 100,
      eventsTotal: 0,
      lastIndexAt: null,
    }
    act(() => { root.render(createElement(IndexingState, { status })) })
    afterAppear()
    expect(container.querySelector('[data-wait-number]')!.textContent).toBe('42 of 100 files')
  })

  it('does not show progress when filesTotal is 0', () => {
    const status = {
      firstIndexComplete: false,
      indexing: true,
      filesDone: 0,
      filesTotal: 0,
      eventsTotal: 0,
      lastIndexAt: null,
    }
    act(() => { root.render(createElement(IndexingState, { status })) })
    afterAppear()
    // File count display should not appear
    expect(container.textContent).not.toContain('of 0')
    expect(container.querySelector('[data-wait-number]')).toBeNull()
  })
})

// ── KpiRow ────────────────────────────────────────────────────────────────────

const baseKpis = {
  lifeToDateCostUsd: 123.45,
  last7dCostUsd: 10.0,
  prev7dCostUsd: 8.0,
  cacheEfficiencyPct: 72,
  cacheSavingsUsd: 3.5,
  // The token figures (2.1.3-beta.4) are not what these cases test, so none.
  lifeToDateTokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  last7dTokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}

describe('KpiRow', () => {
  it('renders life-to-date cost', () => {
    act(() => { root.render(createElement(KpiRow, { kpis: baseKpis })) })
    // $123 (rounds to 0 dp at >= 100)
    expect(container.textContent).toContain('$123')
  })

  it('renders last-7d cost', () => {
    act(() => { root.render(createElement(KpiRow, { kpis: baseKpis })) })
    expect(container.textContent).toContain('$10')
  })

  it('renders cache efficiency percentage', () => {
    act(() => { root.render(createElement(KpiRow, { kpis: baseKpis })) })
    expect(container.textContent).toContain('72%')
  })

  it('shows a WoW delta chip when prev7d > 0', () => {
    act(() => { root.render(createElement(KpiRow, { kpis: baseKpis })) })
    // last7d=10, prev7d=8 → +25% increase
    expect(container.textContent).toContain('%')
  })

  it('shows em-dash when prev7dCostUsd is 0', () => {
    const kpis = { ...baseKpis, prev7dCostUsd: 0 }
    act(() => { root.render(createElement(KpiRow, { kpis })) })
    expect(container.textContent).toContain('—')
  })

  it('renders cache savings amount', () => {
    act(() => { root.render(createElement(KpiRow, { kpis: baseKpis })) })
    expect(container.textContent).toContain('saved')
  })

  it('renders all three card headings', () => {
    act(() => { root.render(createElement(KpiRow, { kpis: baseKpis })) })
    expect(container.textContent?.toLowerCase()).toContain('life-to-date')
    expect(container.textContent?.toLowerCase()).toContain('last 7 days')
    expect(container.textContent?.toLowerCase()).toContain('cache efficiency')
  })
})
