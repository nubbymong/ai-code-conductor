/**
 * #880: the app types into a Codex tab unless something is really in the way.
 * The prompt is the last row with Codex's glyph, standing on its footer
 * ("<model> <level> · ..."); what stands beside or under the footer is not
 * looked at. A question, a list, or the user's own text stay reasons.
 *
 * Screens: the shape the conformance job recorded on Codex 0.179.0 (a reply
 * done: the composer, a blank row, the footer, the row under it), at 120
 * columns. The words under the footer are Codex's own (footer.rs at
 * rust-v0.179.0, goal_status_indicator_line and the status line's right
 * marks), and one Codex does not have.
 */
import { describe, expect, it } from 'vitest'
import { Terminal } from '@xterm/headless'
import {
  codexCommandTyped, codexComposerDraft, codexComposerRows, codexDialogShown, codexListShown, codexTextTyped,
  codexFootedReads, codexPromptBoxText, codexQuestionReading, readCodexScreen, readXtermScreen, type ScreenLine,
} from '../../../src/shared/codex-screen'
import { pasteShown } from '../../helpers/codex-paste-shown'
import { STATUS_PANEL_ROWS } from '../../helpers/codex-status-panel'

const WIDTH = 120
const DOT = '\u00b7'
const GLYPH = '\u203a'
const INFINITY = '\u221e'
const WARNING = '\u26a0'
const ARROW = '\u2190'
const FOOTER = `  GPT-5.5 default ${DOT} C:\\Users\\alex\\projects\\demo`

const line = (text: string): ScreenLine => ({ text, typed: text, width: WIDTH, end: text.length })
/** The composer's placeholder: its glyph typed, the words dim. */
const placeholder = (): ScreenLine => ({ text: `${GLYPH} Ask Codex to do anything`, typed: GLYPH, width: WIDTH, end: 26 })
/** `right` at the right of `left`, `margin` cells from the edge. */
const at = (left: string, right: string, margin: number): string => left + ' '.repeat(Math.max(1, WIDTH - margin - left.length - right.length)) + right

const MARKS: ReadonlyArray<[string, string]> = [
  ['a goal being pursued', 'Pursuing goal (12m)'],
  ['a goal paused', 'Goal paused (/goal resume)'],
  ['a goal stalled', 'Goal stalled (/goal resume)'],
  ['a goal at a usage limit', 'Goal hit usage limits (/goal resume)'],
  ['a goal unmet', 'Goal unmet (41K tokens)'],
  ['a goal abandoned', 'Goal abandoned'],
  ['a goal achieved', 'Goal achieved (1h 2m)'],
  ['Persistent mode', `${INFINITY} Persistent`],
  ['Persistent mode with its time', `${INFINITY} Persistent (3m)`],
  ['Sleeping', `${INFINITY} Sleeping`],
  ['IDE context', 'IDE context'],
  ['a side conversation', `Side from main thread ${DOT} Esc to return`],
  ['a mark Codex does not have', 'Zorbling gently (quux)'],
]

const head = [line('  >_ OpenAI Codex (v0.179.0)'), line(''), line('\u2022 p11 ok'), line('')]
/** A screen with the composer `composer`, the footer `footer` and `under`. */
const screen = (composer: ScreenLine[], footer: string | null, under: string[] = []): ScreenLine[] =>
  [...head, ...composer, line(''), ...(footer === null ? [] : [line(footer)]), ...under.map(line)]

/** Where a mark can stand: alone under the footer, beside a hint, or at the right of the footer. */
const places = (mark: string): ReadonlyArray<[string, (composer: ScreenLine[]) => ScreenLine[]]> => [
  ['alone under the footer', (c) => screen(c, FOOTER, [at('', mark, 1)])],
  ['beside the hint under the footer', (c) => screen(c, FOOTER, [at(`  ${ARROW} for agents ${DOT} ? for shortcuts`, mark, 1)])],
  ['with the warning count under the footer', (c) => screen(c, FOOTER, [at('', `${mark} ${DOT} ${WARNING} 1 warning ${DOT} f2 to view`, 1)])],
  ['at the right of the footer', (c) => screen(c, at(FOOTER, mark, 2))],
]

