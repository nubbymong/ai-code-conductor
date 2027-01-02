// @vitest-environment jsdom
// The order a terminal takes a size in (#848, 2.1.3-beta.43, MEM43 PR 4), on
// the app's own xterm, its hidden-output queue and the rule
// (terminal/terminalSize.ts). Output written for one width and parsed at another
// is a screen no program drew, so a size waits: what is queued is written,
// xterm says it has parsed it, then, in one go, the terminal takes the size and
// main is told; output that came meanwhile is written after.
//
// The tab in front is a stand-in (a .xterm-screen as wide as its columns, the
// shipped FitAddon), so that the rule has a measure; the terminals whose lines
// are read are real ones. The clock is the test's, xterm's parse among it.
//
// The last case reads what each assistant really wrote on Windows around a
// size (the screen corpus, helper/fixtures/screens): they redraw differently.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { createTerminalSize, type SizeMember, type TerminalSizes } from '../../../src/renderer/components/terminal/terminalSize'
import { createHiddenOutputQueue, HIDDEN_OUTPUT_FLUSH_MS, type HiddenOutputQueue } from '../../../src/renderer/components/terminal/hiddenOutputQueue'
import { consoleRepaintApplies, createConsoleRepaintAligner, REPAINT_WINDOW_MS, type ConsoleRepaintAligner } from '../../../src/renderer/components/terminal/consoleRepaint'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useGitHubStore } from '../../../src/renderer/stores/githubStore'

const CELL = 8
/** The row's width that gives the rule `cols` columns: the cells and xterm's scroll bar. */
const rowFor = (cols: number): number => cols * CELL + 14

