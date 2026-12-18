// Claude Code's own exit question, read from its screen (issue 803).
//
// With background work running (a background shell, a Monitor, a background
// agent or workflow, a scheduled task) `/exit` does not end Claude Code: it
// puts a question in place of the prompt and waits,
//
//   Background work is running
//   The following will stop when you exit:
//   shell . qx background
//   > 1. Exit and stop tasks
//     2. Move to background and exit
//     3. Stay
//   enter to confirm . esc to cancel
//
// and the app's quit keys stop at `/exit`, so the tab waited out the 5 s cap
// and was killed. readClaudeExitQuestion says whether this question is up with
// choice 1 marked, so main types Enter, and ONLY then: a wrong "true" types
// Enter into whatever is on screen (a permission question's "Yes"), so every
// other screen must read false.
//
// The rows are the ones Claude Code 2.1.351 drew on a headless pane in CI run
// 50233665447 (the rows' own text, trailing spaces trimmed), at the question's
// first draw: the marked row's pointer is ">" on a console that is not told to
// draw Unicode and U+276F with a no-break space after it elsewhere.
//
// Red on 05fa7f578: the reader did not exist.
import { describe, it, expect } from 'vitest'
import { readClaudeExitQuestion, claudeExitQuestionTitleShown } from '../../../src/shared/claude-screen'

const RULE = String.fromCharCode(0x2500).repeat(60)
const UPPER_RULE = String.fromCharCode(0x2594).repeat(60)
const POINTER = String.fromCharCode(0x276f)
const NBSP = String.fromCharCode(0xa0)
const DOT = String.fromCharCode(0xb7)

const row = (text: string) => ({ text, typed: text })
/** A screen as the holder reads it: every row of it, blank ones included, padded to `height`. */
const screen = (text: string[], height = 30) => [...text, ...Array.from({ length: Math.max(0, height - text.length) }, () => '')].map(row)

/** The conversation above, as the probe's tab had it. */
const CONVERSATION = [
  '> qx hello bg-v0-17',
  `${String.fromCharCode(0x25cf)} qx ok hello`,
  `${String.fromCharCode(0x273b)} Crunched for 0s ${DOT} done 5:57 AM`,
  '> qx bg bg-v0-17',
  '  Ran 1 shell command',
  `${String.fromCharCode(0x25cf)} qx done`,
  `${String.fromCharCode(0x273b)} Baked for 0s ${DOT} done 5:57 AM ${DOT} 1 shell still running`,
]

/** The question, choice `marked` (1 to 3) marked with `pointer`. */
function question(marked: 1 | 2 | 3, pointer = '>', gap = ' '): string[] {
  const opt = (n: 1 | 2 | 3, label: string): string => (n === marked ? `  ${pointer}${gap}${n}. ${label}` : `    ${n}. ${label}`)
  return [
    UPPER_RULE,
    '  Background work is running',
    '  The following will stop when you exit:',
    `  shell ${DOT} qx background`,
    opt(1, 'Exit and stop tasks'),
    opt(2, 'Move to background and exit'),
    opt(3, 'Stay'),
    `  enter to confirm ${DOT} esc to cancel`,
  ]
}

describe('readClaudeExitQuestion: the question with "Exit and stop tasks" marked', () => {
  it('reads the question as 2.1.351 draws it on a console without Unicode pointers (">")', () => {
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...question(1)]))).toBe(true)
  })

  it('reads it with the Unicode pointer and its no-break space', () => {
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...question(1, POINTER, NBSP)]))).toBe(true)
  })

  it('reads it with the Unicode pointer and a plain space', () => {
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...question(1, POINTER, ' ')]))).toBe(true)
  })

  it('reads it with several tasks listed, a running monitor and an agent among them', () => {
    const lines = question(1)
    lines.splice(3, 1, `  shell ${DOT} qx background`, `  monitor ${DOT} watch the build`, `  agent ${DOT} review the diff`)
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...lines]))).toBe(true)
  })

  it('reads it with no conversation above, and with a screen cut to its bottom rows', () => {
    expect(readClaudeExitQuestion(screen(question(1), 8))).toBe(true)
    expect(readClaudeExitQuestion(screen(question(1).slice(1), 7))).toBe(true)
  })

  it('reads it with only the last question on a screen that holds an earlier one in the conversation', () => {
    expect(readClaudeExitQuestion(screen([...question(3), ...CONVERSATION, ...question(1)], 40))).toBe(true)
  })
})

