// @vitest-environment jsdom
// planning #512, on the app's xterm (@xterm/xterm 6.0.0) in jsdom, its cell
// measured as 9x17 as terminal-line-selection.test.ts does. The mouse goes
// through xterm's own handlers (SelectionService), the keys through the real
// #85 wheel controller, and the copy through the real Ctrl+Shift+C keybinding
// (terminalKeybindings.ts) with the getSelection TerminalView gives it.
//
// The remote end is a model of tmux that answers the wheel keys with the escape
// sequences a tmux client writes (insert/delete lines, rows drawn by cursor
// position, the [n/m] position marker over the right end of row 0). That shape
// is what only a live host can confirm; the drag's checks stop on any other.
//
// Before #512 a drag past the top of a tmux session's screen sent nothing to
// tmux and copied the visible rows only: every test that expects keys, or a
// copy longer than the screen, fails on the old code.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { Terminal } from '@xterm/xterm'
import { installTmuxDragSelect, SETTLE_MS, STEP_TIMEOUT_MS, type TmuxDragSelectHandle } from '../../../src/renderer/components/terminal/tmuxDragSelect'
import {
  createTmuxWheelScroll,
  registerTmuxWheelScroll,
  dropTmuxCopyModeBelief,
  type TmuxWheelScroll,
} from '../../../src/renderer/components/terminal/tmuxWheelScroll'
import { installTerminalKeybindings } from '../../../src/renderer/components/terminal/terminalKeybindings'
import { answerHeldCopy } from '../../../src/renderer/utils/terminalInput'
import { keepLineSelection } from '../../../src/renderer/components/terminal/lineSelectionKeep'
import { TMUX_WHEEL_UP_KEY, TMUX_WHEEL_DOWN_KEY, TMUX_WHEEL_EXIT_KEY } from '../../../src/shared/tmux-wheel'

const COLS = 30
const ROWS = 10
const CELL_W = 9
const CELL_H = 17
const RTT = 30

const stubbed: Array<{ proto: object; key: string; was: PropertyDescriptor | undefined }> = []
function stub(proto: object, key: string, value: PropertyDescriptor): void {
  stubbed.push({ proto, key, was: Object.getOwnPropertyDescriptor(proto, key) })
  Object.defineProperty(proto, key, { configurable: true, ...value })
}

beforeAll(() => {
  stub(HTMLElement.prototype, 'offsetWidth', { get: () => CELL_W * 32 })
  stub(HTMLElement.prototype, 'offsetHeight', { get: () => CELL_H })
  stub(HTMLCanvasElement.prototype, 'getContext', { value: () => null, writable: true })
  if (!window.matchMedia) {
    stub(window, 'matchMedia', { value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }), writable: true })
  }
})

afterAll(() => {
  for (const { proto, key, was } of stubbed.reverse()) {
    if (was) Object.defineProperty(proto, key, was)
    else delete (proto as Record<string, unknown>)[key]
  }
})

/** tmux as its client draws it into xterm's alternate screen. */
class XtermTmux {
  inCopy = false
  oy = 0
  constructor(public lines: string[]) {}
  get hist(): number {
    return this.lines.length - ROWS
  }
  private at(r: number): string {
    return this.lines[this.hist - this.oy + r] ?? ''
  }
  private row(r: number): string {
    return `\x1b[${r + 1};1H${this.at(r)}\x1b[K`
  }
  private marker(): string {
    const m = `[${this.oy}/${this.hist}]`
    return `\x1b[1;${COLS - m.length + 1}H${m}`
  }
  full(): string {
    let s = '\x1b[H'
    for (let r = 0; r < ROWS; r++) s += this.row(r)
    return this.inCopy ? s + this.marker() : s
  }
  /** The bytes tmux writes back for one key. */
  answer(k: string): string {
    if (k === TMUX_WHEEL_UP_KEY) {
      if (!this.inCopy) {
        this.inCopy = true
        return this.marker()
      }
      const d = Math.min(this.oy + 3, this.hist) - this.oy
      if (d === 0) return '\x1b[1;1H'
      this.oy += d
      let s = `\x1b[H\x1b[${d}L`
      for (let r = 0; r < d; r++) s += this.row(r)
      // The old row 0 again, without the marker it carried.
      return s + this.row(d) + this.marker()
    }
    if (k === TMUX_WHEEL_DOWN_KEY) {
      if (!this.inCopy) return ''
      const d = this.oy - Math.max(this.oy - 3, 0)
      this.oy -= d
      if (this.oy === 0) {
        this.inCopy = false
        return this.full()
      }
      let s = `\x1b[H\x1b[${d}M`
      for (let r = ROWS - d; r < ROWS; r++) s += this.row(r)
      return s + this.row(0) + this.marker()
    }
    if (k === TMUX_WHEEL_EXIT_KEY) {
      this.inCopy = false
      this.oy = 0
      return this.full()
    }
    return ''
  }
}

let term: Terminal
let tmux: XtermTmux
let wheel: TmuxWheelScroll
let handle: TmuxDragSelectHandle
let keys: string[]
let copied: string[]
let unbind: () => void
let unkeep: { dispose(): void } | null = null
/** Every marker registered on the terminal (the #422 keeper's too, when it is installed). */
let marks: Array<{ readonly isDisposed: boolean }> = []

/** Let xterm parse what was written (its write buffer runs on timers). */
const flush = (): void => {
  vi.advanceTimersByTime(5)
}

