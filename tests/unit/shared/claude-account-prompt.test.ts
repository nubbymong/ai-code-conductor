// 2.1.3-beta.31, planning #533 (plan 3.3, L5.3 and L5.4): Claude Code's
// "This session belongs to another account" prompt, read from a tab's screen
// rows, and the words the tab shows while it is up and when Claude Code
// ended at it.
//
// The rows: the prompt's strings and its dialog code from the Claude Code
// 2.1.337 build (title "This session belongs to another <kind>", dim
// "Started as" and "Logged in as"/"Using" rows, a select with its indexes
// hidden, answers in the order Exit, Change login, Copy, Continue and don't
// ask again), drawn in the row shapes of the folder-trust dialog a test VM
// recorded (claude-screens.ts TRUST: a pointer on the selected answer, the
// others dim, a blank row, then the key hint and nothing below it). Account
// names are made up. No live screen of this prompt has been recorded yet;
// that is an open point of the lane.
import { describe, it, expect } from 'vitest'
import { claudeAccountPromptEndNote, claudeAccountPromptNote, readClaudeAccountPrompt, type AccountPromptRow } from '../../../src/shared/claude-account-prompt'
import { MODEL_PICKER, READY, TRUST, BUSY, type Row } from './claude-screens'

const POINTER = '❯'
const NB = ' '
const H = '─'
const DOT = '·'
const BULLET = '●'
const ARROW = '→'
const SIDE = '│'

const plain = (text: string): Row => ({ text, typed: text })
const dim = (text: string): Row => ({ text, typed: '' })
/** A row whose first `upTo` cells are dim (a dim label, then its value). */
const dimLabel = (text: string, upTo: number): Row => ({ text, typed: ' '.repeat(upTo) + text.slice(upTo) })
const blank = (n: number): Row[] => Array.from({ length: n }, () => plain(''))
const rule = (width = 100): Row => plain(H.repeat(width))

/** What the resumed conversation left on screen above the prompt. */
const HISTORY: Row[] = [
  plain(`${POINTER} add a hello script`),
  plain(''),
  plain(`${BULLET} Write(hello.sh)`),
  plain('  Wrote 2 lines to hello.sh'),
  plain(''),
  plain(`${BULLET} Done. hello.sh prints "hello".`),
  plain(''),
]

const TITLE = plain(' This session belongs to another account')
const STARTED = dimLabel(' Started as    work-at-example', 15)
const LOGGED_IN = dimLabel(' Logged in as  home-at-example', 15)
const USING = dimLabel(' Using         API key (ANTHROPIC_API_KEY)', 15)
const HINT = plain(` Enter to confirm ${DOT} Esc to exit`)

/** The prompt after a Switch Account to a claude.ai sign-in that may copy: Exit selected. */
const PROMPT: Row[] = [
  ...HISTORY,
  rule(),
  TITLE,
  plain(''),
  STARTED,
  LOGGED_IN,
  plain(''),
  plain(` ${POINTER} Exit Claude Code`),
  dim('   Change login'),
  dim('   Copy to home-at-example and continue'),
  plain(''),
  HINT,
  ...blank(4),
]

/** The same with the pointer moved down to Copy. */
const PROMPT_ON_COPY: Row[] = [
  ...HISTORY, rule(), TITLE, plain(''), STARTED, LOGGED_IN, plain(''),
  dim('   Exit Claude Code'),
  dim('   Change login'),
  plain(` ${POINTER}${NB}Copy to home-at-example and continue`),
  plain(''), HINT,
]

/** An API key session (no Change login), its explanation, and the remembered pair offered. */
const PROMPT_API_KEY_REMEMBER: Row[] = [
  rule(), TITLE, plain(''), STARTED, USING, plain(''),
  plain(' To go back, exit, turn the API key on or off (shell, settings, or /config in a new session), then resume.'),
  plain(''),
  plain(` ${POINTER} Exit Claude Code`),
  dim('   Copy to API key and continue'),
  dim(`   Continue, and don't ask again for work-at-example ${ARROW} API key`),
  plain(''), HINT, ...blank(2),
]

