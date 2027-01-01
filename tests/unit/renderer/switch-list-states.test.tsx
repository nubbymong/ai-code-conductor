// @vitest-environment jsdom
//
// What the one Switch account list reads and says (2.1.3-beta.44, the approved
// drawing "Switch account" v4; its doors, keys and panel are
// switch-menu.test.tsx's):
//  - every account in two groups, Not in use then In use, the least used
//    first, the tick on the tab's own; a tab on another machine reads what is
//    signed in THERE, the machine by its name; no sentence anywhere;
//  - upgraders (no weekly reading yet, an account known only from the legacy
//    record, a machine not read): nothing crashes, no account is hidden, no
//    figure is made up;
//  - In use counts the sessions kept on a machine as the Accounts page does;
//  - a Sign in on This computer carries the line's reason, and the next
//    opening reads the account again.
//
// PURE: the real list, stores and switch; the terminal tracker and the picker
// mark are spies; a fake window.electronAPI answers the reads the Accounts
// page makes, from the owner's seed
// (tests/unit/renderer/fixtures/accounts-page-seeds.ts). Nothing spawns.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { HostMachineAccounts } from '../../../src/shared/host-accounts'
import type { RemoteMachinesState } from '../../../src/shared/remote-machines'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const killSessionPtyMock = vi.fn()
vi.mock('../../../src/renderer/ptyTracker', () => ({
  killSessionPty: (...args: unknown[]) => killSessionPtyMock(...args),
  clearSpawned: vi.fn(),
  hasSpawned: vi.fn(() => false),
  markSpawned: vi.fn(),
}))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({
  markSessionForResumePicker: vi.fn(),
  shouldUseResumePicker: vi.fn(() => false),
}))

const { NOW, DAY, MIN, HOUR, ownerSeed, pid, weekly } = await import('./fixtures/accounts-page-seeds')
const { sentencesIn } = await import('./no-sentence-harness')
const { SwitchMenuHost } = await import('../../../src/renderer/components/switch-account/SwitchMenu')
const { openSwitchMenu, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { useRowColour } = await import('../../../src/renderer/components/switch-account/SwitchRows')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { useAccountSessions, forgetAccountsKeptSessions } = await import('../../../src/renderer/components/accounts/useAccountSessions')
const { SwitchAccountTabHost } = await import('../../../src/renderer/components/SwitchAccountChoice')
const { useSwitchChoiceStore } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useHostAccountsStore, resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')

const SEED = ownerSeed()
const W = pid('w0rk')
const DID = 'b'.repeat(32)
const ROCKY = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: 1, ok: true }, helperVersion: '0.1.0', kind: 'rocky' as const, os: 'Rocky Linux 9.5', arch: 'x86-64', reachable: true, inUse: 0 }
const STATE: RemoteMachinesState = { available: true, bundled: { ok: true, version: '0.1.0', files: [] }, machines: [ROCKY], candidates: [] }
const SSH = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/src/web-app' }
/** Rocky's read: Studio and Lab signed in there, Research not, Hobby another account's. */
const ROCKY_READ: HostMachineAccounts = {
  did: DID, readAt: 1, ok: true, own: null, others: [],
  accounts: [
    { profileId: pid('stud10'), state: 'signed-in-here', facts: null, folder: true },
    { profileId: pid('l4b'), state: 'signed-in-here', facts: null, folder: true },
    { profileId: pid('res3arch'), state: 'not-signed-in', facts: null, folder: false },
    { profileId: pid('h0bby'), state: 'someone-else', facts: null, folder: true },
  ],
}

const getResumeTarget = vi.fn(async (_id: string): Promise<{ uuid: string; cwd: string } | null> => ({ uuid: '671210ff-e528-4528-ae98-928a2b6d68ab', cwd: 'C:/work' }))
let lastKnown: unknown[]
let authInfo: unknown[]
/** The app's record of its sessions, and the sessions kept on Rocky (the page's reads). */
let record: unknown[]
let keptOnRocky: unknown[]
const fetchOne = vi.fn(async (_id: string): Promise<unknown> => null)
const credentialStamp = vi.fn(async (_id: string): Promise<unknown> => null)
const refreshIdentity = vi.fn(async (_id: string): Promise<unknown> => null)

