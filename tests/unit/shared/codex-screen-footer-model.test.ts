// 2.1.3-beta.17 C8: the footer of Codex 0.157.1 names a
// model its own catalogue knows by the catalogue's display name, so a session
// on gpt-5.5 shows "GPT-5.5 medium . <folder>" while the app holds the model
// as "gpt-5.5". The renderer's Codex typing rule (Compact, the model pill,
// Plan mode, and until 2.1.3-beta.22 the line an Alt+V image fell back to)
// reads the footer against the session's models, and read them in one case
// only, so it typed nothing ("Codex is not at its prompt, so nothing was
// sent."). Main's readers pass no model list (any model id), so they read
// that footer already. (The image line's case went with the path route in
// 2.1.3-beta.22: ADR-032.)
//
// SCREEN is the test machine's, as beta.17's vm:C6 line recorded it on the
// published 2.1.3-beta.16 (the rows the app's own xterm showed, trailing
// spaces trimmed; its composer row's 20 placeholder cells dim, the record's
// count): Codex 0.157.1 on probe P11's stand-in model server, with no
// account, in a tab of 140 x 26, where Alt+V was refused 3 of 3. The stand-in
// answers no model list (helper/probes/p11-model-stand-in.cjs), so the
// display name is Codex's own. Rows the record does not print are blank.
// The screens with something typed are SCREEN with its composer row replaced.
//
// Not checked here:
//  - a display name that differs from its id by more than case and a space
//    for a hyphen (the last describe holds the release smoke's footer of
//    Codex 0.172.0 on GPT-6.1 Terra);
//  - a signed-in Codex (the record ran on the stand-in);
//  - the screen corpus (helper/fixtures/screens/): its recordings run on probe
//    P19's own model, which Codex shows as given, and the corpus reads them
//    with no model list, except Codex 0.172.0's on GPT-6.1 Terra, which
//    screen-corpus.test.ts case 6 reads with and without the model's id;
//  - each row's width, end and inverse cells (the record does not hold them).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { codexComposerState, codexPlanModeOnScreen } from '../renderer/codex-screen-readings'
import {
  readCodexScreen, codexComposerDraft, codexComposerRows, codexCommandTyped,
  codexTextTyped, codexFooterModels, codexFooterName,
  codexFooterReading, CODEX_FOOTER_NAME_MAX, type CodexFooterModels, type ScreenLine,
} from '../../../src/shared/codex-screen'
import { pasteShown } from '../../helpers/codex-paste-shown'
import { codexFooterShown, defaultCodexFooterDeps, type CodexFooterDeps } from '../../../src/renderer/providers/codex/composer'
import { submitToCodexComposer, type ComposerSubmitDeps } from '../../../src/main/providers/codex/composer-submit'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useRegistryStore } from '../../../src/renderer/stores/registryStore'

const H = '\u2500'
const DOT = '\u00b7'
const GLYPH = '\u203a'
const FOLDER = '~\\p2w\\projects\\codex-lab'
const FOOTER = `  GPT-5.5 medium ${DOT} ${FOLDER}`
/** The strip's Plan mode reading: its one footer read's, null with no footer. */
const codexPlanModeShown = (sessionId: string, deps: CodexFooterDeps): boolean | null => codexFooterShown(sessionId, deps)?.planMode ?? null

