// 2.1.3-beta.42 (#853, #851): what the reader reads of Codex's screen while a
// turn runs, so the app can type into a working Codex and confirm what it
// typed.
//
//  - A footer wrapped between the folder and the thread's title, as the
//    conformance job recorded it (Codex 0.179.0 on macOS, 120 columns): the
//    folder fills row one, and the title starts row two with its dot.
//  - `working`: a busy screen also says whether its composer stands on the
//    footer, and the three readers that confirm a typed text take a screen
//    with a turn running: its status row, its title's spinner and its queue
//    hint are what a turn draws, not something in the way.
//  - The question Codex asks before it gives full access is a question:
//    nothing is typed into it.
//
// The turn screens are the last screen of probe P19's queue-hint recordings
// (helper/fixtures/screens/), where a draft was typed while a reply streamed.
// A command and a paste placeholder typed then are built from them by the
// composer row's text, since no recording holds one.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  readCodexScreen, codexComposerDraft, codexComposerRows, codexCommandTyped, codexTextTyped, codexFooterReading, codexSentCount, type ScreenLine,
} from '../../../src/shared/codex-screen'
import { pasteShown } from '../../helpers/codex-paste-shown'
import { codexPlanModeOnScreen } from '../renderer/codex-screen-readings'

const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const ARROW = String.fromCharCode(0x2190)
const RULE = String.fromCharCode(0x2500).repeat(120)
const W = 120
const plain = (text: string): ScreenLine => ({ text, typed: text, inverse: '', width: W, end: text.length })
const EMPTY: ScreenLine = { text: `${P} Ask Codex to do anything`, typed: P, inverse: '', width: W, end: 26 }

const FOLDER = '/private/var/folders/td/609dj45d7gl546wl1mn7dsbh0000gn/T/ccc-vitest-0d9a1e3d-z2gmmp/ccc-f6-UiPBAu/work'
const FOOTER_ONE = plain(`  GPT-5.5 high ${DOT} ${FOLDER}`)
const TITLE = 'p11 probe ann-plain-lf-1 first line second line'
const HINT = plain(`  ${ARROW} for agents ${DOT} ? for shortcuts`)
/** The recorded screen, its composer row given. */
const recorded = (composer: ScreenLine, one: ScreenLine = FOOTER_ONE, two: ScreenLine = plain(`  ${DOT} ${TITLE}`)): ScreenLine[] =>
  [plain(`${String.fromCharCode(0x2022)} Model changed to gpt-5.5 high for this session only`), plain(RULE), composer, plain(RULE), one, two, HINT]

describe('a footer wrapped between the folder and the title', () => {
  it('reads ready, with an empty composer of one row', () => {
    const screen = recorded(EMPTY)
    expect(readCodexScreen(screen, null, { title: 'work' })).toEqual({ screen: 'ready', text: '' })
    expect(codexComposerDraft(screen)).toBe('')
    expect(codexComposerRows(screen)).toBe(1)
  })

  it('confirms a text typed over it (Codex hides its hint row once a text is typed)', () => {
    const typed = (composer: ScreenLine) => recorded(composer).slice(0, -1)
    expect(codexTextTyped(typed(plain(`${P} carry on please`)), 'carry on please')).toBe(true)
    expect(codexCommandTyped(typed(plain(`${P} /model`)), '/model')).toBe(true)
  })

  it('#880: a second row under a footer is no reason, whatever room the first had', () => {
    const short = plain(`  GPT-5.5 high ${DOT} /tmp/work`)
    expect(readCodexScreen(recorded(EMPTY, short), null, { title: 'work' }).screen).toBe('ready')
  })
})

function lastScreen(name: string): { lines: ScreenLine[]; title: string | null } {
  const rows = JSON.parse(readFileSync(resolve(__dirname, `../../../helper/fixtures/screens/${name}.rows.json`), 'utf-8')) as { title: string | null; screens: Array<{ lines: ScreenLine[] }> }
  return { lines: rows.screens[rows.screens.length - 1].lines, title: rows.title }
}
const DRAFT = 'p19 queued draft'
/** The recording with its draft's row holding `text` instead. */
const holding = (lines: ScreenLine[], text: string): ScreenLine[] =>
  lines.map((l) => (l.text === `${P} ${DRAFT}` ? { ...l, text: `${P} ${text}`, typed: `${P} ${text}`, end: text.length + 2 } : l))

