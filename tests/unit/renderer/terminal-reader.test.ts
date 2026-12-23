/**
 * The earlier lines of a terminal, drawn again (#848): the reader (terminal/terminalReader.ts) over main's real copy
 * of what the window was sent (src/main/session-copy.ts), with xterm on both sides (@xterm/headless 6, the parser and
 * buffer of the app's @xterm/xterm).
 *
 * THE STANDARD is a terminal of 10,000 lines given what the live one (1,000 lines) is given: the same stream, every
 * size but a nudge's, and the Windows console repaint aligner told at each size sent, a nudge's too. The reader's lines
 * are equal to it, line by line.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Terminal } from '@xterm/headless'
import { createEarlierReader, insideAfter, NEAR_TOP_LINES, ANSWER_WAIT_MS, type EarlierHost, type ReaderTerminal } from '../../../src/renderer/components/terminal/terminalReader'
import { createConsoleRepaintAligner } from '../../../src/renderer/components/terminal/consoleRepaint'
import { beginCopy, copyGap, copyOf, copyOutput, copySize, releaseCopy } from '../../../src/main/session-copy'
import { EARLIER_NOT_HELD } from '../../../src/shared/earlier-output'
import { READ_BACK_LINES, TERMINAL_SCROLLBACK_LINES } from '../../../src/shared/terminal-scrollback'
import { RECORDED_RESIZES, expandRuns } from './console-repaint-streams'

let clock = 1_000_000
beforeEach(() => { vi.spyOn(Date, 'now').mockImplementation(() => clock) })
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

const parsed = (t: Terminal): Promise<void> => new Promise((done) => t.write('', done))
const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0))

async function until(what: () => boolean, ms = 30_000): Promise<void> {
  const end = performance.now() + ms
  while (!what()) {
    if (performance.now() > end) throw new Error('timed out waiting')
    await tick()
  }
}

const lines = (t: Terminal | ReaderTerminal): string[] => {
  const b = (t as Terminal).buffer.normal
  return Array.from({ length: b.length }, (_, i) => `${b.getLine(i)!.isWrapped ? '+' : ' '}${b.getLine(i)!.translateToString(true)}`)
}
const viewRows = (t: Terminal | ReaderTerminal, n = 5): string[] => {
  const b = (t as Terminal).buffer.normal
  return Array.from({ length: n }, (_, i) => b.getLine(b.viewportY + i)?.translateToString(true) ?? '')
}

let ids = 0

interface Options { cols?: number; rows?: number; conversation?: boolean; aligns?: boolean }

/** One tab: the live terminal, the standard, main's copy and the reader, fed by the same calls. */
function tab(o: Options = {}) {
  const id = `reader-tab-${++ids}`
  const cols = o.cols ?? 80
  const rows = o.rows ?? 24
  const make = (scrollback: number, c = cols, r = rows): Terminal => new Terminal({ cols: c, rows: r, scrollback, allowProposedApi: true, logLevel: 'off' })
  const live = make(TERMINAL_SCROLLBACK_LINES)
  const standard = make(READ_BACK_LINES)
  const aligners = o.aligns ? [live, standard].map((t) => createConsoleRepaintAligner(t as never, { now: () => clock })) : null
  beginCopy(id, cols, rows)
  const made: Array<{ term: Terminal; disposed: boolean; dataRead: boolean; ops: string[] }> = []
  const state = {
    requests: 0,
    held: false,
    loading: [] as boolean[],
    failed: 0,
    changed: 0,
    open: null as Terminal | null,
    /** Held while a mouse button is down in the pane. */
    released: Promise.resolve(),
    /** What the reader was asked to select, once it has a select. */
    selected: null as null | [number, number, number],
    /** Run at each time the reader gives the event loop back. */
    onYield: null as null | (() => void),
    log: [] as string[],
    clipboard: [] as string[],
  }
  const deliver = (): void => {
    const c = copyOf(id)!
    for (const p of c.parts) reader.message({ kind: 'part', ...p })
    reader.message({ kind: 'end', word: c.word, alternate: c.alternate })
  }
  const host: EarlierHost = {
    live: live as unknown as ReaderTerminal,
    liveParsed: () => parsed(live),
    make: (scrollback) => {
      const term = make(scrollback, live.cols, live.rows)
      const entry = { term, disposed: false, dataRead: false, ops: state.log }
      made.push(entry)
      const onData = term.onData
      Object.defineProperty(term, 'onData', { get: () => { entry.dataRead = true; return onData } })
      // A handler of the test's, registered first: xterm asks the reader's before it.
      term.parser.registerOscHandler(52, (data) => { state.clipboard.push(data); return true })
      const write = term.write.bind(term)
      const resize = term.resize.bind(term)
      const dispose = term.dispose.bind(term)
      term.write = (data: string | Uint8Array, done?: () => void) => { if (data !== '') state.log.push('write'); write(data, done) }
      term.resize = (c: number, r: number) => { state.log.push('size'); resize(c, r) }
      term.dispose = () => { entry.disposed = true; dispose() }
      Object.assign(term, { select: (col: number, row: number, length: number) => { state.selected = [col, row, length] } })
      return term as unknown as ReaderTerminal
    },
    open: (t) => { state.open = t as unknown as Terminal; return () => { state.open = null } },
    request: () => { state.requests++; if (!state.held) setTimeout(deliver, 0) },
    filter: (d) => d,
    aligns: !!o.aligns,
    row: () => o.conversation !== false,
    now: () => clock,
    yield: async () => { state.log.push('yield'); state.onYield?.(); await tick() },
    released: () => state.released,
    appearMs: 0,
    loading: (on) => { state.loading.push(on) },
    failed: () => { state.failed++ },
    changed: () => { state.changed++ },
  }
  const reader = createEarlierReader(host)

  const write = (t: Terminal, i: number, data: string): void => { if (aligners) aligners[i].write(data); else t.write(data) }
  const api = {
    id, live, standard, reader, made, state, deliver,
    /** Main sends the window a chunk. */
    print(data: string): void {
      clock += 5
      copyOutput(id, data)
      write(live, 0, data)
      write(standard, 1, data)
      reader.output(data)
    },
    /** A size sent to the program; a nudge's is not one of the terminals'. */
    async resize(c: number, r: number, nudge = false): Promise<void> {
      await parsed(live)
      await parsed(standard)
      clock += 5
      if (!nudge) { live.resize(c, r); standard.resize(c, r) }
      for (const a of aligners ?? []) a.noteResize()
      reader.noteResize()
      copySize(id, c, r, nudge)
      if (!nudge) reader.sized(c, r)
    },
    ownLine(line: string): void {
      write(live, 0, `${line}\r\n`)
      write(standard, 1, `${line}\r\n`)
      reader.ownLine(line)
    },
    /** The user scrolls the live terminal to `row` and the reader is asked. */
    async scrollUp(row = 0): Promise<void> {
      await parsed(live)
      await parsed(standard)
      live.scrollToLine(row)
      reader.scrolled()
    },
    /** Scrolled up, and the reader on view. */
    async open(row = 0): Promise<Terminal> {
      const before = made.length
      await api.scrollUp(row)
      await until(() => reader.shown() !== null || (made.length > before && made[made.length - 1].disposed))
      await parsed(live)
      await parsed(standard)
      const shown = reader.shown() as unknown as Terminal | null
      if (!shown) throw new Error('no reader')
      await parsed(shown)
      return shown
    },
    /** Scrolled up, and nothing shown. */
    async nothing(row = 0): Promise<void> {
      const before = made.length
      await api.scrollUp(row)
      await until(() => made.length > before && made[made.length - 1].disposed)
      expect(reader.shown()).toBeNull()
    },
    release(): void { reader.dispose(); releaseCopy(id); live.dispose(); standard.dispose() },
  }
  return api
}

