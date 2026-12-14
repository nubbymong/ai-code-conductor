// 2.1.3-beta.17 C6 (aicc_planning#415): Codex's image placeholder read from
// its screen (src/shared/codex-image-screen.ts), on screens recorded from
// Codex 0.157.1: P19's Windows ready screen and macOS warning-count screen, and C7's Windows warning-draft screen
// (helper/fixtures/screens, read only), with the composer row as probe P11
// recorded it after the paste ("[Image #1]") and after the sentence
// ("[Image #1]  <sentence>"); and the screens C6's own reading recorded on
// P11's stand-in (after the paste, after the sentence, after Ctrl+U).
//
//  - The placeholder alone in a ready composer reads as the placeholder; with
//    words after it, an empty composer, a turn running (the title's spinner)
//    or a prompt up, it does not. A placeholder in the transcript above an
//    empty composer is not the composer's.
//  - The screen past the placeholder: the composer row without it, so the
//    composer readers read it empty, and read the sentence after it as the
//    whole text; no reading while the placeholder is gone, the composer
//    emptied included (the clipboard rule takes nothing back, so there is no
//    clear to read); a prompt reads as it is.
//  - 2.1.3-beta.17 C9 (aicc_planning#420): with Codex's warning count showing
//    (C7's recorded rows: alone under the footer once the composer holds
//    something, at the right of the hint row at rest), the placeholder reads
//    as without it, and past it the count alone is left out, as C7's readers
//    take it under the composer Codex really shows; a row that is not
//    Codex's count is not, and the count alone under an empty composer (not
//    recorded) still reads as no ready screen.
//
// 2.1.3-beta.22 (ADR-032, aicc_planning#459): codexDraftIsImagePlaceholder,
// read only by the C6 path rule that was deleted with the path route, went
// with it, and so did its cases.
//
// 2.1.3-beta.23 (aicc_planning#462): codexScreenPastPlaceholder's `typed`
// flag and its one case (an empty composer read as it is once the sentence
// was written), which served only that rule's take-back, went too, and so did
// their cases. Its third argument is the session's models, as the caller
// passes them; with them given, an emptied composer is still no reading. For
// the clipboard rule nothing differs on an emptied composer or on any
// recorded screen. On one screen not recorded (the picture gone, the composer
// row the glyph alone, the whole sentence on the row under it) the old case
// let Enter through without the placeholder, and no longer can: pinned here
// as no reading, and at the rule in tests/unit/main/codex-clipboard-paste.test.ts.
//
// Red on beta: no src/shared/codex-image-screen.ts. Mutants this must catch:
// the placeholder read anywhere on the screen (the transcript's); the screen
// past the placeholder read as empty with the placeholder gone (the `typed`
// case put back in its old third position included: the models given third
// land in it; put back in another position, the rule's case catches it);
// C9: the count alone kept past the placeholder; any last row with a warning
// sign left out (not C7's anchored count); the count alone left out under an
// empty composer.
//
// CODEX177 (2.1.3-beta.37), the last block: the composer row's stale cells
// (ScreenLine.staleCells: the cell after an emoji that xterm.js draws one
// cell wide, which Codex never writes) are left out before the placeholder
// is cut, so the cut row reads as Codex drew it. Red first: marked it.fails
// in the commit before the fix (on 35ccde5b6 no reader knew the cells).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  codexImagePlaceholderShown, codexScreenPastPlaceholder,
} from '../../../src/shared/codex-image-screen'
import { readCodexScreen, codexTextTyped, codexComposerDraft, codexScreenLessCountAlone, codexFooterModels, type ScreenLine } from '../../../src/shared/codex-screen'