/** A narrow pane: the copy answer and the key hint wrap. */
const PROMPT_NARROW: Row[] = [
  rule(30),
  plain(' This session belongs to another account'),
  plain(''),
  dimLabel(' Started as    work-at-example', 15),
  dimLabel(' Logged in as  home-at-example', 15),
  plain(''),
  plain(' > Exit Claude Code'),
  dim('   Change login'),
  dim('   Copy to'),
  dim('   home-at-example and continue'),
  plain(''),
  plain(' Enter to'),
  plain(` confirm ${DOT} Esc to`),
  plain(' exit'),
]

/** Drawn inside side borders. */
const PROMPT_IN_SIDES: Row[] = [
  plain('╭' + H.repeat(60) + '╮'),
  plain(`${SIDE} This session belongs to another account${' '.repeat(19)}${SIDE}`),
  plain(`${SIDE}${' '.repeat(60)}${SIDE}`),
  plain(`${SIDE} Started as    work-at-example${' '.repeat(29)}${SIDE}`),
  plain(`${SIDE} Logged in as  home-at-example${' '.repeat(29)}${SIDE}`),
  plain(`${SIDE}${' '.repeat(60)}${SIDE}`),
  plain(`${SIDE} ${POINTER} Exit Claude Code${' '.repeat(40)}${SIDE}`),
  plain(`${SIDE}   Copy to home-at-example and continue${' '.repeat(19)}${SIDE}`),
  plain('╰' + H.repeat(60) + '╯'),
  HINT,
]

/** Copy not allowed: Exit is the only answer. */
const PROMPT_EXIT_ONLY: Row[] = [rule(), TITLE, plain(''), STARTED, LOGGED_IN, plain(''), plain(` ${POINTER} Exit Claude Code`), plain(''), HINT]

/** The rows of the prompt as text, as someone would quote them. */
const QUOTED = [
  'This session belongs to another account',
  '',
  'Started as    work-at-example',
  'Logged in as  home-at-example',
  '',
  `${POINTER} Exit Claude Code`,
  '  Change login',
  '  Copy to home-at-example and continue',
  '',
  `Enter to confirm ${DOT} Esc to exit`,
]

describe('readClaudeAccountPrompt: the prompt on screen', () => {
  it('reads the answers and the selected one (Exit, as the prompt opens)', () => {
    expect(readClaudeAccountPrompt(PROMPT)).toEqual({ answers: ['exit', 'change-login', 'copy'], selected: 'exit' })
  })

  it('follows the pointer (a no-break space after it, as these builds draw it)', () => {
    expect(readClaudeAccountPrompt(PROMPT_ON_COPY)).toEqual({ answers: ['exit', 'change-login', 'copy'], selected: 'copy' })
  })

  it('an API key session: no Change login, the explanation above the answers, the remembered pair', () => {
    expect(readClaudeAccountPrompt(PROMPT_API_KEY_REMEMBER)).toEqual({ answers: ['exit', 'copy', 'continue-dont-ask'], selected: 'exit' })
  })

  it('a narrow pane: a wrapped answer and a wrapped key hint, the ">" pointer', () => {
    expect(readClaudeAccountPrompt(PROMPT_NARROW)).toEqual({ answers: ['exit', 'change-login', 'copy'], selected: 'exit' })
  })

  it('inside side borders', () => {
    expect(readClaudeAccountPrompt(PROMPT_IN_SIDES)).toEqual({ answers: ['exit', 'copy'], selected: 'exit' })
  })

  it('Exit alone when a copy is not allowed', () => {
    expect(readClaudeAccountPrompt(PROMPT_EXIT_ONLY)).toEqual({ answers: ['exit'], selected: 'exit' })
  })

  it('rows as bare text: the pointer still names the selected answer', () => {
    expect(readClaudeAccountPrompt(PROMPT.map((r) => r.text))).toEqual({ answers: ['exit', 'change-login', 'copy'], selected: 'exit' })
  })

  it('no pointer: the one answer drawn plain is the selected one; with no dimness known, none is', () => {
    const noPointer = PROMPT_ON_COPY.map((r) => ({ ...r, text: r.text.replace(`${POINTER}${NB}`, '  ') }))
    expect(readClaudeAccountPrompt(noPointer)).toEqual({ answers: ['exit', 'change-login', 'copy'], selected: 'copy' })
    expect(readClaudeAccountPrompt(noPointer.map((r) => r.text))).toEqual({ answers: ['exit', 'change-login', 'copy'], selected: null })
  })
})