/** vm:C6's record of its ready screen (c-ready), by row number from 1. */
const RECORDED: Record<number, string> = {
  1: '\u256d' + H.repeat(63) + '\u256e',
  2: '\u2502 \u2728_\u200aUpdate available! 0.157.1 -> 0.171.0                       \u2502',
  3: '\u2502 See https://github.com/openai/codex for installation options. \u2502',
  4: '\u2502                                                               \u2502',
  5: '\u2502 See full release notes:                                       \u2502',
  6: '\u2502 https://github.com/openai/codex/releases/latest               \u2502',
  7: '\u2570' + H.repeat(63) + '\u256f',
  9: '\u256d' + H.repeat(46) + '\u256e',
  10: '\u2502 >_ OpenAI Codex (v0.157.1)                   \u2502',
  11: '\u2502                                              \u2502',
  12: '\u2502 model:     GPT-5.5 medium   /model to change \u2502',
  13: `\u2502 directory: ${FOLDER}          \u2502`,
  14: '\u2570' + H.repeat(46) + '\u256f',
  21: '                      Tip: When voice is available, use /voice to start or stop a voice conversation, or /voice settings to choose a voice.',
  23: `${GLYPH} Ask Codex to do anything`,
  25: FOOTER,
  26: '  ? for shortcuts',
}
const COMPOSER_ROW = 23
const plain = (text: string): ScreenLine => ({ text, typed: text })
const SCREEN: ScreenLine[] = Array.from({ length: 26 }, (_, k) => {
  const text = RECORDED[k + 1] ?? ''
  // The placeholder is drawn dim: only the glyph is typed.
  return k + 1 === COMPOSER_ROW ? { text, typed: GLYPH } : plain(text)
})

/** `base` (SCREEN by default) with `text` typed in its composer (not dim) and
 *  its footer as recorded under it; Codex draws no shortcuts hint under a
 *  typed text. */
const typedScreen = (text: string, base: ScreenLine[] = SCREEN): ScreenLine[] =>
  base.slice(0, 26 - 1).map((l, k) => (k + 1 === COMPOSER_ROW ? plain(`${GLYPH} ${text}`) : l))
/** SCREEN with its footer row replaced. */
const withFooter = (row: string): ScreenLine[] => SCREEN.map((l) => (l.text === FOOTER ? plain(row) : l))

/** CXF38: the stricter check's models (a screen another machine drew, once
 *  Codex there has reported a model): only these names pass. */
const strict = (names: readonly string[]): CodexFooterModels => codexFooterModels(names, { unlisted: false })
/** CXF38: a run on this computer's: these names, and any name in the
 *  any-model shape. */
const local = (names: readonly string[]): CodexFooterModels => codexFooterModels(names, { unlisted: true })

/** The session's models as the app holds them (lower case), alone and in a
 *  registry-like list. */
const OWN = strict(['gpt-5.5'])
const LISTED = strict(['gpt-6-astra', 'gpt-6-sol', 'gpt-5.5', 'gpt-5.2'])

/** #880: a row that is not Codex's footer is never read as one (the bar takes
 *  nothing from it), and it is no reason not to type. */
function notItsFooter(lines: ScreenLine[], models: CodexFooterModels | null | undefined, label: string): void {
  expect(codexFooterReading(lines, models), label).toBeNull()
  expect(codexComposerState(lines, models), label).toBe('ready')
}

describe('the footer names the session\'s model in capitals (Codex 0.157.1)', () => {
  it('the recorded screen reads ready and empty with the session\'s lower-case model', () => {
    expect(SCREEN.filter((l) => l.text !== '')).toHaveLength(17)
    for (const models of [OWN, LISTED]) {
      expect(readCodexScreen(SCREEN, models), models.listed.join()).toEqual({ screen: 'ready', text: '' })
      expect(codexComposerState(SCREEN, models), models.listed.join()).toBe('ready')
    }
    // Main's readers (no model list) read it as before.
    expect(readCodexScreen(SCREEN, null)).toEqual({ screen: 'ready', text: '' })
  })

  it('every reader of the footer reads it with the session\'s model', () => {
    expect(codexComposerDraft(SCREEN, OWN)).toBe('')
    expect(codexComposerRows(SCREEN, OWN)).toBe(1)
    expect(codexPlanModeOnScreen(SCREEN, OWN)).toBe(false)
    expect(codexCommandTyped(typedScreen('/compact'), '/compact', OWN)).toBe(true)
    expect(codexTextTyped(typedScreen('half a question'), 'half a question', OWN)).toBe(true)
    expect(codexComposerDraft(typedScreen('half a question'), OWN)).toBe('halfaquestion')
    expect(pasteShown(typedScreen('[Pasted Content 1843 chars]'), 1843, OWN)).toBe(true)
  })

  it('#880: a footer naming another model, in any case, is not read, and the composer over it is', () => {
    for (const row of [`  GPT-6-ASTRA medium ${DOT} ${FOLDER}`, `  gpt-6-astra medium ${DOT} ${FOLDER}`, `  GPT-5x5 medium ${DOT} ${FOLDER}`]) {
      notItsFooter(withFooter(row), OWN, row)
      expect(codexComposerDraft(withFooter(row), OWN), row).toBe('')
    }
  })

  it("Codex's own hint lines under the composer still never read as the footer", () => {
    for (const row of [`  enter select ${DOT} esc back`, `  MCP servers ${DOT} 2 enabled`, `  Git ${DOT} main`,
      // The warning count's text in vm:C7's hold recordings (Codex 0.157.1).
      `  \u26a0 1 warning ${DOT} f2 to view`]) {
      for (const models of [OWN, null]) notItsFooter(withFooter(row), models, `${row} ${String(models)}`)
    }
  })

  it('only the model is read in either case: a level is read as Codex draws it, in lower case', () => {
    const row = `  GPT-5.5 Medium ${DOT} ${FOLDER}`
    for (const models of [OWN, null]) notItsFooter(withFooter(row), models, String(models))
  })
})

