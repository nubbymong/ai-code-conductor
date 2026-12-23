// [host] WP2 PR 4, P4.1 (row 51): the screens the submit primitive must never
// type into, and the two readings it adds (a long paste's placeholder, the
// composer's height). The rows are the real screens of the PR 4 VM probes
// (PB2: the MCP approval form; PB4: the sandbox set-up menu; PB9: the paste
// fold and a composer taller than the pane allows), on 0.155.1 and 0.153.4,
// with the probe server's name and the paths anonymised. The reading is the
// one module the window, the Watchdog and main's primitive all use
// (src/shared/codex-screen.ts).
import { describe, it, expect } from 'vitest'
import { codexComposerState } from './codex-screen-readings'
import {
  readCodexScreen, codexComposerRows, codexTextTyped, codexCommandTyped,
  type ScreenLine,
} from '../../../src/shared/codex-screen'
import { pasteShown, pasteParts } from '../../helpers/codex-paste-shown'

const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const H = String.fromCharCode(0x2500)
const plain = (text: string): ScreenLine => ({ text, typed: text })
const dimFrom = (text: string, from: number): ScreenLine => ({ text, typed: text.slice(0, from) + ' '.repeat(Math.max(0, text.length - from)) })
const banner = (version: string): ScreenLine[] => [
  plain('\u256d' + H.repeat(46) + '\u256e'),
  plain(`\u2502 >_ OpenAI Codex (v${version})                   \u2502`),
  plain('\u2502                                              \u2502'),
  plain('\u2502 model:     gpt-5.5 medium   /model to change \u2502'),
  plain('\u2502 directory: C:\\dev\\demo                       \u2502'),
  plain('\u2570' + H.repeat(46) + '\u256f'),
  plain('  Tip: New Build faster with Codex.'),
]
const FOOTER = plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)
const READY: ScreenLine[] = [...banner('0.155.1'), dimFrom(`${P} Ask Codex to do anything`, 2), FOOTER]

/** PB4 / PB2: the sandbox set-up menu a first launch shows, as both versions draw it. */
const sandboxMenu = (version: string, withFooter = true): ScreenLine[] => [
  ...banner(version),
  plain('  Set up the Codex agent sandbox to protect your files and control network access. Learn more <https://developers.openai.com/codex/windows>'),
  plain(`${P} 1. Set up default sandbox (requires Administrator permissions)`),
  plain('  2. Use non-admin sandbox (higher risk if prompt injected)'),
  plain('  3. Quit'),
  ...(withFooter ? [plain('  Press enter to confirm or esc to go back')] : []),
]

/** PB2: the MCP approval form, which takes a digit as its answer at once. */
const approvalForm = (tool: string, glued: ScreenLine[] = []): ScreenLine[] => [
  plain('  Tip: New Build faster with Codex.'),
  plain(`${P} P410-MCP-1-${tool}`),
  plain(`\u2022 Calling conductor.${tool}({"note":"p410"})`),
  plain('  Field 1/1'),
  plain(`  Allow the conductor MCP server to run tool "${tool}"?`),
  plain('  note: p410'),
  plain(`  ${P} 1. Allow                   Run the tool and continue.`),
  plain('    2. Allow for this session  Run the tool and remember this choice for this session.'),
  plain('    3. Always allow            Run the tool and remember this choice for future tool calls.'),
  plain('    4. Cancel                  Cancel this tool call'),
  plain('  enter to submit | esc to cancel'),
  ...glued,
]

describe('blocking screens added in P4.1: nothing is typed into them', () => {
  it.each(['0.155.1', '0.153.4'])('the sandbox set-up menu reads as blocked (%s)', (v) => {
    expect(readCodexScreen(sandboxMenu(v)).screen).toBe('blocked')
    expect(codexComposerState(sandboxMenu(v))).toBe('not-ready')
  })

  it('the sandbox menu reads as blocked by its title alone (a pane that lost the footer row)', () => {
    expect(readCodexScreen(sandboxMenu('0.155.1', false)).screen).toBe('blocked')
  })

  it.each(['canvas_snapshot', 'canvas_review', 'canvas_render'])('the MCP approval form for %s reads as blocked', (tool) => {
    expect(readCodexScreen(approvalForm(tool)).screen).toBe('blocked')
  })

  it('a composer and a footer drawn under the approval form still read as blocked, never ready', () => {
    const screen = approvalForm('canvas_render', [dimFrom(`${P} Ask Codex to do anything`, 2), FOOTER])
    expect(readCodexScreen(screen).screen).toBe('blocked')
    expect(codexComposerState(screen)).toBe('not-ready')
    expect(codexTextTyped(screen, 'anything')).toBe(false)
    expect(codexCommandTyped(screen, '/plan')).toBe(false)
  })

  it('an ordinary ready composer is still ready (the new patterns are not too wide)', () => {
    expect(readCodexScreen(READY).screen).toBe('ready')
    const typed = [...banner('0.155.1'), plain(`${P} Allow the user to set up the sandbox later`), FOOTER]
    // A user's own words that only resemble the screens: not the form's
    // wording ("MCP server to run tool"), nor the menu's title.
    expect(readCodexScreen(typed).screen).toBe('ready')
  })
})