function open(content: string[], { alternate = true, armed = true, keep = true, linux = false } = {}): void {
  const host = document.createElement('div')
  document.body.appendChild(host)
  term = new Terminal({ cols: COLS, rows: ROWS, scrollback: 200 })
  term.open(host)
  marks = []
  const register = term.registerMarker.bind(term)
  term.registerMarker = ((offset?: number) => {
    const m = register(offset)
    marks.push(m)
    return m
  }) as typeof term.registerMarker
  const screen = term.element!.querySelector('.xterm-screen') as HTMLElement
  screen.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: COLS * CELL_W, height: ROWS * CELL_H, right: COLS * CELL_W, bottom: ROWS * CELL_H, x: 0, y: 0, toJSON() { return {} } }) as DOMRect
  tmux = new XtermTmux(content)
  keys = []
  copied = []
  wheel = createTmuxWheelScroll((k) => {
    keys.push(k)
    setTimeout(() => term.write(tmux.answer(k)), RTT)
  })
  wheel.setEnabled(armed)
  // As TerminalView wires them: the #422 line keeper first, then the drag.
  unkeep = keep ? keepLineSelection(term) : null
  handle = installTmuxDragSelect(term, wheel, { newline: '\n', linuxPrimary: linux })
  // TerminalView's wiring of the copy chord (getSelection / clearSelection).
  unbind = installTerminalKeybindings({
    term: { getSelection: () => handle.selectionText(), paste: () => {}, clearSelection: () => handle.clear() },
    isActive: () => true,
    readText: async () => '',
    writeText: async (t) => {
      copied.push(t)
    },
    doc: document,
    hasModalOpen: () => false,
    getActiveElement: () => null,
  })
  term.write(alternate ? '\x1b[?1049h' + tmux.full() : content.join('\r\n'))
  flush()
  // A quiet screen before the user acts: the drag starts only from a look a
  // second look would match.
  vi.advanceTimersByTime(SETTLE_MS)
}

const screenEl = (): HTMLElement => term.element!.querySelector('.xterm-screen') as HTMLElement
const at = (x: number, y: number, extra: MouseEventInit = {}): MouseEventInit => ({ clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true, ...extra })
/** The right edge of a row: a press there anchors after its last cell. */
const rowEnd = (row: number): [number, number] => [COLS * CELL_W - 1, row * CELL_H + 8]

function press(x: number, y: number, detail = 1): void {
  screenEl().dispatchEvent(new MouseEvent('mousedown', at(x, y, { detail })))
}
function moveTo(x: number, y: number): void {
  document.dispatchEvent(new MouseEvent('mousemove', at(x, y, { buttons: 1 })))
}
function letGo(x = 0, y = 0): void {
  document.dispatchEvent(new MouseEvent('mouseup', at(x, y, { detail: 1 })))
}
async function copy(): Promise<string | undefined> {
  const before = copied.length
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'C', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))
  await Promise.resolve()
  return copied.length > before ? copied[copied.length - 1] : undefined
}

