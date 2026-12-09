// @vitest-environment jsdom
//
// The Switch Account menu and dialog (2.1.3-beta.33, nubbymong/aicc_planning
// #550; the approved "Switch Account menu and dialog" mockup v3, canvas
// 3cf08e6dd503d4b516a60166):
//  - the session menu lists the accounts signed in on the tab's machine, Not
//    in use then In use, the least used first, a tick on the tab's own, then
//    "Other accounts..." (D47);
//  - the dialog lists every account in the same two groups, each row its dot,
//    name, share pill and hours to reset; Sign in on an account not signed in
//    there (then "Signing in"), a press on one signed in there switches,
//    asking the carry question first on a conversation (D48: Cancel, New
//    conversation, Carry conversation);
//  - a local tab and a tab on another machine get the same menu and dialog,
//    with no local or remote words, no sentence and no Adopt;
//  - upgraders (no weekly reading yet, an account known only from the legacy
//    record, a machine not read): nothing crashes, no account is hidden, no
//    figure is made up.
//
// PURE: the real menu, dialog, question, stores and switch; the terminal
// tracker and the picker mark are spies; a fake window.electronAPI answers
// the reads the Accounts page makes, from the owner's seed
// (tests/unit/renderer/fixtures/accounts-page-seeds.ts). Nothing spawns.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { HostMachineAccounts } from '../../../src/shared/host-accounts'
import type { RemoteMachinesState } from '../../../src/shared/remote-machines'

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

const { NOW, ownerSeed, pid } = await import('./fixtures/accounts-page-seeds')
const { default: SessionContextMenu } = await import('../../../src/renderer/components/sidebar/SessionContextMenu')
const { SwitchAccountDialogHost, useSwitchDialogStore } = await import('../../../src/renderer/components/switch-account/SwitchAccountDialog')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { SwitchAccountTabHost } = await import('../../../src/renderer/components/SwitchAccountChoice')
const { useSwitchChoiceStore } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { takeFreshConversation } = await import('../../../src/renderer/hooks/useRestartSession')
const { switchAccountItems } = await import('../../../src/renderer/utils/switchAccountItems')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useHostAccountsStore, resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')

