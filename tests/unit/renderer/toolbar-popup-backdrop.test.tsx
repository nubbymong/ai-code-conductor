// @vitest-environment jsdom
//
// ToolbarPopup's backdrop (the account and model pickers in the session's
// status line). It dismissed on any pointerdown, so a right-click outside
// unmounted it on its pointerdown and the contextmenu that follows landed on
// whatever sits underneath: the terminal, whose right-click pastes. Like every
// other menu backdrop (lib/pointer.ts), it now leaves a context-menu gesture
// to that contextmenu, which dismisses inertly. #360's repo-wide check
// (dialog-palette-retired.test.ts) listed it as unguarded; plan 2.1.3-beta.32,
// planning #563's follow-up, guards it.
import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import ToolbarPopup from '../../../src/renderer/components/ToolbarPopup'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function renderPopup(onClose: () => void) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  const sections = [{ title: 'Model', items: [{ label: 'One', value: 'one' }, { label: 'Two', value: 'two' }] }]
  act(() => { root.render(<ToolbarPopup sections={sections} onSelect={() => {}} onClose={onClose} />) })
  const backdrop = container.querySelector('.fixed.inset-0') as HTMLElement
  expect(backdrop).toBeTruthy()
  return { backdrop, unmount: () => { act(() => root.unmount()); container.remove() } }
}

const pointerdown = (el: Element, init: MouseEventInit) => act(() => { el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, ...init })) })

describe('ToolbarPopup backdrop', () => {
  it('a left pointerdown on the backdrop closes the popup', () => {
    const onClose = vi.fn()
    const r = renderPopup(onClose)
    pointerdown(r.backdrop, { button: 0 })
    expect(onClose).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  it('a right-button pointerdown leaves it up; the contextmenu after it closes it, inertly', () => {
    const onClose = vi.fn()
    const r = renderPopup(onClose)
    pointerdown(r.backdrop, { button: 2 })
    expect(onClose).not.toHaveBeenCalled()
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
    const below = vi.fn()
    document.body.addEventListener('contextmenu', below)
    try {
      act(() => { r.backdrop.dispatchEvent(menu) })
    } finally {
      document.body.removeEventListener('contextmenu', below)
    }
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(menu.defaultPrevented).toBe(true)
    expect(below).not.toHaveBeenCalled()
    r.unmount()
  })

  it('on macOS, Ctrl + a left pointerdown is the same gesture: the backdrop stays for its contextmenu', () => {
    const w = window as unknown as { electronPlatform?: string }
    const was = w.electronPlatform
    w.electronPlatform = 'darwin'
    try {
      const onClose = vi.fn()
      const r = renderPopup(onClose)
      pointerdown(r.backdrop, { button: 0, ctrlKey: true })
      expect(onClose).not.toHaveBeenCalled()
      pointerdown(r.backdrop, { button: 0 })
      expect(onClose).toHaveBeenCalledTimes(1)
      r.unmount()
    } finally {
      if (was === undefined) delete w.electronPlatform
      else w.electronPlatform = was
    }
  })
})
