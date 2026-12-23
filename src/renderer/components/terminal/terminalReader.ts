/**
 * The earlier lines of a terminal (#848). A tab's terminal keeps 1,000 lines; main keeps the newest 2 MiB of the text
 * it sent it (src/main/session-copy.ts). When the user scrolls near the top, this asks for that copy, draws it in a
 * second terminal of READ_BACK_LINES lines, and lays it over the live one at the same place, read only.
 *
 * The live terminal is never cleared, reset or filled from the front. The second one is let go of at its bottom, by the
 * Live button, by typing, when the program takes the alternate screen, at the view's end, and when another tab opens
 * one: there is one in the window at a time.
 *
 * WHAT THE OLD TEXT MAY NOT DO in it: turn mouse tracking on (the wheel scrolls it and the pointer selects in it), write
 * the clipboard (OSC 52 is taken and dropped), answer a query or send anything (its onData is joined to nothing).
 *
 * This file knows xterm's public API only and no DOM: the view gives it the terminal to lay it over, how to make and
 * show the second one, and the toast.
 */
import type { EarlierEnd, EarlierPart } from '../../../shared/earlier-output'
import { EARLIER_NOT_HELD, readEarlierMessage } from '../../../shared/earlier-output'
import { READ_BACK_LINES } from '../../../shared/terminal-scrollback'
import { createConsoleRepaintAligner, type ConsoleRepaintAligner, type RepaintLine, type RepaintTerminal } from './consoleRepaint'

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

export interface EarlierHost {
  /** The tab's terminal. */
  live: ReaderTerminal
  /** Resolves once the live terminal has parsed what it was given. */
  liveParsed(): Promise<void>
  /** A terminal with the live one's looks, `scrollback` lines, not shown yet. */
  make(scrollback: number): ReaderTerminal
  /** Shows `term` over the live one; returns how to take it away again. */
  open(term: ReaderTerminal): () => void
  /** Asks main for the tab's copy (pty:earlier). */
  request(): void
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
  /** Resolves while no mouse button is held in the pane (a drag in progress is left to finish). */
  released(): Promise<void>
  /** How long an ask waits before the tab says it is loading. */
  appearMs: number
  loading(on: boolean): void
  failed(): void
  /** The reader was shown or let go, or its top was reached or left. */
  changed(): void
}

export interface EarlierReader {
  /** The user scrolled: asks for the earlier lines when the view is near the live terminal's top. */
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
  /** Whether the row "Earlier in this conversation" stands now: a reader on view, at its first line. */
  atRow(): boolean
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
  write(text: string, asIs?: boolean): Promise<void>
}

