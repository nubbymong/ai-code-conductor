// @vitest-environment jsdom
// #848 (2.1.3-beta.43, MEM43 PR 1): a terminal holds its lines at the width it has.
//
// xterm.js 6.0.0 keeps a line's wide buffer after a narrowing and only looks at less of
// it (BufferLine.resize takes a subarray; it copies down only when the buffer is more than
// twice too big). In a full terminal every later line is written into a recycled old
// line's buffer, so a window widened once stays that wide in memory. This measures the
// app's own xterm (@xterm/xterm 6.0.0, the package the window ships, not the headless
// one), never opened: the bytes its lines hold, and what every cell of them shows, before
// and after terminal/lineStorage.ts has walked them.
//
// It reads the two private members the mend reads (a line view's _line and that line's
// _data). If xterm renames them or changes a cell's size this goes red; if xterm comes to
// free the wide buffers itself, the premise goes red and the mend is no longer needed.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { Terminal } from '@xterm/xterm'
import { keepLinesAtWidth } from '../../../src/renderer/components/terminal/lineStorage'

/** The app's scrollback and a narrow and a wide width, under twice apart. */
const SCROLLBACK = 10_000
const ROWS = 30
const NARROW = 120
const WIDE = 200
/** xterm's cell: three 32-bit numbers. */
const BYTES_PER_CELL = 12

