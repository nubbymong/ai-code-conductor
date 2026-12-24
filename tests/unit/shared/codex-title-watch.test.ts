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
//    without a title set). A title that differs from the one read last stamps the clock only when it is not the text of
//    the last title the output set (a title set where the output was not seen): the clock holds the moment the title
//    was SET, and a read only helps where the output never showed the change. feed() keeps that text (fix round 3's
//    rule was a flag the output raised and each read lowered: the recheck's second paste into a tab the app had typed
//    into already, after a turn that ended on a spinner frame; fix round 4 compares the text, because a look whose
//    answer was taken before the turn's last frame lowered the flag for a title it had not seen).
//  - 2.1.3-beta.42 (#859): one spinner title that stands ALONE after a title at rest (not a spinner) is no turn after
//    CODEX_TITLE_LONE_MS with no other title: on Windows a turn's end can print the title at rest and then one more
//    frame. Two or more frames keep CODEX_TITLE_STALE_MS, and so does a frame whose predecessor the output never showed.
// The last section plays random sequences against a reference that knows each true moment.
// Not checked here: where main's door and the live check get their clock (tests/unit/main/codex-held-screen.test.ts,
// tests/unit/scripts/remote-helper-e2e-job.test.ts).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createCodexTitleWatch, codexTitleStanding, CODEX_TITLE_STALE_MS, CODEX_TITLE_LONE_MS, CODEX_TITLE_TEXT_MAX, codexTitleBusy } from '../../../src/shared/codex-screen'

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

