// @vitest-environment jsdom
/** 2.1.3-beta.45, page two of the short setup: a saved config becomes a running session, and the five marks of a card. */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
;(globalThis as any).window.electronAPI = { window: { isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} } }

const { SessionsPage } = await import('../../../src/renderer/setup/SessionsPage')

let container: HTMLDivElement
let root: Root
const onNext = vi.fn()
const onBack = vi.fn()
beforeEach(async () => {
  onNext.mockClear()
  onBack.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(<SessionsPage step={2} steps={7} onBack={onBack} onNext={onNext} />) })
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const all = <T extends Element>(s: string) => Array.from(container.querySelectorAll<T>(s))
const text = (s: string) => container.querySelector(s)?.textContent ?? ''

describe('the sessions page', () => {
  it('has its heading, the saved config and what it becomes', () => {
    expect(text('h1')).toBe('Your sessions')
    expect(all('.setup-ss-lab').map((e) => e.textContent)).toEqual(['Saved config', 'Running'])
    expect(text('.q2-name')).toBe('Checkout flow')
    expect(all('.q2-row')).toHaveLength(1)
  })

  it('shows one card of each mark, drawn by the app\'s own card', () => {
    const cards = all('.session-card')
    expect(cards.map((c) => c.getAttribute('data-state'))).toEqual(['waiting', 'working', 'idle', 'ended', 'disconnected'])
    expect(cards.map((c) => c.querySelector('.cd-name')?.textContent)).toEqual(['Checkout flow', 'API tests', 'Docs site', 'Billing export', 'Search index'])
    expect(all('.setup-bm-t strong').map((e) => e.textContent)).toEqual(['Needs you', 'Working', 'Idle', 'Ended', 'Disconnected'])
    expect(all('.setup-bm-t span').map((e) => e.textContent)).toEqual(['it asked, or it finished', 'busy now', 'ready for you', 'its program stopped', 'lost its machine'])
  })

  it('says what Needs you does and what closing keeps', () => {
    expect(text('.setup-ss-here')).toBe('This computer')
    expect(text('.setup-ss-glow')).toBe('A question glows until answered, a finished reply until opened.')
    expect(text('.setup-ss-close')).toBe('Close a tab to end its session. Close the app, and you can bring sessions back next time.')
  })

  it('asks for nothing: Next is free, Back goes back, and there is no field', async () => {
    expect(all('input, select, textarea')).toHaveLength(0)
    await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="setup-next"]')!.click() })
    await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="setup-back"]')!.click() })
    expect(onNext).toHaveBeenCalledTimes(1)
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