const numbered = (from: number, to: number, width = 0): string => {
  let s = ''
  for (let i = from; i <= to; i++) s += `line ${i}${width ? ' ' + 'y'.repeat(width) : ''}\r\n`
  return s
}

/** The reader's lines, after any the reader added at its top, are the standard's (the last of them when the standard has more). */
function equalToStandard(shown: Terminal, standard: Terminal, added = 0): void {
  const got = lines(shown).slice(added)
  const want = lines(standard)
  expect(got.length).toBeGreaterThan(1000)
  expect(got).toEqual(want.slice(-got.length))
}

describe('the reader draws what the terminal held', () => {
  it('numbered lines: every line, and the same row on view before and after', async () => {
    const t = tab()
    for (let at = 1; at < 3000; at += 100) t.print(numbered(at, at + 99))
    await t.scrollUp(40)
    const before = viewRows(t.live)
    const shown = await t.open(40)
    expect(lines(shown)).toEqual(lines(t.standard))
    expect(viewRows(shown)).toEqual(before)
    expect(t.state.loading.at(-1) ?? false).toBe(false)
    t.release()
  })

  it('output going on in every gap between two steps of the drawing: none lost, none twice', async () => {
    const t = tab()
    for (let at = 1; at < 6000; at += 100) t.print(numbered(at, at + 99, 40))
    let n = 0
    t.state.onYield = () => { if (n < 40) t.print(`while drawing ${++n}\r\n`) }
    const shown = await t.open()
    t.state.onYield = null
    t.print('after it is on view\r\n')
    await parsed(shown)
    await tick()
    await parsed(shown)
    await parsed(t.standard)
    expect(n).toBeGreaterThan(3)
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  })

  it('six widths, wide and combined characters, and the tab resized while the reader is on view', async () => {
    const t = tab()
    let at = 1
    for (const cols of [80, 100, 60, 120, 70, 90]) {
      await t.resize(cols, 24)
      for (let i = 0; i < 6; i++) { t.print(numbered(at, at + 29, 90) + `wide ${'\u6f22\u5b57'.repeat(30)} e\u0301a\u0308 \ud83d\ude00 ${at}\r\n`); at += 30 }
    }
    const shown = await t.open()
    expect(lines(shown)).toEqual(lines(t.standard))
    await t.resize(75, 30)
    t.print(numbered(at, at + 5, 90))
    await until(() => shown.cols === 75)
    await parsed(shown)
    expect([shown.cols, shown.rows]).toEqual([75, 30])
    await parsed(t.standard)
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  })

  it('a resume nudge with the program\'s whole screen drawn again inside it and after it', async () => {
    const t = tab({ aligns: true })
    for (let at = 1; at < 2500; at += 100) t.print(numbered(at, at + 99))
    const redraw = (rows: number): string => `\x1b[?25l\x1b[H${Array.from({ length: rows - 1 }, (_, i) => `redrawn row ${i + 1}\x1b[K`).join('\r\n')}\x1b[?25h`
    await t.resize(80, 23, true)
    t.print(redraw(23))
    await t.resize(80, 24)
    t.print(redraw(24))
    t.print(numbered(2501, 2600))
    const shown = await t.open()
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  })

  for (const rec of RECORDED_RESIZES.slice(0, 4)) {
    it(`a console's repaint, ${rec.name}: the recording the aligner's tests use, sizes and paints as the live terminal took them`, async () => {
      const [cols, rows] = rec.start.split('x').map(Number)
      const t = tab({ cols, rows, aligns: true })
      let text = ''
      for (let n = rec.firstLine - 900; n < rec.firstLine; n++) text += `long ${n} ${'y'.repeat(250)}\r\n`
      t.print(text)
      for (const ev of rec.events) {
        if (ev.write !== undefined) t.print(expandRuns(ev.write))
        else if (ev.resize) { const [c, r] = ev.resize.split('x').map(Number); await t.resize(c, r) }
      }
      const shown = await t.open()
      equalToStandard(shown, t.standard)
      t.release()
    }, 60_000)
  }

  it('an alternate screen in the middle leaves nothing of its own', async () => {
    const t = tab()
    t.print(numbered(1, 700))
    t.print('\x1b[?1049h\x1b[Hfull screen program\x1b[5;5Hmore of it')
    t.print('\x1b[?1049l')
    t.print(numbered(701, 2400))
    const shown = await t.open()
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  })

  it('an alternate screen whose start has left the copy: the reader starts on it and leaves it where the program did', async () => {
    const t = tab({ cols: 200 })
    t.print(numbered(1, 50))
    t.print('\x1b[?1049h')
    for (let i = 0; i < 1000; i++) t.print(`\x1b[H${'z'.repeat(9000)}`)
    t.print('\x1b[?1049l')
    t.print(numbered(1000, 3500))
    expect(copyOf(t.id)!.alternate).toBe(true)
    const shown = await t.open()
    expect(shown.buffer.active.type).toBe('normal')
    // Its first line is the row for the conversation; then what the program printed after it left, and no line of z.
    expect(lines(shown)[0]).toBe(' ')
    const got = lines(shown).filter((l) => l !== ' ')
    expect(got[0]).toBe(' line 1000')
    expect(got.at(-1)).toBe(' line 3500')
    expect(got).toHaveLength(2501)
    t.release()
  }, 60_000)

  it('a scrollback the program cleared stays cleared', async () => {
    const t = tab()
    t.print(numbered(1, 2000))
    t.print('\x1b[3J')
    t.print(numbered(2001, 3600))
    const shown = await t.open()
    expect(lines(shown)).toEqual(lines(t.standard))
    expect(lines(shown).some((l) => l === ' line 100')).toBe(false)
    t.release()
  })

  it('the window\'s own lines stand where they stood: an exit, then a start that failed', async () => {
    const t = tab()
    t.print(numbered(1, 1200))
    t.ownLine('[Process exited with code 1]')
    t.ownLine('[The session did not start]')
    t.print(numbered(1201, 2600))
    const shown = await t.open()
    expect(lines(shown)).toEqual(lines(t.standard))
    expect(lines(shown).filter((l) => l.includes('[Process exited'))).toHaveLength(1)
    t.release()
  })
})

describe('a take-over after a gap', () => {
  const gapText = (body: string): string => `\x18\x1b[0m${EARLIER_NOT_HELD}\r\n${body}`

  it('the line about earlier output stands once, first, and the reader has it where the live terminal did', async () => {
    const t = tab({ conversation: false })
    copyGap(t.id)
    t.print(gapText(numbered(1, 2500)))
    const shown = await t.open()
    expect(lines(shown)).toEqual(lines(t.standard))
    expect(lines(shown)[0]).toBe(` ${EARLIER_NOT_HELD}`)
    expect(lines(shown).filter((l) => l.includes(EARLIER_NOT_HELD))).toHaveLength(1)
    expect(t.reader.atRow()).toBe(false)
    t.release()
  })

  it('once that line has left the copy, a terminal with no conversation has it as the reader\'s first line, once', async () => {
    const t = tab({ cols: 420, conversation: false })
    copyGap(t.id)
    // Lines of many colour changes: much text, few rows, so the copy drops its oldest before the reader is full.
    const coloured = (from: number, to: number): string => numbered(from, to).replace(/\r\n/g, ` ${'\x1b[38;5;174m\x1b[39m'.repeat(70)}\r\n`)
    t.print(gapText(coloured(1, 100)))
    for (let at = 101; at < 9_000; at += 100) t.print(coloured(at, at + 99))
    expect(copyOf(t.id)!.word).toBe('dropped')
    const shown = await t.open()
    expect(lines(shown)[0]).toBe(` ${EARLIER_NOT_HELD}`)
    expect(lines(shown).filter((l) => l.includes(EARLIER_NOT_HELD))).toHaveLength(1)
    equalToStandard(shown, t.standard, 1)
    t.release()
  }, 60_000)
})

describe('the row "Earlier in this conversation"', () => {
  it('stands at the reader\'s top after a gap, on a line of its own, and not on a plain terminal', async () => {
    const t = tab()
    copyGap(t.id)
    t.print(numbered(1, 2500))
    const shown = await t.open()
    expect(lines(shown)[0]).toBe(' ')
    expect(t.reader.atRow()).toBe(false)
    shown.scrollToLine(0)
    await until(() => t.reader.atRow())
    shown.scrollLines(5)
    expect(t.reader.atRow()).toBe(false)
    t.release()
  })

  it('stands when the reader is full at 10,000 lines, and not when nothing is missing', async () => {
    const full = tab()
    for (let at = 1; at < 14000; at += 500) full.print(numbered(at, at + 499))
    const shown = await full.open()
    expect(shown.buffer.normal.length).toBe(shown.rows + READ_BACK_LINES + 1)
    shown.scrollToLine(0)
    await until(() => full.reader.atRow())
    expect(lines(shown).slice(1)).toEqual(lines(full.standard))
    full.release()

    const whole = tab()
    whole.print(numbered(1, 2500))
    const second = await whole.open()
    second.scrollToLine(0)
    await tick()
    expect(whole.reader.atRow()).toBe(false)
    whole.release()
  }, 60_000)
})

describe('when it is asked for and let go', () => {
  it('nothing older: no reader, and it is not asked again until more has come', async () => {
    const t = tab()
    t.print(numbered(1, 100))
    await t.nothing()
    expect(t.state.requests).toBe(1)
    await t.scrollUp(0)
    await tick()
    expect(t.state.requests).toBe(1)
    t.print(numbered(101, 2000))
    const shown = await t.open()
    expect(t.state.requests).toBe(2)
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  })

  it('nothing older when the terminal was exactly full, then more output, then the top: it opens', async () => {
    const t = tab()
    t.print(numbered(1, TERMINAL_SCROLLBACK_LINES + 23))
    await t.nothing()
    t.print(numbered(TERMINAL_SCROLLBACK_LINES + 24, TERMINAL_SCROLLBACK_LINES + 30))
    const shown = await t.open()
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  })

  it('not asked further from the top than the reader is made for, nor on the alternate screen, nor twice at once', async () => {
    const t = tab()
    t.print(numbered(1, 2000))
    await t.scrollUp(NEAR_TOP_LINES + 1)
    expect(t.state.requests).toBe(0)
    t.state.held = true
    await t.scrollUp(NEAR_TOP_LINES)
    t.reader.scrolled()
    expect(t.state.requests).toBe(1)
    t.release()
    const full = tab()
    full.print(numbered(1, 2000))
    full.print('\x1b[?1049h')
    await parsed(full.live)
    full.reader.scrolled()
    expect(full.state.requests).toBe(0)
    full.release()
  })

  it('let go at its bottom and opened again, three times over', async () => {
    const t = tab()
    t.print(numbered(1, 3000))
    for (let i = 1; i <= 3; i++) {
      const shown = await t.open()
      shown.scrollToBottom()
      await until(() => t.reader.shown() === null)
      expect(t.made.at(-1)!.disposed).toBe(true)
      expect(t.state.open).toBeNull()
      expect(t.state.requests).toBe(i)
      // The live one is at its bottom, where the reader was let go of.
      expect(t.live.buffer.normal.viewportY).toBe(t.live.buffer.normal.baseY)
    }
    t.release()
  })

  it('let go by a close (typing, Live, the alternate screen), by the view\'s end, and by another tab\'s reader', async () => {
    const t = tab()
    const other = tab()
    t.print(numbered(1, 3000))
    other.print(numbered(1, 3000))
    await t.open()
    t.reader.close()
    expect([t.reader.shown(), t.made.at(-1)!.disposed, t.state.open]).toEqual([null, true, null])
    await t.open()
    await other.open()
    expect([t.reader.shown(), t.made.at(-1)!.disposed]).toEqual([null, true])
    expect(other.reader.shown()).not.toBeNull()
    other.reader.dispose()
    expect(other.made.at(-1)!.disposed).toBe(true)
    other.reader.scrolled()
    expect(other.state.requests).toBe(1)
    t.release()
    other.release()
  })

  it('let go while it was being made: the answer on its way is taken for that ask, not for the next one', async () => {
    const t = tab()
    t.print(numbered(1, 3000))
    t.state.held = true
    await t.scrollUp(0)
    t.reader.close()
    await t.scrollUp(0)
    expect(t.state.requests).toBe(2)
    t.deliver()
    expect(t.reader.shown()).toBeNull()
    t.print(numbered(3001, 3100))
    t.deliver()
    await until(() => t.reader.shown() !== null)
    const shown = t.reader.shown() as unknown as Terminal
    await parsed(shown)
    await parsed(t.standard)
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  })

  it('a mouse button held in the pane: the reader waits for its release', async () => {
    const t = tab()
    t.print(numbered(1, 3000))
    let release = (): void => {}
    t.state.released = new Promise<void>((done) => { release = done })
    await t.scrollUp(0)
    await until(() => t.made.length > 0)
    for (let i = 0; i < 50; i++) await tick()
    expect(t.reader.shown()).toBeNull()
    release()
    await until(() => t.reader.shown() !== null)
    t.release()
  })

  it('a selection in the live terminal is on the same text in the reader', async () => {
    const t = tab()
    t.print(numbered(1, 3000))
    Object.assign(t.live, { hasSelection: () => true, getSelectionPosition: () => ({ start: { x: 2, y: 40 }, end: { x: 5, y: 41 } }) })
    const shown = await t.open(30)
    const [col, row, length] = t.state.selected!
    expect([col, length]).toEqual([2, t.live.cols + 3])
    expect(lines(shown)[row]).toBe(lines(t.live)[40])
    t.release()
  })

  it('the user went back down while it was made: nothing is shown', async () => {
    const t = tab()
    t.print(numbered(1, 3000))
    t.state.held = true
    await t.scrollUp(0)
    t.live.scrollToBottom()
    t.deliver()
    await until(() => t.made.length > 0 && t.made[0].disposed)
    expect(t.reader.shown()).toBeNull()
    t.release()
  })

  it('the tab says it is loading while main has not answered, and that the lines were not read when it never does', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const t = tab()
    t.state.held = true
    t.reader.scrolled()
    expect(t.state.loading).toEqual([])
    vi.advanceTimersByTime(1)
    expect(t.state.loading).toEqual([true])
    vi.advanceTimersByTime(ANSWER_WAIT_MS)
    expect(t.state.loading).toEqual([true, false])
    expect(t.state.failed).toBe(1)
    // Asked again at the next scroll.
    t.reader.scrolled()
    expect(t.state.requests).toBe(2)
    t.release()
  })

  it('gives the event loop back between two blocks, and between a block and a size', async () => {
    const t = tab()
    for (let at = 1; at < 4000; at += 100) t.print(numbered(at, at + 99, 60))
    await t.resize(100, 24)
    t.print(numbered(4001, 4500, 60))
    t.state.log.length = 0
    await t.open()
    const ops = t.state.log.join(' ')
    expect(ops).toContain('size')
    expect(t.state.log.filter((o) => o === 'write').length).toBeGreaterThan(3)
    expect(ops).not.toMatch(/write (write|size)|size (write|size)/)
    t.release()
  })
})

