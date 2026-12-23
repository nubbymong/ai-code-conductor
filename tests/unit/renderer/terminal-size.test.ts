// @vitest-environment jsdom
// The one rule that gives every terminal its width (#848, 2.1.3-beta.43, MEM43
// PR 4): src/renderer/components/terminal/terminalSize.ts, on fake terminals.
//
// A fake terminal is a .xterm element with a .xterm-screen as wide as its
// columns, in a pane whose width is what the layout would give it; its fit is
// the shipped FitAddon. The layout is the test's: a row holding the panes and
// the right panel. A hidden tab's pane is display:none, so nothing measures it.
// The clock and the idle steps are the test's: nothing waits for real.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { FitAddon } from '@xterm/addon-fit'
import { createTerminalSize, type SizeMember, type TerminalSizes } from '../../../src/renderer/components/terminal/terminalSize'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useGitHubStore } from '../../../src/renderer/stores/githubStore'

/** The cell, in CSS pixels, of the fake renderer at a scale of 1. */
const CELL = 8
const ROW = 20
/** xterm's scroll bar, the FitAddon's and the rule's. */
const BAR = 14
const PANEL = 340

const idles: Array<() => void> = []
const runIdle = (): boolean => { const step = idles.shift(); step?.(); return !!step }
const runAllIdle = (): void => { while (runIdle()) { /* one terminal a step */ } }

