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
import { createEarlierReader, insideAfter, NEAR_TOP_LINES, ANSWER_WAIT_MS, WAITING_CHARS, WRITE_SLICE_CHARS, type EarlierHost, type ReaderTerminal } from '../../../src/renderer/components/terminal/terminalReader'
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
    /** Each question's `all`, and how many answers were sent. */
    asked: [] as boolean[],
    answered: 0,
    /** Frames the reader waited for. */
    frames: 0,
    onScreen: true,
    /** Run on each terminal made for the reader. */
    onMake: null as null | ((term: Terminal) => void),
    /** The longest text one write to a reader carried. */
    longest: 0,
    /** Each box laid over the live terminal: whether it holds the whole copy, the rows on view when it was first seen
     *  (null while never seen), and whether it is gone. */
    boxes: [] as Array<{ whole: boolean; seen: string[] | null; removed: boolean }>,
    held: false,
    loading: [] as boolean[],
    failed: 0,
    changed: 0,
    open: null as Terminal | null,
    /** Held while a mouse button is down in the pane. */
    released: Promise.resolve(),
    /** What the reader was asked to select, once it has a select. */
    selected: null as null | [number, number, number],
    /** Run as a box is laid over the live terminal. */
    onOpen: null as null | (() => void),
    /** Run at each time the reader gives the event loop back. */
    onYield: null as null | (() => void),
    log: [] as string[],
    /** The turns around the laying of a box: what was drawn, given back, opened, seen, waited for and removed. */
    steps: [] as string[],
    clipboard: [] as string[],
  }
  const deliver = (all = state.asked[state.asked.length - 1] ?? false): void => {
    state.answered++
    const c = copyOf(id, all)!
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
      term.write = (data: string | Uint8Array, done?: () => void) => {
        if (data !== '') { state.log.push('write'); state.longest = Math.max(state.longest, data.length) }
        else state.steps.push('drained')
        write(data, done)
      }
      term.resize = (c: number, r: number) => { state.log.push('size'); resize(c, r) }
      term.dispose = () => { entry.disposed = true; dispose() }
      Object.assign(term, { select: (col: number, row: number, length: number) => { state.selected = [col, row, length] } })
      state.onMake?.(term)
      return term as unknown as ReaderTerminal
    },
    open: (t, whole) => {
      const term = t as unknown as Terminal
      const box = { whole, seen: null as string[] | null, removed: false }
      state.boxes.push(box)
      state.steps.push('open')
      state.onOpen?.()
      return {
        show: () => { state.steps.push('show'); box.seen = viewRows(term); state.open = term },
        remove: () => { state.steps.push('remove'); box.removed = true; if (state.open === term) state.open = null },
      }
    },
    frame: async () => { state.frames++; state.steps.push('frame'); await tick() },
    onScreen: () => state.onScreen,
    request: (all) => { state.requests++; state.asked.push(all); if (!state.held) setTimeout(() => deliver(all), 0) },
    filter: (d) => d,
    aligns: !!o.aligns,
    row: () => o.conversation !== false,
    now: () => clock,
    yield: async () => { state.log.push('yield'); state.steps.push('yield'); state.onYield?.(); await tick() },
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
    /** A reader made since `before` was let go of, and no question waits for its answer. */
    over: (before: number): boolean => made.length > before && made[made.length - 1].disposed && state.requests === state.answered,
    /** Scrolled up, and the reader on view. */
    async open(row = 0): Promise<Terminal> {
      const before = made.length
      await api.scrollUp(row)
      await until(() => reader.shown() !== null || api.over(before))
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
      await until(() => api.over(before))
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

  it('a size sent before the copy\'s end has come, with nothing printed since: the console\'s paint that follows is drawn as the live terminal drew it', async () => {
    const rec = RECORDED_RESIZES[0]
    const [cols, rows] = rec.start.split('x').map(Number)
    const t = tab({ cols, rows, aligns: true })
    let text = ''
    for (let n = rec.firstLine - 900; n < rec.firstLine; n++) text += `long ${n} ${'y'.repeat(250)}\r\n`
    t.print(text)
    let answered = false
    for (const ev of rec.events) {
      if (ev.write !== undefined) t.print(expandRuns(ev.write))
      else if (ev.resize) {
        const [c, r] = ev.resize.split('x').map(Number)
        if (!answered) { t.state.held = true; await t.scrollUp(0) }
        await t.resize(c, r)
        // The answer comes after the size, before the console has painted at it.
        if (!answered) { answered = true; t.deliver(); t.state.held = false }
      }
    }
    await until(() => t.reader.shown() !== null)
    const shown = t.reader.shown() as unknown as Terminal
    await parsed(shown)
    await parsed(t.standard)
    equalToStandard(shown, t.standard)
    t.release()
  }, 60_000)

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
    const shown = await openWhole(t)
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
    const shown = await openWhole(t)
    expect(lines(shown)[0]).toBe(` ${EARLIER_NOT_HELD}`)
    expect(lines(shown).filter((l) => l.includes(EARLIER_NOT_HELD))).toHaveLength(1)
    equalToStandard(shown, t.standard, 1)
    t.release()
  }, 60_000)
})

