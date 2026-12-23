// 2.1.3-beta.19 section 4: Codex 0.170.0 and 0.172.0 add
// the thread's title to the footer once a prompt is sent ("<model> <effort> .
// <folder> . <title>"), and where that does not fit across the pane Codex
// wraps it at a word onto a second row, at the footer's indent (Codex's TUI at
// the rust-v0.170.0 and rust-v0.172.0 tags: bottom_pane/status_line.rs,
// wrap_rows, to the width of the footer's area less the two cells footer.rs's
// inset_footer_hint_area takes at the left). Until this section the reader
// refused every such screen, so the app typed nothing into that Codex: no
// canvas note, no Ask Conductor question, no app Codex command, no Watchdog
// retry, and a prompt button said "not sent".
//
// The reader now takes the wrapped footer in its recorded shape only, matched
// whole as the hint rows are (tests/unit/shared/codex-screen-hint-rows.test.ts):
// row one the footer with the title begun after its folder, cut at the pane's
// edge (row two's first word, with the space the wrap took, would have passed
// the row's last cell), and row two the rest of the title at the footer's
// indent and none of Codex's other rows. The screen's state, the draft and
// height readers, and the three readers that confirm a typed text (a command,
// a text, a paste placeholder) take the same shape, so a text typed over it is
// confirmed and Enter pressed, or taken back.
//
// The screens are the bottom six rows of the last screen of each recording
// that shows the wrap (helper/fixtures/screens/<name>.rows.json), copied as
// recorded (each row's end is its text's length: every cell is one wide), with
// the prompt glyph, the middle dot, the left arrow, the warning sign and the
// braille spinner written as code points; each with the window title its
// output last set. Probe P19 recorded them after its short prompt: Codex
// 0.170.0 on macOS and both Windows ConPTYs, Codex 0.172.0 (beta.18 section
// 7.4's hold) on both ConPTYs.
//
// Not checked here:
//  - a text typed at the composer over a wrapped footer: no recording holds
//    one, so those screens are built from the recorded rows (Codex hides its
//    hint row once a text is typed, as codex170-macos-queue-hint's events 38
//    to 40 show over a footer of one row);
//  - Codex 0.172.0 on macOS and Linux, and Codex 0.170.0 on Linux (its footer
//    did not wrap there after the same prompt: codex170-linux-after-reply);
//  - a wrap at a space inside the folder, after the dot between the folder
//    and the title, or inside a part that is longer than a row: not
//    recorded, so refused (below). The wrap before that dot is read since
//    2.1.3-beta.42 (codex-screen-turn.test.ts), and so is a footer on three
//    rows or more, each following the one above by the same rules (#845; the
//    last block). A wrap inside the folder at a break Codex takes with no
//    space (after "/", or at a hyphen) is read since 2.1.3-beta.35;
//  - a row two whose first word is of wide characters: the reader counts it
//    in code points, not cells, so it counts short and that wrap can stay
//    refused (the safe side; not recorded);
//  - a reply streaming on macOS: its wrapped screen reads ready, as Codex
//    0.157.1's does with a footer of one row (the corpus
//    test lists both).
import { describe, it, expect } from 'vitest'
import { Terminal } from '@xterm/headless'
import {
  readCodexScreen, codexComposerDraft, codexComposerRows, codexCommandTyped, codexTextTyped,
  codexPastedContentShown, readXtermScreen, codexFooterModels, codexFooterReading, type CodexFooterModels, type ScreenLine, type XtermLike,
} from '../../../src/shared/codex-screen'
import { codexComposerState, codexPlanModeOnScreen } from '../renderer/codex-screen-readings'
import { codexPromptBoxText, codexQuestionReading, codexTurnRowShown } from '../../../src/shared/codex-screen'
import { submitToCodexComposer } from '../../../src/main/providers/codex/composer-submit'

const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const ARROW = String.fromCharCode(0x2190)
const WARN = String.fromCharCode(0x26a0)
const W = 120
const row = (text: string, typed: string, end: number): ScreenLine => ({ text, typed, inverse: '', width: W, end })
const blank = (): ScreenLine => row('', '', 0)
const plain = (text: string): ScreenLine => row(text, text, text.length)
/** The empty composer: the prompt glyph, then Codex's dim placeholder. */
const EMPTY = row(`${P} Ask Codex to do anything`, P, 26)
const QUEUED = plain(`${P} p19 queued draft`)

const AGENTS = plain(`  ${ARROW} for agents ${DOT} ? for shortcuts`)
const AGENTS_WARNING = plain(`  ${ARROW} for agents ${DOT} ? for shortcuts${' '.repeat(63)}${WARN} 1 warning ${DOT} f2 to view`)
const QUEUE_HINT = plain('  tab to queue message')
const WARNING = `${WARN} 1 warning ${DOT} f2 to view`
const COUNT_ALONE = plain(`${' '.repeat(W - 1 - WARNING.length)}${WARNING}`)

/** The two rows of each recorded wrapped footer, as recorded. */
const TITLE_HEAD = "p19 short: print the probe's short"
const WIN170 = (conpty: 'bundled' | 'system', launch: 'short' | 'queue'): ScreenLine[] => [
  plain(`  p19-probe default ${DOT} ~\\AppData\\Local\\Temp\\p19-9qw1BB\\codex-${conpty}-${launch}-1\\work ${DOT} ${TITLE_HEAD}`),
  plain('  reply'),
]
const MAC170 = (launch: 'short' | 'queue'): ScreenLine[] => [
  plain(`  p19-probe default ${DOT} /private/var/folders/q2/p1t6rgxj5fj32g1dc7dmd49r0000gn/T/p19-yqcGCX/codex-pty-${launch}-1/work ${DOT} p19`),
  plain("  short: print the probe's short reply"),
]
const WIN172 = (conpty: 'bundled' | 'system'): ScreenLine[] => [
  plain(`  GPT-6.1 Terra low ${DOT} ~\\AppData\\Local\\Temp\\p19-MAYv6e\\codex-${conpty}-tseq-1\\work ${DOT} ${TITLE_HEAD}`),
  plain('  reply'),
]

/** The window titles the recordings' output last set: at rest, and with
 *  Codex's braille spinner while a reply streams (Windows and Linux only). */
const AT_REST = "p19 short: print the probe's short reply | work"
const spinning = (code: number): string => `${String.fromCharCode(code)} ${AT_REST}`

interface Recorded { screen: ScreenLine[]; title: string; reads: 'ready' | 'busy'; text: string; models: CodexFooterModels }
const RECORDED: Record<string, Recorded> = {
  'codex170-windows-bundled-after-reply': { screen: [blank(), EMPTY, blank(), ...WIN170('bundled', 'short'), AGENTS_WARNING], title: AT_REST, reads: 'ready', text: '', models: codexFooterModels(['p19-probe'], { unlisted: false }) },
  'codex170-windows-system-after-reply': { screen: [blank(), EMPTY, blank(), ...WIN170('system', 'short'), AGENTS_WARNING], title: AT_REST, reads: 'ready', text: '', models: codexFooterModels(['p19-probe'], { unlisted: false }) },
  'codex170-macos-after-reply': { screen: [blank(), EMPTY, blank(), ...MAC170('short'), AGENTS_WARNING], title: AT_REST, reads: 'ready', text: '', models: codexFooterModels(['p19-probe'], { unlisted: false }) },
  'codex170-windows-bundled-mid-reply': { screen: [blank(), EMPTY, blank(), ...WIN170('bundled', 'short'), AGENTS_WARNING], title: spinning(0x2807), reads: 'busy', text: '', models: codexFooterModels(['p19-probe'], { unlisted: false }) },
  'codex170-windows-system-mid-reply': { screen: [blank(), EMPTY, blank(), ...WIN170('system', 'short'), AGENTS_WARNING], title: spinning(0x2807), reads: 'busy', text: '', models: codexFooterModels(['p19-probe'], { unlisted: false }) },
  // On macOS nothing on screen or in the title says a reply streams.
  'codex170-macos-mid-reply': { screen: [blank(), EMPTY, blank(), ...MAC170('short'), AGENTS_WARNING], title: AT_REST, reads: 'ready', text: '', models: codexFooterModels(['p19-probe'], { unlisted: false }) },
  'codex170-windows-bundled-queue-hint': { screen: [blank(), QUEUED, blank(), ...WIN170('bundled', 'queue'), QUEUE_HINT], title: spinning(0x2838), reads: 'busy', text: 'p19 queued draft', models: codexFooterModels(['p19-probe'], { unlisted: false }) },
  'codex170-macos-queue-hint': { screen: [blank(), QUEUED, blank(), ...MAC170('queue'), QUEUE_HINT], title: AT_REST, reads: 'busy', text: 'p19 queued draft', models: codexFooterModels(['p19-probe'], { unlisted: false }) },
  'codex172-windows-bundled-wrapped-after-reply': { screen: [blank(), EMPTY, blank(), ...WIN172('bundled'), AGENTS], title: AT_REST, reads: 'ready', text: '', models: codexFooterModels(['gpt-6.1-terra'], { unlisted: false }) },
  'codex172-windows-system-wrapped-after-reply': { screen: [blank(), EMPTY, blank(), ...WIN172('system'), AGENTS], title: AT_REST, reads: 'ready', text: '', models: codexFooterModels(['gpt-6.1-terra'], { unlisted: false }) },
}

/** Row one and row two of a recorded wrapped footer (Codex 0.170.0, the
 *  bundled ConPTY: row one ends at 117 of 120, row two is "  reply"). */
const [ROW_ONE, ROW_TWO] = WIN170('bundled', 'short')
/** A screen down to the footer: the empty composer and the blank row under it. */
const TOP = [blank(), EMPTY, blank()]
/** The composer holding `text`, then the blank row under it. */
const typedTop = (text: string): ScreenLine[] => [blank(), plain(`${P} ${text}`), blank()]
/** Row one cut to end at `end` cells (its folder shortened or lengthened). */
const rowOneEndingAt = (end: number): ScreenLine => {
  const tail = ` ${DOT} ${TITLE_HEAD}`
  const head = `  p19-probe default ${DOT} ~\\AppData\\Local\\Temp\\`
  return plain(`${head}${'x'.repeat(end - head.length - tail.length - 5)}\\work${tail}`)
}