let observers: Array<() => void> = []
class RO {
  constructor(cb: () => void) { observers.push(cb) }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const sent = vi.fn<(id: string, cols: number, rows: number) => void>()
let settled: () => Promise<void>

let row: HTMLDivElement
let sizes: TerminalSizes
let made: Fake[] = []

const hiddenBy = (el: Element | null): boolean => {
  for (let e = el as HTMLElement | null; e; e = e.parentElement) if (e.style.display === 'none') return true
  return false
}
const styleOf = (el: Element): HTMLElement['style'] => (el as HTMLElement).style

/** The computed style the FitAddon and the rule read: the pane's laid-out size
 *  (auto where it is display:none, as a browser says), no padding on .xterm. */
function computed(el: Element) {
  const hidden = hiddenBy(el)
  const value = (name: string): string => {
    if (name === 'width') return hidden ? 'auto' : styleOf(el).width || 'auto'
    if (name === 'height') return hidden ? 'auto' : styleOf(el).height || 'auto'
    return '0px'
  }
  return {
    getPropertyValue: value,
    get width() { return value('width') },
    get height() { return value('height') },
  } as unknown as CSSStyleDeclaration
}

interface Fake {
  id: string
  term: any
  pane: HTMLDivElement
  member: SizeMember
  fit: FitAddon
  fits: ReturnType<typeof vi.spyOn>
  renderer: 'webgl' | 'dom'
  state: 'shown' | 'hidden' | 'behind'
  cell: number
  /** Held: the rule's wait for the terminal's parse, until the test lets it go. The last one asked for, as the queue keeps it. */
  held: Array<() => void>
  holding: boolean
  remove: () => void
}

function terminal(id: string, opts: { state?: Fake['state']; cols?: number; rows?: number; cell?: number; renderer?: 'webgl' | 'dom' } = {}): Fake {
  const pane = document.createElement('div')
  const element = document.createElement('div')
  const screen = document.createElement('div')
  screen.className = 'xterm-screen'
  element.appendChild(screen)
  pane.appendChild(element)
  row.appendChild(pane)
  const cell = opts.cell ?? CELL
  const f = { id, pane, renderer: opts.renderer ?? 'webgl', state: opts.state ?? 'shown', cell, held: [] as Array<() => void>, holding: false } as unknown as Fake
  const core = { _renderService: { dimensions: { css: { cell: { width: cell, height: ROW } } }, clear() {} } }
  // As xterm draws it, with either renderer: the columns' width, rounded to a CSS pixel.
  const draw = (cols: number): void => { screen.style.width = `${Math.round(cols * core._renderService.dimensions.css.cell.width)}px` }
  const term = {
    cols: opts.cols ?? 80,
    rows: opts.rows ?? 24,
    element,
    options: { scrollback: 10_000, fontFamily: 'fake', fontSize: 14 },
    resize(cols: number, rows: number) {
      // As xterm does.
      if (!Number.isInteger(cols) || !Number.isInteger(rows)) throw new Error('This API only accepts integers')
      this.cols = cols; this.rows = rows; draw(cols)
    },
    _core: core,
  }
  draw(term.cols)
  const fit = new FitAddon()
  fit.activate(term as never)
  Object.assign(f, {
    term,
    fit,
    fits: vi.spyOn(fit, 'fit'),
    member: {
      id,
      term,
      fitAddon: fit,
      pane,
      shown: () => f.state === 'shown',
      renderer: () => f.renderer,
      // The queue keeps one waiter: a later ask takes the place of the one that waits.
      settle: (then: () => void) => { if (f.holding) f.held = [then]; else then() },
    } satisfies SizeMember,
  })
  place(f)
  made.push(f)
  f.remove = sizes.add(f.member)
  return f
}

/** The layout's part for one pane: the row, less the panel the tab in front has,
 *  where the tab is shown or starting behind; nothing where it is hidden. */
let layoutNow = { width: 1918, height: 540, panel: 0, rim: 0 }
function place(f: Fake): void {
  f.pane.style.display = f.state === 'hidden' ? 'none' : 'block'
  f.pane.style.width = `${layoutNow.width - layoutNow.panel - layoutNow.rim}px`
  f.pane.style.height = `${layoutNow.height}px`
}
function layout(next: Partial<typeof layoutNow>): void {
  layoutNow = { ...layoutNow, ...next }
  row.style.width = `${layoutNow.width}px`
  for (const f of made) place(f)
}
/** A tab switch: `to` in front, the rest hidden. */
function showTab(to: Fake): void {
  for (const f of made) if (f.state === 'shown') f.state = 'hidden'
  to.state = 'shown'
  for (const f of made) place(f)
}
/** The observer fires and its 80 ms run out. */
async function changed(): Promise<void> {
  for (const cb of observers) cb()
  await vi.advanceTimersByTimeAsync(80)
}
/** A tab with a session record, and a panel when asked. */
function session(id: string, panel = false): void {
  useSessionStore.setState((s) => ({ sessions: [...s.sessions, { id, label: id, kind: 'session', ...(panel ? { githubIntegration: { enabled: true } } : {}) } as never] }))
}
/** The front tab fitted and started, as TerminalView does it. */
function start(f: Fake): void {
  sizes.firstFit(f.id, { adopted: false })
  sizes.spawned(f.id, f.term.cols, f.term.rows)
}
/** A tab whose terminal was told a size before the rule looked at it. */
function running(f: Fake): void {
  sizes.spawned(f.id, f.term.cols, f.term.rows)
  sizes.firstFit(f.id, { adopted: true })
}
const cols = (paneWidth: number, cell = CELL): number => Math.floor((paneWidth - BAR) / cell)
const sentFor = (id: string) => sent.mock.calls.filter((c) => c[0] === id)

beforeEach(() => {
  vi.useFakeTimers()
  idles.length = 0
  observers = []
  made = []
  sent.mockClear()
  settled = () => Promise.resolve()
  ;(window as any).ResizeObserver = RO
  ;(globalThis as any).ResizeObserver = RO
  ;(window as any).electronAPI = { pty: { resize: sent }, window: { settled: () => settled() } }
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => computed(el))
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const hidden = hiddenBy(this)
    const width = hidden ? 0 : parseFloat(styleOf(this).width) || 0
    const height = hidden ? 0 : parseFloat(styleOf(this).height) || 0
    return { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  })
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 })
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 2000 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1200 })
  useSessionStore.setState({ sessions: [] })
  useGitHubStore.setState({ panelVisible: true, sessionStates: {} })
  layoutNow = { width: 1918, height: 540, panel: 0, rim: 0 }
  row = document.createElement('div')
  row.style.width = '1918px'
  document.body.appendChild(row)
  sizes = createTerminalSize({ idle: (step) => { idles.push(step); return () => {} } })
  sizes.watchRow(row)
})
afterEach(() => {
  sizes.dispose()
  row.remove()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('the hidden tabs follow the one in front, one after another, 1 s after its width holds', () => {
  it('a tab in front at 238 columns and five hidden at 677 all end at 238', async () => {
    const hidden = [2, 3, 4, 5, 6].map((n) => terminal(`t${n}`, { state: 'hidden', cols: 677 }))
    hidden.forEach(running)
    for (const f of hidden) f.fits.mockClear()
    const front = terminal('t1')
    start(front)
    expect(front.term.cols).toBe(238)
    await vi.advanceTimersByTimeAsync(999)
    runAllIdle()
    expect(sent, 'nothing before the width has held for a second').not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(runIdle()).toBe(true)
    expect(sent.mock.calls, 'one terminal in one idle step').toEqual([['t2', 238, 24]])
    runAllIdle()
    expect(sent.mock.calls).toEqual([2, 3, 4, 5, 6].map((n) => [`t${n}`, 238, 24]))
    expect(hidden.map((f) => [f.term.cols, f.term.rows])).toEqual(hidden.map(() => [238, 24]))
    expect(hidden.map((f) => f.fits.mock.calls.length), 'a hidden pane is never fitted').toEqual([0, 0, 0, 0, 0])
  })

  it('a tab whose panel is open gets fewer columns than one without', async () => {
    session('t2', true)
    session('t3')
    const two = terminal('t2', { state: 'hidden', cols: 80 })
    const three = terminal('t3', { state: 'hidden', cols: 80 })
    running(two)
    running(three)
    start(terminal('t1'))
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect(two.term.cols).toBe(cols(1918 - PANEL))
    expect(three.term.cols).toBe(238)
    expect(sizes.columnsFor('t2')).toBe(cols(1918 - PANEL))
    expect(sizes.columnsFor('t3')).toBe(238)
    // The panel hidden (Ctrl+/) moves no pane of the tab in front, which has none: the hidden one follows all the same.
    useGitHubStore.setState({ panelVisible: false })
    await vi.advanceTimersByTimeAsync(80 + 1000)
    runAllIdle()
    expect(two.term.cols).toBe(238)
  })

  it('three widths in half a second give each hidden session one resize, at the last width', async () => {
    const hidden = [terminal('t2', { state: 'hidden' }), terminal('t3', { state: 'hidden' })]
    hidden.forEach(running)
    start(terminal('t1'))
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    sent.mockClear()
    for (const width of [1700, 1500, 1300]) {
      layout({ width })
      await changed()
      await vi.advanceTimersByTimeAsync(120)
      runAllIdle()
    }
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    for (const f of hidden) expect(sentFor(f.id)).toEqual([[f.id, cols(1300), 24]])
  })
})

describe('showing a tab sends no new width', () => {
  it('it keeps the columns the rule gave it and sends at most its own rows', async () => {
    session('t2', true)
    const two = terminal('t2', { state: 'hidden' })
    const three = terminal('t3', { state: 'hidden' })
    running(two)
    running(three)
    const one = terminal('t1')
    start(one)
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    sent.mockClear()
    two.fits.mockClear()
    const given = two.term.cols
    layout({ panel: PANEL })
    showTab(two)
    await changed()
    expect(sent.mock.calls, 'its own rows, and the width it was given').toEqual([['t2', given, 27]])
    expect(two.fits, 'the FitAddon is not asked for its width again').not.toHaveBeenCalled()
    sent.mockClear()
    layout({ panel: 0 })
    showTab(three)
    await changed()
    expect(sent.mock.calls).toEqual([['t3', 238, 27]])
    sent.mockClear()
    showTab(one)
    await changed()
    expect(sent, 'the same size: nothing').not.toHaveBeenCalled()
  })
})

describe('the columns are the FitAddon\'s own', () => {
  it.each([1, 1.1, 1.25, 1.5])('at a scale of %s: for every pane width from 300 to 2,600 px, with and without a panel, with WebGL\'s cell and the DOM renderer\'s', (scale) => {
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: scale })
    session('plain')
    session('withPanel', true)
    for (const renderer of ['webgl', 'dom'] as const) {
      for (const charWidth of [8.43, 7.2265625]) {
        const device = Math.floor(charWidth * scale)
        // WebGL draws a cell of whole device pixels; the DOM renderer's cell is its canvas over its columns, at the columns it was measured at.
        // A count of columns at which the drawn width, rounded to a CSS pixel, does not divide back into the cell by itself.
        const measuredCols = 121
        const cell = renderer === 'webgl' ? device / scale : Math.round((measuredCols * device) / scale) / measuredCols
        const rim = 26
        const s = createTerminalSize({ idle: () => () => {} })
        sizes.dispose()
        made = []
        row.textContent = ''
        sizes = s
        s.watchRow(row)
        layout({ width: 1000, rim })
        const front = terminal('plain', { cell, renderer, cols: measuredCols })
        // The measure is of the terminal on screen, at its first fit.
        front.term.resize(measuredCols, 24)
        front.fit.fit = () => {}
        start(front)
        const standIn = terminal('standIn', { cell, renderer, state: 'behind' })
        const addon = new FitAddon()
        addon.activate(standIn.term as never)
        let differ = 0
        let first: string | null = null
        for (let paneWidth = 300; paneWidth <= 2600; paneWidth += 0.5) {
          for (const [tab, panel] of [['plain', 0], ['withPanel', PANEL]] as const) {
            row.style.width = `${paneWidth + rim + panel}px`
            standIn.pane.style.width = `${paneWidth}px`
            const want = addon.proposeDimensions()!.cols
            const got = s.columnsFor(tab)
            if (got !== want) { differ++; first ??= `${renderer} ${charWidth} pane ${paneWidth} panel ${panel}: rule ${got}, FitAddon ${want}` }
          }
        }
        expect(first).toBeNull()
        expect(differ).toBe(0)
      }
    }
  }, 60_000)
})

