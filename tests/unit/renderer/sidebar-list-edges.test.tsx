// @vitest-environment jsdom
// 2.1.3-beta.44, lane SIDE44: the left panel's lists have no scrollbar. A chevron at an edge says there is more that way
// (ListEdges): at the bottom while there is more below, at the top while there is more above. A press moves the list a page
// less a card; holding it goes on. jsdom lays nothing out, so each list is given its measure.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { fakeResizeObservers, type FakeResizeObservers } from '../../helpers/fake-resize-observer'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { ListEdges, listEdges, pageStep, HOLD_DELAY_MS, HOLD_STEP_MS } = await import('../../../src/renderer/components/sidebar/ListEdges')

/** A list's measure as the browser would give it, with scrollTop held inside it. */
interface Measure { content: number; box: number; top: number }
function measure(el: Element, m: { content: number; box: number }): Measure {
  const s: Measure = { ...m, top: 0 }
  const most = () => Math.max(0, s.content - s.box)
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => Math.min(s.top, most()), set: (v: number) => { s.top = Math.max(0, Math.min(v, most())) } })
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => Math.max(s.content, s.box) })
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => s.box })
  return s
}

describe('the pure rules', () => {
  const at = (scrollTop: number, clientHeight: number, scrollHeight: number) => listEdges({ scrollTop, clientHeight, scrollHeight })

  it('above and below from four positions: all in sight, at the top, in the middle, at the end', () => {
    expect(at(0, 400, 400)).toEqual({ above: false, below: false })
    expect(at(0, 400, 900)).toEqual({ above: false, below: true })
    expect(at(250, 400, 900)).toEqual({ above: true, below: true })
    expect(at(500, 400, 900)).toEqual({ above: true, below: false })
    expect(listEdges(null)).toEqual({ above: false, below: false })
  })

  it('a pixel of rounding is not more', () => {
    expect(at(0.6, 400, 401)).toEqual({ above: false, below: false })
    expect(at(499.4, 400, 900.2)).toEqual({ above: true, below: false })
    expect(at(0, 400, 402)).toEqual({ above: false, below: true })
  })

  it('a press moves a page less a card, and never less than half a page', () => {
    expect(pageStep(400, 46)).toBe(354)
    expect(pageStep(400, 0)).toBe(400)
    expect(pageStep(60, 46)).toBe(30)
  })
})

