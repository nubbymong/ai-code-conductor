/**
 * A terminal holds its lines at the width it has (#848).
 *
 * xterm.js 6.0.0 keeps a line's wide buffer after a narrowing and only looks at
 * less of it (BufferLine.resize takes a subarray; it copies down only when the
 * buffer is more than twice too big). In a full terminal every later line is
 * then written into a recycled old line's buffer, so nothing frees it: a window
 * widened once stays that wide in memory until the tab closes.
 *
 * This gives each such line a buffer of its own size: 1 s after the columns
 * last changed, in small steps while the window is idle, from the last line up
 * to the first (output that arrives meanwhile moves the lines still to be read
 * towards the start, so none is skipped), pass after pass until one finds
 * nothing. When a walk ends the terminal's element says
 * data-line-storage="settled"; a change of columns takes it off.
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
/** The most lines one step looks at, and the longest it goes on by the clock. */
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

/** One line copied down to its own size when its buffer is bigger: true when it
 *  was copied, false when it was left as it is, null for a line of a shape this
 *  file does not know. */
function fitLine(line: IBufferLine, cols: number): boolean | null {
  const own = (line as unknown as PrivateLine)._line
  const data = own?._data
  if (!own || !(data instanceof Uint32Array) || data.length !== line.length * WORDS_PER_CELL) return null
  if (line.length !== cols || data.byteLength >= data.buffer.byteLength) return false
  own._data = data.slice()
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
  /** The next line to look at, and the lines copied down in this pass. */
  let next = 0
  let copied = 0

  const halt = (): void => {
    if (wait !== null) clearTimeout(wait)
    wait = null
    callOff?.()
    callOff = null
  }
  const startPass = (): void => {
    next = term.buffer.normal.length - 1
    copied = 0
  }
  const schedule = (): void => { callOff = idle(step) }

  function step(): void {
    callOff = null
    if (over) return
    const buffer = term.buffer.normal
    const start = now()
    let looked = 0
    // Lines may have gone from the buffer since the last step.
    next = Math.min(next, buffer.length - 1)
    while (next >= 0 && looked < STEP_LINES) {
      const line = buffer.getLine(next)
      const fitted = line ? fitLine(line, term.cols) : false
      if (fitted === null) {
        over = true
        if (!shapeSaid) {
          shapeSaid = true
          console.warn('[lineStorage] a terminal line has a shape this does not know: lines keep their widest size')
        }
        return
      }
      if (fitted) copied++
      next--
      looked++
      if (looked % CLOCK_EVERY === 0 && now() - start >= STEP_MS) break
    }
    if (next >= 0) { schedule(); return }
    if (copied > 0) { startPass(); schedule(); return }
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
      startPass()
      schedule()
    }, SETTLE_MS)
  })
  // Disposed with the terminal, as any addon is.
  term.loadAddon?.({ activate: () => {}, dispose: () => { over = true; halt() } })
}