describe('a replay at its holder\'s size, a start behind a pane, and before anything is measured', () => {
  it('a replay in a hidden tab is drawn at the holder\'s size and ends at the rule\'s width, its own rows kept, told main', async () => {
    const two = terminal('t2', { state: 'hidden' })
    running(two)
    start(terminal('t1'))
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    sent.mockClear()
    const parsed: Array<() => void> = []
    sizes.drawAt('t2', { cols: 103, rows: 27 }, (done) => { expect([two.term.cols, two.term.rows]).toEqual([103, 27]); parsed.push(done) })
    expect(sent).not.toHaveBeenCalled()
    parsed[0]()
    expect([two.term.cols, two.term.rows]).toEqual([238, 24])
    expect(sent.mock.calls).toEqual([['t2', 238, 24]])
  })

  it('a tab starting behind another pane takes the rule\'s columns (its own panel counted) and its own pane\'s rows', () => {
    session('t2', true)
    start(terminal('t1'))
    const two = terminal('t2', { state: 'behind' })
    sizes.firstFit('t2', { adopted: false })
    expect([two.term.cols, two.term.rows]).toEqual([cols(1918 - PANEL), 27])
    expect(sent).not.toHaveBeenCalled()
  })

  it('with no terminal measured yet, a laid-out tab takes its own fit, and the rule\'s columns at the first measure', async () => {
    session('t2', true)
    const told = vi.fn()
    sizes.onMeasured(told)
    const two = terminal('t2', { state: 'behind' })
    sizes.firstFit('t2', { adopted: false })
    sizes.spawned('t2', two.term.cols, two.term.rows)
    expect([two.term.cols, sizes.measured(), sizes.columnsFor('t2'), told.mock.calls.length]).toEqual([238, false, null, 0])
    two.state = 'hidden'
    place(two)
    start(terminal('t1'))
    expect([sizes.measured(), told.mock.calls.length]).toEqual([true, 1])
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect(sent.mock.calls).toEqual([['t2', cols(1918 - PANEL), 27]])
  })

  it('with the sessions view off screen nothing moves; when it comes back the tab in front fits once', async () => {
    const two = terminal('t2', { state: 'hidden' })
    running(two)
    const one = terminal('t1')
    start(one)
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    sent.mockClear()
    one.fits.mockClear()
    row.style.display = 'none'
    one.state = 'hidden'
    one.pane.style.display = 'none'
    await changed()
    await vi.advanceTimersByTimeAsync(2000)
    runAllIdle()
    expect(sent).not.toHaveBeenCalled()
    expect(one.fits).not.toHaveBeenCalled()
    row.style.display = 'block'
    one.state = 'shown'
    layout({ width: 1600 })
    await changed()
    expect(sent.mock.calls).toEqual([['t1', cols(1600), 27]])
    expect(one.fits).toHaveBeenCalledTimes(1)
  })
})

