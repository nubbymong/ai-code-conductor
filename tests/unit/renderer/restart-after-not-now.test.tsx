// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane ASKS41, #820): a resumed session answered Not now stays
 * Not started, and what starts it again asks the account again.
 *
 * A Restart marks the session's account as already chosen
 * (markPredetermined), so its new view spawns without the dialog. For a tab
 * answered Not now that would start it silently on the account it was saved
 * with: the opposite of what the owner chose. So a plain Restart of such a
 * tab takes the Not now mark off and leaves the account for the dialog to
 * ask; a Restart that names an account itself (a Switch account) has chosen
 * it, and does not ask; a Recover takes the mark off and carries on with the
 * account the tab has, as a Recover always does, with no question. The real session store, gate
 * store and Restart; the terminal's own views are not drawn.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const kill = vi.fn()
;(window as any).electronAPI = { pty: { kill, write: vi.fn() } }

const { restartSessionNow, useRestartSession } = await import('../../../src/renderer/hooks/useRestartSession')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { clearSpawned } = await import('../../../src/renderer/ptyTracker')

const tab = (over: Record<string, unknown> = {}) => ({
  id: 's-1', label: 'api-server', workingDirectory: '/work', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude',
  profileId: 'p2', resumeUuid: 'conv-1', resumeCwd: '/work', neverStarted: true, ptyExited: true, ...over,
}) as never

const gate = () => useAccountGateStore.getState()
const live = () => useSessionStore.getState().getSession('s-1')!

beforeEach(() => {
  kill.mockClear()
  clearSpawned('s-1')
  useSessionStore.setState({ sessions: [tab()], activeSessionId: 's-1' })
  useAccountGateStore.setState({ queue: [], predetermined: [], restored: ['s-1'], notNowIds: ['s-1'], askAgainIds: [] })
})

describe('a Restart of a tab answered Not now', () => {
  it('takes the mark off and leaves the account to be asked: no predetermined mark', () => {
    expect(gate().isNotNow('s-1')).toBe(true)
    expect(restartSessionNow(live())).toBe(true)
    expect(gate().isNotNow('s-1')).toBe(false)
    expect(gate().predetermined).toEqual([])
  })

  it('keeps the conversation, the account and the place it was saved with, and stays Not started until a view starts it', () => {
    restartSessionNow(live())
    expect(live()).toMatchObject({ profileId: 'p2', resumeUuid: 'conv-1', resumeCwd: '/work', workingDirectory: '/work', label: 'api-server', neverStarted: true })
  })

  it('a Restart that names the account (a Switch account) has chosen it: it does not ask, and the mark goes', () => {
    expect(restartSessionNow(live(), { profileId: 'p1' })).toBe(true)
    expect(gate().isNotNow('s-1')).toBe(false)
    expect(gate().predetermined).toEqual(['s-1'])
    expect(live().profileId).toBe('p1')
  })

  it('a Restart of a tab that was never answered Not now is as it was: its account is already chosen, no mark to take off', () => {
    useAccountGateStore.setState({ notNowIds: [] })
    expect(restartSessionNow(live())).toBe(true)
    expect(gate().predetermined).toEqual(['s-1'])
    expect(gate().isNotNow('s-1')).toBe(false)
  })

  // Review finding 7: the first Restart takes the mark off, and the view it
  // mounts asks. Many things restart a tab (the tab's own control, but also the
  // helper update, a lost held terminal, a toast's button), so a second Restart
  // can land before that view has reached its decision; it must not read the
  // taken-off mark as "this account was already chosen". Red on e00b4b826,
  // where the second Restart marked the account predetermined.
  it('a second Restart before the new view has asked still asks: the account is not marked as chosen', () => {
    expect(restartSessionNow(live())).toBe(true)
    expect(gate().predetermined).toEqual([])
    expect(restartSessionNow(live())).toBe(true)
    expect(gate().predetermined).toEqual([])
    expect(restartSessionNow(live())).toBe(true)
    expect(gate().predetermined).toEqual([])
  })

  it('once the new view has reached its decision (it consumed the predetermined mark, there being none), a later Restart is as before: the account it asked is chosen', () => {
    restartSessionNow(live())
    // What TerminalView does at its decision: read and clear the mark.
    expect(gate().consumePredetermined('s-1')).toBe(false)
    expect(restartSessionNow(live())).toBe(true)
    expect(gate().predetermined).toEqual(['s-1'])
  })

  it('a Restart that names the account, after one that left it to be asked, has chosen it', () => {
    restartSessionNow(live())
    expect(restartSessionNow(live(), { profileId: 'p1' })).toBe(true)
    expect(gate().predetermined).toEqual(['s-1'])
    expect(live().profileId).toBe('p1')
  })

  it('another session\'s Restart waiting to ask is not touched by this one\'s decision', () => {
    useAccountGateStore.setState({ restored: ['s-1', 's-2'], notNowIds: ['s-1', 's-2'] })
    useSessionStore.setState({ sessions: [tab(), tab({ id: 's-2' })] as never })
    restartSessionNow(live())
    restartSessionNow(useSessionStore.getState().getSession('s-2')!)
    gate().consumePredetermined('s-1')
    expect(restartSessionNow(useSessionStore.getState().getSession('s-2')!)).toBe(true)
    expect(gate().predetermined).toEqual([])
  })

  it('another session\'s mark is not touched', () => {
    useAccountGateStore.setState({ notNowIds: ['s-1', 's-2'] })
    restartSessionNow(live())
    expect(gate().notNowIds).toEqual(['s-2'])
  })
})

describe('a Recover of a tab answered Not now', () => {
  it('takes the mark off, and carries on with the account it has, as a Recover always does', () => {
    let recover: () => void = () => {}
    function Probe() { recover = useRestartSession(useSessionStore.getState().getSession('s-1')).recover; return null }
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root: Root = createRoot(container)
    act(() => { root.render(<Probe />) })
    act(() => { recover() })
    expect(gate().isNotNow('s-1')).toBe(false)
    expect(gate().predetermined).toEqual(['s-1'])
    act(() => { root.unmount() })
    container.remove()
  })
})

afterEach(() => { useAccountGateStore.setState({ queue: [], predetermined: [], notNowIds: [], askAgainIds: [] }) })