/** Main's door over one screen: what it writes, the screen Codex then shows
 *  (the text in its composer; the screen it came from again after Enter), and
 *  a clock. `models`: main's own for the run (null on this computer, any
 *  model; a tab on another machine, its report once it has one). */
function harness(base: ScreenLine[] = SCREEN, models: CodexFooterModels | null = LISTED) {
  const writes: string[] = []
  let screen = base
  let t = 0
  const state = { title: 'codex-lab', live: true }
  const deps: ComposerSubmitDeps = {
    readScreen: () => screen,
    readTitle: () => state.title,
    size: () => ({ cols: 120, rows: 40 }),
    write: (d) => { writes.push(d); screen = d === '\r' ? base : typedScreen(d, base) },
    live: () => state.live,
    models,
    now: () => t,
    sleep: async (ms) => { t += Math.max(0, ms) },
  }
  const send = (command: string) => submitToCodexComposer(command, deps, { command: true, explain: true, readyWaitMs: 2_000 })
  return { writes, state, send }
}
/** What the window reads of the same screen (the strip's footer reading). */
const windowReads = (base: ScreenLine[] = SCREEN, models: CodexFooterModels | null = LISTED): CodexFooterDeps => ({ readScreen: () => base, footerModels: () => models })

describe("main types into it with the session's models, and the window reads it", () => {
  it('Compact and the model picker: the command, then its Enter', async () => {
    for (const command of ['/compact', '/model']) {
      const h = harness()
      expect(await h.send(command), command).toEqual({ delivered: true })
      expect(h.writes, command).toEqual([command, '\r'])
    }
  })

  it('Plan mode: /plan goes at the first ready screen, and the pill reads the footer', async () => {
    const h = harness()
    expect(codexPlanModeShown('s1', windowReads())).toBe(false)
    expect(await h.send('/plan')).toEqual({ delivered: true })
    expect(h.writes).toEqual(['/plan', '\r'])
  })
})

// The beta.17 release smoke (SM2), on the test machine: Codex 0.172.0, with
// GPT-6.1 Terra picked in Codex's own model picker, drew its footer as
// "GPT-6.1 Terra low . ~\p2w\projects\codex-lab": the display name holds a
// space where the id (gpt-6.1-terra, resources/codex-model-catalogue.json)
// has a hyphen. Codex was at rest with an empty prompt, and the app typed
// nothing: Compact and the model pill said "Codex is not at its prompt, so
// nothing was sent." (the renderer's rule, which reads the session's models),
// and a prompt button gave busy-timeout (main's readers, which read any model
// id, and an id held no space). TERRA is vm:C6's screen with that footer row,
// drawn with the two leading spaces Codex 0.157.1 draws (the smoke's note
// gives the row trimmed). The smoke did not record the other rows of the
// 0.172.0 screen. 2.1.3-beta.18 section 7.4 recorded it
// with probe P19's recorder into the screen corpus (the codex172 recordings,
// read by screen-corpus.test.ts case 6): Codex 0.172.0 draws the footer with
// the same two leading spaces, "GPT-6.1 Terra low", then the folder.
const TERRA_FOOTER = `  GPT-6.1 Terra low ${DOT} ${FOLDER}`
const TERRA = withFooter(TERRA_FOOTER)
/** The registry's Codex list, as sessionFooterModels hands it (ids). */
const WITH_TERRA = strict(['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-5.5'])

