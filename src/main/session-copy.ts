/**
 * The copy of what the window was sent, for the earlier lines a terminal no longer keeps (#848). The window keeps
 * 1,000 lines a terminal; this holds the newest 8 MiB of the text each terminal was sent, so that scrolling to the top
 * can draw them again (src/renderer/components/terminal/terminalReader.ts).
 *
 * WHAT IT IS. A list of blocks of the text as sent (UTF-8), each with the size the window's terminal had when it drew
 * it. A block ends at each size sent to the program, at 64 KiB, and at the end of the repaint window (2 s after a
 * size), so the reader can tell the Windows console repaint aligner what the live terminal told it. A block that is
 * full or closed is packed (deflate) off the main thread, one at a time; until the packed form is there the plain text
 * stays, and a read in between gets it. The block being filled stays plain. Terminal output packs 13 to 21 times
 * smaller (measured on a real session's recording), so most of a long session's 8 MiB costs a few hundred KiB.
 *
 * ITS BOUNDS, none of which the text can talk its way past: 8 MiB of text for one terminal; 64 MiB of memory for all
 * of them, counted as what is really held (packed, plain, and the 64 KiB buffer the block being filled is written to),
 * the oldest block of the largest going first; a fixed cost counted for each block so that a flood of size changes
 * makes no unbounded list; and at most 8 widths (the reader reflows once for each change of width). The bound for all
 * does not count the one block being packed, and never drops a copy's last block.
 *
 * WHERE IT LIVES. In memory only, on the tab's record (sessions/session-directory.ts). It begins at a spawn
 * (ipc/pty-handlers.ts), outlives the program's exit, is emptied by the next spawn of the same tab, and goes at the
 * tab's close (release table row earlierOutput). Its text is the user's: it is never written to a file, a log, a
 * report or a crash record, and only this module reads it. This module imports no file system and no Electron.
 */
import { deflateRaw, inflateRawSync } from 'node:zlib'
import { EARLIER_FIRST_BYTES, EARLIER_PART_BYTES, type EarlierEnd, type EarlierPart } from '../shared/earlier-output'
import { hold } from './sessions/release-table'
import { dropEarlier, earlierAll, earlierOf, setEarlier } from './sessions/session-directory'
import { setSessionOutputCopy } from './session-output'

export const COPY_TAB_BYTES = 8 * 1024 * 1024
export const COPY_ALL_BYTES = 64 * 1024 * 1024
export const COPY_BLOCK_BYTES = EARLIER_PART_BYTES
export const COPY_WIDTHS = 8
/** As long as a size's repaint takes (consoleRepaint.ts REPAINT_WINDOW_MS). */
export const COPY_REPAINT_MS = 2000
/** What a block costs of the bound beyond its text, so a flood of tiny blocks stays bounded. */
const BLOCK_COST = 256
/** Text of a closed block's end kept to read a switch cut in two there. */
const TAIL_CHARS = 32

interface Block {
  /** The text (the open block's is the copy's scratch buffer), until its packed form is there; null then, and once the
   *  block is let go of. */
  buf: Buffer | null
  /** The text packed, in a buffer of exactly its length. */
  packed: Buffer | null
  /** The bytes of text. */
  used: number
  /** The alternate screen after this block's text, and the last of the text up to its end, once it is closed. */
  altAfter: boolean
  tail: string
  /** Its text ends at a line's end, once it is closed. */
  endsLine: boolean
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
  /** What is really held: each block's buffer or its packed form and its cost, and the scratch buffer. */
  held: number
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
  /** The alternate screen where the copy starts, the last of the text before it, and whether it starts part-way through
   *  a line. */
  alternate: boolean
  tail: string
  midLine: boolean
  /** The alternate screen after the closed blocks, and the last of their text. */
  scanAlt: boolean
  scanTail: string
  /** A high surrogate that ended a chunk, kept for the next one. */
  carry: string
}

const copyFor = (sessionId: string): Copy | null => earlierOf(sessionId) as Copy | null

/** A spawn starts the tab's terminal, so its copy starts empty, at the size it is spawned with. */
export function beginCopy(sessionId: string, cols: number, rows: number): void {
  const before = copyFor(sessionId)
  if (before) discard(before)
  setEarlier(sessionId, {
    blocks: [], open: false, scratch: null, bytes: 0, held: 0, runs: 0, cols, rows, sizedAt: null, windowEnd: 0,
    holder: null, word: 'whole', alternate: false, tail: '', midLine: false, scanAlt: false, scanTail: '', carry: '',
  } satisfies Copy)
  hold(sessionId, 'earlierOutput', releaseCopy)
}