describe('the window\'s own size changing', () => {
  it('nothing is sent until the window says it has settled, and then once', async () => {
    let answer!: () => void
    const asks = vi.fn(() => new Promise<void>((done) => { answer = done }))
    settled = asks
    const one = terminal('t1')
    start(one)
    expect(asks, 'the first fit asks nothing').not.toHaveBeenCalled()
    for (const width of [1800, 1700, 1600]) {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width + 82 })
      layout({ width })
      await changed()
    }
    expect(asks).toHaveBeenCalledTimes(1)
    expect(sent).not.toHaveBeenCalled()
    answer()
    await vi.advanceTimersByTimeAsync(0)
    // The size changed while it was asked: asked again.
    expect(asks).toHaveBeenCalledTimes(2)
    expect(sent).not.toHaveBeenCalled()
    answer()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent.mock.calls).toEqual([['t1', cols(1600), 27]])
  })
})

describe('while the terminal\'s parse is waited for', () => {
  it('a nudge carries the terminal\'s own columns, not the width owed', async () => {
    const one = terminal('t1')
    start(one)
    one.holding = true
    layout({ width: 1600 })
    await changed()
    expect(sent).not.toHaveBeenCalled()
    sizes.send('t1', one.term.cols, one.term.rows - 1)
    expect(sent.mock.calls).toEqual([['t1', 238, 26]])
    sent.mockClear()
    for (const go of one.held.splice(0)) go()
    expect(sent.mock.calls).toEqual([['t1', cols(1600), 27]])
  })

  it('after a change of scale with no terminal on screen, the others wait for the new measure and never take the old one', async () => {
    const two = terminal('t2', { state: 'hidden' })
    running(two)
    const one = terminal('t1')
    start(one)
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect(two.term.cols).toBe(238)
    one.state = 'hidden'
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1.25 })
    layout({ width: 1534 })
    await changed()
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect(two.term.cols).toBe(238)
    showTab(one)
    await changed()
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect(two.term.cols).toBe(one.term.cols)
    expect(two.term.cols).not.toBe(238)
  })

  it('a tab shown while its turn still waits for the parse takes the width it was owed', async () => {
    const two = terminal('t2', { state: 'hidden' })
    running(two)
    start(terminal('t1'))
    two.holding = true
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect(two.term.cols).toBe(80)
    showTab(two)
    await changed()
    for (const go of two.held.splice(0)) go()
    expect([two.term.cols, two.term.rows]).toEqual([238, 27])
    expect(sentFor('t2').at(-1)).toEqual(['t2', 238, 27])
  })

  it('a terminal removed while its turn is waited for takes no size and sends none', async () => {
    const hidden = ['t2', 't3', 't4'].map((id) => terminal(id, { state: 'hidden' }))
    hidden.forEach(running)
    const one = terminal('t1')
    start(one)
    await vi.advanceTimersByTimeAsync(1000)
    runIdle()
    hidden[1].remove()
    runAllIdle()
    expect(sent.mock.calls.map((c) => c[0])).toEqual(['t2', 't4'])
    expect(hidden[1].term.cols).toBe(80)
    one.holding = true
    layout({ width: 1600 })
    await changed()
    sent.mockClear()
    one.remove()
    for (const go of one.held.splice(0)) go()
    expect(sent).not.toHaveBeenCalled()
    expect(one.term.cols).toBe(238)
  })
})

