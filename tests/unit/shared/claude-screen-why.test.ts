/**
 * 2.1.3-beta.31 (planning #536, RC1; plan section 3.4, lane L7): the reading
 * of Claude Code's screen says WHY it is not the ready prompt, in one word,
 * with its row counts and no screen text, and two of RC1's candidates are
 * fixed, each with its fixture, in the plan's test order:
 *  (a) a question's words and key hints quoted in the conversation above the
 *      prompt box no longer read as a question;
 *  (b) a footer taller than 12 rows (a list of background agents under the
 *      box) no longer reads as no prompt.
 * The other two candidates (a hidden tab's unparsed output, the holder's
 * size after restarts) have their fixtures beside the code they are about:
 * tests/unit/renderer/hidden-output-queue-parse-cap.test.ts and
 * tests/unit/main/claude-paste-holder-screen.test.ts.
 */
import { describe, it, expect } from 'vitest'
import {
  CLAUDE_NOT_READY_WHYS,
  MAX_FOOTER_ROWS,
  claudeReadyEmptyWhy,
  claudeScreenWhyLog,
  readClaudeScreen,
  readClaudeScreenWhy,
  type ClaudeNotReadyWhy,
} from '../../../src/shared/claude-screen'
import * as S from './claude-screens'
import { dim, plain, type Row } from './claude-screens'

const POINTER = '❯'
const H = '─'
const rule = (width = 100): Row => plain(H.repeat(width))
const STATUS = [plain('  Opus 4.8 | demo@main'), plain('  ctx 41% | 5h 12% | 7d 3%'), plain('  $0.42 | 18m')]
const MODE = plain('  ⏵⏵ accept edits on (shift+tab to cycle) · ? for shortcuts')

/** Candidate (a): an answer above the prompt that quotes a picker's key hints
 *  and the trust screen's words, then the ready, empty prompt. */
const READY_UNDER_QUOTED_KEY_HINTS: Row[] = [
  plain(`${POINTER} what does the trust screen say?`),
  plain(''),
  plain('● It says "Yes, I trust this folder", and under it "Enter to confirm · Esc to cancel".'),
  plain(''),
  rule(), plain(POINTER), rule(), ...STATUS, MODE,
]

/** Candidate (b): the ready, empty prompt with a status line of three rows, the
 *  mode row, and ten background agents listed under it, one row each: 14 rows
 *  under the box, more than the 12 the reading took before. */
const READY_OVER_BACKGROUND_AGENTS: Row[] = [
  plain(`${POINTER} run the review workflow`),
  plain(''),
  rule(), plain(POINTER), rule(), ...STATUS, MODE,
  ...Array.from({ length: 10 }, (_, i) => dim(`  ○ agent-${i + 1} · running`)),
]

/** A question's key hint under the prompt box still blocks. */
const HINT_UNDER_BOX: Row[] = [rule(), plain(POINTER), rule(), plain('  Enter to confirm · Esc to cancel')]

describe('RC1 candidate (a): key hints quoted in the conversation above the prompt box', () => {
  it('reads the ready, empty prompt under an answer quoting "Enter to confirm" as ready, not blocked', () => {
    expect(readClaudeScreen(READY_UNDER_QUOTED_KEY_HINTS)).toEqual({ screen: 'ready', text: '' })
  })

  it('still reads those words in the box or under it, and anywhere on a screen with no prompt box, as a question', () => {
    expect(readClaudeScreenWhy(HINT_UNDER_BOX)).toMatchObject({ screen: 'blocked', why: 'blocking-words' })
    expect(readClaudeScreenWhy(S.TRUST)).toMatchObject({ screen: 'blocked', why: 'blocking-words' })
    expect(readClaudeScreenWhy(S.MODEL_PICKER)).toMatchObject({ screen: 'blocked', why: 'blocking-words' })
    expect(readClaudeScreenWhy(S.TOOL_QUESTION)).toMatchObject({ screen: 'blocked', why: 'blocking-words' })
  })
})

describe('RC1 candidate (b): a footer of more than 12 rows', () => {
  it('reads the ready, empty prompt over a status line and ten background agents as ready', () => {
    const read = readClaudeScreenWhy(READY_OVER_BACKGROUND_AGENTS)
    expect(read).toMatchObject({ screen: 'ready', text: '', why: null })
    expect(read.footerRows).toBeGreaterThan(12)
  })

  it('still reads more rows under the box than the bound as no prompt', () => {
    expect(S.TALL_TAIL.length - 3).toBe(MAX_FOOTER_ROWS + 1)
    expect(readClaudeScreenWhy(S.TALL_TAIL)).toMatchObject({ screen: 'no-prompt', why: 'footer-too-tall', footerRows: MAX_FOOTER_ROWS + 1 })
  })
})

describe('the why word: one fixture per reason the prompt does not read ready', () => {
  const cases: Array<[ClaudeNotReadyWhy, Row[] | null, string]> = [
    ['no-rows', null, 'no screen read'],
    ['scrolled-back', S.SCROLLED_BACK, 'a view of the history'],
    ['blocking-words', S.TRUST, 'the folder-trust screen'],
    ['no-prompt-box', S.SHELL, 'the shell after Claude Code exited'],
    ['blocking-row', S.QUESTION_UNDER_OLD_PROMPT, 'a question under an earlier frame\'s box'],
    ['footer-too-tall', S.TALL_TAIL, 'more rows under the box than any footer'],
    ['not-footer-row', S.OLD_FRAME_ABOVE_SHELL, 'a shell row under an earlier frame\'s box'],
    ['vim-mode', S.VIM_NORMAL, 'vim mode\'s normal mode'],
    ['busy', S.BUSY, 'a running turn'],
  ]

  for (const [why, rows, what] of cases) {
    it(`${what} reads as "${why}"`, () => {
      const read = readClaudeScreenWhy(rows)
      expect(read.why).toBe(why)
      expect(read.screen).not.toBe('ready')
      expect(claudeReadyEmptyWhy(read)).toBe(why)
    })
  }

  it('the ready prompt holding text reads "text-at-prompt" for a reader that needs it empty, and null when it is empty', () => {
    expect(claudeReadyEmptyWhy(readClaudeScreenWhy(S.TYPED))).toBe('text-at-prompt')
    expect(claudeReadyEmptyWhy(readClaudeScreenWhy(S.READY))).toBeNull()
  })

  it('every why word has a fixture here', () => {
    const seen = new Set<string>([...cases.map(([w]) => w), 'text-at-prompt'])
    expect([...CLAUDE_NOT_READY_WHYS].sort()).toEqual([...seen].sort())
  })

  it('the reading counts the rows it read and the rows under the box, and keeps readClaudeScreen\'s shape', () => {
    const read = readClaudeScreenWhy(S.READY)
    expect(read.rows).toBe(S.READY.length)
    expect(read.footerRows).toBe(2)
    expect(readClaudeScreen(S.READY)).toEqual({ screen: 'ready', text: '' })
  })
})

describe('the log fragment: a word and counts, never screen text (A15)', () => {
  it('names the why and the counts only', () => {
    const read = readClaudeScreenWhy(S.OLD_FRAME_ABOVE_SSH_PASSWORD)
    const line = claudeScreenWhyLog(claudeReadyEmptyWhy(read)!, read)
    expect(line).toBe(`not-footer-row (${S.OLD_FRAME_ABOVE_SSH_PASSWORD.length} rows read, 4 under the prompt box)`)
    for (const r of S.OLD_FRAME_ABOVE_SSH_PASSWORD) {
      const t = r.text.trim()
      if (t.length > 3) expect(line).not.toContain(t)
    }
  })
})