describe.each(MARKS)('#880: %s', (_name, mark) => {
  it.each(places(mark))('%s is no reason: the empty prompt reads ready', (_place, at_) => {
    const lines = at_([placeholder()])
    expect(readCodexScreen(lines).screen).toBe('ready')
    expect(readCodexScreen(lines).text).toBe('')
    expect(codexComposerDraft(lines)).toBe('')
    expect(codexComposerRows(lines)).toBe(1)
    expect(codexListShown(lines)).toBe(false)
  })

  it.each(places(mark))('%s: a typed command, text and picture are read at the prompt', (_place, at_) => {
    expect(codexCommandTyped(at_([line(`${GLYPH} /model`)]), '/model')).toBe(true)
    expect(codexTextTyped(at_([line(`${GLYPH} carry on please`)]), 'carry on please')).toBe(true)
    expect(pasteShown(at_([line(`${GLYPH} [Pasted Content 1200 chars]`)]), 1200)).toBe(true)
    expect(codexComposerDraft(at_([line(`${GLYPH} [Image #1] `)]))).toBe('[Image#1]')
  })

  it.each(places(mark))('%s: the user\'s own text is still a reason', (_place, at_) => {
    const lines = at_([line(`${GLYPH} half a thought`), line('  on its second row')])
    expect(readCodexScreen(lines).text).not.toBe('')
    expect(codexComposerDraft(lines)).toBe('halfathoughtonitssecondrow')
    expect(codexTextTyped(lines, 'another')).toBe(false)
  })

  it.each([
    ['an approval', ['  Would you like to run the following command?', '', `  $ echo hi`, '', `${GLYPH} 1. Yes, proceed (y)`, '  2. No, and tell Codex what to do differently (esc)', '', '  Press enter to confirm or esc to cancel']],
    ['a question with choices', ['  Question 1/1 (1 unanswered)', '  Which one?', '', `${GLYPH} 1. First`, '  2. Second', '', `  tab to add notes | enter to submit answer | esc to interrupt`]],
    ['its note field', [`  1. First`, '', `${GLYPH} Add notes`, '', `  tab or esc to clear notes | enter to submit answer`]],
    ['the plan question', ['  Implement this plan?', '', `${GLYPH} 1. Yes, implement this plan`, '  2. No, stay in Plan mode', '', '  Press enter to confirm or esc to go back']],
  ])('%s over it is a question: nothing is typed', (_q, rows) => {
    const lines = [...head, ...rows.map(line), line(''), line(at('', mark, 1))]
    expect(readCodexScreen(lines).screen).toBe('blocked')
    expect(codexComposerDraft(lines)).toBeNull()
  })
})

describe('#880: a list is a reason too', () => {
  const picker = [...head, line('  Select Model and Effort'), line(''), line(`${GLYPH} 1. gpt-5.5 (current)`), line('  2. gpt-5.4'), line(''), line(`  enter select ${DOT} esc back`)]
  it('the model picker is a list, not a prompt', () => {
    expect(codexListShown(picker)).toBe(true)
    expect(readCodexScreen(picker).screen).not.toBe('ready')
  })
  it('a numbered list with no key hint is a list too', () => {
    const lines = [...head, line('  Pick one'), line(''), line(`${GLYPH} 1. First`), line('  2. Second'), line('')]
    expect(codexListShown(lines)).toBe(true)
    expect(readCodexScreen(lines).screen).not.toBe('ready')
  })
  it('a numbered draft on its footer is the user\'s text, not a list', () => {
    const lines = screen([line(`${GLYPH} 1. do this`), line('  2. then that')], FOOTER)
    expect(codexListShown(lines)).toBe(false)
    expect(codexComposerDraft(lines)).toBe('1.dothis2.thenthat')
  })
})

describe('#880: with no footer of Codex\'s shape, only a question, a list or text stops it', () => {
  const statusLine = '  main  42% used'
  it('the composer between blank rows over another status line reads ready', () => {
    const lines = screen([placeholder()], statusLine)
    expect(readCodexScreen(lines).screen).toBe('ready')
    expect(codexComposerDraft(lines)).toBe('')
    expect(codexCommandTyped(screen([line(`${GLYPH} /compact`)], statusLine), '/compact')).toBe(true)
    expect(codexTextTyped(screen([line(`${GLYPH} carry on`)], statusLine), 'carry on')).toBe(true)
  })
  it('words of the user\'s past a blank row under the text are more in the box than the text', () => {
    const lines = screen([line(`${GLYPH} carry on`), line(''), line('  and delete the folder')], statusLine)
    expect(codexTextTyped(lines, 'carry on')).toBe(false)
    expect(codexTextTyped(screen([line(`${GLYPH} carry on`)], statusLine), 'carry on')).toBe(true)
  })
  it('between its two rules as well', () => {
    const rule = '\u2500'.repeat(WIDTH)
    expect(readCodexScreen([...head, line(rule), placeholder(), line(rule), line(statusLine)]).screen).toBe('ready')
  })
  it('a row directly under an empty glyph row is no empty prompt', () => {
    const lines = [...head, line(`${GLYPH}`), line('  something drawn under it'), line(''), line(statusLine)]
    expect(readCodexScreen(lines).text).not.toBe('')
  })
  it('the reply above, with no composer drawn under it, is not typed into', () => {
    const lines = [...head, line(`${GLYPH} an earlier prompt`), line('\u2022 still replying')]
    expect(readCodexScreen(lines).screen).not.toBe('ready')
  })
})

