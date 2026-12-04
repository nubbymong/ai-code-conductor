// @vitest-environment jsdom
/**
 * Settings, Accounts: its row button and labels (#181). jsdom lays nothing
 * out, so these pin the classes the layout is made of:
 *   - a row button's label may wrap inside its cell (#181 item 1: "This is
 *     still my account" ran past a narrow card's state cell);
 *   - a hyphenated label keeps to one line, for display only (#181 item 2).
 *
 * Lane 1.2 of nubbymong/aicc_planning#499: this was
 * account-row-layout.test.tsx. The account row's grid went with Settings'
 * account rows; an account's line on the Accounts page has its own layout
 * (accounts-page.test.tsx, "the neatness pass"). The mapping is in the
 * CONTEXT.d fragment.
 */
import { describe, it, expect, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement | null = null
let root: Root | null = null
afterEach(() => {
  if (root) act(() => { root!.unmount() })
  container?.remove()
  root = null
  container = null
})

describe('a row button (#181 item 1)', () => {
  it('may wrap its label inside its cell, left-aligned, and never wider than the cell', async () => {
    const { RowButton } = await import('../../../src/renderer/components/settings/accounts/accounts-ui')
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => { root!.render(React.createElement(RowButton, { onClick: () => {}, testId: 'btn' }, 'This is still my account')) })
    const btn = container.querySelector('[data-testid="btn"]') as HTMLElement
    expect(btn.classList.contains('whitespace-nowrap')).toBe(false)
    expect(btn.classList.contains('truncate')).toBe(false)
    expect(btn.classList.contains('max-w-full')).toBe(true)
    expect(btn.classList.contains('text-left')).toBe(true)
  })
})

describe('no-break hyphens (#181 item 2)', () => {
  it('keeps a hyphenated label on one line, for display only', async () => {
    const { noBreakHyphens } = await import('../../../src/renderer/components/settings/accounts/accounts-ui')
    expect(noBreakHyphens('ChatGPT sign-in')).toBe('ChatGPT sign' + String.fromCodePoint(0x2011) + 'in')
    expect(noBreakHyphens('API key')).toBe('API key')
  })
})
