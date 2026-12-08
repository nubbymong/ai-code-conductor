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
 *
 * Lane L18b: a name near or past the row's width, as Claude Code 2.1.332 drew
 * it on CI, read through tests/integration/b32-capture-border.ts as the app
 * reads the screen: capture run 48125486280, a name of 200 characters
 * (tests/fixtures/b32-capture/linux-x64-border-name/), and capture run
 * 48139820044, names of cols - 2 to cols - 11 characters
 * (tests/fixtures/b32-capture/linux-x64-border-fit/), at 80 and 120 columns.
 * Claude Code fills the row: cols - length - 3 rules before the name, down to
 * none at cols - 3 (a space, the whole name, a space, one rule); a longer name
 * is cut (a space, its first cols - 4 characters, an ellipsis, a space, one
 * rule). Those screens, the owner's footer under them, and the rows that must
 * still not read as the border, after a short run and after none. Red with
 * L18's rule put back: every recorded row with fewer than eight rules before
 * the name.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { createRequire } from 'module'
import { screenAtMark, topBorderOf } from '../../integration/b32-capture-border'
import type { Recording } from '../../integration/b32-capture-lib'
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
/** The widest row here, and the longest name it holds with eight rules
 *  before it: eight rules, a space, the name, a space, one rule. */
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
    // Lane L18b: a name near the row's width leaves fewer than eight rules
    // before it, and none at the row's width less three (Claude Code fills the
    // row: capture run 48139820044 drew each of these at 80 and 120 columns;
    // the owner's screen showed four).
    [`seven rules before it (${WIDE - 10} characters on ${WIDE} columns)`, WIDE - 10, WIDE],
    ['four rules before it, as the owner\'s screen showed (113 characters on 120 columns)', 113, 120],
    ['four rules before it on 80 columns (73 characters)', 73, 80],
    ['one rule before it (116 characters on 120 columns)', 116, 120],
    ['no rule before it, the whole name (117 characters on 120 columns)', 117, 120],
    ['no rule before it, the whole name (77 characters on 80 columns)', 77, 80],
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
  notTheBorder('four rules after the name', `${H.repeat(20)} ${name} ${H.repeat(4)}`)
  notTheBorder('no space between the name and the rules after it', `${H.repeat(20)} ${name}${H}`)
  notTheBorder('two spaces between the name and the rules after it', `${H.repeat(20)} ${name}  ${H}`)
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

// Lane L18b: the capture runs' recordings of names near and past the row's
// width (the long name in linux-x64-border-name/, the names that fit or only
// just do not in linux-x64-border-fit/).
const req = createRequire(__filename)
const cap = req('../../../scripts/ci/b32-capture.cjs') as { LONG_NAME: string; BORDER_TYPED: string; FIT_SHORTFALLS: readonly number[]; fitName: (n: number) => string }
const FIXTURES = path.join(__dirname, '../../fixtures/b32-capture')
const recording = (name: string): Recording =>
  JSON.parse(fs.readFileSync(path.join(FIXTURES, name.startsWith('border-fit-') ? 'linux-x64-border-fit' : 'linux-x64-border-name', `${name}.json`), 'utf8')) as Recording
const RECORDINGS = ['border-name-claude-80', 'border-name-claude-120', 'border-rename-claude-80', 'border-rename-claude-120']
/** The names that fit the row or only just do not: `cols - k` characters for
 *  each k of the driver's FIT_SHORTFALLS, at 80 and 120 columns. */
const FIT = [80, 120].flatMap((cols) => cap.FIT_SHORTFALLS.map((k) => ({ cols, k, file: `border-fit-${cols - k}-claude-${cols}`, name: cap.fitName(cols - k) })))
const ELLIPSIS = '…'

