// @vitest-environment jsdom
//
// 2.1.3-beta.37, lane MENU: the shared "..." row menu (ui/RowMenu.tsx) and the
// Accounts page's right-click line menu (accounts/LineMenu.tsx) and what
// scrolls around them. Both closed on ANY scroll anywhere in the window (a
// capture listener on window with no look at what scrolled) and on any
// resize: a press on "..." while something else in the window scrolled -- the
// tab strip's smooth reveal, the sidebar bringing a row into view, a layout
// clamp -- flashed the menu and lost it. The rule now is the one the account
// identity editor (settings/accounts/IdentityEditor.tsx) already kept:
//  - a user's scroll outside the menu (the wheel, a touch drag) closes it;
//  - any other scroll, and a resize, place it again from what it opened from
//    (RowMenu: its trigger; LineMenu: its line, by as far as the line moved),
//    and close it only when that is gone or out of view;
//  - Escape, Tab, an outside mousedown and unmount close it as before.
// The Machines page's menu (machines/MachineMenu.tsx) has the same rule; its
// tests are in remote-machines-section.test.tsx. jsdom lays nothing out, so
// what a menu opens from is given a box here.
import React, { act, useState } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { RowMenu } from '../../../src/renderer/components/ui/RowMenu'
import { LineMenu } from '../../../src/renderer/components/accounts/LineMenu'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const box = (top: number, left: number, width: number, height: number) =>
  ({ top, bottom: top + height, left, right: left + width, width, height, x: left, y: top, toJSON() { return this } }) as DOMRect

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
})

const $ = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const fire = async (el: EventTarget, e: Event) => { await act(async () => { el.dispatchEvent(e) }) }
/** Something else in the window that scrolls, holding neither the menu nor what it opened from. */
const elsewhere = () => document.body.appendChild(document.createElement('div'))