/**
 * 2.1.3-beta.25: Codex 0.157.1's offer of a model newer than the session's,
 * the screen after the hooks review in an account's first session. The rows
 * are the real screen of the remote paste check's CI run (its holder's screen,
 * the model stand-in's tab on gpt-5.5; the blank rows under it left out) with
 * option `sel` selected: option 1 when it opens, option 2 once Down has moved
 * the mark, as the same run's hooks review draws it.
 */
const modelOffer = (sel: 1 | 2): ScreenLine[] => [
  plain(''),
  plain('  Meet GPT-6 Sol'),
  plain(''),
  plain('  Our latest Sol is more intelligent and more efficient so your usage limits go further. This model is a great daily'),
  plain('  driver for complex tasks, especially coding.'),
  plain(''),
  plain(`${sel === 1 ? P : ' '} 1. Try new model`),
  plain(`${sel === 2 ? P : ' '} 2. Use existing model`),
  plain(''),
  plain(`  enter/esc confirm ${DOT} ctrl+c quit`),
]

describe('the offer of a newer model is a blocking screen: nothing is typed into it, and a prompt sent meanwhile is told so', () => {
  it.each([1, 2] as const)('reads as blocked, not as no prompt, with option %i selected', (sel) => {
    expect(readCodexScreen(modelOffer(sel)).screen).toBe('blocked')
    expect(codexComposerState(modelOffer(sel))).toBe('not-ready')
    expect(codexTextTyped(modelOffer(sel), 'anything')).toBe(false)
    expect(codexCommandTyped(modelOffer(sel), '/plan')).toBe(false)
  })

  it('reads as blocked under the banner Codex draws above it, and by its option rows alone (the title is the model\'s name)', () => {
    expect(readCodexScreen([...banner('0.157.1'), ...modelOffer(1)]).screen).toBe('blocked')
    expect(readCodexScreen(modelOffer(2).slice(6, 8)).screen).toBe('blocked')
    // Either option row alone is enough (a pane that clipped the other).
    expect(readCodexScreen(modelOffer(1).slice(6, 7)).screen).toBe('blocked')
    expect(readCodexScreen(modelOffer(2).slice(7, 8)).screen).toBe('blocked')
    expect(readCodexScreen(modelOffer(1).slice(7, 8)).screen).toBe('blocked')
  })

  it('an ordinary ready composer is still ready when its words only resemble the offer\'s', () => {
    const words = [
      ...banner('0.157.1'),
      plain('\u2022 You can use existing model settings, or try new model names from /model.'),
      plain('  Use existing model for now; Try new model later.'),
      plain('  1) Try new model, then 2) use existing model.'),
      plain('  2. Use existing model settings until the review is done'),
      plain('  The offer reads: pick 2. Use existing model'),
      dimFrom(`${P} Ask Codex to do anything`, 2),
      FOOTER,
    ]
    expect(readCodexScreen(words).screen).toBe('ready')
  })
})

