// @vitest-environment jsdom
/**
 * 2.1.3-beta.43 (#850): the week's line, and whether it is in sight.
 *
 * Opened from Slow, Services brings the line into its box and keeps it there
 * while the cards and rows are still arriving: the line stands whole, the
 * fade over the foot off, focus on it. The ask ends at the first press, key or
 * scroll in the panel, at a change of view, or when the panel shuts; nothing
 * is judged "settled" by a clock. Focus goes to the line once, and never away
 * from what the user has focused since.
 *
 * jsdom lays nothing out, so the grid of cards is laid out here as a browser
 * would in Advanced: this computer's card in two columns and two rows, the
 * next two cards beside it, any further one in a row below; the line at the
 * foot of this computer's card; the scroller's bottom padding; in a box of BOX
 * px. scrollIntoView honours the line's own scroll margin as the stylesheet
 * writes it, and growth is told by ResizeObserver, as in a browser.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createInitialHealth, type DiagnosticsSnapshot } from '../../../src/shared/service-health'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { DEFAULT_SETTINGS, useSettingsStore, type AppSettings } from '../../../src/renderer/stores/settingsStore'
import { useTitleStatusStore } from '../../../src/renderer/stores/titleStatusStore'
import { requestWeekFocus, takeWeekFocus } from '../../../src/renderer/lib/week-raise'
import { SERVICES_CSS } from '../../../src/renderer/components/services/servicesCss'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

const BOX = 300, LOCAL = 150, SIDE = 160, GAP = 6, PAD = 8, LINE = 30, FOOT = 10
/** `top`: how far the box is scrolled. `extra`: a row unfolded above the line. `below`: what stands under the line. */
const layout = { top: 0, extra: 0, below: 0 }
const isScroller = (el: Element) => el.getAttribute('data-testid') === 'svc-main-scroll'
const isLine = (el: Element) => el.getAttribute('data-testid') === 'services-week'
const cardCount = () => document.querySelectorAll('[data-helper]').length
/** This computer's card takes two rows of the grid: as tall as the cards beside it, when they are taller. */
const localHeight = () => {
  const beside = Math.max(0, Math.min(cardCount() - 1, 2))
  return Math.max(LOCAL + layout.extra, beside * SIDE + Math.max(0, beside - 1) * GAP)
}
const lineAt = () => localHeight() - PAD - LINE
const contentHeight = () => localHeight() + Math.ceil(Math.max(0, cardCount() - 3) / 3) * (GAP + SIDE) + FOOT + layout.below
const clamp = (v: number) => Math.max(0, Math.min(v, contentHeight() - BOX))
const scrollMargin = () => Number(/\.svc-panel \.svc-wk \{[^}]*scroll-margin-bottom: (\d+)px/.exec(SERVICES_CSS)?.[1] ?? 0)
const lineInBox = () => lineAt() - layout.top >= 0 && lineAt() + LINE - layout.top <= BOX
const fadeOff = () => layout.top + BOX >= contentHeight() - 1
const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 360, width: 360, x: 0, y: top, toJSON: () => ({}) }) as DOMRect

/** What was scrolled into view, in order. */
let scrolled: Element[] = []
const watches = new Set<() => void>()
const restores: Array<() => void> = []
function over(proto: object, name: string, d: PropertyDescriptor): void {
  const was = Object.getOwnPropertyDescriptor(proto, name)
  Object.defineProperty(proto, name, { configurable: true, ...d })
  restores.push(() => { if (was) Object.defineProperty(proto, name, was); else delete (proto as any)[name] })
}
function layItOut(): void {
  layout.top = 0
  layout.extra = 0
  layout.below = 0
  scrolled = []
  over(Element.prototype, 'getBoundingClientRect', { writable: true, value(this: Element) { return isScroller(this) ? rect(0, BOX) : isLine(this) ? rect(lineAt() - layout.top, LINE) : rect(0, 0) } })
  over(Element.prototype, 'scrollTop', { get(this: Element) { return isScroller(this) ? layout.top : 0 }, set(this: Element, v: number) { if (isScroller(this)) layout.top = clamp(v) } })
  over(Element.prototype, 'scrollHeight', { get(this: Element) { return isScroller(this) ? contentHeight() : 0 } })
  over(Element.prototype, 'clientHeight', { get(this: Element) { return isScroller(this) ? BOX : 0 } })
  over(Element.prototype, 'scrollIntoView', {
    writable: true,
    value(this: Element) {
      scrolled.push(this)
      if (!isLine(this)) return
      const end = lineAt() + LINE + scrollMargin()
      if (end - layout.top > BOX) layout.top = clamp(end - BOX)
      else if (lineAt() < layout.top) layout.top = clamp(lineAt())
    },
  })
  ;(globalThis as any).ResizeObserver = class {
    constructor(private cb: () => void) { watches.add(cb) }
    observe() {}
    unobserve() {}
    disconnect() { watches.delete(this.cb) }
  }
}