const local = (over: Partial<Session> = {}): Session => ({
  id: 'sess-1', label: 'web-app', workingDirectory: 'C:/work', model: '', color: '#89B4FA',
  status: 'idle', createdAt: 1_000_000, sessionType: 'local', provider: 'claude', profileId: W, ...over,
})
const helperTab = (over: Partial<Session> = {}): Session => local({ id: 'sess-r', sessionType: 'ssh', sshConfig: { ...SSH }, remoteVia: 'helper', remoteDid: DID, profileId: pid('stud10'), ...over })

let container: HTMLDivElement
let root: Root
const byTest = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const all = (sel: string) => [...document.body.querySelectorAll<HTMLElement>(sel)]
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve() })
}
/** A press, made well after whatever is under the pointer last changed. */
async function click(el: Element | null): Promise<void> {
  expect(el, 'the control is there').not.toBeNull()
  vi.setSystemTime(Date.now() + 1000)
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
/** The names of a group's rows, in order. */
function groupNames(group: 'free' | 'used'): string[] {
  const box = byTest(`switch-account-group-${group}`)
  if (!box) return []
  return [...box.querySelectorAll('[data-testid="switch-row-name"]')].map((n) => n.textContent ?? '')
}
const row = (id: string) => byTest(`switch-row-${id}`)
/** The line a row's reason reads as, the pointer on it. */
async function reason(id: string): Promise<string | null> {
  expect(row(id), 'the row is there').not.toBeNull()
  await act(async () => { row(id)!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
  return byTest('switch-row-reason')?.textContent ?? null
}
/** The list at the status line's account of `session`. */
async function openList(session: Session, keys = false) {
  useSessionStore.setState({ sessions: [session], activeSessionId: session.id })
  await act(async () => {
    root.render(<><SwitchMenuHost notice={null} /><SwitchAccountTabHost sessionId={session.id} shown /></>)
  })
  await reopen(session.id, keys)
}
async function reopen(sessionId: string, keys = false) {
  await act(async () => { openSwitchMenu(sessionId, 'strip', null, keys) })
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  killSessionPtyMock.mockClear()
  getResumeTarget.mockClear()
  forgetSwitchListReads()
  forgetAccountsKeptSessions()
  fetchOne.mockReset().mockResolvedValue(null)
  credentialStamp.mockReset().mockResolvedValue(null)
  refreshIdentity.mockReset().mockResolvedValue(null)
  record = [{ sessionId: 'sess-r', providerId: 'claude', accountId: pid('stud10'), title: 'web-app', machineId: DID }]
  keptOnRocky = []
  resetHostAccountsStore()
  useSwitchChoiceStore.getState().clear()
  useSwitchMenuStore.getState().close()
  lastKnown = Object.values(SEED.profiles.usage)
  authInfo = Object.values(SEED.profiles.auth)
  ;(window as any).electronAPI = {
    pty: { kill: vi.fn() },
    session: { save: vi.fn(async () => true) },
    logsdb: { getResumeTarget: (id: string) => getResumeTarget(id) },
    accountProfiles: {
      authInfo: vi.fn(async () => authInfo),
      list: vi.fn(async () => SEED.profiles.list),
      credentialStamp: (id: string) => credentialStamp(id),
      refreshIdentity: (id: string) => refreshIdentity(id),
    },
    accountUsage: { lastKnown: vi.fn(async () => lastKnown), fetchOne: (id: string) => fetchOne(id) },
    // The app's record of its sessions: a tab on another machine is on the
    // account it names (the Accounts page's merge, useAccountSessions).
    accounts: {
      usageHistory: vi.fn(async () => []),
      setThrowaway: vi.fn(async () => ({ ok: true })),
      sessions: vi.fn(async () => record),
    },
    machines: { remote: {
      state: vi.fn(async () => STATE),
      sessions: vi.fn(async () => ({ machines: [{ did: DID, ok: true, sessions: keptOnRocky }] })),
      accounts: vi.fn(async () => ({ machines: [ROCKY_READ] })),
      onAccountsChanged: vi.fn(() => () => {}),
      onAccountNotice: vi.fn(() => () => {}),
    } },
  }
  useAccountProfilesStore.setState({ profiles: SEED.profiles.list })
  useProviderAccountsStore.setState({ snapshot: SEED.accounts, loaded: true } as never)
  useConfigStore.setState({ configs: [{ id: 'cfg-rocky', label: 'Rocky', workingDirectory: '', color: '#fff', sessionType: 'ssh', sshConfig: { ...SSH } } as never] })
  useHostAccountsStore.getState().setMachines(STATE)
  useHostAccountsStore.getState().setAccounts({ machines: [ROCKY_READ] })
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useProviderAccountsStore.setState({ snapshot: null, loaded: false } as never)
  vi.useRealTimers()
  delete (window as any).electronAPI
})

describe('what the list holds', () => {
  it('every account in two groups, the least used first; the tick on the tab\'s own; no machine line on this computer', async () => {
    await openList(local(), true)
    expect(byTest('switch-list-machine')).toBeNull()
    expect(groupNames('free')).toEqual(['Research', 'Family', 'Personal', 'Hobby', 'Studio', 'Lab', 'Client A', 'Client C', 'Teaching'])
    expect(groupNames('used')).toEqual(['Work'])
    // Family's reading is projected: "~"; Client A's 5h window is used up: red.
    expect(byTest(`switch-row-${pid('fam1ly')}-week`)?.textContent).toBe('~18%')
    expect(byTest(`switch-row-${pid('cl1enta')}-week`)?.getAttribute('data-band')).toBe('red')
    // Work: Primary beside its name, its tick, nothing to press.
    expect(row(W)?.querySelector('[data-testid="switch-row-role"]')?.textContent).toBe('Primary')
    expect(row(W)?.getAttribute('aria-current')).toBe('true')
    expect(row(W)?.getAttribute('aria-disabled')).toBe('true')
    expect(byTest('switch-list')!.textContent).not.toMatch(/local|remote|adopt|earlier install/i)
    // Opened by a key: the first account that can be chosen has the keys.
    expect(document.activeElement).toBe(row(pid('res3arch')))
  })

  it('a tab on another machine: the machine by its name; what is signed in there; another account\'s sign-in there offers Sign in with its reason', async () => {
    await openList(helperTab())
    expect(byTest('switch-list-machine')?.textContent).toBe('Rocky')
    expect(row(pid('stud10'))?.getAttribute('aria-current')).toBe('true')
    expect(row(pid('l4b'))?.getAttribute('data-action')).toBe('switch')
    expect(byTest(`switch-row-${pid('h0bby')}-action`)?.textContent).toBe('Sign in')
    expect(await reason(pid('h0bby'))).toBe('Other account')
    // Work is not in Rocky's read: "Not read", and nothing offered on it.
    expect(await reason(W)).toBe('Not read')
    expect(byTest(`switch-row-${W}-action`)).toBeNull()
    for (const n of document.body.querySelectorAll('.sw-row')) expect(n.textContent).not.toMatch(/Rocky|signed in|not signed|machine/i)
  })

  it('Sign in there opens a sign-in tab on that machine and the list goes; its row then reads Signing in', async () => {
    await openList(helperTab())
    await click(byTest(`switch-row-${pid('res3arch')}-action`))
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)
    expect(signIn).toMatchObject({ profileId: pid('res3arch'), sessionType: 'ssh' })
    expect(byTest('switch-list')).toBeNull()
    await reopen('sess-r')
    expect(byTest(`switch-row-${pid('res3arch')}-action`)?.textContent).toBe('Signing in')
    expect(row(pid('res3arch'))?.getAttribute('aria-disabled')).toBe('true')
  })

  it('every row is drawn alike, the current one too: the tick alone marks it', async () => {
    await openList(local())
    const names = [...document.body.querySelectorAll<HTMLElement>('[data-testid="switch-row-name"]')]
    expect(names.length).toBeGreaterThan(2)
    expect(new Set(names.map((n) => n.getAttribute('class')))).toEqual(new Set(['sw-n']))
    expect(names.every((n) => !n.getAttribute('style'))).toBe(true)
    expect(new Set([...document.body.querySelectorAll('.sw-row')].map((r) => r.getAttribute('class')))).toEqual(new Set(['sw-row']))
  })

  it('an account the page has no line for is drawn with a neutral dot, never a made-up identity colour; one the page colours keeps its own', async () => {
    let colourOf: ReturnType<typeof useRowColour> | null = null
    function Probe() { colourOf = useRowColour(); return null }
    await act(async () => { root.render(<Probe />) })
    expect(colourOf!({ colourKey: null })).toBe('var(--text-muted)')
    expect(colourOf!({ colourKey: 'mauve' })).toMatch(/^#[0-9a-f]{6}$/i)
  })
})

describe('upgraders', () => {
  it('no weekly reading yet: every account is drawn, with a dash for its share and its hours, and no band', async () => {
    lastKnown = []
    await openList(local())
    expect([...groupNames('free'), ...groupNames('used')]).toHaveLength(SEED.profiles.list.length)
    expect(byTest(`switch-row-${pid('res3arch')}-week`)?.textContent).toBe('-')
    expect(byTest(`switch-row-${pid('res3arch')}-week`)?.getAttribute('data-band')).toBe('none')
    expect(byTest(`switch-row-${pid('res3arch')}-reset`)?.textContent).toBe('-')
    expect(byTest('switch-list')!.textContent).not.toMatch(/\d+%/)
  })

  it('an account known only from the legacy record (no registry yet): drawn by its own name, with the page\'s figure', async () => {
    useProviderAccountsStore.setState({ snapshot: null, loaded: false } as never)
    await openList(local())
    expect([...groupNames('free'), ...groupNames('used')]).toHaveLength(SEED.profiles.list.length)
    expect(row(pid('res3arch'))?.querySelector('[data-testid="switch-row-name"]')?.textContent).toBe('Research')
    expect(byTest(`switch-row-${pid('res3arch')}-week`)?.textContent).toBe('3%')
  })

  it('a machine not read (no read, or one that failed): every account drawn, "Not read" its reason, nothing offered', async () => {
    resetHostAccountsStore()
    useHostAccountsStore.getState().setMachines(STATE)
    ;(window as any).electronAPI.machines.remote.accounts = vi.fn(async () => ({ machines: [{ did: DID, readAt: 1, ok: false, own: null, others: [], accounts: [] }] }))
    await openList(helperTab())
    expect([...groupNames('free'), ...groupNames('used')]).toHaveLength(SEED.profiles.list.length)
    expect(await reason(pid('res3arch'))).toBe('Not read')
    expect(byTest(`switch-row-${pid('res3arch')}-action`)).toBeNull()
  })
})

describe('In use counts what the page counts, the sessions kept on a machine too', () => {
  function PageReads() { useAccountSessions([]); return null }
  const KEPT = { sid: 'h-1', appSessionId: 'app-kept', untilEnded: true, attached: false, running: true, accountId: pid('res3arch'), title: 'long build' }

  it('an account whose only session is kept on a machine, with no tab open, is In use once the page has read it', async () => {
    record = [...record, { sessionId: 'app-kept', providerId: 'claude', accountId: pid('res3arch'), title: 'long build', machineId: DID }]
    keptOnRocky = [KEPT]
    // The Accounts page, shown once this run: it reads the kept sessions.
    await act(async () => { root.render(<PageReads />) })
    await settle()
    await openList(local())
    expect(groupNames('used')).toEqual(['Research', 'Work'])
    expect(groupNames('free')).not.toContain('Research')
  })

  it('before the page has read it (a fresh run), the kept session is not counted, and nothing else changes', async () => {
    record = [...record, { sessionId: 'app-kept', providerId: 'claude', accountId: pid('res3arch'), title: 'long build', machineId: DID }]
    keptOnRocky = [KEPT]
    await openList(local())
    expect(groupNames('used')).toEqual(['Work'])
    expect(groupNames('free')).toContain('Research')
  })
})

describe('Sign in on This computer does what the Accounts page\'s card does', () => {
  const C = () => pid('cl1entc')
  const action = () => byTest(`switch-row-${C()}-action`)
  const PROBLEM = { kind: 'wrong-account', signedInAs: 'other@example.net', labelledAs: 'c***@example.net' }

  it('the line\'s reason travels with the sign-in tab, so its banner names the account to choose', async () => {
    lastKnown = [...lastKnown, { ...(SEED.profiles.usage[C()] as object), status: 'ok', detail: undefined, buckets: [weekly(4, NOW + 30 * HOUR)], fetchedAt: NOW - MIN, signInProblem: PROBLEM }]
    await openList(local())
    await click(action())
    expect(useSessionStore.getState().sessions.find((s) => s.signInAgain)).toMatchObject({ profileId: C(), needsLogin: true, shellOnly: true, signInProblem: PROBLEM })
  })

  it('a line with no reason: no reason on the tab', async () => {
    await openList(local())
    await click(action())
    const tab = useSessionStore.getState().sessions.find((s) => s.signInAgain)
    expect(tab).toBeDefined()
    expect(tab!.signInProblem).toBeUndefined()
  })

  it('once the sign-in lands, the next opening reads the account again: not the stale Sign in, but a row a press switches, with the figure main now holds', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(NOW)
    credentialStamp.mockResolvedValueOnce({ ok: true, stamp: '1:1', signedIn: false }).mockResolvedValue({ ok: true, stamp: '2:2', signedIn: true })
    refreshIdentity.mockResolvedValue({ ok: true, email: 'c***@example.net', configDir: 'C:/p/c' })
    await openList(local())
    await click(action())
    // The sign-in lands: its credentials are on disk, main reads the account.
    authInfo = (authInfo as Array<{ profileId: string }>).map((a) => (a.profileId === C() ? { ...a, refreshTokenExpiresAt: NOW + 30 * DAY } : a))
    // As main does, what it fetches is from then on its last known figure.
    const fresh = { ...(SEED.profiles.usage[C()] as object), status: 'ok', detail: undefined, buckets: [weekly(8, NOW + 50 * HOUR)], fetchedAt: NOW }
    fetchOne.mockImplementation(async () => {
      lastKnown = [...(lastKnown as Array<{ profileId: string }>).filter((u) => u.profileId !== C()), fresh]
      return fresh
    })
    // Two polls: a new stamp is judged once it has held for a whole poll (the
    // sign-in guard: /login writes the identity a moment after the credentials).
    for (let poll = 0; poll < 2; poll++) {
      await act(async () => {
        vi.advanceTimersByTime(4100)
        for (let i = 0; i < 30; i++) await Promise.resolve()
      })
    }
    await settle()
    expect(fetchOne).toHaveBeenCalledWith(C())
    await act(async () => { useSessionStore.setState({ activeSessionId: 'sess-1' }) })
    await reopen('sess-1')
    expect(action()).toBeNull()
    expect(row(C())?.getAttribute('data-action')).toBe('switch')
    expect(byTest(`switch-row-${C()}-week`)?.textContent).toBe('8%')
    expect(byTest(`switch-row-${C()}-reset`)?.textContent).toBe('50h')
  })
})

describe('Sign in on another machine whose card has gone says so in its own line', () => {
  it('a machine no longer on the Machines list: "Not on the list", not a missing SSH config', async () => {
    await openList(helperTab())
    const button = byTest(`switch-row-${pid('res3arch')}-action`)
    expect(button).not.toBeNull()
    // The race: the machine goes from the list between the draw and the press.
    ;(useHostAccountsStore.getState() as { machines: unknown[] }).machines = []
    await click(button)
    expect(byTest('switch-list-problem')?.textContent).toBe('Not on the list')
    expect(byTest('switch-list-problem')?.getAttribute('title')).toBe('Not on the list')
    expect(document.body.textContent).not.toMatch(/SSH config/i)
    expect(useSessionStore.getState().sessions.some((s) => s.remoteAccountSignIn)).toBe(false)
  })
})

describe('no sentence', () => {
  const data = () => [...SEED.profiles.list.map((p) => p.name), 'Build', 'This computer', 'Rocky']

  it('the list and its panel say no sentence, on this computer and on another machine', async () => {
    await openList(local())
    expect(sentencesIn(byTest('switch-list')!, data())).toEqual([])
    await click(row(pid('res3arch')))
    expect(byTest('switch-ask')).not.toBeNull()
    expect(sentencesIn(byTest('switch-ask')!, data())).toEqual([])
    await click(byTest('switch-ask-cancel'))
    act(() => root.unmount())
    root = createRoot(container)
    useSwitchMenuStore.getState().close()
    useSwitchChoiceStore.getState().clear()
    await openList(helperTab())
    expect(sentencesIn(byTest('switch-list')!, data())).toEqual([])
  })

  it('the helper can fail: a sentence drawn in a span is found', () => {
    const div = document.createElement('div')
    div.innerHTML = '<span data-testid="x">This account is not signed in on this machine.</span>'
    expect(sentencesIn(div).map((r) => r.at)).toEqual(['x'])
  })
})
