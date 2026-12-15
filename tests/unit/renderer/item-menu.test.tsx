// @vitest-environment jsdom
//
// The one menu part (2.1.3-beta.38, lane MENU38; ui/ItemMenu.tsx): every
// right-click and "..." menu of the app draws through it, so what it holds is
// held here once, for all of them: what it draws (roles, a refused item and
// its reason), its keys, its focus, a press on it and outside it, the
// scrolls around it, the window's edges, its tab, the native panes and its
// z-index. jsdom lays nothing out: what a menu opens from, and the menu, are
// given a box here.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '0.0.0-test'

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

import { DotsButton, ItemMenu, menuBlock, menuLabel, menuRule, type MenuAt, type MenuEntry } from '../../../src/renderer/components/ui/ItemMenu'
import { TabOnScreen, usePaneOcclusionStore } from '../../../src/renderer/stores/paneOcclusionStore'
import { createInitialHealth } from '../../../src/shared/service-health'
import type { DiagnosticsSnapshot, HelperHealthSnapshot } from '../../../src/shared/service-health'

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

// --- layout --------------------------------------------------------------------

const box = (top: number, left: number, width: number, height: number) =>
  ({ top, bottom: top + height, left, right: left + width, width, height, x: left, y: top, toJSON() { return this } }) as DOMRect
const boxes = new Map<Element, () => DOMRect>()
let menuSize = { width: 200, height: 300 }
const realRect = Element.prototype.getBoundingClientRect
const sizeWindow = (w: number, h: number) => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: h })
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  sizeWindow(1000, 800)
  menuSize = { width: 200, height: 300 }
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.classList?.contains('svc-menu')) {
      const cap = parseFloat((this as HTMLElement).style.maxHeight)
      return box(0, 0, menuSize.width, Number.isFinite(cap) ? Math.min(cap, menuSize.height) : menuSize.height)
    }
    return boxes.get(this)?.() ?? box(0, 0, 0, 0)
  }
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return this.classList?.contains('svc-menu') ? menuSize.height : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(this: HTMLElement) { return this.classList?.contains('svc-menu') ? this.getBoundingClientRect().height : 0 } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  boxes.clear()
  Element.prototype.getBoundingClientRect = realRect
  delete (HTMLElement.prototype as any).scrollHeight
  delete (HTMLElement.prototype as any).clientHeight
  delete (window as any).electronAPI
})

const $ = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const menu = () => document.querySelector('[role="menu"]') as HTMLElement | null
const itemsOf = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
const item = (label: string) => itemsOf().find((b) => b.querySelector('.svc-mi-l')?.textContent === label) as HTMLElement
const frame = () => act(async () => { await new Promise<void>((r) => requestAnimationFrame(() => r())) })
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() }) }
const fire = async (el: EventTarget, e: Event) => { await act(async () => { el.dispatchEvent(e) }) }
const key = (k: string, opts: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts })
const mouse = (type: string, opts: MouseEventInit = {}) => (type.startsWith('pointer') && typeof PointerEvent !== 'undefined' ? new PointerEvent(type, { bubbles: true, cancelable: true, ...opts }) : new MouseEvent(type, { bubbles: true, cancelable: true, ...opts }))
/** A whole press, as a pointer makes it. */
async function pressOn(el: Element, button = 0): Promise<void> {
  const buttons = button === 2 ? 2 : 1
  await fire(el, mouse('pointerdown', { button, buttons }))
  await fire(el, mouse('mousedown', { button, buttons }))
  // The release and its click come in one task.
  await act(async () => {
    el.dispatchEvent(mouse('pointerup', { button }))
    el.dispatchEvent(mouse('mouseup', { button }))
    if (button === 0) el.dispatchEvent(mouse('click', { button, detail: 1 }))
  })
  await settle()
}
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })

// --- a surface with a menu ----------------------------------------------------

const log: string[] = []
const run = (name: string) => vi.fn(() => { log.push(`run ${name} (focus: ${(document.activeElement as HTMLElement | null)?.dataset?.testid ?? document.activeElement?.tagName})`) })

function Surface({ entries, onClose, onOutside, wrap }: { entries: MenuEntry[]; onClose?: () => void; onOutside?: () => void; wrap?: (n: React.ReactNode) => React.ReactNode }) {
  const [at, setAt] = useState<MenuAt | null>(null)
  const ui = (
    <>
      <button
        type="button"
        data-testid="trigger"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => { const el = e.currentTarget; setAt((a) => (a ? null : el)) }}
      >Open</button>
      <div
        data-testid="row"
        tabIndex={0}
        onContextMenu={(e) => { e.preventDefault(); setAt({ x: e.clientX, y: e.clientY, from: e.currentTarget }) }}
      >Row</div>
      <button type="button" data-testid="outside" onClick={onOutside}>Outside</button>
      {at && <ItemMenu label="Things" items={entries} at={at} testId="m" onClose={() => { log.push('close'); onClose?.(); setAt(null) }} />}
    </>
  )
  return <>{wrap ? wrap(ui) : ui}</>
}

async function show(entries: MenuEntry[], props: Partial<React.ComponentProps<typeof Surface>> = {}): Promise<void> {
  log.length = 0
  await act(async () => { root.render(<Surface entries={entries} {...props} />) })
  boxes.set($('trigger')!, () => box(100, 100, 24, 24))
  boxes.set($('row')!, () => box(200, 50, 400, 30))
  boxes.set($('outside')!, () => box(500, 500, 60, 24))
}
async function openByTrigger(): Promise<void> {
  $('trigger')!.focus()
  await act(async () => { $('trigger')!.click() })
  await settle()
}
async function openAtRow(x = 120, y = 210): Promise<void> {
  $('row')!.focus()
  await fire($('row')!, mouse('contextmenu', { clientX: x, clientY: y, button: 2 }))
  await settle()
}

const three = (): MenuEntry[] => [
  { id: 'a', label: 'Alpha', run: run('a') },
  { id: 'b', label: 'Bravo', why: 'Not now' },
  { id: 'c', label: 'Charlie', run: run('c') },
]

// --- what it draws ------------------------------------------------------------