describe('#880: shell mode is the user\'s own', () => {
  it('a composer in shell mode is never empty', () => {
    for (const composer of ['!', '! ls']) {
      const lines = screen([line(composer)], FOOTER, [at('', 'Shell mode', 1)])
      expect(readCodexScreen(lines).screen).toBe('ready')
      expect(readCodexScreen(lines).text).not.toBe('')
      expect(codexComposerDraft(lines)).not.toBe('')
    }
  })
})

// Codex draws a composer before its session takes anything (startup_draft.rs
// at rust-v0.179.0): the header, the folder or "loading", and no footer. The
// frames are Codex's own snapshots of it.
describe('#880: Codex\'s own start screen is not a prompt yet', () => {
  const frame = (rows: string[]): ScreenLine[] => rows.map((r) => (r === '@' ? placeholder() : line(r)))
  const HEADER = '  >_ OpenAI Codex (v0.179.0)'
  const tail = ['', '  ? for shortcuts']
  const LOADING: ReadonlyArray<[string, string[]]> = [
    ['loading', ['', HEADER, '     loading', '', '', '@', ...tail]],
    ['resuming', ['', HEADER, '     loading', `  Resuming session\u2026`, '', '@', ...tail]],
    ['forking, a text typed', ['', HEADER, '     loading', `  Forking session\u2026`, '', `${GLYPH} draft while loading`, '']],
    ['waiting for the start', ['', HEADER, '     loading', '', '', `${GLYPH} first line`, '  second line', '', '  Waiting for startup  \u00b7 esc cancel']],
    ['18 columns', ['', '  >_ OpenAI Codex\u2026', '     loading', '', '', `${GLYPH} first startup`, '  line', '']],
  ]
  const KNOWN = ['', HEADER, '     workspace', '', '', '@', ...tail]

  it.each(LOADING)('%s: starting, and says nothing of a question', (_name, rows) => {
    expect(readCodexScreen(frame(rows)).screen).toBe('starting')
    expect(readCodexScreen(frame(rows), null, { startOver: true }).screen).toBe('starting')
    expect(codexQuestionReading(frame(rows)).shows).toBeNull()
  })

  it('the folder known and no footer yet: starting, unless a door has waited it out', () => {
    expect(readCodexScreen(frame(KNOWN)).screen).toBe('starting')
    expect(readCodexScreen(frame(KNOWN), null, { startOver: true }).screen).toBe('ready')
  })

  it.each<[string, string[]]>([
    ['a new session with its footer', ['', HEADER, '     workspace', '', '', '@', '', FOOTER]],
    ['no model footer, after a reply', ['', HEADER, '     workspace', '', `${GLYPH} hi`, '', '\u2022 ok', '', '@', ...tail]],
    ['the word quoted in a reply', ['', HEADER, '     workspace', '', '\u2022 it says', '     loading', '', '@', '', FOOTER]],
  ])('%s reads ready', (_name, rows) => {
    expect(readCodexScreen(frame(rows)).screen).toBe('ready')
  })
})

