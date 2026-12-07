// @vitest-environment jsdom
// planning #542: the session store's reorderSessions, and the order surviving
// a save and a restore.
//
// The sidebar, the tab strip and the saved session set all read the store's
// one array (beta.31 plan, D10), so a reorder is a permutation of that array:
// only the slots one list's sessions hold move, on the LIVE array at the
// moment of the call. A new session is appended (addSession), so it lands at
// the bottom of its list.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import type { SessionState as SavedState, SavedSession } from '../../../src/shared/types'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'

const save = vi.fn(async (_state: SavedState) => true)
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  session: { save, clear: vi.fn(async () => true), load: vi.fn(), hasSaved: vi.fn() },
  logsdb: { getResumeTarget: async () => null },
  pty: { tabsRestored: () => {}, tabsComingBack: () => {} },
}

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSessionAutosave } = await import('../../../src/renderer/hooks/useSessionAutosave')
const { buildSessionState, restoreSavedSessions } = await import('../../../src/renderer/session-persistence')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { useCommandBarStore } = await import('../../../src/renderer/stores/commandBarStore')

const sess = (id: string, configId?: string, extra: Record<string, unknown> = {}) =>
  ({ id, configId, label: id, workingDirectory: 'C:/work', model: 'x', color: '#89B4FA', identityColorKey: IDENTITY_COLOR_KEYS[0], status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude', ...extra }) as any

const ids = () => useSessionStore.getState().sessions.map((s) => s.id)
const home = new Set(['h1', 'h2', 'h3'])

beforeEach(() => {
  save.mockClear()
  useSessionStore.setState({ sessions: [sess('h1', 'c1'), sess('ask', undefined, { kind: 'ask' }), sess('w1', 'cw'), sess('h2', 'c2'), sess('h3', 'c3')], activeSessionId: 'w1', isRestoring: false })
  useAccountGateStore.setState({ queue: [], predetermined: [], restored: [] })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(async () => undefined) } as any)
  useDetachedRemotesStore.setState({ entries: [] })
  useCommandBarStore.setState({ reconcile: vi.fn() } as any)
})

describe('sessionStore.reorderSessions', () => {
  it('moves a session inside its list; every other session, the Ask session included, keeps its index', () => {
    expect(useSessionStore.getState().reorderSessions(home, 'h3', 'h1', 'before')).toBe(true)
    expect(ids()).toEqual(['h3', 'ask', 'w1', 'h1', 'h2'])
    expect(useSessionStore.getState().activeSessionId).toBe('w1')
  })

  it('works on the live array: a telemetry tick that landed after the drag began is kept', () => {
    useSessionStore.getState().updateSession('h1', { contextPercent: 42 })
    useSessionStore.getState().reorderSessions(home, 'h1', 'h3', 'after')
    const s = useSessionStore.getState().sessions
    expect(s.map((x) => x.id)).toEqual(['h2', 'ask', 'w1', 'h3', 'h1'])
    expect(s.find((x) => x.id === 'h1')!.contextPercent).toBe(42)
  })

  it('refuses, and leaves the array as it was, for a drop across lists, a stale list, or a no-op', () => {
    const before = useSessionStore.getState().sessions
    expect(useSessionStore.getState().reorderSessions(home, 'h1', 'w1', 'before')).toBe(false)
    expect(useSessionStore.getState().reorderSessions(undefined, 'h1', 'h2', 'after')).toBe(false)
    expect(useSessionStore.getState().reorderSessions(home, 'h1', 'h2', 'before')).toBe(false)
    expect(useSessionStore.getState().sessions).toBe(before)
  })

  it('a new session is appended, so it lands at the bottom of its list after a reorder', () => {
    useSessionStore.getState().reorderSessions(home, 'h3', 'h1', 'before')
    useSessionStore.getState().addSession(sess('h4', 'c1'))
    expect(ids().filter((id) => id.startsWith('h'))).toEqual(['h3', 'h1', 'h2', 'h4'])
  })
})

describe('the order survives a save and a restore', () => {
  it('saves the sessions in the reordered order, and restores them in it', async () => {
    useSessionStore.getState().reorderSessions(home, 'h3', 'h1', 'before')
    useSessionStore.getState().reorderSessions(home, 'h2', 'h1', 'before')
    const expected = ['h3', 'ask', 'w1', 'h2', 'h1']
    expect(ids()).toEqual(expected)
    const saved = buildSessionState()
    expect(saved.sessions.map((s: SavedSession) => s.id)).toEqual(expected)

    // A fresh start: the store is empty, the saved set comes back.
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: true })
    const ok = await restoreSavedSessions(saved, { current: true }, {
      probeGoneSessions: vi.fn(async () => [] as string[]),
      pingAllDetachedHosts: vi.fn(async () => {}),
    })
    expect(ok).toBe(true)
    expect(ids()).toEqual(expected)
  })
})

describe('a reorder is saved on its own', () => {
  // The autosave compares the session ids IN ORDER (sessionsKey, and again
  // accountsKey), so a reorder (same ids, new order, no add and no remove)
  // writes the file by itself. If both keys were ever sorted or compared as a
  // set, a reorder would wait for the next add, remove or quit, and a crash in
  // between would lose the order.
  it('a reorder with no add or remove makes the autosave write the new order', () => {
    vi.useFakeTimers()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const Host = () => { useSessionAutosave(); return null }
    act(() => { root.render(createElement(Host)) })
    try {
      expect(useSessionStore.getState().reorderSessions(home, 'h3', 'h1', 'before')).toBe(true)
      // The file may go out at once or after the debounce; either way it is
      // written, once, and holds the new order.
      vi.advanceTimersByTime(1000)
      expect(save).toHaveBeenCalledTimes(1)
      expect(save.mock.calls.at(-1)![0].sessions.map((s: SavedSession) => s.id)).toEqual(['h3', 'ask', 'w1', 'h1', 'h2'])
    } finally {
      act(() => { root.unmount() })
      container.remove()
      vi.useRealTimers()
    }
  })
})