describe('read: the clock holds the moment the title was SET, and a read helps only where the output never showed the change', () => {
  it('a turn after a read: its last frame, set in the output, is timed from the output, not from the next read (the recheck\'s second paste)', () => {
    const w = watched()
    w.watch.feed(OSC0('project'))
    expect(w.watch.read('project')).toBe('project') // the first paste's look: the title at rest
    // The turn runs and ends on one spinner frame; the app does not look until a minute later.
    w.move(1_000)
    w.watch.feed(OSC0(SPIN_A))
    w.move(250)
    w.watch.feed(OSC0(SPIN_B))
    w.move(60_000)
    expect(w.watch.read(SPIN_B), 'a spinner left standing for a minute is no turn running').toBeNull()
    expect(w.watch.sinceSetMs()).toBe(60_000)
  })

  it('and it stays set aside on the look after that (the read is not a title set)', () => {
    const w = watched()
    w.watch.feed(OSC0('project'))
    w.watch.read('project')
    w.watch.feed(OSC0(SPIN_B))
    w.move(60_000)
    expect(w.watch.read(SPIN_B)).toBeNull()
    w.move(5_000)
    expect(w.watch.read(SPIN_B)).toBeNull()
    expect(w.watch.sinceSetMs()).toBe(65_000)
  })

  it('a title the output set a moment ago is a turn running, and stops being one once the limit has passed from THAT moment', () => {
    const w = watched()
    w.watch.read('project')
    w.move(10_000)
    w.watch.feed(OSC2(SPIN_A, ST))
    w.move(CODEX_TITLE_STALE_MS - 1)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(1)
    expect(w.watch.read(SPIN_A)).toBeNull()
  })

  it('a read does not make the next change the output did not show a title the output showed: that one is timed from the read that saw it', () => {
    const w = watched()
    w.watch.feed(OSC0('project'))
    expect(w.watch.read('project')).toBe('project')
    w.move(60_000)
    // A title set where the output was not seen (the holder's own title moved between two reads): it is not the text the output set.
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    expect(w.watch.sinceSetMs()).toBe(0)
    w.move(CODEX_TITLE_STALE_MS - 1)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(1)
    expect(w.watch.read(SPIN_A)).toBeNull()
  })

  it('a title set in the output covers that title only: a read that sees another title the output did not show stamps', () => {
    const w = watched()
    w.watch.feed(OSC0(SPIN_A))
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(60_000)
    expect(w.watch.read(SPIN_A)).toBeNull()
    // Not in the output; a read saw it.
    expect(w.watch.read(SPIN_B)).toBe(SPIN_B)
    expect(w.watch.sinceSetMs()).toBe(0)
  })

  it('a look whose answer was taken before the turn\'s last frame reached the output: the next look is timed from that frame, not from itself (the review of fix round 3)', () => {
    const w = watched()
    w.watch.feed(OSC0(SPIN_A))
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A) // a paste's look, in the middle of the turn
    w.move(250)
    // The turn's last frame arrives while the next look's answer, taken just before it, is on its way: the answer carries the earlier title.
    w.watch.feed(OSC0(SPIN_B))
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    // Nothing looks again for a minute. The next look sees the last frame, which the output set a minute ago: no turn is running.
    w.move(60_000)
    expect(w.watch.read(SPIN_B), 'a spinner left standing for a minute').toBeNull()
    expect(w.watch.sinceSetMs()).toBe(60_000)
  })

  it('a title the output never showed, read after the output set another one, is timed from the read that saw it', () => {
    const w = watched()
    w.watch.feed(OSC0('project'))
    expect(w.watch.read('project')).toBe('project')
    w.move(60_000)
    w.watch.feed(OSC0('folder')) // the output set a plain title...
    w.move(1_000)
    // ...and the holder's screen carries a spinner the output never showed (set where it was not seen): a turn that runs from this read on.
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    expect(w.watch.sinceSetMs()).toBe(0)
    w.move(CODEX_TITLE_STALE_MS - 1)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(1)
    expect(w.watch.read(SPIN_A)).toBeNull()
  })

  it('what a read is compared with is the title\'s TEXT as the output set it, however the chunks cut it, at any byte', () => {
    const whole = OSC2(SPIN_B, ST)
    for (let cut = 1; cut < whole.length; cut++) {
      const w = watched()
      w.watch.feed(OSC0(SPIN_A))
      expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
      w.move(60_000)
      w.watch.feed(whole.slice(0, cut))
      w.watch.feed(whole.slice(cut))
      // A look whose answer was taken before the title arrived carries the earlier one: it is no change.
      expect(w.watch.read(SPIN_A), `cut at ${cut}`).toBe(SPIN_A)
      w.move(60_000)
      // The look a minute on sees a title that differs from the last read: the output showed it, so it is not a change the output did not show.
      expect(w.watch.read(SPIN_B), `cut at ${cut}`).toBeNull()
      expect(w.watch.sinceSetMs(), `cut at ${cut}`).toBe(60_000)
    }
  })

  it('a title the output set that is cancelled (CAN) or never ended is not a title the output showed', () => {
    for (const torn of [`${ESC}]0;${SPIN_B}\x18`, `${ESC}]0;${SPIN_B}`]) {
      const w = watched()
      w.watch.feed(OSC0('project'))
      expect(w.watch.read('project')).toBe('project')
      w.watch.feed(torn)
      w.move(60_000)
      expect(w.watch.read(SPIN_B), JSON.stringify(torn)).toBe(SPIN_B)
      expect(w.watch.sinceSetMs()).toBe(0)
    }
  })

  it('a title longer than the bound is not kept: a look that sees it times it from the read (the side that holds a session back)', () => {
    const w = watched()
    const long = `${SPIN_A} ${'x'.repeat(2_000)}`
    w.watch.feed(OSC0('project'))
    expect(w.watch.read('project')).toBe('project')
    w.move(60_000)
    w.watch.feed(OSC0(long))
    w.move(60_000)
    expect(w.watch.read(long)).toBe(long)
    expect(w.watch.sinceSetMs()).toBe(0)
  })

  it('the bound is a count of characters: a title of that many is kept and one more is not, and a long title spoils nothing after it', () => {
    const spinner = (n: number): string => `${SPIN_A.slice(0, 2)}${'x'.repeat(n - 2)}`
    const kept = spinner(CODEX_TITLE_TEXT_MAX)
    const w1 = watched()
    w1.watch.feed(OSC0('project'))
    expect(w1.watch.read('project')).toBe('project')
    w1.move(60_000)
    w1.watch.feed(OSC0(kept))
    w1.move(60_000)
    expect(w1.watch.read(kept), 'kept: timed from the output').toBeNull()
    expect(w1.watch.sinceSetMs()).toBe(60_000)

    const w2 = watched()
    const long = spinner(CODEX_TITLE_TEXT_MAX + 1)
    w2.watch.feed(OSC0('project'))
    expect(w2.watch.read('project')).toBe('project')
    w2.move(60_000)
    w2.watch.feed(OSC0(long))
    w2.move(60_000)
    expect(w2.watch.read(long), 'not kept: timed from the read').toBe(long)
    expect(w2.watch.sinceSetMs()).toBe(0)
    // A title with no text is no stand-in for the long one that was not kept.
    w2.move(60_000)
    expect(w2.watch.read('')).toBe('')
    expect(w2.watch.sinceSetMs()).toBe(0)
    // And the next title, an ordinary one, is kept again.
    w2.watch.feed(OSC0(SPIN_B))
    expect(w2.watch.read(SPIN_A), 'a look answered before it').toBe(SPIN_A)
    w2.move(60_000)
    expect(w2.watch.read(SPIN_B)).toBeNull()
    expect(w2.watch.sinceSetMs()).toBe(60_000)
  })

  it('a read that sees no change does not stamp, whether or not the output set a title since the last read', () => {
    const w = watched()
    w.watch.feed(OSC0(SPIN_A))
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(CODEX_TITLE_STALE_MS)
    expect(w.watch.read(SPIN_A)).toBeNull()
    w.watch.feed(OSC0(SPIN_A)) // the same title again, set in the output: it counts
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(CODEX_TITLE_STALE_MS)
    expect(w.watch.read(SPIN_A)).toBeNull()
  })

  it('output that sets no title raises nothing: a title that changes under it and is read is timed from the read', () => {
    const w = watched()
    expect(w.watch.read('project')).toBe('project')
    w.move(60_000)
    w.watch.feed('plain text and a screen redraw\r\n')
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    expect(w.watch.sinceSetMs()).toBe(0)
  })
})

