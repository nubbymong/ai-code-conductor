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
// other shape stops the drag instead of being copied.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  createTmuxDragSelect,
  edgeScrollAmount,
  pointerCell,
  keysForDrag,
  sliceRow,
  readScreen,
  SETTLE_MS,
  STEP_TIMEOUT_MS,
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
  constructor(public lines: string[]) {
    this.shown = this.render()
  }
  get hist(): number {
    return this.lines.length - ROWS
  }
  render(): DragRow[] {
    const out: DragRow[] = []
    for (let r = 0; r < ROWS; r++) {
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
let lit: Array<[number, number, number]>

const lines = (n: number): string[] => Array.from({ length: n }, (_, i) => `line ${i}`)

function setup(content: string[]): void {
  tmux = new FakeTmux(content)
  keys = []
  lit = []
  wheel = createTmuxWheelScroll((k) => {
    keys.push(k)
    setTimeout(() => {
      tmux.key(k)
      drag.written()
    }, RTT)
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
    newline: '\n',
  })
}

/** The history line on screen row `row` of the live screen. */
const live = (row: number): number => tmux.hist + row

/** Lines a..b of the content, joined as a copy joins them. */
const span = (a: number, b: number): string => tmux.lines.slice(a, b + 1).join('\n')

beforeEach(() => {
  vi.useFakeTimers()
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

  it('stop() (typing, a reset) is not a failed check: lines checked in place stay in the copy', () => {
    setup(lines(ROWS + 3))
    drag.press({ row: 5, col: COLS })
    drag.move({ row: 0, col: 0 }, -3)
    vi.advanceTimersByTime(10_000)
    expect(tmux.oy).toBe(3)
    // Lines 1 and 2 came in with the last step and were checked in place only.
    drag.stop()
    expect(drag.text()).toBe(span(1, live(5)))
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

  it('a redraw that does not fit (a full repaint of other text) stops the drag: no more keys, and the copy keeps the checked lines only', () => {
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
    drag.release()
    // Checked: the live screen from row 1, and row 0 as it was before the
    // entry. The two lines the first scroll brought in were never seen moved by
    // a later step, and the check that failed was that step's: left out too.
    expect(drag.text()).toBe(span(live(0), live(5)))
    expect(drag.text()).not.toContain('other')
  })

  it('a redraw moved by MORE than was asked fits nothing and stops the drag', () => {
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
    // Nothing above the live screen was checked.
    expect(drag.text()).toBe(span(live(0), live(5)))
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
    // The live screen down to the anchor, and nothing guessed above it.
    drag.release()
    expect(drag.text()).toBe(span(live(0), live(5)))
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
    vi.advanceTimersByTime(500)
    const got = drag.text().split('\n')
    expect(got.length).toBeGreaterThan(ROWS)
    expect(got.every((l) => /^line \d+$/.test(l))).toBe(true)
  })

  it('a piece of a redraw that lands only after its rows were checked in place fails the next step, and those rows leave the copy', () => {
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
    // Only what moved under a checked step, or was on screen before the entry:
    // the blank rows, and the row that came in beside them, are not copied.
    expect(drag.text()).toBe(span(live(0) - 2, live(5)))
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
    it('after stop() (typing, a reset: the controller told it), which keeps the checked selection', () => {
      startDrag()
      quietAfter(() => drag.stop())
      // No check failed: what was checked is still the copy, anchor included.
      expect(drag.owned()).toBe(true)
      expect(drag.text()).toContain(`line ${live(0) - 1}`)
      expect(drag.text()).toContain(`line ${live(5)}`)
    })
    it('after clear() (disarmed, the PTY gone)', () => {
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
