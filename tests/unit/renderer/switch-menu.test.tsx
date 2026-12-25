// @vitest-environment jsdom
//
// Switch account is one list (2.1.3-beta.44, lane b44switch; the approved
// drawing "Switch account" v4): it opens at what opened it, holds every
// account in the two groups it had, moves with the keys, gives the focus back
// to where it came from, switches only on a press made inside it, and shows
// more above and below with chevrons, never a scrollbar.
//
// PURE: the real list, stores and switch over the owner's seed; a fake
// window.electronAPI answers the reads; nothing spawns.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/ptyTracker', () => ({
  killSessionPty: vi.fn(), clearSpawned: vi.fn(), hasSpawned: vi.fn(() => false), markSpawned: vi.fn(),
}))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ markSessionForResumePicker: vi.fn(), shouldUseResumePicker: vi.fn(() => false) }))

const { NOW, ownerSeed, pid } = await import('./fixtures/accounts-page-seeds')
const { SwitchMenuHost } = await import('../../../src/renderer/components/switch-account/SwitchMenu')
const { openSwitchMenu, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { forgetAccountsKeptSessions } = await import('../../../src/renderer/components/accounts/useAccountSessions')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

const SEED = ownerSeed()
const W = pid('w0rk')
const tab: Session = {
  id: 'sess-1', label: 'web-app', workingDirectory: 'C:/work', model: '', color: '#89B4FA',
  status: 'idle', createdAt: 1_000_000, sessionType: 'local', provider: 'claude', profileId: W,
}

let profiles = SEED.profiles.list
let container: HTMLDivElement
let root: Root
const byTest = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const list = () => byTest('switch-list')
const rows = () => [...document.body.querySelectorAll<HTMLElement>('.sw-row')]
const names = () => rows().map((r) => r.querySelector('[data-testid="switch-row-name"]')!.textContent)
const row = (name: string) => rows().find((r) => r.querySelector('[data-testid="switch-row-name"]')!.textContent === name)!
const focused = () => (document.activeElement as HTMLElement | null)?.querySelector('[data-testid="switch-row-name"]')?.textContent
const door = () => byTest('door')!
const account = () => useSessionStore.getState().getSession('sess-1')?.profileId
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve() })
}
/** Past the time presses are ignored for after the content changed. */
const later = () => { vi.setSystemTime(Date.now() + 500) }
async function press(el: Element): Promise<void> {
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
async function key(k: string, el: EventTarget = document.activeElement ?? document.body): Promise<void> {
  await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
}
async function open(keys = false, over: Partial<Session> = {}): Promise<void> {
  useSessionStore.setState({ sessions: [{ ...tab, ...over }], activeSessionId: 'sess-1' })
  await act(async () => { root.render(<><button data-testid="door" data-switch-door="strip-sess-1">door</button><button data-testid="elsewhere">elsewhere</button><SwitchMenuHost notice={null} /></>) })
  door().focus()
  await act(async () => { openSwitchMenu('sess-1', 'strip', door(), keys) })
  await settle()
  later()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  forgetSwitchListReads()
  forgetAccountsKeptSessions()
  resetHostAccountsStore()
  useSwitchMenuStore.getState().close()
  profiles = SEED.profiles.list
  ;(window as any).electronAPI = {
    pty: { kill: vi.fn() },
    session: { save: vi.fn(async () => true) },
    logsdb: { getResumeTarget: vi.fn(async () => null) },
    accountProfiles: { authInfo: vi.fn(async () => Object.values(SEED.profiles.auth)) },
    accountUsage: { lastKnown: vi.fn(async () => Object.values(SEED.profiles.usage)), fetchOne: vi.fn(async () => null) },
    accounts: { usageHistory: vi.fn(async () => []), sessions: vi.fn(async () => []) },
    machines: { remote: { sessions: vi.fn(async () => ({ machines: [] })), onAccountsChanged: vi.fn(() => () => {}) } },
  }
  useAccountProfilesStore.setState({ profiles })
  useProviderAccountsStore.setState({ snapshot: SEED.accounts, loaded: true } as never)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('the one list', () => {
  it('every account in the two groups, the column heads over the first, the current ticked, no second list', async () => {
    await open()
    expect(list()!.getAttribute('data-from')).toBe('strip')
    expect(names()).toEqual(['Research', 'Family', 'Personal', 'Hobby', 'Studio', 'Lab', 'Client A', 'Client C', 'Teaching', 'Work'])
    expect([...list()!.querySelectorAll('.sw-gh')].map((h) => h.textContent)).toEqual(['Not in useUsed this weekResets in', 'In use'])
    expect(rows().filter((r) => r.getAttribute('aria-current') === 'true').map((r) => r.getAttribute('data-row'))).toEqual([W])
    expect(list()!.textContent).not.toContain('Other accounts')
    expect(byTest('switch-account-dialog')).toBeNull()
  })

  it('a second door takes the list: there is only one', async () => {
    await open()
    await act(async () => { openSwitchMenu('sess-1', 'card', door(), false) })
    await settle()
    expect(document.body.querySelectorAll('[data-testid="switch-list"]')).toHaveLength(1)
    expect(list()!.getAttribute('data-from')).toBe('card')
  })

  it('opened by a key, the first account that can be chosen has the keys; the arrows wrap, Home, End and a first letter move; Escape gives the focus back', async () => {
    await open(true)
    expect(focused()).toBe('Research')
    await key('ArrowDown'); expect(focused()).toBe('Family')
    await key('ArrowUp'); await key('ArrowUp'); expect(focused()).toBe('Work')
    await key('Home'); expect(focused()).toBe('Research')
    await key('End'); expect(focused()).toBe('Work')
    await key('l'); expect(focused()).toBe('Lab')
    await key('c'); expect(focused()).toBe('Client A')
    await key('c'); expect(focused()).toBe('Client C')
    await key('Escape')
    expect(list()).toBeNull()
    expect(document.activeElement).toBe(door())
    expect(account()).toBe(W)
  })

  it('opened by a press, the keys are still the list\'s', async () => {
    await open()
    await key('ArrowDown')
    expect(focused()).toBe('Research')
  })

  it('a press on an account switches to it and the list goes, the focus back on its door', async () => {
    await open()
    await press(row('Lab'))
    expect(account()).toBe(pid('l4b'))
    expect(list()).toBeNull()
    expect(document.activeElement).toBe(door())
  })

  it('a press within 400 ms of the list appearing under the pointer takes nothing', async () => {
    await open()
    vi.setSystemTime(Date.now() - 300)
    await press(row('Lab'))
    expect(account()).toBe(W)
    later()
    await press(row('Lab'))
    expect(account()).toBe(pid('l4b'))
  })

  it('a press on the tab\'s own account, and on one that cannot be chosen, does nothing; its reason shows beside it', async () => {
    await open()
    await press(row('Work'))
    await press(row('Teaching'))
    expect(account()).toBe(W)
    expect(list()).not.toBeNull()
    expect(row('Teaching').getAttribute('aria-disabled')).toBe('true')
    await act(async () => { row('Teaching').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    expect(byTest('switch-row-reason')!.textContent).toBe('Inactive')
  })

  it('a press outside closes it and switches nothing; a press on its own door closes it too', async () => {
    await open()
    await act(async () => { byTest('elsewhere')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })) })
    expect(list()).toBeNull()
    expect(account()).toBe(W)
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    later()
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    expect(list()).toBeNull()
  })

  it('a long list: chevrons at its edges, and no scrollbar', async () => {
    await open()
    const box = list()!.querySelector<HTMLElement>('.sw-scroll')!
    Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 200 })
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 600 })
    await act(async () => { box.dispatchEvent(new Event('scroll')) })
    expect(byTest('list-edge-down')!.getAttribute('aria-label')).toBe('Show the accounts below')
    expect(byTest('list-edge-up')).toBeNull()
    box.scrollTop = 100
    await act(async () => { box.dispatchEvent(new Event('scroll')) })
    expect(byTest('list-edge-up')!.getAttribute('aria-label')).toBe('Show the accounts above')
  })

  it('two accounts of one name are told apart by their address, the full one on a hover', async () => {
    // The name the list leads with is the identity's (the Accounts page's).
    useProviderAccountsStore.setState({ snapshot: { ...SEED.accounts, identities: SEED.accounts.identities.map((i) => (i.friendlyName === 'Lab' ? { ...i, friendlyName: 'Studio' } : i)) } } as never)
    await open()
    const addresses = rows().map((r) => r.querySelector('.sw-addr')?.getAttribute('title')).filter(Boolean)
    expect(addresses.sort()).toEqual(['l***@example.io', 's***@example.com'])
  })
})