describe('a display name with a space where the id has a hyphen (Codex 0.172.0, GPT-6.1 Terra)', () => {
  it('reads ready and empty with the session\'s models, and with no list (main\'s readers)', () => {
    for (const models of [WITH_TERRA, strict(['gpt-6.1-terra']), null]) {
      expect(readCodexScreen(TERRA, models), String(models)).toEqual({ screen: 'ready', text: '' })
      expect(codexComposerState(TERRA, models), String(models)).toBe('ready')
    }
    expect(codexCommandTyped(typedScreen('/compact', TERRA), '/compact', WITH_TERRA)).toBe(true)
    expect(codexTextTyped(typedScreen('half a question', TERRA), 'half a question', null)).toBe(true)
  })

  it('a list without that model still reads the footer as another model\'s', () => {
    notItsFooter(TERRA, OWN, '')
    notItsFooter(TERRA, strict(['gpt-6.1-sol', 'gpt-6-astra']), '')
  })

  it('a hyphen of a listed id matches a hyphen or a space, nothing else', () => {
    for (const row of [`  GPT-6.1-Terra low ${DOT} ${FOLDER}`, `  gpt-6.1-terra low ${DOT} ${FOLDER}`, `  GPT 6.1 Terra low ${DOT} ${FOLDER}`]) {
      expect(codexComposerState(withFooter(row), strict(['gpt-6.1-terra'])), row).toBe('ready')
    }
    for (const row of [`  GPT-6.1_Terra low ${DOT} ${FOLDER}`, `  GPT-6.1Terra low ${DOT} ${FOLDER}`, `  GPT-6.1  Terra low ${DOT} ${FOLDER}`]) {
      notItsFooter(withFooter(row), strict(['gpt-6.1-terra']), row)
    }
  })

  it('with no list, a model of three words, or two words with no level after them, is still not the footer', () => {
    for (const row of [`  GPT 6.1 Terra low ${DOT} ${FOLDER}`, `  GPT-6.1 Terra ${DOT} ${FOLDER}`, `  GPT-6.1 Terra Low ${DOT} ${FOLDER}`]) {
      notItsFooter(withFooter(row), null, row)
    }
  })

  it('Compact and the model picker type into it: the command, then its Enter', async () => {
    for (const command of ['/compact', '/model']) {
      const h = harness(TERRA, WITH_TERRA)
      expect(await h.send(command), command).toEqual({ delivered: true })
      expect(h.writes, command).toEqual([command, '\r'])
    }
  })
})

