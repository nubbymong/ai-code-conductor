// @vitest-environment jsdom
//
// 2.1.3-beta.44 (the approved drawing "Switch account" v4): what each door of
// the one Switch account list shows and does before the list itself. The list
// is switch-menu.test.tsx's.
//
// PURE: the real stores and hook; a fake window.electronAPI; nothing spawns.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import { useHostAccountsStore, resetHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(window as any).electronAPI = { ...((window as any).electronAPI ?? {}) }

const { useSwitchNext, ACCOUNT_CHANGED_MS } = await import('../../../src/renderer/components/switch-account/useSwitchNext')
const { useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { useSwitchChoiceStore } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
import type { SwitchAccountItem } from '../../../src/renderer/utils/switchAccountItems'

const tab = (over: Partial<Session> = {}): Session => ({
  id: 'sess-1', label: 'web-app', workingDirectory: 'C:/work', model: 'claude-sonnet', color: '#89B4FA',
  status: 'idle', createdAt: 1_000_000, sessionType: 'local', provider: 'claude', profileId: 'p1', ...over,
})
const item = (value: string, label: string, address: string, active = false): SwitchAccountItem =>
  ({ value, label, detail: address, title: address || label, active, disabled: false })
const ITEMS = [item('p1', 'Work', 'one@example.com', true), item('p2', 'Home', 'two@example.com'), item('p3', 'Home', 'three@example.com')]

let container: HTMLDivElement
let root: Root
let seen: ReturnType<typeof useSwitchNext> | null = null
function Probe({ session, items }: { session: Session; items: SwitchAccountItem[] }) {
  seen = useSwitchNext(session, items)
  return null
}
const show = async (session: Session, items = ITEMS) => {
  await act(async () => { root.render(<Probe session={session} items={items} />) })
}

beforeEach(() => {
  seen = null
  useSwitchChoiceStore.getState().clear()
  useSwitchChoiceStore.setState({ waiting: {} })
  useSwitchMenuStore.getState().close()
  resetHostAccountsStore()
  useSessionStore.setState({ sessions: [tab()], activeSessionId: 'sess-1' })
  useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'one@example.com' }, { id: 'p3', name: 'Home', accountEmail: 'three@example.com' }] as never })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('what the account of the status line says of a switch', () => {
  it('nothing, with no switch waiting and no sign-in: no target, no address for a name of its own', async () => {
    await show(tab())
    expect(seen).toEqual({ address: '', to: null, signingIn: false, open: false, changed: false })
  })

  it('a switch that waits: what for is at most four words after "Waiting:", with no full stop', async () => {
    const { switchHoldWords, waitingWords } = await import('../../../src/renderer/components/switch-account/switchWait')
    for (const hold of [1, 5, 999, 'turn', 'question', 'link', 'switch'] as const) {
      const said = waitingWords(switchHoldWords(hold))
      expect(said.startsWith('Waiting: '), said).toBe(true)
      expect(said.slice('Waiting: '.length).split(' ').length, said).toBeLessThanOrEqual(3)
      expect(said.split(' ').length, said).toBeLessThanOrEqual(4)
      expect(said.endsWith('.'), said).toBe(false)
    }
  })

  it('a switch that waits: the account it goes to, told by its address where two are named alike', async () => {
    await show(tab())
    await act(async () => { useSwitchChoiceStore.setState({ waiting: { 'sess-1': 'p3' } }) })
    expect(seen!.to).toMatchObject({ name: 'Home', address: 'three@example.com' })
    expect(seen!.to!.colour).toBeTruthy()
    await act(async () => { useSwitchChoiceStore.setState({ waiting: {} }) })
    expect(seen!.to).toBeNull()
  })

  it('Signing in while the sign-in tab the list started runs; not after it has ended or closed', async () => {
    await show(tab())
    await act(async () => {
      useSessionStore.setState({ sessions: [tab(), tab({ id: 'sign-1' })] })
      useHostAccountsStore.getState().waitForSignIn({ sessionId: 'sess-1', createdAt: tab().createdAt, signInTabId: 'sign-1', did: '', profileId: 'p2', mode: 'pick', carry: false })
    })
    expect(seen!.signingIn).toBe(true)
    await act(async () => { useSessionStore.getState().updateSession('sign-1', { ptyExited: true }) })
    expect(seen!.signingIn).toBe(false)
    await act(async () => { useSessionStore.setState({ sessions: [tab()] }) })
    expect(seen!.signingIn).toBe(false)
  })

  it('a sign-in the list started, and the question after it: the arrow and the account it goes to', async () => {
    await show(tab())
    const signingInTo = async (profileId: string) => {
      await act(async () => { useHostAccountsStore.getState().waitForSignIn({ sessionId: 'sess-1', createdAt: tab().createdAt, signInTabId: 'sign-1', did: '', profileId, mode: 'pick', carry: false }) })
    }
    await signingInTo('p3')
    expect(seen!.to).toMatchObject({ name: 'Home', address: 'three@example.com' })
    // The tab's own account signed in again is nowhere else to go.
    await signingInTo('p1')
    expect(seen!.to).toBeNull()
    await act(async () => { resetHostAccountsStore() })
    const ask = async (more: { afterSignIn?: true }) => {
      await act(async () => { useSwitchChoiceStore.getState().ask({ sessionId: 'sess-1', toId: 'p2', proceed: () => {}, ...more }) })
    }
    await ask({ afterSignIn: true })
    expect(seen!.to).toMatchObject({ name: 'Home', address: 'two@example.com' })
    // A question a pick asks is the list's own: no arrow behind it.
    await ask({})
    expect(seen!.to).toBeNull()
  })

  it('open only while the list stands at the status line of this session', async () => {
    await show(tab())
    await act(async () => { useSwitchMenuStore.setState({ open: { sessionId: 'sess-1', from: 'head', anchor: null, keys: false, seq: 1 } }) })
    expect(seen!.open).toBe(false)
    await act(async () => { useSwitchMenuStore.setState({ open: { sessionId: 'sess-1', from: 'strip', anchor: null, keys: false, seq: 2 } }) })
    expect(seen!.open).toBe(true)
  })

  it('the account stands out for a moment after it changes, and not because another tab is shown', async () => {
    vi.useFakeTimers()
    await show(tab())
    await show(tab({ id: 'sess-2', profileId: 'p2' }))
    expect(seen!.changed).toBe(false)
    await show(tab({ id: 'sess-2', profileId: 'p3' }))
    expect(seen!.changed).toBe(true)
    await act(async () => { vi.advanceTimersByTime(ACCOUNT_CHANGED_MS) })
    expect(seen!.changed).toBe(false)
  })
})