const SEED = ownerSeed()
const W = pid('w0rk')
const DID = 'b'.repeat(32)
const ROCKY = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: 1, ok: true }, helperVersion: '0.1.0', kind: 'rocky' as const, os: 'Rocky Linux 9.5', arch: 'x86-64', reachable: true, inUse: 0 }
const STATE: RemoteMachinesState = { available: true, switchOn: true, bundled: { ok: true, version: '0.1.0', files: [] }, machines: [ROCKY], candidates: [] }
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
async function click(el: Element | null): Promise<void> {
  expect(el, 'the control is there').not.toBeNull()
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
/** The names of a group's rows, in order (`menu`: the session menu's). */
function groupNames(group: 'free' | 'used', menu = false): string[] {
  const box = byTest(menu ? `session-ctx-switch-group-${group}` : `switch-account-group-${group}`)
  if (!box) return []
  return [...box.querySelectorAll('[data-testid="switch-row-name"]')].map((n) => n.textContent ?? '')
}

async function openMenu(session: Session, onSwitch = vi.fn(), onDismiss = vi.fn()) {
  useSessionStore.setState({ sessions: [session, ...useSessionStore.getState().sessions.filter((s) => s.id !== session.id)] })
  const host = session.sshConfig ? { machineName: 'Rocky', accounts: useHostAccountsStore.getState().byProvider.claude?.[DID] } : undefined
  const items = switchAccountItems(session, { profiles: useAccountProfilesStore.getState().profiles, aliases: {}, snapshot: useProviderAccountsStore.getState().snapshot }, host)
  await act(async () => {
    root.render(<SessionContextMenu x={0} y={0} session={session} hasGroup={false} onRename={() => {}} onRemoveFromGroup={() => {}} onClose={() => {}} onDismiss={onDismiss}
      canSwitchAccount switchItems={items} onSwitchAccount={onSwitch} />)
  })
  await settle()
  return { onSwitch, onDismiss }
}
async function openDialog(session: Session, more: Session[] = []) {
  useSessionStore.setState({ sessions: [session, ...more], activeSessionId: session.id })
  await act(async () => {
    root.render(<><SwitchAccountDialogHost notice={null} /><SwitchAccountTabHost sessionId={session.id} shown /></>)
  })
  await act(async () => { useSwitchDialogStore.getState().open(session.id) })
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  killSessionPtyMock.mockClear()
  getResumeTarget.mockClear()
  forgetSwitchListReads()
  resetHostAccountsStore()
  useSwitchChoiceStore.getState().clear()
  useSwitchDialogStore.getState().close()
  lastKnown = Object.values(SEED.profiles.usage)
  authInfo = Object.values(SEED.profiles.auth)
  ;(window as any).electronAPI = {
    pty: { kill: vi.fn() },
    session: { save: vi.fn(async () => true) },
    logsdb: { getResumeTarget: (id: string) => getResumeTarget(id) },
    accountProfiles: {
      authInfo: vi.fn(async () => authInfo),
      credentialStamp: vi.fn(async () => null),
      refreshIdentity: vi.fn(async () => null),
    },
    accountUsage: { lastKnown: vi.fn(async () => lastKnown) },
    // The app's record of its sessions: a tab on another machine is on the
    // account it names (the Accounts page's merge, useAccountSessions).
    accounts: {
      usageHistory: vi.fn(async () => []),
      setThrowaway: vi.fn(async () => ({ ok: true })),
      sessions: vi.fn(async () => [{ sessionId: 'sess-r', providerId: 'claude', accountId: pid('stud10'), title: 'web-app', machineId: DID }]),
    },
    machines: { remote: {
      state: vi.fn(async () => STATE),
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

describe('the session menu (D47)', () => {
  it('a local tab: the accounts signed in here, Not in use then In use, the least used first; the tick on its own; then Other accounts', async () => {
    const { onSwitch, onDismiss } = await openMenu(local(), vi.fn(), vi.fn())
    expect(byTest('session-ctx-switch-list')?.getAttribute('data-open')).toBe('true')
    // Client C's sign-in ended and Teaching is parked: neither is signed in here.
    expect(groupNames('free', true)).toEqual(['Research', 'Family', 'Personal', 'Hobby', 'Studio', 'Lab', 'Client A'])
    expect(groupNames('used', true)).toEqual(['Work'])
    const ticked = all('[role="menuitemradio"][aria-checked="true"]')
    expect(ticked.map((b) => b.getAttribute('data-testid'))).toEqual([`session-ctx-switch-row-${W}`])
    expect(byTest(`session-ctx-switch-row-${W}`)?.querySelector('[data-tick="on"]')).not.toBeNull()
    // Each row: its share pill and its hours.
    expect(byTest(`session-ctx-switch-row-${pid('res3arch')}-week`)?.textContent).toBe('3%')
    expect(byTest(`session-ctx-switch-row-${pid('res3arch')}-week`)?.getAttribute('data-band')).toBe('green')
    expect(byTest(`session-ctx-switch-row-${pid('res3arch')}-reset`)?.textContent).toBe('132h')
    // The tick's own row does nothing; another switches, and the menu goes.
    await click(byTest(`session-ctx-switch-row-${W}`))
    expect(onSwitch).not.toHaveBeenCalled()
    await click(byTest(`session-ctx-switch-row-${pid('res3arch')}`))
    expect(onSwitch).toHaveBeenCalledWith(pid('res3arch'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    await click(byTest('session-ctx-switch-other'))
    expect(byTest('session-ctx-switch-other')?.textContent).toBe(`Other accounts${String.fromCharCode(0x2026)}`)
    expect(useSwitchDialogStore.getState().sessionId).toBe('sess-1')
    expect(document.body.textContent).not.toMatch(/local|remote|adopt|sign in/i)
  })

  it('another account in use in another tab sits in In use', async () => {
    useSessionStore.setState({ sessions: [local({ id: 'sess-2', profileId: pid('stud10') })] })
    await openMenu(local())
    expect(groupNames('used', true)).toEqual(['Studio', 'Work'])
  })

  it('the item folds the list and opens it again', async () => {
    await openMenu(local())
    await click(byTest('session-ctx-switch'))
    expect(byTest('session-ctx-switch-list')?.getAttribute('data-open')).toBe('false')
    expect(byTest('session-ctx-switch')?.getAttribute('aria-expanded')).toBe('false')
    await click(byTest('session-ctx-switch'))
    expect(byTest('session-ctx-switch-list')?.getAttribute('data-open')).toBe('true')
  })

  it('a tab on another machine: the accounts signed in THERE, its own ticked; no local or remote words', async () => {
    await openMenu(helperTab())
    expect([...groupNames('free', true), ...groupNames('used', true)].sort()).toEqual(['Lab', 'Studio'])
    expect(groupNames('used', true)).toEqual(['Studio'])
    expect(byTest(`session-ctx-switch-row-${pid('stud10')}`)?.getAttribute('aria-checked')).toBe('true')
    expect(byTest(`session-ctx-switch-row-${pid('res3arch')}`)).toBeNull()
    expect(document.body.textContent).not.toMatch(/local|remote/i)
  })
})

describe('the dialog', () => {
  it('every account in two groups, the least used first, the machine by its own name, Close; no sentence', async () => {
    await openDialog(local())
    expect(byTest('switch-account-machine')?.textContent).toBe('This computer')
    expect(groupNames('free')).toEqual(['Research', 'Family', 'Personal', 'Hobby', 'Studio', 'Lab', 'Client A', 'Client C', 'Teaching'])
    expect(groupNames('used')).toEqual(['Work'])
    expect(byTest('switch-account-group-free-head')?.textContent).toBe('Not in use')
    expect(byTest('switch-account-group-used-head')?.textContent).toBe('In use')
    // Family's reading is projected: "~"; Client A's 5h window is used up: red.
    expect(byTest(`switch-row-${pid('fam1ly')}-week`)?.textContent).toBe('~18%')
    expect(byTest(`switch-row-${pid('cl1enta')}-week`)?.getAttribute('data-band')).toBe('red')
    // Work: Primary beside its name, its tick, nothing to press.
    expect(byTest(`switch-row-${W}`)?.querySelector('[data-testid="switch-row-role"]')?.textContent).toBe('Primary')
    expect(byTest(`switch-row-${W}`)?.getAttribute('aria-current')).toBe('true')
    expect(byTest(`switch-row-${W}`)?.tagName).toBe('DIV')
    expect(byTest('switch-account-panel')?.querySelector('p')).toBeNull()
    expect(byTest('switch-account-dialog')!.textContent).not.toMatch(/local|remote|adopt|earlier install/i)
    // Focus starts on the first account a press switches to.
    expect(document.activeElement).toBe(byTest(`switch-row-${pid('res3arch')}`))
  })

  it('Sign in on This computer opens its sign-in tab, and the row reads Signing in', async () => {
    await openDialog(local())
    const action = () => byTest(`switch-row-${pid('cl1entc')}-action`) as HTMLButtonElement | null
    expect(action()?.textContent).toBe('Sign in')
    await click(action())
    const signIn = useSessionStore.getState().sessions.find((s) => s.signInAgain)
    expect(signIn).toMatchObject({ profileId: pid('cl1entc'), needsLogin: true, shellOnly: true })
    expect(action()?.textContent).toBe('Signing in')
    expect(action()?.disabled).toBe(true)
    expect(byTest('switch-account-dialog')).not.toBeNull()
  })

  it('a tab on another machine: the machine by its name; Sign in there opens a sign-in tab on it, and the row reads Signing in; another account\'s sign-in there: Sign in, its reason as the hover', async () => {
    await openDialog(helperTab())
    expect(byTest('switch-account-machine')?.textContent).toBe('Rocky')
    expect(byTest(`switch-row-${pid('l4b')}`)?.getAttribute('data-action')).toBe('switch')
    expect(byTest(`switch-row-${pid('h0bby')}-action`)?.getAttribute('title')).toBe('Other account')
    // Work is not in Rocky's read: the switch's own route, "Not read".
    expect(byTest(`switch-row-${W}`)?.getAttribute('title')).toBe('Not read')
    expect(byTest(`switch-row-${W}-action`)).toBeNull()
    await click(byTest(`switch-row-${pid('res3arch')}-action`))
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)
    expect(signIn).toMatchObject({ profileId: pid('res3arch'), sessionType: 'ssh' })
    expect(byTest(`switch-row-${pid('res3arch')}-action`)?.textContent).toBe('Signing in')
    expect(useHostAccountsStore.getState().waiting).toEqual([])
  })

  it('a press on a tab on a conversation asks first (D48); Cancel leaves the dialog as it was', async () => {
    await openDialog(local())
    await click(byTest(`switch-row-${pid('res3arch')}`))
    expect(useSwitchChoiceStore.getState().request).toMatchObject({ sessionId: 'sess-1', toName: 'Research' })
    expect(byTest('switch-choice-title')?.textContent).toBe('Switch to Research?')
    expect(byTest('switch-account-dialog')).not.toBeNull()
    await click(byTest('switch-choice-cancel'))
    expect(byTest('switch-choice-dialog')).toBeNull()
    expect(byTest('switch-account-dialog')).not.toBeNull()
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    expect(useSessionStore.getState().getSession('sess-1')?.profileId).toBe(W)
  })

  it('Carry conversation: the tab switches and the dialog goes with the question', async () => {
    await openDialog(local())
    await click(byTest(`switch-row-${pid('res3arch')}`))
    await click(byTest('switch-choice-carry'))
    expect(byTest('switch-choice-dialog')).toBeNull()
    expect(byTest('switch-account-dialog')).toBeNull()
    expect(killSessionPtyMock).toHaveBeenCalledWith('sess-1', { restart: true })
    expect(useSessionStore.getState().getSession('sess-1')?.profileId).toBe(pid('res3arch'))
    expect(takeFreshConversation('sess-1')).toBe(false)
  })

  it('New conversation: the tab switches with a fresh conversation, and the dialog goes', async () => {
    await openDialog(local())
    await click(byTest(`switch-row-${pid('res3arch')}`))
    await click(byTest('switch-choice-new'))
    expect(byTest('switch-account-dialog')).toBeNull()
    expect(useSessionStore.getState().getSession('sess-1')?.profileId).toBe(pid('res3arch'))
    expect(takeFreshConversation('sess-1')).toBe(true)
  })

  it('a tab on no conversation: a press switches at once, with no question, and the dialog goes', async () => {
    getResumeTarget.mockResolvedValueOnce(null)
    await openDialog(local())
    await click(byTest(`switch-row-${pid('res3arch')}`))
    expect(byTest('switch-choice-dialog')).toBeNull()
    expect(useSessionStore.getState().getSession('sess-1')?.profileId).toBe(pid('res3arch'))
    expect(byTest('switch-account-dialog')).toBeNull()
  })

  it('a tab on another machine: a press asks the same question first', async () => {
    await openDialog(helperTab())
    await click(byTest(`switch-row-${pid('l4b')}`))
    expect(useSwitchChoiceStore.getState().request).toMatchObject({ sessionId: 'sess-r', toName: 'Lab' })
    expect(byTest('switch-account-dialog')).not.toBeNull()
  })

  it('Close, Escape, and the tab closing: the dialog goes', async () => {
    await openDialog(local())
    await click(byTest('switch-account-close'))
    expect(byTest('switch-account-dialog')).toBeNull()
    await act(async () => { useSwitchDialogStore.getState().open('sess-1') })
    await settle()
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    await settle()
    expect(byTest('switch-account-dialog')).toBeNull()
    await act(async () => { useSwitchDialogStore.getState().open('sess-1') })
    await settle()
    await act(async () => { useSessionStore.getState().removeSession('sess-1') })
    await settle()
    expect(byTest('switch-account-dialog')).toBeNull()
    expect(useSwitchDialogStore.getState().sessionId).toBeNull()
  })

  it('the arrow keys step through the rows a press switches to and the buttons', async () => {
    await openDialog(local())
    const panel = byTest('switch-account-panel')!
    const key = async (k: string) => { await act(async () => { panel.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })) }) }
    await key('ArrowDown')
    expect(document.activeElement).toBe(byTest(`switch-row-${pid('fam1ly')}`))
    await key('ArrowUp')
    await key('ArrowUp')
    expect(document.activeElement).toBe(byTest('switch-account-close'))
    await key('Home')
    expect(document.activeElement).toBe(byTest(`switch-row-${pid('res3arch')}`))
  })
})

// The owner's rule for upgraders (2026-12-08): what beta.31/32 stored, and a
// stable 2.1.x user arriving from the legacy connectivity.
describe('upgraders', () => {
  it('no weekly reading yet: every account is drawn, with a dash for its share and its hours, and no band', async () => {
    lastKnown = []
    await openDialog(local())
    expect([...groupNames('free'), ...groupNames('used')]).toHaveLength(SEED.profiles.list.length)
    expect(byTest(`switch-row-${pid('res3arch')}-week`)?.textContent).toBe('-')
    expect(byTest(`switch-row-${pid('res3arch')}-week`)?.getAttribute('data-band')).toBe('none')
    expect(byTest(`switch-row-${pid('res3arch')}-reset`)?.textContent).toBe('-')
    expect(byTest('switch-account-dialog')!.textContent).not.toMatch(/\d+%/)
  })

  it('an account known only from the legacy record (no registry yet): drawn by its own name, with the page\'s figure', async () => {
    useProviderAccountsStore.setState({ snapshot: null, loaded: false } as never)
    await openDialog(local())
    expect([...groupNames('free'), ...groupNames('used')]).toHaveLength(SEED.profiles.list.length)
    expect(byTest(`switch-row-${pid('res3arch')}`)?.querySelector('[data-testid="switch-row-name"]')?.textContent).toBe('Research')
    expect(byTest(`switch-row-${pid('res3arch')}-week`)?.textContent).toBe('3%')
  })

  it('a machine not read (no read, or one that failed): every account drawn, "Not read" as the hover, nothing signed in there in the menu', async () => {
    resetHostAccountsStore()
    useHostAccountsStore.getState().setMachines(STATE)
    ;(window as any).electronAPI.machines.remote.accounts = vi.fn(async () => ({ machines: [{ did: DID, readAt: 1, ok: false, own: null, others: [], accounts: [] }] }))
    await openDialog(helperTab())
    expect([...groupNames('free'), ...groupNames('used')]).toHaveLength(SEED.profiles.list.length)
    expect(byTest(`switch-row-${pid('res3arch')}`)?.getAttribute('title')).toBe('Not read')
    expect(byTest(`switch-row-${pid('res3arch')}-action`)).toBeNull()
    act(() => root.unmount())
    root = createRoot(container)
    await openMenu(helperTab())
    expect(all('[role="menuitemradio"]')).toEqual([])
    expect(byTest('session-ctx-switch-other')).not.toBeNull()
  })
})
