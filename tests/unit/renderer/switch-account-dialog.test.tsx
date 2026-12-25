// @vitest-environment jsdom
//
// The Switch Account menu and dialog (2.1.3-beta.33;
// the approved "Switch Account menu and dialog" mockup v3, canvas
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
//    figure is made up;
//  - the fix round after the first review: the menu has the keyboard (arrows,
//    Right and Left on Switch account, Tab and Escape), In use counts the
//    sessions kept on a machine as the page does, a Sign in on This computer
//    carries the line's reason and reads the account again once it lands, the
//    carry question and the whole surface say no sentence.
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

const { NOW, DAY, MIN, HOUR, ownerSeed, pid, weekly } = await import('./fixtures/accounts-page-seeds')
const { sentencesIn } = await import('./no-sentence-harness')
const { default: SessionContextMenu } = await import('../../../src/renderer/components/sidebar/SessionContextMenu')
const { SwitchAccountDialogHost, useSwitchDialogStore } = await import('../../../src/renderer/components/switch-account/SwitchAccountDialog')
const { useRowColour } = await import('../../../src/renderer/components/switch-account/SwitchRows')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { useAccountSessions, forgetAccountsKeptSessions } = await import('../../../src/renderer/components/accounts/useAccountSessions')
const { SwitchAccountTabHost } = await import('../../../src/renderer/components/SwitchAccountChoice')
const { useSwitchChoiceStore, cancelSwitchWait } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { useActiveStore } = await import('../../../src/renderer/stores/activeStore')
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
async function click(el: Element | null): Promise<void> {
  expect(el, 'the control is there').not.toBeNull()
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
/** The names of a group's rows, in order (`menu`: the session menu's, in
 *  its layer: the rows under the group's heading, up to the next line). */
function groupNames(group: 'free' | 'used', menu = false): string[] {
  if (menu) {
    const names: string[] = []
    let el = byTest(`session-ctx-switch-group-${group}-head`)?.closest('.svc-mb')?.nextElementSibling ?? null
    for (; el && el.getAttribute('role') !== 'separator'; el = el.nextElementSibling) {
      const n = el.querySelector('[data-testid="switch-row-name"]')
      if (n) names.push(n.textContent ?? '')
    }
    return names
  }
  const box = byTest(`switch-account-group-${group}`)
  if (!box) return []
  return [...box.querySelectorAll('[data-testid="switch-row-name"]')].map((n) => n.textContent ?? '')
}

/** The session menu, with Switch account's layer open (`layer`, the default:
 *  Switch account pressed, as the owner's note of 14 Dec 2026 has it). */
async function openMenu(session: Session, onSwitch = vi.fn(), onDismiss = vi.fn(), layer = true) {
  useSessionStore.setState({ sessions: [session, ...useSessionStore.getState().sessions.filter((s) => s.id !== session.id)] })
  const host = session.sshConfig ? { machineName: 'Rocky', accounts: useHostAccountsStore.getState().byProvider.claude?.[DID] } : undefined
  const items = switchAccountItems(session, { profiles: useAccountProfilesStore.getState().profiles, aliases: {}, snapshot: useProviderAccountsStore.getState().snapshot }, host)
  await act(async () => {
    root.render(<SessionContextMenu x={0} y={0} session={session} hasGroup={false} onRename={() => {}} onRemoveFromGroup={() => {}} onClose={() => {}} onDismiss={onDismiss}
      canSwitchAccount switchItems={items} onSwitchAccount={onSwitch} />)
  })
  await settle()
  if (layer) await click(byTest('session-ctx-switch'))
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
  forgetAccountsKeptSessions()
  fetchOne.mockReset().mockResolvedValue(null)
  credentialStamp.mockReset().mockResolvedValue(null)
  refreshIdentity.mockReset().mockResolvedValue(null)
  record = [{ sessionId: 'sess-r', providerId: 'claude', accountId: pid('stud10'), title: 'web-app', machineId: DID }]
  keptOnRocky = []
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

describe('the session menu (D47)', () => {
  it('a local tab: the accounts signed in here, Not in use then In use, the least used first; the tick on its own; then Other accounts', async () => {
    const { onSwitch, onDismiss } = await openMenu(local(), vi.fn(), vi.fn())
    // Its own layer, to the side: never the list unfolded in the menu.
    expect(byTest('session-ctx-switch')?.getAttribute('aria-expanded')).toBe('true')
    expect(byTest('session-ctx-switch-list')?.getAttribute('role')).toBe('menu')
    expect(byTest('session-ctx-switch-list')?.parentElement).toBe(byTest('session-ctx-menu'))
    // Client C's sign-in ended and Teaching is parked: neither is signed in here.
    expect(groupNames('free', true)).toEqual(['Research', 'Family', 'Personal', 'Hobby', 'Studio', 'Lab', 'Client A'])
    expect(groupNames('used', true)).toEqual(['Work'])
    const ticked = all('[role="menuitemradio"][aria-checked="true"]')
    expect(ticked.map((b) => b.getAttribute('data-testid'))).toEqual([`session-ctx-switch-row-${W}`])
    // Its tick is in the account's colour, not the accent.
    const tick = byTest(`session-ctx-switch-row-${W}`)?.querySelector<SVGElement>('[data-testid="menu-tick"]')
    expect(tick?.style.opacity).toBe('1')
    expect(tick?.style.color).toMatch(/^color-mix\(in srgb, .+ 78%, white( 22%)?\)$/)
    // Each row: its share pill and its hours.
    expect(byTest(`session-ctx-switch-row-${pid('res3arch')}-week`)?.textContent).toBe('3%')
    expect(byTest(`session-ctx-switch-row-${pid('res3arch')}-week`)?.getAttribute('data-band')).toBe('green')
    expect(byTest(`session-ctx-switch-row-${pid('res3arch')}-reset`)?.textContent).toBe('132h')
    // The tick's own row does nothing, and the menu stays; another switches, and the menu goes.
    await click(byTest(`session-ctx-switch-row-${W}`))
    expect(onSwitch).not.toHaveBeenCalled()
    expect(onDismiss).not.toHaveBeenCalled()
    await click(byTest(`session-ctx-switch-row-${pid('res3arch')}`))
    expect(onSwitch).toHaveBeenCalledWith(pid('res3arch'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    // A fresh menu (the sidebar takes the closed one away): Other accounts opens the dialog.
    await act(async () => { root.render(<div />) })
    await openMenu(local())
    expect(byTest('session-ctx-switch-other')?.textContent).toBe(`Other accounts${String.fromCharCode(0x2026)}`)
    await click(byTest('session-ctx-switch-other'))
    expect(useSwitchDialogStore.getState().sessionId).toBe('sess-1')
    expect(document.body.textContent).not.toMatch(/local|remote|adopt|sign in/i)
  })

  it('another account in use in another tab sits in In use', async () => {
    useSessionStore.setState({ sessions: [local({ id: 'sess-2', profileId: pid('stud10') })] })
    await openMenu(local())
    expect(groupNames('used', true)).toEqual(['Studio', 'Work'])
  })

  it('the menu opens with its layer shut: a press on the item opens it, a second press shuts it', async () => {
    await openMenu(local(), vi.fn(), vi.fn(), false)
    expect(byTest('session-ctx-switch-list')).toBeNull()
    expect(byTest('session-ctx-switch')?.getAttribute('aria-expanded')).toBe('false')
    expect(byTest('session-ctx-switch')?.getAttribute('aria-haspopup')).toBe('menu')
    await click(byTest('session-ctx-switch'))
    expect(byTest('session-ctx-switch-list')).not.toBeNull()
    expect(byTest('session-ctx-switch')?.getAttribute('aria-expanded')).toBe('true')
    await click(byTest('session-ctx-switch'))
    expect(byTest('session-ctx-switch-list')).toBeNull()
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

  it('a tab at work: asks about the work first, and Wait for it shuts the dialog with nothing switched', async () => {
    await openDialog(local())
    // Output moving: the tab counts as working where its screen cannot be read.
    useActiveStore.setState({ activeIds: new Set(['sess-1']) })
    await click(byTest(`switch-row-${pid('res3arch')}`))
    expect(byTest('switch-work-dialog')).not.toBeNull()
    expect(byTest('switch-account-dialog')).not.toBeNull()
    await click(byTest('switch-work-wait'))
    expect(byTest('switch-work-dialog')).toBeNull()
    expect(byTest('switch-account-dialog')).toBeNull()
    expect(useSwitchChoiceStore.getState().waiting['sess-1']).toBe(true)
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    cancelSwitchWait('sess-1')
    useActiveStore.setState({ activeIds: new Set() })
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

// ---------------------------------------------------------------------------
// The fix round after the first review (2.1.3-beta.33, #550).
// ---------------------------------------------------------------------------

describe('the menu has the keyboard (the approved mockup v3)', () => {
  const key = async (k: string) => { await act(async () => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) }) }
  const rowId = (slug: string) => `session-ctx-switch-row-${pid(slug)}`

  it('the menu is a menu: every item has a menu role, in the menu and in its layer; its first item has the focus as it opens', async () => {
    await openMenu(local(), vi.fn(), vi.fn(), false)
    const menu = byTest('session-ctx-menu')
    expect(menu).not.toBeNull()
    expect(document.activeElement?.textContent).toBe(`Rename${String.fromCharCode(0x2026)}`)
    await click(byTest('session-ctx-switch'))
    const items = [...menu!.querySelectorAll('button')]
    expect(items.length).toBeGreaterThan(5)
    expect(items.filter((b) => !/^menuitem/.test(b.getAttribute('role') ?? '')).map((b) => b.textContent)).toEqual([])
  })

  it('Down and Up step through the menu, its layer shut, and wrap; Home and End go to the ends', async () => {
    await openMenu(local(), vi.fn(), vi.fn(), false)
    await key('ArrowDown')
    expect(document.activeElement).toBe(byTest('session-ctx-switch'))
    await key('ArrowDown')
    expect(document.activeElement).toBe(byTest('session-ctx-restart'))
    // Sentence case, as its neighbours (VM review of 2.1.3-beta.33, finding 11).
    await key('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Close session')
    await key('ArrowDown')
    expect(document.activeElement?.textContent).toBe(`Rename${String.fromCharCode(0x2026)}`)
    await key('End')
    expect(document.activeElement?.textContent).toBe('Close session')
    await key('Home')
    expect(document.activeElement?.textContent).toBe(`Rename${String.fromCharCode(0x2026)}`)
  })

  it('Right on Switch account opens its layer at the first account it can switch to; the arrows keep to the layer; Left or Escape shut it, back on the item', async () => {
    const { onDismiss } = await openMenu(local(), vi.fn(), vi.fn(), false)
    await key('ArrowDown')
    await key('ArrowRight')
    expect(byTest('session-ctx-switch-list')).not.toBeNull()
    expect(document.activeElement).toBe(byTest(rowId('res3arch')))
    await key('ArrowDown')
    expect(document.activeElement).toBe(byTest(rowId('fam1ly')))
    await key('ArrowUp')
    await key('ArrowUp')
    // Up from the first account wraps to the layer's last item, never out of it.
    expect(document.activeElement).toBe(byTest('session-ctx-switch-other'))
    await key('ArrowLeft')
    expect(byTest('session-ctx-switch-list')).toBeNull()
    expect(document.activeElement).toBe(byTest('session-ctx-switch'))
    await key('ArrowRight')
    expect(document.activeElement).toBe(byTest(rowId('res3arch')))
    await key('Escape')
    expect(byTest('session-ctx-switch-list')).toBeNull()
    expect(document.activeElement).toBe(byTest('session-ctx-switch'))
    expect(onDismiss).not.toHaveBeenCalled()
    // Right on an item with no layer does nothing.
    await key('ArrowDown')
    await key('ArrowDown')
    await key('ArrowRight')
    expect(document.activeElement?.textContent).toBe('Close session')
    expect(byTest('session-ctx-switch-list')).toBeNull()
  })

  it('Tab closes the menu, from its layer too; Escape does too; the focus goes back to where it was', async () => {
    const before = document.createElement('button')
    document.body.appendChild(before)
    before.focus()
    const first = await openMenu(local())
    expect(document.activeElement).not.toBe(before)
    expect(byTest('session-ctx-switch-list')?.contains(document.activeElement)).toBe(true)
    await key('Tab')
    expect(first.onDismiss).toHaveBeenCalledTimes(1)
    await act(async () => { root.render(<div />) })
    expect(document.activeElement).toBe(before)
    const second = await openMenu(local(), vi.fn(), vi.fn(), false)
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(second.onDismiss).toHaveBeenCalledTimes(1)
    await act(async () => { root.render(<div />) })
    expect(document.activeElement).toBe(before)
    before.remove()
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
    await openDialog(local())
    expect(groupNames('used')).toEqual(['Research', 'Work'])
    expect(groupNames('free')).not.toContain('Research')
  })

  it('before the page has read it (a fresh run), the kept session is not counted, and nothing else changes', async () => {
    record = [...record, { sessionId: 'app-kept', providerId: 'claude', accountId: pid('res3arch'), title: 'long build', machineId: DID }]
    keptOnRocky = [KEPT]
    await openDialog(local())
    expect(groupNames('used')).toEqual(['Work'])
    expect(groupNames('free')).toContain('Research')
  })
})

describe('Sign in on This computer does what the Accounts page\'s card does', () => {
  const C = () => pid('cl1entc')
  const action = () => byTest(`switch-row-${C()}-action`) as HTMLButtonElement | null
  const PROBLEM = { kind: 'wrong-account', signedInAs: 'other@example.net', labelledAs: 'c***@example.net' }

  it('the line\'s reason travels with the sign-in tab, so its banner names the account to choose', async () => {
    lastKnown = [...lastKnown, { ...(SEED.profiles.usage[C()] as object), status: 'ok', detail: undefined, buckets: [weekly(4, NOW + 30 * HOUR)], fetchedAt: NOW - MIN, signInProblem: PROBLEM }]
    await openDialog(local())
    await click(action())
    expect(useSessionStore.getState().sessions.find((s) => s.signInAgain)).toMatchObject({ profileId: C(), signInProblem: PROBLEM })
  })

  it('a line with no reason: no reason on the tab', async () => {
    await openDialog(local())
    await click(action())
    const tab = useSessionStore.getState().sessions.find((s) => s.signInAgain)
    expect(tab).toBeDefined()
    expect(tab!.signInProblem).toBeUndefined()
  })

  it('once the sign-in lands, the row reads the account again: not Signing in, not the stale Sign in, but a row a press switches, with the figure main now holds', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(NOW)
    credentialStamp.mockResolvedValueOnce({ ok: true, stamp: '1:1', signedIn: false }).mockResolvedValue({ ok: true, stamp: '2:2', signedIn: true })
    refreshIdentity.mockResolvedValue({ ok: true, email: 'c***@example.net', configDir: 'C:/p/c' })
    await openDialog(local())
    await click(action())
    expect(action()?.textContent).toBe('Signing in')
    // The sign-in lands: its credentials are on disk, main reads the account.
    authInfo = (authInfo as Array<{ profileId: string }>).map((a) => (a.profileId === C() ? { ...a, refreshTokenExpiresAt: NOW + 30 * DAY } : a))
    fetchOne.mockResolvedValue({ ...(SEED.profiles.usage[C()] as object), status: 'ok', detail: undefined, buckets: [weekly(8, NOW + 50 * HOUR)], fetchedAt: NOW })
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
    expect(action()).toBeNull()
    expect(byTest(`switch-row-${C()}`)?.getAttribute('data-action')).toBe('switch')
    expect(byTest(`switch-row-${C()}-week`)?.textContent).toBe('8%')
    expect(byTest(`switch-row-${C()}-reset`)?.textContent).toBe('50h')
  })
})

describe('Sign in on another machine whose card has gone says so in its own line', () => {
  it('a machine no longer on the Machines list: "Not on the list", not a missing SSH config', async () => {
    await openDialog(helperTab())
    const button = byTest(`switch-row-${pid('res3arch')}-action`)
    expect(button).not.toBeNull()
    // The race: the machine goes from the list between the draw and the press.
    ;(useHostAccountsStore.getState() as { machines: unknown[] }).machines = []
    await click(button)
    expect(byTest('switch-account-problem')?.textContent).toBe('Not on the list')
    expect(byTest('switch-account-problem')?.getAttribute('title')).toBe('Not on the list')
    expect(document.body.textContent).not.toMatch(/SSH config/i)
    expect(useSessionStore.getState().sessions.some((s) => s.remoteAccountSignIn)).toBe(false)
  })
})

describe('what the approved v3 draws', () => {
  it('the group headers are in the text colour, not the muted one', async () => {
    await openDialog(local())
    expect(byTest('switch-account-group-free-head')?.getAttribute('style')).toMatch(/color:\s*var\(--color-text\)/)
    expect(byTest('switch-account-group-used-head')?.getAttribute('style')).toMatch(/color:\s*var\(--color-text\)/)
    act(() => root.unmount())
    root = createRoot(container)
    await openMenu(local())
    expect(byTest('session-ctx-switch-group-free-head')?.getAttribute('style')).toMatch(/color:\s*var\(--color-text\)/)
  })

  // 2.1.3-beta.33's VM review of the candidate, finding 10: the rows a press
  // switches to were drawn dimmer (secondary text) than the current one,
  // which cannot be pressed. v3 draws every name equally bright.
  it('every row\'s name is equally bright, the current one\'s too: the tick alone marks it', async () => {
    const colours = (): string[] => all('[data-testid="switch-row-name"]').map((n) => n.style.color)
    await openDialog(local())
    expect(colours().length).toBeGreaterThan(2)
    expect(new Set(colours())).toEqual(new Set(['var(--text-primary)']))
    act(() => root.unmount())
    root = createRoot(container)
    await openMenu(local())
    expect(colours().length).toBeGreaterThan(2)
    expect(new Set(colours())).toEqual(new Set(['var(--text-primary)']))
  })

  it('Signing in: the action gives way to its state, plain muted text with no border and no fill, at full strength', async () => {
    await openDialog(local())
    const action = () => byTest(`switch-row-${pid('cl1entc')}-action`) as HTMLButtonElement
    expect(action().getAttribute('data-state')).toBe('sign-in')
    expect(action().className).toContain('rounded-[7px]')
    expect(action().getAttribute('style')).toMatch(/border:\s*1px solid var\(--border-strong\)/)
    await click(action())
    expect(action().textContent).toBe('Signing in')
    expect(action().getAttribute('data-state')).toBe('signing-in')
    expect(action().className).not.toMatch(/rounded|opacity|px-2|h-6/)
    expect(action().getAttribute('style')).toMatch(/border:\s*1px solid transparent/)
    expect(action().getAttribute('style')).toMatch(/color:\s*var\(--text-muted\)/)
  })

  it('an account the page has no line for is drawn with a neutral dot, never a made-up identity colour; one the page colours keeps its own', async () => {
    let colourOf: ReturnType<typeof useRowColour> | null = null
    function Probe() { colourOf = useRowColour(); return null }
    await act(async () => { root.render(<Probe />) })
    expect(colourOf!({ colourKey: null })).toBe('var(--text-muted)')
    expect(colourOf!({ colourKey: 'mauve' })).toMatch(/^#[0-9a-f]{6}$/i)
  })
})

describe('the menu has no machine name on a row', () => {
  it('a tab on another machine with ONE account signed in there: that account ticked, then Other accounts; no machine name anywhere in the list', async () => {
    useHostAccountsStore.getState().setAccounts({ machines: [{ ...ROCKY_READ, accounts: [{ profileId: pid('stud10'), state: 'signed-in-here', facts: null, folder: true }] }] })
    await openMenu(helperTab())
    const rows = all('[role="menuitemradio"]')
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual([`session-ctx-switch-row-${pid('stud10')}`])
    expect(rows[0].getAttribute('aria-checked')).toBe('true')
    expect(byTest('session-ctx-switch-other')).not.toBeNull()
    expect(byTest('session-ctx-switch-list')!.textContent).not.toMatch(/Rocky|signed in|not signed|machine/i)
  })

  it('on two accounts signed in there: no row names the machine or a sign-in state', async () => {
    await openMenu(helperTab())
    for (const r of all('[role="menuitemradio"]')) expect(r.textContent).not.toMatch(/Rocky|signed in|not signed|machine/i)
  })
})

describe('no sentence', () => {
  const data = () => [...SEED.profiles.list.map((p) => p.name), 'Build', 'This computer', 'Rocky']

  it('the menu, the dialog and the question say no sentence, on this computer and on another machine', async () => {
    await openMenu(local())
    expect(sentencesIn(byTest('session-ctx-switch-list')!, data())).toEqual([])
    act(() => root.unmount())
    root = createRoot(container)
    await openMenu(helperTab())
    expect(sentencesIn(byTest('session-ctx-switch-list')!, data())).toEqual([])
    act(() => root.unmount())
    root = createRoot(container)
    await openDialog(local())
    expect(sentencesIn(byTest('switch-account-panel')!, data())).toEqual([])
    await click(byTest(`switch-row-${pid('res3arch')}`))
    expect(byTest('switch-choice-dialog')).not.toBeNull()
    expect(sentencesIn(byTest('switch-choice-dialog')!, data())).toEqual([])
    await click(byTest('switch-choice-cancel'))
    act(() => root.unmount())
    root = createRoot(container)
    await openDialog(helperTab())
    expect(sentencesIn(byTest('switch-account-panel')!, data())).toEqual([])
  })

  it('the helper can fail: a sentence drawn in a span is found', () => {
    const div = document.createElement('div')
    div.innerHTML = '<span data-testid="x">This account is not signed in on this machine.</span>'
    expect(sentencesIn(div).map((r) => r.at)).toEqual(['x'])
  })
})
