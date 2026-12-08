/**
 * planning #568 (2.1.3-beta.32, lane L18): Claude Code draws the session's own
 * name at the right end of the prompt box's top border. The reading took a
 * name there of at most 80 characters (BORDER_NAME), so on the owner's tab,
 * named 108 characters, no prompt box was found, and every prompt button and
 * Announce was refused, with a note that a question was on the screen. The
 * name is now read at any length the row holds, in the border's own shape (a
 * run of eight or more rules, a space, the name, a space, one to three rules).
 *
 * Here: the owner's screen (tests/unit/shared/claude-screens.ts
 * OWNER_LONG_NAME_TYPED), names of 79, 80, 81 and 120 characters and of the
 * row's full width, the shape's negative cases, and each other reader of the
 * same rule (the clipboard paste's reading, the update notice, the Watchdog,
 * the right-click input area). The doors (prompt buttons, Announce, canvas
 * markers, the held tab's reading) are in
 * tests/unit/main/claude-prompt-border-name.test.ts. Red with the 80-character
 * bound put back: every case that reads a name past 80 characters.
 */
import { describe, it, expect } from 'vitest'
import {
  TOP_BORDER_ROW_RE,
  claudeNotReadyWhyOf,
  claudePromptImages,
  claudeUpdateInstalled,
  readClaudeScreenWhy,
  CLAUDE_NOT_READY_WHYS,
} from '../../../src/shared/claude-screen'
import { canSendNow, contentTailRange, detectOverload } from '../../../src/main/watchdog/patterns'
import { isClickOnInputArea } from '../../../src/renderer/utils/terminalInput'
import * as S from './claude-screens'
import { plain, type Row } from './claude-screens'

const H = '─'
const POINTER = '❯'
const NB = ' '
const texts = (rows: readonly Row[]): string[] => rows.map((r) => r.text)
const promptRowOf = (rows: readonly string[]): number => rows.findIndex((r) => r.startsWith(POINTER))
/** A session name of exactly `n` characters, with spaces inside it and none
 *  at either end. */
const nameOf = (n: number): string => {
  const s = 'Resume from the handover memory: read the RESUME PROMPT at the branch '.repeat(Math.ceil(n / 60) + 1).slice(0, n)
  return s.endsWith(' ') ? `${s.slice(0, -1)}x` : s
}
/** The widest row here, and the longest name it holds in the border's shape:
 *  eight rules, a space, the name, a space, one rule. */
const WIDE = 200
const FULL = WIDE - 11

describe('the owner\'s screen (planning #568)', () => {
  const rows = S.OWNER_LONG_NAME_TYPED
  // The prompt row (the history above holds a message the user sent).
  const at = rows.findIndex((r) => r.text.startsWith(`${POINTER}${NB}`))

  it('the fixture: the 108-character name at the right end of the top border, text at the prompt, the footer, a blank row, one background agent', () => {
    expect(S.OWNER_SESSION_NAME).toHaveLength(108)
    expect(rows[at - 1].text).toBe(`${H.repeat(49)} ${S.OWNER_SESSION_NAME} ${H}`)
    expect(rows[at].text).toBe(`${POINTER}${NB}${S.OWNER_PROMPT_TEXT}`)
    expect(rows[at + 1].text).toBe(H.repeat(160))
    expect(rows[at + 2].text).toMatch(/^ {2}⏵⏵ auto mode on · 2 background tasks · .+ · ↓ to manage$/)
    expect(rows[at + 3].text).toBe('')
    expect(rows[at + 4].text).toMatch(/^ {2}○ \S+ \S+ 0\/1 · 1m55s · ↓ 174\.3k tokens$/)
    expect(rows).toHaveLength(at + 5)
  })

  it('reads as the prompt box, ready, with its text: no longer "no-prompt-box"', () => {
    expect(TOP_BORDER_ROW_RE.test(rows[at - 1].text)).toBe(true)
    expect(readClaudeScreenWhy(rows)).toEqual({ screen: 'ready', text: S.OWNER_PROMPT_TEXT, why: null, rows: rows.length, footerRows: 2 })
  })

  it('the clipboard paste\'s reading finds its prompt, and the image placeholders in it', () => {
    expect(claudePromptImages(rows)).toBe(0)
    const pasted = rows.map((r, i) => (i === at ? plain(`${r.text} [Image #1]`) : r))
    expect(claudePromptImages(pasted)).toBe(1)
  })

  it('the update notice in its footer is read', () => {
    const notice = [...rows, plain('  Update installed · /restart to apply')]
    expect(claudeUpdateInstalled(notice)).toBe(true)
  })
})

describe('a name of any length the row holds', () => {
  const cases: Array<[string, number, number]> = [
    ['79 characters', 79, WIDE],
    ['80 characters, the old bound', 80, WIDE],
    ['81 characters, one past the old bound', 81, WIDE],
    ['120 characters', 120, WIDE],
    [`the row's full width (${FULL} characters on ${WIDE} columns)`, FULL, WIDE],
    ['the row\'s full width on 120 columns (109 characters)', 109, 120],
    ['a name of one character', 1, WIDE],
  ]
  for (const [what, n, width] of cases) {
    it(`${what}: the top border, and the ready prompt under it`, () => {
      const name = nameOf(n)
      expect(name).toHaveLength(n)
      const top = S.namedTopBorder(name, width)
      expect(top).toHaveLength(width)
      expect(TOP_BORDER_ROW_RE.test(top)).toBe(true)
      expect(readClaudeScreenWhy(S.namedBorderScreen(name, width))).toMatchObject({ screen: 'ready', text: '', why: null })
    })
  }
})

