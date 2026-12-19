// @vitest-environment jsdom
/**
 * RESUME40 recheck MINOR 1 (2.1.3-beta.40): "Pick one" restarts the tab with its
 * resume list open, and a Restart of a Claude Code tab takes the conversation
 * the tab itself captured over that list. So once the user has sent a message in
 * the new conversation the press would end it and resume it again, and a turn
 * that runs would be cut off. The toast is therefore only ever up while the new
 * conversation is empty: it goes when the tab's first prompt is sent, which the
 * tab's main agent's UserPromptSubmit hook event says (the one-shot listener
 * the paste hints use, utils/promptSent.ts).
 *  - That tab's prompt takes the toast away, the one on show and the one that
 *    waits behind another start note alike; the other start note stays.
 *  - Another tab's prompt, a subagent's (it carries an agent id) and any other
 *    event leave it.
 *  - The listener ends with the toast (its own time, or taken away), with the
 *    tab's run (a Restart) and with the tab (closed): none is left.
 *  - No hook feed: the toast shows as before and nothing listens.
 * Red before the fix: the toast stayed up after the prompt and nothing listened.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ restartSessionNow: () => true }))

const { sayConversationNotFound } = await import('../../../src/renderer/lib/conversationNotFoundToast')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { LAUNCH_NOTE_MS } = await import('../../../src/renderer/lib/tab-toast-words')
import type { HookEventSignal } from '../../../src/shared/hook-types'

/** The hook feed the renderer hears (window.electronAPI.hooks.onEvent). */
const listeners = new Set<(e: HookEventSignal) => void>()
const onEvent = vi.fn((cb: (e: HookEventSignal) => void) => { listeners.add(cb); return () => { listeners.delete(cb) } })
const hookEvent = (sessionId: string, event: string, agentId?: string): void => {
  for (const cb of [...listeners]) cb({ sessionId, event, ...(agentId ? { agentId } : {}), ts: Date.now() })
}

const tab = (id: string, createdAt = 1): never => ({ id, createdAt, sessionGeneration: 0 }) as never
const store = (): ReturnType<typeof usePasteHintStore.getState> => usePasteHintStore.getState()
const shownText = (id: string): string | undefined => store().notices[id]?.text
const waiting = (id: string): string[] => (store().queued[id] ?? []).map((n) => n.text)

beforeEach(() => {
  vi.useFakeTimers()
  listeners.clear()
  onEvent.mockClear()
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
  useSessionStore.setState({ sessions: [tab('a1'), tab('a2'), tab('a3'), tab('a4'), tab('a5'), tab('a6'), tab('a7'), tab('a8'), tab('a9')] })
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { hooks: { onEvent } }
})
afterEach(() => {
  vi.useRealTimers()
  delete (window as unknown as { electronAPI?: unknown }).electronAPI
})

describe('the Conversation not found toast goes once the tab\'s first prompt is sent', () => {
  it('the tab\'s own prompt takes it away, and the listener with it', () => {
    sayConversationNotFound('a1')
    expect(shownText('a1')).toBe('Conversation not found')
    expect(listeners.size).toBe(1)
    hookEvent('a1', 'UserPromptSubmit')
    expect(shownText('a1')).toBeUndefined()
    expect(listeners.size).toBe(0)
  })

  it('another tab\'s prompt, a subagent\'s and any other event leave it', () => {
    sayConversationNotFound('a2')
    hookEvent('a3', 'UserPromptSubmit')
    hookEvent('a2', 'UserPromptSubmit', 'agent-1')
    hookEvent('a2', 'Stop')
    hookEvent('a2', 'PreToolUse')
    expect(shownText('a2')).toBe('Conversation not found')
    expect(listeners.size).toBe(1)
  })

  it('it waiting behind another start note goes too, and that note stays', () => {
    usePasteHintStore.getState().notify('a3', { text: 'Arguments left out', raw: true, tone: 'info', ms: LAUNCH_NOTE_MS, origin: 'start:a3', queue: true, untilSeen: true })
    sayConversationNotFound('a3')
    expect(shownText('a3')).toBe('Arguments left out')
    expect(waiting('a3')).toEqual(['Conversation not found'])
    hookEvent('a3', 'UserPromptSubmit')
    expect(waiting('a3')).toEqual([])
    expect(shownText('a3')).toBe('Arguments left out')
    expect(listeners.size).toBe(0)
  })

  it('a start note the toast had been waiting behind does not leave it on show later', () => {
    usePasteHintStore.getState().notify('a4', { text: 'Arguments left out', raw: true, tone: 'info', ms: 1000, origin: 'start:a4', queue: true })
    sayConversationNotFound('a4')
    hookEvent('a4', 'UserPromptSubmit')
    vi.advanceTimersByTime(1500)
    expect(shownText('a4')).toBeUndefined()
    expect(waiting('a4')).toEqual([])
  })

  it('its own time running out ends the listener: a later prompt takes a newer notice of the tab nowhere', () => {
    sayConversationNotFound('a5')
    store().seen('a5', store().notices['a5']!.key)
    vi.advanceTimersByTime(LAUNCH_NOTE_MS - 100)
    expect(shownText('a5')).toBe('Conversation not found')
    expect(listeners.size).toBe(1)
    vi.advanceTimersByTime(200)
    expect(shownText('a5')).toBeUndefined()
    expect(listeners.size).toBe(0)
    usePasteHintStore.getState().notify('a5', { text: 'Conversation not found', tone: 'info', ms: null, origin: 'start:a5' })
    hookEvent('a5', 'UserPromptSubmit')
    expect(shownText('a5')).toBe('Conversation not found')
  })

  it('taken away by other means (answered), it ends the listener', () => {
    sayConversationNotFound('a6')
    store().dismiss('a6')
    expect(listeners.size).toBe(0)
  })

  it('a Restart of the tab ends the listener', () => {
    sayConversationNotFound('a7')
    expect(listeners.size).toBe(1)
    useSessionStore.setState({ sessions: useSessionStore.getState().sessions.map((s) => (s.id === 'a7' ? tab('a7', 2) : s)) })
    expect(listeners.size).toBe(0)
  })

  it('the tab closing ends the listener', () => {
    sayConversationNotFound('a8')
    expect(listeners.size).toBe(1)
    useSessionStore.setState({ sessions: useSessionStore.getState().sessions.filter((s) => s.id !== 'a8') })
    expect(listeners.size).toBe(0)
  })

  it('said twice before a prompt, one prompt takes both and no listener is left', () => {
    sayConversationNotFound('a9')
    sayConversationNotFound('a9')
    expect(listeners.size).toBe(2)
    hookEvent('a9', 'UserPromptSubmit')
    expect(shownText('a9')).toBeUndefined()
    expect(waiting('a9')).toEqual([])
    expect(listeners.size).toBe(0)
  })

  it('no hook feed: the toast shows as before and nothing listens', () => {
    delete (window as unknown as { electronAPI?: unknown }).electronAPI
    sayConversationNotFound('a1')
    expect(shownText('a1')).toBe('Conversation not found')
    expect(listeners.size).toBe(0)
  })

  it('a tab that is gone says nothing and listens to nothing', () => {
    sayConversationNotFound('nobody')
    expect(shownText('nobody')).toBeUndefined()
    expect(onEvent).not.toHaveBeenCalled()
  })
})
