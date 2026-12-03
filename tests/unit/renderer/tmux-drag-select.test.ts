// tests/unit/renderer/tmux-drag-select.test.ts
//
// planning #512: a drag-select past the top or bottom edge of an SSH session
// wrapped in tmux. xterm sits on its alternate screen there (one screen, no
// scrollback), so its own drag-scroll had nothing to scroll and a copy held the
// visible rows only. The state machine (tmuxDragSelect.ts) drives tmux
// copy-mode through the REAL wheel controller and keeps a record of the lines
// it checked; these tests run it against a model of tmux's copy-mode that
// redraws the screen the way the diagnosis expects (the view moved by the lines
// asked for, the [n/m] position marker over the right end of row 0). That shape
// is what only a live host can confirm; the point here is that a redraw of ANY
// other shape stops the drag instead of being copied, and that what is
// highlighted when the drag ends is exactly what a copy takes.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  createTmuxDragSelect,
  edgeScrollAmount,
  pointerCell,
  keysForDrag,
  sliceRow,
  markerStart,
  readScreen,
  SETTLE_MS,
  STEP_TIMEOUT_MS,
  STEP_GAP_MS,
  type DragRow,
  type TmuxDragSelect,
} from '../../../src/renderer/components/terminal/tmuxDragSelect'
import { createTmuxWheelScroll, type TmuxWheelScroll } from '../../../src/renderer/components/terminal/tmuxWheelScroll'
import { TMUX_WHEEL_UP_KEY, TMUX_WHEEL_DOWN_KEY, TMUX_WHEEL_EXIT_KEY } from '../../../src/shared/tmux-wheel'

const COLS = 24
const ROWS = 8
/** Milliseconds from a key to tmux's redraw reaching xterm. */
const RTT = 30

/** A screen row of plain text (no wide characters). */
function rowOf(text: string, wrapped = false): DragRow {
  const t = text.slice(0, COLS)
  const cells = Array.from({ length: COLS }, (_, i) => (i < t.length ? t[i] : ' '))
  const end = t.replace(/\s+$/, '').length
  return { cells, end, wrapped, text: cells.slice(0, end).join('') }
}

/**
 * tmux as the drag sees it: a history of lines, the last ROWS of them the live
 * screen. Copy-mode shows the view `oy` lines up with `[oy/hist]` over the
 * right end of row 0; the keys do what the #85 bindings do (up-key: enter
 * copy-mode, then 3 lines up; down-key: 3 lines down, leaving copy-mode at the
 * bottom; leave-key: back to the live screen).
 */
class FakeTmux {
  inCopy = false
  oy = 0
  shown: DragRow[]
  /** Set by a test to answer the next key with something else. */
  override: ((key: string) => DragRow[] | null) | null = null
  constructor(public lines: string[], public rows = ROWS) {
    this.shown = this.render()
  }
  get hist(): number {
    return this.lines.length - this.rows
  }
  render(): DragRow[] {
    const out: DragRow[] = []
    for (let r = 0; r < this.rows; r++) {
      let text = this.lines[this.hist - this.oy + r] ?? ''
      if (this.inCopy && r === 0) {
        const m = `[${this.oy}/${this.hist}]`
        text = text.padEnd(COLS).slice(0, COLS - m.length) + m
      }
      out.push(rowOf(text))
    }
    return out
  }
  key(k: string): void {
    const other = this.override?.(k)
    if (other) {
      this.shown = other
      return
    }
    if (k === TMUX_WHEEL_UP_KEY) {
      if (!this.inCopy) this.inCopy = true
      else this.oy = Math.min(this.oy + 3, this.hist)
    } else if (k === TMUX_WHEEL_DOWN_KEY) {
      if (this.inCopy) {
        this.oy = Math.max(this.oy - 3, 0)
        if (this.oy === 0) this.inCopy = false
      }
    } else if (k === TMUX_WHEEL_EXIT_KEY) {
      this.inCopy = false
      this.oy = 0
    }
    this.shown = this.render()
  }
}

let tmux: FakeTmux
let wheel: TmuxWheelScroll
let drag: TmuxDragSelect
let keys: string[]
/** When each key in `keys` went out (fake time). */
let sentAt: number[]
let lit: Array<[number, number, number]>
/** What the drag told its host about the OS primary selection: the text a copy
 *  takes (the host's `taken`), or null where CCC let go of its selection. */
let primaryLog: Array<string | null>
/** Milliseconds from a key to its redraw reaching xterm, by its index in `keys`. */
let delayFor: (i: number, key: string) => number
/** What the terminal says about the pressed line: rows it moved, or null when gone. */
let anchorMoved: () => number | null

const lines = (n: number): string[] => Array.from({ length: n }, (_, i) => `line ${i}`)

/** The screen two columns narrower from now on; no line's text is cut by it
 *  (only tmux's marker on row 0, drawn over the right end). */
function narrowTmux(): void {
  const narrow = (shown: DragRow[]): DragRow[] =>
    shown.map((r) => {
      const cells = r.cells.slice(0, COLS - 2)
      const end = Math.min(r.end, COLS - 2)
      return { cells, end, wrapped: r.wrapped, text: cells.slice(0, end).join('') }
    })
  const render = tmux.render.bind(tmux)
  tmux.render = () => narrow(render())
  tmux.shown = narrow(tmux.shown)
}

function setup(content: string[], rows = ROWS): void {
  tmux = new FakeTmux(content, rows)
  keys = []
  sentAt = []
  lit = []
  primaryLog = []
  wheel = createTmuxWheelScroll((k) => {
    const i = keys.length
    keys.push(k)
    sentAt.push(Date.now())
    setTimeout(() => {
      tmux.key(k)
      drag.written()
    }, delayFor(i, k))
  })
  wheel.setEnabled(true)
  drag = createTmuxDragSelect({
    screen: () => tmux.shown,
    inCopyMode: () => wheel.inCopyMode(),
    busy: () => wheel.busy(),
    step: (d, k) => wheel.stepFromDrag(d, k),
    leave: () => {
      wheel.leaveFromDrag()
    },
    highlight: (c, r, l) => lit.push([c, r, l]),
    anchorMoved: () => anchorMoved(),
    taken: (text) => primaryLog.push(text),
    released: () => primaryLog.push(null),
    newline: '\n',
  })
}

/** The history line on screen row `row` of the live screen. */
const live = (row: number): number => tmux.hist + row

/** Lines a..b of the content, joined as a copy joins them. */
const span = (a: number, b: number): string => tmux.lines.slice(a, b + 1).join('\n')

/** The last highlight drawn, as xterm's select would take it: `length` cells
 *  from (col, row), running on across rows. */
const lastLit = (): [number, number, number] => lit[lit.length - 1]

/** The text the last highlight covers on the screen tmux shows now, row by
 *  row (no row in these tests wraps). '' when it covers nothing. */
function litText(): string {
  const h = lit[lit.length - 1]
  if (!h || h[2] === 0) return ''
  const cols = tmux.shown[0].cells.length
  const [col, row, length] = h
  const end = row * cols + col + length
  const out: string[] = []
  for (let r = row; r * cols < end; r++) out.push(sliceRow(tmux.shown[r], r === row ? col : 0, Math.min(cols, end - r * cols)))
  return out.join('\n')
}

/** Nothing held: no highlight, nothing for a copy to take. */
function expectLetGo(): void {
  expect(drag.owned()).toBe(false)
  expect(drag.text()).toBe('')
  expect(lastLit()).toEqual([0, 0, 0])
}

beforeEach(() => {
  vi.useFakeTimers()
  delayFor = () => RTT
  anchorMoved = () => 0
})

afterEach(() => {
  drag?.clear()
  vi.useRealTimers()
})

