// P3.8 round 1 and on: what Codex's screen says, by the readers main types by
// and the window reads by (src/shared/codex-screen.ts), over the recorded
// screens (codex-composer-screens.ts), and the note a Plan mode launch shows
// when main could not type /plan. Since 2.1.3-beta.42 (#853) the window types
// nothing into Codex: the cases of its own typing went with it, and main's
// tests hold what they held (tests/unit/main/codex-composer-submit.test.ts,
// codex-composer-turn.test.ts, codex-composer-first-command.test.ts).
//
// Ready (the VM probe of 0.153.4 and 0.155.1): the screen's last line is the
// footer "<model> <effort> . <folder>" and the line above it (blank lines
// aside) is the composer. The placeholder is drawn before the folder-trust
// prompt, so it is not a marker; Codex's own pickers and the trust prompt
// have no footer. A turn running is "busy".
import { describe, it, expect } from 'vitest'
import { planModeNote } from '../../../src/renderer/providers/codex/composer'
import * as S from './codex-composer-screens'
import { codexComposerState, codexPlanModeOnScreen } from './codex-screen-readings'
import { readCodexScreen, codexFooterModels, codexModelLine,
  CODEX_REASONING_LEVEL_RE, CODEX_MODEL_LINE_MIN_VERSION, type CodexFooterModels, type ScreenLine, codexFooterReading } from '../../../src/shared/codex-screen'

/** CXF38: the stricter check's models: only these names pass. */
const strict = (names: readonly string[]): CodexFooterModels => codexFooterModels(names, { unlisted: false })

describe('codexComposerState', () => {
  it('is ready on the recorded ready screens, and the composer is empty', () => {
    for (const [name, screen] of Object.entries({ READY: S.READY, READY_ULTRA: S.READY_ULTRA, READY_PLAN: S.READY_PLAN, READY_RESUMED: S.READY_RESUMED })) {
      expect(codexComposerState(screen), name).toBe('ready')
      expect(readCodexScreen(screen).text, name).toBe('')
    }
  })

  it('is not ready while the model loads, at the trust prompt, or in Codex\'s own pickers', () => {
    for (const [name, screen] of Object.entries({ LOADING: S.LOADING, TRUST: S.TRUST, MODEL_PICKER: S.MODEL_PICKER, REASONING_PICKER: S.REASONING_PICKER })) {
      expect(codexComposerState(screen), name).toBe('not-ready')
    }
    // A command typed, its popup in the footer's place: the box holds it, so it is no empty prompt.
    expect(readCodexScreen(S.TYPED_PLAN).text).toBe('/plan')
    expect(codexComposerState([])).toBe('not-ready')
  })

  it('is busy while a turn runs', () => {
    expect(codexComposerState(S.WORKING_NOW)).toBe('busy')
  })

  it('a blocking prompt anywhere on the screen wins over a composer and footer still drawn below it', () => {
    for (const text of [
      '  Do you trust the contents of this directory? Working with untrusted contents comes with higher risk.',
      '  Press enter to continue',
      '  Press enter to confirm or esc to go back',
    ]) {
      expect(codexComposerState([S.plain(text), ...S.READY]), text).toBe('not-ready')
    }
  })

  it('a footer-like last line with no composer row above it is not ready (another view, or transcript text)', () => {
    const noComposer = S.READY.map((l) => (l.text.includes('Ask Codex to do anything') ? S.plain('  the transcript, not the prompt') : l))
    expect(noComposer).not.toEqual(S.READY)
    expect(codexComposerState(noComposer)).toBe('not-ready')
  })

  it('reads what the user typed, never the dim placeholder', () => {
    expect(codexComposerState(S.USER_TYPING)).toBe('ready')
    expect(readCodexScreen(S.USER_TYPING).text).toBe('half a question')
    expect(readCodexScreen(S.TYPED_PLAN).text).toBe('/plan')
  })
})

