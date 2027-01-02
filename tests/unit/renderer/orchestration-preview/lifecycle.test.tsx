// @vitest-environment jsdom
/**
 * The Advanced Orchestration Preview's wire surface and the tab around it
 * (2.1.3-beta.39). The pane holds AT MOST ONE WebGL context, only while it can
 * be seen, so the terminals' own contexts (xterm's WebGL addon, capped by
 * Chromium) are never starved by it. Three's renderer is stood in for by a stage
 * that counts its own creation and disposal; every browser API the pane reads
 * (the observers, matchMedia, checkVisibility, the context events) is driven by
 * the test, so each rule below is a rule about the pane and not about jsdom.
 *
 *  - A theme flip on the document root alone repaints, on the same stage and
 *    with no resize; the canvas says which theme it was drawn in
 *    (data-drawn-theme, the one hook the pane carries for tests).
 *  - Hiding the pane's box (display none on any ancestor) disposes the stage and
 *    removes the canvas; showing it again makes ONE new stage. Over five cycles
 *    there is never more than one live stage.
 *  - The app's page host hides a page with React Activity, which lets every
 *    effect go and sets every effect up again at a show (display none on an
 *    ancestor does not): at each show the pane makes ONE stage, not two, none
 *    is live while the page is hidden, and the board stays where it was scrolled.
 *  - A lost context shows the SVG paths; a restored one the canvas again.
 *  - Unmount disposes once and disconnects every observer and listener it set up.
 *  - Idle means idle: no paint, no frame request, over five seconds.
 *  - Reduced motion makes no animate call.
 */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { click, cleanup, mount, allByRole, type Mounted } from './dom'

const rig = vi.hoisted(() => ({ stages: [] as Array<{ draw: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn>; disposed: boolean }>, maxLive: 0, failNext: false }))
vi.mock('../../../../src/renderer/components/orchestration-preview/scene', () => ({
  createStage: () => {
    if (rig.failNext) { rig.failNext = false; throw new Error('no context') }
    const stage = { disposed: false, draw: vi.fn(), dispose: vi.fn(() => { stage.disposed = true }) }
    rig.stages.push(stage)
    rig.maxLive = Math.max(rig.maxLive, rig.stages.filter((s) => !s.disposed).length)
    return stage
  },
}))
const { OrchestrationPreview } = await import('../../../../src/renderer/components/orchestration-preview/OrchestrationPreview')
const { PageHost } = await import('../../../../src/renderer/components/PageHost')

// ---------------------------------------------------------------- the browser
interface Seen { resize: Set<object>; intersection: Set<object>; mutation: Set<object> }
let seen: Seen
let intersecting: (on: boolean) => void
let media: { reduced: boolean; dark: Set<() => void> }
let listeners: Map<string, number>
const RealMutationObserver = globalThis.MutationObserver

