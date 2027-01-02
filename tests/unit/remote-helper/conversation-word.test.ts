/**
 * 2.1.3-beta.42 (PARI42 PR 4, D4): a start that was meant to carry on with a conversation and has none to
 * carry on with says so, in one word, on a machine as on this computer.
 *
 * A local start that cannot find its conversation says "Conversation not found" with Pick one
 * (providers/claude/local-launch.ts, the word shared/resume-not-found.ts). A start on a machine used to go on
 * with the newest conversation in the folder instead, silently; it now begins a new one (the launch carries no
 * `--continue` and no `resume --last`), and says what the local one says, through the one sender both starts use
 * (main/start-notes.ts), on the same channel (ptyUsualPathNoteChannel).
 *
 * This file holds the two pure parts: the sender, and the decision whether a start says the word
 * (remote-helper/conversation-word.ts). The starts themselves are conversation-word-start.test.ts.
 *
 * Mutants this must catch: the word said for a start not meant to carry on (a new tab, a start on purpose), for one that
 * carries an id on its line, for one that opens the CLI's own list, for a conversation known to be empty, for an attach to
 * the session the machine kept, for a partner terminal; the word not said where the start was meant to carry on and
 * carries nothing; the sender sending to a closed window or throwing out of a window that is going; a word other than
 * the exact one; the word with Pick one sent where the package's launch can open no list for a pick, or the word without it where it can.
 */
import { describe, it, expect } from 'vitest'
import { sendStartNote } from '../../../src/main/start-notes'
import { conversationWord, type ConversationWordInput } from '../../../src/main/remote-helper/conversation-word'
import { RESUME_NOT_FOUND_NO_LIST_NOTE, RESUME_NOT_FOUND_NOTE } from '../../../src/shared/resume-not-found'
import { ptyUsualPathNoteChannel } from '../../../src/shared/ipc-channels'

describe('the one sender of a start note', () => {
  it('sends the word to the tab\'s own start-note channel, once', () => {
    const sent: Array<[string, unknown[]]> = []
    const win = { isDestroyed: () => false, webContents: { send: (ch: string, ...args: unknown[]) => { sent.push([ch, args]) } } }
    sendStartNote(win, 'tab-1', RESUME_NOT_FOUND_NOTE)
    expect(sent).toEqual([[ptyUsualPathNoteChannel('tab-1'), [RESUME_NOT_FOUND_NOTE]]])
  })
  it('sends nothing to a window that is gone, and lets nothing out of one that is going', () => {
    const sent: unknown[] = []
    sendStartNote({ isDestroyed: () => true, webContents: { send: (...a: unknown[]) => { sent.push(a) } } }, 'tab-1', RESUME_NOT_FOUND_NOTE)
    expect(sent).toEqual([])
    expect(() => sendStartNote({ isDestroyed: () => false, webContents: { send: () => { throw new Error('Object has been destroyed') } } }, 'tab-1', RESUME_NOT_FOUND_NOTE)).not.toThrow()
    expect(() => sendStartNote({ isDestroyed: () => { throw new Error('gone') }, webContents: { send: () => {} } }, 'tab-1', RESUME_NOT_FOUND_NOTE)).not.toThrow()
  })
})

describe('whether a start says Conversation not found', () => {
  /** A start meant to carry on, that carries nothing, whose conversation is not known to be empty, that launched, on a package that can open a list. */
  const SAYS: ConversationWordInput = { conversational: true, meantToCarryOn: true, carriesOn: false, empty: false, attached: false, partner: false, canPick: true }
  it('says it for a start meant to carry on that carries nothing: the word that offers Pick one', () => {
    expect(conversationWord(SAYS)).toBe(RESUME_NOT_FOUND_NOTE)
  })
  it('says it without Pick one where the package\'s launch can open no list for a pick: a press would only start another new conversation', () => {
    expect(conversationWord({ ...SAYS, canPick: false })).toBe(RESUME_NOT_FOUND_NO_LIST_NOTE)
  })
  it.each([
    ['a start not meant to carry on (a new tab, a new conversation on purpose)', { meantToCarryOn: false }],
    ['a start that carries an id (or opens the CLI\'s own list) on its line', { carriesOn: true }],
    ['a conversation known to be empty (its start\'s first words, no turn since): nothing to lose', { empty: true }],
    ['an attach to the session its machine kept: nothing was launched', { attached: true }],
    ['a partner terminal', { partner: true }],
    ['a provider that names no conversation of its tabs', { conversational: false }],
    ['a provider that names no conversation of its tabs, and has no list either', { conversational: false, canPick: false }],
  ] as Array<[string, Partial<ConversationWordInput>]>)('says nothing for %s', (_what, over) => {
    expect(conversationWord({ ...SAYS, ...over })).toBeNull()
  })
  it('a table of every combination: said only where the start was meant to carry on, carries nothing, is not empty, launched, and is its tab\'s own; with Pick one only where the package can pick', () => {
    const bools = [false, true]
    let said = 0
    for (const conversational of bools) for (const meantToCarryOn of bools) for (const carriesOn of bools) for (const empty of bools) for (const attached of bools) for (const partner of bools) for (const canPick of bools) {
      const input = { conversational, meantToCarryOn, carriesOn, empty, attached, partner, canPick }
      const want = conversational && meantToCarryOn && !carriesOn && !empty && !attached && !partner
      expect(conversationWord(input), JSON.stringify(input)).toBe(want ? (canPick ? RESUME_NOT_FOUND_NOTE : RESUME_NOT_FOUND_NO_LIST_NOTE) : null)
      if (want) said++
    }
    expect(said).toBe(2)
  })
})