// ── one frame alone after a title at rest (2.1.3-beta.42, #859) ──────────────
describe('a lone spinner frame after a title at rest is no turn after CODEX_TITLE_LONE_MS', () => {
  const REST = 'project'

  it('the recorded order (rest, one frame, silence): busy before the limit, none from it on, however long', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    w.move(400)
    w.watch.feed(OSC0(SPIN_A))
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(CODEX_TITLE_LONE_MS - 1)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(1)
    expect(w.watch.read(SPIN_A)).toBeNull()
    w.move(360_000)
    expect(w.watch.read(SPIN_A)).toBeNull()
  })

  // A Windows run recorded two frames, not one: the title at rest at 10,714 ms, frames at 10,726 and 10,812 ms, then
  // nothing, at an empty prompt that took no picture and no text for the long limit.
  it('the recorded order (rest, two frames 12 and 98 ms later, silence): the same leftover, none from the short limit on', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    w.move(12)
    w.watch.feed(OSC0(SPIN_A))
    w.move(86)
    w.watch.feed(OSC0(SPIN_B))
    expect(w.watch.read(SPIN_B)).toBe(SPIN_B)
    w.move(CODEX_TITLE_LONE_MS - 1)
    expect(w.watch.read(SPIN_B)).toBe(SPIN_B)
    w.move(1)
    expect(w.watch.read(SPIN_B)).toBeNull()
  })

  it.each([[300, 'the same leftover', null], [301, 'a turn', SPIN_B]] as const)('a last frame %i ms after the title at rest: %s', (at, _what, after) => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    w.move(12)
    w.watch.feed(OSC0(SPIN_A))
    w.move(at - 12)
    w.watch.feed(OSC0(SPIN_B))
    w.move(CODEX_TITLE_LONE_MS)
    expect(w.watch.read(SPIN_B)).toBe(after)
  })

  it('frames that go on past 300 ms after the title at rest are a turn, and keep the long limit', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    for (const [i, step] of [12, 86, 100, 100, 100].entries()) {
      w.move(step)
      w.watch.feed(OSC0(i % 2 ? SPIN_B : SPIN_A))
    }
    w.move(CODEX_TITLE_STALE_MS - 1)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(1)
    expect(w.watch.read(SPIN_A)).toBeNull()
  })

  it('frames that go on are a turn, set every few hundred milliseconds or not', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    for (let i = 0; i < 40; i++) {
      w.move(300)
      w.watch.feed(OSC0(i % 2 ? SPIN_A : SPIN_B))
      expect(w.watch.read(i % 2 ? SPIN_A : SPIN_B), `frame ${i}`).not.toBeNull()
    }
    w.move(CODEX_TITLE_STALE_MS - 1)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(1)
    expect(w.watch.read(SPIN_A)).toBeNull()
  })

  it('one frame, 1.9 s, a second frame: a turn, though the second is the same text', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    w.watch.feed(OSC0(SPIN_A))
    w.move(1_900)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.watch.feed(OSC0(SPIN_A))
    w.move(CODEX_TITLE_LONE_MS + 5_000)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
  })

  it('the same order split over chunks at every byte', () => {
    const whole = `${OSC0(REST)}${OSC2(SPIN_A, ST)}`
    for (let cut = 1; cut < whole.length; cut++) {
      const w = watched()
      w.watch.feed(whole.slice(0, cut))
      w.watch.feed(whole.slice(cut))
      w.move(CODEX_TITLE_LONE_MS)
      expect(w.watch.read(SPIN_A), `cut at ${cut}`).toBeNull()
    }
  })

  it('a first title that is a spinner, with none at rest before it, keeps the long limit', () => {
    const w = watched()
    w.watch.feed(OSC0(SPIN_A))
    w.move(CODEX_TITLE_LONE_MS + 1)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.move(CODEX_TITLE_STALE_MS)
    expect(w.watch.read(SPIN_A)).toBeNull()
  })

  it('a frame whose predecessor the output never showed keeps the long limit; the next title at rest starts the count over', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    expect(w.watch.read(REST)).toBe(REST)
    expect(w.watch.read('another folder')).toBe('another folder') // set where the output was not seen
    w.watch.feed(OSC0(SPIN_A))
    w.move(CODEX_TITLE_LONE_MS + 1)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    w.watch.feed(OSC0(REST))
    w.watch.feed(OSC0(SPIN_B))
    w.move(CODEX_TITLE_LONE_MS)
    expect(w.watch.read(SPIN_B)).toBeNull()
  })

  it('also on the run\'s first read: a spinner the output never showed gives the frame after it the long limit', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A) // the run's first read: set where the output was not seen
    expect(w.stamped(), 'the first read stamps nothing').toBe(false)
    w.watch.feed(OSC0(SPIN_B))
    w.move(CODEX_TITLE_LONE_MS + 1)
    expect(w.watch.alone()).toBe(false)
    expect(w.watch.read(SPIN_B)).toBe(SPIN_B)
  })

  it('a spinner read from the screen that the output did not set is not taken for the lone one', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    w.watch.feed(OSC0(SPIN_A))
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
    expect(w.watch.read(SPIN_B)).toBe(SPIN_B)
    w.move(CODEX_TITLE_LONE_MS + 1)
    expect(w.watch.read(SPIN_B)).toBe(SPIN_B)
  })

  it('a title too long to keep ends the count: the one frame after it keeps the long limit', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    w.watch.feed(OSC0('x'.repeat(CODEX_TITLE_TEXT_MAX + 1)))
    w.watch.feed(OSC0(SPIN_A))
    w.move(CODEX_TITLE_LONE_MS + 1)
    expect(w.watch.alone()).toBe(false)
    expect(w.watch.read(SPIN_A)).toBe(SPIN_A)
  })

  it('a title begun and cancelled sets nothing: the lone frame stays lone', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    w.watch.feed(`${OSC0(SPIN_A)}${ESC}]0;${SPIN_B}\x18`)
    w.move(CODEX_TITLE_LONE_MS)
    expect(w.watch.read(SPIN_A)).toBeNull()
  })

  it('alone() says whether the last title set is a frame left straight behind a title at rest', () => {
    const w = watched()
    expect(w.watch.alone()).toBe(false)
    w.watch.feed(OSC0(SPIN_A))
    expect(w.watch.alone()).toBe(false)
    w.watch.feed(OSC0(REST))
    expect(w.watch.alone()).toBe(false)
    w.watch.feed(OSC0(SPIN_A))
    expect(w.watch.alone()).toBe(true)
    w.watch.feed(OSC0(SPIN_B))
    expect(w.watch.alone()).toBe(true)
    w.move(301)
    w.watch.feed(OSC0(SPIN_A))
    expect(w.watch.alone()).toBe(false)
  })

  it('standing(title) is the same rule for a look that is not the run\'s: it records nothing and stamps nothing', () => {
    const w = watched()
    w.watch.feed(OSC0(REST))
    w.watch.feed(OSC0(SPIN_A))
    expect(w.watch.standing(SPIN_A)).toBe(SPIN_A)
    w.move(CODEX_TITLE_LONE_MS)
    w.stamped()
    expect(w.watch.standing(SPIN_A)).toBeNull()
    expect(w.watch.standing('a title no output set')).toBe('a title no output set')
    expect(w.watch.standing(null)).toBeNull()
    expect(w.stamped()).toBe(false)
    // Nothing was recorded: a first read of another title still has none to differ from.
    expect(w.watch.read(SPIN_A)).toBeNull()
  })
})