describe('the pieces that mirror xterm', () => {
  it('edgeScrollAmount is xterm\'s drag-scroll rule: 0 on the screen, signed and growing past either edge', () => {
    expect(edgeScrollAmount(0, 170)).toBe(0)
    expect(edgeScrollAmount(170, 170)).toBe(0)
    expect(edgeScrollAmount(-1, 170)).toBe(-1)
    expect(edgeScrollAmount(-40, 170)).toBe(-1 + Math.round((-40 / 50) * 14))
    expect(edgeScrollAmount(-500, 170)).toBe(-15)
    expect(edgeScrollAmount(171, 170)).toBe(1)
    expect(edgeScrollAmount(170 + 500, 170)).toBe(15)
  })

  it('pointerCell takes the nearest cell edge, as xterm\'s selection does, clamped to the screen', () => {
    // 9 x 17 cells, 30 x 10.
    expect(pointerCell(4, 8, 270, 170, 30, 10)).toEqual({ row: 0, col: 0 })
    expect(pointerCell(5, 8, 270, 170, 30, 10)).toEqual({ row: 0, col: 1 })
    expect(pointerCell(9 * 3 + 6, 17 * 4 + 1, 270, 170, 30, 10)).toEqual({ row: 4, col: 4 })
    expect(pointerCell(-50, -50, 270, 170, 30, 10)).toEqual({ row: 0, col: 0 })
    expect(pointerCell(999, 999, 270, 170, 30, 10)).toEqual({ row: 9, col: 30 })
  })

  it('keysForDrag goes faster farther past the edge, and never asks a small screen for more than it can compare', () => {
    expect(keysForDrag(-1, 40)).toBe(1)
    expect(keysForDrag(-8, 40)).toBe(2)
    expect(keysForDrag(15, 40)).toBe(3)
    expect(keysForDrag(-15, 8)).toBe(1)
  })

  it('sliceRow copies a part of a row the way xterm\'s translateToString(true, from, to) does', () => {
    const r: DragRow = { cells: ['a', '中', '', 'b', ' ', ' '], end: 4, wrapped: false, text: 'a中b' }
    expect(sliceRow(r, 0)).toBe('a中b')
    expect(sliceRow(r, 1, 3)).toBe('中')
    expect(sliceRow(r, 3)).toBe('b')
    expect(sliceRow(r, 5)).toBe('')
  })

  it('markerStart finds tmux\'s [n/m] position marker only where tmux draws it: right-aligned at the end of the row', () => {
    expect(markerStart(rowOf('line 3'.padEnd(COLS - 7) + '[12/340]'.slice(0, 7)))).toBe(-1) // cut short: no closing ]
    expect(markerStart(rowOf('line 3'.padEnd(COLS - 6) + '[3/40]'))).toBe(COLS - 6)
    expect(markerStart(rowOf('line 3'.padEnd(COLS - 5) + '[3/4]'))).toBe(COLS - 5)
    expect(markerStart(rowOf('[3/40] line 3'))).toBe(-1) // not at the end of the row
    expect(markerStart(rowOf('line 3'.padEnd(COLS - 5) + '[/40]'))).toBe(-1) // no digits before the /
    expect(markerStart(rowOf('line 3'.padEnd(COLS - 5) + '[3/x]'))).toBe(-1)
    expect(markerStart(rowOf('line 3'.padEnd(COLS - 4) + '[3/]'))).toBe(-1) // no digits after the /
    expect(markerStart(rowOf('line 3'.padEnd(COLS - 5) + '3/40]'))).toBe(-1) // no opening [
  })

  it('readScreen reads a buffer as xterm holds it: never-written cells as spaces, a wide character\'s right half as nothing', () => {
    const cell = (chars: string, width: number) => ({ getChars: () => chars, getWidth: () => width })
    const buffer = {
      viewportY: 0,
      getLine: (y: number) =>
        y === 0
          ? { isWrapped: false, getCell: (x: number) => [cell('a', 1), cell('中', 2), cell('', 0), cell('', 1), cell('b', 1), cell('', 1)][x] }
          : { isWrapped: true, getCell: () => cell('', 1) },
    }
    const [first, second] = readScreen(buffer, 2, 6)
    expect(first.cells).toEqual(['a', '中', '', ' ', 'b', ' '])
    expect(first.end).toBe(5)
    expect(first.text).toBe('a中 b')
    expect(second).toMatchObject({ end: 0, text: '', wrapped: true })
  })
})