describe('what it draws', () => {
  it('the chosen one of a set is ticked: a radio item, checked, in a gutter the menu has while an item can be ticked; the keys walk it', async () => {
    await show([{ id: 'v2', label: 'v2', tick: true, run: run('v2') }, { id: 'v1', label: 'v1', tick: false, run: run('v1') }, { id: 'more', label: 'Show more', run: run('more') }])
    await openByTrigger()
    const radios = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'))
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false'])
    expect(menu()!.hasAttribute('data-ticks')).toBe(true)
    expect(Array.from(document.querySelectorAll<SVGElement>('[data-testid="menu-tick"]')).map((t) => t.style.opacity)).toEqual(['1', '0', '0'])
    expect(document.activeElement).toBe(radios[0])
    await fire(document.activeElement!, key('ArrowDown'))
    expect(document.activeElement).toBe(radios[1])
    await fire(document.activeElement!, key('ArrowDown'))
    expect(document.activeElement).toBe(item('Show more'))
  })

  it('an item of the set may give its tick a colour of its own (an account\'s); an item that gives none keeps the accent', async () => {
    await show([{ id: 'a', label: 'Alpha', tick: true, tickColour: 'rgb(1, 2, 3)', run: run('a') }, { id: 'b', label: 'Bravo', tick: false, run: run('b') }])
    await openByTrigger()
    expect(Array.from(document.querySelectorAll<SVGElement>('[data-testid="menu-tick"]')).map((t) => t.style.color)).toEqual(['rgb(1, 2, 3)', 'var(--accent)'])
  })

  it('a switch is a checkbox item, checked while on, ticked in the same gutter; a press flips it and closes the menu', async () => {
    const flip = run('compact')
    await show([{ id: 'compact', label: 'Compact view', check: true, run: flip }, { id: 'other', label: 'Other', run: run('other') }])
    await openByTrigger()
    const box = document.querySelector<HTMLElement>('[role="menuitemcheckbox"]')!
    expect(box.getAttribute('aria-checked')).toBe('true')
    expect(document.querySelectorAll('[role="menuitemradio"]')).toHaveLength(0)
    expect(menu()!.hasAttribute('data-ticks')).toBe(true)
    expect(Array.from(document.querySelectorAll<SVGElement>('[data-testid="menu-tick"]')).map((t) => t.style.opacity)).toEqual(['1', '0'])
    await act(async () => { box.click() })
    expect(flip).toHaveBeenCalledTimes(1)
    expect(menu()).toBeNull()
  })

  it('the menu and an item carry the data attributes their surface names (data-ux-id)', async () => {
    await act(async () => {
      root.render(<ItemMenu label="Row" items={[{ id: 'hide', label: 'Hide tips…', run: run('hide'), attrs: { 'ux-id': 'row-hide' } }]} at={{ x: 10, y: 10, from: container }} onClose={() => {}} attrs={{ 'ux-id': 'row-menu' }} />)
    })
    await settle()
    expect(document.querySelector('[data-ux-id="row-menu"]')).toBe(menu())
    expect(document.querySelector('[data-ux-id="row-hide"]')?.getAttribute('role')).toBe('menuitem')
  })

  it('a press hands an item that asks for it its own element (what a popover it raises points at), once', async () => {
    const got = vi.fn()
    await show([{ id: 'a', label: 'Start another', runFrom: got, testId: 'another' }])
    await openByTrigger()
    const el = $('another')!
    await act(async () => { el.click() })
    expect(got).toHaveBeenCalledTimes(1)
    expect(got).toHaveBeenCalledWith(el)
  })

  it('a "..." on a row that takes the focus itself is no tab stop of its own (tabIndex -1)', async () => {
    await act(async () => { root.render(<DotsButton label="More" expanded={false} onOpen={() => {}} tabIndex={-1} testId="dots" />) })
    expect($('dots')!.tabIndex).toBe(-1)
    await act(async () => { root.render(<DotsButton label="More" expanded={false} onOpen={() => {}} testId="dots" />) })
    expect($('dots')!.hasAttribute('tabindex')).toBe(false)
  })

  it('an item\'s shortcut is drawn at its end, after its data', async () => {
    await show([{ id: 'config', label: 'Config…', keys: 'Ctrl+T', run: run('config') }, { id: 'n', label: 'Things', end: '3', keys: 'Ctrl+K', run: run('n') }])
    await openByTrigger()
    expect(item('Config…').querySelector('.svc-mi-keys')?.textContent).toBe('Ctrl+T')
    expect(Array.from(item('Things').children).map((c) => c.className)).toEqual(['svc-mi-l', 'svc-mi-end', 'svc-mi-keys'])
  })

  it('a menu with nothing to tick has no gutter', async () => {
    await show(three())
    await openByTrigger()
    expect(menu()!.hasAttribute('data-ticks')).toBe(false)
    expect(document.querySelector('[data-testid="menu-tick"]')).toBeNull()
  })

  it('a menu named by its label; each item a button with its label in its own element; refused by aria-disabled, never the disabled attribute', async () => {
    await show(three())
    await openByTrigger()
    expect(menu()?.getAttribute('aria-label')).toBe('Things')
    expect(menu()?.getAttribute('data-testid')).toBe('m')
    expect(itemsOf().map((b) => b.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON'])
    expect(itemsOf().map((b) => b.querySelector('.svc-mi-l')?.textContent)).toEqual(['Alpha', 'Bravo', 'Charlie'])
    const bravo = item('Bravo')
    expect(bravo.getAttribute('aria-disabled')).toBe('true')
    expect(bravo.hasAttribute('disabled')).toBe(false)
    expect(item('Alpha').hasAttribute('aria-disabled')).toBe(false)
  })

  it('a refused item says why on a small line under it, which is its accessible description', async () => {
    await show(three())
    await openByTrigger()
    const bravo = item('Bravo')
    const why = document.getElementById(bravo.getAttribute('aria-describedby') ?? '')
    expect(why?.textContent).toBe('Not now')
    expect(why?.className).toBe('svc-mi-why')
    expect(bravo.nextElementSibling).toBe(why)
    // The why is not part of the button: its name stays its label.
    expect(bravo.textContent).toBe('Bravo')
  })

  it('a run of items refused for one reason says it once, under the last, and each is described by it', async () => {
    await show([
      { id: 'a', label: 'Go to tab', why: 'Busy', testId: 'x-a' },
      { id: 'b', label: 'Re-attach', why: 'Busy', testId: 'x-b' },
      { id: 'c', label: 'End', why: 'In use', testId: 'x-c' },
    ])
    await openByTrigger()
    const whys = Array.from(document.querySelectorAll('.svc-mi-why')).map((w) => w.textContent)
    expect(whys).toEqual(['Busy', 'In use'])
    expect(item('Go to tab').getAttribute('aria-describedby')).toBe(item('Re-attach').getAttribute('aria-describedby'))
    expect(item('Re-attach').nextElementSibling?.textContent).toBe('Busy')
    expect($('x-b-why')?.textContent).toBe('Busy')
    expect($('x-a-why')).toBeNull()
  })

  it('a rule is a separator; a label is a muted line with its data and no item; a block is drawn as it is; red and data marks', async () => {
    await show([
      menuLabel('head', 'Versions', 'Plan'),
      { id: 'a', label: 'Alpha', run: run('a'), red: true, attrs: { config: 'lab' }, testId: 'alpha', end: '3' },
      menuRule('r'),
      menuBlock('blk', () => <span data-testid="blk">Mockup</span>),
    ])
    await openByTrigger()
    expect(document.querySelectorAll('[role="separator"]').length).toBe(1)
    const label = document.querySelector('.svc-ml')
    expect(label?.textContent).toBe('VersionsPlan')
    expect(label?.querySelector('[role="menuitem"]')).toBeNull()
    expect($('blk')?.closest('.svc-mb')).not.toBeNull()
    expect($('alpha')?.hasAttribute('data-red')).toBe(true)
    expect($('alpha')?.getAttribute('data-config')).toBe('lab')
    expect($('alpha')?.querySelector('.svc-mi-end')?.textContent).toBe('3')
  })
})

// --- its keys -----------------------------------------------------------------

describe('its keys', () => {
  it('the first item takes the focus when it opens, a refused one too', async () => {
    await show([{ id: 'b', label: 'Bravo', why: 'Not now' }, { id: 'a', label: 'Alpha', run: run('a') }])
    await openByTrigger()
    expect(document.activeElement).toBe(item('Bravo'))
  })

  it('Down and Up walk every item, refused ones included, and wrap; Home and End', async () => {
    await show(three())
    await openByTrigger()
    const m = menu()!
    const at = () => (document.activeElement as HTMLElement).querySelector('.svc-mi-l')?.textContent
    expect(at()).toBe('Alpha')
    await fire(m, key('ArrowDown')); expect(at()).toBe('Bravo')
    await fire(m, key('ArrowDown')); expect(at()).toBe('Charlie')
    await fire(m, key('ArrowDown')); expect(at()).toBe('Alpha')
    await fire(m, key('ArrowUp')); expect(at()).toBe('Charlie')
    await fire(m, key('ArrowUp')); expect(at()).toBe('Bravo')
    await fire(m, key('Home')); expect(at()).toBe('Alpha')
    await fire(m, key('End')); expect(at()).toBe('Charlie')
  })

  it('a block\'s own controls are stops of the same walk', async () => {
    await show([
      { id: 'a', label: 'Alpha', run: run('a') },
      menuBlock('blk', () => <span><button type="button" data-testid="blk-pick">Mockup</button><button type="button" data-testid="blk-arch">Archive</button></span>),
    ])
    await openByTrigger()
    await fire(menu()!, key('ArrowDown'))
    expect(document.activeElement).toBe($('blk-pick'))
    await fire(menu()!, key('ArrowDown'))
    expect(document.activeElement).toBe($('blk-arch'))
    await fire(menu()!, key('ArrowDown'))
    expect(document.activeElement).toBe(item('Alpha'))
  })

  it('Enter and Space press an item: it is a button, and the menu leaves the key to it', async () => {
    await show(three())
    await openByTrigger()
    for (const k of ['Enter', ' ']) {
      const e = key(k)
      await fire(item('Alpha'), e)
      expect(e.defaultPrevented).toBe(false)
    }
    expect(item('Alpha').getAttribute('type')).toBe('button')
  })

  it('Escape closes it and gives the focus back to its trigger', async () => {
    await show(three())
    await openByTrigger()
    await fire(item('Alpha'), key('Escape'))
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe($('trigger'))
  })

  it('Tab closes it and gives the focus back to its trigger', async () => {
    await show(three())
    await openByTrigger()
    await fire(item('Alpha'), key('Tab'))
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe($('trigger'))
  })

  it('Escape with the focus moved off it closes it first', async () => {
    const outerEscape = vi.fn()
    document.addEventListener('keydown', outerEscape)
    await show(three())
    await openByTrigger()
    act(() => { (document.activeElement as HTMLElement).blur() })
    await fire(document.body, key('Escape'))
    expect(menu()).toBeNull()
    expect(outerEscape).not.toHaveBeenCalled()
    document.removeEventListener('keydown', outerEscape)
  })
})

// --- a press on it ------------------------------------------------------------

describe('a press on an item', () => {
  it('gives the focus back, closes the menu, then runs the item once', async () => {
    const entries = three()
    await show(entries)
    await openByTrigger()
    await act(async () => { item('Alpha').click() })
    await settle()
    expect(log).toEqual(['close', 'run a (focus: trigger)'])
    expect((entries[0] as { run: ReturnType<typeof vi.fn> }).run).toHaveBeenCalledOnce()
    expect(menu()).toBeNull()
  })

  it('a second press that lands before the menu is gone runs the item once, not twice', async () => {
    const del = vi.fn()
    const onClose = vi.fn()
    // A caller that has not taken the menu away yet: two activations land on the same item.
    await act(async () => { root.render(<ItemMenu label="Things" items={[{ id: 'del', label: 'Delete', run: del, red: true }]} at={document.body} onClose={onClose} />) })
    await settle()
    const b = item('Delete')
    await act(async () => { b.click(); b.click() })
    expect(del).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('a refused item does nothing, and the menu stays', async () => {
    await show(three())
    await openByTrigger()
    await act(async () => { item('Bravo').click() })
    expect(log).toEqual([])
    expect(menu()).not.toBeNull()
  })

  it('a keep-open item runs and the menu stays', async () => {
    const copy = vi.fn()
    await show([{ id: 'copy', label: 'Copy line', run: copy, keepOpen: true }, { id: 'x', label: 'Dismiss', run: run('x') }])
    await openByTrigger()
    await act(async () => { item('Copy line').click() })
    expect(copy).toHaveBeenCalledOnce()
    expect(menu()).not.toBeNull()
  })

  it('a keep-open press that takes its own item away gives the focus to the first item', async () => {
    const after: MenuEntry[] = [{ id: 'a', label: 'Alpha', run: run('a') }]
    await show([...after, { id: 'more', label: 'Show more', keepOpen: true, run: () => root.render(<Surface entries={after} />) }])
    await openByTrigger()
    item('Show more').focus()
    await act(async () => { item('Show more').click() })
    await settle()
    expect(menu()).not.toBeNull()
    expect(document.activeElement).toBe(item('Alpha'))
  })

  it('a keep-open item whose press swaps it for a field (New group…) has the focus back when the field goes, not the first item', async () => {
    const field = (): MenuEntry[] => [{ id: 'a', label: 'Alpha', run: run('a') }, menuBlock('new', () => <input data-testid="field" />)]
    const asking = (): MenuEntry[] => [{ id: 'a', label: 'Alpha', run: run('a') }, { id: 'new', label: 'New group…', keepOpen: true, run: () => root.render(<Surface entries={field()} />) }]
    await show(asking())
    await openByTrigger()
    await act(async () => { item('New group…').click() })
    await settle()
    $('field')!.focus()
    // Escape in the field: its surface takes the field away, and the item is back.
    await act(async () => { root.render(<Surface entries={asking()} />) })
    await settle()
    expect(menu()).not.toBeNull()
    expect(document.activeElement).toBe(item('New group…'))
  })

  it('an item with nothing to run (the chosen account) is inert: drawn so, a press does nothing and the menu stays', async () => {
    await show([{ id: 'cur', label: 'Current', tick: true, testId: 'cur' }, { id: 'b', label: 'Bravo', tick: false, run: run('b'), testId: 'b' }])
    await openByTrigger()
    expect($('cur')!.hasAttribute('data-inert')).toBe(true)
    expect($('b')!.hasAttribute('data-inert')).toBe(false)
    await act(async () => { $('cur')!.click() })
    await settle()
    expect(log).toEqual([])
    expect(menu()).not.toBeNull()
    // No hover and no hand pointer on it (the approved v3 row), its focus still seen.
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    expect(/\.svc-menu \.svc-mi\[data-inert\]\s*\{[^}]*cursor:\s*default/.test(css), 'styles.css: an inert item has the default cursor').toBe(true)
    expect(/\.svc-menu \.svc-mi\[data-inert\]:hover:not\(:focus-visible\)\s*\{[^}]*background(-color)?:\s*(none|transparent)/.test(css), 'styles.css: an inert item has no hover').toBe(true)
  })

  it('an item that moves the focus keeps it where it put it', async () => {
    const field = document.createElement('input')
    document.body.appendChild(field)
    await show([{ id: 'rename', label: 'Rename…', run: () => field.focus() }])
    await openByTrigger()
    await act(async () => { item('Rename…').click() })
    await settle()
    expect(document.activeElement).toBe(field)
  })

  it('opened at a point on a row, the focus goes back to the row', async () => {
    await show(three())
    await openAtRow()
    expect(document.activeElement).toBe(item('Alpha'))
    await fire(item('Alpha'), key('Escape'))
    expect(document.activeElement).toBe($('row'))
  })

  it('opened at a point on a row that takes the focus, the focus goes back to the row, wherever it was before', async () => {
    await show(three())
    $('outside')!.focus()
    await fire($('row')!, mouse('contextmenu', { clientX: 120, clientY: 210, button: 2 }))
    await settle()
    await fire(item('Alpha'), key('Escape'))
    expect(document.activeElement).toBe($('row'))
  })

  it('closed by its surface while it holds the focus, the focus goes back too', async () => {
    await show(three())
    await openByTrigger()
    expect(menu()?.contains(document.activeElement)).toBe(true)
    await act(async () => { $('trigger')!.click() })
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe($('trigger'))
  })
})

// --- a press outside it ---------------------------------------------------------

describe('a press outside it', () => {
  it('closes it and reaches nothing under it; the next press does', async () => {
    const outside = vi.fn()
    await show(three(), { onOutside: outside })
    await openByTrigger()
    await pressOn($('outside')!)
    expect(menu()).toBeNull()
    expect(outside).not.toHaveBeenCalled()
    await wait(1)
    await pressOn($('outside')!)
    expect(outside).toHaveBeenCalledOnce()
  })

  it('a press whose release never comes leaves no deaf page: what is not that press goes through', async () => {
    const outside = vi.fn()
    const terminal = document.createElement('div')
    document.body.appendChild(terminal)
    const paste = vi.fn()
    terminal.addEventListener('contextmenu', paste)
    await show(three(), { onOutside: outside })
    await openByTrigger()
    // A left press with no release: the menu closes and the press is swallowed.
    await fire($('outside')!, mouse('mousedown', { button: 0 }))
    expect(menu()).toBeNull()
    // A context menu is no part of a left press; nor is a click the keyboard made.
    await fire(terminal, mouse('contextmenu', { button: 2 }))
    expect(paste).toHaveBeenCalledOnce()
    await openByTrigger()
    await fire($('outside')!, mouse('mousedown', { button: 0 }))
    await act(async () => { $('outside')!.click() })
    expect(outside).toHaveBeenCalledOnce()
    // A second mousedown is a new press: it reaches a menu opened since.
    await openByTrigger()
    await fire($('outside')!, mouse('mousedown', { button: 0 }))
    expect(menu()).toBeNull()
    await openByTrigger()
    expect(menu()).not.toBeNull()
    await fire($('outside')!, mouse('mousedown', { button: 0 }))
    expect(menu()).toBeNull()
  })

  it('with no full-window backdrop: nothing stands over the page while it is open', async () => {
    await show(three())
    await openByTrigger()
    // On the page: the surface's own box, and the menu itself, nothing else.
    expect(menu()!.parentElement).toBe(document.body)
    expect(Array.from(document.body.children)).toEqual([container, menu()])
  })

  it('a press on its own trigger closes it and does not open it again', async () => {
    await show(three())
    await openByTrigger()
    await pressOn($('trigger')!)
    expect(menu()).toBeNull()
    expect($('trigger')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('a right-click outside is an inert dismiss: its context menu never reaches a terminal', async () => {
    const terminal = document.createElement('div')
    document.body.appendChild(terminal)
    boxes.set(terminal, () => box(400, 0, 600, 300))
    const paste = vi.fn()
    terminal.addEventListener('contextmenu', paste)
    await show(three())
    await openByTrigger()
    await pressOn(terminal, 2)
    expect(menu()).toBeNull()
    // Windows sends the context menu after the release, in its own task.
    await wait(20)
    await fire(terminal, mouse('contextmenu', { button: 2 }))
    expect(paste).not.toHaveBeenCalled()
  })

  it('a context menu outside with no press (its key) closes it and reaches nothing', async () => {
    const terminal = document.createElement('div')
    document.body.appendChild(terminal)
    const paste = vi.fn()
    terminal.addEventListener('contextmenu', paste)
    await show(three())
    await openByTrigger()
    const e = mouse('contextmenu', { button: 2 })
    await fire(terminal, e)
    await settle()
    expect(menu()).toBeNull()
    expect(paste).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(true)
  })

  it('a press inside it does not reach the surface it belongs to (an overlay stays open)', async () => {
    const overlayOutside = vi.fn()
    document.addEventListener('mousedown', overlayOutside)
    await show(three())
    await openByTrigger()
    await fire(item('Bravo'), mouse('pointerdown'))
    await fire(item('Bravo'), mouse('mousedown'))
    expect(overlayOutside).not.toHaveBeenCalled()
    expect(menu()).not.toBeNull()
    document.removeEventListener('mousedown', overlayOutside)
  })
})

// --- the scrolls around it ------------------------------------------------------

describe('the scrolls around it', () => {
  const elsewhere = () => document.body.appendChild(document.createElement('div'))

  it('a user\'s wheel outside closes it; a wheel inside it is its own', async () => {
    await show(three())
    await openByTrigger()
    await fire(menu()!, new WheelEvent('wheel', { bubbles: true }))
    expect(menu()).not.toBeNull()
    await fire(elsewhere(), new WheelEvent('wheel', { bubbles: true }))
    expect(menu()).toBeNull()
  })

  it('a touch drag outside closes it', async () => {
    await show(three())
    await openByTrigger()
    await fire(elsewhere(), new Event('touchmove', { bubbles: true }))
    expect(menu()).toBeNull()
  })

  it('a scroll no user made keeps it open and places it again from its trigger', async () => {
    let top = 100
    await show(three())
    boxes.set($('trigger')!, () => box(top, 100, 24, 24))
    await openByTrigger()
    expect(menu()!.style.top).toBe('128px')
    top = 150
    await fire(elsewhere(), new Event('scroll'))
    await frame()
    expect(menu()).not.toBeNull()
    expect(menu()!.style.top).toBe('178px')
  })

  it('a scroll that takes its trigger out of view closes it', async () => {
    let top = 100
    await show(three())
    boxes.set($('trigger')!, () => box(top, 100, 24, 24))
    await openByTrigger()
    top = -200
    await fire(elsewhere(), new Event('scroll'))
    await frame()
    expect(menu()).toBeNull()
  })

  it('a resize places it again', async () => {
    await show(three())
    await openByTrigger()
    expect(menu()!.style.top).toBe('128px')
    sizeWindow(1000, 300)
    await fire(window, new Event('resize'))
    await frame()
    // Less room below its trigger now, and less still over it: under it, capped, with its own scroll.
    expect(menu()!.style.top).toBe('128px')
    expect(menu()!.style.maxHeight).toBe('164px')
  })

  it('opened at a point, it moves with its row by as far as the row moved', async () => {
    let top = 200
    await show(three())
    boxes.set($('row')!, () => box(top, 50, 400, 30))
    await openAtRow(120, 210)
    expect(menu()!.style.top).toBe('210px')
    expect(menu()!.style.left).toBe('120px')
    top = 240
    await fire(elsewhere(), new Event('scroll'))
    await frame()
    expect(menu()!.style.top).toBe('250px')
  })
})

// --- the window's edges ---------------------------------------------------------

describe('the window\'s edges', () => {
  const inside = (m: HTMLElement) => {
    const left = parseFloat(m.style.left)
    const top = parseFloat(m.style.top)
    const height = Math.min(menuSize.height, parseFloat(m.style.maxHeight) || Infinity)
    return { left, top, right: left + menuSize.width, bottom: top + height }
  }

  it('from a point near the bottom-right corner: turned back into the window, 8 px from its edges, never at the raw pointer', async () => {
    await show(three())
    boxes.set($('row')!, () => box(760, 0, 1000, 40))
    await openAtRow(990, 790)
    const m = inside(menu()!)
    expect(m.left).toBeGreaterThanOrEqual(8)
    expect(m.right).toBeLessThanOrEqual(992)
    expect(m.bottom).toBeLessThanOrEqual(792)
    expect(m.left).not.toBe(990)
    expect(m.top).not.toBe(790)
  })

  it('from a trigger at the bottom of the window: over it', async () => {
    await show(three())
    boxes.set($('trigger')!, () => box(760, 100, 24, 24))
    await openByTrigger()
    const m = inside(menu()!)
    expect(m.bottom).toBeLessThanOrEqual(760)
    expect(m.top).toBe(760 - 4 - 300)
  })

  it('from a trigger at the right edge: its right edge on the trigger\'s, inside the window', async () => {
    await show(three())
    boxes.set($('trigger')!, () => box(100, 960, 24, 24))
    await openByTrigger()
    const m = inside(menu()!)
    expect(m.right).toBe(984)
    expect(m.right).toBeLessThanOrEqual(992)
  })

  it('in a window shorter than it: a height cap and its own scroll', async () => {
    sizeWindow(1000, 240)
    await show(three())
    boxes.set($('trigger')!, () => box(100, 100, 24, 24))
    await openByTrigger()
    const m = menu()!
    expect(parseFloat(m.style.maxHeight)).toBeLessThan(300)
    expect(inside(m).bottom).toBeLessThanOrEqual(232)
    expect(inside(m).top).toBeGreaterThanOrEqual(8)
  })

  it('it is shown once placed, not before', async () => {
    await show(three())
    await openByTrigger()
    expect(menu()!.style.visibility).toBe('')
  })

  // Red first: the Services menu stood in the panel's box, under its dots
  // whatever the room, so from a card at the bottom of a short window it ran
  // off the window.
  it('the Services menu from a helper card at the bottom of a short window stays in the window', async () => {
    sizeWindow(1000, 600)
    services()
    await act(async () => { root.render(<ConductorServicesPanel open onClose={() => {}} />) })
    await settle()
    const dots = document.querySelector('.svc-cards [aria-haspopup="menu"]') as HTMLElement
    boxes.set(dots, () => box(570, 900, 24, 24))
    await act(async () => { dots.click() })
    await settle()
    const m = $('services-menu')!
    expect(m).not.toBeNull()
    const top = parseFloat(m.style.top)
    expect(top).toBeGreaterThanOrEqual(8)
    expect(top + Math.min(menuSize.height, parseFloat(m.style.maxHeight) || Infinity)).toBeLessThanOrEqual(592)
  })
})

// --- a layer to the side ------------------------------------------------------

// The owner's note of 14 Dec 2026: Switch account's accounts open as their
// own layer, to the side, never unfolded in the menu. An item with `sub`.
describe('a layer to the side (an item\'s sub)', () => {
  const layered = (): MenuEntry[] => [
    { id: 'a', label: 'Alpha', run: run('a') },
    { id: 'pick', label: 'Pick one', testId: 'pick', sub: [
      menuLabel('head', 'Group'),
      { id: 'x', label: 'Xray', tick: true, tickColour: '#123456', testId: 'x' },
      { id: 'y', label: 'Yankee', tick: false, run: run('y'), testId: 'y' },
      { id: 'z', label: 'Zulu', why: 'Not here', testId: 'z' },
      menuRule('r'),
      { id: 'w', label: 'Whiskey', run: run('w'), testId: 'w' },
    ] },
    { id: 'c', label: 'Charlie', run: run('c') },
  ]
  const layer = () => $('pick-list')
  const onKey = async (k: string) => { await fire(document.activeElement!, key(k)) }

  it('the item says it opens a menu; a press opens the layer beside it with the focus on its first item, and leaves the menu open', async () => {
    await show(layered())
    await openByTrigger()
    const pick = $('pick')!
    expect(pick.getAttribute('role')).toBe('menuitem')
    expect(pick.getAttribute('aria-haspopup')).toBe('menu')
    expect(pick.getAttribute('aria-expanded')).toBe('false')
    expect(layer()).toBeNull()
    await act(async () => { pick.click() })
    await settle()
    expect(layer()!.getAttribute('role')).toBe('menu')
    expect(layer()!.getAttribute('aria-label')).toBe('Pick one')
    expect(pick.getAttribute('aria-expanded')).toBe('true')
    expect(pick.getAttribute('aria-controls')).toBe(layer()!.id)
    expect(document.activeElement).toBe($('x'))
    expect(log).not.toContain('close')
    // Its ticks are its own: the account's colour, where it gives one.
    expect(layer()!.hasAttribute('data-ticks')).toBe(true)
    expect($('x')!.querySelector<SVGElement>('[data-testid="menu-tick"]')!.style.color).toBe('rgb(18, 52, 86)')
    expect($('y')!.querySelector<SVGElement>('[data-testid="menu-tick"]')!.style.color).toBe('var(--accent)')
    // A second press shuts it.
    await act(async () => { pick.click() })
    expect(layer()).toBeNull()
  })

  // 2.1.3-beta.38 (lane PICKM38): the Model menu's More versions is open
  // when the menu opens while the model the tab runs is in it.
  it('an item marked open has its layer open when the menu opens, the focus on its first item; Left shuts it, back on its item; a press opens it again', async () => {
    const entries = layered()
    ;(entries[1] as any).open = true
    await show(entries)
    await openByTrigger()
    await settle()
    expect(layer()).not.toBeNull()
    expect($('pick')!.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe($('x'))
    await onKey('ArrowLeft')
    expect(layer()).toBeNull()
    expect(document.activeElement).toBe($('pick'))
    expect(menu()).not.toBeNull()
    await act(async () => { $('pick')!.click() })
    await settle()
    expect(layer()).not.toBeNull()
    expect(document.activeElement).toBe($('x'))
    // Without the mark it opens shut, the focus on the menu's first item.
    await act(async () => { $('trigger')!.click() })
    await settle()
    await show(layered())
    await openByTrigger()
    expect(layer()).toBeNull()
    expect(document.activeElement).toBe(item('Alpha'))
  })

  it('a press in the layer runs its item once and closes the whole menu, the focus back on the trigger; a refused one runs nothing; one with nothing to run does nothing and stays', async () => {
    const y = run('y')
    const entries = layered()
    ;((entries[1] as any).sub[2]).run = y
    await show(entries)
    await openByTrigger()
    await act(async () => { $('pick')!.click() })
    await settle()
    await act(async () => { $('z')!.click() })
    await act(async () => { $('x')!.click() })
    expect(log).not.toContain('close')
    expect(layer()).not.toBeNull()
    await act(async () => { $('y')!.click(); $('y')?.click() })
    await settle()
    expect(y).toHaveBeenCalledTimes(1)
    expect(log.filter((l) => l === 'close')).toHaveLength(1)
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe($('trigger'))
  })

  it('Right opens it at its first item; the arrows keep to it and wrap, past a refused item\'s why; Left or Escape shut it, back on its item; Tab closes all', async () => {
    await show(layered())
    await openByTrigger()
    // Right on an item with no layer does nothing.
    await onKey('ArrowRight')
    expect(document.activeElement).toBe(item('Alpha'))
    await onKey('ArrowDown')
    expect(document.activeElement).toBe($('pick'))
    await onKey('ArrowRight')
    await settle()
    expect(document.activeElement).toBe($('x'))
    await onKey('ArrowDown')
    expect(document.activeElement).toBe($('y'))
    await onKey('ArrowDown')
    expect(document.activeElement).toBe($('z'))
    await onKey('ArrowDown')
    expect(document.activeElement).toBe($('w'))
    await onKey('ArrowDown')
    expect(document.activeElement).toBe($('x'))
    await onKey('ArrowUp')
    expect(document.activeElement).toBe($('w'))
    await onKey('End')
    expect(document.activeElement).toBe($('w'))
    await onKey('Home')
    expect(document.activeElement).toBe($('x'))
    await onKey('ArrowLeft')
    expect(layer()).toBeNull()
    expect(document.activeElement).toBe($('pick'))
    await onKey('ArrowRight')
    await settle()
    await onKey('Escape')
    expect(layer()).toBeNull()
    expect(document.activeElement).toBe($('pick'))
    expect(log).not.toContain('close')
    // The menu's own arrows walk past the shut layer.
    await onKey('ArrowDown')
    expect(document.activeElement).toBe(item('Charlie'))
    await onKey('ArrowUp')
    // Enter and Space are the button's own press (a click).
    await act(async () => { (document.activeElement as HTMLElement).click() })
    await settle()
    expect(document.activeElement).toBe($('x'))
    await onKey('Tab')
    expect(log.filter((l) => l === 'close')).toHaveLength(1)
    expect(document.activeElement).toBe($('trigger'))
  })

  it('a press in the layer is no press outside: nothing closes; a press outside closes all and reaches nothing', async () => {
    const outside = vi.fn()
    await show(layered(), { onOutside: outside })
    await openByTrigger()
    await act(async () => { $('pick')!.click() })
    await settle()
    await pressOn(layer()!.querySelector('.svc-ml')!)
    expect(log).not.toContain('close')
    await pressOn($('outside')!)
    expect(log.filter((l) => l === 'close')).toHaveLength(1)
    expect(outside).not.toHaveBeenCalled()
  })

  // jsdom lays nothing out: each menu's box is its own place (its style), the
  // layer narrower than the menu, the item 40 px down the menu.
  const layOut = (layerSize = { width: 180, height: 200 }) => {
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const el = this as HTMLElement
      if (el.classList?.contains('svc-menu')) {
        const sub = !el.hasAttribute('data-item-menu')
        const size = sub ? layerSize : menuSize
        const cap = parseFloat(el.style.maxHeight)
        return box(parseFloat(el.style.top) || 0, parseFloat(el.style.left) || 0, size.width, Number.isFinite(cap) ? Math.min(cap, size.height) : size.height)
      }
      if (el.hasAttribute?.('data-sub-open')) {
        const m = el.closest('.svc-menu') as HTMLElement
        return box((parseFloat(m.style.top) || 0) + 40, parseFloat(m.style.left) || 0, menuSize.width, 26)
      }
      return boxes.get(this)?.() ?? box(0, 0, 0, 0)
    }
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return this.classList?.contains('svc-menu') ? (this.hasAttribute('data-item-menu') ? menuSize.height : layerSize.height) : 0 } })
  }
  const openLayer = async () => {
    await openByTrigger()
    await act(async () => { $('pick')!.click() })
    await settle()
  }

  it('it is placed beside the menu on its right, its top on its item\'s, and shown once placed', async () => {
    await show(layered())
    layOut()
    await openLayer()
    const m = menu()!
    const l = layer()!
    expect(parseFloat(l.style.left)).toBe(parseFloat(m.style.left) + 200 + 2)
    expect(parseFloat(l.style.top)).toBe(parseFloat(m.style.top) + 40)
    expect(l.style.visibility).toBe('')
  })

  it('with no room on the right: on the left of the menu; at the bottom of the window: lifted into it, never past its edges', async () => {
    await show(layered())
    boxes.set($('trigger')!, () => box(560, 760, 24, 24))
    layOut()
    await openLayer()
    const m = menu()!
    const l = layer()!
    expect(parseFloat(m.style.left) + 200).toBeLessThanOrEqual(992)
    expect(parseFloat(l.style.left)).toBe(parseFloat(m.style.left) - 2 - 180)
    expect(parseFloat(l.style.top) + 200).toBeLessThanOrEqual(792)
    expect(parseFloat(l.style.top)).toBeGreaterThanOrEqual(8)
  })

  it('the arrows that leave its item in the menu shut the layer; Left on its item, the layer open, shuts it', async () => {
    await show(layered())
    await openLayer()
    expect(layer()).not.toBeNull()
    // The focus back in the menu with the layer open (a press on the menu's own padding puts it there).
    $('pick')!.focus()
    await onKey('ArrowDown')
    expect(document.activeElement).toBe(item('Charlie'))
    expect(layer()).toBeNull()
    await onKey('ArrowUp')
    await onKey('ArrowRight')
    await settle()
    expect(layer()).not.toBeNull()
    $('pick')!.focus()
    await onKey('ArrowLeft')
    expect(layer()).toBeNull()
    expect(document.activeElement).toBe($('pick'))
    expect(log).not.toContain('close')
  })

  it('a resize that leaves the menu where it is still places the layer again, inside the window', async () => {
    await show(layered())
    layOut()
    await openLayer()
    const { left, top } = menu()!.style
    expect(parseFloat(layer()!.style.left)).toBe(parseFloat(left) + 200 + 2)
    // Narrower: the menu still fits where it is; the layer no longer fits on its right, nor on its left.
    sizeWindow(450, 800)
    await fire(window, new Event('resize'))
    await frame()
    await settle()
    expect(menu()!.style.left).toBe(left)
    expect(menu()!.style.top).toBe(top)
    expect(parseFloat(layer()!.style.left) + 180).toBeLessThanOrEqual(450 - 8)
    expect(parseFloat(layer()!.style.left)).toBeGreaterThanOrEqual(8)
  })

  /** A ResizeObserver stand-in: every element an observer watches, with its
   *  call, until that observer is disconnected. */
  const watchSizes = () => {
    const live = new Map<object, { el: Element; call: () => void; by: object }>()
    ;(globalThis as any).ResizeObserver = class {
      private me = {}
      constructor(private call: () => void) {}
      observe(el: Element) { live.set({}, { el, call: this.call, by: this.me }) }
      unobserve() {}
      disconnect() { for (const [k, w] of [...live]) if (w.by === this.me) live.delete(k) }
    }
    return live
  }

  it('a layer that grows after it is drawn (the picker\'s "+29 more…") is placed again, lifted into the window; the observer goes with the layer', async () => {
    // What a ResizeObserver watches, and the calls it has not had disconnected.
    const live = watchSizes()
    try {
      await show(layered())
      boxes.set($('trigger')!, () => box(560, 760, 24, 24))
      const size = { width: 180, height: 200 }
      layOut(size)
      await openLayer()
      const l = layer()!
      expect([...live.values()].some((w) => w.el === l), 'the layer is watched').toBe(true)
      const before = parseFloat(l.style.top)
      expect(before + size.height).toBeLessThanOrEqual(792)
      // Its picker expands: the layer is taller than the room under its item.
      size.height = 600
      expect(before + size.height).toBeGreaterThan(792)
      await act(async () => { for (const w of [...live.values()]) if (w.el === l) w.call() })
      await settle()
      expect(parseFloat(l.style.top) + size.height).toBeLessThanOrEqual(792)
      expect(parseFloat(l.style.top)).toBeGreaterThanOrEqual(8)
      expect(parseFloat(l.style.top)).toBeLessThan(before)
      // Shut, it is no longer watched.
      await act(async () => { $('pick')!.click() })
      await settle()
      expect(layer()).toBeNull()
      expect([...live.values()].some((w) => w.el === l)).toBe(false)
    } finally {
      delete (globalThis as any).ResizeObserver
    }
  })

  it('a layer lifted flush to the window\'s foot, its box at its cap, whose content then grows is placed again: its content is watched as well as its box', async () => {
    const live = watchSizes()
    // As a browser measures: a box with no scrollbar has its client height
    // its own height, so the height read is the content's.
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(this: HTMLElement) { return this.classList?.contains('svc-menu') ? this.getBoundingClientRect().height : 0 } })
    try {
      await show(layered())
      boxes.set($('trigger')!, () => box(560, 760, 24, 24))
      const size = { width: 180, height: 500 }
      layOut(size)
      await openLayer()
      const l = layer()!
      const before = parseFloat(l.style.top)
      // Lifted to end at the window's foot: its cap is its height, so its box
      // can grow no more.
      expect(before + size.height).toBe(792)
      expect(parseFloat(l.style.maxHeight)).toBe(size.height)
      expect([...live.values()].some((w) => w.el !== l && l.contains(w.el)), 'the layer\'s content is watched').toBe(true)
      // Its content grows; its box, at its cap, keeps its size, so only what
      // watches the content hears it.
      size.height = 600
      await act(async () => { for (const w of [...live.values()]) if (w.el !== l && l.contains(w.el)) w.call() })
      await settle()
      expect(parseFloat(l.style.top) + size.height).toBeLessThanOrEqual(792)
      expect(parseFloat(l.style.top)).toBeLessThan(before)
      expect(parseFloat(l.style.maxHeight)).toBeGreaterThanOrEqual(size.height)
      // Shut, neither it nor its content is watched.
      await act(async () => { $('pick')!.click() })
      await settle()
      expect(layer()).toBeNull()
      expect([...live.values()].some((w) => w.el === l || l.contains(w.el))).toBe(false)
    } finally {
      delete (globalThis as any).ResizeObserver
      delete (HTMLElement.prototype as any).clientHeight
    }
  })

  it('in a window shorter than the layer: a cap and its own scroll', async () => {
    sizeWindow(1000, 240)
    await show(layered())
    boxes.set($('trigger')!, () => box(10, 100, 24, 24))
    layOut({ width: 180, height: 400 })
    await openLayer()
    const l = layer()!
    expect(parseFloat(l.style.top)).toBe(8)
    expect(parseFloat(l.style.maxHeight)).toBe(240 - 8 - 8)
  })
})

// --- its tab, the native panes, its layer ---------------------------------------

describe('its tab, the native panes and its layer', () => {
  it('holds the native panes aside while it is mounted, and only then', async () => {
    const before = usePaneOcclusionStore.getState().menus
    await show(three())
    await openByTrigger()
    expect(usePaneOcclusionStore.getState().menus).toBe(before + 1)
    await fire(item('Alpha'), key('Escape'))
    expect(usePaneOcclusionStore.getState().menus).toBe(before)
  })

  it('closes when its tab leaves the screen', async () => {
    const closed = vi.fn()
    let setShown: (v: boolean) => void = () => {}
    function Tab({ children }: { children: React.ReactNode }) {
      const [shown, set] = useState(true)
      setShown = set
      return <TabOnScreen shown={shown}>{children}</TabOnScreen>
    }
    await show(three(), { onClose: closed, wrap: (n) => <Tab>{n}</Tab> })
    await openByTrigger()
    expect(menu()).not.toBeNull()
    await act(async () => { setShown(false) })
    await settle()
    expect(closed).toHaveBeenCalledOnce()
    expect(menu()).toBeNull()
  })

  it('is drawn on the page itself, fixed, at one z-index above dialogs and toasts and under the window-close layer', async () => {
    await show(three())
    await openByTrigger()
    expect(menu()!.closest('[data-testid="trigger"]')).toBeNull()
    expect(container.contains(menu())).toBe(false)
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    const rule = /\n\.svc-menu \{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toMatch(/position: fixed/)
    const z = Number(/z-index: (\d+)/.exec(rule)?.[1])
    expect(z).toBeGreaterThan(110)
    expect(z).toBeLessThan(200)
  })
})

// --- the one "..." ------------------------------------------------------------

describe('the one "..." (DotsButton)', () => {
  it('opens its menu with itself as the anchor, says so, and keeps the press from the row under it', async () => {
    const onOpen = vi.fn()
    const row = vi.fn()
    await act(async () => { root.render(<div onClick={row}><DotsButton label="Lab host actions" expanded={false} onOpen={onOpen} testId="dots" /></div>) })
    const b = $('dots')!
    expect(b.getAttribute('aria-haspopup')).toBe('menu')
    expect(b.getAttribute('aria-expanded')).toBe('false')
    expect(b.getAttribute('aria-label')).toBe('Lab host actions')
    await act(async () => { b.click() })
    expect(onOpen).toHaveBeenCalledWith(b)
    expect(row).not.toHaveBeenCalled()
  })

  it('its look has one source: the overlays\' own sheet restyles neither the "..." nor the menu', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/components/services/servicesCss.ts'), 'utf8')
    // A rule whose selector ends on the "..." (its hover and expanded states, its glyph), not a list that merely names it.
    expect(css).not.toMatch(/\.svc-dots(?:[:\[][^{,\n]*)?(?:\s+svg)?\s*\{/)
    expect(css).not.toMatch(/\.svc-(menu|mi|ml|mr|mb)(?![\w-])[^{\n]*\{/)
    // The overlays' button reset leaves the "..." its colour: `.svc-panel button { color: inherit }` (0,1,1)
    // beats styles.css's `.svc-dots` (0,1,0), and the "..." at rest would take the panel's colour, not the muted grey.
    expect(css).not.toMatch(/\.svc-panel button\s*\{[^}]*\bcolor\s*:/)
    // The exemption is `:where(...)`, which counts for nothing: a bare `:not(.svc-dots)` takes its argument's weight,
    // lifts the reset to 0,2,1 and beats the 0,2,0 colours of the unchosen tab (.svc-seg) and the Usage chevrons (.svc-exp).
    expect(css).toContain('.svc-panel button:where(:not(.svc-dots)) { color: inherit; }')
    expect(css).not.toContain('button:not(')
  })

  it('its glyph has a size of its own, so a surface whose class does not size it is not left at the full button', async () => {
    await act(async () => { root.render(<DotsButton label="Tip options" expanded={false} onOpen={() => {}} testId="dots" className="plain-class" />) })
    const g = $('dots')!.querySelector('svg')!
    expect(g.getAttribute('width')).toBe('14')
    expect(g.getAttribute('height')).toBe('14')
  })

  it('hands its button to a ref, for a surface that gives the focus back to it', async () => {
    const ref = React.createRef<HTMLButtonElement>()
    await act(async () => { root.render(<DotsButton ref={ref} label="More" expanded={false} onOpen={() => {}} testId="dots" />) })
    expect(ref.current).toBe($('dots'))
  })

  it('off, it says so (aria-disabled) and a press does nothing', async () => {
    const onOpen = vi.fn()
    const row = vi.fn()
    await act(async () => { root.render(<div onClick={row}><DotsButton label="More actions" expanded={false} onOpen={onOpen} testId="dots" disabled /></div>) })
    const b = $('dots')!
    expect(b.getAttribute('aria-disabled')).toBe('true')
    expect(b.hasAttribute('disabled')).toBe(false)
    await act(async () => { b.click() })
    expect(onOpen).not.toHaveBeenCalled()
    expect(row).not.toHaveBeenCalled()
  })
})

// --- fixtures -------------------------------------------------------------------

function services(): void {
  const NOW = 1_765_200_000_000
  const diag = {
    capturedAt: NOW,
    services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening', port: 43909, pid: 4242, startedAt: NOW - 5_000_000 }],
    log: [],
    pty: { sessions: [], totals: { activeSessions: 0, bytesFromPty: 0, resizes: 0, desyncs: 0 }, recentEvents: [] },
    watchdog: { activeSessions: 0, waitingSessions: 0, silentSessions: 0, throttle: { stallsLastMin: 0, tickMs: 5000 }, sessions: [] },
  } as unknown as DiagnosticsSnapshot
  const helpers = {
    capturedAt: NOW, since: NOW - 86_400_000, events: [],
    machines: [{ id: 'this-computer', holders: 1, answered: 1, older: 0, held: 1, cpu: 5, mem: 1, up: 1000, started: NOW - 1000, errors: 0, version: [0, 3, 0], readAt: NOW, history: { cpu: [], mem: [] }, linkedAt: NOW, lostAt: null }],
  } as unknown as HelperHealthSnapshot
  ;(window as any).electronAPI = {
    serviceHealth: { get: vi.fn().mockResolvedValue(diag), restart: vi.fn().mockResolvedValue({ ok: true }), onUpdate: vi.fn(() => () => {}), helpers: vi.fn().mockResolvedValue(helpers) },
    machines: {
      status: vi.fn().mockResolvedValue({ id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } }),
      runSelfTest: vi.fn().mockResolvedValue({ ok: true, at: 1 }),
      remote: { state: vi.fn().mockResolvedValue({ machines: [] }), check: vi.fn().mockResolvedValue({ ok: true }) },
    },
    debug: { openFolder: vi.fn() },
  }
}