// ── the property ─────────────────────────────────────────────────────────────
// The third hole in one small rule (the first mend counted from the output, the second from any read that saw a
// different title, and this round's recheck found that one stamped the next paste's look), so the class is closed here
// and not the case: random sequences of what a session does, a reference that knows each TRUE moment, and the one
// difference that cannot be avoided allowed. What a sequence plays (a fixed seed, so the same on every run):
//  - a title set in the OUTPUT: a spinner frame, a plain title, the same title again; ended by BEL or by ST, OSC 0 or 2;
//  - a turn's end as recorded on Windows: a title at rest and one spinner frame straight after it (#859);
//  - a title set that the output NEVER showed (the holder's own title moves between two reads);
//  - other output: text, redraws, OSC 1, 8, 10 and 20, which set no title;
//  - a title chunk cut in two at a random byte, time passing between the pieces, reads in between;
//  - a look whose answer was taken before the output's next titles reached feed(): the answer carries the title the last read saw;
//  - time passing, a read of the holder's title, a read that failed (nothing reaches the watch: every reader returns
//    before it asks for the title when the settle gave no screen).
// The reference: for a title the output showed, the moment it ended in the output; for one it never showed, the first
// read that saw it. What the app cannot know, and so is allowed to be either of two moments (it must be one of them):
//  - a title the output never showed that is the very text the output set last (the title goes back to it where no
//    output saw): the app takes it for the output's, and times it from the output;
//  - the first read of a session, which has no earlier title to differ from: the session's opening, by design.
// Everything else is exact: the time since the title was set, after every step, and what the reader is given at every read.
// A spinner the output set as the first one after a title at rest, with no change unseen since, is none from
// CODEX_TITLE_LONE_MS; frames within 300 ms of that title at rest count as that first one. Any other spinner is none from
// CODEX_TITLE_STALE_MS (#859).

