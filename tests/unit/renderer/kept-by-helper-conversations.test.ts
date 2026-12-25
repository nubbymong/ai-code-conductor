// What a tab on a machine knows of its conversation's copy, from main's flow state (utils/keptByHelper.ts noteHelperHold):
// copied here or not, and whether the copy reached its bound. A push that says neither (the machine is away) changes nothing.
// Every name here is made up.
import { describe, it, expect, beforeEach } from 'vitest'
import { noteHelperHold } from '../../../src/renderer/utils/keptByHelper'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'

const tab = () => useSessionStore.getState().sessions.find((s) => s.id === 's1')!

beforeEach(() => {
  useSessionStore.setState({ sessions: [{ id: 's1', sessionType: 'ssh', label: 'one', status: 'idle' }] as never })
})

describe('noteHelperHold and the conversation copy', () => {
  it('copied, then away (nothing said), then left out', () => {
    noteHelperHold('s1', { conversations: true })
    expect(tab().remoteConversations).toBe(true)
    noteHelperHold('s1', {})
    expect(tab().remoteConversations).toBe(true)
    noteHelperHold('s1', { conversations: false })
    expect(tab().remoteConversations).toBeUndefined()
  })

  it('the bound is said with the copy, and goes when the next word of the copy says none', () => {
    noteHelperHold('s1', { conversations: true, copyFull: true })
    expect(tab().remoteCopyFull).toBe(true)
    noteHelperHold('s1', {})
    expect(tab().remoteCopyFull).toBe(true)
    noteHelperHold('s1', { conversations: true })
    expect(tab().remoteCopyFull).toBeUndefined()
  })
})
