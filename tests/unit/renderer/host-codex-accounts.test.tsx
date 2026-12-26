// @vitest-environment jsdom
//
// 2.1.3-beta.25 plan phase 4: Codex accounts sign in on a
// machine, as Claude Code's have since 2.1.3-beta.20, on the renderer's side:
// - which provider's accounts are registry accounts is its descriptor's word
//   (Codex's), and a Codex tab names its account by providerAccountId, on its
//   spawn and on a sign-in tab;
// - the store keeps each provider's read of each machine apart;
// - a machine's bar lists the Codex accounts signed in there after Claude
//   Code's (2.1.3-beta.32, lane L6): Sign out runs its own, and is never
//   offered while a tab on that account runs there; Sign in is the Accounts
//   bar's (plan D37), not the Machines page's;
// - Switch Account on a Codex tab through the helper switches its
//   providerAccountId, or opens the notice for an account not signed in there;
// (A Codex account's sign-in on each machine is the Machines page's now:
// the Accounts page has no per-machine lines.)
//
// PURE: the real components over fake stores and window.electronAPI, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { HostMachineAccounts } from '../../../src/shared/host-accounts'
import type { RemoteMachinesState } from '../../../src/shared/remote-machines'
import type { AccountsSnapshot } from '../../../src/shared/providers/accounts-view'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { endHush, openSwitchMenu, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { hostAccountsOf, resetHostAccountsStore, useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { hostSignInWords, registryHostAccounts, registryHostProviders, remoteSpawnAccount, sessionHostAccountId, signsInByRegistry } = await import('../../../src/renderer/utils/hostProviderAccounts')
const { openHostSignInTab } = await import('../../../src/renderer/utils/hostSignIn')
const { switchHelperTabAccount } = await import('../../../src/renderer/utils/helperSwitch')
const { DEFAULT_HOST_SIGN_IN_WORDS } = await import('../../../src/renderer/utils/hostAccounts')
const { default: HostSignInNotice } = await import('../../../src/renderer/components/HostSignInNotice')
const { switchAccountItems } = await import('../../../src/renderer/utils/switchAccountItems')

composeRendererProviders()

const DID = 'd'.repeat(32)
const ROCKY = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: Date.now(), ok: true }, helperVersion: '0.1.0', kind: 'rocky' as const, os: 'Rocky Linux 9.5', arch: 'x86-64', reachable: true, inUse: 0 }
const STATE: RemoteMachinesState = { available: true, bundled: { ok: true, version: '0.1.0', files: [] }, machines: [ROCKY], candidates: [] }
const SSH = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/proj' }
const WORK = 'acct-00000000000000a1'
const SPARE = 'acct-00000000000000a2'
const facts = (identity: string) => ({ identity, plan: 'plus', tier: null, expiresAt: 1, credentials: true })
const CLAUDE_READ: HostMachineAccounts = { did: DID, readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'p1', state: 'signed-in-here', facts: facts('w@x.io'), folder: true }] }
const CODEX_READ: HostMachineAccounts = {
  did: DID, provider: 'codex', readAt: 1, ok: true, own: facts('machine@x.io'), others: [],
  accounts: [
    { profileId: WORK, state: 'signed-in-here', facts: facts('work@x.io'), folder: true },
    { profileId: SPARE, state: 'not-signed-in', facts: null, folder: false },
  ],
}
const SNAPSHOT = {
  revision: 1, registry: { mode: 'ready' }, providers: [], groups: [], pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
  identities: [{ id: 'idn-1', friendlyName: 'Work', colourKey: 'c1' }, { id: 'idn-2', friendlyName: 'Spare', colourKey: 'c2' }, { id: 'idn-3', colourKey: 'c3' }],
  accounts: [
    { id: WORK, providerId: 'codex', identityId: 'idn-1', lifecycle: 'active', operationalState: 'ready', external: false },
    { id: SPARE, providerId: 'codex', identityId: 'idn-2', lifecycle: 'active', operationalState: 'ready', external: false },
    { id: 'acct-00000000000000a3', providerId: 'codex', identityId: 'idn-3', lifecycle: 'archived', operationalState: 'ready', external: false },
    { id: 'acct-00000000000000a4', providerId: 'codex', identityId: 'idn-3', lifecycle: 'active', operationalState: 'ready', external: true },
  ],
} as unknown as AccountsSnapshot

let container: HTMLDivElement
let root: Root | null = null
let remote: Record<string, ReturnType<typeof vi.fn>>