/** mulberry32: a small seeded generator. */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type WatchMaker = (now: () => number) => ReturnType<typeof createCodexTitleWatch>

interface Played {
  reads: number
  /** Reads where the app was free to take either of two moments. */
  either: number
  /** Reads that timed a title the output never showed from the read (the only moment the app has for it). */
  fromTheRead: number
  /** Looks whose answer was taken before the output's next titles arrived. */
  late: number
  /** Reads that gave none for a spinner left standing, and reads that gave the spinner. */
  setAside: number
  kept: number
  /** Reads that gave none for a lone frame before the long limit. */
  lone: number
  steps: number
  failure?: string
}

const FRAMES = [0x280b, 0x2819, 0x2839, 0x2838].map((c) => `${String.fromCharCode(c)} project`)
const PLAIN = ['project', 'folder name', 'Codex']
const NOISE = [
  'hello world\r\n',
  `${ESC}[2J${ESC}[H${ESC}[2mAsk Codex${ESC}[22m\r\n`,
  `${ESC}[38;5;244m  a screen redraw ${ESC}[1mwith${ESC}[22m a few sequences ${ESC}[0m\r\n`,
  `${ESC}]8;;http://example.test${ESC}\\link${ESC}]8;;${ESC}\\`,
  `${ESC}]1;${FRAMES[0]}\x07`,
  `${ESC}]10;?\x07`,
  `${ESC}]20;x\x07`,
  `]0;${FRAMES[1]}\x07`, // not a title: no ESC before it
  `${FRAMES[2]} thinking\r\n`,
  '',
]
const SPEND = [0, 1, 7, 250, 999, 1_000, 1_999, 2_000, 5_000, 14_999, 15_000, 15_001, 20_000, 60_000]
const EVENTS = ['spin', 'spin', 'spin', 'plain', 'again', 'again', 'hidden', 'hidden', 'noise', 'noise', 'cut', 'cut', 'time', 'time', 'time', 'read', 'read', 'read', 'read', 'late', 'late', 'failed', 'end', 'end'] as const