describe.each([
  'codex-windows-bundled-queue-hint', 'codex-macos-queue-hint', 'codex170-macos-queue-hint', 'codex170-windows-bundled-queue-hint',
])('a turn running, a draft typed (%s)', (name) => {
  const { lines, title } = lastScreen(name)

  it('reads busy, and says the composer stands on the footer only when asked', () => {
    expect(readCodexScreen(lines, null, { title })).toEqual({ screen: 'busy', text: DRAFT })
    expect(readCodexScreen(lines, null, { title, working: true })).toMatchObject({ screen: 'busy', text: DRAFT })
  })

  it('confirms the typed text only when a turn may run', () => {
    expect(codexTextTyped(lines, DRAFT, null, title)).toBe(false)
    expect(codexTextTyped(lines, DRAFT, null, title, { working: true })).toBe(true)
    expect(codexTextTyped(lines, `${DRAFT} and more`, null, title, { working: true })).toBe(false)
  })

  it('confirms a command and a paste placeholder the same way', () => {
    const command = holding(lines, '/compact')
    expect(codexCommandTyped(command, '/compact', null, title)).toBe(false)
    expect(codexCommandTyped(command, '/compact', null, title, { working: true })).toBe(true)
    const pasted = holding(lines, '[Pasted Content 1200 chars]')
    expect(pasteShown(pasted, 1200, null, title)).toBe(false)
    expect(pasteShown(pasted, 1200, null, title, { working: true })).toBe(true)
  })

  it('confirms nothing while a question is up', () => {
    const asked = [plain('Would you like to run the following command?'), ...holding(lines, '/compact')]
    expect(codexCommandTyped(asked, '/compact', null, title, { working: true })).toBe(false)
    expect(codexTextTyped(asked, '/compact', null, title, { working: true })).toBe(false)
  })
})

describe('a busy screen, when asked whether the composer stands on the footer', () => {
  it('says so for the composer row, and not where the footer is further down', () => {
    const { lines, title } = lastScreen('codex-windows-bundled-queue-hint')
    expect(readCodexScreen(lines, null, { title, working: true })).toEqual({ screen: 'busy', text: DRAFT, composer: true })
    const at = lines.findIndex((l) => l.text === `${P} ${DRAFT}`)
    const wrapped = [...lines.slice(0, at + 1), plain('  and a second row of the draft'), ...lines.slice(at + 1)]
    expect(readCodexScreen(wrapped, null, { title, working: true })).toEqual({ screen: 'busy', text: DRAFT + ' and a second row of the draft', composer: false })
  })
})

describe('the question before full access', () => {
  it('is a question: nothing is typed or confirmed over it', () => {
    const screen = [plain('  Enable full access?'), plain(`${P} 1. Yes, continue anyway`), plain('  2. Go back')]
    expect(readCodexScreen(screen)).toEqual({ screen: 'blocked', text: '' })
    expect(codexCommandTyped([plain('  Enable full access?'), ...recorded(plain(`${P} /model`))], '/model')).toBe(false)
  })
})

// The two screens below are as the conformance job recorded them (the run
// before the reader took them).
const STATUS = plain(`${String.fromCharCode(0x25e6)} Working (7s ${String.fromCharCode(0x2022)} esc to interrupt)`)

/** Codex 0.153.4 and 0.155.1: with a draft typed in a turn, the queue hint
 *  stands where the footer stood, the context left at its right. */
const queueRow = (label = '', left = '100'): ScreenLine => {
  const hint = `  tab to queue message${label}`
  const right = `${left}% context left`
  const text = `${hint}${' '.repeat(118 - hint.length - right.length)}${right}`
  return { text, typed: '', inverse: '', width: W, end: 118 }
}
const PLAN = ` ${DOT} Plan mode`