/** The word of the parse comes: the size that waited is taken. */
function release(f: Fake): void {
  f.holding = false
  for (const go of f.held.splice(0)) go()
}
/** A tab in front at 238 columns and a second one, hidden, both at the width. */
async function twoTabs(renderer: Fake['renderer'] = 'webgl'): Promise<[Fake, Fake]> {
  const one = terminal('t1', { renderer })
  const two = terminal('t2', { state: 'hidden', renderer })
  start(one)
  running(two)
  await vi.advanceTimersByTimeAsync(1000)
  runAllIdle()
  return [one, two]
}

describe('a tab left while its size waits for the parse', () => {
  it('the tab in front, left before its fit is taken, takes the new width all the same and main is told', async () => {
    const [one, two] = await twoTabs()
    sent.mockClear()
    one.holding = true
    layout({ width: 1300 })
    await changed()
    showTab(two)
    release(one)
    expect([one.term.cols, one.term.rows]).toEqual([cols(1300), 27])
    expect(sentFor('t1')).toEqual([['t1', cols(1300), 27]])
  })

  it('a tab owed a width, shown and left again before it is taken, still takes it, and is never asked for rows xterm refuses', async () => {
    const [one, two] = await twoTabs()
    layout({ width: 1300 })
    await changed()
    sent.mockClear()
    two.holding = true
    showTab(two)
    await changed()
    showTab(one)
    release(two)
    expect([two.term.cols, two.term.rows]).toEqual([cols(1300), 24])
    expect(sentFor('t2')).toEqual([['t2', cols(1300), 24]])
  })

  it('left, with the measure of another scale by the time its size is taken: it stays owed and takes it once a measure fits', async () => {
    const [one, two] = await twoTabs()
    one.holding = true
    layout({ width: 1300 })
    await changed()
    showTab(two)
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1.25 })
    release(one)
    expect(one.term.cols).toBe(238)
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 })
    await changed()
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect(one.term.cols).toBe(cols(1300))
  })

  it('a replay drawn while nothing on screen was measured at the scale of now leaves the tab owed its width', async () => {
    const [one, two] = await twoTabs()
    // Another pane in front of the first tab, then the window on a display of another scale, narrower.
    one.state = 'hidden'
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1.25 })
    layout({ width: 1300 })
    await changed()
    sizes.drawAt('t2', { cols: 103, rows: 27 }, (parsed) => parsed())
    expect(two.term.cols).toBe(238)
    // Back on the first display: the measure fits again and the tab takes the width.
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 })
    await changed()
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect(two.term.cols).toBe(cols(1300))
  })
})

