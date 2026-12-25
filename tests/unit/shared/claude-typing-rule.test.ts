// #880: the reading the app types by in a Claude Code tab. A row under the
// prompt box that it does not know is no reason; a question, a picker, vim's
// command modes, a view of the history and a shell the program left are.
import { describe, it, expect } from 'vitest'
import { readClaudeForTyping, readClaudeScreenWhy } from '../../../src/shared/claude-screen'
import * as S from './claude-screens'

const RULE = String.fromCharCode(0x2500).repeat(100)
const POINTER = String.fromCharCode(0x276f)
const box = (inside: string, ...under: string[]): S.Row[] => [S.plain(RULE), S.plain(inside), S.plain(RULE), ...under.map((t) => S.plain(t))]

describe('rows the reader does not know do not stop typing', () => {
  const taken: Array<[string, S.Row[]]> = [
    ['a row one column in', box(POINTER, ' 1 MCP server failed', '  ? for shortcuts')],
    ['a word not met before, one column in', box(POINTER, '  ? for shortcuts', ' Zorbling the frobnicator')],
    ['more rows under the box than any footer', S.TALL_TAIL],
    ['a status line of the user\'s with arrows, drawn in as the footer is', box(POINTER, ' Zorbling', '  \ue0b0 main \ue0b0 12% \ue0b4')],
    ['the agent\'s name in the bottom border', S.AGENT_NAME_IN_BOTTOM_BORDER],
  ]
  for (const [what, rows] of taken) {
    it(`${what}: ready and empty`, () => {
      expect(readClaudeScreenWhy(rows).screen).toBe('no-prompt')
      expect(readClaudeForTyping(rows)).toMatchObject({ screen: 'ready', text: '', why: null })
    })
  }

  it('unsent text in such a box is read as the text it is', () => {
    expect(readClaudeForTyping(box(`${POINTER} half a thought`, ' Zorbling'))).toMatchObject({ screen: 'ready', text: 'half a thought' })
  })

  it('a turn at work in such a box reads busy', () => {
    expect(readClaudeForTyping(box(POINTER, ' Zorbling', '  esc to interrupt'))).toMatchObject({ screen: 'busy', why: 'busy' })
  })
})

describe('the reasons not to type stay', () => {
  const kept: Array<[string, S.Row[]]> = [
    ['the shell after Claude Code exited', S.SHELL],
    ['an old box above that shell', S.OLD_FRAME_ABOVE_SHELL],
    ['an old box above a password prompt', S.OLD_FRAME_ABOVE_SSH_PASSWORD],
    ['an old box above a shell prompt shaped like tmux\'s bar', S.OLD_FRAME_ABOVE_BRACKETED_SHELL_PROMPT],
    ['an old box above a question whose words are not known', S.UNKNOWN_QUESTION_UNDER_OLD_PROMPT],
    ['a macOS shell prompt under an old box', box(POINTER, 'alex@mac demo % ')],
    ['a bare zsh prompt under an old box', box(POINTER, 'host% ')],
    // A shell the program left, its prompt in the first column: the footer is drawn two columns in.
    ['a PowerShell prompt with a command', box(POINTER, 'PS C:\\work> git push')],
    ['a bash prompt with a command', box(POINTER, 'alex@host:~/demo$ rm -rf build')],
    ['a powerline prompt', box(POINTER, '\ue0b6 demo \ue0b0 git push')],
    // As the agnoster theme draws it: one column in.
    ['a powerline prompt one column in', box(POINTER, ' alex@host \ue0b0 ~/demo \ue0b0')],
    ['a powerline prompt one column in, with a command', box(POINTER, ' alex@host \ue0b0 ~/demo \ue0b0 rm -rf bui')],
    ['a lambda prompt', box(POINTER, '\u03bb git status')],
    ['any words in the first column', box(POINTER, '  ? for shortcuts', 'Zorbling the frobnicator')],
    ['a y/n question under an old box', box(POINTER, 'Overwrite the file [y/N]')],
    ['the words Claude Code prints as it leaves, and a prompt of any shape', box(POINTER, 'Resume this session with:', '  claude --resume 1234', 'my-own-prompt')],
    ['a tool question', S.TOOL_QUESTION],
    ['a picker under an old box', S.PICKER_UNDER_OLD_PROMPT],
    ['a numbered picker with side borders', S.NUMBERED_PICKER_IN_SIDES_UNDER_OLD_PROMPT_NB],
    ['a title in a rule above a picker', S.TITLED_RULE_ABOVE_PICKER],
    ['a painted box above a picker with side borders', S.PAINTED_BOX_ABOVE_SIDE_PICKER],
    ['the same, the picker indented', S.PAINTED_BOX_ABOVE_INDENTED_SIDE_PICKER],
    ['vim\'s normal mode', S.VIM_NORMAL],
    ['vim\'s normal mode in a box with an unknown row', box(POINTER, ' -- NORMAL --', 'Zorbling')],
    ['a view of the history', S.SCROLLED_BACK],
    ['bash mode', S.BASH_MODE],
    ['a box with no bottom border in reach', S.NO_BOTTOM_BORDER],
    ['no screen at all', []],
  ]
  for (const [what, rows] of kept) {
    it(`${what}: not read as a prompt that takes text`, () => {
      expect(['ready', 'busy']).not.toContain(readClaudeForTyping(rows).screen)
    })
  }

  it('reads as readClaudeScreenWhy does wherever that finds the prompt or a question', () => {
    for (const rows of [S.READY, S.TOOL_QUESTION, S.VIM_NORMAL, S.SCROLLED_BACK]) {
      expect(readClaudeForTyping(rows)).toEqual(readClaudeScreenWhy(rows))
    }
  })
})