describe.each([['', 'as it is'], [PLAN, 'in Plan mode']])('a draft typed in a turn, the queue hint in place of the footer (%s: %s)', (label) => {
  const screen = (composer: string, row: ScreenLine = queueRow(label)): ScreenLine[] => [STATUS, plain(`${P} ${composer}`), row]
  const text = 'carry on please while you write'

  it('reads busy with the composer standing on it, and the draft of one row', () => {
    expect(readCodexScreen(screen(text), null, { title: 'work', working: true })).toEqual({ screen: 'busy', text, composer: true })
    expect(codexComposerDraft(screen(text))).toBe(text.replace(/ /g, ''))
    expect(codexComposerRows(screen(text))).toBe(1)
  })

  it('confirms a text, a command and a paste placeholder typed in the turn, and nothing else', () => {
    expect(codexTextTyped(screen(text), text, null, null, { working: true })).toBe(true)
    expect(codexTextTyped(screen(text), `${text} more`, null, null, { working: true })).toBe(false)
    expect(codexTextTyped(screen(text), text)).toBe(false)
    expect(codexCommandTyped(screen('/model --reasoning=high'), '/model --reasoning=high', null, null, { working: true })).toBe(true)
    expect(pasteShown(screen('[Pasted Content 1200 chars]'), 1200, null, null, { working: true })).toBe(true)
  })

  it('is a row of a turn: busy with no status row read, and only as recorded', () => {
    expect(readCodexScreen([plain(`${P} ${text}`), queueRow(label)], null, { title: 'work' })).toEqual({ screen: 'busy', text })
    for (const other of [queueRow(label, '101'), plain('  tab to queue message and more'), plain(`  tab to queue message${label}`)]) {
      expect(codexTextTyped(screen(text, other), text, null, null, { working: true }), other.text).toBe(false)
    }
  })
})

describe('a reply that streams on Codex 0.179.0, a hint about agents under the footer', () => {
  const footer = plain(`  GPT-5.5 default ${DOT} /tmp/work ${DOT} p11 probe stream-reply-1 go`)
  const hint = plain(`  ${ARROW} for agents ${DOT} esc to interrupt`)
  const screen = (composer: ScreenLine): ScreenLine[] => [plain(RULE), composer, plain(RULE), footer, hint]

  it('reads busy with the composer standing on the footer, and confirms a text typed there', () => {
    expect(readCodexScreen(screen(EMPTY), null, { title: 'work', working: true })).toEqual({ screen: 'busy', text: '', composer: true })
    const typed = screen(plain(`${P} carry on please`))
    expect(codexTextTyped(typed, 'carry on please', null, null, { working: true })).toBe(true)
    expect(codexComposerDraft(typed)).toBe('carryonplease')
  })
})

/** A row as the conformance job recorded it under the composer (Codex 0.179.0, 120 columns): its left words, its right words
 *  one cell from the edge. */
const atEdge = (left: string, right: string): ScreenLine => plain(`${left}${' '.repeat(119 - left.length - right.length)}${right}`)
const MODE = 'Plan mode'
const MODE_KEYS = 'Plan mode (shift+tab to cycle)'
const MODE_GLYPH = `Plan mode (${String.fromCharCode(0x21e7)}tab to cycle)`
const WARNING = `${String.fromCharCode(0x26a0)} 1 warning ${DOT} f2 to view`
const SHORTCUTS = `  ${ARROW} for agents ${DOT} ? for shortcuts`
const INTERRUPT = `  ${ARROW} for agents ${DOT} esc to interrupt`
const PLAN_FOOTERS = {
  ubuntu: [plain(`  GPT-5.5 medium ${DOT} /tmp/ccc-vitest-3c8d6436-QtBWGo/ccc-turn-jtuX40/work ${DOT} p11 probe hold-question-first-1 go`)],
  windows: [plain(String.raw`  GPT-5.5 medium ` + DOT + String.raw` ~\AppData\Local\Temp\ccc-vitest-b8f35c04-dJLZ9P\ccc-turn-Zlkc4s\work`)],
  // On macOS the folder is long enough for Codex to wrap its footer.
  macos: [plain(`  GPT-5.5 medium ${DOT} /private/var/folders/td/609dj45d7gl546wl1mn7dsbh0000gn/T/ccc-vitest-b9bf5720-5MZbdO/ccc-turn-f4jBtU/`), plain('  work')],
}