// Codex on Windows reads a paste as key presses and closes it at a pause, so it can draw one paste as two
// placeholders (seen on CI with 8,000 characters at the minimum version).
describe('a paste Codex split into parts', () => {
  const ph = (n: number): string => `[Pasted Content ${n} chars]`
  const boxed = (body: string): ScreenLine[] => [...banner('0.155.1'), plain(`${P} ${body}`), FOOTER]

  it('is shown where the placeholders\' counts add up to its size, and gives its split', () => {
    expect(pasteShown(boxed(`${ph(3943)}${ph(4057)}`), 8000)).toBe(true)
    expect(pasteParts(boxed(`${ph(3943)}${ph(4057)}`))).toEqual([3943, 4057])
    // Codex numbers the second placeholder of one size.
    expect(pasteShown(boxed(`${ph(4000)}${ph(4000)}#2`), 8000)).toBe(true)
    expect(pasteParts(boxed(ph(8000)))).toEqual([8000])
  })

  it.each([
    ['a wrong sum', `[Pasted Content 3943 chars][Pasted Content 4056 chars]`],
    ['a letter between them', `[Pasted Content 3943 chars]x[Pasted Content 4057 chars]`],
    ['a letter after them', `[Pasted Content 3943 chars][Pasted Content 4057 chars]x`],
    ['a number Codex would not give', `[Pasted Content 3943 chars][Pasted Content 4057 chars]#2`],
  ])('is not shown with %s', (_what, body) => {
    expect(pasteShown(boxed(body), 8000)).toBe(false)
  })
})

// The screen CI recorded on Codex 0.155.1 on Windows (#885): 8,000 characters pasted, the first 7,830 drawn as a
// placeholder and the last 170 as they are.
describe('a paste Codex drew as a placeholder and the rest as text', () => {
  const letters = (n: number): string => 'abcdefghij '.repeat(Math.ceil(n / 11)).slice(0, n - 1) + 'z'
  const ten = 'abcdefghij'
  const first = `j ${Array(8).fill(ten).join(' ')}`
  const second = `${Array(7).fill(ten).join(' ')} abz`
  const recorded = (a: string, b: string): ScreenLine[] => [...banner('0.155.1'), plain(`${P} [Pasted Content 7830 chars]${a}`), plain(`  ${b}`), FOOTER]

  it('is shown where the placeholder and the drawn rest are, in order, the text that was pasted', () => {
    expect(pasteShown(recorded(first, second), letters(8000))).toBe(true)
  })

  it.each([
    ['a letter that is not the text\'s', first.replace('abcdefghij', 'abcdefghiq'), second],
    ['the last letter missing', first, second.slice(0, -1)],
  ])('is not shown with %s', (_what, a, b) => {
    expect(pasteShown(recorded(a, b), letters(8000))).toBe(false)
  })
})

describe('the paste placeholder (PB9: from 1,001 code points)', () => {
  const folded = (n: number): ScreenLine[] => [...banner('0.155.1'), plain(`${P} [Pasted Content ${n} chars]`), FOOTER]

  it('reads the placeholder for exactly its count, with the footer under it', () => {
    expect(pasteShown(folded(2000), 2000)).toBe(true)
    expect(pasteShown(folded(8000), 8000)).toBe(true)
  })

  it('a different count is not this text (one character lost, or another paste)', () => {
    expect(pasteShown(folded(1999), 2000)).toBe(false)
    expect(pasteShown(folded(20000), 2000)).toBe(false)
  })

  it('never while a prompt is up, a turn runs, or something stands under it', () => {
    expect(pasteShown([...approvalForm('canvas_review'), ...folded(2000).slice(-2)], 2000)).toBe(false)
    expect(pasteShown([...banner('0.155.1'), plain('\u2022 Working (3s \u2022 esc to interrupt)'), ...folded(2000).slice(-2)], 2000)).toBe(false)
    expect(pasteShown([...folded(2000).slice(0, -1), plain('  /plan  switch to plan mode'), FOOTER], 2000)).toBe(false)
    expect(pasteShown(READY, 2000)).toBe(false)
  })
})