describe('a session name longer than the row, as Claude Code 2.1.332 drew it (capture run 48125486280, lane L18b)', () => {
  it('the name: 200 characters, letters, digits, hyphens and spaces; /rename took it whole', async () => {
    expect(cap.LONG_NAME).toHaveLength(200)
    expect(cap.LONG_NAME).toMatch(/^B32-HEAD( n\d{3}){36} B32-TAILEND$/)
    for (const name of RECORDINGS.filter((n) => n.includes('rename'))) {
      const screen = (await screenAtMark(recording(name), 'ready-empty'))!
      const answer = screen.rows.map((r) => r.text.trim()).join(' ').replace(/\s+/g, ' ')
      expect(answer, name).toContain(`Session renamed to: ${cap.LONG_NAME}`)
    }
  })

  for (const name of RECORDINGS) {
    for (const mark of ['ready-empty', 'ready-typed']) {
      it(`${name}, ${mark}: the top border as drawn (no rule before the name, the name cut with an ellipsis, a space, one rule), and the prompt box ready under it`, async () => {
        const rec = recording(name)
        expect(rec.reached).toBe(true)
        const screen = (await screenAtMark(rec, mark))!
        // The replay is the screen the driver kept at that mark.
        expect(screen.rows.map((r) => r.text)).toEqual(screen.kept.map((r) => r.replace(/\s+$/, '')))
        const top = topBorderOf(screen)!
        expect(top.text).toBe(` ${cap.LONG_NAME.slice(0, rec.cols - 4)}${ELLIPSIS} ${H}`)
        expect(top.text).toBe(S.cutTopBorder(cap.LONG_NAME, rec.cols))
        expect(top.cells.map((c) => c.ch).join('')).toBe(top.text)
        expect(top.cells).toHaveLength(rec.cols)
        expect(top.cells.every((c) => c.width === 1)).toBe(true)
        expect({ leading: top.leadingRules, trailing: top.trailingRules }).toEqual({ leading: 0, trailing: 1 })
        expect(TOP_BORDER_ROW_RE.test(top.text)).toBe(true)
        expect(screen.rows[top.at + 2].text).toBe(H.repeat(rec.cols))
        expect(readClaudeScreenWhy(screen.rows)).toMatchObject({ screen: 'ready', text: mark === 'ready-empty' ? '' : cap.BORDER_TYPED, why: null })
      })
    }
  }

  it('before /rename the same session\'s top border is a plain rule of the row\'s width', async () => {
    for (const name of RECORDINGS.filter((n) => n.includes('rename'))) {
      const rec = recording(name)
      const top = topBorderOf((await screenAtMark(rec, 'before-rename'))!)!
      expect(top.text, name).toBe(H.repeat(rec.cols))
    }
  })
})

describe('names that fit the row or only just do not, as Claude Code 2.1.332 drew them (capture run 48139820044, lane L18b\'s review)', () => {
  it('the names: cols - 2 to cols - 11 characters at 80 and 120 columns, each ending in its own length, no space at either end; one recording each', () => {
    expect([...cap.FIT_SHORTFALLS]).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    for (const f of FIT) {
      expect(f.name, f.file).toHaveLength(f.cols - f.k)
      expect(f.name.trim(), f.file).toBe(f.name)
      expect(f.name.endsWith(` L${String(f.cols - f.k).padStart(3, '0')}`), f.file).toBe(true)
      expect(cap.LONG_NAME.startsWith(f.name.slice(0, -6)), f.file).toBe(true)
    }
    const kept = fs.readdirSync(path.join(FIXTURES, 'linux-x64-border-fit')).filter((n) => n.startsWith('border-fit-')).sort()
    expect(kept).toEqual(FIT.map((f) => `${f.file}.json`).sort())
  })

  for (const f of FIT) {
    const shape = f.k === 2 ? 'one cell too long: no rule, the name cut with an ellipsis' : f.k === 3 ? 'no rule before the whole name' : `${f.k - 3} rule(s) before the whole name`
    for (const mark of ['ready-empty', 'ready-typed']) {
      it(`${f.file}, ${mark}: ${shape}, a space, one rule; the prompt box ready under it`, async () => {
        const rec = recording(f.file)
        expect(rec.reached).toBe(true)
        expect(rec.cols).toBe(f.cols)
        const screen = (await screenAtMark(rec, mark))!
        // The replay is the screen the driver kept at that mark.
        expect(screen.rows.map((r) => r.text)).toEqual(screen.kept.map((r) => r.replace(/\s+$/, '')))
        const top = topBorderOf(screen)!
        expect(top.text).toBe(f.k === 2 ? ` ${f.name.slice(0, f.cols - 4)}${ELLIPSIS} ${H}` : `${H.repeat(f.k - 3)} ${f.name} ${H}`)
        expect(top.text).toBe(S.drawnTopBorder(f.name, f.cols))
        expect(top.cells.map((c) => c.ch).join('')).toBe(top.text)
        expect(top.cells).toHaveLength(f.cols)
        expect(top.cells.every((c) => c.width === 1)).toBe(true)
        expect({ leading: top.leadingRules, trailing: top.trailingRules }).toEqual({ leading: Math.max(f.k - 3, 0), trailing: 1 })
        expect(TOP_BORDER_ROW_RE.test(top.text)).toBe(true)
        expect(screen.rows[top.at + 2].text).toBe(H.repeat(f.cols))
        expect(readClaudeScreenWhy(screen.rows)).toMatchObject({ screen: 'ready', text: mark === 'ready-empty' ? '' : cap.BORDER_TYPED, why: null })
      })
    }
  }
})

