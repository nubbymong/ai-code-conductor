// @vitest-environment jsdom
//
// TerminalContextMenu — the explicit Copy/Paste menu that replaces blind
// right-click paste wherever a blind decision would be unsafe (mouse-tracking
// TUIs, non-classic mode, multi-line clipboard at a raw prompt). The menu's
// entire contract is "nothing reaches the PTY without an explicit click", so
// the tests pin exactly that: a refused Copy cannot fire, Paste fires only on
// its own click, and every dismiss path closes without invoking an action.
// 2.1.3-beta.38 (lane MENU38): it is the one menu part (ui/ItemMenu.tsx),
// drawn on the page itself, so it is read from the document; the line that
// said nothing is selected is the copy items' why, said once under the last.
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import TerminalContextMenu, { terminalMenu } from '../../../src/renderer/components/TerminalContextMenu'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

/** A terminal under the menu: its right-click pastes, as a real one's does. */
let terminal: HTMLElement
const terminalRightClick = vi.fn()
function render(ui: React.ReactElement) {
  terminal = document.createElement('div')
  terminal.dataset.testid = 'terminal'
  terminal.addEventListener('contextmenu', terminalRightClick)
  document.body.appendChild(terminal)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => { root.render(ui) })
  return { unmount: () => { act(() => root.unmount()); container.remove(); terminal.remove() } }
}
afterEach(() => { terminalRightClick.mockClear(); document.body.innerHTML = '' })

const noop = () => {}

type MenuProps = React.ComponentProps<typeof TerminalContextMenu>
/** The menu's owner, as TerminalView is: it takes the menu away when it closes. */
function Host(props: MenuProps) {
  const [open, setOpen] = React.useState(true)
  return open ? <TerminalContextMenu {...props} onClose={() => { setOpen(false); props.onClose() }} /> : null
}

function renderMenu(over: Partial<MenuProps> = {}) {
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
  return render(<Host {...props} />)
}

/** An item of the open menu, by its label. */
function item(label: string): HTMLButtonElement {
  const btn = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menu"] button')).find((b) => b.querySelector('.svc-mi-l')?.textContent === label)
  if (!btn) throw new Error(`no ${label} item`)
  return btn
}
const labels = () => Array.from(document.querySelectorAll('[role="menu"] .svc-mi-l')).map((s) => s.textContent)
const refused = (b: Element) => b.getAttribute('aria-disabled') === 'true'
const whys = () => Array.from(document.querySelectorAll('[role="menu"] .svc-mi-why')).map((w) => w.textContent)
const menuText = () => document.querySelector('[role="menu"]')?.textContent ?? ''
const press = (el: Element, init: MouseEventInit = {}) => act(() => {
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...init }))
})
/** The release that ends a press, as the browser sends it. */
const release = (el: Element, init: MouseEventInit = {}) => act(() => {
  el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, ...init }))
})

