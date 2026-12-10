// @vitest-environment jsdom
/**
 * 2.1.3-beta.34 (lane NS): a /rename in Claude Code renames the tab.
 *
 * The app hands Claude Code the tab's name at every start, and Claude Code
 * reports the session's name on its status line (`sessionName`, from the
 * local bridge, from the session helper's status and from the status line
 * shims of the usual SSH path alike). A reported name
 * that changes, in a run whose session has carried the tab's name, is the
 * user's /rename: the tab takes it through the store's one rename path
 * (nameSession: its custom name and the logs/history DB's name), which a
 * rename in the app uses too, and which never ends an inline rename open on
 * another tab. A rename in the app while the session runs is not undone by
 * the old name the session still reports; Claude Code's own generated title
 * for an unnamed conversation is never taken; a new run starts again; an Ask
 * Conductor tab keeps its name. The real hook, the real store and the real
 * router, with the preload bridge faked.
 */
import React, { createElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

const { useStatuslineSubscription } = await import('../../../src/renderer/hooks/useStatuslineSubscription')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')
const { sessionNamePickup, __resetSessionNamePickupForTests } = await import('../../../src/renderer/lib/sessionNamePickup')

let cb: ((d: Record<string, unknown>) => void) | null = null
const mounted: Array<() => void> = []
const renames: Array<Record<string, unknown>> = []

function mountHook(id = 's1'): void {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const hookRoot = createRoot(host)
  const Host: React.FC = () => { useStatuslineSubscription(id); return null }
  act(() => { hookRoot.render(createElement(Host)) })
  mounted.push(() => { act(() => { hookRoot.unmount() }); host.remove() })
}
const tick = (d: Record<string, unknown>) => act(() => { cb!({ sessionId: 's1', ...d }) })
const tab = (id = 's1') => useSessionStore.getState().sessions.find((s) => s.id === id)!

beforeEach(() => {
  cb = null
  renames.length = 0
  __resetSessionNamePickupForTests()
  ;(globalThis as any).window.electronAPI = {
    statusline: { onUpdate: (fn: any) => { cb = fn; return () => { cb = null } } },
    logs2: { renameSession: (r: Record<string, unknown>) => { renames.push(r) } },
    pty: { write: vi.fn() },
  }
  useSessionStore.setState({
    sessions: [
      { id: 's1', label: 'fix login bug', workingDirectory: '/', model: 'opus', color: '#fff', status: 'working', createdAt: 0, sessionType: 'local', provider: 'claude' } as any,
      { id: 's2', label: 'other', workingDirectory: '/', model: 'opus', color: '#fff', status: 'idle', createdAt: 0, sessionType: 'local', provider: 'claude' } as any,
    ],
    activeSessionId: 's1',
    renamingSessionId: null,
  })
  markSpawned('s1')
})
afterEach(() => {
  while (mounted.length) mounted.pop()!()
  clearSpawned('s1')
})

describe('through the status line subscription', () => {
  // Mutation to prove this can fail: leave the pickup out of useStatuslineSubscription.
  it('a /rename after the tab\'s name was reported renames the tab, through the one rename path', () => {
    mountHook()
    tick({ sessionName: 'fix login bug' })
    expect(tab().customName).toBeUndefined()
    tick({ sessionName: "Zoë's \"big\" fix & $(id)" })
    expect(tab().customName).toBe("Zoë's \"big\" fix & $(id)")
    expect(renames).toEqual([{ sessionId: 's1', configLabel: "Zoë's \"big\" fix & $(id)", customName: "Zoë's \"big\" fix & $(id)" }])
    // The same name again changes nothing.
    tick({ sessionName: "Zoë's \"big\" fix & $(id)" })
    expect(renames).toHaveLength(1)
  })

  it('an inline rename open on another tab stays open', () => {
    mountHook()
    act(() => { useSessionStore.getState().beginRename('s2') })
    tick({ sessionName: 'fix login bug' })
    tick({ sessionName: 'renamed there' })
    expect(tab().customName).toBe('renamed there')
    expect(useSessionStore.getState().renamingSessionId).toBe('s2')
  })

  // Mutation to prove this can fail: rename on any change, named or not.
  it('a rename in the app while the session runs is not undone by the old name it still reports', () => {
    mountHook()
    tick({ sessionName: 'fix login bug' })
    act(() => { useSessionStore.getState().renameSession('s1', 'renamed in the app') })
    tick({ sessionName: 'fix login bug' })
    tick({ sessionName: 'fix login bug' })
    expect(tab().customName).toBe('renamed in the app')
    // A /rename after it is still taken.
    tick({ sessionName: 'then renamed there' })
    expect(tab().customName).toBe('then renamed there')
  })

  it('a session that never carried the tab\'s name: its generated title is never taken', () => {
    mountHook()
    tick({ sessionName: 'Fix the login redirect loop' })
    tick({ sessionName: 'Fix the login redirect loop and tests' })
    expect(tab().customName).toBeUndefined()
    expect(renames).toEqual([])
  })

  it('a /clear that leaves the name behind: the new conversation\'s generated title is never taken', () => {
    mountHook()
    tick({ sessionName: 'fix login bug', transcriptPath: '/p/one.jsonl' })
    tick({ transcriptPath: '/p/two.jsonl' })
    tick({ sessionName: 'Investigate flaky test', transcriptPath: '/p/two.jsonl' })
    expect(tab().customName).toBeUndefined()
    // The first conversation's /rename still is.
    tick({ sessionName: 'renamed there', transcriptPath: '/p/one.jsonl' })
    expect(tab().customName).toBe('renamed there')
  })

  // Review finding 1 (fixer round): a tab through the session helper on
  // another machine has no transcript path on its status, only the
  // conversation's id (claudeRemoteStatusLine conversationId). Mutation to
  // prove this can fail: key the pickup on transcriptPath alone.
  it('a helper tab on another machine: a /clear there is a new conversation, whose generated title is never taken', () => {
    const one = '11111111-1111-4111-8111-111111111111'
    const two = '22222222-2222-4222-8222-222222222222'
    mountHook()
    tick({ sessionName: 'fix login bug', conversationId: one })
    tick({ conversationId: two })
    tick({ sessionName: 'Investigate flaky test', conversationId: two })
    expect(tab().customName).toBeUndefined()
    expect(renames).toEqual([])
    // The named conversation's own /rename still is taken.
    tick({ sessionName: 'renamed there', conversationId: one })
    expect(tab().customName).toBe('renamed there')
  })

  it('a helper tab on another machine: a /resume there of another named conversation does not rename the tab', () => {
    const one = '11111111-1111-4111-8111-111111111111'
    const other = '33333333-3333-4333-8333-333333333333'
    mountHook()
    tick({ sessionName: 'fix login bug', conversationId: one })
    tick({ sessionName: 'an older conversation', conversationId: other })
    expect(tab().customName).toBeUndefined()
  })

  // Review finding 3 (fixer round): a tab on the usual SSH path. Its status
  // is the remote status line shim's (ssh-shim.ts): the tab's own id, the
  // session's name and the conversation's id, and no transcript path
  // (ssh-shim-session-name.test.ts runs both shims and ties what they send,
  // through the main process' ingest, to this shape). Mutation to prove this
  // can fail: key the pickup on transcriptPath alone, or leave the pickup out
  // of useStatuslineSubscription.
  describe('a tab on the usual SSH path (the shim\'s payload: sessionName and conversationId, no transcriptPath)', () => {
    const one = '11111111-1111-4111-8111-111111111111'
    const two = '22222222-2222-4222-8222-222222222222'
    const sshTab = () => act(() => { useSessionStore.getState().updateSession('s1', { sessionType: 'ssh' } as any) })

    it('a /rename there renames the tab, through the one rename path', () => {
      sshTab()
      mountHook()
      tick({ sessionName: 'fix login bug', conversationId: one })
      expect(tab().customName).toBeUndefined()
      tick({ sessionName: 'renamed there', conversationId: one })
      expect(tab().customName).toBe('renamed there')
      expect(renames).toEqual([{ sessionId: 's1', configLabel: 'renamed there', customName: 'renamed there' }])
      // The same name again changes nothing.
      tick({ sessionName: 'renamed there', conversationId: one })
      expect(renames).toHaveLength(1)
    })

    it('a /clear there is a new conversation: its generated title is never taken, and the named one\'s own /rename still is', () => {
      sshTab()
      mountHook()
      tick({ sessionName: 'fix login bug', conversationId: one })
      tick({ conversationId: two })
      tick({ sessionName: 'Investigate flaky test', conversationId: two })
      expect(tab().customName).toBeUndefined()
      expect(renames).toEqual([])
      tick({ sessionName: 'renamed there', conversationId: one })
      expect(tab().customName).toBe('renamed there')
    })

    it('the account fields the same ticks carry do not hide it (the shim\'s POST also gives the account and the usage)', () => {
      sshTab()
      mountHook()
      tick({ sessionName: 'fix login bug', conversationId: one, accountEmail: 'dev@example.com', rateLimitWeekly: 12 })
      tick({ sessionName: 'renamed there', conversationId: one, accountEmail: 'dev@example.com', rateLimitWeekly: 13 })
      expect(tab().customName).toBe('renamed there')
      expect(tab().accountEmail).toBe('dev@example.com')
    })
  })

  it('a background agent\'s updates between the session\'s own do not hide a /rename', () => {
    mountHook()
    tick({ sessionName: 'fix login bug', transcriptPath: '/p/main.jsonl' })
    tick({ sessionName: 'fix login bug', transcriptPath: '/p/agent.jsonl' })
    tick({ sessionId: 's1' })
    tick({ sessionName: 'renamed there', transcriptPath: '/p/main.jsonl' })
    expect(tab().customName).toBe('renamed there')
  })

  it('a new run starts again: its first name is where it starts', () => {
    mountHook()
    tick({ sessionName: 'fix login bug' })
    markSpawned('s1')
    tick({ sessionName: 'an older name a kept session still has' })
    expect(tab().customName).toBeUndefined()
  })

  it('an Ask Conductor tab keeps its name', () => {
    useSessionStore.setState({ sessions: [{ ...tab(), kind: 'ask', label: 'Ask Conductor' } as any, tab('s2')] })
    mountHook()
    tick({ sessionName: 'Ask Conductor' })
    tick({ sessionName: 'renamed there' })
    expect(tab().customName).toBeUndefined()
  })
})

describe('sessionNamePickup', () => {
  const T = { id: 't', label: 'base' }
  beforeEach(() => __resetSessionNamePickupForTests())

  it('a name in the Windows shells\' form is the tab\'s own name', () => {
    const t = { ...T, customName: 'say "hi" 100%' }
    expect(sessionNamePickup(t, { sessionName: 'say ”hi” 100％' }, 1)).toBeNull()
    expect(sessionNamePickup(t, { sessionName: 'say hello' }, 1)).toBe('say hello')
  })

  it('cleans and cuts what it takes to the rename field\'s 80 characters', () => {
    sessionNamePickup(T, { sessionName: 'base' }, 1)
    expect(sessionNamePickup(T, { sessionName: `a\u001b[31m\tb${'x'.repeat(200)}` }, 1)).toBe(`a [31m b${'x'.repeat(72)}`)
  })

  it('nothing to take from what is not a name', () => {
    sessionNamePickup(T, { sessionName: 'base' }, 1)
    for (const v of [undefined, null, '', ' ', 42, {}]) expect(sessionNamePickup(T, { sessionName: v }, 1)).toBeNull()
  })
})
