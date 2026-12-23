/**
 * The copy of what the window was sent, for the earlier lines a terminal no longer keeps (#848). The window keeps
 * 1,000 lines a terminal; this holds the newest 2 MiB of the text each terminal was sent, so that scrolling to the top
 * can draw them again (src/renderer/components/terminal/terminalReader.ts).
 *
 * WHAT IT IS. A list of blocks of the text as sent (UTF-8), each with the size the window's terminal had when it drew
 * it. A block ends at each size sent to the program, at 64 KiB, and at the end of the repaint window (2 s after a
 * size), so the reader can tell the Windows console repaint aligner what the live terminal told it.
 *
 * ITS BOUNDS, none of which the text can talk its way past: 2 MiB for one terminal and 64 MiB for all of them (the
 * oldest block goes whole, the largest copy's first), a fixed cost counted for each block so that a flood of size
 * changes makes no unbounded list, and at most 8 widths (the reader reflows once for each change of width).
 *
 * WHERE IT LIVES. In memory only, on the tab's record (sessions/session-directory.ts). It begins at a spawn
 * (ipc/pty-handlers.ts), outlives the program's exit, is emptied by the next spawn of the same tab, and goes at the
 * tab's close (release table row earlierOutput). Its text is the user's: it is never written to a file, a log, a
 * report or a crash record, and only this module reads it. This module imports no file system and no Electron.
 */
import type { EarlierEnd, EarlierPart } from '../shared/earlier-output'
import { hold } from './sessions/release-table'
import { dropEarlier, earlierAll, earlierOf, setEarlier } from './sessions/session-directory'
import { setSessionOutputCopy } from './session-output'

export const COPY_TAB_BYTES = 2 * 1024 * 1024
export const COPY_ALL_BYTES = 64 * 1024 * 1024
export const COPY_BLOCK_BYTES = 64 * 1024
export const COPY_WIDTHS = 8
/** As long as a size's repaint takes (consoleRepaint.ts REPAINT_WINDOW_MS). */
export const COPY_REPAINT_MS = 2000
/** What a block costs of the bound beyond its text, so a flood of tiny blocks stays bounded. */
const BLOCK_COST = 256
/** Text of the dropped blocks kept to read a switch cut in two by a block's end. */
const TAIL_CHARS = 32

interface Block {
  /** The text (the open block's is the copy's scratch buffer). */
  buf: Buffer
  used: number
  cols: number
  rows: number
  at: number
  sized: boolean
  asIs: boolean
  more: boolean
}

interface Copy {
  blocks: Block[]
  /** The newest block is still being filled, in `scratch`. */
  open: boolean
  scratch: Buffer | null
  /** Every block's text and cost. */
  bytes: number
  /** Changes of width in the list, plus one (0 when empty). */
  runs: number
  /** The size of the window's terminal. */
  cols: number
  rows: number
  /** A size went to the program and no block has started at it yet: when. */
  sizedAt: number | null
  /** The end of the repaint window of the newest sized block. */
  windowEnd: number
  /** The next chunk, if it is this long, is a replay drawn at its holder's size. */
  holder: { cols: number; rows: number; length: number } | null
  word: EarlierEnd['word']
  alternate: boolean
  dropTail: string
  /** A high surrogate that ended a chunk, kept for the next one. */
  carry: string
}

const copyFor = (sessionId: string): Copy | null => earlierOf(sessionId) as Copy | null

/** A spawn starts the tab's terminal, so its copy starts empty, at the size it is spawned with. */
export function beginCopy(sessionId: string, cols: number, rows: number): void {
  setEarlier(sessionId, {
    blocks: [], open: false, scratch: null, bytes: 0, runs: 0, cols, rows, sizedAt: null, windowEnd: 0,
    holder: null, word: 'whole', alternate: false, dropTail: '', carry: '',
  } satisfies Copy)
  hold(sessionId, 'earlierOutput', releaseCopy)
}

/** The tab is closed: nothing of its output is kept. */
export function releaseCopy(sessionId: string): void {
  dropEarlier(sessionId)
}

/** A size went to the program (the window's terminal took it), or, for a nudge, only the program's place for the text
 *  is marked: a nudge is no size of the terminal. */
export function copySize(sessionId: string, cols: number, rows: number, nudge: boolean): void {
  const c = copyFor(sessionId)
  if (!c) return
  if (!nudge) { c.cols = cols; c.rows = rows }
  c.sizedAt = Date.now()
}

/** The next chunk, when it is `length` long, is drawn at its holder's size (the window matches it the same way). */
export function copyHolderSize(sessionId: string, at: { cols: number; rows: number; length: number }): void {
  const c = copyFor(sessionId)
  if (c) c.holder = { cols: at.cols, rows: at.rows, length: at.length }
}

/** The program's terminal no longer held some of its output, so the text says so. */
export function copyGap(sessionId: string): void {
  const c = copyFor(sessionId)
  if (c && c.word === 'whole') c.word = 'gap'
}

/** One chunk of the text the window is sent (session-output.ts, just before the send). */
export function copyOutput(sessionId: string, data: string): void {
  const c = copyFor(sessionId)
  if (!c) return
  const holder = c.holder
  c.holder = null
  const asIs = holder !== null && holder.length === data.length
  let text = c.carry + data
  c.carry = ''
  const last = text.length > 0 ? text.charCodeAt(text.length - 1) : 0
  if (last >= 0xd800 && last <= 0xdbff) {
    c.carry = text.slice(-1)
    text = text.slice(0, -1)
  }
  if (text === '') return
  add(c, Buffer.from(text, 'utf8'), asIs ? holder : c, asIs)
  while (c.runs > COPY_WIDTHS) joinNarrowest(c)
  while (c.bytes > COPY_TAB_BYTES && c.blocks.length > 1) dropOldest(c)
  trimAll()
}

