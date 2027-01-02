/**
 * The earlier lines of a terminal (#848). A tab's terminal keeps 1,000 lines; main keeps the newest 8 MiB of the text
 * it sent it (src/main/session-copy.ts). When the person scrolls near the top (personScroll.ts), this asks for that
 * copy, draws it in a second terminal of READ_BACK_LINES lines, and lays it over the live one at the same place, read
 * only.
 *
 * THE NEWEST PART FIRST. The first question is answered with the newest 2 MiB, so the lines come quickly. Reaching the
 * top of that reader while the copy has more draws the whole copy in a second reader, hidden until it can take the
 * first one's place with the line being looked at where it was; one that holds less than the first is let go of. When
 * the newest part holds nothing older than the live terminal does (a working row drawn again and again fills it), the
 * whole copy is read at once; when that holds nothing older either and has dropped text, the live terminal's own top
 * says so (`atLiveTop`).
 *
 * The live terminal is never cleared, reset or filled from the front. The second one is let go of at its bottom, by the
 * Live button, by typing, when the program takes the alternate screen, at the view's end, and when another tab opens
 * one: one is on view in the window at a time.
 *
 * WHAT THE OLD TEXT MAY NOT DO in it: turn mouse tracking on (the wheel scrolls it and the pointer selects in it), write
 * the clipboard (OSC 52 is taken and dropped), answer a query or send anything (its onData is joined to nothing).
 *
 * This file knows xterm's public API only and no DOM: the view gives it the terminal to lay it over, how to make and
 * show the second one, and the toast.
 */
import type { EarlierEnd, EarlierPart } from '../../../shared/earlier-output'
import { EARLIER_FIRST_BYTES, EARLIER_NOT_HELD, EARLIER_PART_BYTES, readEarlierMessage } from '../../../shared/earlier-output'
import { READ_BACK_LINES } from '../../../shared/terminal-scrollback'
import { createConsoleRepaintAligner, REPAINT_WINDOW_MS, type ConsoleRepaintAligner, type RepaintLine, type RepaintTerminal } from './consoleRepaint'

/** Ask for the earlier lines when the view is this close to the live terminal's top. */
export const NEAR_TOP_LINES = 100
/** How far from the same distance to the end the first rows on view are looked for. */
export const PLACE_SEARCH_ROWS = 50
/** An ask with no answer after this has failed. */
export const ANSWER_WAIT_MS = 10_000
/** The lines a change of width takes over (xterm wraps every line it holds again, in one step). Lowered only if the
 *  longest task of a full fill is measured over 200 ms. */
export const CARRIED_LINES = READ_BACK_LINES
/** The window's own lines kept for the next reader. */
const OWN_LINES = 100
/** A longer text is written to a reader in pieces of this many characters, so no one write holds the window (a
 *  helper's replay can be megabytes). */
export const WRITE_SLICE_CHARS = 64 * 1024
/** What may wait to be drawn into a reader not yet on view, in characters; past it that reader is given up. */
export const WAITING_CHARS = 16 * 1024 * 1024
/** The modes that make a program's mouse its own (DECSET). */
const MOUSE_MODES = new Set([9, 1000, 1001, 1002, 1003, 1004, 1005, 1006, 1015, 1016])
/** Turns every kind of mouse tracking off in xterm 6. */
const MOUSE_OFF = '\x1b[?1000l'

interface Buffer {
  readonly length: number
  readonly baseY: number
  readonly viewportY: number
  getLine(y: number): RepaintLine | undefined
}

/** What the reader needs of a terminal: xterm's public API, the app's and @xterm/headless's alike. */
export type ReaderTerminal = RepaintTerminal & {
  readonly buffer: RepaintTerminal['buffer'] & { readonly normal: Buffer }
  readonly modes: { readonly mouseTrackingMode: string }
  readonly parser: {
    registerCsiHandler(id: { prefix?: string; final: string }, callback: (params: (number | number[])[]) => boolean): { dispose(): void }
    registerOscHandler(ident: number, callback: (data: string) => boolean): { dispose(): void }
  }
  options: { scrollback?: number }
  onScroll(callback: () => void): { dispose(): void }
  scrollPages(pages: number): void
  dispose(): void
}