describe('the owner\'s footer under a long name (planning #568, the beta.31 screenshot of 2026-12-08)', () => {
  /** A name of `n` characters that starts as the owner's did. */
  const ownerName = (n: number): string => `Read the "HANDOVER 09:29 UTC Tue 8 Dec" and resume from it ${'x'.repeat(200)}`.slice(0, n)
  const cases: Array<[string, () => Promise<string>, number]> = [
    ['the measured border (the 120-column recording, as drawn)', async () => topBorderOf((await screenAtMark(recording('border-name-claude-120'), 'ready-typed'))!)!.text, 120],
    ['the measured border (the 80-column recording, as drawn)', async () => topBorderOf((await screenAtMark(recording('border-rename-claude-80'), 'ready-typed'))!)!.text, 80],
    ['the owner\'s name longer than the row, in the measured shape', async () => S.cutTopBorder(ownerName(160), 120), 120],
    ['four rules before the owner\'s name, as the screenshot shows', async () => `${H.repeat(4)} ${ownerName(113)} ${H}`, 120],
    ['four rules before a name, as recorded (border-fit-113-claude-120, as drawn)', async () => topBorderOf((await screenAtMark(recording('border-fit-113-claude-120'), 'ready-typed'))!)!.text, 120],
    ['no rule before a whole name, as recorded (border-fit-77-claude-80, as drawn)', async () => topBorderOf((await screenAtMark(recording('border-fit-77-claude-80'), 'ready-typed'))!)!.text, 80],
    ['no rule before the owner\'s whole name (117 characters), in the measured shape', async () => S.drawnTopBorder(ownerName(117), 120), 120],
  ]
  for (const [what, topOf, width] of cases) {
    for (const typed of ['', S.OWNER_PROMPT_TEXT]) {
      it(`${what}, ${typed ? 'text at the prompt' : 'the empty prompt'}: the auto mode row with seven background tasks, a blank row, three agents' rows; ready`, async () => {
        const top = await topOf()
        expect(top).toHaveLength(width)
        const rows = S.ownerFooterScreen(top, width, typed)
        expect(rows.slice(-5).map((r) => r.text)).toEqual([
          `  ⏵⏵ auto mode on · 7 background tasks · ↓ to manage`,
          '',
          `  ○ stage-3-2-task  ${'▱'.repeat(20)}  0/1 · 30m39s · ↓ 89.7k tokens`,
          `  ○ stage-3-2-task  ${'▱'.repeat(20)}  0/1 · 30m39s · ↓ 89.7k tokens`,
          `  ○ stage-3-2-task  ${'▱'.repeat(20)}  0/1 · 30m39s · ↓ 89.7k tokens`,
        ])
        expect(readClaudeScreenWhy(rows)).toEqual({ screen: 'ready', text: typed, why: null, rows: rows.length, footerRows: 4 })
      })
    }
  }
})

