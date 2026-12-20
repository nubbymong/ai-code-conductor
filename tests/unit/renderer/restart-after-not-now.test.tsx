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
const { useAccountGateStore, GATE_NOT_NOW } = await import('../../../src/renderer/stores/accountGateStore')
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

  // Review finding (NIT), the other order of finding 7: a Restart while the
  // dialog is still up (the tab was not answered yet) marks the account as
  // chosen, and the view it mounts returns at isPending before it reads that
  // mark. Answered Not now afterwards, nothing chose the account: the stale
  // mark must go, or the next Restart starts the session on its saved account
  // without asking. Red on 49a379ceb.
  it('a Restart while the dialog is up, then Not now: the next Restart still asks, and the stale mark is gone', async () => {
    useAccountGateStore.setState({ notNowIds: [], queue: [] })
    const answer = gate().requestChoice('s-1', 'api-server', 'p2')
    expect(gate().isPending('s-1')).toBe(true)
    expect(restartSessionNow(live())).toBe(true)
    expect(gate().predetermined).toEqual(['s-1'])
    gate().notNow()
    await expect(answer).resolves.toBe(GATE_NOT_NOW)
    expect(gate().isNotNow('s-1')).toBe(true)
    expect(gate().predetermined).toEqual([])
    expect(restartSessionNow(live())).toBe(true)
    expect(gate().predetermined).toEqual([])
    expect(gate().isAskAgain('s-1')).toBe(true)
    // What TerminalView reads at its decision: no account chosen.
    expect(gate().consumePredetermined('s-1')).toBe(false)
  })

  it('Not now leaves another session\'s predetermined mark alone', () => {
    useAccountGateStore.setState({ notNowIds: [], queue: [], predetermined: ['s-2'] })
    void gate().requestChoice('s-1', 'api-server', 'p2')
    gate().notNow()
    expect(gate().predetermined).toEqual(['s-2'])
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