const FIX = resolve(__dirname, '..', '..', '..', 'helper', 'fixtures', 'screens')
const lastScreen = (name: string): ScreenLine[] => {
  const rec = JSON.parse(readFileSync(resolve(FIX, `${name}.rows.json`), 'utf8')) as { screens: Array<{ lines: ScreenLine[] }> }
  return rec.screens[rec.screens.length - 1].lines
}
const P = String.fromCharCode(0x203a)
const READY = lastScreen('codex-windows-bundled-ready')
const WARNING = lastScreen('codex-macos-warning-hint')
const SENTENCE = 'I just snapped a region of my screen - please view it.'
const row = (text: string, dimFrom = text.length): ScreenLine => ({ text, typed: text.slice(0, dimFrom), inverse: '', width: 120, end: text.length })
/** READY with its composer row replaced (and its hint row, which Codex draws only under an empty composer, blanked). */
const withComposer = (text: string): ScreenLine[] => READY.map((l) => (l.text.startsWith(P) ? row(text) : l.text === '  ? for shortcuts' ? row('') : l))
const PLACEHOLDER = withComposer(`${P} [Image #1]`)
const WITH_SENTENCE = withComposer(`${P} [Image #1]  ${SENTENCE}`)
const SPINNER = `${String.fromCharCode(0x280b)} work`

describe('the recorded screens hold what these tests assume', () => {
  it('READY reads ready and empty; WARNING shows the count under the footer', () => {
    expect(readCodexScreen(READY)).toEqual({ screen: 'ready', text: '' })
    expect(WARNING.some((l) => l.text.includes(`${String.fromCharCode(0x26a0)} 1 warning`))).toBe(true)
  })
})

describe('codexImagePlaceholderShown', () => {
  it('the placeholder alone in a ready composer', () => {
    expect(codexImagePlaceholderShown(PLACEHOLDER)).toBe('[Image #1]')
    expect(codexImagePlaceholderShown(withComposer(`${P} [Image #12]`))).toBe('[Image #12]')
  })

  it('not with words after it, an empty composer, a turn running, a prompt up, or nothing to read', () => {
    expect(codexImagePlaceholderShown(WITH_SENTENCE)).toBeNull()
    expect(codexImagePlaceholderShown(READY)).toBeNull()
    expect(codexImagePlaceholderShown(PLACEHOLDER, null, SPINNER)).toBeNull()
    expect(codexImagePlaceholderShown([row('  Do you trust the contents of this directory?'), ...PLACEHOLDER])).toBeNull()
    expect(codexImagePlaceholderShown(null)).toBeNull()
  })

  it('a placeholder in the transcript above an empty composer is not the composer\'s', () => {
    const i = READY.findIndex((l) => l.text.startsWith(P))
    const transcript = [...READY.slice(0, i), row(`${P} [Image #1]  an earlier turn`), row('• ok'), ...READY.slice(i)]
    expect(codexImagePlaceholderShown(transcript)).toBeNull()
  })
})

describe('codexScreenPastPlaceholder', () => {
  it('the composer holding only the placeholder reads ready and empty', () => {
    const past = codexScreenPastPlaceholder(PLACEHOLDER, '[Image #1]')
    expect(readCodexScreen(past)).toEqual({ screen: 'ready', text: '' })
    expect(codexComposerDraft(past)).toBe('')
  })

  it('the sentence after the placeholder reads as the whole text, as the submit primitive confirms it', () => {
    const past = codexScreenPastPlaceholder(WITH_SENTENCE, '[Image #1]')
    expect(codexTextTyped(past, ` ${SENTENCE}`)).toBe(true)
    expect(codexTextTyped(past, `${SENTENCE} and more`)).toBe(false)
    // The unread screen: the placeholder is part of the text.
    expect(codexTextTyped(WITH_SENTENCE, SENTENCE)).toBe(false)
  })

  it('cuts the placeholder from the row\'s typed reading at the same cells (a dim placeholder too)', () => {
    const dim = withComposer(`${P} [Image #1]`).map((l) => (l.text.startsWith(P) ? row(l.text, 1) : l))
    const past = codexScreenPastPlaceholder(dim, '[Image #1]')!
    expect(past.find((l) => l.text.startsWith(P))!.text.trim()).toBe(P)
    expect(readCodexScreen(past)).toEqual({ screen: 'ready', text: '' })
  })

  it('no reading while the placeholder is gone (the composer emptied too), or the composer holds something before it', () => {
    expect(codexScreenPastPlaceholder(READY, '[Image #1]')).toBeNull()
    expect(codexScreenPastPlaceholder(withComposer(`${P} hello [Image #1]`), '[Image #1]')).toBeNull()
    expect(codexScreenPastPlaceholder(withComposer(`${P} ${SENTENCE}`), '[Image #1]')).toBeNull()
  })

  it('the session\'s models go third, as the caller passes them: the placeholder is still cut, and an emptied composer is still no reading (nothing is taken back, so there is no clear to read)', () => {
    const models = codexFooterModels(['p19-probe'], { unlisted: false })
    expect(readCodexScreen(codexScreenPastPlaceholder(PLACEHOLDER, '[Image #1]', models), models)).toEqual({ screen: 'ready', text: '' })
    expect(codexScreenPastPlaceholder(READY, '[Image #1]', models)).toBeNull()
  })

  it('the picture gone, the composer row the glyph alone and the whole sentence on the row under it (not recorded): no reading with the session\'s models, so the sentence is never confirmed', () => {
    const models = codexFooterModels(['p19-probe'], { unlisted: false })
    const i = READY.findIndex((l) => l.text.startsWith(P))
    const under = withComposer(`${P} `).map((l, k) => (k === i + 1 ? row(`  ${SENTENCE}`) : l))
    // The screen as it is would confirm it: the reader joins the empty composer row and the row under it.
    expect(codexTextTyped(under, ` ${SENTENCE}`, models)).toBe(true)
    expect(codexScreenPastPlaceholder(under, '[Image #1]', models)).toBeNull()
  })

  it('a prompt reads as it is; nothing to read gives no reading', () => {
    const prompt = [row('  Do you trust the contents of this directory?'), ...PLACEHOLDER]
    expect(codexScreenPastPlaceholder(prompt, '[Image #1]')).toBe(prompt)
    expect(codexScreenPastPlaceholder(null, '[Image #1]')).toBeNull()
  })
})