describe('what the old text may not do in the reader', () => {
  const mouseOn = (t: ReturnType<typeof tab>): string => (t.reader.shown() as unknown as Terminal).modes.mouseTrackingMode

  for (const mode of [9, 1000, 1002, 1003]) {
    it(`mouse tracking ${mode}, left on by the text, is off in the reader and stays on in the live terminal`, async () => {
      const t = tab()
      t.print(numbered(1, 2000))
      t.print(`\x1b[?${mode};1006h`)
      const shown = await t.open()
      expect(mouseOn(t)).toBe('none')
      expect(t.live.modes.mouseTrackingMode).not.toBe('none')
      expect(lines(shown)).toEqual(lines(t.standard))
      t.release()
    })
  }

  it('set by output that comes while the reader is on view, and cut in two by a chunk\'s end: still off, no piece drawn', async () => {
    const t = tab()
    t.print(numbered(1, 2000))
    const shown = await t.open()
    t.print('\x1b[?10')
    t.print('02h after\r\n')
    await parsed(shown)
    await tick()
    await parsed(shown)
    await parsed(t.standard)
    expect(mouseOn(t)).toBe('none')
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  })

  it('a list with another mode: the other counts, the mouse goes off after it, and a sequence the text ends inside is left whole', async () => {
    const t = tab()
    t.print(numbered(1, 2000))
    t.print('\x1b[?1000;2004h')
    t.print('\x1b]0;a title not yet ')
    const shown = await t.open()
    t.print('ended\x07and text\r\n')
    await parsed(shown)
    await until(() => (t.reader.shown() as unknown as Terminal).modes.mouseTrackingMode === 'none')
    await parsed(shown)
    await parsed(t.standard)
    expect(shown.modes.bracketedPasteMode).toBe(true)
    expect(lines(shown)).toEqual(lines(t.standard))
    expect(t.live.modes.mouseTrackingMode).toBe('vt200')
    t.release()
  })

  it('a clipboard write in the old text does nothing, a terminal query is answered to nobody, and nothing is read from its input', async () => {
    const t = tab()
    t.print(numbered(1, 2000))
    t.print('\x1b]52;c;c2VjcmV0\x07\x1b[c\x1b[6n done\r\n')
    await t.open()
    t.print('\x1b]52;c;bW9yZQ==\x07\r\n')
    await parsed(t.reader.shown() as unknown as Terminal)
    expect(t.state.clipboard).toEqual([])
    expect(t.made.at(-1)!.dataRead).toBe(false)
    t.release()
  })

  it('a text that ends inside a sequence is known for what it is', () => {
    expect(insideAfter('text', 'a\x1b[?10')).toBe('csi')
    expect(insideAfter('csi', '02h after')).toBe('text')
    expect(insideAfter('text', '\x1b]0;x')).toBe('osc')
    expect(insideAfter('osc', 'y\x07')).toBe('text')
    expect(insideAfter('text', '\x1bPq#')).toBe('string')
    expect(insideAfter('string', 'data\x1b\\')).toBe('text')
    expect(insideAfter('text', '\x1b(')).toBe('esc')
    expect(insideAfter('esc', 'B')).toBe('text')
    expect(insideAfter('csi', '\x18')).toBe('text')
  })
})