// Codex centres its confirmation popups on the whole window, over the prompt
// and its footer (app/owned_transcript.rs paint_centered_dialog). The rows are
// Codex's own snapshots of them.
describe('#880: a centred dialog is a question', () => {
  const ESC = `enter select ${DOT} esc back`
  const DIALOGS: ReadonlyArray<[string, string[]]> = [
    ['resume a paused goal', ['  Resume paused goal?', '  Goal: Keep improving the bare goal command until it feels calm and', '  useful.', '', `${GLYPH} 1. Resume goal   Mark it active and continue when idle`, '  2. Leave paused  Keep it paused; use /goal resume later', '', `  ${ESC}`]],
    ['replace a goal', ['  Replace goal?', '  New objective: New goal', '', `${GLYPH} 1. Replace current goal  Set the new objective and start it now`, '  2. Cancel                Keep the current goal', '', `  ${ESC}`]],
    ['stop and retry, the second choice marked', ['  Stop this attempt and retry?', '', '  This will stop the current attempt and retry in a new thread. Any', '  file changes or other actions already taken will remain.', '', '  1. Keep waiting', `${GLYPH} 2. Stop and retry`]],
  ]
  /** The window at `cols`, the dialog over it where Codex centres one. */
  const window = (cols: number, dialog: string[]): ScreenLine[] => {
    const rows = Array.from({ length: 30 }, () => '')
    rows[2] = '\u2022 p11 ok'
    rows[26] = `${GLYPH} Ask Codex to do anything`
    rows[28] = FOOTER
    const width = Math.max(Math.min(cols - 4, 72), Math.min(cols, 8))
    const x = (cols - width) >> 1
    dialog.forEach((t, k) => {
      const y = 8 + k
      rows[y] = rows[y].padEnd(x).slice(0, x) + t.padEnd(width).slice(0, width) + rows[y].slice(x + width)
    })
    return rows.map((r) => r.replace(/ +$/, '')).map((text) => ({ text, typed: text.startsWith(`${GLYPH} Ask Codex`) ? GLYPH : text, width: cols, end: text.length || undefined }))
  }

  describe.each(DIALOGS)('%s', (_name, rows) => {
    it.each([40, 80, 120, 245])('at %i columns: blocked, a question, and nothing is confirmed in it', (cols) => {
      const lines = window(cols, rows)
      expect(readCodexScreen(lines).screen).toBe('blocked')
      expect(codexQuestionReading(lines)).toEqual({ shows: 'question', unhooked: true })
      expect(codexComposerDraft(lines)).toBeNull()
    })
  })

  // A wide character is one letter for two columns, so the dialog's column is not its place in the row's text.
  // The window is drawn by the terminal the app reads with: a Japanese reply on every row, then the dialog over it.
  const overWide = async (cols: number, dialog: string[], lead: string): Promise<ScreenLine[]> => {
    const term = new Terminal({ cols, rows: 30, allowProposedApi: true })
    const width = Math.max(Math.min(cols - 4, 72), Math.min(cols, 8))
    const x = (cols - width) >> 1
    const said = `${lead}${'\u65e5\u672c\u8a9e\u306e\u8fd4\u4fe1\u3067\u3059\u3002'.repeat(40)}`
    let out = ''
    for (let y = 2; y < 24; y++) {
      // As many letters as fit the row: two columns each, after the lead.
      out += `\u001b[${y + 1};1H${[...said].slice(0, lead.length + ((cols - lead.length) >> 1)).join('')}`
    }
    out += `\u001b[27;1H${GLYPH} \u001b[2mAsk Codex to do anything\u001b[0m\u001b[29;1H${FOOTER}`
    dialog.forEach((t, k) => { out += `\u001b[${9 + k};${x + 1}H${t.padEnd(width).slice(0, width)}` })
    await new Promise<void>((done) => term.write(out, done))
    const lines = readXtermScreen(term)
    term.dispose()
    return lines
  }
  describe.each(DIALOGS)('%s over a reply in wide characters', (_name, rows) => {
    it.each([80, 120, 200])('at %i columns, on an even and an odd column', async (cols) => {
      for (const lead of ['', 'a']) {
        const lines = await overWide(cols, rows, lead)
        expect(codexDialogShown(lines), `lead "${lead}"`).toBe(true)
        expect(readCodexScreen(lines).screen).toBe('blocked')
        expect(codexQuestionReading(lines)).toEqual({ shows: 'question', unhooked: true })
        expect(codexComposerDraft(lines)).toBeNull()
      }
    })
  })

  it('a numbered list of a reply in wide characters is still none', async () => {
    const lines = await overWide(120, ['  1. Resume goal', '  2. Leave paused'], '')
    expect(codexDialogShown(lines)).toBe(false)
    expect(readCodexScreen(lines).screen).toBe('ready')
  })

  it.each<[string, string[]]>([
    ['a numbered list in a reply', ['\u2022 Two ways:', '  1. Resume goal', '  2. Leave paused']],
    ['the user\'s own numbered message', [`${GLYPH} 1. do this`, '  2. then that']],
    ['one marked number alone', [`    ${GLYPH} 1. Resume goal`, '', '    nothing beside it']],
  ])('%s does not count', (_name, said) => {
    const lines = [...said, '', `${GLYPH} Ask Codex to do anything`, '', FOOTER].map((text): ScreenLine => ({ text, typed: text.startsWith(`${GLYPH} Ask Codex`) ? GLYPH : text, width: 80, end: text.length || undefined }))
    expect(readCodexScreen(lines).screen).toBe('ready')
    expect(codexQuestionReading(lines).shows).toBe('none')
  })
})