// P3.8 round 2 (FT, WW): the footer is anchored (a level of Codex's, or
// "default", after the model; the model one of the session's when known), so
// Codex's own hint lines never read as a ready prompt; only Codex's two dim
// placeholders read as an empty composer; its approval requests block.
describe('the ready marker is anchored (round 2)', () => {
  const GLYPH = String.fromCharCode(0x203a)
  const DOT = String.fromCharCode(0xb7)
  const withRow = (row: ScreenLine, under: string): ScreenLine[] => [...S.READY.slice(0, 10), row, S.plain(''), S.plain(under)]
  const emptyRow = { text: `${GLYPH} Ask Codex to do anything`, typed: GLYPH }

  it("Codex's own hint lines under a prompt-glyph row are not a footer, and no reason not to type (#880)", () => {
    for (const hint of [`  enter select ${DOT} esc back`, `  enter insert ${DOT} esc close ${DOT} tab switch search modes`,
      `  left/right group ${DOT} e edit shortcut ${DOT} c custom`, `  MCP servers ${DOT} 2 enabled`, `  Git ${DOT} main`, `  dismiss ${DOT} type to continue`]) {
      // A numbered row with no footer under it holds text: never read as an empty prompt.
      expect(readCodexScreen(withRow(S.plain(`${GLYPH} 4. Extra high        Extra high reasoning depth`), hint)).text, hint).not.toBe('')
      expect(codexFooterReading(withRow(emptyRow, hint)), hint).toBeNull()
    }
  })

  it('a footer naming "default" for the effort is one (a model whose own level applies)', () => {
    expect(codexComposerState(withRow(emptyRow, `  gpt-5.2 default ${DOT} C:\\p`))).toBe('ready')
  })

  it("with the session's models known, the footer must name one of them", () => {
    expect(codexComposerState(S.READY, strict(['gpt-6-astra', 'gpt-5.5']))).toBe('ready')
    expect(codexFooterReading(S.READY, strict(['gpt-5.5']))).toBeNull()
    expect(codexComposerState(S.READY, strict(['gpt-5.5']))).toBe('ready')
    // A model's dot is a dot, not any character.
    expect(codexFooterReading(withRow(emptyRow, `  gpt-5x5 high ${DOT} C:/p`), strict(['gpt-5.5']))).toBeNull()
    expect(codexComposerState(withRow(emptyRow, `  gpt-5.5 high ${DOT} C:/p`), strict(['gpt-5.5']))).toBe('ready')
  })

  it("only Codex's two dim placeholders read as empty: a dim paste marker is content", () => {
    expect(readCodexScreen(withRow({ text: `${GLYPH} Ask a follow-up question`, typed: GLYPH }, `  gpt-5.5 high ${DOT} C:\\p`)).text).toBe('')
    const paste = withRow({ text: `${GLYPH} [Pasted Content 1843 chars]`, typed: GLYPH }, `  gpt-5.5 high ${DOT} C:\\p`)
    expect(readCodexScreen(paste).text).toBe('[Pasted Content 1843 chars]')
  })

  it("Codex's approval requests block, wherever they are drawn", () => {
    for (const text of ['  Would you like to run the following command?', '  Would you like to make the following edits?',
      '  Would you like to grant these permissions?', '  Do you want to approve network access to "example.com"?',
      '  Would you like to send input to the existing terminal?', '  codex needs your approval.']) {
      expect(codexComposerState([...S.READY.slice(0, 10), S.plain(text), ...S.READY.slice(10)]), text).toBe('not-ready')
    }
  })

  it('#880: a footer wrapped by a narrow window, or a row under it, is a footer', () => {
    const wrapped = [...S.READY.slice(0, 10), emptyRow, S.plain(''), S.plain(`  gpt-6-astra low ${DOT} C:\\Users\\alex\\projects\\a-very-long`), S.plain('  -folder-name')]
    expect(readCodexScreen(wrapped)).toEqual({ screen: 'ready', text: '' })
    expect(readCodexScreen(S.LOADING).screen).toBe('starting')
  })

  it("reads Codex's Plan mode from the footer, and nothing when no footer shows", () => {
    expect(codexPlanModeOnScreen(S.READY_PLAN)).toBe(true)
    expect(codexPlanModeOnScreen(S.READY)).toBe(false)
    expect(codexPlanModeOnScreen(S.TYPED_PLAN)).toBeNull()
    expect(codexPlanModeOnScreen(null)).toBeNull()
  })

  // Round 3 (T19): only the footer row under the composer counts, and only its
  // right-aligned segment after the folder.
  it('a folder named "Plan mode", or a footer-shaped line drawn under a prompt, never reads as Plan mode', () => {
    expect(codexPlanModeOnScreen(withRow(emptyRow, `  gpt-6-astra low ${DOT} C:/dev/Plan mode`))).toBe(false)
    expect(codexPlanModeOnScreen(withRow(emptyRow, `  gpt-6-astra low ${DOT} C:/dev/x Plan mode (shift+tab to cycle)`))).toBe(false)
    const underPrompt = [...S.READY.slice(0, 10), S.plain('  Would you like to run the following command?'), S.plain(`${GLYPH} 1. Yes`),
      S.plain(`  gpt-6-astra low ${DOT} C:/p                                        Plan mode (shift+tab to cycle)`)]
    expect(codexPlanModeOnScreen(underPrompt)).toBeNull()
    const historyLine = [...S.READY.slice(0, 10), S.plain(`  gpt-6-astra low ${DOT} C:/p                                        Plan mode`), ...S.READY.slice(10)]
    expect(codexPlanModeOnScreen(historyLine)).toBe(false)
    const turnRunning = [...S.READY.slice(0, 10), S.plain('  Working (2s, esc to interrupt)'), emptyRow, S.plain(''),
      S.plain(`  gpt-6-astra medium ${DOT} C:/p ${DOT} renaming...                               Plan mode`)]
    expect(codexPlanModeOnScreen(turnRunning)).toBe(true)
  })

  // Round 4 (E4): Codex's right segment ends two cells from the right edge
  // (the raw footer bytes: the segment, then two spaces), so a folder whose
  // name ends in spaces and "Plan mode" does not read as it.
  it('reads Plan mode only from a segment ending two cells from the right edge', () => {
    const W = 120
    const at = (text: string, end: number): ScreenLine => ({ text, typed: text, width: W, end })
    const label = 'Plan mode (shift+tab to cycle)'
    const real = `  gpt-6-astra low ${DOT} C:/p`.padEnd(W - 2 - label.length) + label
    expect(codexPlanModeOnScreen([...S.READY.slice(0, 10), emptyRow, S.plain(''), at(real, W - 2)])).toBe(true)
    const spoof = `  gpt-6-astra low ${DOT} C:/a   Plan mode`
    expect(codexPlanModeOnScreen([...S.READY.slice(0, 10), emptyRow, S.plain(''), at(spoof, spoof.length)])).toBe(false)
  })

  it("with the session's models known, a footer naming another model reads nothing", () => {
    expect(codexPlanModeOnScreen(S.READY_PLAN, strict(['gpt-6-astra']))).toBe(true)
    expect(codexPlanModeOnScreen(S.READY_PLAN, strict(['gpt-5.5']))).toBeNull()
  })
})