function play(make: WatchMaker, seed: number, steps: number): Played {
  const out: Played = { reads: 0, either: 0, fromTheRead: 0, late: 0, setAside: 0, kept: 0, lone: 0, steps: 0 }
  const rnd = seeded(seed)
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]
  let t = 1_000_000
  const watch = make(() => t)
  // The truth: the title the holder's screen carries now.
  let title: string | null = null
  // The reference: when the title was last set, as it knows it (the opening until one is).
  let refSetAt = t
  let lastRead: string | null | undefined
  /** What the last title set since the last read was, and the text of the last title the output set. */
  let lastKind: 'shown' | 'hidden' | null = null
  let lastShownText: string | undefined
  /** The spinners the output set since its last title at rest, those within 300 ms of it counted as one (undefined:
   *  none at rest yet, or a change unseen since), and when that title was set. */
  let refSpins: number | undefined
  let refRestAt = 0
  /** A title chunk delivered in two: the second piece, and whether the title ends in it. */
  let tail: { rest: string; text: string; endsInTail: boolean } | null = null
  const fail = (what: string): void => { if (!out.failure) out.failure = `seed ${seed} step ${out.steps}: ${what}` }

  const shown = (text: string): void => {
    title = text; refSetAt = t; lastShownText = text; lastKind = 'shown'
    if (!codexTitleBusy(text)) { refSpins = 0; refRestAt = t }
    else if (refSpins === 0 || (refSpins !== undefined && t - refRestAt > 300)) refSpins++
  }
  const frame = (text: string, osc: string, end: string): string => `${ESC}]${osc};${text}${end}`
  /** A look: the title the holder's screen carries (by default the standing one; an answer taken earlier carries an older one). */
  const read = (answer: string | null = title): void => {
    const seen = answer
    const got = watch.read(seen)
    const stamp = t - watch.sinceSetMs()
    const changed = lastRead !== undefined && seen !== lastRead
    let allowed: number[]
    if (lastKind === 'hidden') {
      if (lastRead === undefined) allowed = [refSetAt, t]
      else if (changed) allowed = seen === lastShownText ? [refSetAt, t] : [t]
      else allowed = [refSetAt]
    } else allowed = [refSetAt]
    out.reads++
    if (!allowed.includes(stamp)) fail(`the clock says the title was set at ${stamp - 1_000_000} (${t - stamp} ms ago); the reference allows ${allowed.map((a) => a - 1_000_000).join(' or ')} (title ${JSON.stringify(seen)}, kind ${lastKind}, changed ${changed})`)
    if (allowed.length > 1) out.either++
    else if (lastKind === 'hidden' && changed) out.fromTheRead++
    refSetAt = stamp
    // On the first read too (lastRead unknown): a title the output did not set ends the count.
    if (seen !== lastRead && seen !== lastShownText) refSpins = undefined
    const alone = refSpins === 1 && seen === lastShownText
    const limit = alone ? CODEX_TITLE_LONE_MS : CODEX_TITLE_STALE_MS
    const expected = typeof seen === 'string' && codexTitleBusy(seen) && t - refSetAt >= limit ? null : seen
    if (got === null && alone && t - refSetAt < CODEX_TITLE_STALE_MS) out.lone++
    if (got !== expected) fail(`the reader was given ${JSON.stringify(got)}; the title ${JSON.stringify(seen)} was set ${t - refSetAt} ms ago, so ${JSON.stringify(expected)}`)
    if (typeof seen === 'string' && codexTitleBusy(seen)) { if (got === null) out.setAside++; else out.kept++ }
    lastRead = seen
    lastKind = null
  }
  const finishTail = (): void => {
    if (!tail) return
    watch.feed(tail.rest)
    if (tail.endsInTail) shown(tail.text)
    tail = null
  }

  for (let n = 0; n < steps; n++) {
    out.steps = n
    let ev: (typeof EVENTS)[number] | 'finish' = pick(EVENTS)
    if (tail) {
      // A torn title takes nothing between its pieces but time and looks: any other output would be part of the title.
      if (rnd() < 0.4) ev = 'finish'
      else if (ev !== 'time' && ev !== 'read' && ev !== 'failed') ev = 'time'
    }
    if (ev === 'finish') finishTail()
    else if (ev === 'end') {
      for (const text of [pick(PLAIN), pick(FRAMES)]) {
        watch.feed(frame(text, pick(['0', '2']), pick(['\x07', `${ESC}\\`])))
        shown(text)
      }
    }
    else if (ev === 'spin' || ev === 'plain' || ev === 'again') {
      const text = ev === 'spin' ? pick(FRAMES) : ev === 'plain' ? pick(PLAIN) : (title ?? pick(FRAMES))
      watch.feed(frame(text, pick(['0', '2']), pick(['\x07', `${ESC}\\`])))
      shown(text)
    } else if (ev === 'hidden') {
      // A title the holder's screen carries that no output showed. Never the title already standing: no read could see that.
      const candidates = [...FRAMES, ...PLAIN].filter((x) => x !== title)
      title = pick(candidates)
      lastKind = 'hidden'
    } else if (ev === 'late') {
      // A look whose answer was taken (the title standing at the last read) before the output's next titles reached feed(); the
      // answer is read after them, and carries the title the last read saw. Only between two whole titles.
      if (lastRead !== undefined) {
        for (let k = 1 + Math.floor(rnd() * 2); k > 0; k--) {
          const text = rnd() < 0.7 ? pick(FRAMES) : pick(PLAIN)
          watch.feed(frame(text, pick(['0', '2']), pick(['\x07', `${ESC}\\`])))
          shown(text)
        }
        out.late++
        read(lastRead)
      }
    } else if (ev === 'noise') watch.feed(pick(NOISE))
    else if (ev === 'cut') {
      const text = rnd() < 0.7 ? pick(FRAMES) : pick(PLAIN)
      const end = pick(['\x07', `${ESC}\\`])
      const whole = frame(text, pick(['0', '2']), end)
      // The byte that ends the title: the BEL, or the ESC of ST (the terminal dispatches the title there).
      const endsAt = whole.length - (end === '\x07' ? 1 : 2)
      const cut = 1 + Math.floor(rnd() * (whole.length - 1))
      watch.feed(whole.slice(0, cut))
      if (endsAt < cut) shown(text)
      tail = { rest: whole.slice(cut), text, endsInTail: endsAt >= cut }
    } else if (ev === 'time') t += pick(SPEND)
    else if (ev === 'read') read()
    // 'failed': the reader returned before it asked for the title; nothing reaches the watch.
    // After every step the time since the title was set is the reference's.
    if (t - watch.sinceSetMs() !== refSetAt) fail(`the clock says the title was set ${watch.sinceSetMs()} ms ago; the reference says ${t - refSetAt}`)
    if (out.failure) return out
  }
  finishTail()
  read()
  return out
}