beforeEach(() => {
  rig.stages.length = 0
  rig.maxLive = 0
  rig.failNext = false
  seen = { resize: new Set(), intersection: new Set(), mutation: new Set() }
  const targets: Array<{ cb: IntersectionObserverCallback; el: Element; self: IntersectionObserver }> = []
  // What the browser would say of the box now: a new observer's first report is this, as in the browser.
  let inView = true
  vi.stubGlobal('WebGL2RenderingContext', class {})
  vi.stubGlobal('ResizeObserver', class {
    constructor() { seen.resize.add(this) }
    observe() {}
    unobserve() {}
    disconnect() { seen.resize.delete(this) }
  })
  vi.stubGlobal('IntersectionObserver', class {
    cb: IntersectionObserverCallback
    constructor(cb: IntersectionObserverCallback) { this.cb = cb; seen.intersection.add(this) }
    // Like the browser: the first report comes after observe, and says whether the box is in view now.
    observe(el: Element) {
      targets.push({ cb: this.cb, el, self: this as unknown as IntersectionObserver })
      queueMicrotask(() => this.cb([{ isIntersecting: inView, target: el } as IntersectionObserverEntry], this as unknown as IntersectionObserver))
    }
    unobserve() {}
    disconnect() { seen.intersection.delete(this) }
    takeRecords() { return [] }
  })
  vi.stubGlobal('MutationObserver', class extends RealMutationObserver {
    constructor(cb: MutationCallback) { super(cb); seen.mutation.add(this) }
    disconnect() { seen.mutation.delete(this); super.disconnect() }
  })
  // The box comes into view or leaves it: every observer still watching is told, and one made later starts from it.
  intersecting = (on) => {
    inView = on
    for (const t of targets) if (seen.intersection.has(t.self)) t.cb([{ isIntersecting: on, target: t.el } as IntersectionObserverEntry], t.self)
  }
  media = { reduced: false, dark: new Set() }
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() { return query.includes('reduce') ? media.reduced : false },
    addEventListener: (_: string, f: () => void) => { if (query.includes('color-scheme')) media.dark.add(f) },
    removeEventListener: (_: string, f: () => void) => { media.dark.delete(f) },
  }))
  // The browser's own visibility test, over the properties the pane watches.
  Object.defineProperty(HTMLElement.prototype, 'checkVisibility', {
    configurable: true,
    value(this: HTMLElement) {
      for (let n: HTMLElement | null = this; n; n = n.parentElement) {
        if (n.hidden || n.style.display === 'none' || n.style.visibility === 'hidden' || n.style.opacity === '0') return false
      }
      return true
    },
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const lane = this.dataset.node
    if (lane) return new DOMRect(lane.startsWith('leo') ? 320 : 40, 50, 210, 65)
    return new DOMRect(10, 10, 960, 510)
  })
  // Every listener the pane puts on the document and the window, by type, net.
  listeners = new Map()
  for (const target of [document, window] as const) {
    const add = target.addEventListener.bind(target)
    const remove = target.removeEventListener.bind(target)
    vi.spyOn(target, 'addEventListener').mockImplementation(((type: string, ...rest: unknown[]) => { listeners.set(type, (listeners.get(type) ?? 0) + 1); return (add as any)(type, ...rest) }) as any)
    vi.spyOn(target, 'removeEventListener').mockImplementation(((type: string, ...rest: unknown[]) => { listeners.set(type, (listeners.get(type) ?? 0) - 1); return (remove as any)(type, ...rest) }) as any)
  }
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete (HTMLElement.prototype as any).checkVisibility
  delete document.documentElement.dataset.theme
  delete (Element.prototype as any).animate
})

// ---------------------------------------------------------------- the helpers
const live = () => rig.stages.filter((s) => !s.disposed)
const canvas = () => document.querySelector<HTMLCanvasElement>('canvas.nc-wires')
const svg = () => document.querySelector('svg.nc-wires')
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
const settle = async (change: () => void) => { await act(async () => { change(); await Promise.resolve(); await Promise.resolve() }); await flush() }
const open = async () => { const pane = mount(<OrchestrationPreview />); await flush(); return pane }
const hide = (box: HTMLElement) => settle(() => { box.style.display = 'none' })
const show = (box: HTMLElement) => settle(() => { box.style.display = '' })
const button = (name: RegExp) => allByRole(document.body, 'button', { name })[0]

describe('the stage follows what can be seen', () => {
  it('draws on one stage once the pane is in view, and shows its canvas', async () => {
    await open()
    expect(rig.stages).toHaveLength(1)
    expect(rig.stages[0].draw).toHaveBeenCalled()
    expect(canvas()).not.toBeNull()
    expect(canvas()!.hidden).toBe(false)
    // The SVG paths are the fallback only: not drawn beside a canvas.
    expect(svg()).toBeNull()
  })

  it('holds no stage until the pane is in view', async () => {
    await open()
    await settle(() => intersecting(false))
    expect(live()).toHaveLength(0)
    expect(canvas()).toBeNull()
    await settle(() => intersecting(true))
    expect(live()).toHaveLength(1)
  })

  it('display none on an ancestor disposes the stage and removes the canvas, and showing it again makes a new one', async () => {
    const pane = await open()
    expect(live()).toHaveLength(1)
    await hide(pane.container)
    expect(rig.stages[0].dispose).toHaveBeenCalledTimes(1)
    expect(live()).toHaveLength(0)
    expect(canvas()).toBeNull()
    await show(pane.container)
    expect(rig.stages).toHaveLength(2)
    expect(live()).toHaveLength(1)
    expect(canvas()).not.toBeNull()
  })

  it('never has more than one live stage over five hide and show cycles', async () => {
    const pane = await open()
    for (let i = 0; i < 5; i++) {
      await hide(pane.container)
      expect(live()).toHaveLength(0)
      await show(pane.container)
      expect(live()).toHaveLength(1)
    }
    expect(rig.stages).toHaveLength(6)
    expect(rig.maxLive).toBe(1)
  })

  it('lets go for each way a box is hidden that the pane watches: the hidden attribute, visibility, opacity', async () => {
    const pane = await open()
    for (const [set, undo] of [
      [() => { pane.container.hidden = true }, () => { pane.container.hidden = false }],
      [() => { pane.container.style.visibility = 'hidden' }, () => { pane.container.style.visibility = '' }],
      [() => { pane.container.style.opacity = '0' }, () => { pane.container.style.opacity = '' }],
    ] as const) {
      await settle(set)
      expect(live()).toHaveLength(0)
      await settle(undo)
      expect(live()).toHaveLength(1)
    }
    expect(rig.maxLive).toBe(1)
  })

  it('holds none while the document is hidden, and draws again when it is back', async () => {
    await open()
    let hidden = true
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    try {
      await settle(() => document.dispatchEvent(new Event('visibilitychange')))
      expect(live()).toHaveLength(0)
      hidden = false
      await settle(() => document.dispatchEvent(new Event('visibilitychange')))
      expect(live()).toHaveLength(1)
    } finally {
      delete (document as any).hidden
    }
  })
})

