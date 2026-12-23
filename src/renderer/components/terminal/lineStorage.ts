/**
 * A terminal holds its lines at the width it has (#848).
 *
 * xterm.js 6.0.0 keeps a line's wide buffer after a narrowing and only looks at
 * less of it (BufferLine.resize takes a subarray; it copies down only when the
 * buffer is more than twice too big). In a full terminal every later line is
 * then written into a recycled old line's buffer, so nothing frees it: a window
 * widened once stays that wide in memory until the tab closes.
 *
 * This gives each such line a buffer of its own size. 1 s after the columns
 * last changed it takes every line the buffer then has, all at once, and copies
 * them down from that list in small steps while the window is idle, from the
 * last line to the first. It holds the lines, not their places: in a full buffer
 * each printed line moves every other one down and is written into the oldest,
 * but a line is the same object wherever it goes, so output hides none. Only a
 * change of columns leaves a line's buffer bigger than the line, and that takes
 * the list again, so one pass is enough. When it ends the terminal's element
 * says data-line-storage="settled"; a change of columns takes it off.
 *
 * It reads two private members of xterm, and no other file of the window reads
 * any: the public line view's `_line`, and that line's `_data` (three numbers,
 * 12 bytes, a cell). A line of any other shape ends it for that terminal, which
 * then works as it did before, and the log says so once.
 * tests/unit/renderer/terminal-line-storage.test.ts holds both members against
 * the package the window ships.
 */
import type { IBufferLine, Terminal } from '@xterm/xterm'

/** How long the columns must hold before a walk starts. */
const SETTLE_MS = 1000
/** The most lines one step reads, and the longest it goes on by the clock. */
const STEP_LINES = 250
const STEP_MS = 4
/** How often, in lines, a step reads the clock. */
const CLOCK_EVERY = 25
/** A step waits for the window to be idle, this long at the most. */
const IDLE_TIMEOUT_MS = 1000
/** xterm's cell: three 32-bit numbers. */
const WORDS_PER_CELL = 3
const MARK = 'data-line-storage'

/** The two private members, as this file reads them. */
type PrivateLine = { _line?: { _data?: unknown } }

export interface LineStorageOptions {
  /** Runs `step` when the window is next idle, and answers how to call it off. */
  idle?: (step: () => void) => () => void
  /** A clock in milliseconds, for a step's bound. */
  now?: () => number
}

function whenIdle(step: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(() => step(), { timeout: IDLE_TIMEOUT_MS })
    return () => cancelIdleCallback(id)
  }
  const id = setTimeout(step, 0)
  return () => clearTimeout(id)
}

/** A shape this file does not know is said once in the window's life. */
let shapeSaid = false

/** Copies one line down to its own size when its buffer is bigger. False for a
 *  line of a shape this file does not know, which is left as it is. */
function fitLine(line: IBufferLine, cols: number): boolean {
  const own = (line as unknown as PrivateLine)._line
  const data = own?._data
  if (!own || !(data instanceof Uint32Array) || data.length !== line.length * WORDS_PER_CELL) return false
  if (line.length === cols && data.byteLength < data.buffer.byteLength) own._data = data.slice()
  return true
}

/**
 * Keeps `term`'s lines at its width, from now until it is disposed. Called once,
 * when the terminal is made.
 */
export function keepLinesAtWidth(term: Terminal, opts: LineStorageOptions = {}): void {
  const idle = opts.idle ?? whenIdle
  const now = opts.now ?? (() => performance.now())
  let cols = term.cols
  let wait: ReturnType<typeof setTimeout> | null = null
  let callOff: (() => void) | null = null
  let over = false
  /** The lines still to be read: taken when the wait ends. */
  let lines: IBufferLine[] = []

  const halt = (): void => {
    if (wait !== null) clearTimeout(wait)
    wait = null
    callOff?.()
    callOff = null
    lines = []
  }
  const takeLines = (): void => {
    const buffer = term.buffer.normal
    for (let y = 0; y < buffer.length; y++) {
      const line = buffer.getLine(y)
      if (line) lines.push(line)
    }
  }
  const schedule = (): void => { callOff = idle(step) }

  function step(): void {
    callOff = null
    if (over) return
    const start = now()
    let read = 0
    while (lines.length > 0 && read < STEP_LINES) {
      if (!fitLine(lines.pop()!, term.cols)) {
        over = true
        lines = []
        if (!shapeSaid) {
          shapeSaid = true
          console.warn('[lineStorage] a terminal line has a shape this does not know: lines keep their widest size')
        }
        return
      }
      read++
      if (read % CLOCK_EVERY === 0 && now() - start >= STEP_MS) break
    }
    if (lines.length > 0) { schedule(); return }
    term.element?.setAttribute(MARK, 'settled')
  }

  // A change of columns starts the wait again; rows alone start nothing.
  term.onResize?.(({ cols: width }) => {
    if (width === cols || over) return
    cols = width
    halt()
    term.element?.removeAttribute(MARK)
    wait = setTimeout(() => {
      wait = null
      takeLines()
      schedule()
    }, SETTLE_MS)
  })
  // Disposed with the terminal, as any addon is.
  term.loadAddon?.({ activate: () => {}, dispose: () => { over = true; halt() } })
}
