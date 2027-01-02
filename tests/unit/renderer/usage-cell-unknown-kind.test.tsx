// @vitest-environment jsdom
//
// HDEF39 PR 2 (the harness definition's weeklyUsage item; the PR 1 fragment's
// note): an account's usage view carries the KIND of allowance its reading
// is (`windows`, or a money `budget` with its budget), and the Usage cell
// draws NOTHING for a kind it does not know: not "No limits", not a window,
// and never a 0% (ADR-042: an unknown figure is not zero). A budget's own
// drawing waits for its mockup; until then the cell leaves the account's
// usage blank, and the card's line says no figure, in no words.
//
// The mutant this pins: a cell that reads an unknown kind as windows draws the
// reading's buckets, or a 0%, or "No limits" for one, and each is red below.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { ledgerItems, type LedgerItem } from '../../../src/renderer/components/accounts/ledger'
import { UsageCell, lineFigure, readingBuckets, usageKindKnown, type UsageCellProps } from '../../../src/renderer/components/accounts/UsageCell'
import { FIGURE_NO_LIMITS } from '../../../src/renderer/components/accounts/words'
import { NOW, ownerSeed, rid, type Seed } from './fixtures/accounts-page-seeds'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

const BUDGET = { currency: 'USD', used: 12.5, limit: 40 }
const build = (change: (view: Record<string, unknown>) => Record<string, unknown>): LedgerItem => {
  const s: Seed = ownerSeed()
  s.registry.usage[rid(1)] = change({ ...s.registry.usage[rid(1)]! }) as never
  return ledgerItems({ ...s, now: NOW }).find((i) => i.name === 'Build')!
}
const props = (item: LedgerItem): UsageCellProps => ({ item, now: NOW, reading: false, nameOf: () => 'Work', onSignInAgain: vi.fn() })
const draw = (item: LedgerItem) => act(() => root.render(<UsageCell {...props(item)} />))
const cell = () => container.querySelector('[data-testid="accounts-usage"]') as HTMLElement

describe('the Usage cell draws nothing for a kind it does not know', () => {
  it.each([
    ['a budget with windows in it', { kind: 'budget', budget: BUDGET }],
    ['a budget with none', { kind: 'budget', budget: BUDGET, buckets: [] }],
    ['a kind a later build adds', { kind: 'quota', budget: BUDGET }],
    ['a kind with no budget at all', { kind: 'budget', buckets: [] }],
  ])('%s: the cell is empty', (_name, extra) => {
    draw(build((v) => ({ ...v, ...extra })))
    expect(cell().textContent).toBe('')
    expect(cell().querySelector('[data-testid="accounts-window-label"]')).toBeNull()
    expect(cell().textContent).not.toContain(FIGURE_NO_LIMITS)
    expect(cell().textContent).not.toMatch(/\d\s*%/)
  })

  it('the line says no figure for it, in no words, and its windows are none (never a 0%)', () => {
    const item = build((v) => ({ ...v, kind: 'budget', budget: BUDGET }))
    expect(readingBuckets(item)).toBeNull()
    expect(lineFigure(item, NOW, false)).toEqual({ kind: 'none', text: '' })
  })

  it('a known kind is drawn as it always was: windows, or none given', () => {
    const plain = build((v) => v)
    expect(readingBuckets(plain)?.length).toBeGreaterThan(0)
    for (const kind of [undefined, 'windows'] as const) {
      const item = build((v) => (kind ? { ...v, kind } : v))
      expect(readingBuckets(item)?.length).toBeGreaterThan(0)
      draw(item)
      expect(cell().querySelector('[data-testid="accounts-window-label"]')).not.toBeNull()
    }
  })

  it('usageKindKnown: windows, and no kind, are known; anything else is not', () => {
    expect(usageKindKnown(undefined)).toBe(true)
    expect(usageKindKnown({ kind: undefined })).toBe(true)
    expect(usageKindKnown({ kind: 'windows' })).toBe(true)
    for (const kind of ['budget', 'quota', '', 0, null]) expect(usageKindKnown({ kind } as never)).toBe(false)
  })
})
