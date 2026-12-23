// #882: the reading of Claude Code's "Run anyway?" box, the block that ends right above the prompt box. A box that stands
// leaves the prompt free, so no typing gate answers differently for it.
import { describe, it, expect } from 'vitest'
import { claudeRunAnywayBox, readClaudeScreenWhy, claudeReadyEmptyWhy } from '../../../src/shared/claude-screen'
import * as S from './claude-run-anyway-screens'

describe('the box stands: its words and its row of keys, above the prompt box', () => {
  it.each([
    ['the real box, in plain characters', S.BOX], ['the real box, in a rounded frame', S.BOX_FRAMED], ['a square frame', S.BOX_SQUARE], ['a bracket frame', S.BOX_BRACKET],
    ['with no blank row under it', S.BOX_NO_GAP], ['its rows wrapped in a narrow pane', S.BOX_WRAPPED_KEYS], ['with a key a later release added', S.BOX_NEW_KEY],
    ['a row of the frame\'s side alone', S.BOX_SIDE_ALONE], ['the same in a frame', S.BOX_SIDE_ALONE_FRAMED],
    ['under the Ask Conductor band', S.BOX_UNDER_BAND], ['at the top of a short pane', S.BOX_AT_TOP],
  ])('%s', (_how, rows) => {
    expect(claudeRunAnywayBox(rows)).toBe(true)
  })
})

describe('no box', () => {
  it.each([
    ['the prompt after the turn', S.NO_BOX], ['the words alone', S.WORDS_ONLY], ['the keys alone', S.KEYS_ONLY], ['a lone row of keys at the top', S.KEYS_AT_TOP],
    ['the words further up in the conversation', S.FURTHER_UP], ['a reply that quotes it', S.QUOTED_IN_REPLY],
    ['a tool\'s output that holds it', S.IN_TOOL_OUTPUT], ['a result\'s elbow over it', S.UNDER_TOOL_MARK],
    ['a quote block', S.QUOTE_BLOCK], ['the user\'s own message', S.IN_USER_MESSAGE], ['it all on one row of a reply', S.ONE_ROW_PARAGRAPH],
    ['a turn\'s status under it', S.STATUS_UNDER_QUOTE], ['the draft at the prompt', S.IN_DRAFT], ['under the prompt box', S.UNDER_PROMPT],
    ['no prompt box', S.NO_PROMPT], ['an empty screen', []],
  ])('%s', (_how, rows) => {
    expect(claudeRunAnywayBox(rows)).toBe(false)
  })
  it('no screen at all', () => {
    expect(claudeRunAnywayBox(null)).toBe(false)
  })
})

describe('the box changes nothing in what the prompt reads as', () => {
  it.each([['plain', S.BOX], ['in a frame', S.BOX_FRAMED], ['rows wrapped', S.BOX_WRAPPED_KEYS]])('%s: ready and empty, as with none', (_how, rows) => {
    const read = readClaudeScreenWhy(rows)
    expect(read.screen).toBe('ready')
    expect(claudeReadyEmptyWhy(read)).toBeNull()
  })
})