// P3.8 round 3 (V1): 0.153.4 boots its MCP servers after drawing its prompt,
// with a status row reading like a turn. That is "still starting": not busy,
// and not the user's doing.
describe('Codex still starting (round 3, V1)', () => {
  it('the MCP boot row reads as still starting', () => {
    expect(readCodexScreen(S.BOOTING_153).screen).toBe('starting')
    expect(codexComposerState(S.BOOTING_153)).toBe('not-ready')
    expect(codexComposerState(S.READY_153)).toBe('ready')
  })

  it('a "Booting MCP server" line printed in the transcript never hides a running turn', () => {
    const BULLET = String.fromCharCode(0x2022)
    const DOT = String.fromCharCode(0xb7)
    const GLYPH = String.fromCharCode(0x203a)
    const printed = [...S.READY.slice(0, 10), S.plain(`Booting MCP server: conductor (0s ${BULLET} esc to interrupt)`), S.plain(`${GLYPH} hello`),
      S.plain('  Working (2s, esc to interrupt)'), { text: `${GLYPH} Ask Codex to do anything`, typed: GLYPH }, S.plain(''), S.plain(`  gpt-6-astra low ${DOT} C:/p`)]
    expect(readCodexScreen(printed).screen).toBe('busy')
  })
})

// The note above a Plan mode launch's terminal, when main could not type /plan (pty:planModeNote).
describe('the Plan mode note', () => {
  it('the note says Plan mode is not on, that the session is read-only, and how to go on', () => {
    for (const why of ['timeout', 'interrupted', 'blocked', 'unreadable', 'starting', 'not-sent'] as const) {
      const note = planModeNote(why)
      expect(note).toMatch(/Plan mode is not on/)
      expect(note).toMatch(/read-only/)
      expect(note).toMatch(/\/plan/)
      expect(note).toMatch(/\/permissions/)
    }
    expect(planModeNote('timeout')).not.toBe(planModeNote('interrupted'))
  })
})

