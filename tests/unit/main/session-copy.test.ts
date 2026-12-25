// The copy of what the window was sent, for the earlier lines a terminal no longer keeps (#848,
// src/main/session-copy.ts). PURE: no window, no process, no file; the session directory and the release table are the
// real ones, the main log is stood in (and read: the copy's text reaches no log).
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EarlierPart } from '../../../src/shared/earlier-output'

const logged = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', () => ({
  logError: (...a: unknown[]) => { logged.push(a.map(String).join(' ')) },
  logWarn: (...a: unknown[]) => { logged.push(a.map(String).join(' ')) },
  logInfo: (...a: unknown[]) => { logged.push(a.map(String).join(' ')) },
}))

const copy = await import('../../../src/main/session-copy')
const { beginCopy, copyOutput, copySize, copyHolderSize, copyGap, copyOf, releaseCopy, copyHeldForTest, copyBytesForTest, copyPackedForTest, COPY_TAB_BYTES, COPY_ALL_BYTES, COPY_BLOCK_BYTES, COPY_WIDTHS, COPY_REPAINT_MS } = copy
const { walkTabClose, walkCleanup, heldRows, RELEASE_ROWS } = await import('../../../src/main/sessions/release-table')
const { emitSessionOutput, MAIN_LINE } = await import('../../../src/main/session-output')

let now = 1_000_000
let clock: ReturnType<typeof vi.spyOn>
let n = 0
const tabs: string[] = []
/** A new tab with a copy begun at `cols` by `rows`. */
const tab = (cols = 80, rows = 24): string => {
  const id = `copy-tab-${++n}`
  tabs.push(id)
  beginCopy(id, cols, rows)
  return id
}
const passed = (ms: number): void => { now += ms }