// CXF38 (2.1.3-beta.38) step 1.2: the footer that is NOT Codex's, refused by
// its shape and its place, never by the model's name (which is public, and
// which anything able to draw the screen can copy). Green before the gate
// change and kept green after it: each with no list (any model, main's
// doors' rule for a run on this computer) and with a list (the stricter
// check a screen another machine drew is read by, once a model is reported).
describe('CXF38: a footer that is not Codex\'s is never read as one, by its shape and its place', () => {
  const W = `${DOT} ~/work`
  const NONE = null
  const STRICT = LISTED
  const BOTH = [NONE, STRICT] as const
  const notReady = (screen: ScreenLine[], label: string): void => {
    for (const models of BOTH) expect(codexComposerState(screen, models), `${label} ${String(models)}`).toBe('not-ready')
  }
  const noFooter = (screen: ScreenLine[], label: string): void => {
    for (const models of BOTH) notItsFooter(screen, models, `${label} ${String(models)}`)
  }

  it("Codex's own hint and warning rows in the footer's place", () => {
    for (const row of [`  enter select ${DOT} esc back`, `  MCP servers ${DOT} 2 enabled`, `  Git ${DOT} main`, `  \u26a0 1 warning ${DOT} f2 to view`]) noFooter(withFooter(row), row)
  })

  it('no level, or a level off Codex\'s list (in either case)', () => {
    for (const row of [`  GPT-5.5 ${W}`, `  GPT-5.5 turbo ${W}`, `  GPT-5.5 Xhigh ${W}`, `  GPT-5.5 xhigh2 ${W}`, `  GPT-5.5  xhigh ${W}`]) noFooter(withFooter(row), row)
  })

  it('a footer row that is not under the composer is not read', () => {
    const at = (k: number): number => SCREEN.findIndex((l) => l.text === RECORDED[k])
    const composer = at(COMPOSER_ROW)
    const footer = at(25)
    // Above the composer, with no footer under it.
    const above = SCREEN.map((l, k) => (k === composer - 1 ? plain(FOOTER) : k === footer ? plain('') : l))
    notReady(above, 'above')
    // In the history, with no footer under the composer.
    const history = SCREEN.map((l, k) => (k === 15 ? plain(FOOTER) : k === footer ? plain('') : l))
    noFooter(history, 'history')
    // Two rows down: the row between is the draft's second row, so the prompt
    // is not empty and the footer under it is Codex's.
    const twoDown = SCREEN.map((l, k) => (k === composer + 1 ? plain('  some row') : l))
    for (const models of BOTH) {
      expect(readCodexScreen(twoDown, models).text, String(models)).toBe('some row')
      expect(codexFooterReading(twoDown, models)?.level, String(models)).toBe('medium')
    }
    // A row after the footer is not looked at (#880).
    const after = SCREEN.map((l, k) => (k === footer + 1 ? plain('  echo hello') : l))
    for (const models of BOTH) expect(codexFooterReading(after, models)?.level, String(models)).toBe('medium')
  })

  it('the footer\'s shape with no composer row above it', () => {
    const noComposer = SCREEN.map((l, k) => (k + 1 === COMPOSER_ROW ? plain('  just a line') : l))
    notReady(noComposer, 'no composer')
  })

  it('a model of three words on no list', () => {
    noFooter(withFooter(`  Big New Model xhigh ${W}`), 'three words')
  })

  it('a model with a character outside the model charset', () => {
    const names = ['GPT\u0007x', 'GPT\u001b[0m', 'GPT\u202ex', '/tmp/x', 'C:\\x', '"gpt"', "'gpt'", 'gpt;rm', 'gpt$(x)', 'gpt`x`', 'gpt|x', 'gpt&x', '~/x']
    for (const name of names) noFooter(withFooter(`  ${name} xhigh ${W}`), JSON.stringify(name))
  })

  it('a perfect footer under a blocking prompt, or with a turn running', () => {
    const blocking = SCREEN.map((l, k) => (k === 16 ? plain('  Do you trust the contents of this directory?') : l))
    notReady(blocking, 'blocking')
    const turn = SCREEN.map((l, k) => (k === COMPOSER_ROW - 2 ? plain('\u2022 Working (3s \u2022 esc to interrupt)') : l))
    for (const models of BOTH) expect(codexComposerState(turn, models), String(models)).toBe('busy')
  })

  it('a tab whose run has ended, or one whose title spins, has nothing typed', async () => {
    const ended = harness()
    ended.state.live = false
    expect((await ended.send('/compact')).delivered).toBe(false)
    expect(ended.writes).toEqual([])
    const spinning = harness()
    spinning.state.title = '\u280b codex-lab'
    expect((await spinning.send('/compact')).delivered).toBe(false)
    expect(spinning.writes).toEqual([])
  })

  it('with a list (a screen another machine drew, after its report), a name on no list', () => {
    for (const row of [`  GPT-6.3-Astra xhigh ${W}`, `  gpt-6.3-astra xhigh ${W}`, `  Q${'x'.repeat(70)} xhigh ${W}`]) {
      notItsFooter(withFooter(row), STRICT, row)
    }
  })
})