describe('the border keeps its own shape, at any length of name', () => {
  const name = nameOf(120)
  const notTheBorder = (what: string, top: string): void => {
    it(`${what}: not the top border, so no prompt box`, () => {
      expect(TOP_BORDER_ROW_RE.test(top)).toBe(false)
      expect(readClaudeScreenWhy(S.namedBorderScreen(name, WIDE, top))).toMatchObject({ screen: 'no-prompt', why: 'no-prompt-box' })
    })
  }
  notTheBorder('a name one past the row\'s full width: seven rules before it', S.namedTopBorder(nameOf(FULL + 1), WIDE))
  notTheBorder('four rules after the name', `${H.repeat(20)} ${name} ${H.repeat(4)}`)
  notTheBorder('no space between the name and the rules after it', `${H.repeat(20)} ${name}${H}`)
  notTheBorder('two spaces before the name', `${H.repeat(20)}  ${name} ${H}`)
  notTheBorder('a rule inside the name', `${H.repeat(20)} ${name.slice(0, 60)} ${H} ${name.slice(60)} ${H}`)
  notTheBorder('a long title in the middle of a rule', `${H.repeat(20)} ${name} ${H.repeat(50)}`)
  notTheBorder('the row drawn three columns in', `   ${H.repeat(20)} ${name} ${H}`)

  it('the same name in the BOTTOM border is still no prompt box', () => {
    const screen = S.namedBorderScreen(name, WIDE, H.repeat(WIDE))
    const at = promptRowOf(texts(screen))
    const swapped = screen.map((r, i) => (i === at + 1 ? plain(S.namedTopBorder(name, WIDE)) : r))
    expect(readClaudeScreenWhy(swapped)).toMatchObject({ screen: 'no-prompt', why: 'no-prompt-box' })
  })

  it('a row past any terminal\'s width with no rule at its end is read at once (no runaway backtracking)', () => {
    const row = `${H.repeat(8)} ${'a '.repeat(50_000)}b`
    const t0 = performance.now()
    expect(TOP_BORDER_ROW_RE.test(row)).toBe(false)
    expect(performance.now() - t0).toBeLessThan(1_000)
  })
})

describe('every other reader of the rule takes the long name too', () => {
  const name = nameOf(120)
  const screen = texts(S.namedBorderScreen(name, WIDE))
  const AT = promptRowOf(screen)
  const NAMED_TOP = screen[AT - 1]
  const BOTTOM = screen[AT + 1]
  const AUTO = screen[AT + 2]
  const box = (row = `${POINTER} `): string[] => [NAMED_TOP, row, BOTTOM, AUTO]
  const SENT = `${POINTER} say hello`
  const FLAG = '  ⎿  API Error: safeguards flagged this message (s32 flag w1)'
  const ERR = '  ⎿  API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'
  const OVERLOAD_PATTERNS = ['API Error:\\s*(429|500|502|503|504|529)\\b', 'overloaded_error']

  it('the Watchdog: the message you sent above the empty prompt is not a draft, so the retry may be typed', () => {
    expect(canSendNow([SENT, FLAG, '', ...box()].join('\n'))).toEqual({ ok: true })
  })

  it('the Watchdog: a draft under the named top border is not a message you sent, so the error above it stays live', () => {
    expect(detectOverload([`${POINTER} task`, ERR, ...box(`${POINTER} a draft`)].join('\n'), OVERLOAD_PATTERNS)).toBe(true)
  })

  it('the Watchdog\'s window ends where it ends with a plain top border (the named one is furniture)', () => {
    const plainTop = [...screen.slice(0, AT - 1), BOTTOM, ...screen.slice(AT)]
    expect(contentTailRange(screen, 12).end).toBe(contentTailRange(plainTop, 12).end)
  })

  it('the right-click input area: both borders and the prompt row paste, the rows around them do not', () => {
    const read = (row: number): string | undefined => (row >= 0 && row < screen.length ? screen[row] : undefined)
    for (const row of [AT - 1, AT, AT + 1]) expect(isClickOnInputArea(row, AT, read), `row ${row}`).toBe(true)
    for (const row of [AT - 2, AT + 2]) expect(isClickOnInputArea(row, AT, read), `row ${row}`).toBe(false)
  })
})

describe('a why word handed over as a value (claudeNotReadyWhyOf)', () => {
  it('reads back every why word, and nothing else', () => {
    for (const why of CLAUDE_NOT_READY_WHYS) expect(claudeNotReadyWhyOf(why)).toBe(why)
    for (const other of [undefined, null, 1, '', 'question', 'no-prompt-box ', 'NO-PROMPT-BOX', ['no-prompt-box'], { why: 'vim-mode' }]) {
      expect(claudeNotReadyWhyOf(other)).toBeNull()
    }
  })
})