/** A reader laid over the live terminal. */
export interface ReaderPlace {
  /** It is seen from here. */
  show(): void
  remove(): void
}

export interface EarlierHost {
  /** The tab's terminal. */
  live: ReaderTerminal
  /** Resolves once the live terminal has parsed what it was given. */
  liveParsed(): Promise<void>
  /** A terminal with the live one's looks, `scrollback` lines, not shown yet. */
  make(scrollback: number): ReaderTerminal
  /** Lays `term` over the live one, not seen until `show`. `whole`: it holds the whole copy. */
  open(term: ReaderTerminal, whole: boolean): ReaderPlace
  /** Asks main for the tab's copy (pty:earlier): its newest part, or `all` of it. */
  request(all: boolean): void
  /** The live one's filter of output, or none. */
  filter(data: string): string
  /** Whether the Windows console repaint aligner works here, as for the live one. */
  aligns: boolean
  /** Whether a row "Earlier in this conversation" stands at the reader's top. */
  row(): boolean
  /** The clock of the copy's blocks (Date.now). */
  now(): number
  /** Gives the event loop back. */
  yield(): Promise<void>
  /** Resolves at the next frame drawn, or after a short while when none comes (a window that is not drawn). */
  frame(): Promise<void>
  /** Whether the tab is on screen. */
  onScreen(): boolean
  /** Resolves while no mouse button is held in the pane (a drag in progress is left to finish). */
  released(): Promise<void>
  /** How long an ask waits before the tab says it is loading. */
  appearMs: number
  loading(on: boolean): void
  failed(): void
  /** A reader was shown or let go, its top was reached or left, or the live terminal's top has something to say. */
  changed(): void
}

export interface EarlierReader {
  /** The person took the view up (personScroll.ts): asks for the earlier lines near the live terminal's top, or, at the
   *  first line of a reader of the copy's newest part, for the whole copy. */
  scrolled(): void
  /** What main sent on the tab's earlier-lines channel. */
  message(raw: unknown): void
  /** A chunk the tab was sent, as it came; `holder` for a replay drawn at its holder's size. */
  output(data: string, holder?: { cols: number; rows: number } | null): void
  /** A line the window wrote into the terminal itself. */
  ownLine(line: string): void
  /** A size went to the program: the console's paint may follow. */
  noteResize(): void
  /** The tab's terminal has this size now. */
  sized(cols: number, rows: number): void
  /** The reader on view, or null. */
  shown(): ReaderTerminal | null
  /** Whether the row "Earlier in this conversation" stands now: a reader on view with no more to draw, at its first
   *  line. */
  atRow(): boolean
  /** Whether the live terminal's top says earlier output is not held: the last answer of the whole copy held nothing
   *  older than the live terminal does and had dropped text, and the view is at its first line. */
  atLiveTop(): boolean
  /** The tab is on screen again: what was dropped while it was away is asked for again. */
  shownAgain(): void
  close(): void
  dispose(): void
}

type Later =
  | { kind: 'chunk'; data: string; holder: { cols: number; rows: number } | null }
  | { kind: 'line'; line: string }
  | { kind: 'note' }
  | { kind: 'size'; cols: number; rows: number }

/** Whether the text so far ends inside an escape sequence, and which. */
export type Inside = 'text' | 'esc' | 'csi' | 'osc' | 'string'

export function insideAfter(state: Inside, text: string): Inside {
  let s = state
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c === 0x1b) s = 'esc'
    else if (c === 0x18 || c === 0x1a || c === 0x9c) s = 'text'
    else if (c === 0x9b) s = 'csi'
    else if (c === 0x9d) s = 'osc'
    else if (c === 0x90 || c === 0x98 || c === 0x9e || c === 0x9f) s = 'string'
    else if (s === 'esc') {
      if (c === 0x5b) s = 'csi'
      else if (c === 0x5d) s = 'osc'
      else if (c === 0x50 || c === 0x58 || c === 0x5e || c === 0x5f) s = 'string'
      else if (c >= 0x30) s = 'text'
    } else if (s === 'csi') {
      if (c >= 0x40 && c <= 0x7e) s = 'text'
    } else if (s === 'osc' && c === 0x07) s = 'text'
  }
  return s
}