describe('rows L18b first refused that Claude Code draws (capture run 48139820044)', () => {
  const name = cap.LONG_NAME
  const W = 120
  const theBorder = (what: string, top: string): void => {
    it(`${what}: the top border, and the ready prompt under it`, () => {
      expect(TOP_BORDER_ROW_RE.test(top)).toBe(true)
      expect(readClaudeScreenWhy(S.namedBorderScreen(name, W, top))).toMatchObject({ screen: 'ready', text: '', why: null })
    })
  }
  // A name of the row's width less three, drawn whole: border-fit-117-claude-120.
  theBorder('no rule before a whole name of the row\'s width less three (no ellipsis)', ` ${name.slice(0, W - 3)} ${H}`)
  // A name may hold an ellipsis of its own; drawn whole, it is the same shape.
  theBorder('no rule before a whole name that holds an ellipsis inside it', ` ${name.slice(0, 50)}${ELLIPSIS} ${name.slice(50, 113)} ${H}`)
})

describe('the border keeps its own shape at a name near or past the row\'s width (lane L18b)', () => {
  const name = cap.LONG_NAME
  const W = 120
  const cut = `${name.slice(0, W - 4)}${ELLIPSIS}`
  /** A piece of the name, with no space at either end (a space there would
   *  make some rows below the drawn shape after all). */
  const piece = (from: number, to: number): string => {
    const s = name.slice(from, to)
    if (s.trim() !== s) throw new Error(`the piece ${from} to ${to} has a space at an end`)
    return s
  }
  const notTheBorder = (what: string, top: string): void => {
    it(`${what}: not the top border, so no prompt box`, () => {
      expect(TOP_BORDER_ROW_RE.test(top)).toBe(false)
      expect(readClaudeScreenWhy(S.namedBorderScreen(name, W, top))).toMatchObject({ screen: 'no-prompt', why: 'no-prompt-box' })
    })
  }
  notTheBorder('a long rule in the conversation with the cut name in its middle', `${H.repeat(30)} ${cut} ${H.repeat(30)}`)
  notTheBorder('a long rule followed by prose (the name), no rule after it', `${H.repeat(40)} ${piece(0, 60)}`)
  notTheBorder('a markdown table\'s border', `├${H.repeat(58)}┼${H.repeat(59)}┤`)
  notTheBorder('a markdown table\'s row holding the cut name', `│ ${cut.slice(2)} │`)
  notTheBorder('a picker\'s frame with the cut name as its title', `╭${H} ${cut.slice(4)} ${H}╮`)
  notTheBorder('a picker\'s frame with no title', `╭${H.repeat(W - 2)}╮`)
  notTheBorder('a cut name with two rules after it', ` ${cut.slice(1)} ${H}${H}`)
  notTheBorder('a cut name with no space before the rule', ` ${cut}${H}`)
  notTheBorder('a cut name at the row\'s first column (no space before it)', `${cut} ${H}`)
  notTheBorder('a cut name drawn two columns in', `  ${cut.slice(1)} ${H}`)
  notTheBorder('a rule inside a cut name', ` ${piece(0, 50)} ${H} ${piece(52, 113)}${ELLIPSIS} ${H}`)
  notTheBorder('four rules before the name, drawn two columns in', `  ${H.repeat(4)} ${piece(0, W - 9)} ${H}`)
  notTheBorder('four rules before the name, two rules after it', `${H.repeat(4)} ${piece(0, W - 8)} ${H}${H}`)
  // Lane L18b's review: each edge of the short run's shape, and of no run.
  notTheBorder('a short run followed by prose, no rule after it', `${H.repeat(4)} ${piece(0, 60)}`)
  notTheBorder('prose drawn one column in, no rule after it', ` ${piece(0, 60)}`)
  notTheBorder('two spaces between a short run and the name', `${H.repeat(4)}  ${piece(0, W - 9)} ${H}`)
  notTheBorder('two spaces before a whole name with no rule before it', `  ${piece(0, W - 4)} ${H}`)
  notTheBorder('a rule inside the name after a short run', `${H.repeat(4)} ${piece(0, 50)} ${H} ${piece(52, 100)} ${H}`)
  notTheBorder('a rule inside a whole name with no rule before it', ` ${piece(0, 50)} ${H} ${piece(52, 100)} ${H}`)
  notTheBorder('no space between the name and the rule after a short run', `${H.repeat(4)} ${piece(0, W - 7)}${H}`)
  notTheBorder('no space between a whole name and the rule, no rule before it', ` ${piece(0, W - 3)}${H}`)
  // The mirror of the two spaces before a name: two spaces between the name
  // and the rule after it (a rule widened to take them reads each of these).
  notTheBorder('two spaces between the name and the rule after a short run', `${H.repeat(4)} ${piece(0, W - 10)}  ${H}`)
  notTheBorder('two spaces between a whole name and the rule, no rule before it', ` ${piece(0, W - 4)}  ${H}`)

  it('the measured top border as the BOTTOM border is still no prompt box', () => {
    const screen = S.namedBorderScreen(name, W, H.repeat(W))
    const at = promptRowOf(texts(screen))
    const swapped = screen.map((r, i) => (i === at + 1 ? plain(S.cutTopBorder(name, W)) : r))
    expect(readClaudeScreenWhy(swapped)).toMatchObject({ screen: 'no-prompt', why: 'no-prompt-box' })
  })

  it('a row past any terminal\'s width, with no rule at its end, is read at once (no runaway backtracking)', () => {
    for (const row of [` ${'a '.repeat(50_000)}b`, `${H.repeat(4)} ${'a '.repeat(50_000)}b`, ` ${'a… '.repeat(30_000)}b`]) {
      const t0 = performance.now()
      expect(TOP_BORDER_ROW_RE.test(row)).toBe(false)
      expect(performance.now() - t0).toBeLessThan(1_000)
    }
  })
})

