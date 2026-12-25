// #882: the reading of Claude Code's "Run anyway?" box, one run of rows that ends right above the prompt box: its question
// first, the reason's words, and its row of keys last. A box that stands leaves the prompt free, so no typing gate answers
// differently for it.
import { describe, it, expect } from 'vitest'
import { claudeRunAnywayBox, readClaudeScreenWhy, claudeReadyEmptyWhy } from '../../../src/shared/claude-screen'
import * as S from './claude-run-anyway-screens'

describe('the box stands: its question, its reason and its row of keys, one run of rows above the prompt box', () => {
  it.each([
    ['the real box, in plain characters', S.BOX], ['the real box, in a rounded frame', S.BOX_FRAMED], ['a square frame', S.BOX_SQUARE], ['a bracket frame', S.BOX_BRACKET],
    ['with no blank row under it', S.BOX_NO_GAP], ['its rows wrapped in a narrow pane', S.BOX_WRAPPED_KEYS], ['with a key a later release added', S.BOX_NEW_KEY],
    ['a row of the frame\'s side alone', S.BOX_SIDE_ALONE], ['the same in a frame', S.BOX_SIDE_ALONE_FRAMED],
    ['the second wording', S.BOX_SECOND], ['the first question with the second reason', S.BOX_SECOND_REASON],
    ['the second question with the first reason', S.BOX_SECOND_QUESTION], ['the longer question wrapped', S.BOX_SECOND_WRAPPED],
    ['under the Ask Conductor band', S.BOX_UNDER_BAND], ['at the top of a short pane', S.BOX_AT_TOP], ['a frame with edges and its side alone', S.BOX_PADDED],
  ])('%s', (_how, rows) => {
    expect(claudeRunAnywayBox(rows)).toBe(true)
  })
})

describe('no box', () => {
  it.each([
    ['the prompt after the turn', S.NO_BOX], ['the words alone', S.WORDS_ONLY], ['the keys alone', S.KEYS_ONLY], ['a lone row of keys at the top', S.KEYS_AT_TOP],
    ['the words further up in the conversation', S.FURTHER_UP], ['a reply that quotes it', S.QUOTED_IN_REPLY],
    ['a tool\'s output that holds it', S.IN_TOOL_OUTPUT], ['a result\'s elbow over it', S.UNDER_TOOL_MARK],
    ['a quote block', S.QUOTE_BLOCK], ['the user\'s own message', S.IN_USER_MESSAGE],
    ['a turn\'s status under it', S.STATUS_UNDER_QUOTE], ['the draft at the prompt', S.IN_DRAFT], ['under the prompt box', S.UNDER_PROMPT],
    ['no prompt box', S.NO_PROMPT], ['an empty screen', []],
  ])('%s', (_how, rows) => {
    expect(claudeRunAnywayBox(rows)).toBe(false)
  })
  it.each([
    ['a paragraph of a reply wrapped on two rows', S.REPLY_WRAPPED], ['two paragraphs, one with the words and one with the keys', S.REPLY_TWO_PARAGRAPHS],
    ['a list of two items', S.REPLY_LIST], ['a quoted changelog', S.REPLY_CHANGELOG], ['the words far above the keys, blank rows between', S.REPLY_FAR_APART],
    ['a reply that says where the box is', S.REPLY_ABOUT_IT], ['the reason too, the keys in the next paragraph', S.REPLY_REASON_PARAGRAPHS],
    ['the reason too, in a list', S.REPLY_REASON_LIST], ['one row that opens with the question and names a key', S.ONE_ROW_PARAGRAPH],
    ['the same in the second wording', S.ONE_ROW_SECOND], ['two rows with the key in the middle of the second', S.KEY_MID_SECOND_ROW],
    ['a table\'s row that holds all three', S.TABLE_ROW],
  ])('a reply that speaks of it: %s', (_how, rows) => {
    expect(claudeRunAnywayBox(rows)).toBe(false)
  })
  it.each([
    ['no reason', S.NO_REASON], ['the reason\'s words without their colon', S.NO_COLON], ['no question', S.NO_QUESTION], ['the question not at the start of its row', S.QUESTION_NOT_FIRST],
    ['another row over the question', S.ROW_OVER_QUESTION], ['a blank row inside it', S.BLANK_IN_BOX],
    ['the keys not at its end', S.KEYS_NOT_LAST], ['further above the prompt box than the reader looks', S.FAR_ABOVE],
  ])('not the box\'s shape: %s', (_how, rows) => {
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
