// @vitest-environment jsdom
//
// TerminalContextMenu — the explicit Copy/Paste menu that replaces blind
// right-click paste wherever a blind decision would be unsafe (mouse-tracking
// TUIs, non-classic mode, multi-line clipboard at a raw prompt). The menu's
// entire contract is "nothing reaches the PTY without an explicit click", so
// the tests pin exactly that: disabled Copy cannot fire, Paste fires only on
// its own click, and every dismiss path closes without invoking an action.
import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import TerminalContextMenu from '../../../src/renderer/components/TerminalContextMenu'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function render(ui: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => { root.render(ui) })
  return { container, unmount: () => { act(() => root.unmount()); container.remove() } }
}

const noop = () => {}

function renderMenu(over: Partial<React.ComponentProps<typeof TerminalContextMenu>> = {}) {
  const props = {
    x: 100,
    y: 100,
    hasSelection: false,
    onCopy: noop,
    onPaste: noop,
    onRepaint: noop,
    onClose: noop,
    ...over,
  }
  return render(<TerminalContextMenu {...props} />)
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(text),
  )
  if (!btn) throw new Error(`no ${text} button`)
  return btn
}

describe('TerminalContextMenu', () => {
  it('disables Copy and shows the state and its key when there is no selection, the sentence on hover (#565)', () => {
    const onCopy = vi.fn()
    const r = renderMenu({ hasSelection: false, onCopy })
    const copy = buttonByText(r.container, 'Copy')
    expect(copy.disabled).toBe(true)
    // The working-copy teaching path for mouse-tracking apps: a state and the
    // key on the menu, the sentence in the row's hover.
    const state = r.container.querySelector('[data-testid="terminal-ctx-no-selection"]') as HTMLElement
    expect(Array.from(state.querySelectorAll('span')).map((s) => s.textContent)).toEqual(['Nothing selected', 'Shift+drag'])
    expect(state.title).toContain('hold Shift while dragging')
    expect(r.container.textContent).not.toContain('hold Shift')
    act(() => { copy.click() })
    expect(onCopy).not.toHaveBeenCalled()
    r.unmount()
  })

  it('enables Copy when a selection exists and fires onCopy on click', () => {
    const onCopy = vi.fn()
    const r = renderMenu({ hasSelection: true, onCopy })
    const copy = buttonByText(r.container, 'Copy')
    expect(copy.disabled).toBe(false)
    expect(r.container.querySelector('[data-testid="terminal-ctx-no-selection"]')).toBeNull()
    act(() => { copy.click() })
    expect(onCopy).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  // Plan 2.1.3-beta.32 D53 (planning #563): "Copy one line", three words
  // (#565), right after Copy, enabled only with a selection.
  it('"Copy one line" sits right after Copy, fires only its own handler, and only with a selection', () => {
    const onCopy = vi.fn()
    const onCopyOneLine = vi.fn()
    const r = renderMenu({ hasSelection: true, onCopy, onCopyOneLine })
    const item = r.container.querySelector('[data-testid="terminal-ctx-copy-one-line"]') as HTMLButtonElement
    expect(item.textContent).toBe('Copy one line')
    const labels = Array.from(r.container.querySelectorAll('button')).map((b) => b.querySelector('span')?.textContent)
    expect(labels.indexOf('Copy one line')).toBe(labels.indexOf('Copy') + 1)
    expect(item.disabled).toBe(false)
    act(() => { item.click() })
    expect(onCopyOneLine).toHaveBeenCalledTimes(1)
    expect(onCopy).not.toHaveBeenCalled()
    r.unmount()

    const none = vi.fn()
    const off = renderMenu({ hasSelection: false, onCopyOneLine: none })
    const disabled = off.container.querySelector('[data-testid="terminal-ctx-copy-one-line"]') as HTMLButtonElement
    expect(disabled.disabled).toBe(true)
    act(() => { disabled.click() })
    expect(none).not.toHaveBeenCalled()
    off.unmount()
  })

  it('shows no "Copy one line" when no handler is given', () => {
    const r = renderMenu({ hasSelection: true })
    expect(r.container.textContent).not.toContain('Copy one line')
    r.unmount()
  })

  // "Copy as shown" (orchestrator's decision for #563, pending the owner's
  // review): xterm's own text, right after "Copy one line", only with a
  // selection, and only where TerminalView hands it a handler.
  it('"Copy as shown" sits right after "Copy one line", fires only its own handler, and only with a selection', () => {
    const onCopy = vi.fn()
    const onCopyOneLine = vi.fn()
    const onCopyAsShown = vi.fn()
    const r = renderMenu({ hasSelection: true, onCopy, onCopyOneLine, onCopyAsShown })
    const item = r.container.querySelector('[data-testid="terminal-ctx-copy-as-shown"]') as HTMLButtonElement
    expect(item.textContent).toBe('Copy as shown')
    const labels = Array.from(r.container.querySelectorAll('button')).map((b) => b.querySelector('span')?.textContent)
    expect(labels.indexOf('Copy as shown')).toBe(labels.indexOf('Copy one line') + 1)
    expect(item.disabled).toBe(false)
    act(() => { item.click() })
    expect(onCopyAsShown).toHaveBeenCalledTimes(1)
    expect(onCopy).not.toHaveBeenCalled()
    expect(onCopyOneLine).not.toHaveBeenCalled()
    r.unmount()

    const none = vi.fn()
    const off = renderMenu({ hasSelection: false, onCopyOneLine: noop, onCopyAsShown: none })
    const disabled = off.container.querySelector('[data-testid="terminal-ctx-copy-as-shown"]') as HTMLButtonElement
    expect(disabled.disabled).toBe(true)
    act(() => { disabled.click() })
    expect(none).not.toHaveBeenCalled()
    off.unmount()
  })

  it('shows no "Copy as shown" when no handler is given (a Terminal only tab)', () => {
    const r = renderMenu({ hasSelection: true, onCopyOneLine: noop })
    expect(r.container.textContent).not.toContain('Copy as shown')
    r.unmount()
  })

  // xterm forces a selection over a program tracking the mouse with Shift,
  // and on macOS with Option (TerminalView sets macOptionClickForcesSelection).
  const platforms: Array<[string, string]> = [['win32', 'Shift'], ['linux', 'Shift'], ['darwin', 'Option']]
  for (const [platform, key] of platforms) {
    it(`with nothing selected, names ${key}+drag on ${platform}, the sentence on hover to match`, () => {
      const w = window as unknown as { electronPlatform?: string }
      const was = w.electronPlatform
      w.electronPlatform = platform
      try {
        const r = renderMenu({ hasSelection: false })
        const state = r.container.querySelector('[data-testid="terminal-ctx-no-selection"]') as HTMLElement
        expect(Array.from(state.querySelectorAll('span')).map((s) => s.textContent)).toEqual(['Nothing selected', `${key}+drag`])
        expect(state.title).toContain(`hold ${key} while dragging`)
        expect(state.title).not.toContain(`hold ${key === 'Shift' ? 'Option' : 'Shift'}`)
        r.unmount()
      } finally {
        if (was === undefined) delete w.electronPlatform
        else w.electronPlatform = was
      }
    })
  }

  it('fires onPaste only from an explicit Paste click', () => {
    const onPaste = vi.fn()
    const r = renderMenu({ onPaste })
    expect(onPaste).not.toHaveBeenCalled() // rendering the menu never pastes
    act(() => { buttonByText(r.container, 'Paste').click() })
    expect(onPaste).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  it('fires onRepaint from the Repaint row, and only from it (#503)', () => {
    const onRepaint = vi.fn()
    const onCopy = vi.fn()
    const onPaste = vi.fn()
    const r = renderMenu({ hasSelection: true, onRepaint, onCopy, onPaste })
    const row = r.container.querySelector('[data-testid="terminal-ctx-repaint"]') as HTMLButtonElement
    expect(row).toBeTruthy()
    // Always enabled — the rescue must be reachable exactly when the pane is a mess.
    expect(row.disabled).toBe(false)
    act(() => { row.click() })
    expect(onRepaint).toHaveBeenCalledTimes(1)
    expect(onCopy).not.toHaveBeenCalled()
    expect(onPaste).not.toHaveBeenCalled()
    r.unmount()
  })

  // #21: "Copy link address" appears only when a link is under the cursor, and
  // fires onCopyLink with that URI.
  it('shows "Copy link address" only when linkUri is set, and fires onCopyLink with it', () => {
    const noLink = renderMenu({ linkUri: undefined })
    expect(noLink.container.textContent).not.toContain('Copy link address')
    noLink.unmount()

    const onCopyLink = vi.fn()
    const r = renderMenu({ linkUri: 'https://example.dev/x', onCopyLink })
    const item = buttonByText(r.container, 'Copy link address')
    act(() => { item.click() })
    expect(onCopyLink).toHaveBeenCalledWith('https://example.dev/x')
    r.unmount()
  })

  it('closes on backdrop mousedown but NOT on mousedown inside the menu', () => {
    const onClose = vi.fn()
    const r = renderMenu({ onClose })
    const backdrop = r.container.querySelector('.fixed.inset-0') as HTMLElement
    const paste = buttonByText(r.container, 'Paste')
    act(() => { paste.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(onClose).not.toHaveBeenCalled()
    act(() => { backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(onClose).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  // A context-menu gesture's mousedown leaves the backdrop up, so the
  // contextmenu after it lands on the backdrop (an inert dismiss), not on the
  // terminal underneath, whose right-click pastes (lib/pointer.ts).
  it('a right-button mousedown on the backdrop does not close it; the contextmenu after it does, inertly', () => {
    const onClose = vi.fn()
    const onPaste = vi.fn()
    const r = renderMenu({ onClose, onPaste })
    const backdrop = r.container.querySelector('.fixed.inset-0') as HTMLElement
    act(() => { backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 2 })) })
    expect(onClose).not.toHaveBeenCalled()
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
    act(() => { backdrop.dispatchEvent(menu) })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(menu.defaultPrevented).toBe(true)
    expect(onPaste).not.toHaveBeenCalled()
    r.unmount()
  })

  it('on macOS, Ctrl + a left mousedown is the same gesture: the backdrop stays for its contextmenu', () => {
    const w = window as unknown as { electronPlatform?: string }
    const was = w.electronPlatform
    w.electronPlatform = 'darwin'
    try {
      const onClose = vi.fn()
      const r = renderMenu({ onClose })
      const backdrop = r.container.querySelector('.fixed.inset-0') as HTMLElement
      act(() => { backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, ctrlKey: true })) })
      expect(onClose).not.toHaveBeenCalled()
      act(() => { backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })) })
      expect(onClose).toHaveBeenCalledTimes(1)
      r.unmount()
    } finally {
      if (was === undefined) delete w.electronPlatform
      else w.electronPlatform = was
    }
  })

  it('closes on Escape', () => {
    const onClose = vi.fn()
    const r = renderMenu({ onClose })
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  it('closes on a further right-click outside instead of stacking menus', () => {
    const onClose = vi.fn()
    const r = renderMenu({ onClose })
    const backdrop = r.container.querySelector('.fixed.inset-0') as HTMLElement
    act(() => {
      backdrop.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    r.unmount()
  })
})