// The tab can also stay on screen while the width changes in that wait. What it
// takes is worked out when it is taken, so it is never marked done at the
// columns of when it was asked (#848).
describe('the width changes while a tab just shown waits for its size', () => {
  /** `two` shown with output unparsed, then the row narrowed: the parse comes inside the 80 ms of that change. */
  async function shownThenNarrowed(two: Fake): Promise<void> {
    two.holding = true
    showTab(two)
    await changed()
    layout({ width: 1300 })
    for (const cb of observers) cb()
    await vi.advanceTimersByTimeAsync(40)
    release(two)
  }
  const settleDown = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(3000); runAllIdle() }

  it.each(['webgl', 'dom'] as const)('%s: it takes the new width and main is told', async (renderer) => {
    const [, two] = await twoTabs(renderer)
    await shownThenNarrowed(two)
    await settleDown()
    expect(two.term.cols).toBe(cols(1300))
    expect(sentFor('t2').at(-1)).toEqual(['t2', cols(1300), 27])
  })

  it('dom: the window\'s own size changes in that wait: it takes the width of its pane, not the old one', async () => {
    const [, two] = await twoTabs('dom')
    let answer!: () => void
    settled = () => new Promise<void>((done) => { answer = done })
    two.holding = true
    showTab(two)
    await changed()
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1382 })
    layout({ width: 1300 })
    await changed()
    await vi.advanceTimersByTimeAsync(300)
    release(two)
    answer()
    await settleDown()
    expect(two.term.cols).toBe(cols(1300))
    expect(sentFor('t2').at(-1)).toEqual(['t2', cols(1300), 27])
  })

  it('left inside the 80 ms of that change: it has the new width while hidden, and when shown again', async () => {
    const [one, two] = await twoTabs()
    await shownThenNarrowed(two)
    showTab(one)
    for (const cb of observers) cb()
    await settleDown()
    expect(two.term.cols, 'hidden').toBe(cols(1300))
    showTab(two)
    await changed()
    expect(two.term.cols, 'shown again').toBe(cols(1300))
  })
})