describe('the composer height (PB9: at most the pane rows minus 4)', () => {
  // PB9, 1,000 code points at 80 by 16: the composer is 12 rows, its first
  // rows scrolled out, the prompt glyph on the first visible row.
  const TALL: ScreenLine[] = [
    plain(`${P} notes 42 probe alpha beta gamma delta epsilon zeta theta kappa lambda canvas`),
    ...Array.from({ length: 10 }, () => plain('  review notes 42 probe alpha beta gamma delta epsilon zeta theta kappa lambda')),
    plain('  notes 4'),
    FOOTER,
  ]
  // PB9, 200 code points at 80 columns: three rows, confirmed by codexTextTyped.
  const TEXT = 'alpha beta gamma delta epsilon zeta theta kappa lambda canvas review notes 42 probe alpha beta gamma delta epsilon zeta theta kappa lambda canvas review notes 42 probe alpha beta gamma delta epsilon z'
  const WRAPPED: ScreenLine[] = [
    ...banner('0.153.4'),
    plain(`${P} alpha beta gamma delta epsilon zeta theta kappa lambda canvas review notes 42`),
    plain('  probe alpha beta gamma delta epsilon zeta theta kappa lambda canvas review'),
    plain('  notes 42 probe alpha beta gamma delta epsilon z'),
    FOOTER,
  ]

  it('counts the composer row and the rows wrapped under it', () => {
    expect(codexComposerRows(READY)).toBe(1)
    expect(codexComposerRows(WRAPPED)).toBe(3)
    expect(codexComposerRows(TALL)).toBe(12)
  })

  it('a wrapped text is confirmed by codexTextTyped, and is no empty prompt', () => {
    expect(readCodexScreen(WRAPPED).text).not.toBe('')
    expect(codexTextTyped(WRAPPED, TEXT)).toBe(true)
  })

  it('a text taller than the composer cannot be confirmed', () => {
    expect(codexTextTyped(TALL, 'notes 42 probe')).toBe(false)
  })

  it('no composer standing on a footer: no height', () => {
    expect(codexComposerRows(sandboxMenu('0.155.1'))).toBeNull()
    expect(codexComposerRows([])).toBeNull()
  })
})