describe('the page host hides and shows the pane', () => {
  const host = (shown: boolean) => <PageHost shown={shown}><OrchestrationPreview /></PageHost>
  const turn = async (pane: Mounted, shown: boolean) => { await act(async () => { pane.root.render(host(shown)) }); await flush() }

  it('makes exactly one stage at each show, holds none while hidden, and never has two live', async () => {
    const pane = mount(host(true))
    await flush()
    expect(rig.stages).toHaveLength(1)
    expect(live()).toHaveLength(1)
    for (let n = 2; n <= 5; n++) {
      await turn(pane, false)
      expect(live(), 'a stage live while the page is hidden').toHaveLength(0)
      expect(canvas()).toBeNull()
      await turn(pane, true)
      expect(live(), 'live stages after show ' + (n - 1)).toHaveLength(1)
      expect(rig.stages, 'stages made by show ' + (n - 1) + ' (one each, none thrown away)').toHaveLength(n)
      expect(canvas()).not.toBeNull()
    }
    expect(rig.maxLive).toBe(1)
    // Each stage but the last was disposed once, and the last is the live one.
    expect(rig.stages.slice(0, -1).every((s) => s.dispose.mock.calls.length === 1)).toBe(true)
  })

  it('makes none at a show when the pane is not in view then, and one when it comes into view', async () => {
    const pane = mount(host(true))
    await flush()
    expect(rig.stages).toHaveLength(1)
    // Out of view first, then the page is hidden, then shown with the box still out of view: the new
    // observer's first report says so, and no stage is built for it (not even one that is thrown away).
    await settle(() => intersecting(false))
    expect(live()).toHaveLength(0)
    await turn(pane, false)
    await turn(pane, true)
    expect(rig.stages, 'a stage made at a show for a pane that is out of view').toHaveLength(1)
    expect(live()).toHaveLength(0)
    expect(canvas()).toBeNull()
    await settle(() => intersecting(true))
    expect(rig.stages).toHaveLength(2)
    expect(live()).toHaveLength(1)
  })

  it('keeps the board where it was scrolled at a show, and puts it back to the top for another chapter', async () => {
    const pane = mount(host(true))
    await flush()
    const board = document.querySelector<HTMLElement>('.nc-scroll')!
    let top = 0
    Object.defineProperty(board, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => { top = v } })
    top = 40
    await turn(pane, false)
    await turn(pane, true)
    expect(document.querySelector('.nc-scroll')).toBe(board)
    expect(top).toBe(40)
    click(button(/3.*Assignments/))
    expect(top).toBe(0)
  })
})

describe('a theme flip repaints in place', () => {
  it('a flip of the document root alone repaints on the same stage, with no resize, and says which theme it drew', async () => {
    await open()
    const stage = rig.stages[0]
    const before = stage.draw.mock.calls.length
    expect(before).toBeGreaterThan(0)
    await settle(() => { document.documentElement.dataset.theme = 'light' })
    expect(stage.draw).toHaveBeenCalledTimes(before + 1)
    expect(canvas()!.dataset.drawnTheme).toBe('light')
    await settle(() => { document.documentElement.dataset.theme = 'dark' })
    expect(stage.draw).toHaveBeenCalledTimes(before + 2)
    expect(canvas()!.dataset.drawnTheme).toBe('dark')
    // The same stage and the same chapter: nothing was rebuilt, and nothing was laid out again (that would draw once more).
    expect(rig.stages).toHaveLength(1)
  })

  it('a change of the system scheme repaints too', async () => {
    await open()
    const stage = rig.stages[0]
    const before = stage.draw.mock.calls.length
    document.documentElement.dataset.theme = 'light'
    await settle(() => { for (const f of [...media.dark]) f() })
    expect(stage.draw.mock.calls.length).toBeGreaterThan(before)
    expect(canvas()!.dataset.drawnTheme).toBe('light')
  })

  it('puts no theme on the pane itself: only the document root carries it', async () => {
    const pane = await open()
    expect(pane.container.querySelector('.nc')?.hasAttribute('data-theme')).toBe(false)
    expect(pane.container.querySelector('[data-theme]')).toBeNull()
  })
})