// C9 (aicc_planning#420): C7's recorded rows with Codex's warning count.
// DRAFT_COUNT: C7's hold, Codex 0.157.1 on the Windows test machine, bundled
// ConPTY: a draft over the count alone under the footer, one cell from the
// right edge; its composer row replaced here by the placeholder rows C6's
// reading recorded. WARNING (above): P19's macOS screen, the count at the
// right of the hint row at rest. Not recorded: "[Image #1]" over the count;
// Codex keeps the count alone under any composer that holds something (C7).
const DRAFT_COUNT = lastScreen('codex-windows-bundled-warning-draft')
const countComposer = (text: string, dimFrom?: number): ScreenLine[] => DRAFT_COUNT.map((l) => (l.text.startsWith(P) ? row(text, dimFrom) : l))
const PLACEHOLDER_COUNT = countComposer(`${P} [Image #1]`)
const SENT_COUNT = countComposer(`${P} [Image #1]  ${SENTENCE}`)
const COUNT_AT = DRAFT_COUNT.map((l) => l.text.trim() !== '').lastIndexOf(true)
/** PLACEHOLDER_COUNT with its count row replaced. */
const placeholderOver = (last: ScreenLine): ScreenLine[] => PLACEHOLDER_COUNT.map((l, i) => (i === COUNT_AT ? last : l))
const WARN_TEXT = `${String.fromCharCode(0x26a0)} 1 warning ${String.fromCharCode(0xb7)} f2 to view`