/** The same title clock with last round's rule: a read that sees a title that differs from the one read last stamps. */
const lastRound: WatchMaker = (now) => {
  const inner = createCodexTitleWatch(now)
  let last: string | null | undefined
  return {
    feed: (d) => inner.feed(d),
    read: (title) => {
      const seen = typeof title === 'string' ? title : null
      if (last !== undefined && seen !== last) inner.feed(OSC0('x'))
      last = seen
      return inner.read(title)
    },
    sinceSetMs: () => inner.sinceSetMs(),
    standing: (title) => inner.standing(title),
    alone: () => inner.alone(),
  }
}
/** A clock that every read stamps. */
const everyRead: WatchMaker = (now) => {
  const inner = createCodexTitleWatch(now)
  return { ...inner, read: (title) => { inner.feed(OSC0('x')); return inner.read(title) } }
}
/** The first mend: the clock is the last OUTPUT of any kind. */
const anyOutput: WatchMaker = (now) => {
  const inner = createCodexTitleWatch(now)
  return { ...inner, feed: (d) => { inner.feed(d); inner.feed(OSC0('x')) } }
}

/** The rule before #859: a lone frame held for the long limit, like any other. */
const noLoneLimit: WatchMaker = (now) => {
  const inner = createCodexTitleWatch(now)
  return { ...inner, read: (title) => { inner.read(title); return codexTitleStanding(title, inner.sinceSetMs()) } }
}