// CXF38 (2.1.3-beta.38) step 1.1, the owner's report of 14 Dec 2026: Codex
// 0.177.4 lists GPT-6.3-Astra, a model the app's own list does not have, and
// its footer names it as "GPT-6.3-Astra xhigh . <folder>" (or with a space,
// as GPT-6.1 Terra's display name has one). The app's own rule for a run on
// this computer (the registry's ids, the tab's reading and its config's)
// read that footer as no prompt, so Compact and the Model pill answered
// "Codex is not at its prompt, so nothing was sent." and Plan mode was not
// read. Through the app's own footer models (the session store and the
// registry store as the window holds them): a tab on this computer that has
// reported no model yet, in a build whose list predates the model (this lane
// adds its row; the registry here is the shipped one without it).
describe('CXF38: a footer naming a model the app has not heard of (GPT-6.3-Astra)', () => {
  const ASTRA_FOOTERS = [`  GPT-6.3-Astra xhigh ${DOT} ~/work`, `  GPT-6.3 Astra xhigh ${DOT} ~/work`]
  const SID = 'cxf38-astra'
  const appDeps = (base: ScreenLine[]): CodexFooterDeps => ({ readScreen: () => base, footerModels: defaultCodexFooterDeps.footerModels })
  let shipped = useRegistryStore.getState().registry
  beforeEach(() => {
    shipped = useRegistryStore.getState().registry
    useRegistryStore.setState({ registry: { ...shipped, models: shipped.models.filter((m) => m.id !== 'gpt-6.3-astra') } })
    useSessionStore.setState({ sessions: [{ id: SID, provider: 'codex', createdAt: 1000, sessionType: 'local' } as never] })
  })
  afterEach(() => { useSessionStore.setState({ sessions: [] }); useRegistryStore.setState({ registry: shipped }) })

  it('the registry the window holds has no row for it (the premise)', () => {
    const ids = (useRegistryStore.getState().registry.models ?? []).map((m) => m.id)
    expect(ids).toContain('gpt-6-astra')
    expect(ids).not.toContain('gpt-6.3-astra')
  })

  // Main's door on this computer reads with no list: any model in the shape.
  it('Compact types /compact and its Enter, the Model picker types /model', async () => {
    for (const row of ASTRA_FOOTERS) {
      for (const command of ['/compact', '/model']) {
        const h = harness(withFooter(row), null)
        expect(await h.send(command), `${row} ${command}`).toEqual({ delivered: true })
        expect(h.writes, `${row} ${command}`).toEqual([command, '\r'])
      }
    }
  })

  it('Plan mode is read from its footer', () => {
    for (const row of ASTRA_FOOTERS) {
      const h = appDeps(withFooter(row))
      expect(codexPlanModeShown(SID, h), row).toBe(false)
    }
  })

  // A tab on another machine: this window only reads its screen (main types
  // there, by remote-helper tabModels). A name on no list is read only until
  // Codex there has reported a model; after the report, a name the registry
  // lists still is.
  it('on another machine, a name on no list is read before the report and not after it; a listed name after it is', () => {
    const remote = (modelName?: string) => useSessionStore.setState({ sessions: [{ id: SID, provider: 'codex', createdAt: 1000, sessionType: 'ssh', sshConfig: { host: 'host.example' }, ...(modelName ? { modelName } : {}) } as never] })
    remote()
    for (const row of ASTRA_FOOTERS) expect(codexPlanModeShown(SID, appDeps(withFooter(row))), `before: ${row}`).toBe(false)
    remote('gpt-6-astra')
    for (const row of ASTRA_FOOTERS) {
      expect(codexPlanModeShown(SID, appDeps(withFooter(row))), `after: ${row}`).toBeNull()
      expect(codexFooterShown(SID, appDeps(withFooter(row))), `after: ${row}`).toBeNull()
    }
    expect(codexPlanModeShown(SID, appDeps(withFooter(`  GPT-6-Astra low ${DOT} ~/work`)))).toBe(false)
  })
})