/** WebGL gone from a terminal for good: xterm draws the DOM renderer's cell, `width` px. */
function drawsDom(f: Fake, width: number): void {
  f.renderer = 'dom'
  f.term._core._renderService.dimensions.css.cell.width = width
  f.term.resize(f.term.cols, f.term.rows)
}

describe('a tab shown with another renderer than the one measured', () => {
  it('fits its own pane: it keeps no columns measured from a tab that dropped to the DOM renderer', async () => {
    const [one, two] = await twoTabs()
    drawsDom(one, 9)
    layout({ width: 1700 })
    await changed()
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect([one.term.cols, two.term.cols], 'the hidden tab follows the cell measured').toEqual([cols(1700, 9), cols(1700, 9)])
    showTab(two)
    await changed()
    expect(two.term.cols).toBe(cols(1700))
    expect(sentFor('t2').at(-1)).toEqual(['t2', cols(1700), 27])
  })
})

// Whether the measure fits the tab is checked when the size is taken, not only when it is asked: the wait for the parse can be long, and the
// display's scale or the way the terminal is drawn can change in it (#848).
describe('the measure stops fitting while a tab just shown waits for its size', () => {
  /** `two` shown with output unparsed; `change` happens in the wait; then the parse comes. */
  async function changedInTheWait(change: (two: Fake) => void): Promise<Fake> {
    const [, two] = await twoTabs()
    two.holding = true
    showTab(two)
    await changed()
    sent.mockClear()
    change(two)
    release(two)
    return two
  }

  it('the display scale changed: its pane is fitted at the new cell, not at the columns of the old measure', async () => {
    const two = await changedInTheWait((f) => {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1.25 })
      f.term._core._renderService.dimensions.css.cell.width = 7.2
    })
    expect([two.term.cols, two.term.rows]).toEqual([cols(1918, 7.2), 27])
    expect(sentFor('t2')[0]).toEqual(['t2', cols(1918, 7.2), 27])
  })

  it('WebGL was lost: its pane is fitted at the DOM renderer\'s cell', async () => {
    const two = await changedInTheWait((f) => drawsDom(f, 9))
    expect([two.term.cols, two.term.rows]).toEqual([cols(1918, 9), 27])
    expect(sentFor('t2')[0]).toEqual(['t2', cols(1918, 9), 27])
  })
})