describe.each([
  ['Ubuntu', PLAN_FOOTERS.ubuntu, atEdge(SHORTCUTS, MODE)],
  ['Windows, beside the warning count', PLAN_FOOTERS.windows, atEdge(SHORTCUTS, `${MODE_KEYS} ${DOT} ${WARNING}`)],
  ['macOS, its key as the shift glyph', PLAN_FOOTERS.macos, atEdge(SHORTCUTS, MODE_GLYPH)],
] as const)('Plan mode at the right of the hint row under the footer, as recorded on %s', (_name, footer, hint) => {
  const screen = [plain(RULE), EMPTY, plain(RULE), ...footer, hint]

  it('the composer reads ready, and every reader of Plan mode sees it', () => {
    expect(readCodexScreen(screen, null, { title: 'work' })).toEqual({ screen: 'ready', text: '' })
    // A footer Codex wraps gives no footer reading at all, as before.
    if (footer.length === 1) {
      expect(codexPlanModeOnScreen(screen)).toBe(true)
      expect(codexFooterReading(screen)?.planMode).toBe(true)
    }
  })
})

describe('Plan mode, the other rows that name it', () => {
  const footer = plain(`  GPT-5.5 medium ${DOT} /tmp/ccc-vitest-f507ae7c-UHGO9M/ccc-turn-5z4z2L/work`)
  const draft = plain(`${P} p11 probe hold-question-first-1 go`)
  const label = MODE_KEYS
  const right = (left: string, text = label): ScreenLine => plain(`${left}${' '.repeat(118 - left.length - text.length)}${text}`)

  it.each([['its key written out', MODE_KEYS], ['its key as the shift glyph', MODE_GLYPH], ['bare', MODE]])('alone under the footer once a text is typed (%s)', (_name, words) => {
    const screen = [plain(RULE), draft, plain(RULE), footer, atEdge('', words)]
    expect(codexTextTyped(screen, 'p11 probe hold-question-first-1 go')).toBe(true)
    expect(codexComposerDraft(screen)).toBe('p11probehold-question-first-1go')
    expect(readCodexScreen(screen, null, { title: 'work' })).toEqual({ screen: 'ready', text: 'p11 probe hold-question-first-1 go' })
    expect(codexPlanModeOnScreen(screen)).toBe(true)
  })

  it('at the right of the footer', () => {
    const plainFooter = plain(`  GPT-5.5 medium ${DOT} /tmp/work`)
    expect(codexPlanModeOnScreen([STATUS, EMPTY, right(plainFooter.text)])).toBe(true)
  })

  it('not where no row says it, or not at the right edge', () => {
    const plainFooter = plain(`  GPT-5.5 medium ${DOT} /tmp/work`)
    expect(codexPlanModeOnScreen([STATUS, EMPTY, plainFooter])).toBe(false)
    expect(codexPlanModeOnScreen([plain(`  ${label}`), plainFooter])).not.toBe(true)
    // A hint row ends one cell from the edge, the footer two: neither takes the other's.
    expect(codexPlanModeOnScreen([STATUS, EMPTY, plainFooter, plain(`${SHORTCUTS}${' '.repeat(60)}${MODE}`)])).toBe(false)
    expect(codexPlanModeOnScreen([STATUS, EMPTY, plain(`${plainFooter.text}${' '.repeat(119 - plainFooter.text.length - MODE.length)}${MODE}`)])).toBe(false)
  })

  it('#880: a row under the footer with anything else is no reason', () => {
    for (const other of [atEdge(SHORTCUTS, `${MODE} now`), atEdge(`${SHORTCUTS} and more`, MODE), atEdge(SHORTCUTS, `${MODE_KEYS} ${WARNING}`), atEdge(SHORTCUTS, `${WARNING} ${DOT} ${MODE}`)]) {
      const screen = [plain(RULE), EMPTY, plain(RULE), footer, other]
      expect(readCodexScreen(screen, null, { title: 'work' }).screen, other.text).toBe('ready')
    }
  })
})