// 2.1.3-beta.38 (lane PICKM38, test E): the /model line the strip's Model and
// Effort menus type into a live Codex 0.164.0 or later. Every part is held to
// its charset and to what the menu drew; only the "=" form is written.
describe('the /model line a Model or Effort pick types (test E)', () => {
  const offered = { slugs: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-5.5'], levels: ['low', 'medium', 'high', 'xhigh'] }

  it('a model pick: the model alone, or with the record\'s level when the picked model runs it', () => {
    expect(codexModelLine('gpt-6.2-sol', null, offered)).toBe('/model gpt-6.2-sol')
    expect(codexModelLine('gpt-6.2-sol', 'high', offered)).toBe('/model gpt-6.2-sol --reasoning=high')
    expect(codexModelLine('gpt-6.2-sol', 'ultra', offered), 'a level the model does not run is left off').toBe('/model gpt-6.2-sol')
    expect(codexModelLine('gpt-6.2-sol', 'High', offered), 'a level outside the rule is left off').toBe('/model gpt-6.2-sol')
  })

  it('a level pick: "/model --reasoning=<level>", only for a level the running model runs', () => {
    expect(codexModelLine(null, 'xhigh', offered)).toBe('/model --reasoning=xhigh')
    expect(codexModelLine(null, 'ultra', offered)).toBeNull()
    expect(codexModelLine(null, null, offered)).toBeNull()
    expect(codexModelLine(null, '', offered)).toBeNull()
  })

  it('a slug that is not a row drawn, or not a model id, builds no line', () => {
    expect(codexModelLine('gpt-9', null, offered)).toBeNull()
    for (const bad of ['', '-gpt', 'gpt 6', 'gpt;rm', 'gpt\n', 'a'.repeat(65), '--reasoning=high']) {
      expect(codexModelLine(bad, null, { ...offered, slugs: [...offered.slugs, bad] }), JSON.stringify(bad)).toBeNull()
    }
  })

  it('a level outside the rule never reaches the line, even when the model lists it', () => {
    for (const bad of ['', 'High', '1low', 'low high', 'low=high', 'low"', "low'", 'low\n', '-low', 'a'.repeat(33), 'l\u00f6w']) {
      const lists = { ...offered, levels: [...offered.levels, bad] }
      expect(codexModelLine(null, bad, lists), JSON.stringify(bad)).toBeNull()
      expect(codexModelLine('gpt-5.5', bad, lists), JSON.stringify(bad)).toBe('/model gpt-5.5')
    }
    expect(CODEX_REASONING_LEVEL_RE.test('x_high-2')).toBe(true)
    expect(CODEX_REASONING_LEVEL_RE.test('a'.repeat(32))).toBe(true)
  })

  it('only the "=" form: no line holds "--reasoning " or a second "--"', () => {
    for (const slug of [...offered.slugs, null]) {
      for (const level of [...offered.levels, null]) {
        const line = codexModelLine(slug, level, offered)
        if (line === null) continue
        expect(line).not.toMatch(/--reasoning\s/)
        expect(line.split('--').length).toBeLessThanOrEqual(2)
        expect(line).toMatch(/^\/model( [A-Za-z0-9][A-Za-z0-9._:\/-]*)?( --reasoning=[a-z][a-z0-9_-]{0,31})?$/)
      }
    }
  })

  it('fuzz: 200 random slugs and levels, each listed as offered: every line built is one the rule allows, and none holds a space, a quote or a control character inside a part', () => {
    let seed = 0x5eed
    const rand = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 0x100000000 }
    const ALPHABET = 'abcXYZ019._:/-= \'"\n\t;$`|&\u00e9\u0000'
    const word = () => Array.from({ length: 1 + Math.floor(rand() * 12) }, () => ALPHABET[Math.floor(rand() * ALPHABET.length)]).join('')
    let built = 0
    for (let i = 0; i < 200; i++) {
      const slug = rand() < 0.2 ? null : word()
      const level = rand() < 0.2 ? null : word()
      const lists = { slugs: slug === null ? [] : [slug], levels: level === null ? [] : [level] }
      const line = codexModelLine(slug, level, lists)
      if (line === null) continue
      built++
      expect(line, JSON.stringify([slug, level])).toMatch(/^\/model( [A-Za-z0-9][A-Za-z0-9._:\/-]{0,63})?( --reasoning=[a-z][a-z0-9_-]{0,31})?$/)
      // A quote, a shell mark, a control character or a second "=" never gets in.
      expect(line).not.toMatch(/["'`;$|&\u0000-\u001f]|=.*=/)
    }
    expect(built, 'some random parts pass the rules').toBeGreaterThan(0)
  })

  it('names the first Codex that takes the line', () => {
    expect(CODEX_MODEL_LINE_MIN_VERSION).toBe('0.164.0')
  })
})