describe('readClaudeExitQuestion: every other screen reads false (Enter is typed only into this question)', () => {
  it('reads false when choice 2 ("Move to background and exit") is marked: Enter would leave a worker running after the quit', () => {
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...question(2)]))).toBe(false)
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...question(2, POINTER, NBSP)]))).toBe(false)
  })

  it('reads false when choice 3 ("Stay") is marked', () => {
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...question(3)]))).toBe(false)
  })

  it('reads false when no choice is marked, and when two are', () => {
    const none = question(1).map((l) => l.replace(/^ {2}[>] /, '    '))
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...none]))).toBe(false)
    const two = question(1)
    two[5] = `  > 2. Move to background and exit`
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...two]))).toBe(false)
  })

  it('reads false when two choices are marked, whichever order they come in (the last one marked is "Exit and stop tasks")', () => {
    const lines = question(1)
    lines[4] = '  > 2. Move to background and exit'
    lines[5] = '  > 1. Exit and stop tasks'
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...lines]))).toBe(false)
  })

  it('reads false when a row led by a pointer sits among the tasks listed (another picker over it)', () => {
    const lines = question(1)
    lines.splice(3, 0, '  > a focused row that is no task')
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...lines]))).toBe(false)
  })

  it('reads false when anything but the choices sits among them (a screen this reader was not written for)', () => {
    const lines = question(1)
    lines.splice(5, 0, '       a note under the first choice')
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...lines]))).toBe(false)
  })

  // Mutation to prove this can fail: `choices >= 2` changed to `choices >= 1` in readClaudeExitQuestion (all the other cases
  // stayed green with it, recheck of 78f5718cf): a screen with one marked "1. Exit and stop tasks" and no other choice is not
  // the question, which always draws three.
  it('reads false for a lone marked "1. Exit and stop tasks" with no other choice drawn (the question always draws three)', () => {
    const lone = question(1).filter((l) => !/^ {4}[23]\. /.test(l))
    expect(lone.filter((l) => /^ {2}> 1\./.test(l))).toHaveLength(1)
    expect(lone.filter((l) => /^ {4}\d\. /.test(l))).toHaveLength(0)
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...lone]))).toBe(false)
    // With a second choice drawn it reads, so the case is not false for another reason.
    const two = question(1).filter((l) => !/^ {4}3\. /.test(l))
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...two]))).toBe(true)
  })

  it('reads false for a listing longer than the question is drawn with (tasks past the bound, choices past the bound)', () => {
    const tasks = Array.from({ length: 26 }, (_, i) => `  shell ${DOT} task ${i}`)
    const long = question(1)
    long.splice(3, 1, ...tasks)
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...long], 50))).toBe(false)
    const fewer = question(1)
    fewer.splice(3, 1, ...tasks.slice(0, 20))
    fewer.splice(fewer.length - 1, 0, ...Array.from({ length: 10 }, (_, i) => `    ${i + 4}. Another choice ${i}`))
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...fewer], 50))).toBe(false)
    // The same with the listing inside the bounds is read.
    const ok = question(1)
    ok.splice(3, 1, ...tasks.slice(0, 20))
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...ok], 50))).toBe(true)
  })

  it('reads false at an idle prompt, with and without unsent text, and with the footer under it', () => {
    const footer = `  ${String.fromCharCode(0x23f5).repeat(2)} auto mode on (shift+tab to cycle) ${DOT} ${String.fromCharCode(0x2190)} for agents`
    expect(readClaudeExitQuestion(screen([...CONVERSATION, RULE, '>', RULE, footer]))).toBe(false)
    expect(readClaudeExitQuestion(screen([...CONVERSATION, RULE, '> some words not sent', RULE, footer]))).toBe(false)
    expect(readClaudeExitQuestion(screen([...CONVERSATION, RULE, `${POINTER}${NBSP}`, RULE, footer]))).toBe(false)
  })

  it('reads false at a permission question, whose "Yes" Enter would confirm', () => {
    const permission = [
      '  Bash command',
      '    echo qx-perm',
      '  Do you want to proceed?',
      `  ${POINTER}${NBSP}1. Yes`,
      '    2. Yes, and don\'t ask again for echo commands',
      '    3. No, and tell Claude what to do differently (esc)',
    ]
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...permission]))).toBe(false)
  })

  it('reads false at an AskUserQuestion dialog (the rows of the probe)', () => {
    const ask = [
      RULE,
      `  Ask ${DOT} QX`,
      '  QX which one?',
      '  > 1. Alpha',
      '       the first',
      '    2. Beta',
      '       the second',
      '    3. Type something else',
      `  ${String.fromCharCode(0x2191)}/${String.fromCharCode(0x2193)} to navigate ${DOT} enter to select ${DOT} esc to cancel`,
    ]
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...ask]))).toBe(false)
  })

  it('reads false at the folder-trust screen, the resume picker and the slash menu', () => {
    expect(readClaudeExitQuestion(screen(['  Do you trust the files in this folder?', '  > 1. Yes, I trust this folder', '    2. No, exit', '  Enter to confirm ' + DOT + ' Esc to cancel']))).toBe(false)
    expect(readClaudeExitQuestion(screen([...CONVERSATION, RULE, '> /mo', RULE, '  /model    Set the AI model', '  /mobile   Show a QR code']))).toBe(false)
  })

  it('reads false when the question\'s words are in the conversation and a prompt or another question is under them', () => {
    // An answer that quotes the question whole, then the prompt box.
    const quoted = [...question(1).slice(1), RULE, '>', RULE, '  ? for shortcuts']
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...quoted]))).toBe(false)
    // The question up, then a permission question drawn under it.
    const under = [...question(1), '  Do you want to proceed?', `  ${POINTER}${NBSP}1. Yes`, '    2. No']
    expect(readClaudeExitQuestion(screen(under))).toBe(false)
  })

  it('reads false when anything but blank rows is under the question\'s last row', () => {
    expect(readClaudeExitQuestion(screen([...question(1), '  C:\\work> '], 12))).toBe(false)
    expect(readClaudeExitQuestion(screen([...question(1), '  Update installed ' + DOT + ' /restart to apply'], 12))).toBe(false)
  })

  it('reads false when the question is cut before its choices or its key hint is drawn', () => {
    expect(readClaudeExitQuestion(screen(question(1).slice(0, 5)))).toBe(false)
    expect(readClaudeExitQuestion(screen(question(1).slice(0, -1)))).toBe(false)
  })

  it('reads false when the marked choice is not "Exit and stop tasks" (the wording changed)', () => {
    const lines = question(1)
    lines[4] = '  > 1. Exit'
    expect(readClaudeExitQuestion(screen(lines))).toBe(false)
    lines[4] = '  > 1. Exit and keep tasks'
    expect(readClaudeExitQuestion(screen(lines))).toBe(false)
  })

  it('reads false when the header is not the exit question\'s ("Background work is running" quoted inside a longer row)', () => {
    const lines = question(1)
    lines[1] = '  Background work is running somewhere else'
    expect(readClaudeExitQuestion(screen(lines))).toBe(false)
  })

  it('reads false for no screen, an empty one and a blank one', () => {
    expect(readClaudeExitQuestion(null)).toBe(false)
    expect(readClaudeExitQuestion(undefined)).toBe(false)
    expect(readClaudeExitQuestion([])).toBe(false)
    expect(readClaudeExitQuestion(screen([]))).toBe(false)
  })

  it('reads false for a history view (tmux copy mode) with the question\'s rows in it', () => {
    const lines = screen([...CONVERSATION, ...question(1)])
    lines[0] = { text: '[3/120]', typed: '[3/120]' }
    expect(readClaudeExitQuestion(lines)).toBe(false)
  })
})

