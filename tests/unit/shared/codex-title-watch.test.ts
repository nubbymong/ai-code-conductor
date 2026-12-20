// 2.1.3-beta.42, lane MACP41 stage 3 (fix round 2): a window title's clock.
//
// The first mend of the stale spinner title counted the quiet time from the session's last OUTPUT. The first
// key the app pressed made Codex draw its placeholder, which is output, so the stale frame counted as a turn
// running again for another 15 s, longer than the 10 s the picture waits for its placeholder and the 5 s
// the text waits to be confirmed. The clock is the last time a title was SET: a running spinner sets it every
// few hundred milliseconds, a stale one never does. `createCodexTitleWatch` (src/shared/codex-screen.ts) keeps it:
//  - feed(chunk): stamps when the chunk ends a window title, OSC 0 or 2 ended by BEL or by ST, also when the
//    sequence is split over any number of chunks at any byte; nothing else stamps it;
//  - read(title): the title as a reader should take it (a spinner left standing is none after CODEX_TITLE_STALE_MS
//    without a title set), and a title that differs from the one read last stamps the clock (a title set where
//    the output was not seen).
// Not checked here: where main's door and the live check get their clock (tests/unit/main/codex-held-screen.test.ts,
// tests/unit/scripts/remote-helper-e2e-job.test.ts).
import { describe, it, expect } from 'vitest'
import { createCodexTitleWatch, CODEX_TITLE_STALE_MS, codexTitleBusy } from '../../../src/shared/codex-screen'

const ESC = '\x1b'
const SPIN_A = `${String.fromCharCode(0x280b)} project`
const SPIN_B = `${String.fromCharCode(0x2819)} project`
const OSC0 = (title: string, end = '\x07'): string => `${ESC}]0;${title}${end}`
const OSC2 = (title: string, end = '\x07'): string => `${ESC}]2;${title}${end}`
const ST = `${ESC}\\`

/** A watch on a clock the test moves. */
function watched(): { watch: ReturnType<typeof createCodexTitleWatch>; move: (ms: number) => void; stamped: () => boolean } {
  let t = 1_000_000
  const watch = createCodexTitleWatch(() => t)
  let seenAt = t
  return {
    watch,
    move: (ms) => { t += ms },
    // Whether the clock was stamped since the last look: the time since the title was set went back to 0.
    stamped: () => { const was = seenAt; seenAt = t - watch.sinceSetMs(); return seenAt !== was },
  }
}