/** The reader in the window: opening one lets the last one go. */
let onView: { close(): void } | null = null

/** The second terminal, with what it may not do and its ordered write. */
interface Drawn {
  term: ReaderTerminal
  aligner: ConsoleRepaintAligner | null
  /** The time the aligner reads: a block's while the copy is drawn, else now. */
  at: number | null
  /** The tab's size as this reader's writes go: its own, not a replay's holder's. */
  size: { cols: number; rows: number }
  /** When the aligner was last told of a size. */
  notedAt: number
  write(text: string, asIs?: boolean): Promise<void>
}

function draw(host: EarlierHost, size: { cols: number; rows: number }): Drawn {
  // One line more than is read back, for the row at the top to stand on.
  const term = host.make(READ_BACK_LINES + 1)
  // A list of mouse modes only is taken and does nothing, wherever the chunks were cut.
  term.parser.registerCsiHandler({ prefix: '?', final: 'h' }, (params) => params.length > 0 && params.every((p) => typeof p === 'number' && MOUSE_MODES.has(p)))
  // No old text reaches the clipboard again.
  term.parser.registerOscHandler(52, () => true)
  let inside: Inside = 'text'
  let queued = 0
  const d: Drawn = {
    term,
    aligner: null,
    at: null,
    size,
    notedAt: Number.NEGATIVE_INFINITY,
    write: (text, asIs = false) => new Promise<void>((resolve) => {
      inside = insideAfter(inside, text)
      queued++
      const parsed = (): void => {
        queued--
        // A list that names another mode too is let through, for that mode; the mouse goes off again after it, once
        // nothing waits and the text does not end inside a sequence a reset would break.
        if (queued === 0 && inside === 'text' && term.modes.mouseTrackingMode !== 'none') term.write(MOUSE_OFF)
        resolve()
      }
      if (d.aligner) d.aligner.write(text, parsed, asIs)
      else term.write(text, parsed)
    }),
  }
  if (host.aligns) d.aligner = createConsoleRepaintAligner(term, { now: () => d.at ?? host.now() })
  return d
}

/** A long text in pieces, each parsed before the event loop is given back and the next is written. */
async function writeInPieces(host: EarlierHost, d: Drawn, text: string, asIs: boolean): Promise<void> {
  for (let i = 0; i < text.length; i += WRITE_SLICE_CHARS) {
    if (i > 0) await host.yield()
    await d.write(text.slice(i, i + WRITE_SLICE_CHARS), asIs)
  }
}

const long = (text: string): boolean => text.length > 2 * WRITE_SLICE_CHARS

/** The copy's parts as the chunks they were written in, with the sizes and marks of each. */
function chunksOf(parts: EarlierPart[]): EarlierPart[] {
  const out: EarlierPart[] = []
  for (const p of parts) {
    const last = out[out.length - 1]
    if (last?.more) out[out.length - 1] = { ...last, text: last.text + p.text, more: p.more }
    else out.push(p)
  }
  return out
}

function change(term: ReaderTerminal, cols: number, rows: number): boolean {
  if (term.cols === cols && term.rows === rows) return false
  if (term.cols !== cols && CARRIED_LINES < READ_BACK_LINES) {
    term.options.scrollback = CARRIED_LINES
    term.resize(cols, rows)
    term.options.scrollback = READ_BACK_LINES + 1
  } else term.resize(cols, rows)
  return true
}

const rowText = (buf: Buffer, y: number): string => buf.getLine(y)?.translateToString(true) ?? ''

/** Where the reader's view starts so that it shows what the live one shows: the same distance from the end, made exact
 *  by the first rows on view, looked for within PLACE_SEARCH_ROWS of it. */
export function placeIn(reader: ReaderTerminal, live: ReaderTerminal): number {
  const lb = live.buffer.normal
  const rb = reader.buffer.normal
  const target = rb.length - (lb.length - lb.viewportY)
  let first = 0
  while (first < live.rows - 1 && rowText(lb, lb.viewportY + first).trim() === '') first++
  const wanted = [0, 1, 2].map((i) => rowText(lb, lb.viewportY + first + i))
  for (let d = 0; d <= PLACE_SEARCH_ROWS; d++) {
    for (const at of d === 0 ? [target] : [target - d, target + d]) {
      if (at >= 0 && wanted.every((t, i) => rowText(rb, at + first + i) === t)) return at
    }
  }
  return Math.max(0, target)
}