// The one line the quit logs when the cap kills a tab that was not answered says whether the question's
// title row was on any screen it read, a yes or no and never a row of the screen: it tells a reader that
// read false on a real question (title seen) from a screen that never showed one (title not seen).
describe('claudeExitQuestionTitleShown: whether the question\'s title row is on the screen, whatever else is', () => {
  it('is true for the question with any choice marked, and for one cut before its choices', () => {
    for (const n of [1, 2, 3] as const) expect(claudeExitQuestionTitleShown(screen([...CONVERSATION, ...question(n)])), `choice ${n} marked`).toBe(true)
    expect(claudeExitQuestionTitleShown(screen([...CONVERSATION, ...question(1).slice(0, 3)]))).toBe(true)
    expect(claudeExitQuestionTitleShown(screen([...CONVERSATION, ...question(1, POINTER, NBSP)]))).toBe(true)
  })

  it('is true when the question has changed under its title (a reader that reads false is what the line is for)', () => {
    const lines = question(1)
    lines[4] = '  > 1. Exit and stop everything'
    expect(readClaudeExitQuestion(screen([...CONVERSATION, ...lines]))).toBe(false)
    expect(claudeExitQuestionTitleShown(screen([...CONVERSATION, ...lines]))).toBe(true)
  })

  it('is false at a prompt, at a permission question, at the slash menu and for no screen', () => {
    expect(claudeExitQuestionTitleShown(screen([...CONVERSATION, RULE, '>', RULE]))).toBe(false)
    expect(claudeExitQuestionTitleShown(screen([...CONVERSATION, '  Do you want to proceed?', '  > 1. Yes', '    2. No']))).toBe(false)
    expect(claudeExitQuestionTitleShown(null)).toBe(false)
    expect(claudeExitQuestionTitleShown(undefined)).toBe(false)
    expect(claudeExitQuestionTitleShown([])).toBe(false)
  })

  it('is false when the words are inside a longer row (quoted in the conversation)', () => {
    expect(claudeExitQuestionTitleShown(screen([...CONVERSATION, '  the Background work is running question came up']))).toBe(false)
    expect(claudeExitQuestionTitleShown(screen([...CONVERSATION, '> Background work is running']))).toBe(false)
  })
})