/** The tab is closed: nothing of its output is kept. */
export function releaseCopy(sessionId: string): void {
  const c = copyFor(sessionId)
  if (c) discard(c)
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

/** What the tab's copy holds, oldest first, and its word (which speaks of the whole copy); null when it has none. All
 *  of it when `all`; else its newest whole blocks of no more than EARLIER_FIRST_BYTES together. */
export function copyOf(sessionId: string, all = true): ({ parts: EarlierPart[] } & EarlierEnd) | null {
  const c = copyFor(sessionId)
  if (!c) return null
  let from = 0
  if (!all) {
    from = c.blocks.length
    for (let bytes = 0; from > 0 && (bytes += c.blocks[from - 1].used) <= EARLIER_FIRST_BYTES;) from--
  }
  const parts = c.blocks.slice(from).map((b): EarlierPart => ({ text: textOf(b), cols: b.cols, rows: b.rows, at: b.at, sized: b.sized, asIs: b.asIs, more: b.more }))
  const before = from > 0 ? c.blocks[from - 1] : null
  const alternate = before ? before.altAfter : c.alternate
  const tail = before ? before.tail : c.tail
  const midLine = before ? !before.endsLine : c.midLine
  return { parts, word: c.word, alternate: midLine && parts.length > 0 ? fromLineStart(parts[0], alternate, tail) : alternate }
}

/** Text that starts part-way through a line can start inside a sequence: it starts at the next line, where there is one,
 *  and with no line end in it, after the rest of a switch or a reset that began before it. The alternate screen after
 *  what was cut off the front is answered, read with the last of the text before it, where such a sequence began. */
function fromLineStart(first: EarlierPart, alternate: boolean, tail: string): boolean {
  let cut = first.text.indexOf('\n') + 1
  if (cut === 0) {
    const begun = /\x1b(?:\[[0-?]*[ -/]*)?$/.exec(tail)?.[0]
    const whole = begun && /^\x1b(?:\[[0-?]*[ -/]*[@-~]|c)/.exec(begun + first.text.slice(0, TAIL_CHARS))?.[0]
    if (!begun || !whole) return alternate
    cut = whole.length - begun.length
  }
  const head = first.text.slice(0, cut)
  first.text = first.text.slice(cut)
  return altAfter(alternate, tail + head)
}

/** A block's text. Packed blocks are unpacked here, in the one turn the copy is sent in (main's reading of an 8 MiB
 *  copy takes some tens of milliseconds). */
function textOf(b: Block): string {
  if (b.buf) return b.buf.toString('utf8', 0, b.used)
  return b.packed ? inflateRawSync(b.packed).toString('utf8') : ''
}

/** A test's reader of what a tab's copy holds: its text with the cost of each block, and the memory really held. */
export function copyBytesForTest(sessionId: string): { text: number; held: number } | null {
  const c = copyFor(sessionId)
  return c ? { text: c.bytes, held: c.held } : null
}

/** Resolves once no block waits to be packed (a test's). */
export function copyPackedForTest(): Promise<void> {
  return !packing && toPack.length === 0 ? Promise.resolve() : new Promise((done) => idle.push(done))
}

/** A test's reader of whether a tab has a copy. */
export function copyHeldForTest(sessionId: string): boolean {
  return copyFor(sessionId) !== null
}

function add(c: Copy, bytes: Buffer, at: { cols: number; rows: number }, asIs: boolean): void {
  const now = Date.now()
  // A size whose first text comes after its repaint window is over begins no sized block: the window's console repaint
  // aligner acts on text that follows a size, and the live terminal's saw none then.
  if (!asIs && c.sizedAt !== null && now - c.sizedAt >= COPY_REPAINT_MS) c.sizedAt = null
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
  if (!c.scratch) {
    c.scratch = Buffer.allocUnsafeSlow(COPY_BLOCK_BYTES)
    c.held += COPY_BLOCK_BYTES
  }
  const before = c.blocks[c.blocks.length - 1]
  if (!before || before.cols !== cols) c.runs++
  c.blocks.push({ buf: c.scratch, packed: null, used: 0, altAfter: false, tail: '', endsLine: false, cols, rows, at, sized, asIs, more: false })
  c.open = true
  c.bytes += BLOCK_COST
  c.held += BLOCK_COST
}

/** The block being filled becomes its own buffer, exactly as long as its text, and waits to be packed. */
function close(c: Copy): void {
  if (!c.open) return
  const block = c.blocks[c.blocks.length - 1]
  const own = Buffer.allocUnsafeSlow(block.used)
  ;(block.buf as Buffer).copy(own, 0, 0, block.used)
  block.buf = own
  c.held += own.length
  c.open = false
  block.altAfter = switches(c, own.toString('latin1'))
  block.tail = c.scanTail
  block.endsLine = own[own.length - 1] === 0x0a
  toPack.push({ copy: c, block })
  packNext()
}

/** One block at a time is packed, so a flood costs one stream's working memory and leaves the thread pool to others. */
const toPack: Array<{ copy: Copy; block: Block }> = []
let packing = false
const idle: Array<() => void> = []

function packNext(): void {
  if (packing) return
  let next = toPack.shift()
  // Let go of meanwhile.
  while (next && !next.block.buf) next = toPack.shift()
  if (!next) {
    for (const done of idle.splice(0)) done()
    return
  }
  const { copy, block } = next
  const text = block.buf as Buffer
  packing = true
  deflateRaw(text, (err, out) => {
    packing = false
    // Still held, and smaller: the packed form takes the text's place, in a buffer of exactly its length.
    if (!err && block.buf === text && out.length < text.length) {
      const own = Buffer.allocUnsafeSlow(out.length)
      out.copy(own)
      block.packed = own
      block.buf = null
      copy.held -= text.length - own.length
    }
    packNext()
  })
}

/** Lets go of all a copy holds. */
function discard(c: Copy): void {
  for (const b of c.blocks) { b.buf = null; b.packed = null }
  c.blocks = []
  c.scratch = null
  c.open = false
  c.bytes = c.held = c.runs = 0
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

/** The oldest block goes, whole. It is always a closed one (a copy keeps at least its last block). */
function dropOldest(c: Copy): void {
  const gone = c.blocks.shift() as Block
  c.bytes -= gone.used + BLOCK_COST
  c.held -= (gone.packed ?? gone.buf)!.length + BLOCK_COST
  gone.buf = null
  gone.packed = null
  const next = c.blocks[0]
  if (!next) c.runs = 0
  else if (next.cols !== gone.cols) c.runs--
  c.word = 'dropped'
  c.alternate = gone.altAfter
  c.tail = gone.tail
  c.midLine = !gone.endsLine
}

/** The alternate screen after `text` (ASCII sequences, read as bytes), as its last 1049, 1047 or 47 sequence (or a full
 *  reset) left it: the state after the blocks closed so far. A sequence cut by a block's end is read with the last of
 *  the text before it. */
function switches(c: Copy, text: string): boolean {
  const read = c.scanTail + text
  c.scanAlt = altAfter(c.scanAlt, read)
  // A string of its own: a slice would hold the whole block's text in memory with it.
  c.scanTail = Buffer.from(read.slice(-TAIL_CHARS), 'latin1').toString('latin1')
  return c.scanAlt
}

/** The alternate screen after `text`, from `before`. */
function altAfter(before: boolean, text: string): boolean {
  let on = before
  const found = /\x1b\[\?([0-9;]*)([hl])|\x1bc/g
  for (let m = found.exec(text); m; m = found.exec(text)) {
    if (m[1] === undefined) on = false
    else if (m[1].split(';').some((p) => p === '1049' || p === '1047' || p === '47')) on = m[2] === 'h'
  }
  return on
}

/** All copies together stay within their bound on memory really held: the oldest block of the largest goes first. */
function trimAll(): void {
  const copies = earlierAll() as Copy[]
  let total = copies.reduce((sum, c) => sum + c.held, 0)
  while (total > COPY_ALL_BYTES) {
    let largest: Copy | null = null
    for (const c of copies) if (c.blocks.length > 1 && (!largest || c.held > largest.held)) largest = c
    if (!largest) return
    const before = largest.held
    dropOldest(largest)
    total -= before - largest.held
  }
}

// The one door a session's output goes through feeds the copy (session-output.ts); the pipeline loads nothing more.
setSessionOutputCopy(copyOutput)