/** All the tab's copy holds, oldest first, or null when it has none. */
export function copyOf(sessionId: string): ({ parts: EarlierPart[] } & EarlierEnd) | null {
  const c = copyFor(sessionId)
  if (!c) return null
  const parts = c.blocks.map((b): EarlierPart => ({ text: b.buf.toString('utf8', 0, b.used), cols: b.cols, rows: b.rows, at: b.at, sized: b.sized, asIs: b.asIs, more: b.more }))
  return { parts, word: c.word, alternate: c.alternate }
}

/** A test's reader of whether a tab has a copy. */
export function copyHeldForTest(sessionId: string): boolean {
  return copyFor(sessionId) !== null
}

function add(c: Copy, bytes: Buffer, at: { cols: number; rows: number }, asIs: boolean): void {
  const now = Date.now()
  const newest = c.blocks[c.blocks.length - 1]
  const fresh = !c.open || newest === undefined || (c.sizedAt !== null && !asIs) || newest.asIs !== asIs
    || newest.cols !== at.cols || newest.rows !== at.rows
    || (newest.at < c.windowEnd && now >= c.windowEnd)
    // A chunk that does not fit what is left starts the next block, whole.
    || newest.used + bytes.length > COPY_BLOCK_BYTES
  if (fresh) {
    close(c)
    const sized = c.sizedAt !== null && !asIs
    const when = sized ? (c.sizedAt as number) : now
    if (sized) { c.sizedAt = null; c.windowEnd = when + COPY_REPAINT_MS }
    start(c, at.cols, at.rows, when, sized, asIs)
  }
  let off = 0
  while (off < bytes.length) {
    const block = c.blocks[c.blocks.length - 1]
    let take = Math.min(bytes.length - off, COPY_BLOCK_BYTES - block.used)
    // Never between the bytes of one character.
    if (off + take < bytes.length) while (take > 0 && (bytes[off + take] & 0xc0) === 0x80) take--
    bytes.copy(c.scratch as Buffer, block.used, off, off + take)
    block.used += take
    c.bytes += take
    off += take
    if (off < bytes.length) {
      block.more = true
      close(c)
      start(c, at.cols, at.rows, now, false, asIs)
    }
  }
}

function start(c: Copy, cols: number, rows: number, at: number, sized: boolean, asIs: boolean): void {
  c.scratch ??= Buffer.allocUnsafeSlow(COPY_BLOCK_BYTES)
  const before = c.blocks[c.blocks.length - 1]
  if (!before || before.cols !== cols) c.runs++
  c.blocks.push({ buf: c.scratch, used: 0, cols, rows, at, sized, asIs, more: false })
  c.open = true
  c.bytes += BLOCK_COST
}

/** The block being filled becomes its own buffer, exactly as long as its text. */
function close(c: Copy): void {
  if (!c.open) return
  const block = c.blocks[c.blocks.length - 1]
  const own = Buffer.allocUnsafeSlow(block.used)
  block.buf.copy(own, 0, 0, block.used)
  block.buf = own
  c.open = false
}

/** The two neighbouring widths with the least text between them become one, the later one's. */
function joinNarrowest(c: Copy): void {
  const runs: Array<{ from: number; to: number; bytes: number }> = []
  c.blocks.forEach((b, i) => {
    const run = runs[runs.length - 1]
    if (run && c.blocks[run.from].cols === b.cols) { run.to = i; run.bytes += b.used } else runs.push({ from: i, to: i, bytes: b.used })
  })
  let best = 0
  for (let i = 1; i < runs.length - 1; i++) {
    if (runs[i].bytes + runs[i + 1].bytes < runs[best].bytes + runs[best + 1].bytes) best = i
  }
  const later = c.blocks[runs[best + 1].from].cols
  for (let i = runs[best].from; i <= runs[best].to; i++) c.blocks[i].cols = later
  let count = 0
  c.blocks.forEach((b, i) => { if (i === 0 || b.cols !== c.blocks[i - 1].cols) count++ })
  c.runs = count
}

function dropOldest(c: Copy): void {
  const gone = c.blocks.shift() as Block
  c.bytes -= gone.used + BLOCK_COST
  const next = c.blocks[0]
  if (!next) c.runs = 0
  else if (next.cols !== gone.cols) c.runs--
  c.word = 'dropped'
  switches(c, gone.buf.toString('utf8', 0, gone.used))
}

/** What the text that left switched: the alternate screen, as its last 1049, 1047 or 47 sequence (or a full reset) left it. */
function switches(c: Copy, text: string): void {
  const read = c.dropTail + text
  const found = /\x1b\[\?([0-9;]*)([hl])|\x1bc/g
  for (let m = found.exec(read); m; m = found.exec(read)) {
    if (m[1] === undefined) c.alternate = false
    else if (m[1].split(';').some((p) => p === '1049' || p === '1047' || p === '47')) c.alternate = m[2] === 'h'
  }
  c.dropTail = read.slice(-TAIL_CHARS)
}

/** All copies together stay within their bound: the oldest block of the largest goes first. */
function trimAll(): void {
  const copies = earlierAll() as Copy[]
  let total = copies.reduce((sum, c) => sum + c.bytes, 0)
  while (total > COPY_ALL_BYTES) {
    let largest: Copy | null = null
    for (const c of copies) if (c.blocks.length > 1 && (!largest || c.bytes > largest.bytes)) largest = c
    if (!largest) return
    const before = largest.bytes
    dropOldest(largest)
    total -= before - largest.bytes
  }
}

// The one door a session's output goes through feeds the copy (session-output.ts); the pipeline loads nothing more.
setSessionOutputCopy(copyOutput)