// A list's marked row is no composer to the readers that confirm a text either.
describe('#880: a list is not a prompt to the readers that confirm', () => {
  const list = ['', '  Select Model', '', `${GLYPH} 1. Alpha`, '  2. Beta', '', `  enter select ${DOT} esc back`].map(line)

  it('reads as a list, and nothing is read as typed into it', () => {
    expect(codexListShown(list)).toBe(true)
    expect(codexTextTyped(list, '1. Alpha 2. Beta')).toBe(false)
    expect(codexComposerDraft(list)).toBeNull()
  })
})

// With no footer under it, a draft goes on past its blank lines: what the user
// typed is drawn bright, what Codex writes under the prompt is dim.
describe('#880: a draft with blank lines and no footer', () => {
  const dim = (text: string): ScreenLine => ({ text, typed: '', width: WIDTH, end: text.length })
  const HINT = dim('  ? for shortcuts')
  const top = [line(''), line('  >_ OpenAI Codex (v0.179.0)'), line(''), line('\u2022 p11 ok'), line('')]

  it.each<[string, ScreenLine[]]>([
    ['the first line empty', [line(GLYPH), line(''), line('  my words')]],
    ['the first two empty', [line(GLYPH), line(''), line(''), line('  my words')]],
  ])('%s: the text is read, not an empty prompt', (_name, composer) => {
    const lines = [...top, ...composer, line(''), HINT]
    expect(codexComposerDraft(lines)).toBe('mywords')
    expect(readCodexScreen(lines).text).toBe('my words')
  })

  it.each<[string, ScreenLine]>([['dim', dim('  ~/demo')], ['bright', line('  ~/demo')]])('an empty prompt over a %s row under it stays empty', (_name, under) => {
    const lines = [...top, placeholder(), line(''), under, line('')]
    expect(codexComposerDraft(lines)).toBe('')
    expect(readCodexScreen(lines)).toMatchObject({ screen: 'ready', text: '' })
  })
})

// Codex redraws in parts: a read can catch only the beginning of its dim placeholder. That is no reading of the box:
// never the user's own text, never an empty prompt.
describe('#880: a placeholder drawn only in part is no reading', () => {
  const drawn = (words: string, typed = GLYPH): ScreenLine[] => screen([{ text: `${GLYPH} ${words}`, typed, width: WIDTH, end: words.length + 2 }], FOOTER)

  it.each(['A', 'Ask Codex t', 'Ask Codex to do anythin', 'Ask a follow-up q'])('"%s", dim: no draft, no box text, and the typing looks again', (words) => {
    const lines = drawn(words)
    expect(codexComposerDraft(lines)).toBeNull()
    expect(codexPromptBoxText(lines)).toBeNull()
    expect(codexFootedReads()(lines)).toBeNull()
    expect(readCodexScreen(lines).text, 'and it is not read as an empty prompt').toBe(words)
  })

  it('the same words bright are the user\'s own text', () => {
    const lines = drawn('Ask Codex t', `${GLYPH} Ask Codex t`)
    expect(codexComposerDraft(lines)).toBe('AskCodext')
    expect(codexPromptBoxText(lines)).toBe('AskCodext')
    expect(codexFootedReads()(lines)).toBe(lines)
  })
})

// #868: once a composer was seen on its footer, one with none is a half-drawn screen, except where Codex itself put
// something in the footer's place.
describe('#880: a composer with no footer after one was seen', () => {
  const bare = (composer: string, under: string[] = []): ScreenLine[] => screen([line(composer)], null, under)
  const reads = () => { const read = codexFootedReads(); read(screen([placeholder()], FOOTER)); return read }

  it('is no reading', () => {
    expect(reads()(bare(`${GLYPH} carry on`))).toBeNull()
  })

  it.each<[string, ScreenLine[], boolean]>([
    ['Codex says it is asking', bare(`${GLYPH} carry on`), true],
    ['a command\'s popup stands in its place', bare(`${GLYPH} /`, ['  /model        choose what model to use', '  /permissions  choose what Codex is allowed to do']), false],
    ['the queue hint stands in its place', bare(`${GLYPH} carry on`, ['  tab to queue message']), false],
  ])('is read where %s', (_what, lines, asked) => {
    expect(reads()(lines, asked)).toBe(lines)
  })
})