describe('a context that is lost', () => {
  it('shows the SVG paths, and a restored one the canvas again', async () => {
    await open()
    const c = canvas()!
    await settle(() => { c.dispatchEvent(new Event('webglcontextlost', { cancelable: true })) })
    expect(c.hidden).toBe(true)
    expect(svg()).not.toBeNull()
    expect(svg()!.querySelectorAll('path').length).toBeGreaterThan(0)
    await settle(() => { c.dispatchEvent(new Event('webglcontextrestored')) })
    expect(svg()).toBeNull()
    expect(c.hidden).toBe(false)
    expect(live()).toHaveLength(1)
  })

  it('does not paint on a lost context', async () => {
    await open()
    const stage = rig.stages[0]
    const c = canvas()!
    await settle(() => { c.dispatchEvent(new Event('webglcontextlost', { cancelable: true })) })
    const before = stage.draw.mock.calls.length
    await settle(() => { document.documentElement.dataset.theme = 'light' })
    expect(stage.draw).toHaveBeenCalledTimes(before)
  })

  it('lost, then hidden, then shown again leaves exactly one live stage and a canvas', async () => {
    const pane = await open()
    await settle(() => { canvas()!.dispatchEvent(new Event('webglcontextlost', { cancelable: true })) })
    await hide(pane.container)
    expect(live()).toHaveLength(0)
    await show(pane.container)
    expect(live()).toHaveLength(1)
    expect(canvas()!.hidden).toBe(false)
    expect(svg()).toBeNull()
  })

  it('shows the SVG paths when a stage cannot be made', async () => {
    rig.failNext = true
    await open()
    expect(rig.stages).toHaveLength(0)
    expect(canvas()).toBeNull()
    expect(svg()).not.toBeNull()
    expect(svg()!.querySelectorAll('path').length).toBeGreaterThan(0)
  })
})

describe('the pane lets go of everything at unmount', () => {
  it('disposes its stage once and disconnects every observer and listener it set up', async () => {
    const pane = await open()
    expect(seen.resize.size + seen.intersection.size + seen.mutation.size).toBeGreaterThan(0)
    pane.unmount()
    await flush()
    expect(rig.stages).toHaveLength(1)
    expect(rig.stages[0].dispose).toHaveBeenCalledTimes(1)
    expect(seen.resize.size).toBe(0)
    expect(seen.intersection.size).toBe(0)
    expect(seen.mutation.size).toBe(0)
    expect(media.dark.size).toBe(0)
    for (const type of ['visibilitychange', 'pagehide', 'pageshow', 'transitionend', 'transitioncancel', 'animationend', 'animationcancel']) {
      expect(listeners.get(type) ?? 0, `${type}: listeners added minus removed`).toBe(0)
    }
  })

  it('a theme flip after unmount paints nothing', async () => {
    const pane = await open()
    const stage = rig.stages[0]
    pane.unmount()
    await flush()
    const before = stage.draw.mock.calls.length
    await settle(() => { document.documentElement.dataset.theme = 'light' })
    expect(stage.draw).toHaveBeenCalledTimes(before)
  })
})

describe('idle means idle', () => {
  it('paints nothing and asks for no frame over five seconds of fake time', async () => {
    vi.useFakeTimers()
    await open()
    const raf = vi.spyOn(window, 'requestAnimationFrame')
    const stage = rig.stages[0]
    const before = stage.draw.mock.calls.length
    await act(async () => { vi.advanceTimersByTime(5000) })
    expect(stage.draw).toHaveBeenCalledTimes(before)
    expect(raf).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('reduced motion', () => {
  const animate = () => vi.fn(() => ({ cancel: vi.fn() }))

  it('makes no animate call when the person asked for less motion', async () => {
    media.reduced = true
    const spy = animate()
    ;(Element.prototype as any).animate = spy
    await open()
    click(button(/^Next/))
    await flush()
    expect(spy).not.toHaveBeenCalled()
  })

  it('sends one packet a wire otherwise, so the case above is the media query and not a missing wire', async () => {
    const spy = animate()
    ;(Element.prototype as any).animate = spy
    await open()
    click(button(/^Next/))
    await flush()
    expect(spy).toHaveBeenCalled()
  })
})
