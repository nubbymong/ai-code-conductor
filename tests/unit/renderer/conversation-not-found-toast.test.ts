// @vitest-environment jsdom
/**
 * A restored or restarted Claude Code tab whose conversation could not be found
 * starts a new one; it must not be silent about it. Main says so on the tab's
 * start-note channel (src/main/providers/claude/local-launch.ts), and the tab's
 * toast shows a state and, where the resume list can start on this computer, one
 * action, no sentence on screen:
 *   Conversation not found   [Pick one]
 * Pick one is the Restart that opens the resume list (the tab's existing
 * "Pick a conversation"). Where the list cannot start (main sends the second
 * word) the toast is the state alone, and its hover says to type /resume. The
 * app's own action (the real one the toast has, not one a test hands in) is run
 * against a mocked restartSessionNow.
 */
import { describe, it, expect, vi } from 'vitest'
import { sayConversationNotFound, appConversationNotFoundDeps, CONVERSATION_NOT_FOUND_WORDS, type ConversationNotFoundDeps } from '../../../src/renderer/lib/conversationNotFoundToast'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { RESUME_NOT_FOUND_NOTE, RESUME_NOT_FOUND_NO_LIST_NOTE, readResumeNotFoundNote } from '../../../src/shared/resume-not-found'

const { restartSessionNow } = vi.hoisted(() => ({ restartSessionNow: vi.fn(() => true) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ restartSessionNow }))

type Notice = Record<string, unknown> & { text: string; action?: { label: string; run: () => void } }
const TAB = { id: 'tab-1', createdAt: 1, sessionGeneration: 2 } as never

function deps(over: Partial<ConversationNotFoundDeps> = {}): { d: ConversationNotFoundDeps; notices: Array<[string, Notice]>; pick: ReturnType<typeof vi.fn> } {
  const notices: Array<[string, Notice]> = []
  const pick = vi.fn(() => true)
  const d: ConversationNotFoundDeps = {
    getSession: (id) => (id === 'tab-1' ? TAB : undefined),
    notify: (id, n) => { notices.push([id, n as unknown as Notice]) },
    pick,
    // Nothing is kept up here, so there is no first prompt to wait for (conversation-not-found-first-prompt.test.ts runs it on the real stores).
    up: () => [],
    dismiss: () => {},
    watch: () => () => {},
    onPrompt: () => null,
    ...over,
  }
  return { d, notices, pick }
}

describe('the tab says its conversation was not found', () => {
  it('the wire words are the two main sends, and neither is a sentence', () => {
    expect(RESUME_NOT_FOUND_NOTE).toBe('conversation-not-found')
    expect(RESUME_NOT_FOUND_NO_LIST_NOTE).toBe('conversation-not-found-no-list')
    for (const w of [RESUME_NOT_FOUND_NOTE, RESUME_NOT_FOUND_NO_LIST_NOTE]) expect(w).toMatch(/^[a-z]+(-[a-z]+)*$/)
  })

  it('an unknown word is refused: only the two exact words are read, never free text', () => {
    expect(readResumeNotFoundNote(RESUME_NOT_FOUND_NOTE)).toBe(RESUME_NOT_FOUND_NOTE)
    expect(readResumeNotFoundNote(RESUME_NOT_FOUND_NO_LIST_NOTE)).toBe(RESUME_NOT_FOUND_NO_LIST_NOTE)
    for (const bad of ['', 'conversation-not-found-x', 'Conversation not found', 'conversation-not-found ', 'password: something else', 42, null, undefined, {}]) {
      expect(readResumeNotFoundNote(bad)).toBeNull()
    }
  })

  it('one notice: a state and one action of one to three words, no sentence on screen', () => {
    const { d, notices } = deps()
    sayConversationNotFound('tab-1', RESUME_NOT_FOUND_NOTE, d)
    expect(notices).toHaveLength(1)
    const [id, n] = notices[0]
    expect(id).toBe('tab-1')
    expect(n.text).toBe('Conversation not found')
    expect(n.text).toBe(CONVERSATION_NOT_FOUND_WORDS.state)
    expect(n.text.endsWith('.')).toBe(false)
    expect(n.text.length).toBeLessThanOrEqual(32)
    expect(n.action?.label).toBe(CONVERSATION_NOT_FOUND_WORDS.action)
    expect(n.action!.label.split(/\s+/).length).toBeLessThanOrEqual(3)
    expect(n).toMatchObject({ tone: 'info', origin: 'start:tab-1', queue: true, untilSeen: true })
    expect(typeof n.run).toBe('string')
  })

  it('where the resume list cannot start: the same state and no action, and the hover gives the way out in one line', () => {
    const { d, notices, pick } = deps()
    sayConversationNotFound('tab-1', RESUME_NOT_FOUND_NO_LIST_NOTE, d)
    expect(notices).toHaveLength(1)
    const n = notices[0][1]
    expect(n.text).toBe(CONVERSATION_NOT_FOUND_WORDS.state)
    expect(n.action).toBeUndefined()
    expect(n.title).toBe(CONVERSATION_NOT_FOUND_WORDS.noListWhy)
    expect(n.title).toBe('In the tab, type /resume to pick an earlier conversation')
    expect(n).toMatchObject({ tone: 'info', origin: 'start:tab-1', queue: true, untilSeen: true })
    expect(pick).not.toHaveBeenCalled()
  })

  it('where it can start: Pick one, and the hover says why the tab is on a new conversation', () => {
    const { d, notices } = deps()
    sayConversationNotFound('tab-1', RESUME_NOT_FOUND_NOTE, d)
    expect(notices[0][1].action?.label).toBe('Pick one')
    expect(notices[0][1].title).toBe(CONVERSATION_NOT_FOUND_WORDS.why)
  })

  it('the action restarts the tab with its resume list open', () => {
    const { d, notices, pick } = deps()
    sayConversationNotFound('tab-1', RESUME_NOT_FOUND_NOTE, d)
    notices[0][1].action!.run()
    expect(pick).toHaveBeenCalledTimes(1)
    expect(pick).toHaveBeenCalledWith(TAB)
  })

  it('a tab that is gone says nothing', () => {
    const { d, notices } = deps({ getSession: () => undefined })
    sayConversationNotFound('tab-1', RESUME_NOT_FOUND_NOTE, d)
    expect(notices).toEqual([])
  })

  it('a tab that is gone by the time the action is pressed does nothing', () => {
    let present = true
    const { d, notices, pick } = deps({ getSession: () => (present ? TAB : undefined) })
    sayConversationNotFound('tab-1', RESUME_NOT_FOUND_NOTE, d)
    present = false
    notices[0][1].action!.run()
    expect(pick).not.toHaveBeenCalled()
  })
})

describe('the app\'s own action, run for real', () => {
  it('Pick one restarts the tab with its resume list open and its partner terminal kept', () => {
    restartSessionNow.mockClear()
    expect(appConversationNotFoundDeps().pick(TAB)).toBe(true)
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
    expect(restartSessionNow).toHaveBeenCalledWith(TAB, undefined, { pickConversation: true, keepPartner: true })
  })

  it('the press of the toast the app raises does the same, for the tab as the store holds it', () => {
    restartSessionNow.mockClear()
    useSessionStore.setState({ sessions: [TAB] })
    usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
    sayConversationNotFound('tab-1')
    const shown = usePasteHintStore.getState().notices['tab-1']
    expect(shown?.text).toBe('Conversation not found')
    shown!.action!.run()
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
    expect(restartSessionNow).toHaveBeenCalledWith(TAB, undefined, { pickConversation: true, keepPartner: true })
  })
})