const made: Terminal[] = []
afterEach(() => {
  for (const t of made.splice(0)) t.dispose()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const write = (term: Terminal, s: string) => new Promise<void>((done) => term.write(s, done))

/** Lines with colours, wide characters, combined characters, and every fourth one
 *  long enough to wrap at the narrow width. */
function output(count: number, from = 1): string {
  const lines: string[] = []
  for (let i = from; i < from + count; i++) {
    switch (i % 4) {
      case 0: lines.push(`\x1b[38;5;${i % 256}m\x1b[48;2;10;${i % 200};30mrow ${i} \x1b[1;4mbold\x1b[0m end`); break
      case 1: lines.push(`漢字テスト ${i} \x1b[3;7mたて\x1b[0m`); break
      case 2: lines.push(`e\u0301a\u0300o\u0308 ${i} \x1b[2;9mmarked e\u0301\x1b[0m`); break
      default: lines.push(`\x1b[32m${'w'.repeat(150)}\x1b[0m${i}`)
    }
  }
  return lines.join('\r\n') + '\r\n'
}

/** Lines of one row each at both widths: as many rows move as lines are printed. */
function shortLines(count: number, from = 1): string {
  return Array.from({ length: count }, (_, i) => `row ${from + i}`).join('\r\n') + '\r\n'
}

/** The idle steps the mend asks for, run when the test says so. */
function idleSteps() {
  const waiting: Array<{ run: () => void; off: boolean }> = []
  const steps = {
    idle: (run: () => void) => {
      const step = { run, off: false }
      waiting.push(step)
      return () => { step.off = true }
    },
    /** Runs the next step still wanted; false when none waits. */
    one(): boolean {
      for (;;) {
        const step = waiting.shift()
        if (!step) return false
        if (!step.off) { step.run(); return true }
      }
    },
    all(): void {
      for (let n = 0; steps.one(); n++) if (n > 2000) throw new Error('the walk never ends')
    },
    pending: (): number => waiting.filter((s) => !s.off).length,
  }
  return steps
}

/** A terminal at the narrow width whose scrollback is full, with the mend kept
 *  on it (as TerminalView keeps it: when it is made). */
async function fullTerminal(steps?: ReturnType<typeof idleSteps>, now: () => number = () => 0, fill: string = output(9_500)): Promise<Terminal> {
  const term = new Terminal({ cols: NARROW, rows: ROWS, scrollback: SCROLLBACK })
  made.push(term)
  if (steps) keepLinesAtWidth(term, { idle: steps.idle, now })
  await write(term, fill)
  expect(term.buffer.normal.length).toBe(SCROLLBACK + ROWS)
  return term
}

const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
const widenAndNarrow = (term: Terminal) => { term.resize(WIDE, ROWS); term.resize(NARROW, ROWS) }

type RawLine = { _line: { _data: Uint32Array } }
const rawLine = (term: Terminal, y: number) => (term.buffer.normal.getLine(y) as unknown as RawLine)._line
/** The bytes the lines of the normal buffer hold: each line's whole buffer. */
function heldBytes(term: Terminal): number {
  let bytes = 0
  for (let y = 0; y < term.buffer.normal.length; y++) bytes += rawLine(term, y)._data.buffer.byteLength
  return bytes
}
const exactBytes = (term: Terminal) => term.buffer.normal.length * term.cols * BYTES_PER_CELL
/** The lines whose buffer is still bigger than they are: what is left to copy. */
function wideLines(term: Terminal): number {
  let wide = 0
  for (let y = 0; y < term.buffer.normal.length; y++) {
    const data = rawLine(term, y)._data
    if (data.byteLength < data.buffer.byteLength) wide++
  }
  return wide
}
/** Runs every step, and answers how many lines each one copied down. */
function copiesPerStep(term: Terminal, steps: ReturnType<typeof idleSteps>): number[] {
  const perStep: number[] = []
  let wide = wideLines(term)
  while (steps.one()) {
    const left = wideLines(term)
    perStep.push(wide - left)
    wide = left
    if (perStep.length > 2000) throw new Error('the walk never ends')
  }
  return perStep
}

/** A seeded random (mulberry32), so that a run that fails, fails the same way again. */
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Every cell of every line: its characters, width, colours and attributes, and
 *  whether the line is a wrapped one. */
function cells(term: Terminal): string[] {
  const buffer = term.buffer.normal
  const cell = buffer.getNullCell()
  const lines: string[] = []
  for (let y = 0; y < buffer.length; y++) {
    const line = buffer.getLine(y)!
    let text = line.isWrapped ? 'wrapped:' : 'line:'
    for (let x = 0; x < line.length; x++) {
      const c = line.getCell(x, cell)!
      const flags = [c.isBold(), c.isItalic(), c.isDim(), c.isUnderline(), c.isInverse(), c.isStrikethrough()].map((f) => (f ? 1 : 0)).join('')
      text += `${c.getChars()}|${c.getWidth()},${c.getFgColorMode()},${c.getFgColor()},${c.getBgColorMode()},${c.getBgColor()},${flags};`
    }
    lines.push(text)
  }
  return lines
}

describe('a narrowed terminal and its line storage', () => {
  it('the premise: xterm keeps the wide buffers after a narrowing', async () => {
    const term = await fullTerminal()
    expect(heldBytes(term)).toBe(exactBytes(term))
    widenAndNarrow(term)
    expect(heldBytes(term)).toBeGreaterThan(exactBytes(term) * 1.3)
  })

  it('after the walk the lines hold lines x columns x 12 bytes, and every cell reads as before it', async () => {
    const steps = idleSteps()
    const term = await fullTerminal(steps)
    fakeTimers()
    widenAndNarrow(term)
    const before = cells(term)
    expect(before.join('')).toContain('e\u0301|1')
    expect(before.join('')).toContain('漢|2')
    expect(before.some((l) => l.startsWith('wrapped:'))).toBe(true)
    vi.advanceTimersByTime(1000)
    steps.all()
    expect(heldBytes(term)).toBe(exactBytes(term))
    expect(cells(term)).toEqual(before)
  })

  it('ten rounds of wide and narrow end at the bytes of the first', async () => {
    const steps = idleSteps()
    const term = await fullTerminal(steps)
    fakeTimers()
    const held: number[] = []
    for (let round = 0; round < 10; round++) {
      for (const width of [WIDE, NARROW]) {
        term.resize(width, ROWS)
        vi.advanceTimersByTime(1000)
        steps.all()
      }
      held.push(heldBytes(term))
    }
    expect(held).toEqual(Array(10).fill(held[0]))
    expect(held[0]).toBe(exactBytes(term))
  })

  // Both counts are of copies, on a terminal whose every line is one to copy.
  it('a step copies no more than 250 lines', async () => {
    const steps = idleSteps()
    const term = await fullTerminal(steps, undefined, shortLines(10_100))
    fakeTimers()
    widenAndNarrow(term)
    expect(wideLines(term)).toBe(term.buffer.normal.length)
    vi.advanceTimersByTime(1000)
    const perStep = copiesPerStep(term, steps)
    expect(Math.max(...perStep)).toBe(250)
    // Each line once.
    expect(perStep.reduce((a, b) => a + b, 0)).toBe(term.buffer.normal.length)
  })

  it('a step goes on no longer than 4 ms by the clock it is given', async () => {
    const steps = idleSteps()
    let clock = 0
    // Each reading is 1 ms later: read at the start and every 25 lines, so 100 lines a step.
    const term = await fullTerminal(steps, () => clock++, shortLines(10_100))
    fakeTimers()
    widenAndNarrow(term)
    expect(wideLines(term)).toBe(term.buffer.normal.length)
    vi.advanceTimersByTime(1000)
    expect(Math.max(...copiesPerStep(term, steps))).toBe(100)
  })

  it('output between two steps leaves no wide line', async () => {
    const steps = idleSteps()
    const term = await fullTerminal(steps)
    fakeTimers()
    widenAndNarrow(term)
    vi.advanceTimersByTime(1000)
    expect(steps.one()).toBe(true)
    // A full buffer recycles its oldest lines, wide ones not yet read among them.
    const printed = write(term, output(2_000, 20_000))
    await vi.runAllTimersAsync()
    await printed
    steps.all()
    expect(heldBytes(term)).toBe(exactBytes(term))
  })

  // A full buffer gives its oldest line's place to the newest, and every other line
  // moves one place down. A walk that goes by place then meets lines it has read
  // already, about as many as were printed, and must not take that for the end.
  it.each([
    ['168 to 312 lines, about what a step reads', 168, 312],
    ['0 to 500 lines', 0, 500],
  ])('output between every two steps (%s, seeded) leaves no wide line when it says settled', async (_name, least, most) => {
    const steps = idleSteps()
    const term = await fullTerminal(steps)
    const element = document.createElement('div')
    Object.defineProperty(term, 'element', { configurable: true, value: element })
    fakeTimers()
    widenAndNarrow(term)
    vi.advanceTimersByTime(1000)
    const random = seeded(848)
    const amount = () => least + Math.floor(random() * (most - least + 1))
    let from = 20_000
    for (let n = 0; steps.pending() > 0; n++) {
      if (n > 500) throw new Error('the walk never ends')
      const count = amount()
      if (count > 0) {
        const printed = write(term, shortLines(count, from))
        await vi.runAllTimersAsync()
        await printed
        from += count
      }
      steps.one()
    }
    expect(element.getAttribute('data-line-storage')).toBe('settled')
    expect(wideLines(term)).toBe(0)
    expect(heldBytes(term)).toBe(exactBytes(term))
  })

  it('a change of width in the middle of a walk starts the wait again', async () => {
    const steps = idleSteps()
    const term = await fullTerminal(steps)
    fakeTimers()
    widenAndNarrow(term)
    vi.advanceTimersByTime(1000)
    expect(steps.one()).toBe(true)
    expect(steps.pending()).toBe(1)
    widenAndNarrow(term)
    expect(steps.pending()).toBe(0)
    vi.advanceTimersByTime(999)
    expect(steps.pending()).toBe(0)
    vi.advanceTimersByTime(1)
    expect(steps.pending()).toBe(1)
    steps.all()
    expect(heldBytes(term)).toBe(exactBytes(term))
  })

  it('a change of rows alone starts nothing', async () => {
    const steps = idleSteps()
    const term = await fullTerminal(steps)
    fakeTimers()
    term.resize(NARROW, ROWS + 10)
    vi.advanceTimersByTime(5000)
    expect(steps.pending()).toBe(0)
  })

  it('a disposed terminal stops it, in the wait and in the walk', async () => {
    const steps = idleSteps()
    const waiting = await fullTerminal(steps)
    const walking = await fullTerminal(steps)
    fakeTimers()
    widenAndNarrow(walking)
    vi.advanceTimersByTime(1000)
    expect(steps.one()).toBe(true)
    widenAndNarrow(waiting)
    const left = [waiting, walking].map(wideLines)
    expect(left[0]).toBeGreaterThan(left[1])
    expect(left[1]).toBeGreaterThan(0)
    waiting.dispose()
    walking.dispose()
    vi.advanceTimersByTime(5000)
    expect(steps.pending()).toBe(0)
    steps.all()
    expect([waiting, walking].map(wideLines)).toEqual(left)
  })

  it('a line of another shape changes nothing, and is said once in the log', async () => {
    const steps = idleSteps()
    const said = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const terms: Terminal[] = []
    for (let n = 0; n < 2; n++) {
      const term = new Terminal({ cols: NARROW, rows: ROWS, scrollback: SCROLLBACK })
      made.push(term)
      terms.push(term)
      keepLinesAtWidth(term, { idle: steps.idle, now: () => 0 })
      await write(term, output(300))
    }
    fakeTimers()
    const held = terms.map((term) => {
      widenAndNarrow(term)
      // A cell of four numbers, as a later xterm might have, on the last line, which is read first.
      rawLine(term, term.buffer.normal.length - 1)._data = new Uint32Array(new ArrayBuffer(NARROW * 32), 0, NARROW * 4)
      return heldBytes(term)
    })
    vi.advanceTimersByTime(1000)
    steps.all()
    expect(terms.map(heldBytes)).toEqual(held)
    expect(said).toHaveBeenCalledTimes(1)
    // It is over for that terminal: a later change of width starts no walk.
    widenAndNarrow(terms[0])
    vi.advanceTimersByTime(5000)
    expect(steps.pending()).toBe(0)
  })

  it('the terminal\'s element says settled when a walk ends, and not while the width is new', async () => {
    const steps = idleSteps()
    const term = await fullTerminal(steps)
    const element = document.createElement('div')
    Object.defineProperty(term, 'element', { configurable: true, value: element })
    const mark = () => element.getAttribute('data-line-storage')
    fakeTimers()
    widenAndNarrow(term)
    expect(mark()).toBeNull()
    vi.advanceTimersByTime(1000)
    // Not while the walk goes on: the memory check reads its figure at this mark.
    expect(steps.one()).toBe(true)
    expect(mark()).toBeNull()
    steps.all()
    expect(mark()).toBe('settled')
    term.resize(NARROW, ROWS + 1)
    expect(mark()).toBe('settled')
    term.resize(WIDE, ROWS)
    expect(mark()).toBeNull()
  })

  it('every tab\'s terminal is given it, once, when it is made (TerminalView)', () => {
    const view = readFileSync(resolve(__dirname, '../../../src/renderer/components/TerminalView.tsx'), 'utf-8')
    expect(view.match(/keepLinesAtWidth\(/g)).toHaveLength(1)
    const made = view.indexOf('term = new Terminal(')
    const kept = view.indexOf('keepLinesAtWidth(term)')
    expect(made).toBeGreaterThan(0)
    expect(kept).toBeGreaterThan(made)
    expect(kept).toBeLessThan(view.indexOf('term.open(container)'))
  })
})