// A terminal taken over at another size than its holder's: its replay is written at the holder's size and the tab put back (TerminalView.tsx). The
// reader takes such a chunk the same way, while it is being drawn and once it is on view.
describe('a replay at its holder\'s size that comes after the copy\'s end', () => {
  it('is drawn in the reader at that size and put back, as a terminal resized, written and resized back has it', async () => {
    const t = tab()
    for (let at = 1; at < 3000; at += 100) t.print(numbered(at, at + 99, 40))
    const holder = { cols: 120, rows: 24 }
    // The line wraps in the tab and not at the holder's size, so the step up and the write after it land elsewhere at the tab's own width.
    const replay = (word: string): string => `${'w'.repeat(100)}\x1b[1A\r${word}\x1b[1B\r\n`
    let came = false
    t.state.onYield = () => {
      if (came) return
      came = true
      t.reader.output(replay('WHILE'), holder)
    }
    const shown = await t.open()
    t.state.onYield = null
    expect(came, 'premise: the first replay came while the reader was being drawn').toBe(true)
    t.reader.output(replay('AFTER'), holder)
    for (const term of [t.live, t.standard]) {
      for (const word of ['WHILE', 'AFTER']) {
        await parsed(term)
        term.resize(holder.cols, holder.rows)
        term.write(replay(word))
        await parsed(term)
        term.resize(80, 24)
      }
    }
    await until(() => lines(shown).some((l) => l.includes('AFTER')))
    await parsed(shown)
    expect(lines(shown)).toEqual(lines(t.standard))
    expect([shown.cols, shown.rows]).toEqual([80, 24])
    t.release()
  })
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

  it('a first reading dropped because its tab was left is taken up when the tab is shown; a view at its bottom asks nothing', async () => {
    const t = tab()
    t.print(numbered(1, 3000))
    t.state.onScreen = false
    await t.scrollUp(0)
    await until(() => t.made.length === 1 && t.made[0].disposed)
    t.state.onScreen = true
    t.reader.shownAgain()
    for (let i = 0; i < 20; i++) await tick()
    expect(t.state.requests).toBe(2)
    await until(() => t.reader.shown() !== null)
    t.reader.close()
    t.live.scrollToBottom()
    t.print(numbered(3001, 3010))
    await parsed(t.live)
    t.reader.shownAgain()
    await tick()
    expect(t.state.requests).toBe(2)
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

/** A working row drawn again `n` times where it stands, three rows above the cursor, as an assistant at work draws it. */
const working = (n: number): string => Array.from({ length: n }, (_, i) => `\x1b[3A\r\x1b[38;2;215;119;87m\u273b\x1b[39m Working (${i % 100}s)\x1b[K\r\n\n\n`).join('')

/** The reader on view once it is no longer `old`. */
async function next(t: ReturnType<typeof tab>, old: Terminal): Promise<Terminal> {
  await until(() => t.reader.shown() !== null && (t.reader.shown() as unknown) !== old)
  const shown = t.reader.shown() as unknown as Terminal
  await parsed(shown)
  return shown
}

/** The person takes the view of the reader on view to its first line: the view moves, and the reader is told
 *  (terminal/personScroll.ts). */
function toTop(t: ReturnType<typeof tab>, shown: Terminal): void {
  shown.scrollToLine(0)
  t.reader.scrolled()
}

/** Scrolled up, then to that reader's own top: the reader of the whole copy. */
async function openWhole(t: ReturnType<typeof tab>): Promise<Terminal> {
  const part = await t.open()
  expect(t.state.boxes.at(-1)!.whole).toBe(false)
  toTop(t, part)
  return next(t, part)
}

/** More than 2 MiB and less than 10,000 lines, a line a row. */
function printLong(t: ReturnType<typeof tab>, from = 1, to = 9000): void {
  for (let at = from; at < to; at += 100) t.print(numbered(at, at + 99, 400))
}

describe('the newest part of the copy first, the whole of it from the reader\'s top', () => {
  it('at the top the whole copy is drawn in the reader\'s place, the line looked at where it was', async () => {
    const t = tab({ cols: 420 })
    printLong(t)
    const part = await t.open()
    expect(t.state.asked).toEqual([false])
    expect(t.state.boxes[0].whole).toBe(false)
    expect(lines(part).length).toBeLessThan(lines(t.standard).length)
    t.state.held = true
    toTop(t, part)
    await until(() => t.state.asked.length === 2)
    // More is coming: no row yet, and the newest part stays on view.
    expect(t.reader.atRow()).toBe(false)
    expect(t.reader.shown()).toBe(part as never)
    const before = viewRows(part)
    t.state.held = false
    t.deliver(true)
    const whole = await next(t, part)
    expect(t.state.asked).toEqual([false, true])
    expect(viewRows(whole)).toEqual(before)
    expect(t.state.boxes[1]).toMatchObject({ whole: true, seen: before, removed: false })
    expect(t.state.boxes[0].removed).toBe(true)
    expect(t.made[0].disposed).toBe(true)
    expect(lines(whole)).toEqual(lines(t.standard))
    // Its own top asks for nothing more.
    toTop(t, whole)
    await tick()
    expect(t.state.asked).toHaveLength(2)
    t.release()
  }, 60_000)

  it('its view at the first line by anything but the person asks for nothing more', async () => {
    const t = tab({ cols: 420 })
    printLong(t)
    const part = await t.open()
    // (Output that fills a reader moves its view up with the lines it trims; so does a size.)
    part.scrollToLine(0)
    for (let i = 0; i < 10; i++) await tick()
    expect(t.state.asked).toEqual([false])
    t.reader.scrolled()
    await next(t, part)
    expect(t.state.asked).toEqual([false, true])
    t.release()
  }, 60_000)

  it('a whole copy that no longer reaches further back leaves the newest part, and the line on view, where they are', async () => {
    const t = tab({ cols: 420 })
    printLong(t, 1, 6000)
    const part = await t.open()
    expect(t.state.boxes[0].whole).toBe(false)
    // Hours of one working row: the copy's bound now starts after the newest part's first line.
    const redraws = working(2000)
    for (let i = 0; i < 100; i++) t.print(redraws)
    await parsed(part)
    part.scrollToLine(0)
    const held = [viewRows(part), part.buffer.normal.length]
    t.reader.scrolled()
    // (One of the two readers goes: which one is the finding.)
    await until(() => t.made.length === 2 && t.made.some((m) => m.disposed))
    expect(t.state.asked).toEqual([false, true])
    expect(t.reader.shown()).toBe(part as never)
    expect([viewRows(part), part.buffer.normal.length]).toEqual(held)
    // Earlier output is gone, so its top offers the conversation; nothing further back can come, so it asks no more.
    expect(t.reader.atRow()).toBe(true)
    t.reader.scrolled()
    await tick()
    expect(t.state.asked).toHaveLength(2)
    t.release()
  }, 120_000)

  it('the box is laid in a turn of its own, after what came is drawn', async () => {
    const t = tab()
    for (let at = 1; at < 4000; at += 100) t.print(numbered(at, at + 99, 60))
    await t.open()
    expect(t.state.steps[t.state.steps.indexOf('open') - 1]).toBe('yield')
    t.release()
  })

  it('the reader it takes the place of is let go of a frame after the new one is seen', async () => {
    const t = tab({ cols: 420 })
    printLong(t)
    await openWhole(t)
    await until(() => t.state.boxes[0].removed)
    const seen = t.state.steps.lastIndexOf('show')
    const gone = t.state.steps.indexOf('remove')
    expect(gone).toBeGreaterThan(seen)
    expect(t.state.steps.slice(seen, gone)).toContain('frame')
    expect(t.made[0].disposed).toBe(true)
    t.release()
  }, 60_000)

  it('what comes while the whole copy is drawn is in it, none lost and none twice', async () => {
    const t = tab({ cols: 420 })
    printLong(t)
    const part = await t.open()
    let n = 0
    t.state.onYield = () => { if (n < 30) t.print(`while drawing ${++n}\r\n`) }
    toTop(t, part)
    const whole = await next(t, part)
    t.state.onYield = null
    t.print('after it\r\n')
    await tick()
    await parsed(whole)
    await parsed(t.standard)
    expect(n).toBeGreaterThan(3)
    expect(lines(whole)).toEqual(lines(t.standard))
    t.release()
  }, 60_000)

  it('the whole copy not read in time: the newest part stays on view and its top offers the conversation', async () => {
    const t = tab({ cols: 420 })
    printLong(t)
    const part = await t.open()
    t.state.held = true
    vi.useFakeTimers()
    toTop(t, part)
    await vi.advanceTimersByTimeAsync(ANSWER_WAIT_MS)
    vi.useRealTimers()
    expect(t.state.failed).toBe(1)
    expect(t.reader.shown()).toBe(part as never)
    expect(t.reader.atRow()).toBe(true)
    // Another notch there asks nothing; left and come back to, its top asks again.
    t.reader.scrolled()
    expect(t.state.asked).toHaveLength(2)
    part.scrollToLine(5)
    await tick()
    toTop(t, part)
    expect(t.state.asked).toHaveLength(3)
    t.release()
  }, 60_000)

  it('left while the whole copy is drawn: the newest part is kept, and it is asked for again when the tab is back', async () => {
    const t = tab({ cols: 420 })
    printLong(t)
    const part = await t.open()
    t.state.onScreen = false
    toTop(t, part)
    await until(() => t.made.length === 2 && t.made[1].disposed)
    expect(t.reader.shown()).toBe(part as never)
    t.state.onScreen = true
    t.reader.shownAgain()
    await next(t, part)
    expect(t.state.asked).toEqual([false, true, true])
    t.release()
  }, 60_000)

  it('a working row drawn again and again fills the newest part: the whole copy is read at once', async () => {
    const t = tab({ cols: 100 })
    t.print(numbered(1, 3000))
    t.print('working\r\n\r\n\r\n')
    const redraws = working(1000)
    for (let i = 0; i < 40; i++) t.print(redraws)
    t.print(numbered(3001, 3100))
    const shown = await t.open()
    expect(t.state.asked).toEqual([false, true])
    expect(t.state.boxes).toHaveLength(1)
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  }, 60_000)

  it('the whole copy holds nothing older either and has dropped text: the live terminal\'s top says so, and only there', async () => {
    const t = tab({ cols: 100 })
    t.print(numbered(1, 1500))
    t.print('working\r\n\r\n\r\n')
    const redraws = working(2000)
    for (let i = 0; i < 90; i++) t.print(redraws)
    t.print(numbered(1501, 1520))
    expect(copyOf(t.id)!.word).toBe('dropped')
    expect(t.reader.atLiveTop()).toBe(false)
    await t.scrollUp(0)
    await until(() => t.reader.atLiveTop())
    expect(t.state.asked).toEqual([false, true])
    expect(t.reader.shown()).toBeNull()
    expect(t.state.boxes).toEqual([])
    const told = t.state.changed
    t.live.scrollToBottom()
    expect(t.reader.atLiveTop()).toBe(false)
    expect(t.state.changed).toBeGreaterThan(told)
    t.live.scrollToLine(0)
    expect(t.reader.atLiveTop()).toBe(true)
    // It stays until a new answer says otherwise: a close (typing, Live) and a new question do not take it.
    t.reader.close()
    expect(t.reader.atLiveTop()).toBe(true)
    t.state.held = true
    t.print('one more\r\n')
    await t.scrollUp(0)
    expect(t.state.asked).toEqual([false, true, false])
    expect(t.reader.atLiveTop()).toBe(true)
    t.release()
  }, 120_000)
})

describe('while a mouse button is held in the pane', () => {
  const held = (t: ReturnType<typeof tab>): (() => void) => {
    let release!: () => void
    t.state.released = new Promise<void>((done) => { release = done })
    return release
  }

  it('what comes is drawn into the reader as it comes, and the reader opens when the button is let go', async () => {
    const t = tab()
    t.print(numbered(1, 2000))
    const release = held(t)
    await t.scrollUp(0)
    await until(() => t.made.length === 1 && lines(t.made[0].term).includes(' line 2000'))
    for (let at = 2001; at < 2600; at += 100) { t.print(numbered(at, at + 99)); await tick() }
    await until(() => lines(t.made[0].term).includes(' line 2600'))
    expect(t.reader.shown()).toBeNull()
    release()
    await until(() => t.reader.shown() !== null)
    const shown = t.reader.shown() as unknown as Terminal
    await parsed(shown)
    await parsed(t.standard)
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  })

  it('pressed while the box is laid: the reader is shown when the button is let go, with what came meanwhile', async () => {
    const t = tab()
    t.print(numbered(1, 2000))
    let release: (() => void) | null = null
    t.state.onOpen = () => { t.state.released = new Promise<void>((done) => { release = done }) }
    await t.scrollUp(0)
    await until(() => t.state.boxes.length === 1)
    t.print(numbered(2001, 2100))
    await until(() => lines(t.made[0].term).includes(' line 2100') || t.reader.shown() !== null)
    for (let i = 0; i < 5; i++) await tick()
    expect([t.reader.shown(), t.state.boxes[0].seen]).toEqual([null, null])
    release!()
    await until(() => t.reader.shown() !== null)
    const shown = t.reader.shown() as unknown as Terminal
    await parsed(shown)
    await parsed(t.standard)
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  })

  it('more waiting than it takes: the reader is given up, and can be asked for again', async () => {
    const t = tab()
    t.print(numbered(1, 2000))
    held(t)
    await t.scrollUp(0)
    await until(() => t.made.length === 1 && lines(t.made[0].term).includes(' line 2000'))
    const mib = 'x'.repeat(1024 * 1024)
    for (let i = 0; i <= WAITING_CHARS / mib.length; i++) t.reader.output(mib)
    await until(() => t.made[0].disposed)
    expect([t.reader.shown(), t.state.failed, t.state.loading.at(-1) ?? false]).toEqual([null, 0, false])
    t.state.released = Promise.resolve()
    await t.open()
    expect(t.state.requests).toBe(2)
    t.release()
  })
})

describe('where and when it is laid over the live terminal', () => {
  it('not seen until its view is on the live terminal\'s rows: before a frame, a scroll ends at its first line', async () => {
    const t = tab()
    t.print(numbered(1, 3000))
    // As xterm on screen until a frame after open(): the view has no scroll size, and a scroll goes to the first line.
    t.state.onMake = (term) => { const to = term.scrollToLine.bind(term); term.scrollToLine = (line: number) => to(t.state.frames < 2 ? 0 : line) }
    await t.scrollUp(40)
    const before = viewRows(t.live)
    await until(() => t.state.open !== null)
    expect(t.state.boxes[0].seen).toEqual(before)
    t.release()
  })

  it('a fill that ends with the tab off screen opens nothing, and leaves another tab\'s reader on view', async () => {
    const front = tab()
    const back = tab()
    front.print(numbered(1, 3000))
    back.print(numbered(1, 3000))
    await front.open()
    back.state.onScreen = false
    await back.scrollUp(0)
    await until(() => back.made.length === 1 && back.made[0].disposed)
    expect([back.reader.shown(), back.state.boxes.length]).toEqual([null, 0])
    expect(front.reader.shown()).not.toBeNull()
    back.state.onScreen = true
    await back.open()
    expect(front.reader.shown()).toBeNull()
    front.release()
    back.release()
  })

  it('a chunk of a megabyte is written to the reader in pieces', async () => {
    const t = tab()
    t.print(numbered(1, 1500))
    t.print(numbered(1501, 3000, 200))
    const shown = await t.open()
    expect(t.state.longest).toBeLessThanOrEqual(2 * WRITE_SLICE_CHARS)
    t.print(numbered(3001, 4200, 200))
    await tick()
    await until(() => lines(shown).some((l) => l.startsWith(' line 4200 ')))
    await parsed(shown)
    await parsed(t.standard)
    expect(t.state.longest).toBeLessThanOrEqual(2 * WRITE_SLICE_CHARS)
    expect(lines(shown)).toEqual(lines(t.standard))
    t.release()
  }, 60_000)
})
