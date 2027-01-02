// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): the window's "Conversation resumed".
 *
 * Main pushes `resumed: true` on a tab's flow state when a kept tab's start launched on its conversation (tests/unit/remote-helper/
 * conversation-resumed.test.ts). The window says it in the tab's toast: a state in the toast's own words (TOAST_WORDS.conversationResumed,
 * no sentence), tone info, that goes by itself (a time, not a toast that waits to be closed), once for the start (a Restart resolves it).
 * A partner terminal's flow state is never its tab's. TerminalView's flow-state handler is the one reader, and reads a strict true.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { TOAST_WORDS, LAUNCH_NOTE_MS } from '../../../src/renderer/lib/tab-toast-words'
import { sayConversationResumed, CONVERSATION_RESUMED_ORIGIN } from '../../../src/renderer/utils/conversationResumed'

const tab = (id: string) => ({ id, label: 'Pi', workingDirectory: '/work', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'ssh', provider: 'claude', remoteVia: 'helper', sshConfig: { host: 'pi.lan' } }) as never

beforeEach(() => {
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} } as never)
  useSessionStore.setState({ sessions: [tab('s-1')], activeSessionId: 's-1' } as never)
})

const noticeOf = (id: string) => (usePasteHintStore.getState() as any).notices?.[id] ?? (usePasteHintStore.getState() as any).held?.[id]

describe('the toast', () => {
  it('is the state Conversation resumed in the toast\'s own words: info, a time of its own, no action, no sentence', () => {
    sayConversationResumed('s-1')
    const n = noticeOf('s-1')
    expect(n?.text).toBe(TOAST_WORDS.conversationResumed)
    expect(TOAST_WORDS.conversationResumed).toBe('Conversation resumed')
    expect(n?.tone).toBe('info')
    expect(n?.ms).toBe(LAUNCH_NOTE_MS)
    expect(n?.ms).not.toBeNull()
    expect(n?.origin).toBe(CONVERSATION_RESUMED_ORIGIN)
    expect(n?.action).toBeUndefined()
  })

  it('is said for a tab that exists, and for no other', () => {
    sayConversationResumed('nobody')
    expect(noticeOf('nobody')).toBeUndefined()
  })
})

describe('TerminalView reads it from the flow state push, strictly', () => {
  const src = readFileSync(join(process.cwd(), 'src/renderer/components/TerminalView.tsx'), 'utf8').replace(/\r\n/g, '\n')

  it('a strict true, for the tab\'s own terminal only (a partner terminal\'s flow state is not its tab\'s)', () => {
    expect(src).toMatch(/msg\.resumed === true && parentOfPartnerPtyId\(sessionId\) === null\) sayConversationResumed\(sessionId\)/)
  })

  it('is read from the push and not from the catch-up answer (noteHold alone reads that)', () => {
    const catchUp = src.slice(src.indexOf('bridge.getState(sessionId)'), src.indexOf('bridge.getState(sessionId)') + 300)
    expect(catchUp).not.toMatch(/resumed/)
  })
})
