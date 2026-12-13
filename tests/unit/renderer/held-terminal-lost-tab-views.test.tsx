// @vitest-environment jsdom
/**
 * The recheck of aicc_planning#473: a session terminal that starts again on
 * its own while its partner terminal runs on (restartSessionNow
 * `keepPartner`, utils/heldTerminalLost.ts) mounts only its own view again.
 * The partner's view, with its output, is not mounted again: the tab keeps
 * its createdAt, which keys the tab and the partner's view, and the session's
 * own view moves by its own count (sessionGeneration, utils/tabViewKeys.ts).
 * A Restart that starts both terminals still mounts both views again.
 *
 * The real session store, Restart, key helpers and partner pane; a tab laid
 * out as App.tsx lays it out (the tab keyed by tabViewKey, the session's view
 * by sessionViewKey, which App.tsx is held to below); TerminalView is a
 * stand-in that counts each mount by its terminal's id.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const mounts = vi.hoisted(() => new Map<string, number>())
vi.mock('../../../src/renderer/components/TerminalView', async () => {
  const { useEffect } = await import('react')
  return {
    default: (p: { sessionId: string }) => {
      useEffect(() => { mounts.set(p.sessionId, (mounts.get(p.sessionId) ?? 0) + 1) }, [])
      return null
    },
  }
})

const kill = vi.fn()
;(window as any).electronAPI = { pty: { kill, write: vi.fn() } }

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')
const { default: PartnerTerminalPane } = await import('../../../src/renderer/components/PartnerTerminalPane')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { restartSessionNow } = await import('../../../src/renderer/hooks/useRestartSession')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')
const { sessionViewKey, tabViewKey } = await import('../../../src/renderer/utils/tabViewKeys')
const { noteSwitchOrigin, switchOrigin, forgetSwitchOrigin } = await import('../../../src/renderer/utils/switchOrigin')
const { sshAuthGiveUpMemory, _resetSshAuthGiveUpForTest } = await import('../../../src/renderer/stores/sshAuthGiveUp')

const tab = (id: string) => ({
  id, configId: `cfg-${id}`, label: id, workingDirectory: '/work', color: '#fff', status: 'working', createdAt: 1, sessionType: 'local', provider: 'claude', shellOnly: true,
}) as never

/** One tab as App.tsx lays it out: the session's view and the partner's. */
function Tab({ id }: { id: string }) {
  const s = useSessionStore((st) => st.sessions.find((x) => x.id === id))
  if (!s) return null
  return (
    <div key={tabViewKey(s)}>
      <TerminalView key={sessionViewKey(s)} sessionId={s.id} />
      <PartnerTerminalPane session={s} inView={null} open={['session']} agentName="Claude" isActive={false} onShow={() => {}} onBack={() => {}} />
    </div>
  )
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  mounts.clear()
  kill.mockClear()
  clearSpawned('tab-a')
  clearSpawned('tab-a-partner')
  forgetSwitchOrigin('tab-a')
  forgetSwitchOrigin('tab-b')
  _resetSshAuthGiveUpForTest()
  useSessionStore.setState({ sessions: [tab('tab-a'), tab('tab-b')], activeSessionId: 'tab-b' })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root.render(<Tab id="tab-a" />) })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('a session terminal that starts again on its own while its partner runs on (the recheck of aicc_planning#473)', () => {
  it('mounts only its own view again: the partner\'s view, with its output, is not mounted again, and the tab in front stays in front', () => {
    markSpawned('tab-a')
    markSpawned('tab-a-partner')
    expect(Object.fromEntries(mounts)).toEqual({ 'tab-a': 1, 'tab-a-partner': 1 })
    act(() => { restartSessionNow(useSessionStore.getState().getSession('tab-a')!, undefined, { pickConversation: false, keepPartner: true }) })
    expect(Object.fromEntries(mounts)).toEqual({ 'tab-a': 2, 'tab-a-partner': 1 })
    expect(kill.mock.calls).toEqual([['tab-a', 'restart']])
    expect(useSessionStore.getState().getSession('tab-a')).toMatchObject({ createdAt: 1, sessionGeneration: 1, status: 'idle' })
    expect(useSessionStore.getState().activeSessionId).toBe('tab-b')
    // Once more: its own count moves on, and the partner's view stays.
    act(() => { restartSessionNow(useSessionStore.getState().getSession('tab-a')!, undefined, { pickConversation: false, keepPartner: true }) })
    expect(Object.fromEntries(mounts)).toEqual({ 'tab-a': 3, 'tab-a-partner': 1 })
  })

  it('forgets what taking the record out would have forgotten, as every Restart does: a Switch account\'s origin and the sign-in shimmer\'s give-up', () => {
    noteSwitchOrigin('tab-a', 'profile-a', 'profile-b')
    sshAuthGiveUpMemory.markGaveUp('tab-a')
    noteSwitchOrigin('tab-b', 'profile-a', 'profile-b')
    act(() => { restartSessionNow(useSessionStore.getState().getSession('tab-a')!, undefined, { pickConversation: false, keepPartner: true }) })
    expect(switchOrigin('tab-a')).toBeNull()
    expect(sshAuthGiveUpMemory.has('tab-a')).toBe(false)
    // Another tab's stay.
    expect(switchOrigin('tab-b')).not.toBeNull()
  })

  it('a tab closed before its restart is not added back, and nothing is mounted', () => {
    const closed = useSessionStore.getState().getSession('tab-a')!
    act(() => { useSessionStore.getState().removeSession('tab-a') })
    act(() => { restartSessionNow(closed, undefined, { pickConversation: false, keepPartner: true }) })
    expect(useSessionStore.getState().getSession('tab-a')).toBeUndefined()
    expect(useSessionStore.getState().sessions.map((s) => s.id)).toEqual(['tab-b'])
    expect(Object.fromEntries(mounts)).toEqual({ 'tab-a': 1, 'tab-a-partner': 1 })
  })

  it('a Restart that starts both terminals mounts both views again, as before', () => {
    markSpawned('tab-a')
    markSpawned('tab-a-partner')
    act(() => { restartSessionNow(useSessionStore.getState().getSession('tab-a')!) })
    expect(Object.fromEntries(mounts)).toEqual({ 'tab-a': 2, 'tab-a-partner': 2 })
    expect(kill.mock.calls).toEqual([['tab-a', 'restart'], ['tab-a-partner', 'restart']])
    expect(useSessionStore.getState().getSession('tab-a')!.createdAt).not.toBe(1)
  })

  it('App.tsx keys the tab and the session\'s view by these helpers', () => {
    const app = fs.readFileSync(path.resolve(process.cwd(), 'src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(app).toMatch(/<div\n\s+key=\{tabViewKey\(session\)\}/)
    expect(app).toMatch(/<TerminalView\n\s+key=\{sessionViewKey\(session\)\}\n\s+sessionId=\{session\.id\}/)
    expect(app).not.toContain("'-main-' + session.createdAt")
  })
})