describe('feed: what stamps the clock', () => {
  it.each([
    ['OSC 0 ended by BEL', OSC0(SPIN_A)],
    ['OSC 2 ended by BEL', OSC2(SPIN_A)],
    ['OSC 0 ended by ST', OSC0(SPIN_A, ST)],
    ['OSC 2 ended by ST', OSC2(SPIN_A, ST)],
    ['a title with no text', OSC0('')],
    ['a title after other output', `${ESC}[2J${ESC}[Hhello\r\n${OSC0(SPIN_A)}more`],
    ['the second of two titles in one chunk', `${OSC0(SPIN_A)}text${OSC0(SPIN_B)}`],
  ])('%s', (_name, chunk) => {
    const w = watched()
    w.move(30_000)
    w.stamped()
    w.watch.feed(chunk)
    expect(w.stamped()).toBe(true)
    expect(w.watch.sinceSetMs()).toBe(0)
  })

  it.each([
    ['plain text', 'hello world\r\n'],
    ['a screen redraw', `${ESC}[2J${ESC}[H${ESC}[2mAsk Codex${ESC}[22m\r\n`],
    ['a hyperlink (OSC 8)', `${ESC}]8;;http://example.test${ESC}\\link${ESC}]8;;${ESC}\\`],
    ['OSC 1 (the icon name)', `${ESC}]1;${SPIN_A}\x07`],
    ['OSC 10 (a colour query)', `${ESC}]10;?\x07`],
    ['OSC 20, whose number starts with 2', `${ESC}]20;x\x07`],
    ['a title that is begun and never ended', `${ESC}]0;${SPIN_A}`],
    ['a title cancelled by CAN', `${ESC}]0;${SPIN_A}\x18`],
    ['a title cancelled by SUB', `${ESC}]2;${SPIN_A}\x1a`],
    ['ESC ] and nothing after', `${ESC}]`],
    ['an ESC at the end', `text${ESC}`],
    ['the text of a title that is not one: "]0;" with no ESC', `]0;${SPIN_A}\x07`],
    ['a spinner glyph in ordinary output', `${SPIN_A} thinking\r\n`],
  ])('%s does not', (_name, chunk) => {
    const w = watched()
    w.move(30_000)
    w.stamped()
    w.watch.feed(chunk)
    expect(w.stamped()).toBe(false)
    expect(w.watch.sinceSetMs()).toBe(30_000)
  })

  it('stamps at the end of the title, not at its start', () => {
    const w = watched()
    w.move(30_000)
    w.stamped()
    w.watch.feed(`${ESC}]0;${SPIN_A}`)
    expect(w.stamped()).toBe(false)
    w.move(2_000)
    w.watch.feed('\x07')
    expect(w.stamped()).toBe(true)
  })

  it('a title split at EVERY byte of its sequence is stamped once it is whole, and not before', () => {
    for (const whole of [OSC0(SPIN_A), OSC2(SPIN_A, ST), `${ESC}[2Jx${OSC0(SPIN_B)}y`]) {
      const stampAt = whole.lastIndexOf('\x07') >= 0 ? whole.lastIndexOf('\x07') : whole.lastIndexOf(ESC) // the byte that ends the title
      for (let cut = 1; cut < whole.length; cut++) {
        const w = watched()
        w.move(30_000)
        w.stamped()
        w.watch.feed(whole.slice(0, cut))
        const early = w.stamped()
        w.watch.feed(whole.slice(cut))
        const after = w.stamped()
        expect(early || after, `${JSON.stringify(whole)} cut at ${cut}`).toBe(true)
        // Before the ending byte has arrived it is not stamped.
        if (cut <= stampAt) expect(early, `${JSON.stringify(whole)} cut at ${cut}: not before its end`).toBe(false)
      }
    }
  })

  it('a title split over three or more chunks, one character at a time, is stamped when it ends', () => {
    const w = watched()
    w.move(30_000)
    w.stamped()
    const whole = OSC0(SPIN_A)
    for (let i = 0; i < whole.length - 1; i++) {
      w.watch.feed(whole[i])
      expect(w.stamped(), `after ${i + 1} characters`).toBe(false)
    }
    w.watch.feed(whole[whole.length - 1])
    expect(w.stamped()).toBe(true)
  })

  it('an ST split between its ESC and its backslash is stamped at the ESC and takes the backslash as no start of anything', () => {
    const w = watched()
    w.move(30_000)
    w.stamped()
    w.watch.feed(`${ESC}]2;${SPIN_A}${ESC}`)
    expect(w.stamped()).toBe(true)
    w.move(1_000)
    w.watch.feed('\\ and then plain text')
    expect(w.stamped()).toBe(false)
  })

  it('a torn title that is never finished costs a few flags and nothing that grows: a megabyte of it does not stamp', () => {
    const w = watched()
    w.move(30_000)
    w.stamped()
    w.watch.feed(`${ESC}]0;`)
    const filler = 'x'.repeat(1 << 20)
    for (let i = 0; i < 4; i++) w.watch.feed(filler)
    expect(w.stamped()).toBe(false)
    // And it is still a title in progress: the end stamps it.
    w.watch.feed('\x07')
    expect(w.stamped()).toBe(true)
  })

  it('a title begun and then followed by another escape sequence is ended there, as the terminal does', () => {
    const w = watched()
    w.move(30_000)
    w.stamped()
    w.watch.feed(`${ESC}]0;${SPIN_A}${ESC}[2J`)
    expect(w.stamped()).toBe(true)
  })

  it('an ESC ] inside what a torn title was, after its end, begins the next one', () => {
    const w = watched()
    w.move(30_000)
    w.stamped()
    w.watch.feed(`${ESC}]0;${SPIN_A}${ESC}]2;${SPIN_B}`)
    expect(w.stamped()).toBe(true)
    w.move(5_000)
    w.watch.feed('\x07')
    expect(w.stamped()).toBe(true)
  })

  it('a megabyte of output that sets no title stamps nothing, in a few milliseconds', () => {
    const w = watched()
    w.move(30_000)
    w.stamped()
    const line = `${ESC}[38;5;244m  some output of a screen redraw, ${ESC}[1mwith${ESC}[22m a few sequences ${ESC}[0m\r\n`
    const burst = line.repeat(Math.ceil((1 << 20) / line.length))
    const began = performance.now()
    w.watch.feed(burst)
    const took = performance.now() - began
    expect(w.stamped()).toBe(false)
    // A generous bound, for a slow machine; the figure in the report is the measured one.
    expect(took).toBeLessThan(500)
  })
})