const WEEK = [
  { cause: 'existsSync of settings.json from silenceWindowMs', times: 13, ms: 178_000 },
  { cause: 'Not tracked', times: 4, ms: 19_000 },
]
const snap = (over_: Partial<DiagnosticsSnapshot> = {}): DiagnosticsSnapshot => ({
  capturedAt: 1,
  services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' }],
  log: [], week: WEEK, raise: [WEEK[0].cause], weekRead: true, weekTotal: { times: 17, ms: 197_000 },
  ...over_,
})
const view = (did: string): RemoteMachineView => ({
  did, kind: 'linux', os: 'Linux', arch: 'x86-64', reachable: true, label: did, name: did, target: 'dev@host:22',
  checked: true, lastCheck: { at: 1, ok: true }, helperVersion: '0.4.0', inUse: 0,
}) as RemoteMachineView
const TWO = () => [view('build-box'), view('lab-box')]
const THREE = () => [...TWO(), view('third-box')]

/** The machines' list, answered when the test says: cards that arrive after the panel is shown. */
let releaseMachines: (list: RemoteMachineView[]) => void = () => {}
function mockApi(first: DiagnosticsSnapshot, late: boolean): void {
  const state = vi.fn(() => (late
    ? new Promise((resolve) => { releaseMachines = (list) => resolve({ machines: list }) })
    : Promise.resolve({ machines: [] })))
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: {
      get: vi.fn().mockResolvedValue(first),
      restart: vi.fn(),
      onUpdate: vi.fn(() => () => {}),
      helpers: vi.fn().mockResolvedValue({ capturedAt: 1, since: 1, machines: [] }),
    },
    machines: { status: vi.fn().mockResolvedValue(null), remote: { state } },
    config: { save: vi.fn().mockResolvedValue(true) },
  }
}

let root: Root | null = null
let container: HTMLElement | null = null
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve() })
  // The frame shows the panel one task after it opens, and only then can it give focus.
  await act(async () => { await (vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(0) : new Promise<void>((r) => setTimeout(r, 0))) })
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
}
async function show(open = true): Promise<void> {
  await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open, onClose: () => {} })) })
  await settle()
}
/** The panel over a box BOX px high; `ask`: opened from Slow. `late`: the machines answer when released. */
async function mount({ ask = true, late = true, view: stored = 'simple' as 'simple' | 'advanced', first = snap() } = {}): Promise<void> {
  mockApi(first, late)
  useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS, fontMigratedV2: true, gpuDefaultOnMigrated: true, servicesView: stored } as AppSettings)
  if (ask) requestWeekFocus()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await show(true)
}
const $ = <T extends Element = HTMLElement>(id: string) => container!.querySelector(`[data-testid="${id}"]`) as unknown as T
const line = () => $('services-week')
/** The browser says the content changed size. */
async function grow(): Promise<void> {
  await act(async () => { for (const cb of [...watches]) cb() })
  await settle()
}
async function arrive(list: RemoteMachineView[] = TWO()): Promise<void> {
  await act(async () => { releaseMachines(list) })
  await settle()
  await grow()
}
async function fire(el: Element, type: string): Promise<void> {
  await act(async () => { el.dispatchEvent(type === 'keydown' ? new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }) : new Event(type, { bubbles: true })) })
  await settle()
}
/** A row unfolds far above the line, the box standing at its top: would the panel pull it down again? */
async function growFromTheTop(): Promise<void> {
  layout.top = 0
  layout.extra += 200
  await grow()
}