describe('C9: with Codex\'s warning count showing', () => {
  it('the recorded rows are as this assumes: the count alone, one cell from the right edge', () => {
    expect(DRAFT_COUNT[COUNT_AT]).toMatchObject({ width: 120, end: 119 })
    expect(DRAFT_COUNT[COUNT_AT].text.trim()).toBe(WARN_TEXT)
    expect(PLACEHOLDER_COUNT.filter((l) => l.text.startsWith(P)).map((l) => l.text)).toEqual([`${P} [Image #1]`])
  })

  it('the placeholder over the count alone reads as the placeholder, and past it ready and empty', () => {
    expect(codexImagePlaceholderShown(PLACEHOLDER_COUNT, null, 'work')).toBe('[Image #1]')
    const past = codexScreenPastPlaceholder(PLACEHOLDER_COUNT, '[Image #1]')
    expect(readCodexScreen(past, null, { title: 'work' })).toEqual({ screen: 'ready', text: '' })
    expect(codexComposerDraft(past)).toBe('')
    // The rows above the composer are left as they are; only the count alone goes.
    expect(past!.filter((l) => l.text.trim() !== '').length).toBe(PLACEHOLDER_COUNT.filter((l) => l.text.trim() !== '').length - 1)
  })

  it('the sentence after it, over the count alone: confirmed as the whole text', () => {
    const past = codexScreenPastPlaceholder(SENT_COUNT, '[Image #1]')
    expect(codexTextTyped(past, ` ${SENTENCE}`, null, 'work')).toBe(true)
    expect(codexTextTyped(past, `${SENTENCE} and more`, null, 'work')).toBe(false)
    // A turn running (the title's spinner): never confirmed.
    expect(codexTextTyped(past, ` ${SENTENCE}`, null, SPINNER)).toBe(false)
  })

  it('the hint row with the count under the placeholder, should Codex keep it: read past it, ready and empty', () => {
    const hinted = WARNING.map((l) => (l.text.startsWith(P) ? row(`${P} [Image #1]`) : l))
    expect(codexImagePlaceholderShown(hinted)).toBe('[Image #1]')
    expect(readCodexScreen(codexScreenPastPlaceholder(hinted, '[Image #1]'))).toEqual({ screen: 'ready', text: '' })
  })

  it('a row under the placeholder that is not Codex\'s count stays, so past it no ready screen', () => {
    const count = DRAFT_COUNT[COUNT_AT]
    for (const [what, last] of Object.entries({
      'another key': { ...count, text: count.text.replace('f2 to view', 'f3 to view'), typed: count.typed.replace('f2 to view', 'f3 to view') },
      'not at the right edge': { ...count, text: count.text.slice(1), typed: count.typed.slice(1), end: 118 },
      'words about a warning': row(`  ${String.fromCharCode(0x26a0)} 2 warnings in the build log`),
    })) {
      const past = codexScreenPastPlaceholder(placeholderOver(last), '[Image #1]')
      expect(readCodexScreen(past).screen, what).not.toBe('ready')
    }
  })

  it('the placeholder gone before the sentence, over the count: no reading', () => {
    expect(codexScreenPastPlaceholder(countComposer(`${P} Ask Codex to do anything`, 1), '[Image #1]')).toBeNull()
  })

  it('codexScreenLessCountAlone: the count alone under a composer that holds something goes, as C7\'s readers take it; under an empty one (not recorded) it stays', () => {
    const less = codexScreenLessCountAlone(DRAFT_COUNT)
    expect(less).not.toBe(DRAFT_COUNT)
    expect(less[COUNT_AT]).toMatchObject({ text: '', typed: '' })
    expect(less.filter((_, i) => i !== COUNT_AT)).toEqual(DRAFT_COUNT.filter((_, i) => i !== COUNT_AT))
    const empty = countComposer(`${P} Ask Codex to do anything`, 1)
    expect(codexScreenLessCountAlone(empty)).toBe(empty)
    expect(readCodexScreen(codexScreenLessCountAlone(empty)).screen).toBe('unrecognised')
    // The hint row with the count is no count alone: it stays.
    expect(codexScreenLessCountAlone(WARNING)).toBe(WARNING)
  })
})