describe('readClaudeAccountPrompt: text that quotes the prompt is not the prompt', () => {
  it('a conversation that quotes it, with Claude Code\'s own prompt box below', () => {
    const quotedInAnswer: Row[] = [
      ...HISTORY,
      plain(`${BULLET} Claude Code showed this:`),
      ...QUOTED.map((t) => plain(`  ${t}`)),
      plain(''),
      ...READY,
    ]
    expect(readClaudeAccountPrompt(quotedInAnswer)).toBeNull()
  })

  it('the same quote at the very bottom of what was printed, with only Claude Code\'s busy rows below', () => {
    const quotedWhileBusy: Row[] = [...QUOTED.map((t) => plain(`  ${t}`)), plain(''), ...BUSY]
    expect(readClaudeAccountPrompt(quotedWhileBusy)).toBeNull()
  })

  it('the prompt\'s text typed or pasted into Claude Code\'s own prompt box', () => {
    const typed: Row[] = [
      ...HISTORY, rule(),
      plain(`${POINTER}${NB}${QUOTED[0]}`),
      ...QUOTED.slice(1).map((t) => plain(`  ${t}`)),
      rule(),
      plain('  Opus 4.8 | demo@main | 5h 12% | v2.1.337'),
    ]
    expect(readClaudeAccountPrompt(typed)).toBeNull()
  })

  it('a quoted title is not a whole row (a bullet or a quote mark before it)', () => {
    for (const lead of [`${BULLET} `, '> ', '"', '  > ']) {
      const rows = [...PROMPT]
      rows[HISTORY.length + 1] = plain(`${lead}This session belongs to another account`)
      expect(readClaudeAccountPrompt(rows), lead).toBeNull()
    }
  })

  it('the account rows are needed: a title and answers alone are not the prompt', () => {
    expect(readClaudeAccountPrompt(PROMPT.filter((r) => r !== STARTED))).toBeNull()
    expect(readClaudeAccountPrompt(PROMPT.filter((r) => r !== LOGGED_IN))).toBeNull()
  })

  it('the answers must start with Exit and follow each other with nothing else between', () => {
    const copyFirst = [...PROMPT]
    const at = PROMPT.findIndex((r) => r.text.includes('Exit Claude Code'))
    ;[copyFirst[at], copyFirst[at + 2]] = [copyFirst[at + 2], copyFirst[at]]
    expect(readClaudeAccountPrompt(copyFirst)).toBeNull()
    const between = [...PROMPT.slice(0, at + 1), plain('  and then something else'), ...PROMPT.slice(at + 1)]
    expect(readClaudeAccountPrompt(between)).toBeNull()
    const twice = [...PROMPT.slice(0, at + 1), plain('   Exit Claude Code'), ...PROMPT.slice(at + 1)]
    expect(readClaudeAccountPrompt(twice)).toBeNull()
  })

  it('anything below the key hint means it is not the prompt', () => {
    expect(readClaudeAccountPrompt([...PROMPT, plain('  ? for shortcuts')])).toBeNull()
  })

  it('the title must be close above the answers', () => {
    const far = [...PROMPT.slice(0, HISTORY.length + 2), ...blank(30), ...PROMPT.slice(HISTORY.length + 2)]
    expect(readClaudeAccountPrompt(far)).toBeNull()
  })
})