const SEEDS = Array.from({ length: 150 }, (_, i) => 0x813 + i * 7919)
const STEPS = 100

describe('property: the clock holds the moment the title was set (random sequences, a reference that knows each true moment)', () => {
  const totals = (make: WatchMaker): { played: Played[]; failure?: string } => {
    const played = SEEDS.map((seed) => play(make, seed, STEPS))
    return { played, failure: played.find((p) => p.failure)?.failure }
  }

  it('the clock agrees with the reference at every step of every sequence: a few thousand steps', () => {
    const { played, failure } = totals(createCodexTitleWatch)
    expect(failure).toBeUndefined()
    const sum = (key: 'reads' | 'either' | 'fromTheRead' | 'late' | 'setAside' | 'kept' | 'lone'): number => played.reduce((n, p) => n + p[key], 0)
    // A pass that played too little is no pass: the sequences must reach each case many times.
    expect(SEEDS.length * STEPS).toBeGreaterThanOrEqual(5_000)
    expect(sum('reads')).toBeGreaterThan(1_500)
    expect(sum('setAside'), 'spinners left standing and set aside').toBeGreaterThan(100)
    expect(sum('lone'), 'lone frames set aside before the long limit').toBeGreaterThan(20)
    expect(sum('kept'), 'spinners of a turn running and kept').toBeGreaterThan(500)
    expect(sum('fromTheRead'), 'titles the output never showed, timed from the read that saw them').toBeGreaterThan(50)
    expect(sum('late'), 'looks whose answer came before the output\'s next titles').toBeGreaterThan(100)
    expect(sum('either'), 'reads where the app could not know which moment').toBeGreaterThan(0)
    expect(sum('either'), 'the allowed difference is rare, not the rule').toBeLessThan(sum('reads') / 5)
  })

  it.each([
    ['last round\'s rule (a read that sees a different title stamps)', lastRound],
    ['a clock that every read stamps', everyRead],
    ['the first mend (the last output of any kind)', anyOutput],
    ['a lone frame held for the long limit', noLoneLimit],
  ] as const)('fails for %s', (_name, make) => {
    expect(totals(make).failure, 'the sequences must catch it').toBeDefined()
  })
})

// The conformance suites drive a real Codex, so they run on CI only. A wait there that reads the raw title takes a spinner left standing for a
// turn that runs, and waits out its whole time on a composer that is empty and ready (run 51571125075, Codex 0.153.4 on Windows).
describe('the conformance suites\' waits for a ready composer', () => {
  it.each(['codex-real-cli-conformance.test.ts', 'codex-rights-conformance.ts'])('%s reads the title as the app does, by its clock', (suite) => {
    const src = readFileSync(resolve(__dirname, '../../integration', suite), 'utf8')
    expect(src.match(/const (?:r|again) = readCodexScreen\([^\n]*\{ title \}\)/g) ?? []).toEqual([])
    expect(src).toContain('createCodexTitleWatch()')
  })
})