describe('Codex 0.170.0 and 0.172.0: the footer wrapped onto two rows (2.1.3-beta.19 section 4, #436)', () => {
  it('holds every recorded wrapped screen (a vacuous pass is no pass)', () => {
    expect(Object.keys(RECORDED)).toHaveLength(10)
    for (const [name, { screen }] of Object.entries(RECORDED)) {
      expect(screen, name).toHaveLength(6)
      expect(screen[3].end, name).toBeGreaterThanOrEqual(115)
    }
  })

  it('each recorded wrapped screen reads its state, with its title as the app reads it, and with the session\'s models', () => {
    for (const [name, { screen, title, reads, text, models }] of Object.entries(RECORDED)) {
      expect(readCodexScreen(screen, null, { title }), name).toEqual({ screen: reads, text })
      expect(readCodexScreen(screen, models, { title }), name).toEqual({ screen: reads, text })
    }
  })

  it('read without the title, the screens whose only busy sign is the spinner read their rows: ready, the queue hint busy', () => {
    for (const [name, { screen, text }] of Object.entries(RECORDED)) {
      const rows = name.endsWith('queue-hint') ? 'busy' : 'ready'
      expect(readCodexScreen(screen), name).toEqual({ screen: rows, text })
      expect(codexComposerState(screen), name).toBe(rows)
    }
  })

  it('with a list that lacks the model, no row is the footer: no prompt', () => {
    for (const [name, { screen, title }] of Object.entries(RECORDED)) {
      expect(readCodexScreen(screen, codexFooterModels(['gpt-5.5'], { unlisted: false }), { title }).screen, name).toBe('no-prompt')
    }
  })

  it('what the composer holds is read over the wrapped footer, and its height is one row', () => {
    for (const [name, { screen, text }] of Object.entries(RECORDED)) {
      expect(codexComposerDraft(screen), name).toBe(text.replace(/\s+/g, ''))
      expect(codexComposerRows(screen), name).toBe(1)
    }
  })

  // 2.1.3-beta.42 (#845): a wrapped footer is read from its first row, so it reads as a footer of one row does.
  it('over a wrapped footer Plan mode reads off where none is named', () => {
    for (const [name, { screen }] of Object.entries(RECORDED)) expect(codexPlanModeOnScreen(screen), name).toBe(false)
  })

  it('a command, a text and a paste placeholder typed over the wrapped footer are confirmed (Codex hides its hint row once a text is typed)', () => {
    for (const footer of [WIN170('bundled', 'short'), MAC170('short'), WIN172('system')]) {
      expect(codexCommandTyped([...typedTop('/model'), ...footer], '/model', null, AT_REST)).toBe(true)
      expect(codexTextTyped([...typedTop('p19 note'), ...footer], 'p19 note', null, AT_REST)).toBe(true)
      expect(codexPastedContentShown([...typedTop('[Pasted Content 1200 chars]'), ...footer], 1200, null, AT_REST)).toBe(true)
      // The warning count Codex keeps alone under the footer once a text is typed.
      expect(codexTextTyped([...typedTop('p19 note'), ...footer, COUNT_ALONE], 'p19 note', null, AT_REST)).toBe(true)
      expect(codexCommandTyped([...typedTop('/model'), ...footer, COUNT_ALONE], '/model', null, AT_REST)).toBe(true)
      expect(codexPastedContentShown([...typedTop('[Pasted Content 1200 chars]'), ...footer, COUNT_ALONE], 1200, null, AT_REST)).toBe(true)
      expect(readCodexScreen([...typedTop('p19 note'), ...footer, COUNT_ALONE], null, { title: AT_REST })).toEqual({ screen: 'ready', text: 'p19 note' })
    }
  })

  it('a text Codex wraps onto a second composer row is read and confirmed over the wrapped footer, two rows high', () => {
    const first = 'Please check the second panel: the Save button label is cut off at narrow widths, and its icon sits too far left of'
    const rest = 'it. Thanks'
    const screen = [blank(), plain(`${P} ${first}`), plain(`  ${rest}`), blank(), ROW_ONE, ROW_TWO]
    expect(codexTextTyped(screen, `${first} ${rest}`, null, AT_REST)).toBe(true)
    expect(codexComposerDraft(screen)).toBe(`${first}${rest}`.replace(/\s+/g, ''))
    expect(codexComposerRows(screen)).toBe(2)
  })

  it('a text is not confirmed over the wrapped footer while a turn runs or for another text', () => {
    const screen = [...typedTop('p19 note'), ROW_ONE, ROW_TWO]
    expect(codexTextTyped(screen, 'p19 note', null, spinning(0x2807))).toBe(false)
    expect(codexTextTyped([blank(), plain('  Working (3s, esc to interrupt)'), ...screen], 'p19 note', null, AT_REST)).toBe(false)
    expect(codexTextTyped(screen, 'p19 notes', null, AT_REST)).toBe(false)
    expect(readCodexScreen([blank(), plain('  Working (3s, esc to interrupt)'), ...TOP, ROW_ONE, ROW_TWO, AGENTS]).screen).toBe('busy')
  })

  it('a prompt on screen over the wrapped footer reads blocked, and nothing typed is confirmed', () => {
    const prompt = plain('  Would you like to run the following command?')
    expect(readCodexScreen([prompt, ...TOP, ROW_ONE, ROW_TWO, AGENTS]).screen).toBe('blocked')
    expect(codexTextTyped([prompt, ...typedTop('p19 note'), ROW_ONE, ROW_TWO], 'p19 note')).toBe(false)
  })

  // The mutant "any second row accepted": each row here sits under a footer row
  // cut at the edge, and none is the recorded continuation.
  it('a second row not of the recorded shape keeps the screen refused, and no reader takes it', () => {
    const rows: Record<string, ScreenLine> = {
      'at 0': plain('reply'),
      'at 1': plain(' reply'),
      'at 3': plain('   reply'),
      'at 4': plain('    reply'),
      'two spaces inside': plain('  reply  now'),
      'right-aligned': plain(`${' '.repeat(W - 2 - 'Plan mode'.length)}Plan mode`),
      'a word that fits on row one': plain('  ok'),
    }
    for (const [what, two] of Object.entries(rows)) {
      expect(readCodexScreen([...TOP, ROW_ONE, two]).screen, what).toBe('unrecognised')
      expect(readCodexScreen([...TOP, ROW_ONE, two, AGENTS]).screen, `${what}, over the hint row`).toBe('unrecognised')
      expect(codexComposerDraft([...TOP, ROW_ONE, two]), what).toBeNull()
      expect(codexComposerRows([...TOP, ROW_ONE, two]), what).toBeNull()
      expect(codexTextTyped([...typedTop('p19 note'), ROW_ONE, two], 'p19 note'), what).toBe(false)
      expect(codexCommandTyped([...typedTop('/model'), ROW_ONE, two], '/model'), what).toBe(false)
      expect(codexPastedContentShown([...typedTop('[Pasted Content 1200 chars]'), ROW_ONE, two], 1200), what).toBe(false)
    }
  })

  it('one of Codex\'s own rows under a footer row cut at the edge is never its second row: the screen is refused, and no text typed over it is confirmed', () => {
    const rows: Record<string, ScreenLine> = {
      'a footer of its own': plain(`  GPT-5.5 medium ${DOT} /tmp/p19/work`),
      'a footer of a model not listed': plain(`  o9 high ${DOT} /tmp/p19/work`),
      'a popup row': plain('  /model  choose what model and reasoning effort to use'),
      'a popup row, single-spaced': plain('  /model'),
    }
    for (const [what, two] of Object.entries(rows)) {
      expect(readCodexScreen([...TOP, ROW_ONE, two]).screen, what).toBe('unrecognised')
      expect(readCodexScreen([...TOP, ROW_ONE, two], codexFooterModels(['p19-probe'], { unlisted: false })).screen, `${what}, with the session's model`).toBe('unrecognised')
      expect(codexTextTyped([...typedTop('p19 note'), ROW_ONE, two], 'p19 note'), what).toBe(false)
      expect(codexPastedContentShown([...typedTop('[Pasted Content 1200 chars]'), ROW_ONE, two], 1200), what).toBe(false)
    }
  })

  // The queue hint says a turn runs (on macOS it is the only sign): no Enter over it.
  it('a hint row is never the second row of a footer cut at the edge, and under the wrapped footer it stops the confirm readers: nothing typed is confirmed', () => {
    const cases: ReadonlyArray<readonly [string, ScreenLine[]]> = [
      ['the queue hint under a footer of one row', [ROW_ONE, QUEUE_HINT]],
      ['the shortcuts hint under a footer of one row', [rowOneEndingAt(119), plain('  ? for shortcuts')]],
      ['the rebound shortcuts hint under a footer of one row', [rowOneEndingAt(118), plain('  f6 for shortcuts')]],
      ['the agents hint under a footer of one row', [rowOneEndingAt(119), AGENTS]],
      ['the queue hint under the wrapped footer', [ROW_ONE, ROW_TWO, QUEUE_HINT]],
      ['the agents hint under the wrapped footer', [ROW_ONE, ROW_TWO, AGENTS]],
    ]
    for (const [what, under] of cases) {
      expect(codexTextTyped([...typedTop('p19 note'), ...under], 'p19 note', null, AT_REST), what).toBe(false)
      expect(codexCommandTyped([...typedTop('/model'), ...under], '/model', null, AT_REST), what).toBe(false)
      expect(codexPastedContentShown([...typedTop('[Pasted Content 1200 chars]'), ...under], 1200, null, AT_REST), what).toBe(false)
    }
    // The text typed while a reply streams is still read, so composer-submit can take it back.
    expect(readCodexScreen([...typedTop('p19 note'), ROW_ONE, QUEUE_HINT], null, { title: AT_REST })).toEqual({ screen: 'busy', text: 'p19 note' })
    expect(codexComposerDraft([...typedTop('p19 note'), ROW_ONE, ROW_TWO, QUEUE_HINT])).toBe('p19note')
  })

  it('a popup row or a footer of one row under the wrapped footer: a command typed over them is not confirmed', () => {
    expect(codexCommandTyped([...typedTop('/model'), ROW_ONE, ROW_TWO, plain('  /model  choose what model and reasoning effort to use')], '/model', null, AT_REST)).toBe(false)
    expect(codexCommandTyped([...typedTop('/model'), ROW_ONE, ROW_TWO, plain(`  p19-probe default ${DOT} /tmp/p19/work`)], '/model', null, AT_REST)).toBe(false)
  })

  it('row one cut at the edge means row two\'s first word with its space passes the last cell: at the edge it is read, one cell short it is not', () => {
    // "reply" is 5 cells; with the space the wrap took, 6.
    expect(rowOneEndingAt(115).end).toBe(115)
    expect(readCodexScreen([...TOP, rowOneEndingAt(115), ROW_TWO, AGENTS]).screen).toBe('ready')
    expect(readCodexScreen([...TOP, rowOneEndingAt(118), ROW_TWO, AGENTS]).screen).toBe('ready')
    expect(readCodexScreen([...TOP, rowOneEndingAt(114), ROW_TWO, AGENTS]).screen).toBe('unrecognised')
    expect(readCodexScreen([...TOP, rowOneEndingAt(100), ROW_TWO, AGENTS]).screen).toBe('unrecognised')
    expect(codexTextTyped([...typedTop('p19 note'), rowOneEndingAt(114), ROW_TWO], 'p19 note')).toBe(false)
    // Row one filling every cell: any word wraps, but row two still sits at the footer's own indent.
    expect(readCodexScreen([...TOP, rowOneEndingAt(W), ROW_TWO, AGENTS]).screen).toBe('ready')
    expect(codexTextTyped([...typedTop('p19 note'), rowOneEndingAt(W), ROW_TWO], 'p19 note')).toBe(true)
    for (const spaces of [0, 1, 3, 4]) {
      const two = plain(`${' '.repeat(spaces)}reply`)
      expect(readCodexScreen([...TOP, rowOneEndingAt(W), two]).screen, `at ${spaces}`).toBe('unrecognised')
      expect(codexTextTyped([...typedTop('p19 note'), rowOneEndingAt(W), two], 'p19 note'), `at ${spaces}`).toBe(false)
    }
  })

  it('a row one not of the recorded shape keeps the screen refused: no title after the folder, two spaces, or a width the reader does not know', () => {
    const noTitle = plain(`  p19-probe default ${DOT} ~\\AppData\\Local\\Temp\\${'x'.repeat(69)}\\work`)
    expect(noTitle.end).toBe(117)
    const atSeparator = plain(`  p19-probe default ${DOT} ~\\AppData\\Local\\Temp\\${'x'.repeat(68)}\\work ${DOT}`)
    expect(atSeparator.end).toBe(118)
    const spaced = plain(ROW_ONE.text.replace('p19 short', 'p19  short'))
    const unsized: ScreenLine = { text: ROW_ONE.text, typed: ROW_ONE.typed }
    for (const [what, one, two] of [
      ['a wrap inside the folder', noTitle, plain('  folder')],
      ['a wrap between the folder and the title', atSeparator, plain(`  ${TITLE_HEAD} reply`)],
      ['two spaces in row one', spaced, ROW_TWO],
      ['no width or end', unsized, ROW_TWO],
    ] as const) {
      expect(readCodexScreen([...TOP, one, two, AGENTS]).screen, what).toBe('unrecognised')
      expect(codexTextTyped([...typedTop('p19 note'), one, two], 'p19 note'), what).toBe(false)
    }
  })

  // The mutant "a footer among other rows read ready": the wrapped footer is
  // read only as the last rows under the composer (Codex's one row under it
  // aside), never with another row above, between or under it.
  it('a wrapped footer among other rows reads unrecognised, and nothing typed over it is confirmed', () => {
    const other = plain('  Reconnecting 1/5')
    const screens: Record<string, ScreenLine[]> = {
      'a row under it': [...TOP, ROW_ONE, ROW_TWO, other],
      'a row under it, then the hint row': [...TOP, ROW_ONE, ROW_TWO, other, AGENTS],
      'a row above it': [...TOP, other, ROW_ONE, ROW_TWO, AGENTS],
      'a third row': [...TOP, ROW_ONE, ROW_TWO, plain('  more'), AGENTS],
      'the hint row between its rows': [...TOP, ROW_ONE, AGENTS, ROW_TWO],
      'its rows the other way round': [...TOP, ROW_TWO, ROW_ONE, AGENTS],
      'the hint row twice': [...TOP, ROW_ONE, ROW_TWO, AGENTS, AGENTS],
      'the wrapped footer twice': [...TOP, ROW_ONE, ROW_TWO, ROW_ONE, ROW_TWO],
    }
    for (const [what, screen] of Object.entries(screens)) {
      expect(readCodexScreen(screen, null, { title: AT_REST }).screen, what).toBe('unrecognised')
      expect(readCodexScreen(screen, codexFooterModels(['p19-probe'], { unlisted: false }), { title: AT_REST }).screen, `${what}, with the session's model`).toBe('unrecognised')
    }
    expect(codexTextTyped([...typedTop('p19 note'), ROW_ONE, ROW_TWO, other], 'p19 note', null, AT_REST)).toBe(false)
    expect(codexTextTyped([...typedTop('p19 note'), other, ROW_ONE, ROW_TWO], 'p19 note', null, AT_REST)).toBe(false)
    expect(codexCommandTyped([...typedTop('/model'), ROW_ONE, ROW_TWO, other], '/model', null, AT_REST)).toBe(false)
    expect(codexPastedContentShown([...typedTop('[Pasted Content 1200 chars]'), other, ROW_ONE, ROW_TWO], 1200, null, AT_REST)).toBe(false)
  })

  it('the warning count alone under the wrapped footer is taken only under a composer that holds something, as recorded', () => {
    expect(readCodexScreen([...TOP, ROW_ONE, ROW_TWO, COUNT_ALONE]).screen).toBe('unrecognised')
    expect(readCodexScreen([...typedTop('p19 note'), ROW_ONE, ROW_TWO, COUNT_ALONE])).toEqual({ screen: 'ready', text: 'p19 note' })
  })
})

// 2.1.3-beta.35, lane CXSB: Codex 0.172.0 wraps its footer
// with textwrap's Unicode line breaks (Codex's TUI at rust-v0.172.0:
// bottom_pane/status_line.rs, wrap_rows, through wrapping.rs,
// adaptive_wrap_line_to_width: a break after a "/" that no digit follows, a
// hyphen between letters or digits split, first fit), so a folder too long
// for the row wraps INSIDE itself, at no space. The F6 check's CI run on
// macOS (ci.yml run 48808193108 on beta 695d44879, Codex 0.172.0, a 120x36
// pane) printed it at Codex's empty composer: the folder cut after
// "ccc-f6-Jo05L0/", "work" on a second row, the agents hint under it. The
// reader refused that screen, so the check never reached its ready composer
// and nothing was typed. The Windows shape (Codex shows "~\..."; textwrap
// breaks at no backslash, so at a hyphen) and the Linux shape are built by
// the same rule, not recorded; the rule reproduces the recorded rows, these
// and the title wraps above.
const F6_ROW_ONE = plain(`  GPT-5.5 default ${DOT} /private/var/folders/jn/h2s6tv791h76hrvb66f711gm0000gn/T/ccc-vitest-d1f3333b-7vLRBl/ccc-f6-Jo05L0/`)
/** The F6 screen as the failing job printed it (its rows that are not blank). */
const F6_SCREEN: ScreenLine[] = [
  plain('  >_ OpenAI Codex (v0.172.0)'),
  plain('     /private/var/folders/jn/h2s6tv791h76hrvb66f711gm0000gn/T/ccc-vitest-d1f3333b-7vLRBl/ccc-f6-Jo05L0/work'),
  EMPTY,
  F6_ROW_ONE,
  plain('  work'),
  AGENTS,
]
/** The thread's title on the footer after F6's first turn (its first prompt, as the Linux leg printed it). */
const F6_TITLE = 'p11 probe ann-plain-lf-1 first line second line'
const IN_FOLDER: Record<string, ScreenLine[]> = {
  'macOS, after a slash (recorded)': [F6_ROW_ONE, plain('  work')],
  'Windows, at a hyphen': [plain(`  GPT-5.5 default ${DOT} ~\\source\\repos\\customer-portal\\frontend-monorepo\\packages\\design-system-components\\storybook-`), plain('  static\\work')],
  'Linux, after a slash': [plain(`  GPT-5.5 default ${DOT} ~/src/customer-portal/frontend-monorepo/packages/design-system-components/storybook-static/release/`), plain('  work')],
}
/** The same footer after a turn: the title after the folder, on row two. */
const titled = ([one, two]: ScreenLine[]): ScreenLine[] => [one, plain(`${two.text} ${DOT} ${F6_TITLE}`)]
/** The F6 row one with `drop` characters less in its folder. */
const f6RowOneLess = (drop: number): ScreenLine => plain(F6_ROW_ONE.text.replace('7vLRBl', '7vLRBl'.slice(0, 6 - drop)))