// CXF38 step 1.3: the gate's rule as built. A footer is Codex's by its shape
// and its place, as before; only which model names pass changed.
describe("CXF38: the footer models' rule", () => {
  const W = `${DOT} ~/work`
  it('a run on this computer takes a name on no list in the any-model shape, as main\'s door does (null)', () => {
    for (const row of [`  GPT-6.3-Astra xhigh ${W}`, `  GPT-6.3 Astra xhigh ${W}`, `  gpt-7 low ${W}`]) {
      expect(codexComposerState(withFooter(row), local(['gpt-5.5'])), row).toBe('ready')
      expect(codexComposerState(withFooter(row), null), row).toBe('ready')
    }
    // Still one or two words: three on no list are not the footer.
    notItsFooter(withFooter(`  Big New Model xhigh ${W}`), local(['gpt-5.5']), '')
  })

  it('a listed name of any number of words passes, on either rule; one on no list only in the any-model shape', () => {
    const row = `  Big New Model xhigh ${W}`
    expect(codexComposerState(withFooter(row), local(['Big New Model']))).toBe('ready')
    expect(codexComposerState(withFooter(row), strict(['Big New Model']))).toBe('ready')
    expect(codexComposerState(withFooter(row), strict(['big-new-model']))).toBe('ready')
    notItsFooter(withFooter(`  GPT-6.3-Astra xhigh ${W}`), strict(['gpt-6-astra']), '')
  })

  it('a display name matches its id\'s footer and the id its display name\'s: a hyphen or a space alike', () => {
    for (const row of [`  GPT-6.1 Terra low ${W}`, `  GPT-6.1-Terra low ${W}`, `  gpt 6.1 terra low ${W}`]) {
      expect(codexComposerState(withFooter(row), strict(['GPT-6.1 Terra'])), row).toBe('ready')
      expect(codexComposerState(withFooter(row), strict(['gpt-6.1-terra'])), row).toBe('ready')
    }
    notItsFooter(withFooter(`  GPT-6.1_Terra low ${W}`), strict(['GPT-6.1 Terra']), '')
  })

  it('a name over 64 characters, or with a character outside the model charset, never reaches a pattern', () => {
    const long = `Q${'x'.repeat(CODEX_FOOTER_NAME_MAX)}`
    expect(codexFooterName(long)).toBe(false)
    expect(codexFooterName(long.slice(0, CODEX_FOOTER_NAME_MAX))).toBe(true)
    notItsFooter(withFooter(`  ${long} xhigh ${W}`), strict([long]), '')
    for (const bad of ['gpt"x', "gpt'x", 'gpt;x', 'gpt$x', 'gpt`x', 'gpt\u202ex', 'gpt\u0007x', 'C:\\x', '/tmp/x', 'gpt  x', ' gpt', 'gpt ', '']) {
      expect(codexFooterName(bad), JSON.stringify(bad)).toBe(false)
      if (bad.trim() === '') continue
      notItsFooter(withFooter(`  ${bad} xhigh ${W}`), strict([bad]), JSON.stringify(bad))
    }
    // A regular-expression character in a listed name is a literal (escaped).
    notItsFooter(withFooter(`  gpt-5x5 xhigh ${W}`), strict(['gpt-5.5']), '')
    expect(codexComposerState(withFooter(`  gpt-5.5 xhigh ${W}`), strict(['gpt-5.5']))).toBe('ready')
  })

  it('a list that lets no name pass reads no footer; null reads any model', () => {
    notItsFooter(SCREEN, strict([]), '')
    notItsFooter(SCREEN, strict(['C:\\x']), '')
    expect(codexComposerState(SCREEN, null)).toBe('ready')
    expect(codexComposerState(SCREEN, undefined)).toBe('ready')
  })

  it('#880: the models decide what the footer reads, never whether the app types', () => {
    const astra = withFooter(`  GPT-6.3-Astra xhigh ${W}`)
    const typed = (text: string): ScreenLine[] => typedScreen(text, astra)
    for (const [models, want] of [[local(['gpt-5.5']), true], [strict(['gpt-5.5']), false], [strict(['GPT-6.3-Astra']), true]] as const) {
      const at = String(want)
      expect(codexFooterReading(astra, models) !== null, at).toBe(want)
      expect(codexPlanModeOnScreen(astra, models) === false, at).toBe(want)
      expect(readCodexScreen(astra, models).screen, at).toBe('ready')
      expect(codexComposerDraft(astra, models), at).toBe('')
      expect(codexComposerRows(astra, models), at).toBe(1)
      expect(codexCommandTyped(typed('/compact'), '/compact', models), at).toBe(true)
      expect(codexTextTyped(typed('half a question'), 'half a question', models), at).toBe(true)
      expect(pasteShown(typed('[Pasted Content 1843 chars]'), 1843, models), at).toBe(true)
    }
  })
})