describe('createTmuxDragSelect (planning #512)', () => {
  it('a drag past the top enters copy-mode with the entry key alone, then scrolls once the entry is checked', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    expect(keys).toEqual([TMUX_WHEEL_UP_KEY])
    expect(drag.owned()).toBe(false) // xterm still has the drag until the entry is checked
    vi.advanceTimersByTime(RTT + SETTLE_MS)
    expect(drag.owned()).toBe(true)
    vi.advanceTimersByTime(400)
    expect(keys.length).toBeGreaterThan(1)
    expect(keys.every((k) => k === TMUX_WHEEL_UP_KEY)).toBe(true)
  })

  it('copies every line the drag scrolled over, oldest first, down to the anchor -- and never the [n/m] marker', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(1000)
    // Back onto row 1 (row 0 carries the marker), and let a step still out land.
    drag.move({ row: 1, col: 0 }, 0)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    drag.release()
    vi.advanceTimersByTime(500)
    const text = drag.text()
    expect(text).not.toMatch(/\[\d+\/\d+\]/)
    // The view went up oy lines: from row 1 of that view down to the anchor,
    // which has gone off the bottom of the screen, every line, in order.
    expect(tmux.oy).toBeGreaterThan(6)
    expect(text).toBe(span(tmux.hist - tmux.oy + 1, live(5)))
    // What is highlighted is the part of the copy on screen: rows 1 to the end.
    expect(lastLit()).toEqual([0, 1, (ROWS - 1) * COLS])
    expect(litText()).toBe(text.split('\n').slice(0, ROWS - 1).join('\n'))
  })

  it('tells its host nothing is taken once the drag is taken over, and exactly what a copy takes once the selection has ended (the Linux primary selection)', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    // xterm still has the drag: whatever it wrote is its own.
    expect(primaryLog).toEqual([])
    vi.advanceTimersByTime(RTT + SETTLE_MS)
    expect(drag.owned()).toBe(true)
    // The takeover: xterm's own text (the rows from before the entry) is no longer the copy.
    expect(primaryLog).toEqual([''])
    vi.advanceTimersByTime(1000)
    drag.move({ row: 1, col: 0 }, 0)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    // Held: the selection follows the pointer, and nothing is reported before it is final.
    expect(primaryLog).toEqual([''])
    drag.release()
    vi.advanceTimersByTime(500)
    const text = drag.text()
    expect(text).toBe(span(tmux.hist - tmux.oy + 1, live(5)))
    expect(primaryLog[0]).toBe('')
    expect(primaryLog.length).toBeGreaterThan(1)
    expect(primaryLog.slice(1).every((x) => x === text)).toBe(true)
  })

  it('lets its host know when it lets go of a selection it held, once -- and says nothing when it held none (xterm\'s own drag is not its to take back)', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.clear()
    expect(primaryLog).toEqual([])
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(RTT + SETTLE_MS)
    expect(primaryLog).toEqual([''])
    drag.clear()
    expect(primaryLog).toEqual(['', null])
    drag.clear()
    expect(primaryLog).toEqual(['', null])
  })

  it('a new press while a selection is held lets it go, and tells its host', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(600)
    drag.release()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
    expect(drag.owned()).toBe(true)
    primaryLog = []
    drag.press({ row: 2, col: 0 })
    expect(primaryLog).toEqual([null])
  })

  it('the selection is what it was when the button went up: a step still out moves the view, not the selection', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(RTT + SETTLE_MS) // the entry checked: the first scroll goes out now
    expect(keys.length).toBe(2)
    drag.release() // before that scroll's redraw lands
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expect(tmux.oy).toBe(3)
    // Row 0 as it was before the marker, down to the anchor: the three lines
    // the late redraw brought in were never under the pointer.
    expect(drag.text()).toBe(span(live(0), live(5)))
    expect(keys.length).toBe(2)
  })

  it('reaches the top of the history, taking a short last step (tmux stops short there) when it alone fits', () => {
    setup(lines(ROWS + 10)) // 10 lines of history: 3 + 3 + 3 + 1
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(10_000)
    expect(tmux.oy).toBe(10)
    drag.release()
    vi.advanceTimersByTime(500)
    // Line 0, under the marker on row 0, is the one line a drag to the very top
    // cannot check: the copy starts at line 1, never at a guess of line 0.
    expect(drag.text()).toBe(span(1, live(5)))
  })

  it('stops sending at the top: once a step moves nothing, holding the button past the edge sends no more keys', () => {
    setup(lines(ROWS + 3))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS * 3)
    const sent = keys.length
    vi.advanceTimersByTime(10_000)
    expect(keys.length).toBe(sent)
  })

  it('a session with no history at all: the drag takes row 0 as it was before tmux drew its marker over it', () => {
    setup(lines(ROWS))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS * 2)
    drag.release()
    vi.advanceTimersByTime(500)
    expect(drag.text()).toBe(span(0, 5))
  })

  it('a redraw that does not fit (a full repaint of other text) stops the drag, and as the screen no longer shows the checked lines the selection goes: nothing highlighted, nothing copied', () => {
    setup(lines(60))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    // The entry and the first scroll go through; the second scroll's redraw is
    // something else entirely.
    let ups = 0
    tmux.override = (k) => (k === TMUX_WHEEL_UP_KEY && ++ups === 3 ? Array.from({ length: ROWS }, (_, i) => rowOf(`other ${i}`)) : null)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 1000)
    const sent = keys.length
    expect(sent).toBe(3)
    vi.advanceTimersByTime(10_000)
    expect(keys.length).toBe(sent)
    // A highlight left on 'other' while a copy took the checked lines would be
    // a copy that differs from what it shows.
    expectLetGo()
    drag.release()
    expectLetGo()
  })

  it('the same going down: wheel up, drag past the bottom, and the first step\'s redraw does not fit: nothing highlighted, nothing copied', () => {
    setup(lines(40))
    wheel.handleWheel({ deltaY: -200, deltaMode: 0, ctrlKey: false } as WheelEvent)
    vi.advanceTimersByTime(500)
    expect(tmux.oy).toBe(6)
    keys = []
    drag.press({ row: 3, col: 2 })
    tmux.override = (k) => (k === TMUX_WHEEL_DOWN_KEY ? Array.from({ length: ROWS }, (_, r) => rowOf(`other ${r}`)) : null)
    drag.move({ row: ROWS - 1, col: COLS }, 3)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 1000)
    expect(keys).toEqual([TMUX_WHEEL_DOWN_KEY])
    expectLetGo()
    drag.release()
    vi.advanceTimersByTime(10_000)
    expect(keys).toHaveLength(1)
    expectLetGo()
  })

  it('a redraw moved by MORE than was asked fits nothing and stops the drag; the screen shows other lines, so nothing is held', () => {
    setup(lines(60))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    let ups = 0
    tmux.override = (k) => {
      if (k !== TMUX_WHEEL_UP_KEY || ++ups !== 2) return null
      tmux.oy += 4
      return tmux.render()
    }
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 1000)
    expect(keys.length).toBe(2)
    vi.advanceTimersByTime(10_000)
    expect(keys.length).toBe(2)
    expectLetGo()
  })

  it('rows that are all blank are no evidence: a step that brings only blank rows is not taken, and the drag stops', () => {
    setup([...Array<string>(40).fill(''), ...lines(ROWS).map((l, i) => (i === 5 ? 'anchor' : ''))])
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS * 3)
    // The entry, and one scroll whose redraw matches the record only on blank
    // rows: no second scroll.
    expect(keys).toEqual([TMUX_WHEEL_UP_KEY, TMUX_WHEEL_UP_KEY])
    vi.advanceTimersByTime(10_000)
    expect(keys).toHaveLength(2)
    // The anchor has gone from the screen tmux shows: nothing guessed, nothing held.
    drag.release()
    expectLetGo()
  })

  it('a redraw two distances fit is not guessed: the drag stops, the lines seen only in place go, and the highlight shows exactly what is copied', () => {
    // Lines 3..13 repeat every 3 (x, y, z); 14..16 differ. The first scroll
    // fits only a move of 3; after the second, the screen fits both 0 and 3.
    const content = Array.from({ length: 17 }, (_, i) => (i <= 13 ? ['x', 'y', 'z'][i % 3] : `line ${i}`))
    setup(content)
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS * 3)
    // The entry, the first scroll, the second: no third.
    expect(keys).toEqual([TMUX_WHEEL_UP_KEY, TMUX_WHEEL_UP_KEY, TMUX_WHEEL_UP_KEY])
    vi.advanceTimersByTime(10_000)
    expect(keys).toHaveLength(3)
    // Lines 7 and 8 came in with the first scroll and were seen only in place:
    // left out. From line 9 (row 0 when the drag began) to the anchor.
    expect(drag.owned()).toBe(true)
    expect(drag.text()).toBe(content.slice(9, 15).join('\n'))
    // The part of it on screen (lines 9..13, on rows 3..7), and only that.
    expect(lastLit()).toEqual([0, 3, 5 * COLS])
    expect(litText()).toBe(content.slice(9, 14).join('\n'))
  })

  it('a view that moves on its own after a step was checked fails the next look, and the moved rows are never copied', () => {
    setup(lines(60))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(600)
    // Back inside the screen, still held: no more steps, every line checked.
    drag.move({ row: 3, col: 0 }, 0)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    const sent = keys.length
    expect(drag.text()).not.toBe('')
    // tmux's view moves 3 lines with no key asking for it.
    tmux.oy += 3
    tmux.shown = tmux.render()
    drag.written()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expect(keys.length).toBe(sent)
    expectLetGo()
  })

  it('a write that lands just before the button goes up is read before the selection is final: rows that no longer show what was checked are not held', () => {
    setup(lines(60))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(600)
    drag.move({ row: 3, col: 0 }, 0)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expect(drag.text()).not.toBe('')
    // The view moves 3 lines, and the button goes up before the drag has
    // looked at the screen again.
    tmux.oy += 3
    tmux.shown = tmux.render()
    drag.written()
    drag.release()
    expectLetGo()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expectLetGo()
  })

  describe('a selection that has ended is still looked at (it can end on the live screen, where claude redraws rows in place)', () => {
    /** Wheel up 6 lines, press row 3 (history line 29), drag past the bottom
     *  until tmux is back on the live screen: lines 32..39 are on screen and
     *  the anchor has gone off its top. Button still held past the bottom. */
    function dragDownToLiveScreen(): void {
      setup(lines(40))
      wheel.handleWheel({ deltaY: -200, deltaMode: 0, ctrlKey: false } as WheelEvent)
      vi.advanceTimersByTime(500)
      expect(tmux.oy).toBe(6)
      keys = []
      drag.press({ row: 3, col: 0 })
      drag.move({ row: ROWS - 1, col: COLS }, 3)
      vi.advanceTimersByTime(5000)
      expect(tmux.oy).toBe(0)
      expect(tmux.inCopy).toBe(false)
      expect(wheel.inCopyMode()).toBe(false)
    }
    /** Claude redraws screen row `row` of the live screen in place: no key, no scroll. */
    function redraw(row: number, text: string): void {
      tmux.lines[tmux.hist + row] = text
      tmux.shown = tmux.render()
      drag.written()
    }
    /** The highlight is the copy: the copy ends with exactly the rows the
     *  highlight covers. The highlight is read before a copy is asked for, so
     *  it is what the look alone drew. */
    function expectCopyIsHighlight(): void {
      expect(drag.owned()).toBe(true)
      const highlighted = litText()
      expect(highlighted).not.toBe('')
      expect(drag.text().endsWith(highlighted)).toBe(true)
    }

    it('claude redrawing a highlighted row in place after the button went up takes that row out of the highlight and the copy', () => {
      dragDownToLiveScreen()
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      expect(drag.owned()).toBe(true)
      expect(drag.text()).toBe(span(29, 39))
      expect(litText()).toBe(span(32, 39))
      redraw(ROWS - 1, 'spinner 2')
      vi.advanceTimersByTime(SETTLE_MS * 4)
      // The highlight first: only the look can have redrawn it.
      expect(litText()).toBe(span(32, 38))
      expectCopyIsHighlight()
      expect(drag.text()).toBe(span(29, 38))
      // The row it was redrawn from is nowhere; neither is the text it was redrawn to.
      expect(drag.text()).not.toContain('line 39')
      expect(drag.text()).not.toContain('spinner')
    })

    it('a row in the middle that is redrawn cuts the selection there, from the anchor outward', () => {
      dragDownToLiveScreen()
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      redraw(4, 'a reply drawn again')
      vi.advanceTimersByTime(SETTLE_MS * 4)
      // Lines 29..35 are still what was checked; line 36 (row 4) is not.
      expect(litText()).toBe(span(32, 35))
      expect(drag.text()).toBe(span(29, 35))
    })

    it('each look that changes what a copy takes tells its host the new text, and a look that leaves nothing tells it the selection is gone', () => {
      dragDownToLiveScreen()
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      expect(primaryLog[0]).toBe('')
      expect(primaryLog[primaryLog.length - 1]).toBe(span(29, 39))
      redraw(ROWS - 1, 'spinner 2')
      vi.advanceTimersByTime(SETTLE_MS * 4)
      // The look cut the row: the host is told what the copy takes now, not what it took.
      expect(primaryLog[primaryLog.length - 1]).toBe(span(29, 38))
      expect(primaryLog[primaryLog.length - 1]).toBe(drag.text())
      expect(primaryLog).not.toContain(null)
      // A line feed at the bottom moves every row: nothing is left to show.
      tmux.lines.push('new output')
      tmux.shown = tmux.render()
      drag.written()
      vi.advanceTimersByTime(SETTLE_MS * 4)
      expectLetGo()
      expect(primaryLog[primaryLog.length - 1]).toBeNull()
      expect(primaryLog.filter((x) => x === null)).toHaveLength(1)
    })

    it('output that scrolls the live screen after the drag ended leaves no row showing what was checked: the selection goes', () => {
      dragDownToLiveScreen()
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      expect(drag.text()).toBe(span(29, 39))
      // A line feed at the bottom: every row moves up one.
      tmux.lines.push('new output')
      tmux.shown = tmux.render()
      drag.written()
      vi.advanceTimersByTime(SETTLE_MS * 4)
      expectLetGo()
    })

    it('the same when a failed check ended the drag while the button was still held on the live screen', () => {
      setup(lines(40))
      // Copy-mode 9 lines up; press row 5 (history line 28) and drag past the
      // bottom, three lines a step, back to the live screen. The anchor was
      // seen moved by the first step, the last step's lines only in place.
      wheel.handleWheel({ deltaY: -300, deltaMode: 0, ctrlKey: false } as WheelEvent)
      vi.advanceTimersByTime(500)
      expect(tmux.oy).toBe(9)
      drag.press({ row: 5, col: 0 })
      drag.move({ row: ROWS - 1, col: COLS }, 3)
      vi.advanceTimersByTime(5000)
      expect(tmux.oy).toBe(0)
      expect(wheel.inCopyMode()).toBe(false)
      expect(drag.text()).toBe(span(28, 39))
      // A row redrawn under a checked line fails the check: the drag stops,
      // and the lines the last step brought in (rows 5 to 7) go with the row.
      redraw(ROWS - 1, 'spinner 2')
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      expect(litText()).toBe(span(32, 36))
      expect(drag.text()).toBe(span(28, 36))
      // The button goes up. A later redraw of another row is looked at all the same.
      drag.release()
      redraw(3, 'spinner 3')
      vi.advanceTimersByTime(SETTLE_MS * 4)
      expect(litText()).toBe(span(32, 34))
      expectCopyIsHighlight()
      expect(drag.text()).toBe(span(28, 34))
      // Looking again at a screen that now holds still does not take the row back:
      // a drag that a check ended only ever loses rows (nothing is tracked any more).
      for (let i = 0; i < 4; i++) {
        drag.written()
        vi.advanceTimersByTime(SETTLE_MS * 4)
      }
      expect(litText()).toBe(span(32, 34))
      expect(drag.text()).toBe(span(28, 34))
    })

    it('a copy taken the moment after a redraw, before the look is due, never takes the row it redrew', () => {
      dragDownToLiveScreen()
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      redraw(ROWS - 1, 'spinner 2')
      // No time has passed: the look after a quiet screen is not due yet.
      expect(drag.text()).toBe(span(29, 38))
      expect(litText()).toBe(span(32, 38))
    })

    it('a view that holds still (copy-mode) is left whole by writes that change none of its rows', () => {
      setup(lines(40))
      drag.press({ row: 5, col: COLS })
      drag.move({ row: 0, col: 0 }, -3)
      vi.advanceTimersByTime(10_000)
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      expect(tmux.inCopy).toBe(true)
      const text = drag.text()
      const shown = lastLit()
      expect(text).toBe(span(1, live(5)))
      // tmux redraws something else (its status line): every row is as it was.
      drag.written()
      vi.advanceTimersByTime(SETTLE_MS * 4)
      expect(drag.owned()).toBe(true)
      expect(drag.text()).toBe(text)
      expect(lastLit()).toEqual(shown)
      // On screen: lines 1..7 (the view is at the top of the history; the anchor is off its bottom).
      expect(litText()).toBe(span(1, ROWS - 1))
      // A copy that finds nothing written since the look reads nothing and draws nothing.
      const drawn = lit.length
      expect(drag.text()).toBe(text)
      expect(drag.text()).toBe(text)
      expect(lit.length).toBe(drawn)
    })

    it('a row that was redrawn does not come back when its text does: the record only ever shrinks', () => {
      dragDownToLiveScreen()
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      const original = tmux.lines[tmux.hist + ROWS - 1]
      redraw(ROWS - 1, 'spinner 2')
      vi.advanceTimersByTime(SETTLE_MS * 4)
      expect(litText()).toBe(span(32, 38))
      redraw(ROWS - 1, original)
      vi.advanceTimersByTime(SETTLE_MS * 4)
      expect(litText()).toBe(span(32, 38))
      expect(drag.text()).toBe(span(29, 38))
    })

    it('the look sends no key and leaves no timer behind', () => {
      dragDownToLiveScreen()
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      const sent = keys.length
      redraw(ROWS - 1, 'spinner 2')
      vi.advanceTimersByTime(SETTLE_MS * 4)
      expect(litText()).toBe(span(32, 38))
      expect(drag.text()).toBe(span(29, 38))
      expect(vi.getTimerCount()).toBe(0)
      vi.advanceTimersByTime(60_000)
      expect(keys.length).toBe(sent)
    })

    it('a redraw in pieces is read once it has gone quiet: a row erased and written again as it was stays in the selection', () => {
      dragDownToLiveScreen()
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      const last = ROWS - 1
      const original = tmux.lines[tmux.hist + last]
      // Erased, half written 50 ms later, whole 50 ms after that: no pause of SETTLE_MS between pieces.
      redraw(last, '')
      vi.advanceTimersByTime(50)
      redraw(last, original.slice(0, 3))
      vi.advanceTimersByTime(50)
      redraw(last, original)
      vi.advanceTimersByTime(SETTLE_MS * 4)
      expect(litText()).toBe(span(32, 39))
      expect(drag.text()).toBe(span(29, 39))
    })

    it('under steady output the screen is still looked at, at least every MAX_WAIT_MS', () => {
      dragDownToLiveScreen()
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      // The last row redrawn every 20 ms, never quiet for SETTLE_MS.
      for (let i = 0; i < 40; i++) {
        redraw(ROWS - 1, `spinner ${i}`)
        vi.advanceTimersByTime(20)
      }
      // 800 ms of steady output: far past MAX_WAIT_MS, so the row has been looked at and dropped.
      expect(litText()).toBe(span(32, 38))
      expect(drag.text()).toBe(span(29, 38))
    })
  })

  describe('a copy checks the screen as it is now, in every phase (a write the look has not read yet must not put a stale row in it)', () => {
    /** The screen's rows as text. */
    const screenTexts = (): string[] => tmux.shown.map((r) => r.text)

    /** Wheel up 6 lines, press row 3 (history line 29), drag past the bottom
     *  until tmux is back on the live screen. Button still held past the bottom. */
    function heldOnTheLiveScreen(): string[] {
      setup(lines(40))
      wheel.handleWheel({ deltaY: -200, deltaMode: 0, ctrlKey: false } as WheelEvent)
      vi.advanceTimersByTime(500)
      drag.press({ row: 3, col: 0 })
      drag.move({ row: ROWS - 1, col: COLS }, 3)
      vi.advanceTimersByTime(5000)
      expect(tmux.inCopy).toBe(false)
      return screenTexts()
    }
    /** Drag past the top of a long history: tmux scrolls, the button is held past the edge. */
    function steppingUp(): string[] {
      setup(lines(200))
      drag.press({ row: 5, col: COLS })
      drag.move({ row: 0, col: 0 }, -3)
      vi.advanceTimersByTime(700)
      // On to a moment the record is in step with the screen: a step's redraw
      // is on screen only for the length of a look.
      for (let i = 0; i < 500 && drag.text().split('\n').length < 3; i++) vi.advanceTimersByTime(1)
      return screenTexts()
    }
    /** The step that was just accepted has not had its second look: let go now. */
    function releasedBeforeSettled(): string[] {
      steppingUp()
      const drawn = lit.length
      for (let i = 0; i < 2000 && lit.length < drawn + 2; i++) vi.advanceTimersByTime(1)
      drag.release()
      // A look is still due: the selection is not final yet.
      expect(vi.getTimerCount()).toBeGreaterThan(0)
      return screenTexts()
    }
    /** A step of 3 keys is out; the first key's redraw is on screen and has been
     *  read (nothing written is unread), the other two are still on their way.
     *  The record is the one from before the step. */
    function aStepReadButNotAccepted(): { base: string[]; before: string } {
      delayFor = (i) => (i >= 1 && (i - 1) % 3 !== 0 ? RTT + 100 : RTT)
      setup(lines(120), 16)
      drag.press({ row: 12, col: COLS })
      drag.move({ row: 0, col: 0 }, -14)
      // The step's first key is out and nothing of it has landed: the screen is
      // still the one the record was made from.
      for (let i = 0; i < 5000 && keys.length < 2; i++) vi.advanceTimersByTime(1)
      expect(keys.length).toBeGreaterThanOrEqual(2)
      const inSync = screenTexts()
      const copyThen = drag.text()
      // Its redraw lands and is read (the tick after SETTLE_MS of quiet); the
      // step's other keys are drawn 100 ms later still.
      const oy = tmux.oy
      for (let i = 0; i < 500 && tmux.oy === oy; i++) vi.advanceTimersByTime(1)
      vi.advanceTimersByTime(SETTLE_MS + 5)
      expect(tmux.oy).toBe(oy + 3)
      return { base: inSync, before: copyThen }
    }
    function settledInCopyMode(): string[] {
      setup(lines(40))
      drag.press({ row: 5, col: COLS })
      drag.move({ row: 0, col: 0 }, -3)
      vi.advanceTimersByTime(10_000)
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      expect(tmux.inCopy).toBe(true)
      return screenTexts()
    }
    function settledOnTheLiveScreen(): string[] {
      heldOnTheLiveScreen()
      drag.release()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      return screenTexts()
    }
    /** A failed check ended the drag with the button still held on the live screen. */
    function frozenOnTheLiveScreen(): string[] {
      setup(lines(40))
      wheel.handleWheel({ deltaY: -300, deltaMode: 0, ctrlKey: false } as WheelEvent)
      vi.advanceTimersByTime(500)
      drag.press({ row: 5, col: 0 })
      drag.move({ row: ROWS - 1, col: COLS }, 3)
      vi.advanceTimersByTime(5000)
      tmux.lines[tmux.lines.length - 1] = 'spinner 2'
      tmux.shown = tmux.render()
      drag.written()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
      expect(drag.dragging()).toBe(true)
      return screenTexts()
    }

    interface Phase {
      name: string
      /** CCC holds a selection (otherwise xterm's own is what a copy takes, and this one is no part of it). */
      owned: boolean
      /** Which end of the on-screen part of the copy is the one farthest from the anchor. */
      far?: 'top' | 'bottom'
      /** Get there. The screen as it was while the record was in step with it,
       *  and the copy then (a copy asked for now when that is omitted). */
      start: () => string[] | { base: string[]; before: string }
    }
    const PHASES: Phase[] = [
      { name: 'idle (nothing pressed)', owned: false, start: () => (setup(lines(40)), screenTexts()) },
      {
        name: 'pressed (xterm\'s own drag)',
        owned: false,
        start: () => {
          setup(lines(40))
          drag.press({ row: 5, col: COLS })
          drag.move({ row: 3, col: 0 }, 0)
          return screenTexts()
        },
      },
      {
        name: 'entering (the entry key is out, xterm still drags)',
        owned: false,
        start: () => {
          setup(lines(40))
          drag.press({ row: 5, col: COLS })
          drag.move({ row: 0, col: 0 }, -3)
          expect(keys).toEqual([TMUX_WHEEL_UP_KEY])
          return screenTexts()
        },
      },
      { name: 'owned, held past the top edge, stepping', owned: true, far: 'top', start: steppingUp },
      {
        name: 'owned, held, the pointer back inside the screen',
        owned: true,
        far: 'top',
        start: () => {
          steppingUp()
          drag.move({ row: 3, col: 0 }, 0)
          vi.advanceTimersByTime(STEP_TIMEOUT_MS)
          return screenTexts()
        },
      },
      { name: 'owned, held on the live screen after a down-drag', owned: true, far: 'bottom', start: heldOnTheLiveScreen },
      { name: 'owned, released before the selection settled', owned: true, far: 'top', start: releasedBeforeSettled },
      { name: 'owned, a step read but not yet accepted', owned: true, start: aStepReadButNotAccepted },
      { name: 'settled in copy-mode', owned: true, far: 'top', start: settledInCopyMode },
      { name: 'settled on the live screen', owned: true, far: 'bottom', start: settledOnTheLiveScreen },
      { name: 'frozen (a check failed, button held)', owned: true, far: 'bottom', start: frozenOnTheLiveScreen },
    ]

    /** Set the text of screen row `row` of what tmux shows now. */
    const setRow = (row: number, text: string): void => {
      tmux.lines[tmux.hist - tmux.oy + row] = text
    }
    interface Redraw {
      name: string
      /** The writes, each followed by a copy; `row` is the row of the copy farthest from the anchor. */
      pieces: (row: number) => Array<() => void>
      /** Only that one row is redrawn: the copy loses exactly the line on it, and what it keeps is unchanged. */
      oneRow: boolean
    }
    const REDRAWS: Redraw[] = [
      { name: 'a row redrawn in place', pieces: (row) => [() => setRow(row, 'redrawn row')], oneRow: true },
      { name: 'a line feed that scrolls the screen', pieces: () => [() => tmux.lines.push('new output')], oneRow: false },
      {
        name: 'a full repaint of other text',
        pieces: () => [
          () => {
            tmux.lines = tmux.lines.map((_, i) => `other ${i}`)
          },
        ],
        oneRow: false,
      },
      {
        name: 'a partial redraw in pieces',
        pieces: (row) => [() => setRow(row, ''), () => setRow(row, 'redr'), () => setRow(row, 'redrawn row')],
        oneRow: true,
      },
    ]

    /** The copy as lines, '' being none. */
    const asLines = (copy: string): string[] => (copy === '' ? [] : copy.split('\n'))

    const CASES = PHASES.flatMap((phase) => REDRAWS.map((redraw) => ({ phase, redraw })))

    it.each(CASES.map((c) => [`${c.phase.name} / ${c.redraw.name}`, c] as const))('%s: a copy taken at once after the write holds no line whose row shows other text, and is never longer than before', (_name, { phase, redraw }) => {
      const got = phase.start()
      const base = Array.isArray(got) ? got : got.base
      const before = asLines(Array.isArray(got) ? drag.text() : got.before)
      expect(drag.owned()).toBe(phase.owned)
      if (!phase.owned) expect(before).toEqual([])
      else expect(before.length).toBeGreaterThan(1)
      // The row farthest from the anchor among those the copy holds on screen.
      const held = base.flatMap((t, r) => (t !== '' && before.includes(t) ? [r] : []))
      const row = phase.far === 'top' ? Math.min(...held) : phase.far === 'bottom' ? Math.max(...held) : 4
      const oneRow = redraw.oneRow && phase.far !== undefined
      const lineGone = base[row]
      for (const piece of redraw.pieces(row)) {
        piece()
        tmux.shown = tmux.render()
        drag.written()
        const now = screenTexts()
        const copy = asLines(drag.text())
        // Never a line the screen no longer shows on the row it was checked on.
        for (const line of copy) {
          const was = base.indexOf(line)
          if (was >= 0) expect(now[was], `row ${was} was "${line}"`).toBe(line)
        }
        // Only ever shorter: a run of the lines it held before.
        const joined = `\n${before.join('\n')}\n`
        if (copy.length > 0) expect(joined.includes(`\n${copy.join('\n')}\n`)).toBe(true)
        if (!phase.owned) expect(copy).toEqual([])
        // One row redrawn: that line is out, every other line is kept.
        if (phase.owned && oneRow) {
          expect(copy).not.toContain(lineGone)
          expect(copy).not.toContain('redrawn row')
          expect(copy).toEqual(phase.far === 'top' ? before.slice(1) : before.slice(0, -1))
        }
      }
    })

    it('the button still held on the live screen: a row redrawn in place and a copy at once take neither the old text nor the new, and the copy draws nothing', () => {
      heldOnTheLiveScreen()
      expect(drag.dragging()).toBe(true)
      expect(drag.text()).toBe(span(29, 39))
      setRow(ROWS - 1, 'spinner 2')
      tmux.shown = tmux.render()
      drag.written()
      const drawn = lit.length
      // The look is not due (a copy is asked for the moment after the write).
      expect(drag.text()).toBe(span(29, 38))
      expect(drag.text()).not.toContain('line 39')
      expect(drag.text()).not.toContain('spinner')
      // Read only: the record and the highlight are the look's to change.
      expect(lit.length).toBe(drawn)
    })

    it('released before the selection settled: a row redrawn in place and a copy at once take neither the old text nor the new', () => {
      const base = releasedBeforeSettled()
      expect(drag.dragging()).toBe(false)
      const before = drag.text().split('\n')
      expect(before.length).toBeGreaterThan(2)
      // The row of the copy farthest from the anchor: the highest on screen.
      const row = Math.min(...base.flatMap((t, r) => (t !== '' && before.includes(t) ? [r] : [])))
      const old = base[row]
      setRow(row, 'redrawn row')
      tmux.shown = tmux.render()
      drag.written()
      const drawn = lit.length
      expect(drag.text().split('\n')).toEqual(before.slice(1))
      expect(drag.text()).not.toContain(old)
      expect(drag.text()).not.toContain('redrawn row')
      expect(lit.length).toBe(drawn)
    })

    it('a step whose redraw was read but not accepted has moved the screen past the record: a copy, with nothing unread, is empty, not the record', () => {
      const { before } = aStepReadButNotAccepted()
      // In step with the screen one moment earlier: a copy was there to take.
      expect(before).not.toBe('')
      expect(drag.owned()).toBe(true)
      expect(drag.text()).toBe('')
      // Once the step's other keys have landed and it is accepted, there is a copy again.
      for (let i = 0; i < STEP_TIMEOUT_MS && drag.text() === ''; i++) vi.advanceTimersByTime(1)
      expect(drag.text()).not.toBe('')
    })

    it('a screen that has changed size: a copy at once is empty, every row still showing its line (the record is laid out for the old width)', () => {
      heldOnTheLiveScreen()
      expect(drag.text()).toBe(span(29, 39))
      narrowTmux()
      drag.written()
      expect(drag.text()).toBe('')
    })

    it('a copy none of whose lines is on the screen any more is empty, not the lines that scrolled off above it', () => {
      heldOnTheLiveScreen()
      expect(drag.text()).toBe(span(29, 39))
      // Every row of the screen shows other text: what is left of the copy is
      // lines 29..31, which have gone off the top and are shown nowhere.
      tmux.lines = tmux.lines.map((_, i) => (i < tmux.hist ? tmux.lines[i] : `other ${i}`))
      tmux.shown = tmux.render()
      drag.written()
      expect(drag.text()).toBe('')
    })

    it('a copy only reads: a row drawn as it was before any look has read the screen is taken by the next copy again (nothing was dropped from the record)', () => {
      heldOnTheLiveScreen()
      const original = tmux.lines[tmux.lines.length - 1]
      setRow(ROWS - 1, 'spinner 2')
      tmux.shown = tmux.render()
      drag.written()
      expect(drag.text()).toBe(span(29, 38))
      // Drawn as it was before anything looked: nothing differs on screen now.
      setRow(ROWS - 1, original)
      tmux.shown = tmux.render()
      drag.written()
      expect(drag.text()).toBe(span(29, 39))
    })
  })

  describe('row 0 while tmux is in copy-mode: what its marker leaves uncovered is checked, and the rest cannot be', () => {
    /** No history at all: the drag takes row 0 as it was before the marker, and holds it. */
    function heldWithRow0(): void {
      setup(lines(ROWS))
      drag.press({ row: 5, col: COLS })
      drag.move({ row: 0, col: 0 }, -3)
      vi.advanceTimersByTime(STEP_TIMEOUT_MS * 2)
      drag.release()
      vi.advanceTimersByTime(500)
      expect(drag.text()).toBe(span(0, 5))
    }
    it('row 0 redrawn left of the marker: the line recorded there leaves the copy at once', () => {
      heldWithRow0()
      tmux.lines[0] = 'LINE 0'
      tmux.shown = tmux.render()
      drag.written()
      expect(drag.text()).toBe(span(1, 5))
      // The look the copy ran drew the highlight over what is left, row 0 out.
      expect(litText()).toBe(span(1, 5))
    })
    it('row 0 redrawn without any marker while the wheel still says copy-mode: it cannot be checked, so it is not taken', () => {
      heldWithRow0()
      tmux.shown = tmux.shown.map((r, i) => (i === 0 ? rowOf('line 0') : r))
      drag.written()
      expect(drag.text()).toBe(span(1, 5))
      expect(litText()).toBe(span(1, 5))
    })
    it('row 0 with its marker and the same text left of it (the marker\'s own numbers change) is still taken', () => {
      heldWithRow0()
      // History grows by a line the view does not show: only the marker's digits change.
      tmux.shown = tmux.shown.map((r, i) => (i === 0 ? rowOf('line 0'.padEnd(COLS - 8) + '[0/1234]') : r))
      drag.written()
      expect(drag.text()).toBe(span(0, 5))
    })
  })

  it('a screen that changes size mid-drag stops the drag and lets the selection go (tmux redraws the whole pane)', () => {
    setup(lines(60))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(400)
    expect(keys.length).toBeGreaterThan(1)
    narrowTmux()
    drag.written()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS * 2)
    const sent = keys.length
    vi.advanceTimersByTime(10_000)
    expect(keys.length).toBe(sent)
    expectLetGo()
  })

  it('a screen that changes size with nothing in flight, every row still showing its line, lets the selection go too: the record is laid out for the old width', () => {
    setup(lines(60))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(400)
    drag.move({ row: 3, col: 0 }, 0)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expect(drag.text()).not.toBe('')
    const sent = keys.length
    narrowTmux()
    drag.written()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expect(keys.length).toBe(sent)
    expectLetGo()
  })

  it('a copy taken before the anchor line has had its second look is empty, never the line read once', () => {
    setup(lines(40))
    wheel.handleWheel({ deltaY: -300, deltaMode: 0, ctrlKey: false } as WheelEvent)
    vi.advanceTimersByTime(500)
    const anchor = tmux.lines[tmux.hist - tmux.oy + 5]
    drag.press({ row: 5, col: COLS })
    // Already in copy-mode: the drag is taken over at once, on one look.
    drag.move({ row: 0, col: 0 }, -3)
    expect(drag.owned()).toBe(true)
    expect(drag.text()).toBe('')
    vi.advanceTimersByTime(SETTLE_MS)
    expect(drag.text().split('\n')).toContain(anchor)
  })

  it('steps start at least STEP_GAP_MS apart, even when a step brings back only lines already checked', () => {
    setup(lines(60))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(2000)
    const ups = keys.length
    expect(ups).toBeGreaterThan(4)
    // Past the bottom: each step down brings back lines already checked, so
    // nothing but the gap holds the next step back.
    drag.move({ row: ROWS - 1, col: COLS }, 3)
    vi.advanceTimersByTime(1000)
    const downs = sentAt.slice(ups)
    expect(keys.slice(ups).every((k) => k === TMUX_WHEEL_DOWN_KEY)).toBe(true)
    expect(downs.length).toBeGreaterThan(2)
    for (let i = 1; i < downs.length; i++) expect(downs[i] - downs[i - 1]).toBeGreaterThanOrEqual(STEP_GAP_MS)
  })

  it('a step of several keys waits for its last key\'s redraw: redraws that lag 100 ms neither stop the drag short nor change what is copied', () => {
    // 16 rows: far past the edge a step is 3 keys, and every key after a
    // step's first is redrawn 100 ms late.
    delayFor = (i) => (i >= 1 && (i - 1) % 3 !== 0 ? RTT + 100 : RTT)
    setup(lines(120), 16)
    drag.press({ row: 12, col: COLS })
    drag.move({ row: 0, col: 0 }, -14)
    vi.advanceTimersByTime(30_000)
    expect(tmux.oy).toBe(tmux.hist)
    drag.release()
    vi.advanceTimersByTime(500)
    // Every line from line 1 (line 0 sits under the marker at the very top) to the anchor.
    expect(drag.text()).toBe(span(1, live(12)))
  })

  it('a step\'s first key alone on screen is not taken for the whole step: a second key redrawn 50 ms late and a third 100 ms late still reach the top', () => {
    // The first key's shift sits on screen alone while the drag looks again;
    // taking it as the whole step leaves the later keys' shifts to land with
    // no step out, which reads as the view moving on its own.
    delayFor = (i) => (i < 1 ? RTT : RTT + [0, 50, 100][(i - 1) % 3])
    setup(lines(120), 16)
    drag.press({ row: 12, col: COLS })
    drag.move({ row: 0, col: 0 }, -14)
    vi.advanceTimersByTime(30_000)
    expect(tmux.oy).toBe(tmux.hist)
    drag.release()
    vi.advanceTimersByTime(500)
    expect(drag.text()).toBe(span(1, live(12)))
  })

  it('row 0 is taken from before the entry only when the part the marker leaves uncovered still shows it', () => {
    setup(lines(ROWS)) // no history: the drag can only enter copy-mode
    tmux.override = (k) => {
      if (k !== TMUX_WHEEL_UP_KEY || tmux.inCopy) return null
      // Row 0 is redrawn in place as the entry lands; the rows under it hold still.
      tmux.lines[0] = 'LINE 0'
      tmux.inCopy = true
      return tmux.render()
    }
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS * 2)
    drag.release()
    vi.advanceTimersByTime(500)
    expect(drag.owned()).toBe(true)
    // Neither the old row 0 nor the new one: each was seen once.
    expect(drag.text()).toBe(span(1, 5))
  })

  it('the look the drag starts from waits for the screen to go quiet: a row 0 read mid-redraw is never what a copy takes', () => {
    const full = 'abcdefghijklmnopqrstuvwx' // the whole row: the marker will cover its right end
    setup([full, ...lines(ROWS).slice(1)])
    // Row 0 is still being drawn as the pointer reaches the edge; its right
    // end, under where the marker goes, lands 10 ms later.
    const done = tmux.shown
    tmux.shown = [rowOf(full.slice(0, 20)), ...done.slice(1)]
    drag.written()
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(10)
    tmux.shown = done
    drag.written()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS * 2)
    drag.release()
    vi.advanceTimersByTime(500)
    expect(drag.text()).toBe(span(0, 5))
  })

  it('output that scrolled the pressed line before the pointer reached the edge moves the anchor with it', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    const pressedLine = tmux.lines[live(5)]
    // Two lines of output scroll the screen up two rows before the edge is reached.
    tmux.lines.push('out a', 'out b')
    tmux.shown = tmux.render()
    drag.written()
    anchorMoved = () => -2
    vi.advanceTimersByTime(SETTLE_MS)
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(1000)
    drag.move({ row: 1, col: 0 }, 0)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    drag.release()
    vi.advanceTimersByTime(500)
    expect(drag.text()).toBe(span(tmux.hist - tmux.oy + 1, tmux.lines.indexOf(pressedLine)))
  })

  it('a pressed line that output scrolled off the screen leaves the drag to xterm: nothing sent, nothing taken over', () => {
    setup(lines(40))
    drag.press({ row: 1, col: COLS })
    anchorMoved = () => null
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(5000)
    expect(keys).toEqual([])
    expect(drag.owned()).toBe(false)
  })

  it('leaves the drag to xterm when the screen moved under the entry (output scrolled it): no takeover, tmux sent back, no more keys', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    tmux.override = (k) => {
      if (k !== TMUX_WHEEL_UP_KEY) return null
      // Output arrived between the press and copy-mode: everything moved up 2.
      tmux.lines.push('new a', 'new b')
      tmux.inCopy = true
      return tmux.render()
    }
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(RTT + SETTLE_MS + 50)
    expect(drag.owned()).toBe(false)
    expect(drag.dragging()).toBe(false)
    // Back to the live screen, so tmux's marker is not left on row 0 for
    // xterm's own selection to copy.
    expect(keys).toEqual([TMUX_WHEEL_UP_KEY, TMUX_WHEEL_EXIT_KEY])
    expect(wheel.inCopyMode()).toBe(false)
    vi.advanceTimersByTime(10_000)
    expect(tmux.inCopy).toBe(false)
    expect(keys).toEqual([TMUX_WHEEL_UP_KEY, TMUX_WHEEL_EXIT_KEY])
    expect(drag.text()).toBe('')
  })

  it('an entry that shows no marker while a row under the selection changed waits for the timeout, then is given up the same way', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    tmux.override = (k) => {
      if (k !== TMUX_WHEEL_UP_KEY) return null
      // Row 3 redrawn (a spinner, say); row 0 untouched: no marker yet.
      tmux.lines[live(3)] = 'working'
      return tmux.render()
    }
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS - 100)
    expect(keys).toEqual([TMUX_WHEEL_UP_KEY])
    vi.advanceTimersByTime(300)
    expect(keys).toEqual([TMUX_WHEEL_UP_KEY, TMUX_WHEEL_EXIT_KEY])
    vi.advanceTimersByTime(10_000)
    expect(keys).toHaveLength(2)
  })

  it('copies a line only once it has been seen twice: a step\'s new rows are left out until they have held still', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(RTT + SETTLE_MS) // the entry, checked: owned, the first scroll goes out
    expect(keys.length).toBe(2)
    // Held, back on row 1: the focus follows row 1 into the view the scroll brings.
    drag.move({ row: 1, col: 0 }, 0)
    vi.advanceTimersByTime(RTT + SETTLE_MS) // the scroll's redraw, accepted
    // Accepted but not yet seen twice: the two new lines are not in the copy.
    expect(drag.text()).toBe(span(live(0), live(5)))
    vi.advanceTimersByTime(SETTLE_MS)
    expect(drag.text()).toBe(span(live(0) - 2, live(5)))
  })

  it('a redraw read half-drawn is corrected before it is trusted: the copy has the rows as they finally are', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    let ups = 0
    tmux.override = (k) => {
      if (k !== TMUX_WHEEL_UP_KEY || ++ups !== 2) return null
      // The scroll lands in two pieces: the rows moved down with the new ones
      // blank, then (a little later) the new rows drawn.
      tmux.oy += 3
      const final = tmux.render()
      setTimeout(() => {
        tmux.shown = final
        drag.written()
      }, 2 * SETTLE_MS)
      return final.map((r, i) => (i >= 1 && i <= 2 ? rowOf('') : r))
    }
    vi.advanceTimersByTime(2000)
    drag.release()
    // The last step stops short at the top of the history, so it is accepted
    // only once its wait has run out; a copy taken before that is empty (the
    // screen has moved past the record), never a stale one.
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
    const got = drag.text().split('\n')
    expect(got.length).toBeGreaterThan(ROWS)
    expect(got.every((l) => /^line \d+$/.test(l))).toBe(true)
  })

  it('a piece of a redraw that lands only after its rows were checked in place fails the next step, and nothing it touched is copied', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    let ups = 0
    tmux.override = (k) => {
      if (k !== TMUX_WHEEL_UP_KEY) return null
      ups++
      if (ups === 3) {
        // The second scroll shows its two new rows blank, and they stay blank
        // long enough to be seen twice.
        tmux.oy += 3
        return tmux.render().map((r, i) => (i >= 1 && i <= 2 ? rowOf('') : r))
      }
      // The third scroll's redraw shows them as they really were.
      return null
    }
    vi.advanceTimersByTime(STEP_TIMEOUT_MS * 3)
    vi.advanceTimersByTime(10_000)
    expect(ups).toBe(4) // stopped at the third scroll
    drag.release()
    // The screen now shows the rows as they really were, where the record had
    // them blank: not one row on screen shows what was checked, and the
    // anchor is off the bottom. Nothing highlighted, nothing copied.
    expectLetGo()
  })

  it('after a drag up, a drag back past the bottom steps down again and the copy runs from the anchor to the new bottom', () => {
    setup(lines(40))
    // Copy-mode already open from the wheel, 9 lines up: the drag starts there.
    wheel.handleWheel({ deltaY: -300, deltaMode: 0, ctrlKey: false } as WheelEvent)
    vi.advanceTimersByTime(500)
    expect(tmux.oy).toBe(9)
    keys = []
    drag.press({ row: 2, col: 0 })
    drag.move({ row: ROWS - 1, col: COLS }, 3)
    vi.advanceTimersByTime(3000)
    expect(keys.length).toBeGreaterThan(0)
    expect(keys.every((k) => k === TMUX_WHEEL_DOWN_KEY)).toBe(true)
    expect(tmux.oy).toBe(0)
    expect(tmux.inCopy).toBe(false)
    drag.release()
    vi.advanceTimersByTime(500)
    // The anchor was row 2 of the view 9 lines up.
    expect(drag.text()).toBe(span(tmux.hist - 9 + 2, live(ROWS - 1)))
  })

  it('a drag down at the live bottom is xterm\'s: nothing below, nothing sent, nothing taken over', () => {
    setup(lines(40))
    drag.press({ row: 2, col: 0 })
    drag.move({ row: ROWS - 1, col: COLS }, 5)
    vi.advanceTimersByTime(5000)
    expect(keys).toEqual([])
    expect(drag.owned()).toBe(false)
  })

  it('a drag that never crosses an edge stays xterm\'s: no keys, nothing taken over (#546)', () => {
    setup(lines(40))
    drag.press({ row: 5, col: 3 })
    drag.move({ row: 1, col: 4 }, 0)
    drag.move({ row: 6, col: 9 }, 0)
    vi.advanceTimersByTime(5000)
    drag.release()
    expect(keys).toEqual([])
    expect(drag.owned()).toBe(false)
    expect(lit).toEqual([])
  })

  describe('the watchdog: nothing is sent on a timer once the drag is over', () => {
    const startDrag = (): void => {
      setup(lines(400))
      drag.press({ row: 5, col: COLS })
      drag.move({ row: 0, col: 0 }, -3)
      vi.advanceTimersByTime(600)
      expect(keys.length).toBeGreaterThan(1)
    }
    const quietAfter = (end: () => void): void => {
      end()
      vi.advanceTimersByTime(STEP_TIMEOUT_MS) // a step still out may finish
      const sent = keys.length
      vi.advanceTimersByTime(10_000)
      expect(keys.length).toBe(sent)
    }
    it('after the button is let go', () => {
      startDrag()
      quietAfter(() => drag.release())
    })
    it('after clear() (typing, a reset, a wheel notch, a disarm: the installer lets go)', () => {
      startDrag()
      quietAfter(() => drag.clear())
    })
    it('after the pointer comes back inside the screen, until it goes past an edge again', () => {
      startDrag()
      const before = keys.length
      quietAfter(() => drag.move({ row: 3, col: 3 }, 0))
      // At most the rest of the step already out; nothing in either direction after it.
      const after = keys.slice(before)
      expect(after.length).toBeLessThanOrEqual(3)
      expect(after.every((k) => k === TMUX_WHEEL_UP_KEY)).toBe(true)
      const held = keys.length
      drag.move({ row: 0, col: 0 }, -3)
      vi.advanceTimersByTime(1000)
      expect(keys.length).toBeGreaterThan(held)
    })
  })

  it('moving back inside the screen after the takeover follows the pointer, in tmux lines', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(800)
    drag.move({ row: 3, col: 5 }, 0)
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
    drag.release()
    vi.advanceTimersByTime(500)
    const top = tmux.hist - tmux.oy + 3
    expect(drag.text()).toBe([tmux.lines[top].slice(5), ...tmux.lines.slice(top + 1, live(5) + 1)].join('\n'))
  })

  it('a triple-click line drag past the top keeps the whole anchor line', () => {
    setup(lines(ROWS + 6))
    drag.press({ row: 5, col: 2 }, 'line', { start: { row: 5, col: 0 }, end: { row: 5, col: COLS } })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(10_000)
    drag.release()
    vi.advanceTimersByTime(500)
    expect(tmux.oy).toBe(6)
    expect(drag.text()).toBe(span(1, live(5)))
  })

  it('joins a wrapped row to the one above it, as xterm\'s copy does', () => {
    setup(lines(40))
    // Row 4 of the live screen continues row 3.
    const base = tmux.render
    tmux.render = function (this: FakeTmux) {
      return base.call(this).map((r, i) => (this.hist - this.oy + i === live(4) ? { ...r, wrapped: true } : r))
    }
    tmux.shown = tmux.render()
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(800)
    drag.release()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS + 500)
    expect(drag.text()).toContain(`line ${live(3)}line ${live(4)}\nline ${live(5)}`)
  })

  it('turns a no-break space into a plain one, as xterm\'s copy does', () => {
    const nbsp = String.fromCharCode(0xa0)
    setup(lines(ROWS + 3).map((l, i) => (i === 4 ? `a${nbsp}b` : l)))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(10_000)
    drag.release()
    vi.advanceTimersByTime(500)
    expect(drag.text()).toContain('\na b\n')
    expect(drag.text()).not.toContain(nbsp)
  })

  it('highlights only the part of the selection on screen, in screen rows', () => {
    setup(lines(40))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(10_000)
    drag.release()
    vi.advanceTimersByTime(STEP_TIMEOUT_MS)
    expect(tmux.oy).toBe(tmux.hist)
    const [col, row, length] = lit[lit.length - 1]
    // From row 1 (row 0 is the marker's) to the end of the screen: the anchor
    // went off the bottom as the view moved up.
    expect([col, row]).toEqual([0, 1])
    expect(length).toBe((ROWS - 1 - 1) * COLS + COLS)
  })
})
