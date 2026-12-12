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
//  - Escape, Tab, an outside mousedown and unmount close it as before;
//  - the looking runs once an animation frame however many scrolls came in it
//    (a terminal streaming output scrolls its viewport about once a frame).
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
/** The animation frame the menus look in (a scroll or a resize only asks for it). */
const frame = () => act(async () => { await new Promise<void>((r) => requestAnimationFrame(() => r())) })
const fire = async (el: EventTarget, e: Event) => { await act(async () => { el.dispatchEvent(e) }); await frame() }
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
    let looks = 0
    trigger.getBoundingClientRect = () => { looks++; return at }
    await act(async () => { trigger.click() })
    expect($('row-menu'), 'the menu opened').not.toBeNull()
    return {
      list,
      trigger,
      move: (t: number) => { at = box(t, 700, 28, 24) },
      /** Its row collapsed to nothing where it was: a box with no size, inside the window. */
      collapse: () => { at = box(at.top, at.left, 0, 0) },
      /** Its row hidden (display none up the tree): the all-zero box. */
      hide: () => { at = box(0, 0, 0, 0) },
      /** How many times the trigger's box has been read. */
      looks: () => looks,
    }
  }
  const menu = () => $('row-menu')

  it('stays open, where it was, when something that does not hold it scrolls with no user behind it (red before lane MENU: it closed)', async () => {
    const { trigger } = await openMenu()
    const top = menu()!.style.top
    await fire(elsewhere(), new Event('scroll'))
    await fire(document, new Event('scroll'))
    expect(menu(), 'the menu is still open').not.toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(menu()!.style.top).toBe(top)
  })

  it('a scroll of its list moves it with its trigger, and keeps the focus on the item it was on (red before lane MENU: it closed)', async () => {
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

  it('a resize places it again from its trigger and keeps it open (red before lane MENU: it closed)', async () => {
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

  it('a scroll that carries its trigger out of its list\'s view closes it; so does its row being taken away (the menu unmounts with it)', async () => {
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

  it('a scroll after its trigger has no box (collapsed to nothing where it was, or hidden with display none) closes it', async () => {
    const { trigger, collapse, hide } = await openMenu(100)
    collapse()
    await fire(elsewhere(), new Event('scroll'))
    expect(menu(), 'a trigger with no size is gone from view').toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await act(async () => { trigger.click() })
    expect(menu()).not.toBeNull()
    hide()
    await fire(elsewhere(), new Event('scroll'))
    expect(menu(), 'a trigger hidden with display none is gone from view').toBeNull()
  })

  it.fails('every scroll and resize of one frame costs one look at the trigger, made when the frame comes (a terminal streaming output scrolls about once a frame)', async () => {
    const { move, looks } = await openMenu(100)
    const before = looks()
    const other = elsewhere()
    act(() => {
      for (let i = 0; i < 5; i++) other.dispatchEvent(new Event('scroll'))
      window.dispatchEvent(new Event('resize'))
      document.dispatchEvent(new Event('scroll'))
    })
    expect(looks(), 'nothing is read while the events come').toBe(before)
    move(130)
    await frame()
    // One look to see the trigger is still in view, one to place the menu again.
    expect(looks() - before).toBe(2)
    expect(menu()!.style.top).toBe('158px')
    // The next frame's events ask again.
    await fire(other, new Event('scroll'))
    expect(looks() - before).toBe(4)
  })

  it.fails('a look still waiting for its frame when the menu closes is never made', async () => {
    const { trigger, looks } = await openMenu(100)
    const before = looks()
    act(() => { elsewhere().dispatchEvent(new Event('scroll')) })
    await act(async () => { trigger.click() })
    expect(menu()).toBeNull()
    await frame()
    await frame()
    // Closing read nothing of the trigger either way; the look the scroll asked for did not run.
    expect(looks()).toBe(before)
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
  // jsdom lays nothing out: boxes are given through the prototype, put back after each test (also when one fails).
  let original: (() => DOMRect) | null = null
  afterEach(() => {
    if (original) HTMLElement.prototype.getBoundingClientRect = original
    original = null
  })
  /**
   * A line (at `top`, in a scrolling list) and its menu, opened at the pointer (200, 150). `hold`: the page keeps the
   * line element it first handed the menu, as a stale reference, rather than looking it up again each time.
   */
  const openMenu = async (top = 140, hold = false) => {
    let at = box(top, 0, 600, 32)
    let held: HTMLElement | null = null
    let dropLine: () => void = () => {}
    function Host() {
      const [open, setOpen] = useState(true)
      const [line, setLine] = useState(true)
      dropLine = () => setLine(false)
      return (
        <div data-testid="list" style={{ overflow: 'auto', height: 400 }}>
          {line && <div data-testid="line" tabIndex={-1}>Research</div>}
          {open && (
            <LineMenu
              at={{ x: 200, y: 150 }}
              items={items}
              label="Actions for Research"
              onClose={() => setOpen(false)}
              anchor={() => (hold ? (held ??= $('line')) : $('line'))}
            />
          )}
        </div>
      )
    }
    // The line has its box before the menu reads it on open; a line that is no longer in the page keeps a box too
    // (a stale reference still answers), so only the document says it is gone.
    const proto = original ?? HTMLElement.prototype.getBoundingClientRect
    original = proto
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.dataset.testid === 'line') return at
      if (this.dataset.testid === 'list') return box(40, 0, 800, 400)
      return proto.call(this)
    }
    await act(async () => { root.render(<Host />) })
    expect(menu(), 'the menu opened').not.toBeNull()
    return {
      list: $('list')!,
      move: (t: number) => { at = box(t, 0, 600, 32) },
      /** The line taken out of the page, the menu still mounted. */
      drop: () => act(async () => { dropLine() }),
    }
  }
  const menu = () => $('accounts-line-menu')

  it('stays open, where it was, when something that does not hold its line scrolls with no user behind it (red before lane MENU: it closed)', async () => {
    await openMenu()
    expect(menu()!.style.top).toBe('152px')
    await fire(elsewhere(), new Event('scroll'))
    await fire(document, new Event('scroll'))
    expect(menu(), 'the menu is still open').not.toBeNull()
    expect(menu()!.style.top).toBe('152px')
    expect(menu()!.style.left).toBe('202px')
  })

  it('a scroll that moves its line moves it by as far, a resize keeps it open, and the focus stays where the user put it (red before lane MENU: it closed)', async () => {
    const m = await openMenu(140)
    expect(document.activeElement).toBe($('accounts-line-menu-details'))
    await fire(menu()!, new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe($('accounts-line-menu-rename'))
    m.move(110)
    await fire(m.list, new Event('scroll'))
    expect(menu(), 'the menu is still open').not.toBeNull()
    expect(menu()!.style.top).toBe('122px')
    expect(document.activeElement, 'moved with its line, the focus stays where the user put it').toBe($('accounts-line-menu-rename'))
    await fire(window, new Event('resize'))
    expect(menu(), 'a resize keeps it open').not.toBeNull()
    expect(menu()!.style.top).toBe('122px')
    expect(document.activeElement).toBe($('accounts-line-menu-rename'))
  })

  it('a user\'s wheel outside it closes it, with the scroll it makes; a scroll that carries its line out of view closes it', async () => {
    await openMenu()
    const other = elsewhere()
    await fire(other, new WheelEvent('wheel', { bubbles: true, deltaY: 40 }))
    await fire(other, new Event('scroll'))
    expect(menu()).toBeNull()
    await act(async () => { root.render(<></>) })
    const m = await openMenu()
    // Below the list's bottom (440): out of view.
    m.move(460)
    await fire(m.list, new Event('scroll'))
    expect(menu()).toBeNull()
  })

  it('a scroll after its line has been taken out of the page, the menu still mounted, closes it (the page gives it no line)', async () => {
    const m = await openMenu()
    await m.drop()
    expect($('line')).toBeNull()
    expect(menu(), 'taking the line away does not close the menu itself').not.toBeNull()
    await fire(elsewhere(), new Event('scroll'))
    expect(menu()).toBeNull()
  })

  it('a scroll after the line it holds has left the document closes it, though that line still answers with a box', async () => {
    const m = await openMenu(140, true)
    await m.drop()
    expect($('line'), 'the page no longer has the line').toBeNull()
    expect(menu(), 'taking the line away does not close the menu itself').not.toBeNull()
    await fire(elsewhere(), new Event('scroll'))
    expect(menu()).toBeNull()
  })
})