function install() {
  remote = {
    state: vi.fn(async () => STATE),
    sessions: vi.fn(async () => ({ machines: [] })),
    accounts: vi.fn(async () => ({ machines: [CLAUDE_READ, CODEX_READ] })),
    accountSignOut: vi.fn(async () => ({ ok: true, message: 'Signed Work out on Rocky (dev@rocky.lan:22), and removed its folder there.', signedOutWithService: true, state: 'not-signed-in' })),
    remove: vi.fn(),
    check: vi.fn(),
    endSession: vi.fn(),
  }
  ;(window as any).electronAPI = { machines: { remote, status: vi.fn(async () => ({ id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.4.1' }, sessions: [] })) } }
}
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}
async function mount(ui: React.ReactElement): Promise<void> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root?.render(ui) })
  await settle()
}
const rows = () => [...document.querySelectorAll('[data-testid="machines-bar-accounts-row"]')] as HTMLElement[]
const row = (who: string) => rows().find((r) => r.querySelector('[data-testid="machines-bar-accounts-name"]')?.textContent === who) ?? null
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
async function press(el: Element | null | undefined): Promise<void> {
  expect(el, 'the control to press').toBeTruthy()
  await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  await settle()
}
/** A machine's bar, its accounts open (the card's accounts count). */
async function openAccounts(): Promise<void> {
  await press(byId('remote-machine-accounts'))
}
/** A row's Sign out, its menu opened. */
async function signOutOf(who: string): Promise<HTMLButtonElement> {
  await press(row(who)?.querySelector('[data-testid="machines-bar-accounts-row-menu"]'))
  return byId('machines-bar-accounts-row-menu-sign-out') as HTMLButtonElement
}

const codexTab = (over: Record<string, unknown> = {}) => ({
  id: 'tab-1', label: 'Codex on Rocky', workingDirectory: '', model: '', color: '#fff', status: 'idle', createdAt: 1,
  sessionType: 'ssh', provider: 'codex', providerAccountId: WORK, codexOptions: { permissionsPreset: 'standard' },
  sshConfig: { ...SSH, detachable: false }, ...over,
})

beforeEach(() => {
  endHush()
  resetHostAccountsStore()
  useSwitchMenuStore.getState().close()
  useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Claude work', accountEmail: 'w@x.io', active: true } as never] })
  useProviderAccountsStore.setState({ snapshot: SNAPSHOT } as never)
  useConfigStore.setState({ configs: [{ id: 'cfg-rocky', label: 'Rocky', workingDirectory: '', color: '#fff', sessionType: 'ssh', sshConfig: { ...SSH } } as never] })
  useSessionStore.setState({ sessions: [], activeSessionId: null })
})
afterEach(() => {
  act(() => root?.unmount())
  root = null
  container?.remove()
  delete (window as any).electronAPI
})

describe('which accounts sign in on a machine, by the provider\'s own word', () => {
  it('Codex\'s accounts are registry accounts, named by providerAccountId; Claude Code\'s are profiles', () => {
    expect(signsInByRegistry('codex')).toBe(true)
    expect(signsInByRegistry('claude')).toBe(false)
    expect(registryHostProviders()).toEqual(['codex'])
    expect(sessionHostAccountId({ provider: 'codex', providerAccountId: WORK, profileId: 'p1' })).toBe(WORK)
    expect(sessionHostAccountId({ provider: 'claude', providerAccountId: WORK, profileId: 'p1' })).toBe('p1')
  })

  it('a Codex tab on another machine names its account on its spawn; a local one, or one with no account, names none here', () => {
    expect(remoteSpawnAccount({ providerAccountId: WORK }, 'codex', true)).toEqual({ providerAccountId: WORK })
    expect(remoteSpawnAccount({ providerAccountId: WORK }, 'codex', false)).toEqual({})
    expect(remoteSpawnAccount({}, 'codex', true)).toEqual({})
    expect(remoteSpawnAccount({ providerAccountId: WORK }, 'claude', true)).toEqual({})
  })

  it('a machine lists every Codex account that is not archived and not this computer\'s own sign-in', () => {
    expect(registryHostAccounts(SNAPSHOT, 'codex').map((a) => [a.id, a.name, a.active])).toEqual([[WORK, 'Work', true], [SPARE, 'Spare', true]])
    expect(registryHostAccounts(null, 'codex')).toEqual([])
  })

  it('the store keeps each provider\'s read of a machine apart', () => {
    useHostAccountsStore.getState().setAccounts({ machines: [CLAUDE_READ, CODEX_READ] })
    const s = useHostAccountsStore.getState()
    expect(s.byDid[DID]).toBe(CLAUDE_READ)
    expect(hostAccountsOf(s, 'codex', DID)).toBe(CODEX_READ)
    expect(hostAccountsOf(s, undefined, DID)).toBe(CLAUDE_READ)
    const next = { ...CODEX_READ, readAt: 2 }
    useHostAccountsStore.getState().applyAccounts(next)
    expect(useHostAccountsStore.getState().byDid[DID]).toBe(CLAUDE_READ)
    expect(hostAccountsOf(useHostAccountsStore.getState(), 'codex', DID)).toBe(next)
  })
})

describe('Sign in on a machine for a Codex account', () => {
  it('opens a sign-in tab that names the Codex account by providerAccountId, with no Claude Code profile', () => {
    const r = openHostSignInTab({ did: DID, label: 'Rocky', target: 'dev@rocky.lan:22' }, SPARE, 'codex')
    expect(r.ok).toBe(true)
    const tab = useSessionStore.getState().sessions.find((s) => r.ok && s.id === r.sessionId)
    expect(tab).toMatchObject({ provider: 'codex', providerAccountId: SPARE, remoteAccountSignIn: true, shellOnly: true, transient: true, label: 'Sign in on Rocky: Spare' })
    expect(tab?.profileId).toBeUndefined()
    // Its spawn is a Codex one, which carries options (a sign-in uses none of them).
    expect(tab?.codexOptions?.permissionsPreset).toBeTruthy()
    expect(remoteSpawnAccount(tab, tab?.provider, true)).toEqual({ providerAccountId: SPARE })
  })
})

describe('a machine\'s bar lists the Codex accounts signed in there after Claude Code\'s', () => {
  it('each with its own mark; one not signed in there is not listed, and Sign in is not on this page; Sign out runs its own', async () => {
    install()
    await mount(<MachinesPage active />)
    await openAccounts()
    expect(rows().map((r) => [r.querySelector('[data-testid="machines-bar-accounts-name"]')?.textContent, r.querySelector('[data-provider]')?.getAttribute('data-provider')])).toEqual([['Claude work', 'claude'], ['Work', 'codex']])
    expect(row('Spare')).toBeNull()
    expect([...document.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Sign in')
    const signOut = await signOutOf('Work')
    expect(signOut.getAttribute('aria-disabled')).toBeNull()
    await press(signOut)
    expect(remote.accountSignOut).toHaveBeenCalledWith({ did: DID, profileId: WORK })
  })

  it('Sign out is never offered while a Codex tab on that account runs there', async () => {
    install()
    useSessionStore.setState({ sessions: [codexTab() as never], activeSessionId: null })
    await mount(<MachinesPage active />)
    await openAccounts()
    expect(row('Work')?.querySelector('[data-testid="machines-bar-accounts-in-use"]')).toBeTruthy()
    expect((await signOutOf('Work')).getAttribute('aria-disabled')).toBe('true')
    expect(byId('machines-bar-accounts-row-menu-sign-out-why')?.textContent).toBe('In use')
    await press(row('Work')?.querySelector('[data-testid="machines-bar-accounts-row-menu"]'))
    // A tab on another Codex account there does not stop it.
    await act(async () => { useSessionStore.setState({ sessions: [codexTab({ providerAccountId: SPARE }) as never], activeSessionId: null }) })
    await settle()
    expect((await signOutOf('Work')).disabled).toBe(false)
  })
})

describe('Switch Account on a Codex tab through the helper', () => {
  it('to a Codex account signed in there: its providerAccountId is pinned and the tab starts again on it, carrying its conversation', async () => {
    useHostAccountsStore.setState({ machines: [ROCKY as never] })
    useHostAccountsStore.getState().setAccounts({ machines: [CLAUDE_READ, { ...CODEX_READ, accounts: [CODEX_READ.accounts[0], { ...CODEX_READ.accounts[1], state: 'signed-in-here' }] }] })
    const tab = codexTab()
    useSessionStore.setState({ sessions: [tab as never], activeSessionId: null })
    ;(window as any).electronAPI = { session: { save: vi.fn(async () => ({ ok: true })) } }
    const restart = vi.fn(() => true)
    expect(switchHelperTabAccount(tab as never, SPARE, restart)).toBe('switching')
    await settle()
    expect(restart).toHaveBeenCalledWith({ providerAccountId: SPARE, carryConversation: true })
  })

  it('to a Codex account not signed in there: the notice opens, naming the Codex accounts signed in there', () => {
    useHostAccountsStore.setState({ machines: [ROCKY as never] })
    useHostAccountsStore.getState().setAccounts({ machines: [CLAUDE_READ, CODEX_READ] })
    const tab = codexTab()
    const restart = vi.fn(() => true)
    expect(switchHelperTabAccount(tab as never, SPARE, restart)).toBe('notice')
    expect(restart).not.toHaveBeenCalled()
    expect(useHostAccountsStore.getState().notices).toEqual([expect.objectContaining({ kind: 'switch', provider: 'codex', profileId: SPARE, state: 'not-signed-in', signedInThere: [] })])
  })

  it('never to a Claude Code profile, nor to an account that is not one of Codex\'s', () => {
    useHostAccountsStore.setState({ machines: [ROCKY as never] })
    useHostAccountsStore.getState().setAccounts({ machines: [CLAUDE_READ, CODEX_READ] })
    const restart = vi.fn(() => true)
    expect(switchHelperTabAccount(codexTab() as never, 'p1', restart)).toBe('none')
    expect(switchHelperTabAccount(codexTab() as never, 'acct-00000000000000a3', restart)).toBe('none')
    expect(restart).not.toHaveBeenCalled()
  })
})

describe('the Switch Account list of a Codex tab through the helper', () => {
  it('lists each Codex account, leaves out the own sign-in of this computer, asks nothing of a launch here, and marks none with the machine (D47)', () => {
    const items = switchAccountItems({ provider: 'codex', providerAccountId: WORK }, { profiles: [], aliases: undefined, snapshot: SNAPSHOT } as never, { machineName: 'Rocky', accounts: CODEX_READ })
    expect(items.map((i) => [i.value, i.active])).toEqual([[WORK, true], [SPARE, false]])
    // 2.1.3-beta.33 (#550): no account's sign-in on the machine, and so no
    // machine's name, on a row (the session menu and the dialog's list read
    // item.detail and item.state).
    expect(items.some((i) => 'machine' in i)).toBe(false)
    expect(JSON.stringify(items)).not.toMatch(/Rocky|signed in on/i)
    expect(items.some((i) => i.value === 'acct-00000000000000a4')).toBe(false)
    expect(items.some((i) => i.state === 'confirm at launch')).toBe(false)
    // A tab on the machine's own sign-in has no account of this computer current.
    expect(switchAccountItems({ provider: 'codex' }, { profiles: [], aliases: undefined, snapshot: SNAPSHOT } as never, { machineName: 'Rocky', accounts: CODEX_READ }).some((i) => i.active)).toBe(false)
  })
})

// Fix round 1 (review MAJOR): where a Codex account signs in on a machine,
// each surface says Codex's own sign-in (its device sign-in, approved with its
// code in a browser), never Claude Code's or Remote Control, and where to end
// a Codex sign-in is ChatGPT's settings.
describe('Codex\'s own words on every surface where a Codex account signs in on a machine', () => {
  const CODEX_SIGN_IN_TITLE = 'Opens a session on Rocky and runs Codex\'s own device sign-in there: approve its code in a browser. The sign-in is kept on Rocky.'

  it('the words come from the Codex descriptor; Claude Code keeps its own', () => {
    expect(hostSignInWords('codex')).toMatchObject({ cli: 'Codex', signIn: 'Codex\'s own device sign-in', approve: 'approve its code in a browser', home: '~/.codex', endItThere: 'in your ChatGPT account settings on chatgpt.com' })
    expect(hostSignInWords('codex').remoteControl).toBeUndefined()
    expect(hostSignInWords('claude')).toBe(DEFAULT_HOST_SIGN_IN_WORDS)
  })

  // 2.1.3-beta.32 (plan D37): Sign in on a machine is the Accounts bar's; the
  // Machines page offers none, so it names no sign-in in Claude Code's words.
  it('the Machines page: no Sign in on a Codex account, and no sign-in words of Claude Code\'s', async () => {
    install()
    await mount(<MachinesPage active />)
    await openAccounts()
    expect([...document.querySelectorAll('button')].some((b) => b.textContent === 'Sign in' || (b.title ?? '').includes(CODEX_SIGN_IN_TITLE))).toBe(false)
    expect(document.body.textContent).not.toMatch(/Remote Control|device sign-in/)
  })

  // The notice is the one Switch account list, with no sentence; its Sign in
  // runs Codex's own sign-in on that machine.
  it('the not-signed-in notice of a Codex session: the Codex accounts, Sign in runs Codex\'s own sign-in there; no Remote Control, no Claude Code account', async () => {
    useHostAccountsStore.setState({ machines: [ROCKY as never] })
    useHostAccountsStore.getState().setAccounts({ machines: [CLAUDE_READ, CODEX_READ] })
    const tab = codexTab()
    useSessionStore.setState({ sessions: [tab as never], activeSessionId: null })
    await mount(<HostSignInNotice />)
    await act(async () => { switchHelperTabAccount(tab as never, SPARE, vi.fn(() => true)) })
    await settle()
    const dialog = byId('switch-list')
    expect(dialog).not.toBeNull()
    expect(byId(`switch-row-${WORK}`)?.getAttribute('aria-current')).toBe('true')
    expect(byId('switch-row-p1')).toBeNull()
    expect(dialog!.textContent).not.toMatch(/Remote Control|Claude/)
    // Past the moment presses are ignored for as the list appears.
    const later = Date.now() + 1000
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later)
    await press(byId(`switch-row-${SPARE}-action`))
    clock.mockRestore()
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)
    expect(signIn).toMatchObject({ provider: 'codex', providerAccountId: SPARE })
    expect(useHostAccountsStore.getState().waiting[0]).toMatchObject({ sessionId: 'tab-1', profileId: SPARE, mode: 'switch' })
    // The list has gone; opened again, the row reads Signing in.
    expect(byId('switch-list')).toBeNull()
    await act(async () => { openSwitchMenu('tab-1', 'strip', null, false) })
    await settle()
    expect(byId(`switch-row-${SPARE}-action`)?.textContent).toBe('Signing in')
  })

  // 2.1.3-beta.32 (lane L6, #565): Remove's question counts the accounts it
  // signs out there, each provider's; one that does not answer says so in
  // one line, with Remove anyway. No sentence names a provider's settings.
  it('Remove: the accounts signed in there, each provider\'s, counted; one that does not answer: one line and Remove anyway', async () => {
    install()
    remote.remove = vi.fn(async () => ({ ok: false, notAnswering: true, message: 'rocky.lan could not be reached: it did not answer.' }))
    await mount(<MachinesPage active />)
    await press(byId('remote-machine'))
    await press(byId('machines-bar-menu'))
    await press(byId('machines-bar-menu-remove'))
    expect(byId('machines-remove-question-more')?.textContent).toBe('2 accounts signed in')
    await press(byId('machines-remove-question-confirm'))
    expect(remote.remove).toHaveBeenCalledWith(DID)
    expect(byId('machines-remove-question-line')?.textContent).toBe('Unreachable: its helper stays there')
    expect(byId('machines-remove-question-confirm')?.textContent).toBe('Remove anyway')
    expect(document.body.textContent).not.toMatch(/chatgpt\.com|claude\.ai/)
  })
})

describe('a Sign in the list started on a machine for a Codex tab', () => {
  it('once it ends signed in there, the tab goes on to that account by itself', async () => {
    useHostAccountsStore.setState({ machines: [ROCKY as never] })
    useHostAccountsStore.getState().setAccounts({ machines: [CLAUDE_READ, CODEX_READ] })
    let notify: (n: unknown) => void = () => {}
    const signedIn = { ...CODEX_READ, accounts: [CODEX_READ.accounts[0], { ...CODEX_READ.accounts[1], state: 'signed-in-here' as const }] }
    install()
    remote.onAccountNotice = vi.fn((cb: (n: unknown) => void) => { notify = cb; return () => {} })
    remote.endTab = vi.fn(async () => ({ ok: true, message: 'Ended.' }))
    Object.assign((window as any).electronAPI, { session: { save: vi.fn(async () => ({ ok: true })) }, pty: { kill: vi.fn() } })
    useSessionStore.setState({ sessions: [codexTab({ remoteVia: 'helper', remoteDid: DID, sshConfig: { ...SSH } }) as never], activeSessionId: 'tab-1' })
    await mount(<HostSignInNotice />)
    await act(async () => { openSwitchMenu('tab-1', 'strip', null, false) })
    await settle()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000)
    await press(byId(`switch-row-${SPARE}-action`))
    clock.mockRestore()
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!
    expect(useHostAccountsStore.getState().waiting).toMatchObject([{ sessionId: 'tab-1', signInTabId: signIn.id, did: DID, profileId: SPARE, mode: 'pick' }])
    // Main reads the machine before it says the sign-in ended.
    await act(async () => { useHostAccountsStore.getState().applyAccounts(signedIn) })
    remote.accounts.mockResolvedValue({ machines: [CLAUDE_READ, signedIn] })
    await act(async () => { notify({ kind: 'sign-in-ended', sessionId: signIn.id, did: DID, profileId: SPARE, state: 'signed-in-here' }) })
    await settle()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    expect(useSessionStore.getState().getSession('tab-1')?.providerAccountId).toBe(SPARE)
  })
})