describe('TerminalContextMenu', () => {
  it('refuses the copy items when there is no selection, says the state and its key once, the sentence on hover (#565)', () => {
    const onCopy = vi.fn()
    const r = renderMenu({ hasSelection: false, onCopy, onCopyOneLine: noop, onCopyAsShown: noop })
    const copy = item('Copy')
    expect(refused(copy)).toBe(true)
    // The working-copy teaching path for mouse-tracking apps: a state and the
    // key, said once under the last copy item, the sentence in the hover.
    expect(whys()).toEqual(['Nothing selected: Shift+drag'])
    expect(document.querySelector('[data-testid="terminal-ctx-copy-as-shown-why"]')?.textContent).toBe('Nothing selected: Shift+drag')
    for (const b of [copy, item('Copy one line'), item('Copy as shown')]) {
      expect(refused(b)).toBe(true)
      expect(b.title).toContain('hold Shift while dragging')
    }
    expect(menuText()).not.toContain('hold Shift')
    act(() => { copy.click() })
    expect(onCopy).not.toHaveBeenCalled()
    r.unmount()
  })

  it('offers Copy when a selection exists and fires onCopy on click', () => {
    const onCopy = vi.fn()
    const r = renderMenu({ hasSelection: true, onCopy })
    const copy = item('Copy')
    expect(refused(copy)).toBe(false)
    expect(copy.querySelector('.svc-mi-keys')?.textContent).toBe('Ctrl+Shift+C')
    expect(whys()).toEqual([])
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
    const one = document.querySelector('[data-testid="terminal-ctx-copy-one-line"]') as HTMLButtonElement
    expect(one.textContent).toBe('Copy one line')
    expect(labels().indexOf('Copy one line')).toBe(labels().indexOf('Copy') + 1)
    expect(refused(one)).toBe(false)
    act(() => { one.click() })
    expect(onCopyOneLine).toHaveBeenCalledTimes(1)
    expect(onCopy).not.toHaveBeenCalled()
    r.unmount()

    const none = vi.fn()
    const off = renderMenu({ hasSelection: false, onCopyOneLine: none })
    const refusedOne = document.querySelector('[data-testid="terminal-ctx-copy-one-line"]') as HTMLButtonElement
    expect(refused(refusedOne)).toBe(true)
    act(() => { refusedOne.click() })
    expect(none).not.toHaveBeenCalled()
    off.unmount()
  })

  it('shows no "Copy one line" when no handler is given', () => {
    const r = renderMenu({ hasSelection: true })
    expect(menuText()).not.toContain('Copy one line')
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
    const shown = document.querySelector('[data-testid="terminal-ctx-copy-as-shown"]') as HTMLButtonElement
    expect(shown.textContent).toBe('Copy as shown')
    expect(labels().indexOf('Copy as shown')).toBe(labels().indexOf('Copy one line') + 1)
    expect(refused(shown)).toBe(false)
    act(() => { shown.click() })
    expect(onCopyAsShown).toHaveBeenCalledTimes(1)
    expect(onCopy).not.toHaveBeenCalled()
    expect(onCopyOneLine).not.toHaveBeenCalled()
    r.unmount()

    const none = vi.fn()
    const off = renderMenu({ hasSelection: false, onCopyOneLine: noop, onCopyAsShown: none })
    const refusedShown = document.querySelector('[data-testid="terminal-ctx-copy-as-shown"]') as HTMLButtonElement
    expect(refused(refusedShown)).toBe(true)
    act(() => { refusedShown.click() })
    expect(none).not.toHaveBeenCalled()
    off.unmount()
  })

  it('shows no "Copy as shown" when no handler is given (a Terminal only tab)', () => {
    const r = renderMenu({ hasSelection: true, onCopyOneLine: noop })
    expect(menuText()).not.toContain('Copy as shown')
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
        expect(whys()).toEqual([`Nothing selected: ${key}+drag`])
        expect(item('Copy').title).toContain(`hold ${key} while dragging`)
        expect(item('Copy').title).not.toContain(`hold ${key === 'Shift' ? 'Option' : 'Shift'}`)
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
    // The menu opens with the focus on its first item: nothing runs on open or focus.
    expect(document.activeElement).toBe(item('Copy'))
    expect(onPaste).not.toHaveBeenCalled()
    expect(item('Paste').querySelector('.svc-mi-keys')?.textContent).toBe('Ctrl+V')
    act(() => { item('Paste').click() })
    expect(onPaste).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  it('fires onRepaint from the Repaint row, and only from it (#503)', () => {
    const onRepaint = vi.fn()
    const onCopy = vi.fn()
    const onPaste = vi.fn()
    const r = renderMenu({ hasSelection: true, onRepaint, onCopy, onPaste })
    const row = document.querySelector('[data-testid="terminal-ctx-repaint"]') as HTMLButtonElement
    expect(row).toBeTruthy()
    // Always offered — the rescue must be reachable exactly when the pane is a mess.
    expect(refused(row)).toBe(false)
    expect(row.querySelector('.svc-mi-keys')?.textContent).toBe('Ctrl+Alt+R')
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
    expect(menuText()).not.toContain('Copy link address')
    noLink.unmount()

    const onCopyLink = vi.fn()
    const r = renderMenu({ linkUri: 'https://example.dev/x', onCopyLink })
    const link = item('Copy link address')
    expect(labels()[0]).toBe('Copy link address')
    expect(link.title).toBe('https://example.dev/x')
    act(() => { link.click() })
    expect(onCopyLink).toHaveBeenCalledWith('https://example.dev/x')
    r.unmount()
  })

  it('closes on a press outside but NOT on a press inside the menu', () => {
    const onClose = vi.fn()
    const r = renderMenu({ onClose })
    press(item('Paste'))
    expect(onClose).not.toHaveBeenCalled()
    press(terminal)
    expect(onClose).toHaveBeenCalledTimes(1)
    release(terminal)
    r.unmount()
  })

  // A right-click outside the open menu is an inert dismiss: it closes the
  // menu and its contextmenu never lands on the terminal underneath, whose
  // right-click pastes (lib/pointer.ts, the part's capture-phase rule).
  it('a right-click outside closes it, and its contextmenu never reaches the terminal', () => {
    const onClose = vi.fn()
    const onPaste = vi.fn()
    const r = renderMenu({ onClose, onPaste })
    press(terminal, { button: 2, buttons: 2 })
    expect(onClose).toHaveBeenCalledTimes(1)
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
    act(() => { terminal.dispatchEvent(menu) })
    release(terminal, { button: 2 })
    expect(menu.defaultPrevented).toBe(true)
    expect(terminalRightClick).not.toHaveBeenCalled()
    expect(onPaste).not.toHaveBeenCalled()
    r.unmount()
  })

  it('on macOS, Ctrl + a left press outside is the same gesture: its contextmenu never reaches the terminal', () => {
    const w = window as unknown as { electronPlatform?: string }
    const was = w.electronPlatform
    w.electronPlatform = 'darwin'
    try {
      const onClose = vi.fn()
      const r = renderMenu({ onClose })
      press(terminal, { button: 0, buttons: 1, ctrlKey: true })
      expect(onClose).toHaveBeenCalledTimes(1)
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0, ctrlKey: true })
      act(() => { terminal.dispatchEvent(menu) })
      release(terminal, { button: 0 })
      expect(menu.defaultPrevented).toBe(true)
      expect(terminalRightClick).not.toHaveBeenCalled()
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
      (document.activeElement ?? document).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    r.unmount()
  })

  // A context menu that comes with no press (the keyboard's menu key) is an inert dismiss too.
  it('closes on a further right-click outside instead of stacking menus, inertly', async () => {
    // The release of the last test's press is let pass (its swallow ends on a wait at most).
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    const onClose = vi.fn()
    const r = renderMenu({ onClose })
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    act(() => { terminal.dispatchEvent(menu) })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(menu.defaultPrevented).toBe(true)
    expect(terminalRightClick).not.toHaveBeenCalled()
    r.unmount()
  })

  it('is a pure function of plain values: the same view, the same entries', () => {
    const view = { hasSelection: false, onCopy: noop, onPaste: noop, onRepaint: noop, forceKey: 'Shift' as const }
    const read = () => terminalMenu(view).map((e) => ('label' in e ? `${e.label}${'why' in e && e.why ? ` (${e.why})` : ''}` : e.kind))
    expect(read()).toEqual(['Copy (Nothing selected: Shift+drag)', 'Paste', 'rule', 'Repaint terminal'])
    expect(read()).toEqual(read())
  })
})