describe('every other reader of the rule takes the measured border too (lane L18b)', () => {
  const name = cap.LONG_NAME
  const screen = texts(S.namedBorderScreen(name, 120, S.cutTopBorder(name, 120)))
  const AT = promptRowOf(screen)
  const CUT_TOP = screen[AT - 1]
  const BOTTOM = screen[AT + 1]
  const AUTO = screen[AT + 2]
  const box = (row = `${POINTER} `): string[] => [CUT_TOP, row, BOTTOM, AUTO]
  const SENT = `${POINTER} say hello`
  const FLAG = '  ⎿  API Error: safeguards flagged this message (s32 flag w1)'
  const ERR = '  ⎿  API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'
  const OVERLOAD_PATTERNS = ['API Error:\\s*(429|500|502|503|504|529)\\b', 'overloaded_error']

  it('the screen: the measured top border over the prompt row', () => {
    expect(CUT_TOP).toBe(S.cutTopBorder(name, 120))
    expect(readClaudeScreenWhy(S.namedBorderScreen(name, 120, CUT_TOP))).toMatchObject({ screen: 'ready', text: '', why: null })
  })

  it('the Watchdog: the message you sent above the empty prompt is not a draft, so the retry may be typed', () => {
    expect(canSendNow([SENT, FLAG, '', ...box()].join('\n'))).toEqual({ ok: true })
  })

  it('the Watchdog: a draft under the measured top border is not a message you sent, so the error above it stays live', () => {
    expect(detectOverload([`${POINTER} task`, ERR, ...box(`${POINTER} a draft`)].join('\n'), OVERLOAD_PATTERNS)).toBe(true)
  })

  it('the Watchdog\'s window ends where it ends with a plain top border (the measured one is furniture)', () => {
    const plainTop = [...screen.slice(0, AT - 1), BOTTOM, ...screen.slice(AT)]
    expect(contentTailRange(screen, 12).end).toBe(contentTailRange(plainTop, 12).end)
  })

  it('the right-click input area: both borders and the prompt row paste, the rows around them do not', () => {
    const read = (row: number): string | undefined => (row >= 0 && row < screen.length ? screen[row] : undefined)
    for (const row of [AT - 1, AT, AT + 1]) expect(isClickOnInputArea(row, AT, read), `row ${row}`).toBe(true)
    for (const row of [AT - 2, AT + 2]) expect(isClickOnInputArea(row, AT, read), `row ${row}`).toBe(false)
  })

  it('the clipboard paste\'s reading and the update notice find the prompt box', () => {
    const rows = S.namedBorderScreen(name, 120, CUT_TOP)
    const at = rows.findIndex((r) => r.text === POINTER)
    expect(claudePromptImages(rows.map((r, i) => (i === at ? plain(`${POINTER}${NB}[Image #1]`) : r)))).toBe(1)
    expect(claudeUpdateInstalled([...rows.slice(0, at + 3), plain('  Update installed · /restart to apply')])).toBe(true)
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