describe('feed and read: a spinner that runs is never stale, one left standing is', () => {
  it('a turn whose spinner is set every second is read as running for ten minutes of clock', () => {
    const w = watched()
    for (let s = 0; s < 600; s++) {
      w.move(1_000)
      w.watch.feed(OSC0(SPIN_A))
      expect(w.watch.read(SPIN_A), `at ${s + 1} s`).toBe(SPIN_A)
    }
  })

  it('also when its titles are the only output, and also when the same glyph is set twice running', () => {
    const w = watched()
    for (let s = 0; s < 300; s++) {
      w.move(2_000)
      // The same frame, again and again: the holder's title never differs between two reads, only the output says it was set.
      w.watch.feed(OSC2(SPIN_A, ST))
      expect(w.watch.read(SPIN_A), `at ${(s + 1) * 2} s`).toBe(SPIN_A)
    }
  })

  it('a spinner left standing is none from the limit on, however much other output comes', () => {
    const w = watched()
    w.watch.feed(OSC0(SPIN_A))
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(CODEX_TITLE_STALE_MS - 1)
    w.watch.feed('the screen Codex draws after a key, a picture and a text\r\n')
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(1)
    expect(w.watch.read(SPIN_A)).toBeNull()
    for (let i = 0; i < 20; i++) {
      w.move(1_000)
      w.watch.feed(`${ESC}[2J${ESC}[H[Image #1] I just pasted an image, please view it.\r\n`)
      expect(w.watch.read(SPIN_A), `after ${i + 1} more draws`).toBeNull()
    }
  })

  it('a title set again after the stale one counts again', () => {
    const w = watched()
    w.watch.feed(OSC0(SPIN_A))
    w.move(CODEX_TITLE_STALE_MS * 4)
    expect(w.watch.read(SPIN_A)).toBeNull()
    w.watch.feed(OSC0(SPIN_B))
    expect(w.watch.read(SPIN_B)).toBe(SPIN_B)
  })

  it('a title that is not a spinner is read as it is however long it stands', () => {
    const w = watched()
    w.watch.feed(OSC0('project'))
    w.move(CODEX_TITLE_STALE_MS * 40)
    expect(w.watch.read('project')).toBe('project')
    expect(codexTitleBusy('project')).toBe(false)
  })
})

describe('read: the clock of a session whose output was not seen', () => {
  it('the first read has no earlier title to differ from: a session opened a moment ago is not stale at once', () => {
    const w = watched()
    w.move(500)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
  })

  it('a title that differs from the one read last stamps the clock, so a spinner set where no output was seen keeps counting', () => {
    const w = watched()
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(CODEX_TITLE_STALE_MS - 1_000)
    expect(w.watch.read(SPIN_B)).toBe(SPIN_B)
    w.move(CODEX_TITLE_STALE_MS - 1_000)
    expect(w.watch.read(SPIN_B)).toBe(SPIN_B)
    w.move(2_000)
    expect(w.watch.read(SPIN_B)).toBeNull()
  })

  it('the same title read again does not stamp it', () => {
    const w = watched()
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(CODEX_TITLE_STALE_MS)
    expect(w.watch.read(SPIN_A)).toBeNull()
    expect(w.watch.read(SPIN_A)).toBeNull()
  })

  it('no title and an unknown title read as none', () => {
    const w = watched()
    expect(w.watch.read(null)).toBeNull()
    expect(w.watch.read(undefined)).toBeNull()
  })
})
