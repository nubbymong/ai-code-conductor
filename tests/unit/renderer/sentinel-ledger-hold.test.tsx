// @vitest-environment jsdom
// The accounts the Sentinel overlay names (2.1.3-beta.36, lane SVS): they are
// read only while it is open (once as it opens), and once it shuts the lines
// last drawn are held until the overlay is gone, so the Account line and a
// Use offer stay through the closing fade and no row changes height while
// the panel fades out.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as never as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The page's lines are one fake line, made afresh by each reading of the page.
const reads = vi.hoisted(() => ({ ledger: 0, known: 0 }))
vi.mock('../../../src/renderer/components/accounts/ledger', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/components/accounts/ledger')>()
  return { ...real, ledgerItems: () => [{ account: { id: `line-${++reads.ledger}` } }] as never }
})

const { useSentinelLedger } = await import('../../../src/renderer/components/sentinel/sentinelAccounts')

function Probe({ enabled }: { enabled: boolean }) {
  const items = useSentinelLedger(enabled)
  return <span data-testid="probe">{items.map((it) => it.account.id).join(',')}</span>
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  reads.ledger = 0
  reads.known = 0
  ;(window as never as { electronAPI: unknown }).electronAPI = {
    accountUsage: { lastKnown: vi.fn(async () => { reads.known++; return [] }) },
  }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const text = () => container.querySelector('[data-testid="probe"]')!.textContent
const tick = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 5)) }) }

describe('the overlay\'s account lines', () => {
  it('open: the page\'s lines, and the last known figures read once', async () => {
    act(() => root.render(<Probe enabled />))
    await tick()
    expect(text()).toMatch(/^line-\d+$/)
    expect(reads.known).toBe(1)
  })

  it('shut: the lines last drawn are held, and nothing is read or made again', async () => {
    act(() => root.render(<Probe enabled />))
    await tick()
    const drawn = text()
    const made = reads.ledger
    act(() => root.render(<Probe enabled={false} />))
    await tick()
    expect(text()).toBe(drawn)
    expect(reads.ledger).toBe(made)
    expect(reads.known).toBe(1)
  })

  it('never opened: no lines, and nothing read', async () => {
    act(() => root.render(<Probe enabled={false} />))
    await tick()
    expect(text()).toBe('')
    expect(reads.ledger).toBe(0)
    expect(reads.known).toBe(0)
  })
})