describe('what the rule does that no test above tells apart', () => {
  it('a tab shown inside the second in which it is still owed its width takes it', async () => {
    const [, two] = await twoTabs()
    layout({ width: 1300 })
    await changed()
    showTab(two)
    await changed()
    expect(two.term.cols).toBe(cols(1300))
  })

  it('a panel hidden long after every turn is over: the hidden tab follows by the stores alone', async () => {
    session('t2', true)
    const [, two] = await twoTabs()
    await vi.advanceTimersByTimeAsync(10_000)
    runAllIdle()
    await vi.advanceTimersByTimeAsync(10_000)
    runAllIdle()
    useGitHubStore.setState({ panelVisible: false })
    await vi.advanceTimersByTimeAsync(80 + 1000)
    runAllIdle()
    expect(two.term.cols).toBe(238)
  })

  it('the first terminal measured has its own panel open: a tab without one gets the whole row', async () => {
    session('t1', true)
    session('t2')
    layout({ panel: PANEL, rim: 26 })
    const one = terminal('t1')
    const two = terminal('t2', { state: 'hidden' })
    running(two)
    start(one)
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect([one.term.cols, two.term.cols]).toEqual([cols(1918 - PANEL - 26), cols(1918 - 26)])
  })

  it('a hidden tab whose replay is being drawn is left alone by the turn, and takes the width at its end', async () => {
    const [, two] = await twoTabs()
    let done!: () => void
    sizes.drawAt('t2', { cols: 103, rows: 27 }, (parsed) => { done = parsed })
    layout({ width: 1300 })
    await changed()
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect(two.term.cols).toBe(103)
    done()
    expect(two.term.cols).toBe(cols(1300))
  })
})

describe('a tab that waited before its program started (an account to choose)', () => {
  it('left, and the width changed: nothing follows it with no PTY, and at its start it takes the width of now', async () => {
    const one = terminal('t1')
    const two = terminal('t2', { state: 'hidden' })
    start(one)
    sizes.firstFit('t2', { adopted: false })
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    layout({ width: 1300 })
    await changed()
    await vi.advanceTimersByTimeAsync(1000)
    runAllIdle()
    expect(two.term.cols, 'no PTY yet: not followed').toBe(238)
    sizes.beforeStart('t2')
    expect([two.term.cols, two.term.rows]).toEqual([cols(1300), 24])
  })
})

describe('a tab on screen with nothing it reads changed', () => {
  it('drawn with the DOM renderer, is not fitted again, though the FitAddon now says a column less (its cell moves with the columns)', async () => {
    const [one] = await twoTabs()
    drawsDom(one, CELL)
    await changed()
    one.fit.proposeDimensions = () => ({ cols: 237, rows: 27 })
    sent.mockClear()
    one.fits.mockClear()
    await changed()
    await changed()
    expect([one.term.cols, one.fits.mock.calls.length]).toEqual([238, 0])
    expect(sent).not.toHaveBeenCalled()
    // Its pane taller, it is.
    layout({ height: 560 })
    await changed()
    expect(one.fits.mock.calls.length).toBe(1)
  })
})

describe('the size main was last told', () => {
  it('is dropped at the close of its tab, and kept for a view that goes while its tab stays', async () => {
    session('t1')
    session('t2')
    const [one, two] = await twoTabs()
    useSessionStore.setState((s) => ({ sessions: s.sessions.filter((x) => x.id !== 't2') }))
    two.remove()
    one.remove()
    expect([sizes.sent('t2'), sizes.sent('t1')]).toEqual([undefined, { cols: 238, rows: 27 }])
  })
})

describe('a nudge is marked, a size is not (#848)', () => {
  it('passes the mark only for a nudge', () => {
    sizes.send('s-1', 80, 23, true)
    sizes.send('s-1', 80, 24)
    expect(sent.mock.calls).toEqual([['s-1', 80, 23, true], ['s-1', 80, 24]])
  })
})