describe('the "..." row menu (ui/RowMenu) and scrolling', () => {
  const items = [
    { key: 'one', label: 'One', onSelect: vi.fn() },
    { key: 'two', label: 'Two', onSelect: vi.fn() },
    { key: 'three', label: 'Three', onSelect: vi.fn() },
  ]
  /** A RowMenu in a scrolling list (overflow auto, 300 px tall from 50), its trigger at `top`, the menu open. */
  const openMenu = async (top = 100) => {
    await act(async () => {
      root.render(
        <div data-testid="list" style={{ overflow: 'auto', height: 300 }}>
          <RowMenu label="Row actions" testId="row" itemTestId={(k) => `row-${k}`} items={items} />
        </div>,
      )
    })
    const list = $('list')!
    list.getBoundingClientRect = () => box(50, 0, 800, 300)
    const trigger = $('row') as HTMLButtonElement
    let at = box(top, 700, 28, 24)
    trigger.getBoundingClientRect = () => at
    await act(async () => { trigger.click() })
    expect($('row-menu'), 'the menu opened').not.toBeNull()
    return { list, trigger, move: (t: number) => { at = box(t, 700, 28, 24) } }
  }
  const menu = () => $('row-menu')

  it.fails('stays open, where it was, when something that does not hold it scrolls with no user behind it (red before lane MENU: it closed)', async () => {
    const { trigger } = await openMenu()
    const top = menu()!.style.top
    await fire(elsewhere(), new Event('scroll'))
    await fire(document, new Event('scroll'))
    expect(menu(), 'the menu is still open').not.toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(menu()!.style.top).toBe(top)
  })

  it.fails('a scroll of its list moves it with its trigger, and keeps the focus on the item it was on (red before lane MENU: it closed)', async () => {
    const { list, move } = await openMenu(100)
    expect(menu()!.style.top).toBe('128px')
    expect(menu()!.style.right).toBe(`${window.innerWidth - 728}px`)
    await fire(menu()!, new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe($('row-two'))
    move(180)
    await fire(list, new Event('scroll'))
    expect(menu(), 'the menu is still open').not.toBeNull()
    expect(menu()!.style.top).toBe('208px')
    expect(document.activeElement, 'placed again, the focus stays where the user put it').toBe($('row-two'))
  })

  it.fails('a resize places it again from its trigger and keeps it open (red before lane MENU: it closed)', async () => {
    const { move } = await openMenu(100)
    move(140)
    await fire(window, new Event('resize'))
    expect(menu(), 'the menu is still open').not.toBeNull()
    expect(menu()!.style.top).toBe('168px')
  })

  it('a user\'s wheel outside it closes it, with the scroll it makes; so does a touch drag; a wheel on the menu itself does not', async () => {
    const { trigger } = await openMenu()
    await fire(menu()!, new WheelEvent('wheel', { bubbles: true, deltaY: 40 }))
    expect(menu(), 'a wheel on the menu leaves it open').not.toBeNull()
    const other = elsewhere()
    await fire(other, new WheelEvent('wheel', { bubbles: true, deltaY: 40 }))
    await fire(other, new Event('scroll'))
    expect(menu()).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await act(async () => { trigger.click() })
    expect(menu()).not.toBeNull()
    await fire(other, new Event('touchmove', { bubbles: true }))
    await fire(other, new Event('scroll'))
    expect(menu()).toBeNull()
  })

  it('a scroll that carries its trigger out of its list\'s view closes it; so does one after the trigger has gone', async () => {
    const { list, trigger, move } = await openMenu(100)
    // Above the list's top (50), still inside the window: out of view all the same.
    move(10)
    await fire(list, new Event('scroll'))
    expect(menu()).toBeNull()
    move(100)
    await act(async () => { trigger.click() })
    expect(menu()).not.toBeNull()
    // Its row is taken away under it: the menu goes with it.
    await act(async () => { root.render(<div data-testid="list" />) })
    expect($('row')).toBeNull()
    expect(menu()).toBeNull()
    await fire(document, new Event('scroll'))
    expect(menu()).toBeNull()
  })

  it('Escape, Tab, an outside mousedown and a second press still close it, as before', async () => {
    const { trigger } = await openMenu()
    await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(menu()).toBeNull()
    await act(async () => { trigger.click() })
    await act(async () => { trigger.click() })
    expect(menu()).toBeNull()
    await act(async () => { trigger.click() })
    await fire(document, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(trigger)
    await act(async () => { trigger.click() })
    await fire(menu()!, new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})

describe('the Accounts page\'s right-click line menu (accounts/LineMenu) and scrolling', () => {
  const items = [
    { key: 'details', label: 'Open details', onSelect: vi.fn() },
    { key: 'rename', label: 'Rename', onSelect: vi.fn() },
  ]
  /** A line (at `top`, in a scrolling list) and its menu, opened at the pointer (200, 150). */
  const openMenu = async (top = 140) => {
    let at = box(top, 0, 600, 32)
    function Host() {
      const [open, setOpen] = useState(true)
      return (
        <div data-testid="list" style={{ overflow: 'auto', height: 400 }}>
          <div data-testid="line" tabIndex={-1}>Research</div>
          {open && <LineMenu at={{ x: 200, y: 150 }} items={items} label="Actions for Research" onClose={() => setOpen(false)} anchor={() => $('line')} />}
        </div>
      )
    }
    // The line has its box before the menu reads it on open.
    const get = () => at
    const proto = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.dataset.testid === 'line') return get()
      if (this.dataset.testid === 'list') return box(40, 0, 800, 400)
      return proto.call(this)
    }
    await act(async () => { root.render(<Host />) })
    expect(menu(), 'the menu opened').not.toBeNull()
    return { list: $('list')!, move: (t: number) => { at = box(t, 0, 600, 32) }, restore: () => { HTMLElement.prototype.getBoundingClientRect = proto } }
  }
  const menu = () => $('accounts-line-menu')

  it.fails('stays open, where it was, when something that does not hold its line scrolls with no user behind it (red before lane MENU: it closed)', async () => {
    const m = await openMenu()
    try {
      expect(menu()!.style.top).toBe('152px')
      await fire(elsewhere(), new Event('scroll'))
      await fire(document, new Event('scroll'))
      expect(menu(), 'the menu is still open').not.toBeNull()
      expect(menu()!.style.top).toBe('152px')
      expect(menu()!.style.left).toBe('202px')
    } finally { m.restore() }
  })

  it.fails('a scroll that moves its line moves it by as far, and a resize keeps it open (red before lane MENU: it closed)', async () => {
    const m = await openMenu(140)
    try {
      m.move(110)
      await fire(m.list, new Event('scroll'))
      expect(menu(), 'the menu is still open').not.toBeNull()
      expect(menu()!.style.top).toBe('122px')
      await fire(window, new Event('resize'))
      expect(menu(), 'a resize keeps it open').not.toBeNull()
      expect(menu()!.style.top).toBe('122px')
    } finally { m.restore() }
  })

  it('a user\'s wheel outside it closes it, with the scroll it makes; a scroll that carries its line out of view closes it', async () => {
    let m = await openMenu()
    try {
      const other = elsewhere()
      await fire(other, new WheelEvent('wheel', { bubbles: true, deltaY: 40 }))
      await fire(other, new Event('scroll'))
      expect(menu()).toBeNull()
    } finally { m.restore() }
    await act(async () => { root.render(<></>) })
    m = await openMenu()
    try {
      // Below the list's bottom (440): out of view.
      m.move(460)
      await fire(m.list, new Event('scroll'))
      expect(menu()).toBeNull()
    } finally { m.restore() }
  })
})