// CXSB (2.1.3-beta.35, Part 3): Codex's three Windows sandbox screens. Its
// setup under way is a kind of its own; its failure and its menu are
// blocked; nothing is typed into any of them; a reply that quotes a row of
// each is none of them.
describe('CXSB: the sandbox screens', async () => {
  const shared = await import('../../../src/shared/codex-screen')
  const S = await import('./codex-composer-screens')

  it.each([
    ['its setup under way', S.SANDBOX_SETUP_RUNNING, 'setup-running', 'sandbox-setup'],
    ['its setup under way in a narrow pane', S.SANDBOX_SETUP_RUNNING_NARROW, 'setup-running', 'sandbox-setup'],
    ['its failure', S.SANDBOX_SETUP_FAILED, 'setup-failed', 'blocked'],
    ['its menu', S.SANDBOX_SETUP_MENU, 'setup-menu', 'blocked'],
  ] as const)('%s: read as %s, the composer %s, never ready', (_n, lines, which, kind) => {
    expect(shared.codexSandboxScreen(lines)).toBe(which)
    expect(readCodexScreen(lines).screen).toBe(kind)
    expect(codexComposerState(lines)).toBe('not-ready')
  })

  it('a reply that quotes one row of each, over a ready composer: none of them, and ready', () => {
    expect(shared.codexSandboxScreen(S.SANDBOX_QUOTED_IN_REPLY)).toBeNull()
    expect(readCodexScreen(S.SANDBOX_QUOTED_IN_REPLY).screen).toBe('ready')
  })

  it('the rows of a screen far above the bottom rows are not read', () => {
    const above: ScreenLine[] = [...S.SANDBOX_SETUP_MENU, ...Array.from({ length: 20 }, (_, i) => ({ text: `  line ${i}`, typed: `  line ${i}` })), ...S.READY.slice(-8)]
    expect(shared.codexSandboxScreen(above)).toBeNull()
  })

  it('the words the reader keys on are the pinned words, each short enough for one row', () => {
    const words = shared.CODEX_SANDBOX_SCREEN_WORDS
    expect(words.running).toContain('Setting up sandbox...')
    expect(words.failed).toContain('Couldn\'t set up your sandbox with Administrator permissions')
    expect(words.menu).toContain('Set up default sandbox (requires Administrator permissions)')
    for (const list of [words.running, words.failed, words.menu]) for (const w of list) expect(shared.codexSandboxScreen([{ text: w, typed: w }])).toBeNull()
  })

  it('no screen: none', () => {
    expect(shared.codexSandboxScreen(null)).toBeNull()
    expect(shared.codexSandboxScreen([])).toBeNull()
    expect(shared.codexSandboxScreen(S.READY)).toBeNull()
    expect(shared.codexSandboxScreen(S.WORKING_NOW)).toBeNull()
  })

  // CXSB fix round (review MAJOR): strict MXC shows no screen; a command it
  // could not run carries Codex's own words. The row that holds them, for
  // the log, and nothing for a reply that only names MXC.
  it('a command MXC refused: the row with Codex\'s words; a reply naming MXC: none', () => {
    expect(shared.codexMxcFailureRow(S.MXC_COMMAND_REFUSED)).toBe('\u2514 failed to prepare MXC sandbox: native MXC is unavailable on this executor')
    expect(shared.codexMxcFailureRow(S.MXC_NAMED_IN_REPLY)).toBeNull()
    expect(shared.codexMxcFailureRow(S.READY)).toBeNull()
    expect(shared.codexMxcFailureRow(null)).toBeNull()
    const long = 'failed to prepare MXC sandbox: ' + 'x'.repeat(400)
    expect(shared.codexMxcFailureRow([{ text: long, typed: long }])!.length).toBe(300)
    expect(shared.CODEX_MXC_FAILURE_WORDS).toEqual(['failed to prepare MXC sandbox', 'native MXC is unavailable'])
  })

  // Review round 2 (MINOR): the words count only on a row of Codex's own
  // shape, after its glyphs and its own error words; a command's output
  // that shows them in this repo's code (a grep, a diff, a comment) is none.
  it('Codex\'s refusal by its own row: the failed command\'s error row; the words in code a command showed: none', () => {
    expect(shared.codexMxcFailureRow(S.MXC_COMMAND_REFUSED_EXEC)).toBe('\u2514 execution error: UnsupportedOperation("native MXC is unavailable on this executor")')
    expect(shared.codexMxcFailureRow(S.MXC_WORDS_IN_OWN_CODE)).toBeNull()
    const row = (text: string) => shared.codexMxcFailureRow([{ text, typed: text }])
    expect(row('\u25a0 unsupported operation: native MXC is unavailable on this executor')).not.toBeNull()
    expect(row('  \u2514 execution error: failed to prepare process sandbox: failed to prepare MXC sandbox: native MXC is unavailable on this executor')).not.toBeNull()
    expect(row('src/shared/codex-screen.ts:456:export const CODEX_MXC_FAILURE_WORDS = [\'failed to prepare MXC sandbox\'')).toBeNull()
    expect(row('    it(\'failed to prepare MXC sandbox\', () => {')).toBeNull()
  })

  // Review round 3 (NIT): Codex wraps the command's row in a narrower pane,
  // inside the words, onto rows four spaces in under its U+2514 row (three
  // rows at most). The rows of that one block are read as one row.
  it('Codex\'s refusal wrapped onto two or three rows under its \u2514 row is read as one row; rows that are not its continuation are not joined', () => {
    const one = '\u2514 execution error: UnsupportedOperation("native MXC is unavailable on this executor")'
    expect(shared.codexMxcFailureRow(S.MXC_COMMAND_REFUSED_WRAPPED)).toBe(one)
    const rows = (...texts: string[]) => shared.codexMxcFailureRow(texts.map((text) => ({ text, typed: text })))
    // A pane of 45 columns: three rows.
    expect(rows('  \u2514 execution error:', '    UnsupportedOperation("native MXC is', '    unavailable on this executor")')).toBe(one)
    // The longer form at 40 columns: its fourth row is cut by Codex, the words are on the three shown.
    expect(rows('  \u2514 execution error: failed to prepare', '    process sandbox: failed to prepare', '    MXC sandbox: native MXC is', '    +1 lines')).toBe('\u2514 execution error: failed to prepare process sandbox: failed to prepare MXC sandbox: native MXC is')
    // Not Codex's continuation: another indent, a blank row between, no U+2514 row above.
    for (const indent of [2, 3, 5]) {
      expect(rows('  \u2514 execution error: UnsupportedOperation("native MXC is', `${' '.repeat(indent)}unavailable on this executor")`), `at ${indent}`).toBeNull()
    }
    expect(rows('  \u2514 execution error: UnsupportedOperation("native MXC is', '', '    unavailable on this executor")')).toBeNull()
    expect(rows('  \u2502 execution error: UnsupportedOperation("native MXC is', '    unavailable on this executor")')).toBeNull()
    expect(rows('    execution error: UnsupportedOperation("native MXC is', '    unavailable on this executor")')).toBeNull()
    // Past the three rows Codex shows: not read.
    expect(rows('  \u2514 execution error:', '    UnsupportedOperation("native', '    MXC is', '    unavailable on this executor")')).toBeNull()
    // This repo's own code in a command's output, wrapped the same way: none.
    expect(rows('  \u2514 src/shared/codex-screen.ts:456:export const CODEX_MXC_FAILURE_WORDS = [\'failed to prepare MXC', '    sandbox\', \'native MXC is unavailable\'] as const')).toBeNull()
  })
})