const lines = (n: number): string[] => Array.from({ length: n }, (_, i) => `line ${i}`)
const live = (row: number): number => tmux.hist + row
const span = (a: number, b: number): string => tmux.lines.slice(a, b + 1).join('\n')

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  handle?.dispose()
  unbind?.()
  unkeep?.dispose()
  unkeep = null
  term?.dispose()
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe('a drag-select past the edge of a tmux session, on xterm itself (planning #512)', () => {
  it('a drag past the top sends tmux the entry key, then a scroll once the entry is checked (old code: nothing at all)', () => {
    open(lines(60))
    press(...rowEnd(5))
    moveTo(100, -40)
    expect(keys).toEqual([TMUX_WHEEL_UP_KEY])
    vi.advanceTimersByTime(300)
    expect(keys.length).toBeGreaterThanOrEqual(2)
    expect(keys.every((k) => k === TMUX_WHEEL_UP_KEY)).toBe(true)
    expect(tmux.oy).toBeGreaterThan(0)
  })

  it('Ctrl+Shift+C copies the history lines the drag scrolled over and then the anchor\'s, in order, with no [n/m] marker', async () => {
    open(lines(60))
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(1200)
    // Back onto the start of row 1 (row 0 carries the marker); let a step still out land.
    moveTo(0, CELL_H + 8)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    letGo(0, CELL_H + 8)
    vi.advanceTimersByTime(500)
    expect(tmux.oy).toBeGreaterThan(ROWS)
    // What xterm highlights is the part of the copy on screen: rows 1 to the end.
    const shown = term.getSelection()
    const text = await copy()
    expect(text).toBe(span(tmux.hist - tmux.oy + 1, live(5)))
    expect(shown).toBe(text!.split('\n').slice(0, ROWS - 1).join('\n'))
    expect(text).not.toMatch(/\[\d+\/\d+\]/)
    // What xterm itself holds is the screen only: the anchor has gone off its
    // bottom, which is exactly the copy the bug gave.
    expect(text!.split('\n').length).toBeGreaterThan(ROWS)
  })

  it('a drag to the very top of the history copies all of it but the one line under the marker', async () => {
    open(lines(ROWS + 7))
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(10_000)
    letGo()
    vi.advanceTimersByTime(500)
    expect(tmux.oy).toBe(7)
    expect(await copy()).toBe(span(1, live(5)))
  })

  it('copies exactly what xterm\'s own copy gives for the same cells: trimmed rows, a wrapped row joined, a wide character whole', async () => {
    // No history: the drag past the top only enters copy-mode, so the
    // selection is the screen's own rows and xterm's copy is the reference.
    open([])
    term.write('\x1b[?1049h\x1b[H\x1b[2J' + ['head  ', 'x'.repeat(COLS) + 'tail', 'wide 中文 end', 'plain', 'anchor row'].join('\r\n'))
    flush()
    // Rows: 0 head, 1-2 a wrapped line, 3 wide, 4 plain, 5 anchor.
    // xterm's own drag over the same cells, as the reference.
    press(...rowEnd(5))
    moveTo(0, 2)
    letGo(0, 2)
    flush()
    const reference = term.getSelection()
    // xterm keeps spaces that were written; only never-written cells trim.
    expect(reference).toBe(`head  \n${'x'.repeat(COLS)}tail\nwide 中文 end\nplain\nanchor row`)
    term.clearSelection()
    tmux.lines = Array(ROWS).fill('') // tmux's model: no history (only the marker is drawn)
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS * 2)
    letGo()
    vi.advanceTimersByTime(500)
    expect(keys[0]).toBe(TMUX_WHEEL_UP_KEY)
    expect(term.buffer.active.getLine(0)!.translateToString(true)).toMatch(/\[0\/0\]$/)
    expect(await copy()).toBe(reference)
  })

  it('when output moved the screen before copy-mode froze it, tmux is sent back to the live screen and xterm\'s own copy never takes the marker', async () => {
    open(lines(60))
    const answer = tmux.answer.bind(tmux)
    tmux.answer = (k: string) => {
      if (k === TMUX_WHEEL_UP_KEY && !tmux.inCopy) {
        tmux.lines.push('new output')
        tmux.inCopy = true
        return tmux.full()
      }
      return answer(k)
    }
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(500)
    expect(keys).toEqual([TMUX_WHEEL_UP_KEY, TMUX_WHEEL_EXIT_KEY])
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    letGo()
    flush()
    expect(keys).toHaveLength(2)
    const text = await copy()
    expect(text).toBeTruthy()
    expect(text).not.toMatch(/\[\d+\/\d+\]/)
  })

  it('after the wheel scrolled up, a drag past the bottom steps back down to the live screen and copies from the anchor to the bottom', async () => {
    open(lines(60))
    wheel.handleWheel({ deltaY: -300, deltaMode: 0, ctrlKey: false } as WheelEvent)
    vi.advanceTimersByTime(500)
    expect(tmux.oy).toBe(9)
    keys = []
    press(1, 2 * CELL_H + 8)
    moveTo(100, ROWS * CELL_H + 40)
    vi.advanceTimersByTime(4000)
    expect(keys.length).toBeGreaterThan(0)
    expect(keys.every((k) => k === TMUX_WHEEL_DOWN_KEY)).toBe(true)
    expect(tmux.oy).toBe(0)
    letGo()
    vi.advanceTimersByTime(500)
    // The anchor was row 2 of the view 9 lines up; the copy runs to the end of
    // the live screen's last row.
    expect(await copy()).toBe(span(tmux.hist - 9 + 2, live(ROWS - 1)))
  })

  it('claude redrawing the live screen after a down-drag has settled: the row it redrew leaves the highlight and the copy together', async () => {
    open(lines(60))
    wheel.handleWheel({ deltaY: -300, deltaMode: 0, ctrlKey: false } as WheelEvent)
    vi.advanceTimersByTime(500)
    expect(tmux.oy).toBe(9)
    keys = []
    press(1, 2 * CELL_H + 8)
    moveTo(100, ROWS * CELL_H + 40)
    vi.advanceTimersByTime(4000)
    expect(tmux.oy).toBe(0)
    letGo()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
    // Settled on the live screen: lines 50..59 on screen, the anchor (line 43) off its top.
    expect(term.getSelection()).toBe(span(50, 59))
    // Claude draws the last row again in place: no key, no scroll, and xterm
    // keeps its highlight on the same cells without a selection change.
    tmux.lines[tmux.lines.length - 1] = 'spinner 2'
    term.write(`\x1b[${ROWS};1Hspinner 2\x1b[K`)
    flush()
    vi.advanceTimersByTime(SETTLE_MS * 4)
    expect(term.getSelection()).toBe(span(50, 58))
    const text = await copy()
    expect(text).toBe(span(43, 58))
    expect(text).not.toContain('spinner')
  })

  it('output that scrolls the live screen after a down-drag has settled leaves nothing highlighted and nothing to copy', async () => {
    open(lines(60))
    wheel.handleWheel({ deltaY: -300, deltaMode: 0, ctrlKey: false } as WheelEvent)
    vi.advanceTimersByTime(500)
    keys = []
    press(1, 2 * CELL_H + 8)
    moveTo(100, ROWS * CELL_H + 40)
    vi.advanceTimersByTime(4000)
    letGo()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
    expect(term.getSelection()).toBe(span(50, 59))
    // A line feed at the bottom of the live screen: every row moves up one.
    tmux.lines.push('new output')
    term.write(`\x1b[${ROWS};1H\r\nnew output`)
    flush()
    vi.advanceTimersByTime(SETTLE_MS * 4)
    expect(term.getSelection()).toBe('')
    expect(await copy()).toBeUndefined()
    expect(handle.selectionText()).toBe('')
  })

  it('a step still out when the button goes up moves the view, not the selection, and the selection stays', async () => {
    open(lines(60))
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(600)
    // Let go the moment the next step goes out, before its redraw lands.
    const before = keys.length
    for (let ms = 0; ms < 3000 && keys.length === before; ms++) vi.advanceTimersByTime(1)
    expect(keys.length).toBeGreaterThan(before)
    letGo()
    const up = tmux.oy
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
    expect(tmux.oy).toBeGreaterThan(up)
    const text = await copy()
    // From the top row below the marker as it was when the button went up.
    expect(text).toBe(span(tmux.hist - up + 1, live(5)))
  })

  it('the same going down: a down-step still out at the release leaves the selection as it was', async () => {
    open(lines(80))
    wheel.handleWheel({ deltaY: -1000, deltaMode: 0, ctrlKey: false } as WheelEvent)
    vi.advanceTimersByTime(1000)
    const start = tmux.oy
    expect(start).toBeGreaterThan(20)
    keys = []
    press(1, 2 * CELL_H + 8)
    moveTo(100, ROWS * CELL_H + 40)
    vi.advanceTimersByTime(600)
    const before = keys.length
    expect(before).toBeGreaterThan(0)
    for (let ms = 0; ms < 3000 && keys.length === before; ms++) vi.advanceTimersByTime(1)
    expect(keys.length).toBeGreaterThan(before)
    letGo()
    const at = tmux.oy
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
    expect(tmux.oy).toBeLessThan(at)
    // From the anchor (row 2 of the view it started in) to the end of the
    // last row as it was when the button went up.
    expect(await copy()).toBe(span(tmux.hist - start + 2, tmux.hist - at + ROWS - 1))
  })

  it('a session that is not armed (local, bare SSH, a helper tab) sends nothing, and xterm\'s own drag-scroll still moves its viewport', () => {
    open(lines(60), { alternate: false, armed: false })
    expect(term.buffer.active.type).toBe('normal')
    const before = term.buffer.active.viewportY
    expect(before).toBeGreaterThan(0)
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(300)
    expect(keys).toEqual([])
    expect(term.buffer.active.viewportY).toBeLessThan(before)
    letGo()
  })

  it('a session that is not armed sends nothing on an alternate screen either (a full-screen app in a plain tab)', async () => {
    open(lines(60), { armed: false })
    expect(term.buffer.active.type).toBe('alternate')
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(3000)
    expect(keys).toEqual([])
    letGo()
    // xterm's own selection, as before.
    const shown = term.getSelection()
    expect(shown).not.toBe('')
    expect(await copy()).toBe(shown)
  })

  it('a selection change CCC did not make (select all) lets the stitched selection go: a copy takes xterm\'s own', () => {
    open(lines(60))
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(800)
    letGo()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expect(handle.selectionText().split('\n').length).toBeGreaterThan(ROWS)
    term.selectAll()
    expect(handle.selectionText()).toBe(term.getSelection())
  })

  describe('a left press the drag does not take, while a selection it holds is on screen (planning #512)', () => {
    /** Settled on the live screen after a down-drag: the stitched selection is held, the button is up. */
    async function settleOnTheLiveScreen(): Promise<void> {
      open(lines(60))
      wheel.handleWheel({ deltaY: -300, deltaMode: 0, ctrlKey: false } as WheelEvent)
      vi.advanceTimersByTime(500)
      keys = []
      press(1, 2 * CELL_H + 8)
      moveTo(100, ROWS * CELL_H + 40)
      vi.advanceTimersByTime(4000)
      letGo()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      expect(handle.owned()).toBe(true)
      expect(term.getSelection()).toBe(span(50, 59))
    }
    /** claude draws the last row again in place: one write, and the quiet
     *  after it that a look waits for. Returns how many times xterm's
     *  selection changed meanwhile (a look that draws it again changes it). */
    function spinner(): number {
      let changes = 0
      const sub = term.onSelectionChange(() => changes++)
      term.write(`\x1b[${ROWS};1Hspinner\x1b[K`)
      flush()
      vi.advanceTimersByTime(SETTLE_MS * 4)
      sub.dispose()
      return changes
    }

    it('alt+press (xterm\'s column select) lets the held selection go at once: a look after a write does not draw it over the user\'s drag', async () => {
      await settleOnTheLiveScreen()
      const cell = (col: number, row: number): [number, number] => [col * CELL_W + 1, row * CELL_H + 8]
      screenEl().dispatchEvent(new MouseEvent('mousedown', at(...cell(2, 2), { detail: 1, altKey: true })))
      moveTo(...cell(6, 4))
      expect(handle.owned()).toBe(false)
      const mine = term.getSelection()
      expect(mine).not.toBe('')
      // The write that would wake the look, and the quiet after it.
      expect(spinner()).toBe(0)
      expect(handle.owned()).toBe(false)
      expect(term.getSelection()).toBe(mine)
      // The drag is still xterm's: moving on takes more rows into its selection.
      moveTo(...cell(6, 6))
      const more = term.getSelection()
      expect(more.split('\n').length).toBeGreaterThan(mine.split('\n').length)
      letGo()
      // And a copy takes xterm's own, which is what is highlighted.
      expect(handle.selectionText()).toBe(more)
      expect(await copy()).toBe(more)
    })

    for (const [name, extra] of [
      ['shift+press (xterm extends its selection)', { shiftKey: true, detail: 1 }],
      ['a fourth click', { detail: 4 }],
    ] as const) {
      it(`${name} goes the same way: the held selection goes at once and the next look leaves xterm's alone`, async () => {
        await settleOnTheLiveScreen()
        screenEl().dispatchEvent(new MouseEvent('mousedown', at(20, 3 * CELL_H + 8, extra)))
        expect(handle.owned()).toBe(false)
        expect(spinner()).toBe(0)
        expect(handle.owned()).toBe(false)
        letGo()
      })
    }

    it('a right press leaves the held selection alone: right-click copies it', async () => {
      await settleOnTheLiveScreen()
      screenEl().dispatchEvent(new MouseEvent('mousedown', at(20, 3 * CELL_H + 8, { button: 2, detail: 1 })))
      expect(handle.owned()).toBe(true)
      expect(await copy()).toBe(span(43, 59))
    })
  })

  // A native 'copy' event is the route of macOS Cmd+C (not CCC's copy chord: the
  // Edit menu's role 'copy' fires it) and a click on Edit > Copy (macOS only: the
  // window is frameless elsewhere), and of Ctrl+Insert on Windows and Linux (not
  // run). Ctrl+C at a focused terminal is ^C to the PTY, never a copy event.
  // xterm's own listener on term.element answers it from xterm's selection;
  // TerminalView claims it first, in the capture phase on the container, with
  // answerHeldCopy.
  describe('a native copy event, on xterm itself (planning #512)', () => {
    /** One native copy at the helper textarea, as the focused terminal gets it. */
    function nativeCopy(): { set: Array<[string, string]>; defaultPrevented: boolean } {
      const set: Array<[string, string]> = []
      const ev = Object.assign(new Event('copy', { bubbles: true, cancelable: true }), {
        clipboardData: { setData: (type: string, data: string) => { set.push([type, data]) } },
      })
      term.textarea!.dispatchEvent(ev)
      return { set, defaultPrevented: ev.defaultPrevented }
    }
    /** TerminalView's wiring: a capture-phase listener on the terminal's container. */
    function claimOnTheContainer(): void {
      term.element!.parentElement!.addEventListener('copy', (e) => { answerHeldCopy(e as ClipboardEvent, handle) }, true)
    }
    /** Selected past the top, back on screen, let go and settled: the copy is longer than the screen. */
    function heldPastTheTop(): void {
      open(lines(60))
      press(...rowEnd(5))
      moveTo(100, -40)
      vi.advanceTimersByTime(1200)
      moveTo(0, CELL_H + 8)
      vi.advanceTimersByTime(STEP_TIMEOUT_MS)
      letGo(0, CELL_H + 8)
      vi.advanceTimersByTime(500)
      expect(handle.owned()).toBe(true)
    }

    it('xterm alone answers it with the highlighted rows on screen: the copy the ticket fixes', () => {
      heldPastTheTop()
      const shown = term.getSelection()
      expect(shown.split('\n').length).toBeLessThan(handle.selectionText().split('\n').length)
      expect(nativeCopy().set).toEqual([['text/plain', shown]])
    })

    it('claimed on the container, it takes the whole stitched selection, and xterm\'s listener never answers', () => {
      heldPastTheTop()
      const stitched = handle.selectionText()
      const shown = term.getSelection()
      expect(stitched).toBe(span(tmux.hist - tmux.oy + 1, live(5)))
      expect(stitched).not.toBe(shown)
      claimOnTheContainer()
      const got = nativeCopy()
      // One setData, and it is the stitched text: xterm's setData would be a second.
      expect(got.set).toEqual([['text/plain', stitched]])
      expect(got.defaultPrevented).toBe(true)
    })

    it('in the window before the look, a row redrawn since is not copied: cut at the screen, as the copy chord is', async () => {
      // A selection settled on the live screen after a down-drag, as above.
      open(lines(60))
      wheel.handleWheel({ deltaY: -300, deltaMode: 0, ctrlKey: false } as WheelEvent)
      vi.advanceTimersByTime(500)
      keys = []
      press(1, 2 * CELL_H + 8)
      moveTo(100, ROWS * CELL_H + 40)
      vi.advanceTimersByTime(4000)
      letGo()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      expect(handle.owned()).toBe(true)
      // claude draws the last row again: written and parsed, but no look yet.
      term.write(`\x1b[${ROWS};1Hspinner\x1b[K`)
      flush()
      // xterm keeps its highlight on the same cells: it would copy the new text.
      expect(nativeCopy().set[0][1]).toContain('spinner')
      claimOnTheContainer()
      const got = nativeCopy()
      expect(got.set).toEqual([['text/plain', span(43, 58)]])
      expect(got.set[0][1]).not.toContain('spinner')
      // The copy chord takes the same text.
      expect(await copy()).toBe(span(43, 58))
    })

    it('with nothing held, claimed on the container, xterm still answers with its own selection', () => {
      open(lines(60))
      claimOnTheContainer()
      press(1, 2 * CELL_H + 8)
      moveTo(40, 4 * CELL_H + 8)
      letGo(40, 4 * CELL_H + 8)
      flush()
      expect(handle.owned()).toBe(false)
      const own = term.getSelection()
      expect(own).not.toBe('')
      expect(nativeCopy().set).toEqual([['text/plain', own]])
    })
  })

  // On Linux a middle click pastes the primary selection, and xterm registers its
  // own mouse selection there by writing it into its helper textarea, focusing and
  // selecting it, on every move of ITS drag (CoreBrowserTerminal,
  // onLinuxMouseSelection). Once CCC takes the drag over, term.select() ends
  // xterm's drag and xterm writes nothing more: the textarea would hold the rows
  // from before the entry. CCC (linuxPrimary) keeps it on what a copy takes.
  //
  // xterm's isLinux is false under vitest (it sees `process`, so its isNode is
  // true), so its own write is not run here: xtermWritesPrimary() does what that
  // listener does. A scratch probe ran xterm 6 itself in jsdom with a Linux
  // navigator.platform and saw the write, and saw a later term.select() leave
  // the old text in the textarea. What the OS does with the textarea (Chromium's
  // primary selection) was NOT run on Linux.
  describe('the Linux primary selection: the text a middle click pastes (planning #512)', () => {
    const xtermWritesPrimary = (): string => {
      const ta = term.textarea!
      ta.value = term.getSelection()
      ta.focus()
      ta.select()
      return ta.value
    }
    const primary = (): { value: string; selected: string; focused: boolean } => {
      const ta = term.textarea!
      return { value: ta.value, selected: ta.value.slice(ta.selectionStart, ta.selectionEnd), focused: document.activeElement === ta }
    }
    /** Settled on the live screen after a down-drag (the anchor, line 43, is off
     *  the top of the screen): the stitched selection is held, the button is up. */
    function settleOnTheLiveScreen(linux = true): string {
      open(lines(60), { linux })
      wheel.handleWheel({ deltaY: -300, deltaMode: 0, ctrlKey: false } as WheelEvent)
      vi.advanceTimersByTime(500)
      keys = []
      press(1, 2 * CELL_H + 8)
      moveTo(100, ROWS * CELL_H + 40)
      vi.advanceTimersByTime(4000)
      letGo()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      expect(handle.owned()).toBe(true)
      return handle.selectionText()
    }
    /** claude draws the last row again in place, and the quiet a look waits for. */
    function spinner(): void {
      tmux.lines[tmux.lines.length - 1] = 'spinner 2'
      term.write(`\x1b[${ROWS};1Hspinner 2\x1b[K`)
      flush()
      vi.advanceTimersByTime(SETTLE_MS * 4)
    }

    it('after a stitched drag the textarea holds exactly what a copy takes, and never the rows xterm wrote there before the takeover', () => {
      open(lines(60), { linux: true })
      press(...rowEnd(5))
      moveTo(0, 2 * CELL_H + 8)
      const before = xtermWritesPrimary()
      expect(before).toBe(span(live(2), live(5)))
      moveTo(100, -40)
      vi.advanceTimersByTime(1200)
      expect(handle.owned()).toBe(true)
      // Taken over, the button still held: none of xterm's old text is left there.
      expect(primary().value).toBe('')
      moveTo(0, CELL_H + 8)
      vi.advanceTimersByTime(STEP_TIMEOUT_MS)
      letGo(0, CELL_H + 8)
      vi.advanceTimersByTime(500)
      const text = handle.selectionText()
      expect(text).toBe(span(tmux.hist - tmux.oy + 1, live(5)))
      expect(text).not.toBe(before)
      expect(primary()).toEqual({ value: text, selected: text, focused: true })
    })

    it('a drag reversed below the anchor never leaves the rows above it in the textarea', () => {
      open(lines(60), { linux: true })
      press(1, 5 * CELL_H + 8)
      moveTo(0, 2 * CELL_H + 8)
      const before = xtermWritesPrimary()
      // The rows xterm wrote are the ones from the top down to the anchor.
      expect(before).toContain(tmux.lines[live(2)])
      moveTo(100, -3)
      // One step up: the anchor (line 55) is on row 8 of the view, three lines up.
      for (let ms = 0; ms < 3000 && tmux.oy < 3; ms++) vi.advanceTimersByTime(1)
      expect(tmux.oy).toBe(3)
      // Back down, onto the bottom row: below the anchor.
      moveTo(100, 9 * CELL_H + 8)
      vi.advanceTimersByTime(STEP_TIMEOUT_MS)
      expect(primary().value).toBe('')
      letGo(100, 9 * CELL_H + 8)
      vi.advanceTimersByTime(500)
      const text = handle.selectionText()
      expect(text).toBe(span(live(5), live(6)))
      expect(primary()).toEqual({ value: text, selected: text, focused: true })
      expect(primary().value).not.toContain(tmux.lines[live(2)])
      expect(primary().value).not.toContain(tmux.lines[live(4)])
    })

    it('a look that cuts a row writes the shorter text again, and a look that leaves nothing empties the textarea', () => {
      const whole = settleOnTheLiveScreen()
      expect(whole).toBe(span(43, 59))
      expect(primary()).toEqual({ value: whole, selected: whole, focused: true })
      spinner()
      const cut = handle.selectionText()
      expect(cut).toBe(span(43, 58))
      expect(primary()).toEqual({ value: cut, selected: cut, focused: true })
      // A line feed at the bottom moves every row: nothing is left to show.
      tmux.lines.push('new output')
      term.write(`\x1b[${ROWS};1H\r\nnew output`)
      flush()
      vi.advanceTimersByTime(SETTLE_MS * 4)
      expect(handle.selectionText()).toBe('')
      expect(primary().value).toBe('')
    })

    it('a look with the focus nowhere in particular gives it back to the textarea, as xterm does for its own mouse selection', () => {
      settleOnTheLiveScreen()
      term.textarea!.blur()
      expect(document.activeElement).toBe(document.body)
      spinner()
      expect(primary()).toEqual({ value: span(43, 58), selected: span(43, 58), focused: true })
    })

    it('a look that runs while the focus is elsewhere brings the text up to date and leaves the focus where it is', () => {
      settleOnTheLiveScreen()
      const other = document.createElement('input')
      document.body.appendChild(other)
      other.focus()
      spinner()
      expect(document.activeElement).toBe(other)
      const ta = term.textarea!
      expect(ta.value).toBe(span(43, 58))
      expect(ta.value).toBe(handle.selectionText())
      expect(ta.selectionStart).toBe(ta.selectionEnd)
    })

    it('off Linux the textarea is never touched', () => {
      open(lines(60), { linux: false })
      press(...rowEnd(5))
      moveTo(0, 2 * CELL_H + 8)
      const before = xtermWritesPrimary()
      moveTo(100, -40)
      vi.advanceTimersByTime(1200)
      moveTo(0, CELL_H + 8)
      vi.advanceTimersByTime(STEP_TIMEOUT_MS)
      letGo(0, CELL_H + 8)
      vi.advanceTimersByTime(500)
      expect(handle.owned()).toBe(true)
      expect(primary().value).toBe(before)
    })

    it.each([
      ['a plain press, which starts a drag of its own', { detail: 1 }],
      ['alt+press (xterm\'s column select), which xterm keeps', { detail: 1, altKey: true }],
    ] as const)('%s lets the selection go and empties what CCC put in the textarea', (_name, extra) => {
      const whole = settleOnTheLiveScreen()
      expect(primary().value).toBe(whole)
      screenEl().dispatchEvent(new MouseEvent('mousedown', at(20, 3 * CELL_H + 8, extra)))
      expect(handle.owned()).toBe(false)
      expect(primary().value).toBe('')
      letGo()
    })

    it('typing leaves copy-mode and lets the selection go: the textarea is emptied with it', () => {
      open(lines(60), { linux: true })
      // TerminalView's onData: the leave key in front of real input.
      term.onData(() => {
        wheel.exitPrefixForInput()
      })
      press(...rowEnd(5))
      moveTo(100, -40)
      vi.advanceTimersByTime(800)
      letGo()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS)
      expect(primary().value).toBe(handle.selectionText())
      expect(primary().value).not.toBe('')
      term.input('x', true)
      expect(handle.owned()).toBe(false)
      expect(primary().value).toBe('')
    })

    it('letting go takes back only what CCC put there: text xterm wrote since, for a selection of its own, stays', () => {
      settleOnTheLiveScreen()
      term.textarea!.value = 'a word xterm selected'
      handle.clear()
      expect(handle.owned()).toBe(false)
      expect(term.textarea!.value).toBe('a word xterm selected')
    })
  })


  it('while the remote app tracks the mouse, the drag is not taken over and nothing is sent', () => {
    open(lines(60))
    term.write('\x1b[?1000h')
    flush()
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(3000)
    expect(keys).toEqual([])
    letGo()
  })

  it('a drag that never crosses an edge stays xterm\'s own: no keys, and the copy is xterm\'s selection (#546)', async () => {
    open(lines(60))
    press(2 * CELL_W + 1, 3 * CELL_H + 8)
    moveTo(6 * CELL_W + 8, 5 * CELL_H + 8)
    letGo(6 * CELL_W + 8, 5 * CELL_H + 8)
    vi.advanceTimersByTime(3000)
    expect(keys).toEqual([])
    const own = term.getSelection()
    expect(own).toBe(`${tmux.lines[live(3)].slice(2)}\n${tmux.lines[live(4)]}\n${tmux.lines[live(5)].slice(0, 7)}`)
    expect(await copy()).toBe(own)
  })

  it('typing after a drag-scroll leaves copy-mode first and drops the drag\'s selection (xterm clears on input)', async () => {
    open(lines(60))
    const sent: string[] = []
    // TerminalView's onData: the leave key in front of real input.
    term.onData((d) => {
      const leave = wheel.exitPrefixForInput()
      if (leave) sent.push(leave)
      sent.push(d)
    })
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(800)
    letGo()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expect(await copy()).toBeTruthy()
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(800)
    letGo()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    term.input('x', true)
    expect(sent).toEqual([TMUX_WHEEL_EXIT_KEY, 'x'])
    expect(await copy()).toBeUndefined()
  })

  it('a tmux session drawing in xterm\'s normal buffer (scrollback there) is left to xterm\'s own drag-scroll: nothing sent', () => {
    open(lines(60), { alternate: false })
    expect(term.buffer.active.type).toBe('normal')
    const before = term.buffer.active.viewportY
    expect(before).toBeGreaterThan(0)
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(300)
    expect(keys).toEqual([])
    expect(term.buffer.active.viewportY).toBeLessThan(before)
    letGo()
  })

  it('output that scrolls the screen between the press and the edge moves the anchor with the pressed line', async () => {
    open(lines(60))
    press(...rowEnd(5))
    const pressedLine = tmux.lines[live(5)]
    // Two lines of output reach the bottom row, which scrolls the screen up two.
    tmux.lines.push('out a', 'out b')
    term.write(`\x1b[${ROWS};1H\r\nout a\r\nout b`)
    flush()
    moveTo(100, -40)
    vi.advanceTimersByTime(1200)
    moveTo(0, CELL_H + 8)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    letGo(0, CELL_H + 8)
    vi.advanceTimersByTime(500)
    expect(tmux.oy).toBeGreaterThan(0)
    // Down to the line pressed, wherever the output moved it: not the line
    // that scrolled into its row.
    expect(await copy()).toBe(span(tmux.hist - tmux.oy + 1, tmux.lines.indexOf(pressedLine)))
  })

  it('the marker that follows the pressed line lives only as long as the press', () => {
    // Without the #422 line keeper, so every marker here is the drag-select's.
    open(lines(60), { keep: false })
    press(...rowEnd(5))
    expect(marks).toHaveLength(1)
    expect(marks[0].isDisposed).toBe(false)
    moveTo(100, -40)
    vi.advanceTimersByTime(400)
    letGo()
    expect(marks[0].isDisposed).toBe(true)
    // A press the window loses, and a press the next one replaces.
    press(...rowEnd(5))
    window.dispatchEvent(new Event('blur'))
    expect(marks[1].isDisposed).toBe(true)
    press(...rowEnd(5))
    press(...rowEnd(6))
    expect(marks[2].isDisposed).toBe(true)
    expect(marks[3].isDisposed).toBe(false)
    letGo()
    expect(marks.every((m) => m.isDisposed)).toBe(true)
  })

  it('typing while the button is held past the edge stops the stepping at once and lets the selection go', async () => {
    open(lines(400))
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(600)
    expect(keys.length).toBeGreaterThan(1)
    // TerminalView's onData: the leave key in front of the keystroke.
    expect(wheel.exitPrefixForInput()).toBe(TMUX_WHEEL_EXIT_KEY)
    const sent = keys.length
    vi.advanceTimersByTime(10_000)
    expect(keys.length).toBe(sent)
    expect(term.hasSelection()).toBe(false)
    letGo()
    expect(await copy()).toBeUndefined()
  })

  it('a command button while the button is held past the edge (main leaves copy-mode itself) stops the stepping and lets the selection go', async () => {
    open(lines(400))
    const unregister = registerTmuxWheelScroll('s-512', wheel)
    try {
      press(...rowEnd(5))
      moveTo(100, -40)
      vi.advanceTimersByTime(600)
      expect(keys.length).toBeGreaterThan(1)
      dropTmuxCopyModeBelief('s-512')
      const sent = keys.length
      vi.advanceTimersByTime(10_000)
      expect(keys.length).toBe(sent)
      expect(term.hasSelection()).toBe(false)
      letGo()
      expect(await copy()).toBeUndefined()
    } finally {
      unregister()
    }
  })

  it('a wheel notch after the drag moves tmux\'s view under the highlight: the selection goes, and the wheel still scrolls', async () => {
    open(lines(60))
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(800)
    letGo()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expect(term.hasSelection()).toBe(true)
    const before = keys.length
    const oy = tmux.oy
    wheel.handleWheel({ deltaY: 100, deltaMode: 0, ctrlKey: false } as WheelEvent)
    vi.advanceTimersByTime(500)
    expect(keys.length).toBeGreaterThan(before)
    expect(tmux.oy).toBeLessThan(oy)
    expect(term.hasSelection()).toBe(false)
    expect(await copy()).toBeUndefined()
  })

  it('a resize mid-drag stops the stepping and lets the selection go', async () => {
    open(lines(400))
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(600)
    expect(keys.length).toBeGreaterThan(1)
    term.resize(COLS, ROWS + 2)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS) // a step already out may still land
    const sent = keys.length
    vi.advanceTimersByTime(10_000)
    expect(keys.length).toBe(sent)
    letGo()
    expect(await copy()).toBeUndefined()
  })

  it('a change of the columns alone after the drag (tmux redraws the pane) lets the selection go', async () => {
    // Without the #422 line keeper, whose own re-select would let it go
    // first: the drag-select's resize guard alone.
    open(lines(60), { keep: false })
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(800)
    letGo()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expect(term.hasSelection()).toBe(true)
    term.resize(COLS - 4, ROWS)
    flush()
    expect(term.hasSelection()).toBe(false)
    expect(await copy()).toBeUndefined()
  })

  it('wired as TerminalView wires it, a change of the columns alone leaves at most xterm\'s own selection, and a copy takes exactly what it shows', async () => {
    open(lines(60))
    press(...rowEnd(5))
    moveTo(100, -40)
    vi.advanceTimersByTime(800)
    letGo()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    const stitched = handle.selectionText()
    expect(stitched.split('\n').length).toBeGreaterThan(ROWS)
    term.resize(COLS - 4, ROWS)
    flush()
    const shown = term.getSelection()
    expect(handle.selectionText()).toBe(shown)
    expect(await copy()).toBe(shown === '' ? undefined : shown)
  })

  describe('the watchdog: no key goes out on a timer once the drag has ended', () => {
    const start = (): void => {
      open(lines(400))
      press(...rowEnd(5))
      moveTo(100, -40)
      vi.advanceTimersByTime(600)
      expect(keys.length).toBeGreaterThan(1)
    }
    const quietAfter = (end: () => void): void => {
      end()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS)
      const sent = keys.length
      vi.advanceTimersByTime(10_000)
      expect(keys.length).toBe(sent)
    }
    it('the button let go', () => {
      start()
      quietAfter(() => letGo())
    })
    it('the window losing focus mid-drag', () => {
      start()
      quietAfter(() => window.dispatchEvent(new Event('blur')))
    })
    it('the app going hidden mid-drag', () => {
      start()
      const was = Object.getOwnPropertyDescriptor(document, 'visibilityState')
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      try {
        quietAfter(() => document.dispatchEvent(new Event('visibilitychange')))
      } finally {
        if (was) Object.defineProperty(document, 'visibilityState', was)
        else delete (document as unknown as Record<string, unknown>).visibilityState
      }
    })
    it('the PTY exiting (the wheel disarmed) mid-drag, which also drops the drag\'s selection', async () => {
      start()
      quietAfter(() => wheel.setEnabled(false))
      expect(term.hasSelection()).toBe(false)
      expect(await copy()).toBeUndefined()
    })
    it('the terminal disposed mid-drag', () => {
      start()
      quietAfter(() => handle.dispose())
    })
  })
})