describe('a reply that streams on Codex 0.179.0 on Windows, the warning count beside the busy hint', () => {
  const footer = plain(String.raw`  GPT-5.5 default ` + DOT + String.raw` ~\AppData\Local\Temp\ccc-vitest-b8f35c04-dJLZ9P\ccc-turn-Zlkc4s\work ` + DOT + ' p11 probe stream-reply-1 go')
  const screen = [plain(RULE), EMPTY, plain(RULE), footer, atEdge(INTERRUPT, WARNING)]

  it('reads busy with the composer standing on the footer, with no title to say so', () => {
    expect(readCodexScreen(screen, null, { title: 'work', working: true })).toEqual({ screen: 'busy', text: '', composer: true })
    expect(codexTextTyped([plain(RULE), plain(`${P} carry on`), plain(RULE), footer, atEdge(INTERRUPT, WARNING)], 'carry on', null, null, { working: true })).toBe(true)
  })
})

describe('a draft typed on Codex 0.179.0, the rows under its footer', () => {
  const footer = plain(`  GPT-5.5 default ${DOT} /tmp/work ${DOT} p11 probe stream-reply-1 go`)
  const draft = plain(`${P} carry on please`)
  const under = (row: ScreenLine): ScreenLine[] => [plain(RULE), draft, plain(RULE), footer, row]

  it('the queue hint with the way to interrupt beside it, in a turn', () => {
    const screen = under(plain(`  tab to queue message ${DOT} esc to interrupt`))
    expect(codexTextTyped(screen, 'carry on please', null, null, { working: true })).toBe(true)
    expect(readCodexScreen(screen, null, { title: 'work', working: true })).toMatchObject({ screen: 'busy', composer: true })
  })

  it('in Plan mode, the mode alone at the right: the text is confirmed, in a turn and at rest', () => {
    const label = 'Plan mode (shift+tab to cycle)'
    const screen = under(plain(`${' '.repeat(119 - label.length)}${label}`))
    expect(codexTextTyped(screen, 'carry on please')).toBe(true)
    expect(codexComposerDraft(screen)).toBe('carryonplease')
    expect(readCodexScreen(screen, null, { title: 'work' })).toEqual({ screen: 'ready', text: 'carry on please' })
    expect(codexPlanModeOnScreen(screen)).toBe(true)
  })
})

describe('a question with choices and its submit step are questions (as recorded on Codex 0.179.0)', () => {
  const asked = (header: string, hint: string): ScreenLine[] => [
    plain(`${P} p11 probe hold-question-first-1 go`), plain(header), plain('  p11 pick one'),
    plain(`  ${P} 1. First              the first`), plain('    2. Second             the second'),
    plain('    3. None of the above  Optionally, add details in notes (tab).'), plain(hint),
  ]
  const HINT_ROW = '  tab to add notes | enter to submit answer | esc to interrupt'

  it.each([
    ['as it comes up', asked('  Question 1/1 (1 unanswered)', HINT_ROW)],
    ['once a choice is made', asked('  Question 1/1', HINT_ROW)],
    ['with its note field open', asked('  Question 1/1', '  enter to submit answer')],
    ['cut to its header', asked('  Question 1/2 (2 unanswered)', '  tab to add')],
    ['asking to submit it unanswered', [plain('  Submit with unanswered questions?'), plain('  1 unanswered question'), plain(`  ${P} 1. Proceed  Submit with 1 unanswered question.`), plain('    2. Go back  Return to the first unanswered question.')]],
  ])('%s', (_name, screen) => {
    expect(readCodexScreen(screen, null, { title: 'work' })).toEqual({ screen: 'blocked', text: '' })
    expect(codexTextTyped(screen, 'carry on', null, null, { working: true })).toBe(false)
  })

  it('a reply that only speaks of answering is none', () => {
    const screen = [plain('  Press enter to submit answer 2, or ask me another question.'), plain('  Question 1/1 is below.'), EMPTY, plain(`  GPT-5.5 medium ${DOT} /tmp/work`)]
    expect(readCodexScreen(screen, null, { title: 'work' }).screen).toBe('ready')
  })
})