beforeEach(() => { takeWeekFocus(); useTitleStatusStore.setState({ weekDrawn: [] }); layItOut() })
afterEach(async () => {
  if (root) await act(async () => { root!.unmount() })
  container?.remove()
  root = null
  container = null
  watches.clear()
  while (restores.length) restores.pop()!()
  delete (globalThis as any).ResizeObserver
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('opened from Slow, the week line comes into sight and stays there while the page fills', () => {
  it('cards that arrive after the panel is shown do not push it out: it ends whole inside the box, the fade off, focused', async () => {
    await mount()
    // Before the machines answer the column is short and the line is in the box anyway.
    expect(document.querySelectorAll('[data-helper]')).toHaveLength(1)
    expect(lineInBox()).toBe(true)
    await arrive()
    expect(document.querySelectorAll('[data-helper]')).toHaveLength(3)
    expect(lineInBox()).toBe(true)
    expect(fadeOff()).toBe(true)
    expect($('svc-main-scroll').hasAttribute('data-more')).toBe(false)
    expect(document.activeElement).toBe(line())
  })

  it('a third machine, in a row below this computer\'s card, leaves the line whole in the box and clear of the fade, focused', async () => {
    await mount()
    await arrive(THREE())
    expect(document.querySelectorAll('[data-helper]')).toHaveLength(4)
    const fade = Number(/\.svc-scroll\[data-more\] \{[^}]*?#000 calc\(100% - (\d+)px\)/.exec(SERVICES_CSS)?.[1])
    expect(lineInBox()).toBe(true)
    expect(lineAt() + LINE - layout.top).toBeLessThanOrEqual(BOX - fade)
    expect($('svc-main-scroll').hasAttribute('data-more')).toBe(true)
    expect(document.activeElement).toBe(line())
  })

  it('the line\'s scroll margin clears the fade at the foot of the box, wherever the line stands', () => {
    const fade = Number(/\.svc-scroll\[data-more\] \{[^}]*?#000 calc\(100% - (\d+)px\)/.exec(SERVICES_CSS)?.[1])
    expect(fade).toBeGreaterThan(0)
    expect(scrollMargin()).toBeGreaterThanOrEqual(fade)
  })

  it.each(['wheel', 'pointerdown', 'keydown'])('a user who scrolls up while cards still arrive is not pulled back (%s)', async (type) => {
    await mount()
    await arrive()
    expect(lineInBox()).toBe(true)
    expect(layout.top).toBeGreaterThan(0)
    await fire($('svc-main-scroll'), type)
    const before = scrolled.length
    await growFromTheTop()
    expect(layout.top).toBe(0)
    expect(scrolled).toHaveLength(before)
  })

  it('a change of view ends the ask: back in Advanced, growth moves nothing', async () => {
    await mount()
    await arrive()
    expect(lineInBox()).toBe(true)
    await act(async () => { $<HTMLButtonElement>('services-view-simple').click() })
    await settle()
    await act(async () => { $<HTMLButtonElement>('services-view-advanced').click() })
    await settle()
    const before = scrolled.length
    await growFromTheTop()
    expect(layout.top).toBe(0)
    expect(scrolled).toHaveLength(before)
  })

  it('shutting the panel ends the ask: opened again by hand, growth moves nothing', async () => {
    await mount()
    await arrive()
    expect(lineInBox()).toBe(true)
    await show(false)
    await show(true)
    const before = scrolled.length
    await growFromTheTop()
    expect(layout.top).toBe(0)
    expect(scrolled).toHaveLength(before)
  })

  it('focus goes to the line once: what the user has focused since keeps it while the line is still followed', async () => {
    await mount()
    expect(document.activeElement).toBe(line())
    const copy = $<HTMLButtonElement>('services-week-copy')
    await act(async () => { copy.focus() })
    await arrive()
    expect(lineInBox()).toBe(true)
    expect(document.activeElement).toBe(copy)
  })

  it('a control focused before the line was reached keeps focus', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    mockApi(snap(), false)
    useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS, fontMigratedV2: true, gpuDefaultOnMigrated: true, servicesView: 'simple' } as AppSettings)
    requestWeekFocus()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open: true, onClose: () => {} })) })
    // Not shown yet: the frame's task has not run, and the line has not been given focus.
    const dots = $<HTMLButtonElement>('services-panel-menu')
    await act(async () => { dots.focus() })
    await settle()
    expect(document.activeElement).toBe(dots)
  })

  it('opened by hand in Advanced, nothing is scrolled or focused, whatever grows', async () => {
    await mount({ ask: false, view: 'advanced' })
    await arrive()
    expect(scrolled).toEqual([])
    expect(layout.top).toBe(0)
    expect(document.activeElement).not.toBe(line())
  })
})