function draw(host: EarlierHost): Drawn {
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

export function createEarlierReader(host: EarlierHost): EarlierReader {
  let state: 'idle' | 'asking' | 'filling' | 'open' = 'idle'
  let disposed = false
  /** Advanced by every close: a fill for an earlier one stops. */
  let generation = 0
  /** Asks whose end has not come: an earlier ask's answer comes first. */
  let outstanding = 0
  let parts: EarlierPart[] = []
  let later: Later[] = []
  /** The characters the tab has been sent, as this view got them. */
  let received = 0
  /** `received` when the last answer held nothing older: not asked again until more came. */
  let nothingAt: number | null = null
  const own: Array<{ at: number; line: string }> = []
  let drawn: Drawn | null = null
  let takeAway: (() => void) | null = null
  let word: EarlierEnd['word'] = 'whole'
  /** The tab's size as the reader's writes go: its own, not a replay's holder's. */
  let size = { cols: 0, rows: 0 }
  let atTop = false
  let loadingSaid = false
  let loadingTimer: ReturnType<typeof setTimeout> | null = null
  let answerTimer: ReturnType<typeof setTimeout> | null = null

  const stopWaiting = (): void => {
    if (loadingTimer) clearTimeout(loadingTimer)
    if (answerTimer) clearTimeout(answerTimer)
    loadingTimer = answerTimer = null
    if (loadingSaid) { loadingSaid = false; host.loading(false) }
  }

  const close = (): void => {
    generation++
    stopWaiting()
    parts = []
    later = []
    const was = state
    state = 'idle'
    atTop = false
    try { takeAway?.() } catch { /* the pane went meanwhile */ }
    takeAway = null
    try { drawn?.term.dispose() } catch { /* already gone */ }
    drawn = null
    if (onView === me) onView = null
    if (was === 'open') host.changed()
  }

  const fail = (): void => {
    close()
    host.failed()
  }

  /** One of what came after the copy, in order. Text is queued at once (xterm keeps the order); a size, a note or a
   *  replay at its holder's size waits for the text before it, and what follows waits for it. */
  const take = (d: Drawn, item: Later): void | Promise<void> => {
    if (item.kind === 'line') { void d.write(`${item.line}\r\n`); return }
    if (item.kind === 'chunk' && !item.holder) { void d.write(host.filter(item.data)); return }
    return d.write('').then(async () => {
      if (item.kind === 'note') d.aligner?.noteResize()
      else if (item.kind === 'size') { size = { cols: item.cols, rows: item.rows }; change(d.term, item.cols, item.rows) }
      else {
        const at = item.holder as { cols: number; rows: number }
        change(d.term, at.cols, at.rows)
        await d.write(host.filter(item.data), true)
        change(d.term, size.cols, size.rows)
      }
    })
  }

  /** What has come so far, then waits until it is parsed. */
  const drain = async (d: Drawn): Promise<void> => {
    for (const item of later.splice(0)) await take(d, item)
    await d.write('')
  }

  /** While the reader is on view: what the tab gets is drawn in it too, in order. */
  let running: Promise<void> = Promise.resolve()
  const follow = (item: Later): void => {
    const d = drawn
    if (!d) return
    running = running.then(() => (drawn === d ? take(d, item) : undefined)).catch(() => { if (drawn === d) fail() })
  }

  const fill = async (got: EarlierPart[], end: EarlierEnd, endAt: number, lines: typeof own): Promise<void> => {
    const mine = generation
    const gone = (): boolean => disposed || generation !== mine
    const d = draw(host)
    drawn = d
    word = end.word
    const hasRow = host.row()
    // The row "Earlier in this conversation" stands on a line of its own; with no row, a copy whose oldest text is gone
    // says so on its first line.
    let added = 0
    if (end.word !== 'whole' && hasRow) { await d.write('\r\n', true); added = 1 }
    else if (end.word === 'dropped') { await d.write(`${EARLIER_NOT_HELD}\r\n`, true); added = 1 }
    if (end.alternate) await d.write('\x1b[?1049h', true)
    const chunks = chunksOf(got)
    const total = chunks.reduce((n, c) => n + c.text.length, 0)
    // Each of the window's own lines at its distance from the copy's end.
    const placed = lines.map((l) => ({ pos: total - (endAt - l.at), line: l.line })).filter((l) => l.pos >= 0)
    let next = 0
    let offset = 0
    for (const c of chunks) {
      await host.yield()
      if (gone()) return
      if (change(d.term, c.cols, c.rows)) {
        await host.yield()
        if (gone()) return
      }
      d.at = c.at
      if (c.sized) d.aligner?.noteResize()
      let from = 0
      while (next < placed.length && placed[next].pos < offset + c.text.length) {
        const cut = Math.max(from, placed[next].pos - offset)
        if (cut > from) await d.write(host.filter(c.text.slice(from, cut)), c.asIs)
        await d.write(`${placed[next].line}\r\n`)
        from = cut
        next++
      }
      if (from < c.text.length) await d.write(host.filter(c.text.slice(from)), c.asIs)
      offset += c.text.length
      if (gone()) return
    }
    while (next < placed.length) await d.write(`${placed[next++].line}\r\n`)
    d.at = null
    await host.yield()
    if (gone()) return
    change(d.term, size.cols, size.rows)
    // What came after the copy's end. What still comes while this waits is drawn once it is on view, so a program that
    // prints without pause does not hold it back.
    await drain(d)
    if (gone()) return
    await host.liveParsed()
    await host.released()
    if (gone()) return
    const live = host.live.buffer.normal
    // Nothing older than the live one holds: nothing is shown.
    if (d.term.buffer.normal.length - added <= live.length) { nothingAt = received; close(); return }
    // The user went back down, or the program took the screen, while it was made.
    if ((live.baseY > 0 && live.viewportY >= live.baseY) || host.live.buffer.active.type === 'alternate') { close(); return }
    const at = placeIn(d.term, host.live)
    const selection = host.live.hasSelection?.() ? host.live.getSelectionPosition?.() : undefined
    const moved = at - live.viewportY
    if (onView && onView !== me) onView.close()
    onView = me
    stopWaiting()
    state = 'open'
    takeAway = host.open(d.term)
    d.term.scrollToLine(at)
    // A selection made in the live terminal stays on its text.
    if (selection) d.term.select?.(selection.start.x, selection.start.y + moved, (selection.end.y - selection.start.y) * host.live.cols + selection.end.x - selection.start.x)
    let above = d.term.buffer.normal.viewportY < d.term.buffer.normal.baseY
    d.term.onScroll(() => {
      if (drawn !== d) return
      const buf = d.term.buffer.active
      if (buf.viewportY < buf.baseY) above = true
      // Back at its bottom: it is let go of, and the live one shows its own.
      else if (above) { host.live.scrollToLine(host.live.buffer.normal.baseY); close(); return }
      if (atTop !== (buf.viewportY === 0)) { atTop = !atTop; host.changed() }
    })
    atTop = d.term.buffer.active.viewportY === 0
    running = Promise.resolve()
    for (const item of later.splice(0)) follow(item)
    host.changed()
  }

  const me: EarlierReader = {
    scrolled: () => {
      if (disposed || state !== 'idle') return
      const buf = host.live.buffer.active
      if (buf.type === 'alternate' || buf.viewportY > NEAR_TOP_LINES || nothingAt === received) return
      state = 'asking'
      parts = []
      later = []
      outstanding++
      loadingTimer = setTimeout(() => { loadingTimer = null; loadingSaid = true; host.loading(true) }, host.appearMs)
      answerTimer = setTimeout(() => { answerTimer = null; outstanding = 0; fail() }, ANSWER_WAIT_MS)
      host.request()
    },
    message: (raw) => {
      const msg = readEarlierMessage(raw)
      if (!msg || disposed) return
      if (msg.kind === 'part') {
        if (state === 'asking') parts.push(msg)
        return
      }
      if (outstanding > 0) outstanding--
      // An earlier ask's answer (its reader was let go of): this ask's own follows.
      if (outstanding > 0 || state !== 'asking') { parts = []; return }
      if (answerTimer) clearTimeout(answerTimer)
      answerTimer = null
      const got = parts
      parts = []
      state = 'filling'
      size = { cols: host.live.cols, rows: host.live.rows }
      const mine = generation
      // Everything after this message is new; the copy ends where it starts.
      void fill(got, msg, received, own.slice()).catch(() => { if (generation === mine) fail() })
    },
    output: (data, holder = null) => {
      received += data.length
      const item: Later = { kind: 'chunk', data, holder }
      if (state === 'filling') later.push(item)
      else if (state === 'open') follow(item)
    },
    ownLine: (line) => {
      own.push({ at: received, line })
      if (own.length > OWN_LINES) own.shift()
      if (state === 'filling') later.push({ kind: 'line', line })
      else if (state === 'open') follow({ kind: 'line', line })
    },
    noteResize: () => {
      if (state === 'filling') later.push({ kind: 'note' })
      else if (state === 'open') follow({ kind: 'note' })
    },
    sized: (cols, rows) => {
      if (state === 'filling') later.push({ kind: 'size', cols, rows })
      else if (state === 'open') follow({ kind: 'size', cols, rows })
    },
    shown: () => (state === 'open' ? drawn?.term ?? null : null),
    atRow: () => state === 'open' && !!drawn && host.row() && drawn.term.buffer.active.viewportY === 0
      && (word !== 'whole' || drawn.term.buffer.normal.length >= drawn.term.rows + READ_BACK_LINES + 1),
    close,
    dispose: () => { disposed = true; close() },
  }
  return me
}
