// @vitest-environment jsdom
// #848 (2.1.3-beta.43, MEM43 PR 1): a terminal holds its lines at the width it has.
//
// xterm.js 6.0.0 keeps a line's wide buffer after a narrowing and only looks at less of
// it (BufferLine.resize takes a subarray; it copies down only when the buffer is more than
// twice too big). In a full terminal every later line is written into a recycled old
// line's buffer, so a window widened once stays that wide in memory. This measures the
// app's own xterm (@xterm/xterm 6.0.0, the package the window ships, not the headless
// one), never opened: the bytes its lines hold, and what every cell of them shows.
//
// It reads the two private members (a line view's _line and that line's _data). If xterm
// renames them or changes a cell's size this goes red; if xterm comes to free the wide
// buffers itself, the premise goes red and the mend is no longer needed.
import { describe, it, expect, afterEach } from 'vitest'
import { Terminal } from '@xterm/xterm'

/** The app's scrollback and a narrow and a wide width, under twice apart. */
const SCROLLBACK = 10_000
const ROWS = 30
const NARROW = 120
const WIDE = 200
/** xterm's cell: three 32-bit numbers. */
const BYTES_PER_CELL = 12

const made: Terminal[] = []
afterEach(() => { for (const t of made.splice(0)) t.dispose() })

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

/** A terminal at the narrow width whose scrollback is full. */
async function fullTerminal(): Promise<Terminal> {
  const term = new Terminal({ cols: NARROW, rows: ROWS, scrollback: SCROLLBACK })
  made.push(term)
  await write(term, output(9_500))
  expect(term.buffer.normal.length).toBe(SCROLLBACK + ROWS)
  return term
}

const widenAndNarrow = (term: Terminal) => { term.resize(WIDE, ROWS); term.resize(NARROW, ROWS) }

type RawLine = { _line: { _data: Uint32Array } }
/** The bytes the lines of the normal buffer hold: each line's whole buffer. */
function heldBytes(term: Terminal): number {
  const buffer = term.buffer.normal
  let bytes = 0
  for (let i = 0; i < buffer.length; i++) bytes += (buffer.getLine(i) as unknown as RawLine)._line._data.buffer.byteLength
  return bytes
}
const exactBytes = (term: Terminal) => term.buffer.normal.length * term.cols * BYTES_PER_CELL

describe('a narrowed terminal and its line storage', () => {
  it('the premise: xterm keeps the wide buffers after a narrowing', async () => {
    const term = await fullTerminal()
    expect(heldBytes(term)).toBe(exactBytes(term))
    widenAndNarrow(term)
    expect(heldBytes(term)).toBeGreaterThan(exactBytes(term) * 1.3)
  })

  it('the lines hold lines x columns x 12 bytes', async () => {
    const term = await fullTerminal()
    widenAndNarrow(term)
    expect(heldBytes(term)).toBe(exactBytes(term))
  })
})