// Codex 0.153.4 and 0.155.1 draw Plan mode after a folder they cut, one space after the cut mark, at the footer's right
// margin: the conformance job's long-folder case on Linux, Windows and macOS, 120 columns.
const CUT = String.fromCharCode(0x2026)
const cutFooter = (folder: string): string => `  gpt-5.5 medium ${DOT} ${folder}${CUT} ${MODE}`
const LINUX_LONG = 'a-folder-name-long-enough-that-the-foote'
const MACOS_TEMP = '/private/var/folders/td/609dj45d7gl546wl1mn7dsbh0000gn/T/'
const WINDOWS_TEMP = String.raw`~\AppData\Local\Temp` + '\\'
const WINDOWS_LONG = String.raw`\a-folder-name-long-enoug`
const CUT_FOOTERS: ReadonlyArray<readonly [string, string]> = [
  ['Linux, 0.153.4', cutFooter(`/tmp/ccc-vitest-57394423-Wg0YcD/ccc-turn-y63Znv/${LINUX_LONG}`)],
  ['Linux, 0.155.1', cutFooter(`/tmp/ccc-vitest-38c79871-Z34Wzg/ccc-turn-sPETws/${LINUX_LONG}`)],
  ['Windows, 0.153.4', cutFooter(`${WINDOWS_TEMP}ccc-vitest-b94c05f8-SRPzo2${String.raw`\ccc-turn-YGgUPP`}${WINDOWS_LONG}`)],
  ['Windows, 0.155.1', cutFooter(`${WINDOWS_TEMP}ccc-vitest-9d29475e-3q7fmP${String.raw`\ccc-turn-PIH8Zl`}${WINDOWS_LONG}`)],
  ['macOS, 0.153.4', cutFooter(`${MACOS_TEMP}ccc-vitest-679dee71-Wz8VDJ/ccc-`)],
  ['macOS, 0.155.1', cutFooter(`${MACOS_TEMP}ccc-vitest-70ebc250-PMyxFb/ccc-`)],
]

describe.each(CUT_FOOTERS)('Plan mode after a folder Codex cut, as recorded on %s', (_name, footer) => {
  const screen = [plain(`${P} p11 probe hold-question-long-1 go`), plain(`${String.fromCharCode(0x2022)} Working (1s ${String.fromCharCode(0x2022)} esc to interrupt)`), EMPTY, plain(footer)]

  it('is read by every reader of Plan mode', () => {
    expect(footer).toHaveLength(118)
    expect(codexPlanModeOnScreen(screen)).toBe(true)
    expect(codexFooterReading(screen)?.planMode).toBe(true)
  })
})

describe('a folder whose own name ends in the words', () => {
  it('is not Plan mode, also where the footer fills the row', () => {
    const head = `  gpt-5.5 medium ${DOT} /tmp/`
    const tail = `/the ${MODE}`
    const screen = [plain(RULE), EMPTY, plain(RULE), plain(`${head}${'x'.repeat(118 - head.length - tail.length)}${tail}`)]
    expect(codexPlanModeOnScreen(screen)).toBe(false)
    expect(codexFooterReading(screen)?.planMode).toBe(false)
  })
})

// 2.1.3-beta.43: a text held in the prompt that is gone from it was sent only when it stands as a new message above.
describe('the messages above the prompt that are a text (codexSentCount)', () => {
  const SHORT = "p19 short: print the probe's short reply"
  it.each(['codex-macos-queue-hint', 'codex170-macos-queue-hint'])('counts a sent message as recorded, never the draft (%s)', (name) => {
    const { lines } = lastScreen(name)
    expect(codexSentCount(lines, SHORT)).toBe(1)
    expect(codexSentCount(lines, DRAFT)).toBe(0)
    expect(codexSentCount(lines, `${SHORT} and more`)).toBe(0)
    expect(codexSentCount(lines, 'p19 short')).toBe(0)
  })

  const composer = [plain(''), EMPTY, plain(FOOTER_ONE.text)]
  it('joins the rows a long message wraps onto, and counts each time it stands there', () => {
    const message = [plain(`${P} carry on please and`), plain('  keep the change'), plain('  small')]
    expect(codexSentCount([...message, plain(''), ...message, ...composer], 'carry on please and keep the change small')).toBe(2)
  })

  it('a message with more on the next row is another text', () => {
    expect(codexSentCount([plain(`${P} carry on`), plain('  and more'), ...composer], 'carry on')).toBe(0)
  })

  it('reads nothing without a screen, a text or a composer', () => {
    expect(codexSentCount(null, 'x')).toBe(0)
    expect(codexSentCount([plain(`${P} x`), ...composer], '  ')).toBe(0)
    expect(codexSentCount([plain('  nothing here')], 'x')).toBe(0)
  })
})