/** A reader on view. */
interface View {
  d: Drawn
  place: ReaderPlace
  word: EarlierEnd['word']
  /** The copy has older text than this one was drawn from. */
  partial: boolean
  /** The whole copy was asked for from here and did not come. */
  noMore: boolean
  atTop: boolean
  /** What the tab gets, drawn into it in order. */
  running: Promise<void>
}

/** A question to main and the reader drawn from its answer. */
interface Job {
  all: boolean
  parts: EarlierPart[]
  /** What came after the copy's end, from the moment the answer was whole. */
  later: Later[] | null
  /** The characters of `later` not drawn yet. */
  waiting: number
  wake: (() => void) | null
  d: Drawn | null
  place: ReaderPlace | null
}

const encoder = new TextEncoder()

export function createEarlierReader(host: EarlierHost): EarlierReader {
  let disposed = false
  let view: View | null = null
  let job: Job | null = null
  /** Asks whose end has not come: an earlier ask's answer comes first. */
  let outstanding = 0
  /** When the view last told of a size sent to the program. */
  let notedAt = Number.NEGATIVE_INFINITY
  /** The characters the tab has been sent, as this view got them. */
  let received = 0
  /** `received` when the last answer held nothing older: not asked again until more came. */
  let nothingAt: number | null = null
  /** The live terminal's top has earlier output to speak of, and what it said last (`atLiveTop`). */
  let note = false
  let noteSaid = false
  const own: Array<{ at: number; line: string }> = []
  let loadingSaid = false
  let loadingTimer: ReturnType<typeof setTimeout> | null = null
  let answerTimer: ReturnType<typeof setTimeout> | null = null

  const stopWaiting = (): void => {
    if (loadingTimer) clearTimeout(loadingTimer)
    if (answerTimer) clearTimeout(answerTimer)
    loadingTimer = answerTimer = null
    if (loadingSaid) { loadingSaid = false; host.loading(false) }
  }

  const letGo = (d: Drawn | null, place: ReaderPlace | null): void => {
    try { place?.remove() } catch { /* the pane went meanwhile */ }
    try { d?.term.dispose() } catch { /* already gone */ }
  }

  const atLiveTop = (): boolean => {
    const buf = host.live.buffer
    return note && !view && buf.active.type !== 'alternate' && buf.normal.viewportY === 0
  }
  /** The live terminal's top has something else to say than last time. */
  const tellTop = (): void => {
    const now = atLiveTop()
    if (now === noteSaid) return
    noteSaid = now
    host.changed()
  }

  /** The question under way ends with nothing more shown; a reader on view stays. */
  const dropJob = (): void => {
    const j = job
    if (!j) return
    job = null
    stopWaiting()
    letGo(j.d, j.place)
    j.wake?.()
  }

  const close = (): void => {
    dropJob()
    const v = view
    view = null
    if (onView === me) onView = null
    // What the live top says stays; whether it is on view is read again (the program took the screen).
    if (!v) { tellTop(); return }
    letGo(v.d, v.place)
    noteSaid = atLiveTop()
    host.changed()
  }

  const failView = (): void => {
    close()
    host.failed()
  }
  const failJob = (): void => {
    dropJob()
    if (view) { view.noMore = true; host.changed() }
    host.failed()
  }

  /** One of what came after the copy, in order. Text is queued at once (xterm keeps the order); a size, a note, a
   *  replay at its holder's size or a long text waits for the text before it, and what follows waits for it. */
  const take = (d: Drawn, item: Later): void | Promise<void> => {
    if (item.kind === 'line') { void d.write(`${item.line}\r\n`); return }
    if (item.kind === 'chunk' && !item.holder) {
      const text = host.filter(item.data)
      // The console's paint after a size is one write, as the live terminal had it: the aligner reads it whole.
      if (!long(text) || (d.aligner && host.now() - d.notedAt < REPAINT_WINDOW_MS)) { void d.write(text); return }
      return writeInPieces(host, d, text, false)
    }
    return d.write('').then(async () => {
      if (item.kind === 'note') { d.aligner?.noteResize(); d.notedAt = host.now() }
      else if (item.kind === 'size') { d.size = { cols: item.cols, rows: item.rows }; change(d.term, item.cols, item.rows) }
      else {
        const at = item.holder as { cols: number; rows: number }
        change(d.term, at.cols, at.rows)
        await writeInPieces(host, d, host.filter(item.data), true)
        change(d.term, d.size.cols, d.size.rows)
      }
    })
  }

  /** What has come so far, then waits until it is parsed. */
  const drain = async (d: Drawn, j: Job): Promise<void> => {
    const items = (j.later as Later[]).splice(0)
    j.waiting = 0
    for (const item of items) await take(d, item)
    await d.write('')
  }

  /** While a mouse button is held in the pane (a drag in progress is left to finish), what comes is drawn into the
   *  reader being made. Answers at once, with false, when none is held. */
  const waitIfHeld = async (d: Drawn, j: Job, gone: () => boolean): Promise<boolean> => {
    let free = false
    const released = host.released().then(() => { free = true })
    // Already free: the line above has run before this goes on.
    await Promise.resolve()
    if (free) return false
    while (!free && !gone()) {
      if ((j.later as Later[]).length === 0) await Promise.race([released, new Promise<void>((wake) => { j.wake = wake })])
      else await drain(d, j)
    }
    j.wake = null
    return true
  }

  const follow = (v: View, item: Later): void => {
    v.running = v.running.then(() => (view === v ? take(v.d, item) : undefined)).catch(() => { if (view === v) failView() })
  }

  /** What the tab gets or is told, for the reader on view and for the one being drawn. */
  const pass = (item: Later): void => {
    const j = job
    if (j?.later) {
      j.later.push(item)
      if (item.kind === 'chunk') j.waiting += item.data.length
      if (j.waiting > WAITING_CHARS) dropJob()
      else j.wake?.()
    }
    if (view) follow(view, item)
  }

  const ask = (all: boolean): void => {
    const j: Job = { all, parts: [], later: null, waiting: 0, wake: null, d: null, place: null }
    job = j
    outstanding++
    if (!loadingTimer && !loadingSaid) loadingTimer = setTimeout(() => { loadingTimer = null; loadingSaid = true; host.loading(true) }, host.appearMs)
    if (answerTimer) clearTimeout(answerTimer)
    answerTimer = setTimeout(() => { answerTimer = null; outstanding = 0; if (job === j) failJob() }, ANSWER_WAIT_MS)
    host.request(all)
  }

  /** The user went back down, or the program took the screen, while the reader was made. */
  const wentBack = (): boolean => {
    const live = host.live.buffer.normal
    return (live.baseY > 0 && live.viewportY >= live.baseY) || host.live.buffer.active.type === 'alternate'
  }

  const fill = async (j: Job, got: EarlierPart[], end: EarlierEnd, endAt: number, lines: typeof own, size: { cols: number; rows: number }): Promise<void> => {
    const gone = (): boolean => disposed || job !== j
    /** The reader this one takes the place of. */
    const old = view
    // The answer to a first question is the newest whole pieces of no more than EARLIER_FIRST_BYTES: one that near
    // that size may have older text behind it.
    const partial = !j.all && got.reduce((n, p) => n + encoder.encode(p.text).length, 0) > EARLIER_FIRST_BYTES - 2 * EARLIER_PART_BYTES
    const d = draw(host, size)
    j.d = d
    const hasRow = host.row()
    // The row "Earlier in this conversation" stands on a line of its own; with no row, a copy whose oldest text is gone
    // says so on its first line. Not while the copy has more than this.
    let added = 0
    if (!partial && end.word !== 'whole' && hasRow) { await d.write('\r\n', true); added = 1 }
    else if (!partial && end.word === 'dropped') { await d.write(`${EARLIER_NOT_HELD}\r\n`, true); added = 1 }
    if (end.alternate) await d.write('\x1b[?1049h', true)
    const chunks = chunksOf(got)
    const total = chunks.reduce((n, c) => n + c.text.length, 0)
    // Each of the window's own lines at its distance from the copy's end.
    const placed = lines.map((l) => ({ pos: total - (endAt - l.at), line: l.line })).filter((l) => l.pos >= 0)
    let next = 0
    let offset = 0
    /** The end of the repaint window of the newest size among the copy's blocks. */
    let windowEnd = 0
    for (const c of chunks) {
      await host.yield()
      if (gone()) return
      if (change(d.term, c.cols, c.rows)) {
        await host.yield()
        if (gone()) return
      }
      d.at = c.at
      if (c.sized) { d.aligner?.noteResize(); windowEnd = c.at + REPAINT_WINDOW_MS }
      // Inside a repaint window the chunk is one write: the aligner reads the console's paint whole.
      const whole = !c.asIs && d.aligner !== null && c.at < windowEnd
      const put = async (text: string): Promise<void> => {
        const filtered = host.filter(text)
        if (whole || !long(filtered)) await d.write(filtered, c.asIs)
        else await writeInPieces(host, d, filtered, c.asIs)
      }
      let from = 0
      while (next < placed.length && placed[next].pos < offset + c.text.length) {
        const cut = Math.max(from, placed[next].pos - offset)
        if (cut > from) await put(c.text.slice(from, cut))
        await d.write(`${placed[next].line}\r\n`)
        from = cut
        next++
      }
      if (from < c.text.length) await put(c.text.slice(from))
      offset += c.text.length
      if (gone()) return
    }
    while (next < placed.length) await d.write(`${placed[next++].line}\r\n`)
    d.at = null
    await host.yield()
    if (gone()) return
    change(d.term, d.size.cols, d.size.rows)
    // What came after the copy's end. What still comes while this waits is drawn once it is on view, so a program that
    // prints without pause does not hold it back.
    await drain(d, j)
    if (gone()) return
    await host.liveParsed()
    if (!(await waitIfHeld(d, j, gone)) && (j.later as Later[]).length > 0) await drain(d, j)
    if (gone()) return
    if (!old) {
      // Nothing older than the live one holds: the whole copy at once when this was its newest part, else nothing.
      if (d.term.buffer.normal.length - added <= host.live.buffer.normal.length) {
        if (partial) {
          job = null
          letGo(d, null)
          ask(true)
          return
        }
        nothingAt = received
        dropJob()
        note = end.word === 'dropped'
        tellTop()
        return
      }
      if (wentBack()) { dropJob(); return }
    } else {
      // A copy that holds less than the reader on view (what came since has pushed its start out): that reader stays,
      // its line on view with it, and asks for no more.
      await old.running
      await old.d.write('')
      if (gone()) return
      if (d.term.buffer.normal.length - added < old.d.term.buffer.normal.length) {
        old.partial = false
        old.word = end.word
        dropJob()
        host.changed()
        return
      }
    }
    // The box is laid in a task of its own: xterm builds its screen there and the browser styles it, which is long on
    // a page that draws without the GPU.
    await host.yield()
    if (gone()) return
    // A tab not on screen is given no reader, and takes nobody else's.
    if (!host.onScreen()) { dropJob(); return }

    // Laid over, unseen, until its view is where the one it covers is: the view has no scroll size until a frame after
    // it is laid, and a scroll before then ends at its first line.
    j.place = host.open(d.term, !partial)
    const from = old ? old.d.term : host.live
    let at = 0
    for (;;) {
      await host.frame()
      if (gone()) return
      if (old) await old.running
      await drain(d, j)
      if (!old) await host.liveParsed()
      if (gone()) return
      if (!host.onScreen() || (!old && wentBack())) { dropJob(); return }
      at = Math.min(placeIn(d.term, from), d.term.buffer.normal.baseY)
      d.term.scrollToLine(at)
      if (d.term.buffer.normal.viewportY !== at) continue
      // A button pressed while the box was laid: it is shown once the button is let go, placed again for what came
      // meanwhile.
      if (!(await waitIfHeld(d, j, gone))) break
      if (gone()) return
    }
    const selection = from.hasSelection?.() ? from.getSelectionPosition?.() : undefined
    const moved = at - from.buffer.normal.viewportY
    if (!old) {
      if (onView && onView !== me) onView.close()
      onView = me
    }
    const full = d.term.buffer.normal.length >= d.term.rows + READ_BACK_LINES + 1
    const v: View = { d, place: j.place, word: end.word, partial: partial && !full, noMore: false, atTop: false, running: Promise.resolve() }
    v.place.show()
    view = v
    note = false
    job = null
    stopWaiting()
    // The one it takes the place of lies under it, and is let go of a frame later, in a task of its own.
    if (old) void host.frame().then(() => letGo(old.d, old.place))
    // A selection made in the terminal it covers stays on its text.
    if (selection) d.term.select?.(selection.start.x, selection.start.y + moved, (selection.end.y - selection.start.y) * host.live.cols + selection.end.x - selection.start.x)
    let above = d.term.buffer.normal.viewportY < d.term.buffer.normal.baseY
    d.term.onScroll(() => {
      if (view !== v) return
      const buf = d.term.buffer.active
      if (buf.viewportY < buf.baseY) above = true
      // Back at its bottom: it is let go of, and the live one shows its own.
      else if (above) { host.live.scrollToLine(host.live.buffer.normal.baseY); close(); return }
      const top = buf.viewportY === 0
      if (top === v.atTop) return
      v.atTop = top
      // Left, its top asks again after a whole copy that did not come.
      if (!top) v.noMore = false
      host.changed()
    })
    v.atTop = d.term.buffer.active.viewportY === 0
    for (const item of (j.later as Later[]).splice(0)) follow(v, item)
    host.changed()
    if (v.atTop && v.partial) ask(true)
  }

  const topListener = host.live.onScroll(() => { if (note) tellTop() })

  const me: EarlierReader = {
    scrolled: () => {
      if (disposed || job) return
      if (view) {
        if (view.partial && !view.noMore && view.d.term.buffer.active.viewportY === 0) ask(true)
        return
      }
      const buf = host.live.buffer.active
      if (buf.type === 'alternate' || buf.viewportY > NEAR_TOP_LINES || nothingAt === received) return
      ask(false)
    },
    message: (raw) => {
      const msg = readEarlierMessage(raw)
      if (!msg || disposed) return
      if (msg.kind === 'part') {
        if (job && !job.later) job.parts.push(msg)
        return
      }
      if (outstanding > 0) outstanding--
      const j = job
      if (!j || j.later) return
      // An earlier ask's answer (its reader was let go of): this ask's own follows.
      if (outstanding > 0) { j.parts = []; return }
      if (answerTimer) clearTimeout(answerTimer)
      answerTimer = null
      const got = j.parts
      j.parts = []
      // Everything after this message is new; the copy ends where it starts. A size told before it, with nothing
      // printed since, has no block of the copy to say it: the aligner is told of it here.
      const unsaid = host.now() - notedAt < REPAINT_WINDOW_MS && !got.some((p) => p.sized && p.at >= notedAt)
      j.later = unsaid ? [{ kind: 'note' }] : []
      void fill(j, got, msg, received, own.slice(), { cols: host.live.cols, rows: host.live.rows }).catch(() => { if (job === j) failJob() })
    },
    output: (data, holder = null) => {
      received += data.length
      pass({ kind: 'chunk', data, holder })
    },
    ownLine: (line) => {
      own.push({ at: received, line })
      if (own.length > OWN_LINES) own.shift()
      pass({ kind: 'line', line })
    },
    noteResize: () => { notedAt = host.now(); pass({ kind: 'note' }) },
    sized: (cols, rows) => pass({ kind: 'size', cols, rows }),
    shown: () => view?.d.term ?? null,
    atRow: () => {
      if (!view || job || !host.row() || view.d.term.buffer.active.viewportY !== 0) return false
      if (view.partial) return view.noMore
      return view.word !== 'whole' || view.d.term.buffer.normal.length >= view.d.term.rows + READ_BACK_LINES + 1
    },
    atLiveTop,
    shownAgain: () => {
      if (disposed || job) return
      if (view) {
        if (view.partial && view.atTop) { view.noMore = false; ask(true) }
        return
      }
      // Scrolled up with nothing over it: the reading was dropped while the tab was away, or did not come.
      const buf = host.live.buffer.active
      if (buf.viewportY < buf.baseY) me.scrolled()
    },
    close,
    dispose: () => { disposed = true; topListener.dispose(); close() },
  }
  return me
}