// C6's reading on P11's stand-in (Codex 0.157.1, GPT-5.5, the Windows test
// machine, bundled ConPTY, 120 by 40, 2026-11-24): the screens as recorded
// (readXtermScreen's rows; the blank rows, and the Tip row Codex drew above
// the cleared composer, left out; the blank rows put back here), after the
// path's paste, after the sentence typed after it, and after Ctrl+U.
const H = String.fromCharCode(0x2500)
const V = String.fromCharCode(0x2502)
const ELL = String.fromCharCode(0x2026)
const DOT = String.fromCharCode(0xb7)
const EM = String.fromCharCode(0x2014)
const recorded = (rows: Array<[number, string, string?]>): ScreenLine[] => {
  const out: ScreenLine[] = Array.from({ length: 40 }, () => ({ text: '', typed: '', inverse: '', width: 120, end: 0 }))
  for (const [i, text, typed] of rows) out[i] = { text, typed: typed ?? text, inverse: '', width: 120, end: text.length }
  return out
}
const BANNER = (run: string): Array<[number, string, string?]> => [
  [0, `${String.fromCharCode(0x256d)}${H.repeat(53)}${String.fromCharCode(0x256e)}`, ''],
  [1, `${V} >_ OpenAI Codex (v0.157.1)                          ${V}`, '     OpenAI Codex'],
  [2, `${V}${' '.repeat(53)}${V}`, ''],
  [3, `${V} model:     GPT-5.5   /model to change               ${V}`, '             GPT-5.5   /model'],
  [4, `${V} directory: ~\\AppData\\Local\\Temp\\${ELL}\\${run}\\work ${V}`, `             ~\\AppData\\Local\\Temp\\${ELL}\\${run}\\work`],
  [5, `${String.fromCharCode(0x2570)}${H.repeat(53)}${String.fromCharCode(0x256f)}`, ''],
]
const FOOTER = (run: string): [number, string] => [38, `  GPT-5.5 default ${DOT} ~\\AppData\\Local\\Temp\\p11-naQ3IN\\${run}\\work`]
const REC_SENTENCE = `p11 probe codex-send-1: I just snapped a region of my screen ${EM} please view it.`
const REC_PLACEHOLDER = recorded([...BANNER('codex-send-1'), [36, `${P} [Image #1]`], FOOTER('codex-send-1')])
const REC_SENT = recorded([...BANNER('codex-send-1'), [36, `${P} [Image #1]  ${REC_SENTENCE}`], FOOTER('codex-send-1')])
const REC_CLEARED = recorded([...BANNER('codex-undo-1'), [36, `${P} Ask Codex to do anything`, P], FOOTER('codex-undo-1'), [39, '  ? for shortcuts']])

describe('on the screens C6\'s reading recorded from Codex 0.157.1', () => {
  it('after the paste: the composer reads ready but not empty, so the submit primitive alone would never type the sentence', () => {
    expect(readCodexScreen(REC_PLACEHOLDER, null, { title: 'work' })).toEqual({ screen: 'ready', text: '[Image #1]' })
    expect(codexImagePlaceholderShown(REC_PLACEHOLDER, null, 'work')).toBe('[Image #1]')
    expect(readCodexScreen(codexScreenPastPlaceholder(REC_PLACEHOLDER, '[Image #1]'), null, { title: 'work' })).toEqual({ screen: 'ready', text: '' })
  })

  it('after the sentence: read past the placeholder, the sentence as typed (a space first) is the whole text', () => {
    expect(codexImagePlaceholderShown(REC_SENT, null, 'work')).toBeNull()
    expect(codexTextTyped(codexScreenPastPlaceholder(REC_SENT, '[Image #1]'), ` ${REC_SENTENCE}`, null, 'work')).toBe(true)
  })

  it('after Ctrl+U (recorded for the deleted path rule): ready and empty as Codex shows it, and past the placeholder no reading, with the session\'s models or without', () => {
    expect(readCodexScreen(REC_CLEARED, null, { title: 'work' })).toEqual({ screen: 'ready', text: '' })
    expect(codexScreenPastPlaceholder(REC_CLEARED, '[Image #1]')).toBeNull()
    expect(codexScreenPastPlaceholder(REC_CLEARED, '[Image #1]', codexFooterModels(['gpt-5.5'], { unlisted: false }))).toBeNull()
  })
})

describe('CODEX177: a stale cell after an emoji in the sentence after the placeholder', () => {
  it('is left out before the placeholder is cut, so the sentence reads as typed', () => {
    const party = String.fromCodePoint(0x1f389)
    const drawn = `${P} [Image #1]  ${party}x see this`
    const at = drawn.indexOf(party) + party.length
    const screen = withComposer(drawn).map((l) => (l.text.startsWith(P) ? Object.assign(row(drawn), { staleCells: [[at, at + 1] as [number, number]] }) : l))
    const past = codexScreenPastPlaceholder(screen, '[Image #1]')
    expect(codexTextTyped(past, ` ${party} see this`)).toBe(true)
    expect(codexTextTyped(past, ` ${party}x see this`)).toBe(false)
  })
})