// 2.1.3-beta.43: the rows of macOS, Codex 0.157.1, as probe P19 recorded them (CI run 51388619486, probe-p19-macos-latest:
// launches queue-reply, queue-enter and queue-tab): the composer rows, what stands above them and under them.
describe('a draft after the reply, and one sent or queued mid-reply, as recorded on macOS', () => {
  const at = (launch: string) => plain(`  p19-probe default ${DOT} /private/var/folders/td/609dj45d7gl546wl1mn7dsbh0000gn/T/p19-KgZeiq/codex-pty-${launch}-1/work`)
  const WARNING = plain(`${' '.repeat(95)}${String.fromCharCode(0x26a0)} 1 warning ${DOT} f2 to view`)
  const SHORTCUTS = plain(`  ? for shortcuts${' '.repeat(78)}${String.fromCharCode(0x26a0)} 1 warning ${DOT} f2 to view`)
  const BULLET = String.fromCharCode(0x2022)
  const ITEM = `  ${String.fromCharCode(0x21b3)} ${DRAFT}`
  const under = (launch: string) => [EMPTY, at(launch), SHORTCUTS]
  const line = plain('  p19 line 048 of 300: the quick brown fox jumps over the lazy dog')

  it('after the reply the draft still stands and the prompt reads ready, so its Enter follows', () => {
    const screen = [plain('  p19 line 300 of 300: the quick brown fox jumps over the lazy dog'), plain(`${P} ${DRAFT}`), at('queue-reply'), WARNING]
    expect(readCodexScreen(screen, null, { title: 'work' })).toEqual({ screen: 'ready', text: DRAFT })
    expect(codexTextTyped(screen, DRAFT, null, 'work')).toBe(true)
    expect(codexSentCount(screen, DRAFT)).toBe(0)
  })

  it('Enter mid-reply: the message waits for the next tool call, and counts as sent', () => {
    const screen = [line, plain(`${BULLET} Messages to be submitted after next tool call (press esc to interrupt and send immediately)`), plain(ITEM), ...under('queue-enter')]
    expect(codexSentCount(screen, DRAFT)).toBe(1)
    expect(codexSentCount(screen, 'p19 queued')).toBe(0)
  })

  it('Tab mid-reply: the message is queued, the hint under it no part of it', () => {
    const screen = [line, plain(`${BULLET} Queued follow-up inputs`), plain(ITEM), plain(`    ${String.fromCharCode(0x2325)}+${String.fromCharCode(0x2191)} edit last queued message`), ...under('queue-tab')]
    expect(codexSentCount(screen, DRAFT)).toBe(1)
  })

  // Codex 0.170.0 on macOS (CI run 51388657728, probe-p19-macos-latest): Enter mid-reply shows the message at once,
  // and the edit hint under a queued one names other keys.
  it('0.170.0: Enter mid-reply puts the message above the reply at once', () => {
    const reply = (n: string) => plain(`  p19 line ${n} of 300: the quick brown fox jumps over the lazy dog`)
    const screen = [reply('034'), plain(''), plain(''), plain(`${P} ${DRAFT}`), plain(''), plain(''), reply('001'), plain(''), EMPTY, at('queue-enter'), plain('  p19 probe: print the probe\'s lines'), plain(`  ${ARROW} for agents ${DOT} ? for shortcuts`)]
    expect(codexSentCount(screen, DRAFT)).toBe(1)
  })

  it('0.170.0: a queued message counts with its own edit hint under it', () => {
    const hint = plain(`    ${String.fromCharCode(0x21e7)}${ARROW} edit last queued message`)
    expect(codexSentCount([line, plain(`${BULLET} Queued follow-up inputs`), plain(ITEM), hint, ...under('queue-tab')], DRAFT)).toBe(1)
  })

  it('two queued messages are two, and a longer one is another text', () => {
    const queued = (rows: ScreenLine[]) => [plain(`${BULLET} Queued follow-up inputs`), ...rows, ...under('queue-tab')]
    expect(codexSentCount(queued([plain(ITEM), plain(ITEM)]), DRAFT)).toBe(2)
    expect(codexSentCount(queued([plain(ITEM), plain('    and more')]), DRAFT)).toBe(0)
  })
})