let observers: Array<() => void> = []
class RO {
  constructor(cb: () => void) { observers.push(cb) }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const idles: Array<() => void> = []
const runIdle = (): void => { idles.shift()?.() }

const sent = vi.fn<(id: string, cols: number, rows: number) => void>()
let sizes: TerminalSizes
let row: HTMLDivElement
const terms: Terminal[] = []

const hiddenBy = (el: Element | null): boolean => {
  for (let e = el as HTMLElement | null; e; e = e.parentElement) if (e.style.display === 'none') return true
  return false
}
function computed(el: Element) {
  const hidden = hiddenBy(el)
  const style = (el as HTMLElement).style
  const value = (name: string): string =>
    name === 'width' ? (hidden ? 'auto' : style.width || 'auto') : name === 'height' ? (hidden ? 'auto' : style.height || 'auto') : '0px'
  return { getPropertyValue: value, get width() { return value('width') }, get height() { return value('height') } } as unknown as CSSStyleDeclaration
}

/** The tab in front, at the row's width: the rule's measure. */
function front(width: number): { layout: (w: number) => void } {
  const pane = document.createElement('div')
  const element = document.createElement('div')
  const screen = document.createElement('div')
  screen.className = 'xterm-screen'
  element.appendChild(screen)
  pane.appendChild(element)
  row.appendChild(pane)
  const layout = (w: number): void => { row.style.width = `${w}px`; pane.style.width = `${w}px`; pane.style.height = '480px' }
  layout(width)
  const term = {
    cols: 80,
    rows: 24,
    element,
    options: { scrollback: 1000, ...FONT },
    resize(cols: number, rows: number) { this.cols = cols; this.rows = rows; screen.style.width = `${cols * CELL}px` },
    _core: { _renderService: { dimensions: { css: { cell: { width: CELL, height: 20 } } }, clear() {} } },
  }
  term.resize(80, 24)
  const fit = new FitAddon()
  fit.activate(term as never)
  sizes.add({ id: 'front', term, fitAddon: fit, pane, shown: () => true, renderer: () => 'webgl' })
  sizes.firstFit('front', { adopted: false })
  sizes.spawned('front', term.cols, term.rows)
  return { layout }
}

/** One font for every terminal, as the app's one setting gives it: a measure of another font gives no width. */
const FONT = { fontFamily: 'fake', fontSize: 14, fontWeight: 'normal', fontWeightBold: 'bold', letterSpacing: 0 } as const

interface Real {
  term: Terminal
  queue: HiddenOutputQueue
  /** Every write handed to xterm and every resize of it, in order. */
  calls: string[]
  /** The marks not yet reported parsed, where the test holds them. */
  held: Array<() => void>
  /** What the fit says, for a terminal on screen. */
  target: { cols: number; rows: number }
  /** Its tab put in front, or left. */
  show(on: boolean): void
}

/** A real terminal the rule sizes. `mark`: 'real' (xterm's own callback), 'held'
 *  (the test reports it), 'never', 'refused' (xterm refuses the write). */
function real(id: string, opts: { cols: number; rows?: number; shown?: boolean; mark?: 'real' | 'held' | 'never' | 'refused'; before?: () => void; write?: (chunk: string, parsed?: () => void) => void } ): Real {
  const rows = opts.rows ?? 24
  const term = new Terminal({ cols: opts.cols, rows, scrollback: 1000, allowProposedApi: true, ...FONT })
  terms.push(term)
  const r = { term, calls: [] as string[], held: [] as Array<() => void>, target: { cols: opts.cols, rows } } as Real
  const resize = term.resize.bind(term)
  term.resize = (c: number, rows: number) => { r.calls.push(`resize ${c}x${rows}`); resize(c, rows) }
  const write = opts.write ?? ((chunk: string, parsed?: () => void) => term.write(chunk, parsed))
  let shown = opts.shown ?? false
  const mark = opts.mark ?? 'real'
  r.queue = createHiddenOutputQueue({
    write: (chunk, parsed) => { r.calls.push(`write ${chunk}`); write(chunk, parsed) },
    mark: (parsed) => {
      if (mark === 'held') { r.held.push(parsed); return }
      if (mark === 'never') return
      if (mark === 'refused') throw new Error('write data discarded, use flow control to avoid losing data')
      term.write('', parsed)
    },
    isVisible: () => shown,
  })
  const pane = document.createElement('div')
  r.show = (on) => { shown = on; pane.style.display = on ? 'block' : 'none' }
  r.show(shown)
  pane.style.width = '900px'
  pane.style.height = '480px'
  row.appendChild(pane)
  const member: SizeMember = {
    id,
    term,
    fitAddon: {
      fit: () => { if (shown) term.resize(r.target.cols, r.target.rows) },
      // The FitAddon on a pane with no size answers numbers that are none.
      proposeDimensions: () => (shown ? r.target : { cols: NaN, rows: NaN }),
    },
    pane,
    shown: () => shown,
    renderer: () => 'webgl',
    settle: (then, replay) => r.queue.settle(then, replay),
    before: opts.before,
  }
  sizes.add(member)
  sizes.spawned(id, term.cols, term.rows)
  sizes.firstFit(id, { adopted: true })
  r.calls.length = 0
  return r
}

/** xterm parses on a later task: the clock runs until `s` is in. */
async function written(term: Terminal, s: string): Promise<void> {
  let done = false
  term.write(s, () => { done = true })
  while (!done) await vi.advanceTimersByTimeAsync(1)
}
const parse = () => vi.advanceTimersByTimeAsync(50)
/** Every line the terminal holds, with its wrap mark, and the cursor. */
function held(term: Terminal): string[] {
  const b = term.buffer.active
  const lines: string[] = []
  for (let i = 0; i < b.length; i++) {
    const line = b.getLine(i)!
    lines.push(`${line.isWrapped ? '+' : ' '}${line.translateToString(true)}`)
  }
  while (lines.length > 0 && lines[lines.length - 1] === ' ') lines.pop()
  return [...lines, `cursor ${b.cursorX},${b.cursorY} of ${b.baseY}`, `width ${term.cols}`]
}
/** Output made for `cols` columns: a rule the full width, wrapped lines and
 *  cursor moves that depend on the width. */
function output(cols: number): string {
  return [
    '-'.repeat(cols),
    'w'.repeat(cols * 2 + 30),
    `\x1b[${cols}G|`,
    `abc\r\x1b[5Cxyz\x1b[${cols - 4}Cedge`,
    `tail ${'z'.repeat(cols - 3)}`,
    '$ ',
  ].join('\r\n')
}
/** The same terminal parsing `before` at `cols`, then narrowed, and `after`. */
async function reference(cols: number, steps: Array<string | number>): Promise<string[]> {
  const term = new Terminal({ cols, rows: 24, scrollback: 1000, allowProposedApi: true })
  terms.push(term)
  for (const step of steps) {
    if (typeof step === 'number') term.resize(step, 24)
    else await written(term, step)
  }
  return held(term)
}
/** The observer fires and its 80 ms run out. */
async function changed(): Promise<void> {
  for (const cb of observers) cb()
  await vi.advanceTimersByTimeAsync(80)
}
/** The hidden tabs' turn: the second after the width held, then one idle step. */
async function follow(): Promise<void> {
  await vi.advanceTimersByTimeAsync(1000)
  runIdle()
}

beforeEach(() => {
  vi.useFakeTimers()
  observers = []
  idles.length = 0
  sent.mockClear()
  ;(window as any).ResizeObserver = RO
  ;(globalThis as any).ResizeObserver = RO
  ;(window as any).electronAPI = { pty: { resize: sent }, window: { settled: () => Promise.resolve() } }
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => computed(el))
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const hidden = hiddenBy(this)
    const style = (this as HTMLElement).style
    const width = hidden ? 0 : parseFloat(style.width) || 0
    const height = hidden ? 0 : parseFloat(style.height) || 0
    return { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  })
  useSessionStore.setState({ sessions: [] })
  useGitHubStore.setState({ panelVisible: true, sessionStates: {} })
  row = document.createElement('div')
  row.style.width = '900px'
  document.body.appendChild(row)
  sizes = createTerminalSize({ idle: (step) => { idles.push(step); return () => {} } })
  sizes.watchRow(row)
})
afterEach(() => {
  sizes.dispose()
  row.remove()
  for (const t of terms.splice(0)) t.dispose()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('output written for the old width is parsed at it, then the size', () => {
  it('the check can tell the difference: narrowed before the parse, the same output holds other lines', async () => {
    expect(await reference(120, [output(120), 80])).not.toEqual(await reference(120, [80, output(120)]))
  })

  it('a hidden terminal with queued output, then narrowed by the rule, holds the lines of one that parsed it first', async () => {
    const two = real('t2', { cols: 120 })
    const one = front(rowFor(120))
    one.layout(rowFor(80))
    await changed()
    await vi.advanceTimersByTimeAsync(1000)
    two.queue.push(output(120))
    runIdle()
    await parse()
    expect(two.calls.at(-1)).toBe('resize 80x24')
    expect(held(two.term)).toEqual(await reference(120, [output(120), 80]))
    expect(sent.mock.calls.filter((c) => c[0] === 't2')).toEqual([['t2', 80, 24]])
  })

  it('the same on screen: what was written and not yet parsed is parsed at the old width', async () => {
    const two = real('t2', { cols: 120, shown: true })
    two.target = { cols: 80, rows: 24 }
    setTimeout(() => two.queue.push(output(120)), 80)
    await changed()
    await parse()
    expect(held(two.term)).toEqual(await reference(120, [output(120), 80]))
    expect(sent.mock.calls).toEqual([['t2', 80, 24]])
  })

  it('a replay at its holder\'s size: what was queued is parsed first, then the replay at that size, then the rule\'s width', async () => {
    const two = real('t2', { cols: 100 })
    const one = front(rowFor(100))
    one.layout(rowFor(80))
    await changed()
    two.queue.push(output(100))
    sizes.drawAt('t2', { cols: 120, rows: 24 }, (parsed) => two.term.write(output(120), parsed))
    await parse()
    expect(held(two.term)).toEqual(await reference(100, [output(100), 120, output(120), 80]))
    expect(sent.mock.calls.filter((c) => c[0] === 't2')).toEqual([['t2', 80, 24]])
  })
})

describe('while the parse is waited for', () => {
  it('output that comes is written after the size', async () => {
    const two = real('t2', { cols: 120, shown: true, mark: 'held' })
    two.queue.push('A')
    two.target = { cols: 80, rows: 24 }
    await changed()
    two.queue.push('B')
    expect(two.calls).toEqual(['write A'])
    two.held.splice(0).forEach((cb) => cb())
    expect(two.calls).toEqual(['write A', 'resize 80x24', 'write B'])
  })

  it('two sizes asked during one wait make one resize, to the last', async () => {
    const two = real('t2', { cols: 120, shown: true, mark: 'held' })
    two.queue.push('A')
    two.target = { cols: 90, rows: 24 }
    await changed()
    two.target = { cols: 70, rows: 24 }
    await changed()
    two.held.splice(0).forEach((cb) => cb())
    expect(two.calls).toEqual(['write A', 'resize 70x24'])
    expect(sent.mock.calls).toEqual([['t2', 70, 24]])
  })

  it('a write xterm refuses lets the size go', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const two = real('t2', { cols: 120, shown: true, mark: 'refused' })
    two.queue.push('A')
    two.target = { cols: 80, rows: 24 }
    await changed()
    expect(sent.mock.calls).toEqual([['t2', 80, 24]])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('a parse never reported lets the size go after 500 ms, with one line in the log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const two = real('t2', { cols: 120, shown: true, mark: 'never' })
    two.queue.push('A')
    two.target = { cols: 80, rows: 24 }
    await changed()
    await vi.advanceTimersByTimeAsync(499)
    expect(sent).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(sent.mock.calls).toEqual([['t2', 80, 24]])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it(`the console's paint that answers the size, queued for a second on a hidden tab, is still put in its place (within ${REPAINT_WINDOW_MS} ms)`, async () => {
    let aligner: ReturnType<typeof createConsoleRepaintAligner>
    const writes: string[] = []
    const two = real('t2', { cols: 120, before: () => aligner.noteResize(), write: (chunk, parsed) => aligner.write(chunk, parsed) })
    aligner = createConsoleRepaintAligner(two.term as never, { now: () => Date.now() })
    const write = two.term.write.bind(two.term)
    two.term.write = (d: string | Uint8Array, cb?: () => void) => { writes.push(String(d)); write(d, cb) }
    const one = front(rowFor(120))
    one.layout(rowFor(80))
    await changed()
    await follow()
    await parse()
    expect(sent.mock.calls.filter((c) => c[0] === 't2')).toEqual([['t2', 80, 24]])
    writes.length = 0
    two.queue.push('x\x1b[?25l\x1b[Habc\x1b[?25h')
    await vi.advanceTimersByTimeAsync(1000)
    await parse()
    expect(writes[0], 'the output before the paint is written first, so the paint was looked for').toBe('x')
  })
})

describe('a terminal left while its size waits for the parse, on the real xterm', () => {
  const resizes = (r: Real): string[] => r.calls.filter((c) => c.startsWith('resize'))

  it('on screen, left before its fit is taken: it takes the new width and main is told', async () => {
    const two = real('t2', { cols: 120, shown: true, mark: 'held' })
    const one = front(rowFor(120))
    await changed()
    two.queue.push('some output')
    one.layout(rowFor(80))
    two.target = { cols: 80, rows: 24 }
    await changed()
    two.show(false)
    two.held.splice(0).forEach((cb) => cb())
    expect(resizes(two)).toEqual(['resize 80x24'])
    expect(two.term.cols).toBe(80)
    expect(sent.mock.calls.filter((c) => c[0] === 't2')).toEqual([['t2', 80, 24]])
  })

  it('owed a width, shown and left again before it is taken: it takes it, and xterm is never given rows that are no number', async () => {
    const two = real('t2', { cols: 120, mark: 'held' })
    const one = front(rowFor(120))
    one.layout(rowFor(80))
    await changed()
    two.queue.push('some output')
    two.show(true)
    two.target = { cols: 80, rows: 24 }
    await changed()
    two.show(false)
    two.held.splice(0).forEach((cb) => cb())
    expect(resizes(two)).toEqual(['resize 80x24'])
    expect(two.term.cols).toBe(80)
    expect(sent.mock.calls.filter((c) => c[0] === 't2')).toEqual([['t2', 80, 24]])
  })
})

describe('nothing received after a replay is written before it', () => {
  it.each([
    ['a screen read', (q: HiddenOutputQueue) => { q.prepareScreenRead() }],
    ['a tab shown', (q: HiddenOutputQueue) => { q.flush() }],
  ])('%s while the replay waits for the parse of what came before', async (_what, during) => {
    const two = real('t2', { cols: 100, mark: 'held' })
    front(rowFor(100))
    two.queue.push('BEFORE')
    sizes.drawAt('t2', { cols: 120, rows: 24 }, (parsed) => { two.queue.noteWrite(); two.calls.push('write REPLAY'); two.term.write('REPLAY', parsed) })
    two.queue.push('AFTER')
    during(two.queue)
    for (let i = 0; i < 5; i++) { two.held.splice(0).forEach((cb) => cb()); await parse() }
    expect(two.calls.filter((c) => c.startsWith('write'))).toEqual(['write BEFORE', 'write REPLAY', 'write AFTER'])
  })
})

/** A recording of the screen corpus: all a program wrote at 120x40 up to the console's last size of 39 rows, then its paint at that size. */
function recorded(name: string): { before: string; paint: string } {
  const file = resolve(__dirname, '../../../helper/fixtures/screens', `${name}.json`)
  const events = (JSON.parse(readFileSync(file, 'utf-8')) as { events: Array<{ text?: string; ev?: string; rows?: number }> }).events
  const at = events.map((e) => e.ev === 'resize' && e.rows === 39).lastIndexOf(true)
  const end = events.findIndex((e, i) => i > at && e.ev === 'resize')
  const text = (list: typeof events): string => list.map((e) => e.text ?? '').join('')
  return { before: text(events.slice(0, at)), paint: text(events.slice(at + 1, end)) }
}

describe.each([
  // Claude Code runs on the console built into Windows, whose paints the aligner places; Codex ships its own console.
  ['Claude Code', 'claude-windows-system-after-reply', false],
  ['Codex', 'codex-windows-bundled-after-reply', true],
])('%s\'s recorded redraw after a size, on a hidden tab', (_who, name, shipsOwnConsole) => {
  it('queued output, the rule\'s size, then the paint from the hidden queue: the lines of a tab that took the size on screen', async () => {
    const { before, paint } = recorded(name)
    expect([before.length > 10_000, paint.length > 1000]).toEqual([true, true])
    /** A tab made 150 columns wide, written as TerminalView writes it on Windows. */
    const tab = (id: string, shown: boolean): Real => {
      let aligner: ConsoleRepaintAligner | null = null
      const aligned = consoleRepaintApplies({ platform: 'win32', shipsOwnConsole })
      const r = real(id, {
        cols: 150, rows: 39, shown, before: () => aligner?.noteResize(),
        ...(aligned ? { write: (chunk: string, parsed?: () => void) => aligner!.write(chunk, parsed) } : {}),
      })
      aligner = aligned ? createConsoleRepaintAligner(r.term as never, { now: () => Date.now() }) : null
      return r
    }
    const on = tab('t3', true)
    const off = tab('t2', false)
    const one = front(rowFor(150))
    on.queue.push(before)
    one.layout(rowFor(120))
    on.target = { cols: 120, rows: 39 }
    await changed()
    await parse()
    await vi.advanceTimersByTimeAsync(1000)
    off.queue.push(before)
    runIdle()
    await parse()
    expect([on.term.cols, off.term.cols, on.term.rows, off.term.rows]).toEqual([120, 120, 39, 39])
    on.queue.push(paint)
    off.queue.push(paint)
    await vi.advanceTimersByTimeAsync(HIDDEN_OUTPUT_FLUSH_MS)
    await parse()
    expect([on, off].map((t) => t.calls.filter((c) => c === `write ${paint}`).length)).toEqual([1, 1])
    expect(held(off.term)).toEqual(held(on.term))
  })
})