describe('the two chevrons of a list (ListEdges)', () => {
  let container: HTMLDivElement
  let root: Root
  let observers: FakeResizeObservers
  let shown: boolean[] = []

  beforeEach(() => {
    observers = fakeResizeObservers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    shown = []
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    observers.restore()
    vi.useRealTimers()
  })

  function Harness({ rows }: { rows: number }) {
    const ref = React.useRef<HTMLDivElement>(null)
    return (
      <div className="ledges">
        <div ref={ref} data-testid="list" tabIndex={0}>
          <div data-testid="content">
            {Array.from({ length: rows }, (_, i) => <div key={i} className="q2-row">{i}</div>)}
          </div>
        </div>
        <ListEdges listRef={ref} onOverflow={(v) => shown.push(v)} />
      </div>
    )
  }

  const list = () => container.querySelector('[data-testid="list"]') as HTMLDivElement
  const up = () => container.querySelector('[data-testid="list-edge-up"]') as HTMLButtonElement | null
  const down = () => container.querySelector('[data-testid="list-edge-down"]') as HTMLButtonElement | null
  /** The list's own report of a scroll, as the browser fires it. */
  const scrollTo = (top: number) => act(() => { list().scrollTop = top; list().dispatchEvent(new Event('scroll')) })
  const resize = () => act(() => { observers.fire() })

  /** Draws a list of `content` px of rows in a 400 px box; a card is 46 px. */
  function draw(content: number, box = 400): Measure {
    act(() => root.render(<Harness rows={3} />))
    const s = measure(list(), { content, box })
    for (const card of Array.from(container.querySelectorAll('.q2-row'))) Object.defineProperty(card, 'offsetHeight', { configurable: true, value: 46 })
    resize()
    return s
  }

  const pointer = (el: Element, type: string, extra: MouseEventInit = {}) => {
    const ev = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...extra })
    act(() => { el.dispatchEvent(ev) })
    return ev
  }
  /** A press by pointer: down, up, then the click the browser makes of it. */
  const press = (el: Element) => {
    pointer(el, 'pointerdown')
    if (el.isConnected) { pointer(el, 'pointerup'); pointer(el, 'click', { detail: 1 }) }
  }

  it('a list that fits has none; one with more below has Scroll down, and Scroll up once it has moved', () => {
    draw(400)
    expect(up()).toBeNull()
    expect(down()).toBeNull()
    act(() => root.unmount())
    root = createRoot(container)
    draw(1400)
    expect(up()).toBeNull()
    expect(down()!.getAttribute('aria-label')).toBe('Scroll down')
    scrollTo(300)
    expect(up()!.getAttribute('aria-label')).toBe('Scroll up')
    expect(down()).not.toBeNull()
  })

  it('at the end there is nothing below', () => {
    draw(1400)
    scrollTo(1000)
    expect(down()).toBeNull()
    expect(up()).not.toBeNull()
    scrollTo(0)
    expect(up()).toBeNull()
  })

  it('content that shrinks takes the chevron away, and content that grows brings it', () => {
    const s = draw(1400)
    expect(down()).not.toBeNull()
    s.content = 380
    resize()
    expect(down()).toBeNull()
    s.content = 1400
    resize()
    expect(down()).not.toBeNull()
  })

  it('it watches the list and what is in it, a row added later too', async () => {
    const s = draw(380)
    expect(observers.watched()).toContain(list())
    expect(observers.watched()).toContain(container.querySelector('[data-testid="content"]'))
    const extra = document.createElement('div')
    s.content = 1400
    await act(async () => { list().appendChild(extra); await Promise.resolve() })
    expect(observers.watched()).toContain(extra)
    expect(down()).not.toBeNull()
    await act(async () => { extra.remove(); await Promise.resolve() })
    expect(observers.watched()).not.toContain(extra)
  })

  it('says whether there is more than the box holds, for the search row', () => {
    const s = draw(1400)
    expect(shown[shown.length - 1]).toBe(true)
    s.content = 300
    resize()
    expect(shown[shown.length - 1]).toBe(false)
  })

  it('a press moves by a page less a card, both ways', () => {
    draw(1400)
    press(down()!)
    expect(list().scrollTop).toBe(354)
    press(down()!)
    expect(list().scrollTop).toBe(708)
    press(up()!)
    expect(list().scrollTop).toBe(354)
  })

  it('a click with no press before it (a screen reader, a key) moves once; a press and its click move once', () => {
    draw(1400)
    act(() => { down()!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })) })
    expect(list().scrollTop).toBe(354)
    press(down()!)
    expect(list().scrollTop).toBe(708)
  })

  // The chevron a press moves to the end is gone under the pointer, so no release and no click reach it.
  it('a chevron that goes under the pointer takes its press with it: the next click with no press still moves', () => {
    draw(700)
    press(down()!)
    expect(list().scrollTop).toBe(300)
    expect(down()).toBeNull()
    act(() => { up()!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })) })
    expect(list().scrollTop).toBe(0)
  })

  // The chevron lies over the list, not inside it, so the browser finds nothing to scroll under a wheel on it.
  it('a wheel on a chevron moves the list by the same distance as over a card, up and down', () => {
    draw(1400)
    // The wheel, then the list's report of the scroll, which a browser fires and jsdom does not.
    const wheel = (el: Element, deltaY: number, extra: WheelEventInit = {}) => act(() => {
      el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, ...extra }))
      list().dispatchEvent(new Event('scroll'))
    })
    wheel(down()!, 200)
    expect(list().scrollTop).toBe(200)
    wheel(down()!, 200)
    expect(list().scrollTop).toBe(400)
    wheel(up()!, -150)
    expect(list().scrollTop).toBe(250)
    // A wheel with Ctrl held zooms: it moves no list over a card either.
    wheel(down()!, 200, { ctrlKey: true })
    expect(list().scrollTop).toBe(250)
    // Right after a press the chevron is still under the pointer.
    press(down()!)
    expect(list().scrollTop).toBe(604)
    wheel(down()!, 100)
    expect(list().scrollTop).toBe(704)
  })

  it('a right button does not move it', () => {
    draw(1400)
    pointer(down()!, 'pointerdown', { button: 2 })
    expect(list().scrollTop).toBe(0)
  })

  it('holding goes on, a release stops it', () => {
    vi.useFakeTimers()
    draw(3000)
    pointer(down()!, 'pointerdown')
    expect(list().scrollTop).toBe(354)
    act(() => { vi.advanceTimersByTime(HOLD_DELAY_MS - 1) })
    expect(list().scrollTop).toBe(354)
    act(() => { vi.advanceTimersByTime(1) })
    expect(list().scrollTop).toBe(708)
    act(() => { vi.advanceTimersByTime(HOLD_STEP_MS) })
    expect(list().scrollTop).toBe(1062)
    pointer(down()!, 'pointerup')
    act(() => { vi.advanceTimersByTime(HOLD_STEP_MS * 10) })
    expect(list().scrollTop).toBe(1062)
  })

  it('held to the end it stops by itself, and the chevron goes', () => {
    vi.useFakeTimers()
    draw(1100)
    pointer(down()!, 'pointerdown')
    act(() => { vi.advanceTimersByTime(HOLD_DELAY_MS + HOLD_STEP_MS * 10) })
    expect(list().scrollTop).toBe(700)
    expect(down()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('dragging off the chevron stops the hold', () => {
    vi.useFakeTimers()
    draw(3000)
    pointer(down()!, 'pointerdown')
    // React reads a leave from the pointerout that goes outside.
    pointer(down()!, 'pointerout', { relatedTarget: document.body })
    act(() => { vi.advanceTimersByTime(HOLD_DELAY_MS + HOLD_STEP_MS * 5) })
    expect(list().scrollTop).toBe(354)
  })

  // A press that takes the chevron away removes the button before its mousedown comes, so the pointerdown keeps the focus.
  it('a press of the main button cancels its pointerdown, the one of a press that takes the chevron away too', () => {
    draw(700)
    expect(pointer(down()!, 'pointerdown', { button: 2 }).defaultPrevented).toBe(false)
    expect(pointer(down()!, 'pointerdown').defaultPrevented).toBe(true)
    expect(down()).toBeNull()
  })

  it('the chevrons are out of the tab order, and a mousedown on one is cancelled', () => {
    draw(1400)
    scrollTo(300)
    for (const b of [up()!, down()!]) {
      expect(b.tagName).toBe('BUTTON')
      expect(b.getAttribute('type')).toBe('button')
      expect(b.tabIndex).toBe(-1)
      expect(pointer(b, 'mousedown').defaultPrevented).toBe(true)
    }
  })

  it('nothing is left behind: the observer, the scroll listener and a running hold go with it', () => {
    vi.useFakeTimers()
    draw(3000)
    const el = list()
    const off = vi.spyOn(el, 'removeEventListener')
    pointer(down()!, 'pointerdown')
    expect(vi.getTimerCount()).toBe(1)
    act(() => root.unmount())
    root = createRoot(container)
    expect(observers.live()).toBe(0)
    expect(off.mock.calls.map((c) => c[0])).toContain('scroll')
    expect(vi.getTimerCount()).toBe(0)
  })
})