// CXF38, found on the way: Codex's footer as its source draws it
// (codex-rs/tui/src/chatwidget/status_surfaces.rs at rust-v0.177.4,
// model_with_reasoning_display_name: "{model} {label}{service_tier_label}",
// the tier the model's processing tier in lower case, from rust-v0.172.0 on;
// status_controls.rs status_line_reasoning_effort_label: the level as Codex
// spells it). 0.177.4 lists "persistent" as a level of GPT-6.3-Astra
// (protocol/src/openai_models.rs ReasoningEffort::Persistent; the 0.177.4 CI
// leg's model list), and a Fast tier adds "fast" after the level. Both read
// as no prompt before, on every model.
describe("CXF38: the footer's level words and its tier, as Codex draws them", () => {
  const W = `${DOT} ~/work`
  it('a "persistent" level, and a fast or flex tier after the level, are a footer', () => {
    for (const row of [`  GPT-6.3-Astra persistent ${W}`, `  GPT-6.3-Astra xhigh fast ${W}`, `  GPT-5.5 medium flex ${W}`, `  GPT-6.3-Astra persistent fast ${W}`]) {
      for (const models of [null, local([])]) expect(codexComposerState(withFooter(row), models), row).toBe('ready')
    }
  })
  it('a tier with no level, another word after the level, or a tier in capitals, is not', () => {
    for (const row of [`  GPT-6.3-Astra fast ${W}`, `  GPT-6.3-Astra xhigh turbo ${W}`, `  GPT-6.3-Astra xhigh Fast ${W}`, `  GPT-6.3-Astra xhigh fast fast ${W}`]) {
      for (const models of [null, local([])]) notItsFooter(withFooter(row), models, row)
    }
  })
})
// CXF38 step 1.4: the footer reading, the one the strip's Model pill, the
// Permissions pill and the card read: from the footer row the typing gate
// reads, its model as Codex shows it and its level.
describe('CXF38: the footer reading (model, level, Plan mode)', () => {
  const W = `${DOT} ~/work`
  it('reads the model as Codex shows it and its level, from the one footer row', () => {
    expect(codexFooterReading(withFooter(`  GPT-6.3-Astra xhigh ${W}`), local([]))).toEqual({ model: 'GPT-6.3-Astra', level: 'xhigh', planMode: false })
    expect(codexFooterReading(withFooter(`  GPT-6.3 Astra persistent fast ${W}`), local([]))).toEqual({ model: 'GPT-6.3 Astra', level: 'persistent', planMode: false })
    expect(codexFooterReading(withFooter(`  gpt-5.5 high ${W}`), strict(['gpt-5.5']))).toEqual({ model: 'gpt-5.5', level: 'high', planMode: false })
  })
  it('"default" names no level', () => {
    expect(codexFooterReading(withFooter(`  gpt-5.2 default ${W}`), null)).toEqual({ model: 'gpt-5.2', level: null, planMode: false })
  })
  it('gives none where the gate reads no footer: a name the strict list lacks, no level, no footer', () => {
    expect(codexFooterReading(withFooter(`  GPT-6.3-Astra xhigh ${W}`), strict(['gpt-5.5']))).toBeNull()
    expect(codexFooterReading(withFooter(`  GPT-6.3-Astra ${W}`), null)).toBeNull()
    expect(codexFooterReading(null, null)).toBeNull()
  })
  it('a name over 64 characters is read as no model, its level still read', () => {
    const long = 'g'.repeat(CODEX_FOOTER_NAME_MAX + 1)
    expect(codexFooterReading(withFooter(`  ${long} high ${W}`), null)).toEqual({ model: null, level: 'high', planMode: false })
  })
})