// In a very narrow pane the queue hint in the footer's place is shorter, or has one space before the context left. It is
// the composer's footer there all the same, which Needs you goes by: the composer is on screen and nothing is asked.
// Mutant: the older footer pattern, "tab to queue message" and two spaces: no reading.
describe('#880: the narrow queue hint with the context left is the row the prompt stands on', () => {
  const narrow = (text: string): ScreenLine => ({ text, typed: text, width: 40, end: text.length })
  const rows = (queueRow: string): ScreenLine[] => [narrow('\u2022 Working (2s \u2022 esc to interrupt)'), narrow(''), narrow(`${GLYPH} carry on`), narrow(''), narrow(queueRow)]

  it.each([
    ['one space before the context left', '  tab to queue message 98% context left'],
    ['the short hint with Plan mode', `  tab to queue ${DOT} Plan mode 98% context left`],
  ])('%s: nothing is asked, and the prompt is on screen', (_what, queueRow) => {
    expect(codexQuestionReading(rows(queueRow))).toEqual({ shows: 'none', composer: true })
  })
})

// A goal tab whose prompt is read with no question on it answers none, so a
// mark the user answered may clear. Codex's own report that it is asking is
// held by the attention source, above any screen.
describe('#880: a goal tab at its prompt answers no question', () => {
  const goals = MARKS.filter(([name]) => name.startsWith('a goal'))
  it.each(goals.flatMap(([name, mark]) => places(mark).map(([where, make]) => [name, where, make] as const)))('%s, %s', (_name, _where, make) => {
    expect(codexQuestionReading(make([placeholder()]))).toEqual({ shows: 'none', composer: true })
  })
})

describe('#880: a prompt with no footer is read to the end of what stands in it', () => {
  const typed = (rows: string[], text: string): boolean => codexTextTyped(screen(rows.map((r) => line(r)), null), text)

  it('the app\'s text alone is typed, on one row, wrapped, and with a blank line in it', () => {
    expect(typed([`${GLYPH} carry on please`], 'carry on please')).toBe(true)
    expect(typed([`${GLYPH} carry on`, '  please'], 'carry on please')).toBe(true)
    expect(typed([`${GLYPH} carry on`, '', '  please'], 'carry on\n\nplease')).toBe(true)
  })

  it('the user\'s own words on the row under it keep the Enter back', () => {
    expect(typed([`${GLYPH} carry on please`, '  and my own words'], 'carry on please')).toBe(false)
    expect(typed([`${GLYPH} carry on`, '', '  please', '  and my own words'], 'carry on\n\nplease')).toBe(false)
  })
})

// 2.1.3-beta.44: a panel Codex opens over its composer (/status in 0.180.0) is a list: its rows take the keys.
describe('a panel of Codex\'s own with its key hints on the bottom row', () => {
  const panel = STATUS_PANEL_ROWS.map(line)

  it('reads as a list: no prompt, and the conversation above it is not the text at the prompt', () => {
    expect(codexListShown(panel)).toBe(true)
    expect(readCodexScreen(panel).screen).toBe('no-prompt')
    expect(codexComposerDraft(panel)).toBeNull()
    expect(codexDialogShown(panel)).toBe(false)
  })

  it.each(['esc close', 'esc back', 'esc exit'])('a bottom row of hints parted by dots that ends in "%s"', (last) => {
    expect(codexListShown([...panel.slice(0, -1), line(`  c copy all ${DOT} ${last}`)])).toBe(true)
  })

  it.each<[string, string]>([
    ['one hint alone', '  esc close'],
    ['words after it', `  c copy all ${DOT} esc close the panel`],
    ['no dot before it', '  press esc close'],
  ])('%s does not count', (_name, bottom) => {
    expect(codexListShown([...panel.slice(0, -1), line(bottom)])).toBe(false)
  })

  it('the user\'s own words at a composer with its footer stay a text', () => {
    for (const composer of [[line(`${GLYPH} press q ${DOT} esc close`)], [line(`${GLYPH} a long line that says`), line(`  press q ${DOT} esc close`)]]) {
      const lines = screen(composer, FOOTER)
      expect(codexListShown(lines)).toBe(false)
      expect(readCodexScreen(lines).screen).toBe('ready')
      expect(readCodexScreen(lines).text).toContain('esc close')
    }
  })
})