// A raised cause is seen only when the line that stands for it was on show: inside the box, on a panel that is
// shown. The panel tells the title bar's store which causes that is (weekDrawn), and the part marks those.
describe('a raised cause is seen only when the week line is inside the box', () => {
  const CAUSES = WEEK.map((w) => w.cause)
  const drawn = () => useTitleStatusStore.getState().weekDrawn
  /** Every value told to the store, from here on: nothing told for a moment is missed. */
  function told(): { all: () => string[]; stop: () => void } {
    const seen: string[] = []
    const stop = useTitleStatusStore.subscribe((s, p) => { if (s.weekDrawn !== p.weekDrawn) seen.push(...s.weekDrawn) })
    return { all: () => seen, stop }
  }
  async function scrollTo(top: number): Promise<void> {
    layout.top = top
    await act(async () => { $('svc-main-scroll').dispatchEvent(new Event('scroll')) })
    await settle()
  }

  it('opened by hand in Advanced with the line pushed below the box: never counted, not even before the cards arrived', async () => {
    const w = told()
    await mount({ ask: false, view: 'advanced' })
    await arrive()
    expect(lineInBox()).toBe(false)
    expect(w.all()).toEqual([])
    expect(drawn()).toEqual([])
    w.stop()
  })

  it('a line in the box, the reads answered, is counted; shutting the panel takes it back', async () => {
    await mount({ ask: false, view: 'advanced', late: false })
    expect(lineInBox()).toBe(true)
    expect(drawn()).toEqual(CAUSES)
    await show(false)
    expect(drawn()).toEqual([])
  })

  it('scrolled out of sight it is not counted; scrolled back into the box it is', async () => {
    await mount({ ask: false, view: 'advanced' })
    await arrive()
    expect(drawn()).toEqual([])
    await scrollTo(contentHeight() - BOX)
    expect(lineInBox()).toBe(true)
    expect(drawn()).toEqual(CAUSES)
    await scrollTo(0)
    expect(lineInBox()).toBe(false)
    expect(drawn()).toEqual([])
  })

  it('a line cut by the lower edge of the box is not counted; whole inside it, it is', async () => {
    await mount({ ask: false, view: 'advanced' })
    await arrive()
    await scrollTo(lineAt() + LINE - BOX - 10)
    // Its top edge is in the box, its foot is under it.
    expect(lineAt() - layout.top).toBeLessThan(BOX)
    expect(lineInBox()).toBe(false)
    expect(drawn()).toEqual([])
    await scrollTo(lineAt() + LINE - BOX)
    expect(drawn()).toEqual(CAUSES)
  })

  it('a line scrolled out above the box is not counted', async () => {
    layout.below = 400
    await mount({ ask: false, view: 'advanced' })
    await arrive()
    const w = told()
    await scrollTo(lineAt() + LINE + 5)
    expect(lineAt() + LINE - layout.top).toBeLessThan(0)
    expect(drawn()).toEqual([])
    expect(w.all()).toEqual([])
    w.stop()
  })

  it('opened from Slow, the line kept in sight is counted once the cards are there', async () => {
    await mount()
    await arrive()
    expect(lineInBox()).toBe(true)
    expect(drawn()).toEqual(CAUSES)
  })

  it('while a row is still unfolding above it, the line is not counted yet; it is when the unfolding ends', async () => {
    const sliding = { on: true }
    over(Element.prototype, 'getAnimations', { writable: true, value(this: Element) { return isScroller(this) && sliding.on ? [{ transitionProperty: 'grid-template-rows', playState: 'running' }] : [] } })
    await mount({ ask: false, view: 'advanced', late: false })
    expect(lineInBox()).toBe(true)
    expect(drawn()).toEqual([])
    sliding.on = false
    await act(async () => {
      for (const name of ['transitionend', 'webkitTransitionEnd']) $('svc-main-scroll').dispatchEvent(Object.assign(new Event(name, { bubbles: true }), { propertyName: 'grid-template-rows' }))
    })
    await settle()
    expect(drawn()).toEqual(CAUSES)
  })
})