describe('Codex 0.172.0: the footer wrapped inside its folder', () => {
  it('the F6 screen CI printed reads ready and empty, with any model and with the session\'s', () => {
    expect(F6_ROW_ONE.end).toBe(118)
    expect(readCodexScreen(F6_SCREEN)).toEqual({ screen: 'ready', text: '' })
    expect(readCodexScreen(F6_SCREEN, codexFooterModels(['gpt-5.5'], { unlisted: false }))).toEqual({ screen: 'ready', text: '' })
    expect(codexComposerState(F6_SCREEN)).toBe('ready')
    expect(codexComposerDraft(F6_SCREEN)).toBe('')
  })

  it('each folder wrap reads ready at an empty composer, over the hint row or not, and after a turn with the title on row two; its draft and height read; Plan mode off', () => {
    for (const [name, rows] of Object.entries(IN_FOLDER)) {
      for (const [what, footer] of [['empty', rows], ['after a turn', titled(rows)]] as const) {
        expect(readCodexScreen([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toEqual({ screen: 'ready', text: '' })
        expect(readCodexScreen([...TOP, ...footer]), `${name}, ${what}, no hint row`).toEqual({ screen: 'ready', text: '' })
        expect(codexComposerDraft([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe('')
        expect(codexComposerRows([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe(1)
        expect(codexPlanModeOnScreen([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe(false)
      }
    }
  })

  it('a command, a text and a paste placeholder typed over a folder wrap are confirmed; a two-row draft is read', () => {
    for (const [name, rows] of Object.entries(IN_FOLDER)) {
      for (const footer of [rows, titled(rows)]) {
        expect(codexCommandTyped([...typedTop('/model'), ...footer], '/model', null, AT_REST), name).toBe(true)
        expect(codexTextTyped([...typedTop('p11 note'), ...footer], 'p11 note', null, AT_REST), name).toBe(true)
        expect(codexPastedContentShown([...typedTop('[Pasted Content 1200 chars]'), ...footer], 1200, null, AT_REST), name).toBe(true)
      }
      const draft = [blank(), plain(`${P} p11 probe ann-paste-lf-1 first line`), plain('  second line'), ...titled(rows)]
      expect(codexComposerDraft(draft), name).toBe('p11probeann-paste-lf-1firstlinesecondline')
      expect(codexComposerRows(draft), name).toBe(2)
    }
  })

  // The mutants "any cut", "no fit check", "a slash before a digit", "a
  // hyphen anywhere" and "row two whole": each cut here is one Codex's wrap
  // does not make, so the screen stays refused.
  it('a cut Codex does not make inside the folder keeps the screen refused, and nothing typed over it is confirmed', () => {
    const [winOne] = IN_FOLDER['Windows, at a hyphen']
    const cases: ReadonlyArray<readonly [string, ScreenLine, ScreenLine]> = [
      ['row two\'s first part would have fitted on row one', f6RowOneLess(2), plain('  work')],
      ['row two\'s first part, to its own first break, would have fitted', f6RowOneLess(3), plain('  work/next')],
      ['row two\'s first word, to its space, would have fitted', f6RowOneLess(2), plain(`  work ${DOT} ${F6_TITLE}`)],
      ['a slash that a digit follows (no break there)', F6_ROW_ONE, plain('  7work')],
      ['a hyphen with no letter or digit after it', winOne, plain('  _static\\work')],
      ['a hyphen with no letter or digit before it', plain(winOne.text.replace('storybook-', 'storybook--')), plain('  static\\work')],
      ['a cut between two letters', plain(winOne.text.replace('storybook-', 'storybook-st')), plain('  atic\\work')],
      ['row two at another indent', F6_ROW_ONE, plain('   work')],
      ['row two at no indent', F6_ROW_ONE, plain('work')],
      ['two spaces in row two', F6_ROW_ONE, plain('  work  more')],
      ['a row one whose width the reader does not know', { text: F6_ROW_ONE.text, typed: F6_ROW_ONE.typed }, plain('  work')],
    ]
    for (const [what, one, two] of cases) {
      expect(readCodexScreen([...TOP, one, two, AGENTS]).screen, what).toBe('unrecognised')
      expect(readCodexScreen([...TOP, one, two]).screen, `${what}, no hint row`).toBe('unrecognised')
      expect(codexTextTyped([...typedTop('p11 note'), one, two], 'p11 note', null, AT_REST), what).toBe(false)
      expect(codexCommandTyped([...typedTop('/model'), one, two], '/model', null, AT_REST), what).toBe(false)
    }
    // At the edge it is read: one cell more on row one than the first case.
    expect(readCodexScreen([...TOP, f6RowOneLess(1), plain('  work'), AGENTS]).screen).toBe('ready')
    expect(readCodexScreen([...TOP, f6RowOneLess(2), plain('  work/next'), AGENTS]).screen).toBe('ready')
  })

  // 2.1.3-beta.42 (#845): three rows were recorded on 0.179.0 (the last block), so each row is read by the same rule.
  it('a folder wrapped onto three rows, each row following the one above, is read', () => {
    const middle = plain(`  ${'x'.repeat(115)}/`)
    expect(middle.end).toBe(118)
    expect(readCodexScreen([...TOP, F6_ROW_ONE, middle, plain('  work'), AGENTS]).screen).toBe('ready')
    expect(codexTextTyped([...typedTop('p11 note'), F6_ROW_ONE, middle, plain('  work')], 'p11 note', null, AT_REST)).toBe(true)
    // A third row whose part would have fitted on row two is none of the footer's.
    const short = plain(`  ${'x'.repeat(20)}/`)
    expect(readCodexScreen([...TOP, F6_ROW_ONE, short, plain('  work'), AGENTS]).screen).toBe('unrecognised')
  })
})

// Review round 4 (#582): two corrections to the rule above, each built by the
// model of Codex's wrap (round 3's, with textwrap's break_words, and the UAX
// #14 rules after a "/" below), not recorded.
//  - Windows: Codex shows the folder as "~\..." and its wrap takes no break
//    at a backslash (UAX #14 reads it as a numeric prefix, kept with the
//    letters and digits beside it), so a folder with no hyphen or space is
//    one part. Where it does not fit after the dot, first fit moves it whole
//    onto row two: row one ends at the dot, with no folder begun. Read under
//    the same rules: the part (to its first break or space) would have passed
//    the row's last cell with the space the wrap took, and row two holds the
//    folder (and the title after a turn) at the footer's indent.
//  - After a "/": UAX #14 takes no break before . , ; : (IS), / (SY), ! ?
//    (EX), ) ] (CP), } (CL) (LB13), a hyphen or | (LB21), a quotation mark
//    (LB19), or a digit (LB25). Round 3 took one before all but the digit,
//    so a dot folder after a slash (".tracks", ".config") refused a real wrap
//    and read a cut Codex never makes.
// Still not read, by the same model: a folder longer than one row (Codex
// cuts it at the row's edge onto three rows or more), a wrap at a space
// inside the folder, and a title that does not fit after the folder on row
// two (three rows).
const WIN_FOLDER = '~\\source\\repos\\CustomerPortal\\FrontendMonorepo\\packages\\DesignSystemComponents\\StorybookStatic\\Release'
const WIN_HYPHEN_LATE = '~\\src\\CustomerPortalFrontendMonorepoPackagesDesignSystemComponentsStorybookStaticReleaseCandidateBuild-v2'
const BARE_ONE = plain(`  GPT-5.5 default ${DOT}`)
const SHORT_TITLE = 'Fix login'
const WHOLE: Record<string, ScreenLine[]> = {
  'Windows, a folder with no hyphen or space': [BARE_ONE, plain(`  ${WIN_FOLDER}`)],
  'Windows, a folder whose first hyphen comes too late for row one': [BARE_ONE, plain(`  ${WIN_HYPHEN_LATE}`)],
}
const wholeTitled = ([one, two]: ScreenLine[]): ScreenLine[] => [one, plain(`${two.text} ${DOT} ${SHORT_TITLE}`)]
/** Row one of a POSIX folder cut after "/" at end `end`, its folder padded. */
const SLASH_HEAD = `  GPT-5.5 default ${DOT} /Users/runner/work/ai-code-conductor/ai-code-conductor/`
const slashRowOne = (tail: string, end: number): ScreenLine => plain(`${SLASH_HEAD}${'q'.repeat(end - SLASH_HEAD.length - tail.length)}${tail}`)

describe('Review round 4 (#582): the Windows folder moved whole onto row two, and the rule after a "/"', () => {
  it('the fixtures are the model\'s rows: the folder does not fit after the dot, and fits on row two (with the title after a turn)', () => {
    expect(BARE_ONE.end).toBe(19)
    expect(WIN_FOLDER.length).toBe(102)
    expect(WIN_HYPHEN_LATE.indexOf('-') + 1).toBe(103)
    for (const [name, rows] of Object.entries(WHOLE)) {
      for (const [two] of [rows.slice(1), wholeTitled(rows).slice(1)]) expect(two.end, name).toBeLessThanOrEqual(W)
    }
  })

  it('each reads ready at an empty composer, over the hint row or not, and after a turn; with any model and the session\'s; its draft and height read; Plan mode off', () => {
    for (const [name, rows] of Object.entries(WHOLE)) {
      for (const [what, footer] of [['empty', rows], ['after a turn', wholeTitled(rows)]] as const) {
        expect(readCodexScreen([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toEqual({ screen: 'ready', text: '' })
        expect(readCodexScreen([...TOP, ...footer]), `${name}, ${what}, no hint row`).toEqual({ screen: 'ready', text: '' })
        expect(readCodexScreen([...TOP, ...footer, AGENTS], codexFooterModels(['gpt-5.5'], { unlisted: false })), `${name}, ${what}, listed`).toEqual({ screen: 'ready', text: '' })
        expect(codexComposerState([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe('ready')
        expect(codexComposerDraft([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe('')
        expect(codexComposerRows([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe(1)
        expect(codexPlanModeOnScreen([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe(false)
      }
      expect(readCodexScreen([...TOP, ...rows, AGENTS], codexFooterModels(['gpt-6.1-terra'], { unlisted: false })).screen, `${name}, another model listed`).toBe('no-prompt')
    }
  })

  it('a command, a text and a paste placeholder typed over it are confirmed; a two-row draft is read', () => {
    for (const [name, rows] of Object.entries(WHOLE)) {
      for (const footer of [rows, wholeTitled(rows)]) {
        expect(codexCommandTyped([...typedTop('/model'), ...footer], '/model', null, AT_REST), name).toBe(true)
        expect(codexTextTyped([...typedTop('p11 note'), ...footer], 'p11 note', null, AT_REST), name).toBe(true)
        expect(codexPastedContentShown([...typedTop('[Pasted Content 1200 chars]'), ...footer], 1200, null, AT_REST), name).toBe(true)
      }
      const draft = [blank(), plain(`${P} p11 probe ann-paste-lf-1 first line`), plain('  second line'), ...wholeTitled(rows)]
      expect(codexComposerDraft(draft), name).toBe('p11probeann-paste-lf-1firstlinesecondline')
      expect(codexComposerRows(draft), name).toBe(2)
    }
  })

  // The mutants "no fit check", "no space counted" and "row two whole": each
  // screen here is one Codex's wrap does not draw, so it stays refused.
  it('a row one with no folder that Codex would not draw keeps the screen refused, and nothing typed over it is confirmed', () => {
    const fitted = `~\\source\\repos\\${'C'.repeat(85)}`
    expect(fitted.length).toBe(100)
    const cases: ReadonlyArray<readonly [string, ScreenLine[]]> = [
      ['the folder would have fitted after the dot (100 of 118 cells)', [BARE_ONE, plain(`  ${fitted}`)]],
      ['its part to the first hyphen would have fitted', [BARE_ONE, plain(`  ~\\src\\Portal-${'C'.repeat(90)}`)]],
      ['row two at another indent', [BARE_ONE, plain(`   ${WIN_FOLDER}`)]],
      ['two spaces in row two', [BARE_ONE, plain(`  ${WIN_FOLDER}  ${DOT} ${SHORT_TITLE}`)]],
      ['row two is the hint row', [BARE_ONE, AGENTS]],
      ['the folder too long for row two, on three rows', [BARE_ONE, plain(`  ${'C'.repeat(118)}`), plain('  work')]],
      ['a row one whose width the reader does not know', [{ text: BARE_ONE.text, typed: BARE_ONE.typed }, plain(`  ${WIN_FOLDER}`)]],
      ['the dot with nothing after it as the last row', [BARE_ONE]],
    ]
    for (const [what, footer] of cases) {
      expect(readCodexScreen([...TOP, ...footer, AGENTS]).screen, what).toBe('unrecognised')
      expect(readCodexScreen([...TOP, ...footer]).screen, `${what}, no hint row`).toBe('unrecognised')
      expect(codexTextTyped([...typedTop('p11 note'), ...footer], 'p11 note', null, AT_REST), what).toBe(false)
      expect(codexCommandTyped([...typedTop('/model'), ...footer], '/model', null, AT_REST), what).toBe(false)
    }
    // At the edge it is read: one cell more in the folder than the first case.
    expect(readCodexScreen([...TOP, BARE_ONE, plain(`  ${fitted}D`), AGENTS]).screen).toBe('ready')
    // 2.1.3-beta.42 (#845): the title past row two, its first word not fitting there, is read on three rows.
    expect(readCodexScreen([...TOP, BARE_ONE, plain(`  ${WIN_FOLDER} ${DOT} p11 probe`), plain('  ann-plain-lf-1 first line second line'), AGENTS]).screen).toBe('ready')
  })

  it('after a "/", a dot folder is no break: the real wrap reads ready, and a cut before the dot (or before a hyphen) stays refused', () => {
    // The real wrap (the model's rows): row one ends at the hyphen of "ccc-",
    // and row two's first part runs to "/.tracks/", 24 cells, which did not fit.
    const real = [slashRowOne('/ccc-', 100), plain('  wt/3b12ffb81d26/.tracks/b35cx')]
    expect(real[0].end).toBe(100)
    expect(readCodexScreen([...TOP, ...real, AGENTS]).screen).toBe('ready')
    expect(codexTextTyped([...typedTop('p11 note'), ...real], 'p11 note', null, AT_REST)).toBe(true)
    const never: ReadonlyArray<readonly [string, ScreenLine[]]> = [
      ['a cut after "/" before a dot', [slashRowOne('/ccc-wt/3b12ffb81d26/', 118), plain('  .tracks/b35cx')]],
      ['a cut after "/" before a hyphen', [slashRowOne('/ccc-wt/', 118), plain('  -cache/work')]],
      ['a cut after "/" before another "/"', [slashRowOne('/ccc-wt/', 118), plain('  /.config')]],
      ['a cut after "/" before a closing bracket', [slashRowOne('/ccc-wt/', 118), plain('  )work')]],
    ]
    for (const [what, footer] of never) {
      expect(footer[0].end, what).toBe(118)
      expect(readCodexScreen([...TOP, ...footer, AGENTS]).screen, what).toBe('unrecognised')
      expect(codexTextTyped([...typedTop('p11 note'), ...footer], 'p11 note', null, AT_REST), what).toBe(false)
    }
  })
})

// Review round 5 (#582): a folder on another drive. Codex shows a folder under
// the user folder as "~\..." and any other folder in full ("F:\Projects\...",
// "D:\src\...", "\\server\share\..."; helpers.rs format_directory_display,
// Codex 0.172.0). Where UAX #14 allows a break there, which it does between
// "F:" and "\" (an infix separator, then a prefix: LB31 breaks, no rule keeps
// them together) and between two backslashes, first fit puts "F:" on row one
// and the rest, with no hyphen or space, on row two. Round 4 read the "~\..."
// folders only, so this wrap was refused every time, for every folder on a
// drive that wraps. Built by the model of Codex's rule, not recorded: the
// model's break opportunities are unicode-linebreak 0.1.5's own (the crate
// textwrap 0.16.2 uses at rust-v0.172.0, Cargo.lock), run over its generated
// pair table, which reproduces the crate's LineBreakTest.txt (6,424 cases).
// Every fixture below is a row pair that model draws at 120 cells.
// Still not read: a cut inside a word and a cut at a space inside the
// folder (a screen that reads the same as a cut Codex never makes), a wrap
// between the folder and the title, a footer on three rows or more, and a cut
// between two characters Codex breaks anywhere (Chinese or Japanese ones: the
// reader's break table lists the ASCII characters, and any other is a letter).
const DRIVE_REST = WIN_FOLDER.slice(1)
const driveOne = (drive: string): ScreenLine => plain(`  GPT-5.5 default ${DOT} ${drive}:`)
const NETWORK_ONE = plain(`  GPT-5.5 default ${DOT} \\`)
const DRIVE_HYPHENS_ONE = plain(`  GPT-5.5 default ${DOT} F:\\source\\repos\\${'q'.repeat(60)}\\ccc-`)
const DRIVE: Record<string, ScreenLine[]> = {
  'F:, a folder with no hyphen or space': [driveOne('F'), plain(`  ${DRIVE_REST}`)],
  'D:, a folder whose first hyphen comes too late for row one': [driveOne('D'), plain(`  ${WIN_HYPHEN_LATE.slice(1)}`)],
  'E:, the shortest folder that wraps (99 cells after the drive letter)': [driveOne('E'), plain(`  \\Projects\\${'C'.repeat(89)}`)],
  'a network folder, cut between its two backslashes': [NETWORK_ONE, plain(`  \\fileserver\\projects\\${'C'.repeat(79)}`)],
  'F:, a hyphenated folder, cut at a hyphen': [DRIVE_HYPHENS_ONE, plain('  wt\\3b12ffb81d26\\.tracks\\b35cx')],
}

describe('Review round 5 (#582): a folder on another drive, wrapped after its drive letter', () => {
  it('the fixtures are the model\'s rows: the part after row one did not fit, and row two fits (with the title after a turn)', () => {
    const facts: ReadonlyArray<readonly [string, number, number]> = [
      ['F:, a folder with no hyphen or space', 22, 101],
      ['D:, a folder whose first hyphen comes too late for row one', 22, 102],
      ['E:, the shortest folder that wraps (99 cells after the drive letter)', 22, 99],
      ['a network folder, cut between its two backslashes', 21, 100],
      ['F:, a hyphenated folder, cut at a hyphen', 101, 29],
    ]
    expect(Object.keys(DRIVE)).toEqual(facts.map(([name]) => name))
    for (const [name, oneEnd, partCells] of facts) {
      const [one, two] = DRIVE[name]
      expect(one.end, name).toBe(oneEnd)
      expect(two.text.trimStart().split(/ |(?<=-)/)[0].length, name).toBe(partCells)
      expect(oneEnd + partCells, name).toBeGreaterThan(W)
      expect(two.end, name).toBeLessThanOrEqual(W)
      expect(wholeTitled(DRIVE[name])[1].end, `${name}, titled`).toBeLessThanOrEqual(W)
    }
  })

  it('each reads ready at an empty composer, over the hint row or not, and after a turn; with any model and the session\'s; its draft and height read; Plan mode off', () => {
    for (const [name, rows] of Object.entries(DRIVE)) {
      for (const [what, footer] of [['empty', rows], ['after a turn', wholeTitled(rows)]] as const) {
        expect(readCodexScreen([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toEqual({ screen: 'ready', text: '' })
        expect(readCodexScreen([...TOP, ...footer]), `${name}, ${what}, no hint row`).toEqual({ screen: 'ready', text: '' })
        expect(readCodexScreen([...TOP, ...footer, AGENTS], codexFooterModels(['gpt-5.5'], { unlisted: false })), `${name}, ${what}, listed`).toEqual({ screen: 'ready', text: '' })
        expect(codexComposerState([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe('ready')
        expect(codexComposerDraft([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe('')
        expect(codexComposerRows([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe(1)
        expect(codexPlanModeOnScreen([...TOP, ...footer, AGENTS]), `${name}, ${what}`).toBe(false)
      }
      expect(readCodexScreen([...TOP, ...rows, AGENTS], codexFooterModels(['gpt-6.1-terra'], { unlisted: false })).screen, `${name}, another model listed`).toBe('no-prompt')
    }
  })

  it('a command, a text and a paste placeholder typed over it are confirmed; a two-row draft is read', () => {
    for (const [name, rows] of Object.entries(DRIVE)) {
      for (const footer of [rows, wholeTitled(rows)]) {
        expect(codexCommandTyped([...typedTop('/model'), ...footer], '/model', null, AT_REST), name).toBe(true)
        expect(codexTextTyped([...typedTop('p11 note'), ...footer], 'p11 note', null, AT_REST), name).toBe(true)
        expect(codexPastedContentShown([...typedTop('[Pasted Content 1200 chars]'), ...footer], 1200, null, AT_REST), name).toBe(true)
      }
      const draft = [blank(), plain(`${P} p11 probe ann-paste-lf-1 first line`), plain('  second line'), ...wholeTitled(rows)]
      expect(codexComposerDraft(draft), name).toBe('p11probeann-paste-lf-1firstlinesecondline')
      expect(codexComposerRows(draft), name).toBe(2)
    }
  })

  // The mutants "no break after an infix separator before a prefix" and "no
  // break between two prefixes": the first two and the network fixture. The
  // rest of these are cuts Codex's wrap does not make, so they stay refused.
  it('a cut after a drive letter that Codex would not draw keeps the screen refused, and nothing typed over it is confirmed', () => {
    const rest = (cells: number): ScreenLine => plain(`  \\Projects\\${'C'.repeat(cells - 10)}`)
    const cases: ReadonlyArray<readonly [string, ScreenLine[]]> = [
      ['the rest would have fitted after "E:" (22 + 98 cells = the row\'s last cell)', [driveOne('E'), rest(98)]],
      ['the drive letter cut from its colon', [plain(`  GPT-5.5 default ${DOT} F`), plain(`  :${DRIVE_REST}`)]],
      ['the cut after the backslash (a prefix stays with the letter after it, LB24)', [plain(`  GPT-5.5 default ${DOT} F:\\`), plain(`  ${DRIVE_REST.slice(1)}`)]],
      ['a colon with no backslash after it (an infix separator stays with a letter, LB29)', [driveOne('F'), plain(`  ${DRIVE_REST.slice(1)}`)]],
      ['a closing bracket and a backslash stay together (LB25)', [plain(`  GPT-5.5 default ${DOT} F:\\Projects\\${'q'.repeat(69)}(old)`), plain(`  \\${'C'.repeat(20)}`)]],
      ['a network folder cut after both its backslashes', [plain(`  GPT-5.5 default ${DOT} \\\\`), plain(`  fileserver\\projects\\${'C'.repeat(79)}`)]],
      ['a network folder with its rest short enough to follow the first backslash', [NETWORK_ONE, rest(99)]],
    ]
    for (const [what, footer] of cases) {
      expect(readCodexScreen([...TOP, ...footer, AGENTS]).screen, what).toBe('unrecognised')
      expect(readCodexScreen([...TOP, ...footer]).screen, `${what}, no hint row`).toBe('unrecognised')
      expect(codexTextTyped([...typedTop('p11 note'), ...footer], 'p11 note', null, AT_REST), what).toBe(false)
      expect(codexCommandTyped([...typedTop('/model'), ...footer], '/model', null, AT_REST), what).toBe(false)
    }
    // At the edge it is read: one cell more after the drive letter.
    expect(readCodexScreen([...TOP, driveOne('E'), rest(99), AGENTS]).screen).toBe('ready')
    expect(readCodexScreen([...TOP, NETWORK_ONE, rest(100), AGENTS]).screen).toBe('ready')
  })

  it('a cut between two characters Codex breaks anywhere (Chinese ones) is not read: the break table lists the ASCII characters, any other is a letter', () => {
    const cjk = String.fromCharCode(0x9879, 0x76ee)
    const one = plain(`  GPT-5.5 default ${DOT} ~\\${'q'.repeat(77)}${cjk[0]}`)
    expect(one.end).toBe(100)
    const footer = [one, plain(`  ${cjk[1]}${'x'.repeat(20)}`)]
    expect(readCodexScreen([...TOP, ...footer, AGENTS]).screen).toBe('unrecognised')
    expect(codexTextTyped([...typedTop('p11 note'), ...footer], 'p11 note', null, AT_REST)).toBe(false)
  })

  // Every two printable ASCII characters in the folder, in the footer cut
  // between them at the pane's edge, with a rest too long to have followed
  // row one: whether it is read is whether unicode-linebreak 0.1.5 breaks
  // there (through textwrap's filter, which drops a break after a hyphen, and
  // its HyphenSplitter, which splits a hyphen with a letter or digit each
  // side). The 498 pairs below are the crate's own table run over all 8,836,
  // checked against the model of the wrap, not copied from the reader.
  const BREAKS = new Set([
    '!# !$ !% !& !( !* !+ !0 !1 !2 !3 !4 !5 !6 !7 !8 !9 !< != !> !@ !A !B !C !D !E !F !G !H !I !J',
    '!K !L !M !N !O !P !Q !R !S !T !U !V !W !X !Y !Z ![ !\\ !^ !_ !` !a !b !c !d !e !f !g !h !i',
    '!j !k !l !m !n !o !p !q !r !s !t !u !v !w !x !y !z !{ !~ $$ $% $+ $\\ %$ %% %+ %\\ )( )[ ){',
    '+$ +% ++ +\\ ,$ ,% ,( ,+ ,[ ,\\ ,{ -0 -1 -2 -3 -4 -5 -6 -7 -8 -9 -A -B -C -D -E -F -G -H -I',
    '-J -K -L -M -N -O -P -Q -R -S -T -U -V -W -X -Y -Z -a -b -c -d -e -f -g -h -i -j -k -l -m -n',
    '-o -p -q -r -s -t -u -v -w -x -y -z .$ .% .( .+ .[ .\\ .{ /# /$ /% /& /( /* /+ /< /= /> /@',
    '/A /B /C /D /E /F /G /H /I /J /K /L /M /N /O /P /Q /R /S /T /U /V /W /X /Y /Z /[ /\\ /^ /_',
    '/` /a /b /c /d /e /f /g /h /i /j /k /l /m /n /o /p /q /r /s /t /u /v /w /x /y /z /{ /~ :$ :%',
    ':( :+ :[ :\\ :{ ;$ ;% ;( ;+ ;[ ;\\ ;{ ?# ?$ ?% ?& ?( ?* ?+ ?0 ?1 ?2 ?3 ?4 ?5 ?6 ?7 ?8 ?9 ?<',
    '?= ?> ?@ ?A ?B ?C ?D ?E ?F ?G ?H ?I ?J ?K ?L ?M ?N ?O ?P ?Q ?R ?S ?T ?U ?V ?W ?X ?Y ?Z ?[',
    '?\\ ?^ ?_ ?` ?a ?b ?c ?d ?e ?f ?g ?h ?i ?j ?k ?l ?m ?n ?o ?p ?q ?r ?s ?t ?u ?v ?w ?x ?y ?z',
    '?{ ?~ \\$ \\% \\+ \\\\ ]( ][ ]{ |# |$ |% |& |( |* |+ |0 |1 |2 |3 |4 |5 |6 |7 |8 |9 |< |= |>',
    '|@ |A |B |C |D |E |F |G |H |I |J |K |L |M |N |O |P |Q |R |S |T |U |V |W |X |Y |Z |[ |\\ |^',
    '|_ |` |a |b |c |d |e |f |g |h |i |j |k |l |m |n |o |p |q |r |s |t |u |v |w |x |y |z |{ |~ }#',
    '}& }( }* }0 }1 }2 }3 }4 }5 }6 }7 }8 }9 }< }= }> }@ }A }B }C }D }E }F }G }H }I }J }K }L }M }N',
    '}O }P }Q }R }S }T }U }V }W }X }Y }Z }[ }^ }_ }` }a }b }c }d }e }f }g }h }i }j }k }l }m }n }o',
    '}p }q }r }s }t }u }v }w }x }y }z }{ }~',
  ].join(' ').split(' '))
  const ASCII = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i))
  const pairRows = (a: string, b: string, restCells: number): ScreenLine[] => [
    plain(`  GPT-5.5 default ${DOT} ~${'q'.repeat(78)}${a}`),
    plain(`  ${b}${'x'.repeat(restCells - 1)}`),
  ]

  it('every two printable ASCII characters: read where the crate\'s table breaks, refused where it does not', () => {
    expect(BREAKS.size).toBe(498)
    expect(pairRows('a', 'b', 21)[0].end).toBe(100)
    const wrong: string[] = []
    for (const a of ASCII) {
      for (const b of ASCII) {
        const read = readCodexScreen([...TOP, ...pairRows(a, b, 21), AGENTS]).screen === 'ready'
        if (read !== BREAKS.has(a + b)) wrong.push(`${a}${b} ${read ? 'read' : 'refused'}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('and no pair is read where the rest would have fitted on row one (the last cell, 100 + 20)', () => {
    const wrong: string[] = []
    for (const a of ASCII) {
      for (const b of ASCII) {
        if (readCodexScreen([...TOP, ...pairRows(a, b, 20), AGENTS]).screen === 'ready') wrong.push(`${a}${b}`)
      }
    }
    expect(wrong).toEqual([])
  })
})

// CODEX177 (2.1.3-beta.37): Codex 0.174.0 and later draw the composer between
// two gray rules where the terminal does not say its background colour
// (openai/codex PR 63741; codex-rs/tui/src/bottom_pane/chat_composer.rs at
// rust-v0.177.1, render_with_options: the composer block's top and bottom
// borders, U+2500 across the composer from its left edge, drawn on the two
// padding rows that 0.172.0 drew blank and filled). xterm headless answers no
// background query, so the F6 check's CI run (49065254875, Codex 0.177.1)
// drew them on Linux and macOS, and the reader refused that ready composer
// (unrecognised: the bottom rule was a second row between the composer and
// the footer); the Windows leg's ConPTY drew none. The screens are the F6
// start note's capture (its last 12 rows that are not blank) on Linux and
// macOS, and two of the Windows leg's composerRows, each row as captured,
// the glyphs written as code points, the composer's placeholder dim (as
// EMPTY), and the run's temp folder cleaned: each name the run made written
// as x's of the same length, so every row keeps its length (and the macOS
// footer its wrap). Built from the captured rows, not captured (in that run
// F6 never reached a ready composer on Linux or macOS): the rules around a
// draft and a paste placeholder, Codex's status row and its start-up row
// (each where 0.172.0's recordings show it, above the composer, so here above
// the top rule), and Plan mode at the footer's right. The fix run's own
// captures of drafts between the rules, and a slash command's popup with the
// rules, are the next block. Red first: every case but the first, the
// Windows one and the last failed on the reader of a1ccfe7c8 (marked it.fails
// in the commit before the fix).
const RULE = plain(String.fromCharCode(0x2500).repeat(W))
const xs = (n: number): string => 'x'.repeat(n)
const LINUX_TEMP = `/tmp/ccc-vitest-${xs(8)}-${xs(6)}/ccc-f6-${xs(6)}`
const MAC_TEMP = `/private/var/folders/${xs(2)}/${xs(30)}/T/ccc-vitest-${xs(8)}-${xs(6)}/ccc-f6-${xs(6)}`
const WIN_TEMP = `~\\AppData\\Local\\Temp\\ccc-vitest-${xs(8)}-${xs(6)}\\ccc-f6-${xs(6)}`
/** Codex 0.177.1's logo, the seven of its rows the Linux capture kept. */
const LOGO_177 = [
  '                                              \u28BB\u28FF\u28FF\u28FF\u28F7\u28E6\u28C0\u2808\u2819\u283B\u28FF\u28FF\u28FF\u28F6\u28F6\u28FF\u28FF\u28FF\u28FF\u28FF  \u28FF\u28FF\u2847 \u28E0\u28FF\u28FF\u28FF',
  '                                              \u28B8\u28FF\u28FF\u287F\u28BF\u28FF\u28FF\u28FF\u28E6\u28E0\u28F4\u28FF\u28FF\u28FF\u287F\u281F\u280B\u28B8\u28FF\u28FF  \u28FF\u28FF\u28F7\u28F4\u28FF\u28FF\u28FF\u2803',
  '                                              \u2818\u28FF\u28FF\u28F7 \u2808\u281B\u28BF\u28FF\u28FF\u28FF\u283F\u280B\u2809 \u28E0\u28F4\u28FF\u28FF\u28FF  \u28FF\u28FF\u28FF\u28FF\u28FF\u281F\u2801',
  '                                               \u283B\u28FF\u28FF\u28FF\u28E4\u28C0 \u2808\u2809 \u2880\u28E4\u28F6\u28FF\u28FF\u28FF\u283F\u281F\u2801 \u28F0\u28FF\u28FF\u285F\u280B\u2801',
  '                                                \u2808\u283F\u28FF\u28FF\u28FF\u28FF\u28F6\u28FE\u28FF\u28FF\u28FF\u28FF\u281F\u280B\u2801  \u28E0\u28FC\u28FF\u28FF\u285F',
  '                                                   \u2819\u281B\u281B\u281B\u283B\u281B\u28BF\u28FF\u28FF\u28FF\u28FF\u28F7\u28FE\u28FF\u28FF\u28FF\u287F\u280F',
  '                                                          \u2808\u2819\u281B\u283F\u283F\u283F\u283F\u281B\u2809',
].map(plain)
const CAPTURED_177: Record<string, ScreenLine[]> = {
  // ubuntu-latest, job 150925949905: the F6 start note's screen.
  'linux ready': [...LOGO_177, RULE, EMPTY, RULE, plain(`  GPT-5.5 default ${DOT} ${LINUX_TEMP}/work`), AGENTS],
  // macos-latest, job 150925949877: the footer wrapped inside the folder (the 2.1.3-beta.35 folder-wrap rule).
  'macos ready': [
    plain('  >_ OpenAI Codex (v0.177.1)'), plain(`     ${MAC_TEMP}/work`),
    RULE, EMPTY, RULE, plain(`  GPT-5.5 default ${DOT} ${MAC_TEMP}/`), plain('  work'), AGENTS,
  ],
  // windows-2025, job 150925949925: no rules; case a's draft over the warning count alone.
  'windows draft': [
    plain('  >_ OpenAI Codex (v0.177.1)'), plain(`     ${WIN_TEMP}\\work`),
    plain(`${P} p11 probe ann-plain-lf-1 first line`), plain('  second line'), plain(`  GPT-5.5 default ${DOT} ${WIN_TEMP}\\work`), COUNT_ALONE,
  ],
  // windows-2025: case b's draft after case a's reply, the footer wrapped with its title.
  'windows draft after a reply': [
    plain('  >_ OpenAI Codex (v0.177.1)'), plain(`     ${WIN_TEMP}\\work`),
    plain(`${P} p11 probe ann-plain-lf-1 first line`), plain('  second line'), plain(`${String.fromCharCode(0x2022)} p11 ok`), plain(`  Worked for <1s ${String.fromCharCode(0x2022)} 4:12 AM`),
    plain(`${P} p11 probe ann-paste-lf-1 first line`), plain('  second line'),
    plain(`  GPT-5.5 default ${DOT} ${WIN_TEMP}\\work ${DOT} p11 probe ann-plain-lf-1 first`), plain('  line second line'), COUNT_ALONE,
  ],
}
const LINUX_177 = CAPTURED_177['linux ready']
const FOOTER_177 = LINUX_177[10]
/** The Linux capture with `rows` in place of its composer row, the rules
 *  around them, and the footer under them (Codex hides its hint row once a
 *  text is typed); `above` over the top rule. */
const bordered = (rows: ScreenLine[], above: ScreenLine[] = []): ScreenLine[] => [...LOGO_177, ...above, RULE, ...rows, RULE, FOOTER_177]
const DRAFT_177 = [plain(`${P} p11 probe ann-plain-lf-1 first line`), plain('  second line')]

describe('Codex 0.177.1: the composer between two rules (openai/codex PR 63741, CODEX177)', () => {
  it('holds every capture, each row its captured length (a vacuous pass is no pass)', () => {
    expect(Object.keys(CAPTURED_177)).toHaveLength(4)
    expect(LOGO_177).toHaveLength(7)
    expect(LINUX_177).toHaveLength(12)
    expect(CAPTURED_177['linux ready'][10].end).toBe(70)
    expect(CAPTURED_177['macos ready'].map((l) => l.end)).toEqual([28, 107, 120, 26, 120, 118, 6, 32])
    expect(CAPTURED_177['windows draft'].map((l) => l.end)).toEqual([28, 71, 37, 13, 86, 119])
    expect(CAPTURED_177['windows draft after a reply'][8].end).toBe(119)
  })

  it('the captured ready screens on Linux and macOS read ready and empty: the state, the draft and the height', () => {
    for (const name of ['linux ready', 'macos ready']) {
      const screen = CAPTURED_177[name]
      for (const models of [null, codexFooterModels(['gpt-5.5'], { unlisted: false })]) {
        expect(readCodexScreen(screen, models), name).toEqual({ screen: 'ready', text: '' })
        expect(codexComposerState(screen, models), name).toBe('ready')
        expect(codexComposerDraft(screen, models), name).toBe('')
        expect(codexComposerRows(screen, models), name).toBe(1)
      }
      expect(readCodexScreen(screen, null, { title: 'work' }), name).toEqual({ screen: 'ready', text: '' })
    }
  })

  it('the captured Windows screens (no rules) read as Codex 0.172.0\'s: the draft over the count alone, its two rows', () => {
    for (const name of ['windows draft', 'windows draft after a reply']) {
      const screen = CAPTURED_177[name]
      const text = name === 'windows draft' ? 'p11 probe ann-plain-lf-1 first line\nsecond line' : 'p11 probe ann-paste-lf-1 first line\nsecond line'
      expect(codexComposerDraft(screen, null), name).toBe(text.replace(/\s+/g, ''))
      expect(codexComposerRows(screen, null), name).toBe(2)
      expect(codexTextTyped(screen, text, null, 'work'), name).toBe(true)
      expect(readCodexScreen(screen).screen, name).toBe('unrecognised')
    }
  })

  it('a draft between the rules is read and confirmed as typed, its rows counted without the rules', () => {
    const screen = bordered(DRAFT_177)
    const text = 'p11 probe ann-plain-lf-1 first line\nsecond line'
    expect(codexComposerDraft(screen, null)).toBe(text.replace(/\s+/g, ''))
    expect(codexComposerRows(screen, null)).toBe(2)
    expect(codexTextTyped(screen, text, null, 'work')).toBe(true)
    expect(codexTextTyped(screen, text, codexFooterModels(['gpt-5.5'], { unlisted: false }), 'work')).toBe(true)
    const one = bordered([plain(`${P} p11 note`)])
    expect(readCodexScreen(one)).toEqual({ screen: 'ready', text: 'p11 note' })
    expect(codexTextTyped(one, 'p11 note', null, 'work')).toBe(true)
  })

  it('a paste placeholder between the rules is confirmed by its count', () => {
    const screen = bordered([plain(`${P} [Pasted Content 1308 chars]`)])
    expect(codexPastedContentShown(screen, 1308, null, 'work')).toBe(true)
    expect(codexPastedContentShown(screen, 1307, null, 'work')).toBe(false)
  })

  it('Codex\'s status row above the top rule reads busy, and its start-up row reads starting', () => {
    const working = bordered([EMPTY], [plain(`${String.fromCharCode(0x2022)} Working (2s ${String.fromCharCode(0x2022)} esc to interrupt)`)])
    expect(readCodexScreen(working)).toEqual({ screen: 'busy', text: '' })
    expect(codexComposerState(working)).toBe('busy')
    expect(readCodexScreen(LINUX_177, null, { title: spinning(0x2807) }).screen).toBe('busy')
    const booting = bordered([EMPTY], [plain(`${String.fromCharCode(0x2022)} Booting MCP server: conductor (0s ${String.fromCharCode(0x2022)} esc to interrupt)`)])
    expect(readCodexScreen(booting).screen).toBe('starting')
  })

  it('Plan mode is read from the footer under the rules', () => {
    const footer = plain(`  GPT-5.5 default ${DOT} ${LINUX_TEMP}/work${' '.repeat(120 - 70 - 9 - 2)}Plan mode  `.trimEnd())
    const screen = [...LOGO_177, RULE, EMPTY, RULE, { ...footer, end: W - 2 }, AGENTS]
    expect(codexPlanModeOnScreen(screen)).toBe(true)
    expect(codexPlanModeOnScreen(LINUX_177)).toBe(false)
  })

  it('only the pair Codex draws is read: one rule, a second rule, an indented top rule or a rule with text still reads unrecognised', () => {
    const footerRows = LINUX_177.slice(-2)
    const indented = plain(`  ${String.fromCharCode(0x2500).repeat(W - 2)}`)
    const titled = plain(`${String.fromCharCode(0x2500)} Worked for 1m ${String.fromCharCode(0x2500).repeat(W - 16)}`)
    const refused: Record<string, ScreenLine[]> = {
      'the bottom rule alone': [...LOGO_177, EMPTY, RULE, ...footerRows],
      'two rules under the composer': [...LOGO_177, RULE, EMPTY, RULE, RULE, ...footerRows],
      'an indented top rule': [...LOGO_177, indented, EMPTY, RULE, ...footerRows],
      'a rule with text under the composer': [...LOGO_177, RULE, EMPTY, titled, ...footerRows],
      'a row between the bottom rule and the composer': [...LOGO_177, RULE, EMPTY, plain('p11 not wrapped'), RULE, ...footerRows],
      'a rule under the footer, none between it and the composer': [...LOGO_177, RULE, EMPTY, FOOTER_177, RULE],
    }
    for (const [name, screen] of Object.entries(refused)) {
      expect(readCodexScreen(screen).screen, name).toBe('unrecognised')
      expect(codexComposerDraft(screen, null), name).toBeNull()
      expect(codexTextTyped(screen, 'x', null, 'work'), name).toBe(false)
    }
    // An indented rule under the composer is a row of the draft, as before (a
    // draft's line of rules is drawn so, under the prompt glyph's two cells).
    const drafted = [...LOGO_177, RULE, EMPTY, indented, ...footerRows]
    expect(readCodexScreen(drafted).screen).toBe('unrecognised')
    expect(codexComposerDraft(drafted, null)).toBe(indented.text.trim())
    // A rule above a composer drawn without them (0.172.0's shape) is a row
    // of the transcript, as before: the screen reads by the composer and footer.
    expect(readCodexScreen([...LOGO_177, RULE, EMPTY, ...footerRows])).toEqual({ screen: 'ready', text: '' })
  })
})

// CODEX177, the fix run (49068583569, Codex 0.177.1, head 35ccde5b6): F6
// reached the ready composer on all three systems, and its readings (a), (b)
// and (c) captured drafts between the rules on Linux and macOS (each
// reading's composerRows in the log: the last 12 rows that are not blank, as
// text). Each row as captured, the run's temp folder cleaned as above (x's of
// the same length); the capture keeps no dim cells, so each row is plain.
// Each reads as Codex 0.172.0's shape of it, its two rules blank padding
// rows: every reader gives the same answer on both, and the draft is the one
// the run read (its composerDraft). (c)'s composer row has two spaces after
// the emoji: the cell after it, which Codex never writes, was blank there
// (the block after this one). Codex's default place for a slash command's
// popup is under the composer, in the footer's place (composer_layout.rs at
// rust-v0.177.1: the composer block, its rules in it, then the popup), and
// above it when set so (CommandPopupPlacement::AboveComposer): built from
// those rows, not captured.
const BULLET = String.fromCharCode(0x2022)
const PARTY = String.fromCodePoint(0x1f389)
const HEAD_177 = (temp: string): ScreenLine[] => [plain('  >_ OpenAI Codex (v0.177.1)'), plain(`     ${temp}/work`)]
const REPLY_177 = (time: string): ScreenLine[] => [plain(`${BULLET} p11 ok`), plain(`  Worked for <1s ${BULLET} ${time}`)]
const A_ROWS = [plain(`${P} p11 probe ann-plain-lf-1 first line`), plain('  second line')]
const B_ROWS = [plain(`${P} p11 probe ann-paste-lf-1 first line`), plain('  second line')]
const C_ROW = plain(`${P} p11 probe ann-paste-emoji-1 party ${PARTY}  done`)
const TITLE_177 = 'p11 probe ann-plain-lf-1 first line second line'
const LINUX_FOOTER = plain(`  GPT-5.5 default ${DOT} ${LINUX_TEMP}/work`)
const LINUX_TITLED = plain(`  GPT-5.5 default ${DOT} ${LINUX_TEMP}/work ${DOT} ${TITLE_177}`)
const MAC_FOOTER = [plain(`  GPT-5.5 default ${DOT} ${MAC_TEMP}/`), plain('  work')]
const MAC_TITLED = [plain(`  GPT-5.5 default ${DOT} ${MAC_TEMP}/`), plain(`  work ${DOT} ${TITLE_177}`)]
const A_TEXT = 'p11 probe ann-plain-lf-1 first line\nsecond line'
const B_TEXT = 'p11 probe ann-paste-lf-1 first line\nsecond line'
const C_TEXT = `p11 probe ann-paste-emoji-1 party ${PARTY} done`
const CAPTURED_177_FIX: Record<string, { screen: ScreenLine[]; text: string; draft: string; rows: number }> = {
  // ubuntu-latest, job 150936620846 (log lines 446, 449, 452).
  'linux a': { screen: [...HEAD_177(LINUX_TEMP), RULE, ...A_ROWS, RULE, LINUX_FOOTER], text: A_TEXT, draft: 'p11probeann-plain-lf-1firstlinesecondline', rows: 2 },
  'linux b': { screen: [...HEAD_177(LINUX_TEMP), ...A_ROWS, ...REPLY_177('04:51'), RULE, ...B_ROWS, RULE, LINUX_TITLED], text: B_TEXT, draft: 'p11probeann-paste-lf-1firstlinesecondline', rows: 2 },
  'linux c': { screen: [...A_ROWS, ...REPLY_177('04:51'), ...B_ROWS, ...REPLY_177('04:51'), RULE, C_ROW, RULE, LINUX_TITLED], text: C_TEXT, draft: `p11probeann-paste-emoji-1party${PARTY}done`, rows: 1 },
  // macos-latest, job 150936620895 (log lines 434, 437, 440): the footer wrapped inside the folder (the 2.1.3-beta.35 folder-wrap rule).
  'macos a': { screen: [...HEAD_177(MAC_TEMP), RULE, ...A_ROWS, RULE, ...MAC_FOOTER], text: A_TEXT, draft: 'p11probeann-plain-lf-1firstlinesecondline', rows: 2 },
  'macos b': { screen: [...HEAD_177(MAC_TEMP), ...A_ROWS, ...REPLY_177('4:51 AM'), RULE, ...B_ROWS, RULE, ...MAC_TITLED], text: B_TEXT, draft: 'p11probeann-paste-lf-1firstlinesecondline', rows: 2 },
  'macos c': { screen: [A_ROWS[1], ...REPLY_177('4:51 AM'), ...B_ROWS, ...REPLY_177('4:51 AM'), RULE, C_ROW, RULE, ...MAC_TITLED], text: C_TEXT, draft: `p11probeann-paste-emoji-1party${PARTY}done`, rows: 1 },
}
/** `screen` as Codex 0.172.0 draws it: each of the two rules a blank padding row. */
const as172 = (screen: ScreenLine[]): ScreenLine[] => screen.map((l) => (l === RULE ? blank() : l))

describe('Codex 0.177.1: the fix run\'s captures of drafts between the rules, and a command\'s popup with them (CODEX177)', () => {
  it('holds every capture, as the log has them (a vacuous pass is no pass)', () => {
    expect(Object.keys(CAPTURED_177_FIX)).toHaveLength(6)
    for (const [name, { screen }] of Object.entries(CAPTURED_177_FIX)) {
      expect(screen.length, name).toBeLessThanOrEqual(12)
      expect(screen.filter((l) => l === RULE), name).toHaveLength(2)
    }
    expect(CAPTURED_177_FIX['linux b'].screen.map((l) => l.end)).toEqual([28, 55, 37, 13, 8, 24, 120, 37, 13, 120, 120])
    expect(CAPTURED_177_FIX['macos c'].screen.map((l) => l.end)).toEqual([13, 8, 26, 37, 13, 8, 26, 120, 44, 120, 118, 56])
  })

  it('each reads the draft the run read, confirms its text as typed, and counts its rows without the rules', () => {
    for (const [name, { screen, text, draft, rows }] of Object.entries(CAPTURED_177_FIX)) {
      for (const models of [null, codexFooterModels(['gpt-5.5'], { unlisted: false })]) {
        expect(codexComposerDraft(screen, models), name).toBe(draft)
        expect(codexComposerRows(screen, models), name).toBe(rows)
        expect(codexTextTyped(screen, text, models, 'work'), name).toBe(true)
      }
      expect(codexTextTyped(screen, `${text} more`, null, 'work'), name).toBe(false)
      expect(codexTextTyped(screen, text, null, spinning(0x2807)), name).toBe(false)
    }
    expect(readCodexScreen(CAPTURED_177_FIX['linux c'].screen)).toEqual({ screen: 'ready', text: C_ROW.text.slice(2) })
  })

  it('each reads as Codex 0.172.0\'s shape of it, the rules blank rows: every reader the same', () => {
    for (const [name, { screen, text }] of Object.entries(CAPTURED_177_FIX)) {
      const before = as172(screen)
      for (const models of [null, codexFooterModels(['gpt-5.5'], { unlisted: false })]) {
        expect(readCodexScreen(screen, models), name).toEqual(readCodexScreen(before, models))
        expect(codexComposerState(screen, models), name).toBe(codexComposerState(before, models))
        expect(codexComposerDraft(screen, models), name).toBe(codexComposerDraft(before, models))
        expect(codexComposerRows(screen, models), name).toBe(codexComposerRows(before, models))
        expect(codexTextTyped(screen, text, models, 'work'), name).toBe(codexTextTyped(before, text, models, 'work'))
        expect(codexPlanModeOnScreen(screen, models), name).toBe(codexPlanModeOnScreen(before, models))
      }
    }
  })

  it('a command typed between the rules is confirmed over its popup under the bottom rule, or above the top rule with the footer under, as without the rules', () => {
    const popup = plain('  /compact  summarize the conversation')
    const shapes: Record<string, ScreenLine[]> = {
      'popup under the composer': [...HEAD_177(LINUX_TEMP), RULE, plain(`${P} /compact`), RULE, popup],
      'popup above the composer': [...HEAD_177(LINUX_TEMP), popup, RULE, plain(`${P} /compact`), RULE, LINUX_FOOTER],
    }
    for (const [name, screen] of Object.entries(shapes)) {
      expect(codexCommandTyped(screen, '/compact', null, 'work'), name).toBe(true)
      expect(codexCommandTyped(as172(screen), '/compact', null, 'work'), name).toBe(true)
      expect(codexCommandTyped(screen, '/compac', null, 'work'), name).toBe(false)
      expect(codexCommandTyped(screen, '/compact', null, spinning(0x2807)), name).toBe(false)
      // A row under the popup or the footer that is neither: not confirmed, as before.
      expect(codexCommandTyped([...screen, plain('p11 stray row')], '/compact', null, 'work'), name).toBe(false)
    }
  })
})

// CODEX177, after the fix run: the cell after an emoji. xterm.js's default
// widths (Unicode 6, in the app's terminals and main's headless screen, and
// in F6's) draw an emoji one cell wide, where Codex measures it two (ratatui,
// by unicode-width). Codex's renderer never writes the cell after a
// character two cells wide (codex-rs/tui/src/custom_terminal.rs at
// rust-v0.177.1, diff_buffers: ratatui's diff skips that cell, and the draw
// moves the cursor past it), so where xterm.js draws the emoji one wide, the
// cell after it keeps what an earlier frame drew there. Under 0.172.0's blank
// padding rows that was mostly a blank, which every reader drops; under
// Codex 0.177.1 a draft that grows onto the old top rule's row keeps a rule
// cell there. The fix run's case d read "party", the emoji, a rule cell,
// "done" and took its text back unsent (run 49068583569, ubuntu log line
// 464, macOS 452; the log keeps that draft as read, not its rows). Codex
// 0.157.1's recorded update screen shows the same cell: in
// helper/fixtures/screens/codex-macos-ready.rows.json the row after the
// sparkles emoji (U+2728) holds the "_" of an earlier frame's ">_", and a
// blank in the later screens. Each screen here is drawn into @xterm/headless
// with the writes Codex's renderer makes (each changed cell, the cell after
// the emoji skipped, a clear to the row's end), then read by readXtermScreen,
// as main, the renderer and F6 read theirs. Red first: the cases marked
// it.fails in the commit before the fix, the first two cases, failed on
// 35ccde5b6; the last two read the same before and after it.
const ESC = String.fromCharCode(27)
const cup = (y: number, x: number): string => `${ESC}[${y + 1};${x + 1}H`
const EL = `${ESC}[K`
const DIM = `${ESC}[2m`
const UNDIM = `${ESC}[22m`
const RULE_CELLS = String.fromCharCode(0x2500).repeat(W)
const FOOTER_CELLS = `  GPT-5.5 default ${DOT} /tmp/work`
const HINT_CELLS = `  ${ARROW} for agents ${DOT} ? for shortcuts`
const PLACEHOLDER_CELLS = `${P} ${DIM}Ask Codex to do anything${UNDIM}`
/** Codex 0.177.1's empty composer between its rules, rows 7 to 11 of a fresh screen. */
const EMPTY_FRAME_177 = cup(7, 0) + RULE_CELLS + cup(8, 0) + PLACEHOLDER_CELLS + cup(9, 0) + RULE_CELLS + cup(10, 0) + FOOTER_CELLS + cup(11, 0) + HINT_CELLS
/** Codex 0.172.0's: its padding rows (7 and 9) blank. */
const EMPTY_FRAME_172 = cup(8, 0) + PLACEHOLDER_CELLS + cup(10, 0) + FOOTER_CELLS + cup(11, 0) + HINT_CELLS
/** Codex hides its hint row once a text is typed: cell 0 is unchanged, the rest cleared. */
const HINT_CLEARED = cup(11, 1) + EL
/** The rows of a 120 by 14 @xterm/headless screen after `frames`, read by readXtermScreen. */
async function drawnScreen(...frames: string[]): Promise<ScreenLine[]> {
  const term = new Terminal({ cols: W, rows: 14, allowProposedApi: true, scrollback: 0 })
  try {
    for (const frame of frames) await new Promise<void>((done) => term.write(frame, done))
    return readXtermScreen(term)
  } finally {
    term.dispose()
  }
}
const DOOR_HEAD = `${P} p11 probe ann-door-emoji-1 party `
const DOOR_TEXT = `p11 probe ann-door-emoji-1 party ${PARTY} done\nsecond line`
/** F6 case d's text drawn into Codex 0.177.1's composer: the top rule one row
 *  up, the draft's first row on the old top rule's row (the cell after the
 *  emoji not written, the rest of the row cleared), its second row on the old
 *  composer row (cell 1 unchanged, so not written), the hint row cleared. */
const DOOR_FRAME = cup(6, 0) + RULE_CELLS + cup(7, 0) + DOOR_HEAD + PARTY + cup(7, DOOR_HEAD.length + 2) + ' done' + EL
  + cup(8, 0) + ' ' + cup(8, 2) + 'second line' + EL + HINT_CLEARED
/** A one-row stand-in for a terminal whose widths draw each cell `[chars, width]` as given (width 0: a wide character's second half). */
const stubTerm = (cells: Array<[string, number]>): XtermLike => ({
  rows: 1,
  cols: W,
  buffer: { active: { baseY: 0, getLine: (y: number) => (y !== 0 ? undefined : { getCell: (x: number) => {
    const [chars, width] = cells[x] ?? [' ', 1]
    return { getChars: () => chars, getWidth: () => width, isDim: () => false }
  } }) } },
})

describe('Codex 0.177.1: the cell after an emoji, which Codex never writes (CODEX177)', () => {
  it('the door\'s two-line text with an emoji, grown onto the old top rule\'s row, reads as typed (the fix run\'s case d)', async () => {
    const lines = await drawnScreen(EMPTY_FRAME_177, DOOR_FRAME)
    // As drawn, and as every other reader still reads it: the old rule's cell after the emoji.
    expect(lines[7].text).toBe(`${DOOR_HEAD}${PARTY}${String.fromCharCode(0x2500)} done`)
    for (const models of [null, codexFooterModels(['gpt-5.5'], { unlisted: false })]) {
      expect(codexComposerDraft(lines, models)).toBe(`p11probeann-door-emoji-1party${PARTY}donesecondline`)
      expect(codexComposerRows(lines, models)).toBe(2)
      expect(codexTextTyped(lines, DOOR_TEXT, models, 'work')).toBe(true)
    }
    // The reader marks the cell so; Codex's readers leave it out.
    expect(lines[7]).toMatchObject({ staleCells: [[DOOR_HEAD.length + PARTY.length, DOOR_HEAD.length + PARTY.length + 1]] })
    expect(codexTextTyped(lines, DOOR_TEXT.replace(PARTY, `${PARTY}${String.fromCharCode(0x2500)}`), null, 'work')).toBe(false)
  })

  it('an emoji typed over Codex 0.172.0\'s dim placeholder keeps a dim letter of it in the cell after: read as typed', async () => {
    const lines = await drawnScreen(EMPTY_FRAME_172, cup(8, 2) + PARTY + cup(8, 4) + ' hi' + EL + HINT_CLEARED)
    expect(lines[8].text).toBe(`${P} ${PARTY}s hi`)
    expect(lines[8].typed).toBe(`${P} ${PARTY}  hi`)
    expect(readCodexScreen(lines)).toEqual({ screen: 'ready', text: `${PARTY} hi` })
    expect(readCodexScreen(lines).text).toBe(`${PARTY} hi`)
    expect(codexTextTyped(lines, `${PARTY} hi`, null, 'work')).toBe(true)
  })

  it('a skin tone after its emoji, or a flag\'s second letter, is in the cell after as the character\'s own: read as before', async () => {
    const thumb = String.fromCodePoint(0x1f44d) + String.fromCodePoint(0x1f3fd)
    const flag = String.fromCodePoint(0x1f1ec) + String.fromCodePoint(0x1f1e7)
    // Codex writes each as one character two cells wide; xterm.js draws its
    // two code points one in each cell, and Codex then moves past them.
    const lines = await drawnScreen(EMPTY_FRAME_172, cup(8, 2) + thumb + cup(8, 4) + ' ok ' + flag + cup(8, 10) + ' hi' + EL + HINT_CLEARED)
    expect(lines[8].text).toBe(`${P} ${thumb} ok ${flag} hi`)
    expect(lines[8]).not.toHaveProperty('staleCells')
    expect(readCodexScreen(lines)).toEqual({ screen: 'ready', text: `${thumb} ok ${flag} hi` })
  })

  it('a terminal that draws the emoji two cells wide leaves no cell out: the cell after its second half is Codex\'s own', () => {
    const [line] = readXtermScreen(stubTerm([[P, 1], [' ', 1], [PARTY, 2], ['', 0], ['x', 1], [' ', 1], ['h', 1], ['i', 1]]))
    expect(line.text).toBe(`${P} ${PARTY}x hi`)
    expect(line).not.toHaveProperty('staleCells')
    expect(readCodexScreen([line]).text).toBe(`${PARTY}x hi`)
  })

  // Round 3 (the recheck's NIT): readXtermScreen checks the cell's first
  // UTF-16 unit against U+231A, the first Emoji_Presentation code point,
  // before its regex. Every reading stays as it was: a character below it
  // never was one, and U+231A itself and an emoji still are.
  it('the code point check before the regex reads as before: a character below U+231A marks nothing, U+231A and an emoji still do', () => {
    const below = String.fromCodePoint(0x2319)
    const copyright = String.fromCodePoint(0xa9)
    const watch = String.fromCodePoint(0x231a)
    const cells: Array<[string, number]> = [[copyright, 1], ['a', 1], [below, 1], ['b', 1], ['e', 1], [watch, 1], ['c', 1], [' ', 1], [PARTY, 1], ['d', 1]]
    const [line] = readXtermScreen(stubTerm(cells))
    expect(line.text).toBe(`${copyright}a${below}be${watch}c ${PARTY}d`)
    // The cell after the watch (one UTF-16 unit) and the cell after the party popper (two).
    expect(line.staleCells).toEqual([[6, 7], [10, 11]])
    // No BMP code point below U+231A is Emoji_Presentation, so the check never skips a cell the regex would mark.
    const presentation = new RegExp('^\\p{Emoji_Presentation}$', 'u')
    const early: number[] = []
    for (let c = 0; c < 0x231a; c++) if (presentation.test(String.fromCodePoint(c))) early.push(c)
    expect(early).toEqual([])
    expect(presentation.test(watch)).toBe(true)
  })
})

// 2.1.3-beta.42 (#845): the footers of a narrow pane, as the conformance run 51115403201 recorded them on Codex 0.179.0
// (the on-screen case at 50 columns and, on macOS, at 120; the background terminal case at 40). Each row as recorded,
// with the run's own folder names written as x's of the same length, a name's first character kept where the wrap turns
// on it (a digit takes no break after "/"). Every cell is one wide, so a row ends at its text's length.
const xs2 = (n: number): string => 'x'.repeat(n)
const sized = (w: number) => (text: string): ScreenLine => ({ text, typed: text, inverse: '', width: w, end: text.length })
const ruleAt = (w: number): ScreenLine => sized(w)(String.fromCharCode(0x2500).repeat(w))
const emptyAt = (w: number): ScreenLine => ({ text: `${P} Ask Codex to do anything`, typed: P, inverse: '', width: w, end: 26 })
/** The empty composer between its rules (Linux and macOS), and without them (Windows). */
const ruled = (w: number): ScreenLine[] => [ruleAt(w), emptyAt(w), ruleAt(w)]
const unruled = (w: number): ScreenLine[] => [emptyAt(w)]
const COUNT_1 = `${WARN} 1 warning ${DOT} f2 to view`
const COUNT_2 = `${WARN} 2 warnings ${DOT} f2 to view`
/** `left` at the footer's indent, then `right` ending one cell before the edge. */
const underRow = (w: number, left: string, right: string): ScreenLine => sized(w)(`${left}${' '.repeat(w - 1 - left.length - right.length)}${right}`)
const AGENTS_ONLY = `  ${ARROW} for agents`
const AGENTS_AND_KEYS = `  ${ARROW} for agents ${DOT} ? for shortcuts`
const HEAD_OF = (level: string): string => `  GPT-5.5 ${level} ${DOT}`
const MAC_HEAD = '/private/var/folders/'
const MAC_MIDDLE = `xx/0${xs2(29)}/T/ccc-vitest-`
const MAC_LAST = `0${xs2(7)}-${xs2(6)}/ccc-f6-${xs2(6)}`
interface Narrow { width: number; composer: ScreenLine[]; footer: ScreenLine[]; hint: ScreenLine; level: string | null }
const TWO_ROWS: Record<string, Narrow> = {
  'linux, 50 columns': {
    width: 50, composer: ruled(50), hint: underRow(50, AGENTS_ONLY, COUNT_1), level: 'medium',
    footer: [`${HEAD_OF('medium')} /tmp/ccc-vitest-${xs2(8)}-`, `  ${xs2(6)}/ccc-f6-${xs2(6)}/work`].map(sized(50)),
  },
  'windows, 50 columns': {
    width: 50, composer: unruled(50), hint: underRow(50, AGENTS_ONLY, COUNT_2), level: 'medium',
    footer: [`${HEAD_OF('medium')} ~\\AppData\\Local\\Temp\\ccc-`, `  vitest-${xs2(8)}-${xs2(6)}\\ccc-f6-${xs2(6)}\\work`].map(sized(50)),
  },
  'macos, 120 columns': {
    width: 120, composer: ruled(120), hint: underRow(120, AGENTS_AND_KEYS, COUNT_1), level: 'medium',
    footer: [`${HEAD_OF('medium')} ${MAC_HEAD}${MAC_MIDDLE}${MAC_LAST}/`, '  work'].map(sized(120)),
  },
}
const narrowScreen = (s: Narrow, footer: ScreenLine[] = s.footer, composer: ScreenLine[] = s.composer): ScreenLine[] => [...composer, ...footer, s.hint]
const MODELS_179 = [null, codexFooterModels(['gpt-5.5'], { unlisted: false }), codexFooterModels(['gpt-5.5', 'GPT-5.5'], { unlisted: true })]
/** The readings of a recorded screen with an empty composer. */
function readsReady(name: string, s: Narrow): void {
  const screen = narrowScreen(s)
  for (const models of MODELS_179) {
    expect(readCodexScreen(screen, models), name).toEqual({ screen: 'ready', text: '' })
    expect(codexComposerDraft(screen, models), name).toBe('')
    expect(codexComposerRows(screen, models), name).toBe(1)
    expect(codexFooterReading(screen, models), name).toEqual({ model: 'GPT-5.5', level: s.level, planMode: false })
    expect(codexPlanModeOnScreen(screen, models), name).toBe(false)
  }
}

describe('Codex 0.179.0: the footer of a narrow pane, as run 51115403201 recorded it (#845)', () => {
  it('holds the recorded rows, each within its pane (a vacuous pass is no pass)', () => {
    expect(Object.keys(TWO_ROWS)).toHaveLength(3)
    for (const [name, s] of Object.entries(TWO_ROWS)) for (const l of narrowScreen(s)) expect(l.end!, name).toBeLessThanOrEqual(s.width)
    expect(TWO_ROWS['linux, 50 columns'].footer.map((l) => l.end)).toEqual([44, 27])
    expect(TWO_ROWS['windows, 50 columns'].footer.map((l) => l.end)).toEqual([44, 43])
    expect(TWO_ROWS['macos, 120 columns'].footer.map((l) => l.end)).toEqual([117, 6])
  })

  it('the model and the level are read where the footer stands on two rows, from its first', () => {
    for (const [name, s] of Object.entries(TWO_ROWS)) readsReady(name, s)
  })

  it('Plan mode named on the row under a wrapped footer is read', () => {
    const s = TWO_ROWS['linux, 50 columns']
    const planned: Narrow = { ...s, hint: underRow(50, AGENTS_ONLY, 'Plan mode') }
    expect(codexPlanModeOnScreen(narrowScreen(planned))).toBe(true)
    expect(codexFooterReading(narrowScreen(planned))).toEqual({ model: 'GPT-5.5', level: 'medium', planMode: true })
  })
})

/** Three rows and more, as recorded at 50 columns (macOS) and at 40 (all three). */
const THREE_ROWS: Record<string, Narrow> = {
  'macos, 50 columns': {
    width: 50, composer: ruled(50), hint: underRow(50, AGENTS_ONLY, COUNT_1), level: 'medium',
    footer: [`${HEAD_OF('medium')} ${MAC_HEAD}`, `  ${MAC_MIDDLE}`, `  ${MAC_LAST}/work`].map(sized(50)),
  },
  'linux, 40 columns, the title on its own row': {
    width: 40, composer: ruled(40), hint: underRow(40, AGENTS_ONLY, COUNT_1), level: null,
    footer: [`${HEAD_OF('default')} /tmp/ccc-vitest-`, `  ${xs2(8)}-${xs2(6)}/ccc-tools-${xs2(6)}/work`, `  ${DOT} p11 probe ask-question-1`].map(sized(40)),
  },
  'windows, 40 columns, the last row cut with an ellipsis, the short count': {
    width: 40, composer: unruled(40), hint: underRow(40, AGENTS_ONLY, `${WARN} 2 ${DOT} f2`), level: null,
    footer: [HEAD_OF('default'), '  ~\\AppData\\Local\\Temp\\ccc-vitest-', `  ${xs2(8)}-${xs2(6)}\\ccc-tools-${xs2(6)}\\work${String.fromCharCode(0x2026)}`].map(sized(40)),
  },
  'macos, 40 columns, the last row cut with an ellipsis': {
    width: 40, composer: ruled(40), hint: underRow(40, AGENTS_ONLY, COUNT_1), level: null,
    footer: [`${HEAD_OF('default')} /private/var/`, '  folders/', `  xx/0${xs2(29)}/T/${String.fromCharCode(0x2026)}`].map(sized(40)),
  },
}
const MAC_50 = THREE_ROWS['macos, 50 columns']
/** What refuses a screen: no state, no footer reading, no draft, and nothing typed over it confirmed. */
function refused(what: string, width: number, footer: ScreenLine[]): void {
  const typed = [...ruled(width).slice(0, 1), sized(width)(`${P} p11 note`), ruleAt(width), ...footer]
  const empty = [...ruled(width), ...footer, underRow(width, AGENTS_ONLY, COUNT_1)]
  expect(readCodexScreen(empty).screen, what).not.toBe('ready')
  expect(codexFooterReading(empty), what).toBeNull()
  expect(codexComposerDraft(empty), what).toBeNull()
  expect(codexTextTyped(typed, 'p11 note', null, AT_REST), what).toBe(false)
}

describe('Codex 0.179.0: a footer on three rows and more, as run 51115403201 recorded it (#845)', () => {
  it('holds the recorded rows, each within its pane', () => {
    expect(Object.keys(THREE_ROWS)).toHaveLength(4)
    for (const [name, s] of Object.entries(THREE_ROWS)) for (const l of narrowScreen(s)) expect(l.end!, name).toBeLessThanOrEqual(s.width)
    expect(MAC_50.footer.map((l) => l.end)).toEqual([40, 49, 36])
    expect(THREE_ROWS['linux, 40 columns, the title on its own row'].footer.map((l) => l.end)).toEqual([36, 39, 28])
    expect(THREE_ROWS['windows, 40 columns, the last row cut with an ellipsis, the short count'].footer.map((l) => l.end)).toEqual([19, 34, 40])
    expect(THREE_ROWS['macos, 40 columns, the last row cut with an ellipsis'].footer.map((l) => l.end)).toEqual([33, 10, 39])
  })

  it('each reads ready and empty, one row high, with the model and level of its first row', () => {
    for (const [name, s] of Object.entries(THREE_ROWS)) readsReady(name, s)
  })

  it('a command, a text and a paste placeholder typed over it are confirmed, under the count alone too', () => {
    const count = underRow(50, '', COUNT_1)
    const over = (text: string): ScreenLine[] => [ruleAt(50), sized(50)(`${P} ${text}`), ruleAt(50), ...MAC_50.footer]
    for (const under of [[], [count]]) {
      expect(codexCommandTyped([...over('/model'), ...under], '/model', null, AT_REST)).toBe(true)
      expect(codexTextTyped([...over('p11 note'), ...under], 'p11 note', null, AT_REST)).toBe(true)
      expect(codexPastedContentShown([...over('[Pasted Content 1200 chars]'), ...under], 1200, null, AT_REST)).toBe(true)
      expect(codexTextTyped([...over('p11 note'), ...under], 'p11 notes', null, AT_REST)).toBe(false)
    }
  })

  it('four rows read too, each following the one above', () => {
    const four = [`${HEAD_OF('high')} /srv/${'a'.repeat(20)}-`, `  ${'b'.repeat(44)}-`, `  ${'c'.repeat(44)}-`, `  ${'d'.repeat(30)}`].map(sized(50))
    expect(codexFooterReading([...ruled(50), ...four, underRow(50, AGENTS_ONLY, COUNT_1)])).toEqual({ model: 'GPT-5.5', level: 'high', planMode: false })
  })

  // A draft's rows stand above the footer: the footer is the last footer-shaped row and what follows it.
  it('a draft whose last row looks like a folder, or like the footer itself, stays the draft', () => {
    // Between the two rules (Linux, macOS), and without them (Windows).
    const looking: ReadonlyArray<readonly [string, boolean]> = [['  /private/var/folders/', true], [`  GPT-5.5 high ${DOT} /tmp/ccc-vitest-`, false]]
    for (const [looks, between] of looking) {
      for (const footer of [MAC_50.footer, [sized(50)(`${HEAD_OF('medium')} /tmp/work`)]]) {
        const rules = between ? [ruleAt(50)] : []
        const screen = [...rules, sized(50)(`${P} p11 note`), sized(50)(looks), ...rules, ...footer, underRow(50, '', COUNT_1)]
        const text = `p11 note ${looks.trim()}`
        expect(codexComposerDraft(screen), looks).toBe(text.replace(/\s+/g, ''))
        expect(codexComposerRows(screen), looks).toBe(2)
        expect(codexTextTyped(screen, text, null, AT_REST), looks).toBe(true)
        expect(codexTextTyped(screen, 'p11 note', null, AT_REST), looks).toBe(false)
        // A draft of two rows: the screen is not read as ready, as before, so no footer reading either.
        expect(readCodexScreen(screen).screen, looks).toBe('unrecognised')
      }
    }
  })

  it('a reply row over the prompt is none of the footer, and rows under the composer with no footer first are no footer', () => {
    const reply = [sized(50)(`${HEAD_OF('high')} /private/var/`), sized(50)('  folders/')]
    const screen = [...reply, ...ruled(50), ...MAC_50.footer, underRow(50, AGENTS_ONLY, COUNT_1)]
    expect(codexFooterReading(screen)).toEqual({ model: 'GPT-5.5', level: 'medium', planMode: false })
    const headless = [...reply, ...ruled(50), ...MAC_50.footer.slice(1), underRow(50, AGENTS_ONLY, COUNT_1)]
    expect(readCodexScreen(headless).screen).not.toBe('ready')
    expect(codexFooterReading(headless)).toBeNull()
  })

  it('a popup row is never a row of the footer, between its rows or after them', () => {
    const popup = sized(50)('  /model')
    const [one, two, three] = MAC_50.footer
    refused('between row one and row two', 50, [one, popup, two, three])
    refused('after row three', 50, [one, two, three, popup])
    // Titled, so the word wrap alone would take it: the popup row is what refuses it.
    const titled = [`${HEAD_OF('medium')} /tmp/a ${DOT} ${'t'.repeat(18)}`, `  ${'u'.repeat(46)}`].map(sized(50))
    expect(readCodexScreen([...ruled(50), ...titled, sized(50)('  tail-of-the-title'), underRow(50, AGENTS_ONLY, COUNT_1)]).screen).toBe('ready')
    refused('a popup row where the title wraps', 50, [...titled, popup])
  })

  it('a third row that does not follow the second is none of the footer', () => {
    const [one, two, three] = MAC_50.footer
    const short = sized(50)(`  xx/0${xs2(10)}/T/ccc-vitest-`)
    refused('it would have fitted on row two', 50, [one, short, three])
    refused('at another indent', 50, [one, two, sized(50)(` ${three.text}`)])
    refused('two spaces inside', 50, [one, two, sized(50)(`  0${xs2(7)}-  ${xs2(6)}`)])
    refused('a cut inside a word', 50, [one, sized(50)(two.text.replace(/-$/, 'x')), three])
    refused('a row two whose width the reader does not know', 50, [one, { text: two.text, typed: two.typed }, three])
    refused('a hint row', 50, [one, two, sized(50)('  ? for shortcuts')])
    // A footer of its own as the third row is the footer by itself; the rows over it read as a draft's, as before,
    // so the screen is not read as ready and no footer is read from the first.
    const own = [...ruled(50), one, two, sized(50)(`  GPT-5.5 medium ${DOT} /tmp/work`), underRow(50, AGENTS_ONLY, COUNT_1)]
    expect(readCodexScreen(own).screen).not.toBe('ready')
    expect(codexFooterReading(own)).toBeNull()
  })
})

// 2.1.3-beta.42 (#845): under its footer Codex draws rows of its own, at the footer's indent (bottom_pane/passive_hints.rs
// and footer.rs, app/side.rs, at rust-v0.153.4, rust-v0.155.1 and rust-v0.179.0). Under a wrapped footer with the title
// begun, such a row must never read as more title: the screen would read ready and empty over it.
const ELLIPSIS = String.fromCharCode(0x2026)
/** Codex's own rows that begin at the footer's indent: the side conversation, a paste on its way, the hints after a
 *  key (interrupt, queue, quit, edit, agents, shortcuts), the history search, and the hints of the conversation
 *  label (footer.rs side_conversation_context_line: to switch, to cycle, to stop & leave). */
const CODEX_OWN_ROWS = [
  `Side from main thread ${DOT} ctrl + c to close`,
  `Side from main ${DOT} ctrl+c to stop & leave`,
  `Side 2/3 from parent (A2) ${DOT} ctrl+c to close`,
  'alt+s for side',
  'alt+s for Dot',
  '+ react to latest',
  'Paste pending.',
  'Paste pending. Review the draft before sending.',
  'ctrl+x to interrupt',
  'ctrl + c to interrupt',
  'ctrl+x twice to interrupt',
  'ctrl+x ctrl+s to interrupt',
  'ctrl + c again to quit',
  'ctrl+c again to quit',
  '^c again to quit',
  `${String.fromCharCode(0x2303)}c again to quit`,
  'esc again to edit previous message',
  'esc esc to edit previous message',
  'tab to queue',
  'ctrl+q to queue message',
  'alt+a for agents',
  `alt+a for agents ${DOT} ctrl+x to interrupt`,
  `ctrl+q to queue message ${DOT} esc to interrupt`,
  'f7 for shortcuts',
  'reverse-i-search: p11',
  `alt+s to switch ${DOT} ctrl+c to close`,
  `alt+s to cycle ${DOT} ctrl + c to close`,
  'ctrl+c to stop & leave',
]
/** A footer at `width` with the title begun on row one, on two rows or three, its last row ending at cell `end`,
 *  cut with an ellipsis or whole. Each row after the first is one word that would not have fitted above it. */
function titledFooter(rows: 2 | 3, width: number, end: number, cut: boolean): ScreenLine[] {
  const head = `  o3 low ${DOT} /a ${DOT} `
  const one = `${head}${'t'.repeat(Math.max(1, width - 4 - head.length))}`
  const middle = `  ${'m'.repeat(width - 4)}`
  const last = `  ${'u'.repeat(end - 2 - (cut ? 1 : 0))}${cut ? ELLIPSIS : ''}`
  return [one, ...(rows === 3 ? [middle] : []), last].map(sized(width))
}

describe('a row of Codex\'s own under a wrapped footer is never more title (#845)', () => {
  it('the footers these cases use read ready by themselves (a vacuous pass is no pass)', () => {
    for (const rows of [2, 3] as const) {
      for (const cut of [false, true]) {
        const footer = titledFooter(rows, 50, 46, cut)
        expect(footer.at(-1)!.end, `${rows} ${cut}`).toBe(46)
        expect(readCodexScreen([...ruled(50), ...footer]), `${rows} ${cut}`).toEqual({ screen: 'ready', text: '' })
        expect(codexFooterReading([...ruled(50), ...footer, underRow(50, AGENTS_ONLY, COUNT_1)]), `${rows} ${cut}`)
          .toEqual({ model: 'o3', level: 'low', planMode: false })
      }
    }
  })

  it('a titled footer of two or three rows, cut or ending whole at cell 46 of 50, refuses each of them', () => {
    for (const words of CODEX_OWN_ROWS) {
      for (const rows of [2, 3] as const) {
        for (const cut of [false, true]) {
          // At cell 46, and where the row's first word is just too long for the row above it.
          for (const end of [46, 50 - words.split(' ')[0].length]) {
            const footer = [...titledFooter(rows, 50, end, cut), sized(50)(`  ${words}`)]
            const what = `${words} | rows ${rows}, cut ${cut}, end ${end}`
            refused(what, 50, footer)
            expect(readCodexScreen([...ruled(50), ...footer]).screen, what).not.toBe('ready')
          }
        }
      }
    }
  })

  it('a row cut with the ellipsis is the footer\'s last, whatever words stand under it', () => {
    for (const rows of [2, 3] as const) {
      const footer = [...titledFooter(rows, 50, 46, true), sized(50)('  something Codex has not drawn yet')]
      refused(`rows ${rows}`, 50, footer)
      expect(readCodexScreen([...ruled(50), ...footer]).screen, `rows ${rows}`).not.toBe('ready')
    }
    // A footer of one row cut so is its own last row too.
    const one = sized(50)(`  o3 low ${DOT} /srv/${'a'.repeat(20)}${ELLIPSIS}`)
    refused('one row', 50, [one, sized(50)('  something-Codex-has-not-drawn-yet')])
  })

  // Codex leaves out a hint that does not fit; the quit and edit reminders (footer.rs) it draws whatever the width.
  it('every pane width from 19 to 130 refuses each of them that fits it, the two reminders cut at the edge too', () => {
    for (let width = 19; width <= 130; width++) {
      for (const words of CODEX_OWN_ROWS) {
        const clipped = / again to |to edit previous/.test(words)
        if (words.length + 2 > width && !clipped) continue
        const drawn = `  ${words}`.slice(0, width).trimEnd()
        for (const rows of [2, 3] as const) {
          for (const cut of [false, true]) {
            const end = width - words.split(' ')[0].length
            const footer = titledFooter(rows, width, end, cut)
            expect(readCodexScreen([...ruled(width), ...footer]).screen, `${width}, rows ${rows}, cut ${cut}, end ${end}`).toBe('ready')
            const screen = [...ruled(width), ...footer, sized(width)(drawn)]
            expect(readCodexScreen(screen).screen, `${words} | ${width}, rows ${rows}, cut ${cut}`).not.toBe('ready')
          }
        }
      }
    }
  })

  // The cut edit reminder is read by the start of "previous message", not by any word beginning with p.
  it('a title row that says "to edit" and then other words beginning with p reads ready', () => {
    // Row one ends at cell 48, so a first word of three letters wraps too.
    const head = `  o3 low ${DOT} /a ${DOT} `
    const one = sized(50)(`${head}${'t'.repeat(48 - head.length)}`)
    for (const words of ['how to edit pages', 'Steps to edit project metadata']) {
      expect(readCodexScreen([...ruled(50), one, sized(50)(`  ${words}`)]), words).toEqual({ screen: 'ready', text: '' })
    }
  })

  // The safe side: a title that itself begins a row with such words refuses the screen.
  it('a title row beginning with those words refuses too, and one that only looks alike reads ready', () => {
    const at = (words: string) => [...ruled(50), ...titledFooter(2, 50, 46, false).slice(0, 1), sized(50)(`  ${words}`)]
    for (const words of ['Paste pending. in the title of this thread', 'Steps to interrupt a long running turn', 'notes for agents']) {
      expect(readCodexScreen(at(words)).screen, words).not.toBe('ready')
    }
    const alike = [
      'Side effects of the last change', 'Paste the pending rows into it', 'notes about the Side from main bug', 'notes about ctrl+x to interrupt',
      'notes for side panels and more', 'docs for agents and their tools', 'when to queue messages for later',
      // Codex's row goes on with a middle dot after "to switch" and "to cycle".
      'fails to switch', 'when to cycle', 'when to stop & leave it',
      // Not listed: these words stand last on Codex's row, and a title's last row can end with them too.
      'fails to close', 'chats to archive',
    ]
    for (const words of alike) {
      expect(readCodexScreen(at(words)), words).toEqual({ screen: 'ready', text: '' })
    }
  })
})

// The other readers of a screen take the same wrapped footer (#845 with #853 and #861): the one door's look at the prompt
// box and its turn row, and the Needs you reading.
describe('the door and the question reader in a narrow pane with a wrapped footer', () => {
  const narrow = Object.entries({ ...TWO_ROWS, ...THREE_ROWS })

  it('each recorded screen: no question, the box read and empty, no turn row', () => {
    expect(narrow.length).toBeGreaterThanOrEqual(7)
    for (const [name, s] of narrow) {
      const screen = narrowScreen(s)
      expect(codexQuestionReading(screen), name).toEqual({ shows: 'none', composer: true })
      expect(codexPromptBoxText(screen), name).toBe('')
      expect(codexTurnRowShown(screen), name).toBe(false)
    }
  })

  it('each in a turn: the empty box stands on the footer, so a text may go into the turn', () => {
    const BULLET = String.fromCharCode(0x2022)
    for (const [name, s] of narrow) {
      const working = sized(s.width)(`${BULLET} Working (2s ${BULLET} esc to interrupt)`)
      const screen = [working, ...s.composer, ...s.footer, sized(s.width)('  tab to queue message')]
      expect(readCodexScreen(screen, null, { working: true }), name).toEqual({ screen: 'busy', text: '', composer: true })
      expect(codexTurnRowShown(screen), name).toBe(true)
      expect(codexQuestionReading(screen), name).toEqual({ shows: 'none', composer: true })
    }
  })

  it('the door types a text over three footer rows, sees it there, sends it and reads the box empty', async () => {
    let box = ''
    let at = 0
    const writes: string[] = []
    // Beside a draft the row under the footer holds the warning count alone, the agents label gone.
    const screen = (): ScreenLine[] => box === ''
      ? narrowScreen(MAC_50)
      : [ruleAt(50), sized(50)(`${P} ${box}`), ruleAt(50), ...MAC_50.footer, underRow(50, '', COUNT_1)]
    const answer = await submitToCodexComposer('p11 note', {
      readScreen: screen,
      size: () => ({ cols: 50, rows: 30 }),
      write: (data) => { writes.push(data); box = data === '\r' ? '' : box + data },
      live: () => true,
      now: () => at,
      sleep: async (ms) => { at += Math.max(1, ms) },
      log: () => {},
    }, { readyWaitMs: 5_000 })
    expect(answer).toMatchObject({ delivered: true })
    expect(writes).toEqual(['p11 note', '\r'])
  })
})
