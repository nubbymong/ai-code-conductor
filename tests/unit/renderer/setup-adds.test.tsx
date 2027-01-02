// @vitest-environment jsdom
/** 2.1.3-beta.45, page three of the short setup: the status line, the agent tools and the canvas, shown and not asked. */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
;(globalThis as any).window.electronAPI = { window: { isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} } }

const { AddsPage } = await import('../../../src/renderer/setup/AddsPage')

const TWO = [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'Codex' }]
let container: HTMLDivElement
let root: Root
const onNext = vi.fn()
beforeEach(() => {
  onNext.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const show = async (assistants = TWO) => { await act(async () => { root.render(<AddsPage assistants={assistants} step={3} steps={7} onNext={onNext} />) }) }
const text = (s: string) => container.querySelector(s)?.textContent ?? ''

describe('the page on what the app adds', () => {
  it('has its heading with the mark, three pictures with their names, and the line on the assistants\' own settings', async () => {
    await show()
    expect(text('h1')).toBe('What the app adds')
    expect(container.querySelector('h1 svg, h1 img')).not.toBeNull()
    expect(Array.from(container.querySelectorAll('.setup-ad-cap b')).map((e) => e.textContent)).toEqual(['Status line', 'Agent tools', 'Agent Canvas'])
    expect(text('.setup-ad-own')).toBe('Your own Claude Code and Codex settings stay as they are.')
    expect(Array.from(container.querySelectorAll('.setup-ad [role="img"]')).map((e) => e.getAttribute('aria-label'))).toEqual([
      "A session's terminal with the status line under it: the account, the context, the 5-hour and weekly limits, then model and effort",
      'Claude Code asks Codex for a review, and a session reads a web page',
      'A mockup on the Agent Canvas, with a note pinned to its button',
    ])
  })

  it('takes the names and marks from the assistants it is given', async () => {
    await show([{ id: 'codex', name: 'Codex' }, { id: 'claude', name: 'Claude Code' }])
    expect(text('.setup-ad-own')).toBe('Your own Codex and Claude Code settings stay as they are.')
    expect(Array.from(container.querySelectorAll('.setup-ad-own .setup-pmark')).map((e) => e.getAttribute('data-harness'))).toEqual(['codex', 'claude'])
  })

  it('asks for nothing: no field, and Next is free', async () => {
    await show()
    expect(container.querySelectorAll('input, select, textarea')).toHaveLength(0)
    await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="setup-next"]')!.click() })
    expect(onNext).toHaveBeenCalledTimes(1)
  })
})