beforeEach(() => {
  now = 1_000_000
  clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => {
  for (const id of tabs.splice(0)) releaseCopy(id)
  logged.length = 0
  clock.mockRestore()
})

const parts = (id: string): EarlierPart[] => copyOf(id)!.parts
/** Blocks of text enough to push one terminal past its bound. */
const PAST_ONE_TAB = Math.ceil((9 * 1024 * 1024) / (64 * 1024))
/** All the copy holds, as one string: the pieces of one chunk joined. */
const all = (id: string): string => parts(id).map((p) => p.text).join('')
const widths = (id: string): number[] => parts(id).map((p) => p.cols).filter((c, i, a) => i === 0 || c !== a[i - 1])

describe('what it keeps', () => {
  it('begins empty at a spawn, at the tab\'s size, and keeps what the window was sent, in order, as it was sent', () => {
    const id = tab(103, 27)
    expect(copyOf(id)).toEqual({ parts: [], word: 'whole', alternate: false })
    copyOutput(id, 'one\r\n')
    passed(5)
    copyOutput(id, '\x1b[31mtwo\x1b[0m\r\n')
    expect(all(id)).toBe('one\r\n\x1b[31mtwo\x1b[0m\r\n')
    expect(parts(id)).toEqual([{ text: 'one\r\n\x1b[31mtwo\x1b[0m\r\n', cols: 103, rows: 27, at: 1_000_000, sized: false, asIs: false, more: false }])
  })

  it('20 MiB in small chunks leave the newest 8 MiB, in whole blocks, and says so', () => {
    expect(COPY_TAB_BYTES).toBe(8 * 1024 * 1024)
    const id = tab()
    const chunks: string[] = []
    let sent = 0
    for (let i = 0; sent < 20 * 1024 * 1024; i++) {
      const c = `line ${i} ${'x'.repeat(180)}\r\n`
      chunks.push(c)
      sent += c.length
      copyOutput(id, c)
    }
    const kept = all(id)
    expect(sent).toBeGreaterThan(20 * 1024 * 1024)
    expect(kept.length).toBeLessThanOrEqual(COPY_TAB_BYTES)
    expect(kept.length).toBeGreaterThan(COPY_TAB_BYTES - 2 * COPY_BLOCK_BYTES)
    expect(chunks.join('').endsWith(kept)).toBe(true)
    for (const p of parts(id)) expect(Buffer.byteLength(p.text)).toBeLessThanOrEqual(COPY_BLOCK_BYTES)
    // Whole blocks: each block holds whole chunks, so a line is never halved.
    for (const p of parts(id)) expect(p.text.endsWith('\r\n')).toBe(true)
    expect(kept.startsWith('line ')).toBe(true)
    expect(copyOf(id)!.word).toBe('dropped')
  })

  it('a character is never cut: one chunk far longer than a block, and a surrogate pair split between two chunks', () => {
    const id = tab()
    const big = `${'é€'.repeat(30_000)}${String.fromCodePoint(0x1f600).repeat(20_000)}`
    copyOutput(id, big)
    const p = parts(id)
    expect(p.length).toBeGreaterThan(2)
    for (const x of p) {
      expect(Buffer.byteLength(x.text)).toBeLessThanOrEqual(COPY_BLOCK_BYTES)
      expect(x.text).not.toContain(String.fromCharCode(0xfffd))
    }
    // The pieces of the one chunk say they go on, so the reader writes them as one.
    expect(p.slice(0, -1).every((x) => x.more)).toBe(true)
    expect(p[p.length - 1].more).toBe(false)
    expect(all(id)).toBe(big)
    const half = tab()
    const face = String.fromCodePoint(0x1f600)
    copyOutput(half, `a${face[0]}`)
    copyOutput(half, `${face[1]}b`)
    expect(all(half)).toBe(`a${face}b`)
  })

  it('a chunk that does not fit what is left of the block starts the next one whole', () => {
    const id = tab()
    const first = 'a'.repeat(COPY_BLOCK_BYTES - 10)
    copyOutput(id, first)
    copyOutput(id, 'b'.repeat(100))
    expect(parts(id).map((p) => p.text.length)).toEqual([first.length, 100])
    expect(parts(id).every((p) => !p.more)).toBe(true)
  })
})

describe('the sizes of the window\'s terminal', () => {
  it('a size sent to the program ends the block: the next is drawn at it, and says when', () => {
    const id = tab(80, 24)
    copyOutput(id, 'a')
    passed(10)
    copySize(id, 132, 50, false)
    passed(7)
    copyOutput(id, 'b')
    expect(parts(id)).toEqual([
      { text: 'a', cols: 80, rows: 24, at: 1_000_000, sized: false, asIs: false, more: false },
      { text: 'b', cols: 132, rows: 50, at: 1_000_010, sized: true, asIs: false, more: false },
    ])
  })

  it('the repaint window of a size ends its block, so what comes later is not read as inside it', () => {
    const id = tab(80, 24)
    copySize(id, 90, 24, false)
    copyOutput(id, 'a')
    passed(COPY_REPAINT_MS - 1)
    copyOutput(id, 'b')
    passed(1)
    copyOutput(id, 'c')
    expect(parts(id).map((p) => [p.text, p.sized])).toEqual([['ab', true], ['c', false]])
    expect(parts(id)[1].at).toBe(1_000_000 + COPY_REPAINT_MS)
  })

  it('a size whose first text comes after the repaint window begins no sized block: the text carries its own time', () => {
    const id = tab(80, 24)
    copyOutput(id, 'a')
    passed(10)
    copySize(id, 132, 50, false)
    passed(COPY_REPAINT_MS)
    copyOutput(id, 'b')
    expect(parts(id)[1]).toMatchObject({ text: 'b', cols: 132, rows: 50, sized: false, at: 1_000_010 + COPY_REPAINT_MS })
    passed(1)
    copyOutput(id, 'c')
    expect(parts(id).map((p) => p.text)).toEqual(['a', 'bc'])
  })

  it('a size with no output after it makes no block; the newest is the one the next block takes', () => {
    const id = tab(80, 24)
    for (let i = 0; i < 50; i++) copySize(id, 80 + i, 24, false)
    copyOutput(id, 'x')
    expect(parts(id)).toHaveLength(1)
    expect(parts(id)[0]).toMatchObject({ cols: 129, sized: true })
  })

  it('a nudge marks the place and keeps the size the window\'s terminal has, also when a stall makes it a second long', () => {
    const id = tab(103, 27)
    copyOutput(id, 'a')
    copySize(id, 103, 26, true)
    passed(1500)
    copyOutput(id, 'b')
    copySize(id, 103, 27, false)
    copyOutput(id, 'c')
    expect(parts(id).map((p) => [p.text, p.cols, p.rows, p.sized])).toEqual([
      ['a', 103, 27, false],
      ['b', 103, 27, true],
      ['c', 103, 27, true],
    ])
  })

  it('a real size inside a nudge is taken, and the nudge\'s own restore keeps it', () => {
    const id = tab(103, 27)
    copySize(id, 103, 26, true)
    copySize(id, 120, 27, false)
    copyOutput(id, 'a')
    expect(parts(id)[0]).toMatchObject({ cols: 120, rows: 27, sized: true })
  })

  it('a replay at its holder\'s size: the next chunk of that length is drawn there and left alone, then the tab\'s size again', () => {
    const id = tab(80, 24)
    copyHolderSize(id, { cols: 93, rows: 30, length: 6 })
    copyOutput(id, 'replay')
    copyOutput(id, 'live')
    expect(parts(id).map((p) => [p.text, p.cols, p.rows, p.asIs, p.sized])).toEqual([
      ['replay', 93, 30, true, false],
      ['live', 80, 24, false, false],
    ])
    const other = tab(80, 24)
    copyHolderSize(other, { cols: 93, rows: 30, length: 3 })
    copyOutput(other, 'replay')
    copyOutput(other, 'abc')
    expect(parts(other).map((p) => [p.text, p.cols, p.asIs])).toEqual([['replayabc', 80, false]])
  })

  it(`at most ${COPY_WIDTHS} widths: a ninth joins the two neighbours with the least text between them, drawn at the later one`, () => {
    const id = tab(10, 24)
    const lengths = [900, 900, 900, 5, 7, 900, 900, 900, 900]
    lengths.forEach((len, i) => {
      if (i > 0) copySize(id, 10 + i, 24, false)
      copyOutput(id, String(i).repeat(len))
    })
    expect(widths(id)).toHaveLength(COPY_WIDTHS)
    // The least text lies between the fourth and fifth runs (5 + 7 bytes): they are one, at the fifth's width.
    expect(widths(id)).toEqual([10, 11, 12, 14, 15, 16, 17, 18])
    expect(all(id)).toBe(lengths.map((len, i) => String(i).repeat(len)).join(''))
  })
})

describe('the word said of it', () => {
  it('whole, then gap, then dropped: a later word never takes dropped back', () => {
    const id = tab()
    copyOutput(id, 'x')
    expect(copyOf(id)!.word).toBe('whole')
    copyGap(id)
    expect(copyOf(id)!.word).toBe('gap')
    for (let i = 0; i < PAST_ONE_TAB; i++) copyOutput(id, 'y'.repeat(COPY_BLOCK_BYTES))
    expect(copyOf(id)!.word).toBe('dropped')
    copyGap(id)
    expect(copyOf(id)!.word).toBe('dropped')
  })
})

describe('the alternate screen switch that left with the oldest block', () => {
  /** Fills the copy with plain text until the first block is dropped. */
  const pushOut = (id: string): void => { for (let i = 0; i < PAST_ONE_TAB; i++) copyOutput(id, 'p'.repeat(COPY_BLOCK_BYTES)) }

  for (const [what, sequence, on] of [
    ['1049 entered', '\x1b[?1049h', true],
    ['1047 entered', '\x1b[?1047h', true],
    ['47 entered', '\x1b[?47h', true],
    ['in a list with another mode', '\x1b[?1049;2004h', true],
    ['entered and left', '\x1b[?1049h\x1b[?1049l', false],
    ['entered, then a full reset', '\x1b[?1049h\x1bc', false],
    ['only other modes', '\x1b[?1000h\x1b[?2004h', false],
  ] as const) {
    it(`${what}: the flag is ${on ? 'on' : 'off'}`, () => {
      const id = tab()
      copyOutput(id, `${sequence}text`)
      expect(copyOf(id)!.alternate, 'nothing has left yet: the sequence is in the text').toBe(false)
      pushOut(id)
      expect(copyOf(id)!.alternate).toBe(on)
    })
  }

  it('a copy whose oldest text left part-way through a line starts at the next line, with what the cut-off part switched', () => {
    const id = tab()
    const half = 'h'.repeat(COPY_BLOCK_BYTES - 100)
    copyOutput(id, half)
    // One line far longer than what is left of the block, split over two: its switch is in the part cut off.
    copyOutput(id, `${'x'.repeat(COPY_BLOCK_BYTES)}\x1b[?1049h tail of the line\r\nnext line\r\n`)
    for (let i = 0; i < PAST_ONE_TAB; i++) {
      copyOutput(id, 'p'.repeat(COPY_BLOCK_BYTES))
      if (copyOf(id)!.word === 'dropped') break
    }
    while (parts(id)[0].text.startsWith('h') || parts(id)[0].text.startsWith('x')) copyOutput(id, 'p'.repeat(COPY_BLOCK_BYTES))
    expect(parts(id)[0].text.startsWith('next line')).toBe(true)
    expect(copyOf(id)!.alternate).toBe(true)
  })

  /** A block that enters the alternate screen and ends part-way through the switch that leaves it, and the block that
   *  holds the rest of that switch: a block each, to the byte. */
  const cutInTwo = (id: string): void => {
    const enter = '\x1b[?1049h\r\n'
    const half = '\x1b[?10'
    copyOutput(id, `${enter}${'p'.repeat(COPY_BLOCK_BYTES - enter.length - half.length)}${half}`)
    copyOutput(id, `49l\r\n${'p'.repeat(COPY_BLOCK_BYTES - 5)}`)
  }

  it('a switch cut in two by the end of the last dropped block is read whole', () => {
    const id = tab()
    cutInTwo(id)
    for (let i = 0; i < PAST_ONE_TAB && copyOf(id)!.word !== 'dropped'; i++) copyOutput(id, 'p'.repeat(COPY_BLOCK_BYTES))
    expect(parts(id)[0].text.startsWith('ppp'), 'premise: the line the switch ends on is cut off').toBe(true)
    expect(copyOf(id)!.alternate).toBe(false)
  })

  it('and with no line end in what is kept, the rest of the cut switch is taken off the front and read', () => {
    const id = tab()
    const enter = '\x1b[?1049h\r\n'
    const half = '\x1b[?10'
    copyOutput(id, `${enter}${'p'.repeat(COPY_BLOCK_BYTES - enter.length - half.length)}${half}`)
    copyOutput(id, `49l${'p'.repeat(COPY_BLOCK_BYTES - 3)}`)
    for (let i = 0; i < PAST_ONE_TAB && copyOf(id)!.word !== 'dropped'; i++) copyOutput(id, 'p'.repeat(COPY_BLOCK_BYTES))
    expect(parts(id)[0].text.startsWith('ppp'), 'the text does not start inside the switch').toBe(true)
    expect(copyOf(id)!.alternate).toBe(false)
  })

  it('and so is one cut where the newest part starts', () => {
    const id = tab()
    cutInTwo(id)
    // With the second block, the newest part's 2 MiB to the byte.
    for (let i = 0; i < 31; i++) copyOutput(id, 'p'.repeat(COPY_BLOCK_BYTES))
    const newest = copyOf(id, false)!
    expect(newest.parts).toHaveLength(32)
    expect(newest.alternate).toBe(false)
  })

  it('a switch cut in two by a block\'s end is read whole', () => {
    const id = tab()
    copyOutput(id, `${'p'.repeat(COPY_BLOCK_BYTES - 5)}\x1b[?10`)
    copyOutput(id, '49hrest')
    pushOut(id)
    expect(copyOf(id)!.alternate).toBe(true)
  })
})

describe('its bounds', () => {
  /** Printable text no packing makes much smaller: seeded, so every run packs the same bytes. */
  const noise = (seed: number): string => {
    let x = seed
    const codes = Array.from({ length: COPY_BLOCK_BYTES }, () => {
      x = (Math.imul(x, 1_664_525) + 1_013_904_223) >>> 0
      return 0x20 + ((x >>> 16) % 95)
    })
    return String.fromCharCode(...codes)
  }
  const held = (id: string): number => copyBytesForTest(id)!.held
  const kept = (id: string): number => copyBytesForTest(id)!.text

  it('a flood of text that packs well: each terminal keeps its 8 MiB, and all of them together hold far less than 64 MiB', async () => {
    const ids = Array.from({ length: 12 }, () => tab())
    const chunk = 'z'.repeat(COPY_BLOCK_BYTES)
    // As in the app, where output comes a task at a time and packing runs in between.
    for (let i = 0; i < PAST_ONE_TAB; i++) { for (const id of ids) copyOutput(id, chunk); await copyPackedForTest() }
    for (const id of ids) {
      expect(kept(id)).toBeLessThanOrEqual(COPY_TAB_BYTES)
      expect(all(id).length).toBeGreaterThan(COPY_TAB_BYTES - 2 * COPY_BLOCK_BYTES)
    }
    // 96 MiB of text, held packed: the bound for all is not reached.
    expect(ids.reduce((sum, id) => sum + held(id), 0)).toBeLessThan(8 * 1024 * 1024)
  }, 120_000)

  it(`a flood of text that hardly packs: one terminal keeps its 8 MiB and holds most of it; all together hold no more than ${COPY_ALL_BYTES / 1024 / 1024} MiB, the oldest text of the largest going first`, async () => {
    const one = tab()
    const chunks = [1, 2, 3, 4].map(noise)
    for (let i = 0; i < PAST_ONE_TAB; i++) { copyOutput(one, chunks[i % 4]); await copyPackedForTest() }
    expect(kept(one)).toBeLessThanOrEqual(COPY_TAB_BYTES)
    expect(kept(one)).toBeGreaterThan(COPY_TAB_BYTES - 2 * COPY_BLOCK_BYTES)
    // Random printable characters pack to about four fifths, so the terminal holds nearly all of its text.
    expect(held(one)).toBeGreaterThan(0.75 * COPY_TAB_BYTES)
    releaseCopy(one)

    const ids = Array.from({ length: 12 }, () => tab())
    for (let i = 0; i < PAST_ONE_TAB; i++) { for (const id of ids) copyOutput(id, chunks[i % 4]); await copyPackedForTest() }
    const total = ids.reduce((sum, id) => sum + held(id), 0)
    expect(total).toBeLessThanOrEqual(COPY_ALL_BYTES)
    expect(total).toBeGreaterThan(COPY_ALL_BYTES - 12 * 2 * COPY_BLOCK_BYTES)
    // Every copy still holds the newest of its own, and none was let grow past the others.
    const texts = ids.map(kept)
    expect(Math.min(...texts)).toBeGreaterThan(3 * 1024 * 1024)
    expect(Math.max(...texts) - Math.min(...texts)).toBeLessThan(4 * COPY_BLOCK_BYTES)
  }, 120_000)

  it('a flood of size changes with a little text between each cannot grow the copy past its bound', () => {
    const id = tab()
    const text = 'a'.repeat(1000)
    for (let i = 0; i < 12_000; i++) {
      copySize(id, 80 + (i % 2), 24, false)
      copyOutput(id, text)
    }
    // Each block costs its own text and a part of the bound for itself.
    expect(kept(id)).toBeLessThanOrEqual(COPY_TAB_BYTES)
    expect(parts(id).length).toBeLessThan(12_000)
    expect(parts(id).length).toBeGreaterThan(COPY_TAB_BYTES / 1300)
    expect(widths(id).length).toBeLessThanOrEqual(COPY_WIDTHS)
  }, 120_000)
})

describe('the first question\'s part of the copy', () => {
  const FIRST = 2 * 1024 * 1024
  const view = (id: string): string => copyOf(id, false)!.parts.map((p) => p.text).join('')

  it('the newest 2 MiB in whole blocks, at a line\'s start, packed or not; the whole copy when it is no more than that', async () => {
    const id = tab()
    const chunks: string[] = []
    for (let i = 0, sent = 0; sent < 3 * FIRST; i++) { const c = `line ${i} ${'x'.repeat(200)}\r\n`; chunks.push(c); sent += c.length; copyOutput(id, c) }
    const before = view(id)
    await copyPackedForTest()
    const got = view(id)
    expect(got).toBe(before)
    expect(got.length).toBeLessThanOrEqual(FIRST)
    expect(got.length).toBeGreaterThan(FIRST - 2 * COPY_BLOCK_BYTES)
    expect(got.startsWith('line ')).toBe(true)
    expect(chunks.join('').endsWith(got)).toBe(true)
    expect(all(id)).toBe(chunks.join(''))
    const small = tab()
    copyOutput(small, 'a\r\nb\r\n')
    expect(view(small)).toBe('a\r\nb\r\n')
  })

  it('says the alternate screen as it was where its text starts, and the copy\'s word for all of it', () => {
    const id = tab()
    copyOutput(id, '\x1b[?1049hfull screen\r\n')
    for (let i = 0; i < 40; i++) copyOutput(id, `${'p'.repeat(COPY_BLOCK_BYTES - 2)}\r\n`)
    expect(copyOf(id, false)!.alternate).toBe(true)
    expect(copyOf(id, true)!.alternate).toBe(false)
    expect(copyOf(id, false)!.word).toBe('whole')
  })
})

describe('a full or closed block is held packed', () => {
  const text = (n: number): string => `row ${n} ${'the same words again and again '.repeat(40)}\r\n`

  it('the closed blocks are packed off the main thread and the open one stays plain; what is read is the same before and after', async () => {
    const id = tab()
    let sent = ''
    for (let i = 0; i < 400; i++) { const t = text(i); sent += t; copyOutput(id, t) }
    // Nothing is packed yet: a read in between gets the plain text.
    const before = copyBytesForTest(id)!
    expect(before.held).toBeGreaterThanOrEqual(before.text)
    expect(all(id)).toBe(sent)
    await copyPackedForTest()
    expect(all(id)).toBe(sent)
    const after = copyBytesForTest(id)!
    expect(after.text).toBe(before.text)
    // Only the open block (its buffer of one block) and each block's fixed cost are left as they were.
    expect(after.held).toBeLessThan(COPY_BLOCK_BYTES + before.text / 5)
  })

  it('a copy let go of, or begun again, while its blocks wait to be packed holds nothing of them', async () => {
    const id = tab()
    for (let i = 0; i < 40; i++) copyOutput(id, 'w'.repeat(COPY_BLOCK_BYTES))
    releaseCopy(id)
    expect(copyBytesForTest(id)).toBeNull()
    beginCopy(id, 80, 24)
    for (let i = 0; i < 40; i++) copyOutput(id, 'v'.repeat(COPY_BLOCK_BYTES))
    beginCopy(id, 80, 24)
    await copyPackedForTest()
    expect(copyBytesForTest(id)).toEqual({ text: 0, held: 0 })
  })
})

describe('its life', () => {
  it('holds nothing before a spawn: output with no copy makes none', () => {
    copyOutput('never-spawned', 'x')
    copySize('never-spawned', 80, 24, false)
    copyHolderSize('never-spawned', { cols: 80, rows: 24, length: 1 })
    copyGap('never-spawned')
    expect(copyOf('never-spawned')).toBeNull()
  })

  it('stays after its program ends and at every kill, goes at the tab\'s close, and is empty again at the next spawn', () => {
    const id = tab()
    copyOutput(id, 'before')
    expect(heldRows(id)).toContain('earlierOutput')
    // A kill's cleanup (a Restart's, a sweep's, the session's end walk it too) lets go of nothing here.
    walkCleanup(Object.fromEntries(RELEASE_ROWS.map((r) => [r.row, () => {}])) as never, id)
    expect(all(id)).toBe('before')
    beginCopy(id, 90, 30)
    expect(copyOf(id)).toEqual({ parts: [], word: 'whole', alternate: false })
    copyOutput(id, 'after')
    expect(parts(id)[0]).toMatchObject({ cols: 90, rows: 30 })
    walkTabClose(Object.fromEntries(RELEASE_ROWS.map((r) => [r.row, () => {}])) as never, id)
    expect(copyOf(id)).toBeNull()
    expect(copyHeldForTest(id)).toBe(false)
  })

  it('the tab-close row is the only one that lets go of it', () => {
    const row = RELEASE_ROWS.find((r) => r.row === 'earlierOutput')!
    expect(row.block).toBe('tab-close')
    expect('held' in row && row.held).toBe(true)
  })

  it('keeps what the window was sent, whatever wrote it, through the one output pipeline', () => {
    const id = tab()
    const sent: string[] = []
    const win = { isDestroyed: () => false, webContents: { send: (_c: string, d: unknown) => { sent.push(String(d)) } } }
    emitSessionOutput(win, id, 'from the program', { prepare: (raw) => raw.toUpperCase() })
    emitSessionOutput(win, id, ' and a line of the app\'s', MAIN_LINE)
    emitSessionOutput(win, id, '', { prepare: () => '', dropEmpty: true })
    emitSessionOutput(win, id, 'late', { current: () => false })
    emitSessionOutput({ isDestroyed: () => true, webContents: win.webContents }, id, 'no window')
    expect(all(id)).toBe(sent.join(''))
    expect(sent.join('')).toBe('FROM THE PROGRAM and a line of the app\'s')
  })

  it('is memory only and says nothing of its text: it imports no file system and no log line holds output', () => {
    const src = readFileSync(join(process.cwd(), 'src', 'main', 'session-copy.ts'), 'utf8')
    expect(src).not.toMatch(/from '(node:)?(fs|fs\/promises|path|child_process|electron)'/)
    const id = tab()
    const secret = 'SECRET-output-of-the-user'
    copyOutput(id, secret)
    for (let i = 0; i < 40; i++) copyOutput(id, 'q'.repeat(COPY_BLOCK_BYTES))
    copySize(id, 90, 24, false)
    copyGap(id)
    expect(copyOf(id)).not.toBeNull()
    releaseCopy(id)
    expect(logged.join('\n')).not.toContain(secret)
    expect(logged.join('\n')).not.toContain('qqqq')
  })
})