describe('readClaudeAccountPrompt: other screens', () => {
  it('Claude Code\'s other dialogs and its prompt', () => {
    for (const [name, rows] of Object.entries({ READY, TRUST, MODEL_PICKER, BUSY })) {
      expect(readClaudeAccountPrompt(rows), name).toBeNull()
    }
  })

  it('the copy\'s own confirm that follows ("Copy this session to ...?") is not this prompt', () => {
    const confirm: Row[] = [
      rule(),
      plain(' Copy this session to home-at-example?'),
      plain(''),
      plain(' Continuing this conversation in a new account shares its history, including the files that Claude read, with that account.'),
      plain(''),
      plain(` ${POINTER} Go Back`),
      dim('   Copy'),
      plain(''),
      HINT,
    ]
    expect(readClaudeAccountPrompt(confirm)).toBeNull()
  })

  it('nothing, and rows of any shape, never throw', () => {
    expect(readClaudeAccountPrompt(null)).toBeNull()
    expect(readClaudeAccountPrompt(undefined)).toBeNull()
    expect(readClaudeAccountPrompt([])).toBeNull()
    expect(readClaudeAccountPrompt(blank(20))).toBeNull()
    expect(readClaudeAccountPrompt([null, undefined, 42, {}, { text: 7 }] as unknown as AccountPromptRow[])).toBeNull()
  })
})

describe('the words the tab shows', () => {
  it('while the prompt is up: one line per answer it shows, in its order, then that the app does not answer', () => {
    const note = claudeAccountPromptNote({ answers: ['exit', 'change-login', 'copy', 'continue-dont-ask'], selected: 'exit' })
    expect(note.title).toBe('Claude Code is asking which account this conversation belongs to')
    expect(note.lines).toHaveLength(5)
    expect(note.lines[0]).toMatch(/^Exit Claude Code: the session ends and nothing is sent\./)
    expect(note.lines[1]).toMatch(/^Change login: not advised in this tab\..*use Switch Account\.$/)
    expect(note.lines[2]).toMatch(/^Copy to the account and continue: .*Copying shares its history, including the files Claude read, with that account\.$/)
    // Review MINOR: as Claude Code's own words beside that answer say, continuing shares the history too.
    expect(note.lines[3]).toMatch(/^Continue, and don't ask again: .*Continuing shares its history, including the files Claude read, with this account\.$/)
    expect(note.lines[4]).toBe('The app does not answer this for you.')
  })

  it('names only the answers the prompt shows', () => {
    const note = claudeAccountPromptNote({ answers: ['exit', 'copy'], selected: 'exit' })
    expect(note.lines).toHaveLength(3)
    expect(note.lines.join(' ')).not.toContain('Change login')
  })

  it('the end note says why, and offers to switch back when the app knows where from', () => {
    const back = claudeAccountPromptEndNote('Work')
    expect(back).toMatch(/^Claude Code ended at its question about which account this conversation belongs to, so nothing was sent/)
    expect(back).toContain('Switch back to Work to carry on with it there, or start a new conversation')
    const unknown = claudeAccountPromptEndNote(null)
    expect(unknown).toMatch(/^Claude Code ended at its question/)
    expect(unknown).not.toContain('Switch back to')
    expect(unknown).toContain('Start a new conversation')
  })

  it('an account\'s name is the user\'s own text: no direction or control characters reach the note', () => {
    const note = claudeAccountPromptEndNote('Wo‮rk\u0007')
    expect(note).not.toMatch(/[‮\u0007]/)
    expect(claudeAccountPromptEndNote('   ')).not.toContain('Switch back to')
  })
})
