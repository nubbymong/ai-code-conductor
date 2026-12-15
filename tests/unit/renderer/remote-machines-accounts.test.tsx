// @vitest-environment jsdom
//
// Another machine's accounts on the Machines page (2.1.3-beta.32, lane L6;
// the owner's amendment of 8 Dec 2026 and D54): only the accounts signed in
// there or in use there, as a count on the card that opens the bar on them,
// folded to "Accounts" and the count until asked. Each row: the harness's
// mark, the account by the Accounts page's name, D54's word where it is not
// plain Signed in (Machine's own, Other account), the sessions on it there,
// and its menu: Open in Accounts, and Sign out, held back while a session
// runs on it there; the machine's own sign-in asks first. Codex's accounts
// follow Claude Code's, each signed out by its own CLI. Sign in and Adopt
// are the Accounts page's and Switch Account's, never this page's.
//
// PURE: the real page over fake stores and window.electronAPI, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { HostMachineAccounts } from '../../../src/shared/host-accounts'
import type { AccountsSnapshot } from '../../../src/shared/providers/accounts-view'
import { $, $$, click, install, machine, mount, pick, remoteState, unmount, visible } from './machines-harness'

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

composeRendererProviders()

const ONE = machine({ did: '1'.repeat(32), label: 'build-box', target: 'dev@build-box.lan:22' })
const facts = (identity: string) => ({ identity, plan: 'max', tier: null, expiresAt: 1, credentials: true })
const CLAUDE_READ: HostMachineAccounts = {
  did: ONE.did, readAt: 1, ok: true, own: facts('own@example.test'), others: [],
  accounts: [
    { profileId: 'p1', state: 'signed-in-here', facts: facts('a@example.test'), folder: true },
    { profileId: 'p2', state: 'machine-own', facts: facts('own@example.test'), folder: false },
    { profileId: 'p3', state: 'someone-else', facts: facts('c@example.test'), folder: true },
    { profileId: 'p4', state: 'not-signed-in', facts: null, folder: false },
  ],
} as HostMachineAccounts
const WORK = 'acct-00000000000000b1'
const SPARE = 'acct-00000000000000b2'
const CODEX_READ = {
  did: ONE.did, provider: 'codex', readAt: 1, ok: true, own: null, others: [],
  accounts: [
    { profileId: WORK, state: 'signed-in-here', facts: facts('w@example.test'), folder: true },
    { profileId: SPARE, state: 'not-signed-in', facts: null, folder: false },
  ],
} as unknown as HostMachineAccounts
const SNAPSHOT = {
  revision: 1, registry: { mode: 'ready' }, providers: [], groups: [], pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
  identities: [{ id: 'idn-1', friendlyName: 'Codex work', colourKey: 'c1' }, { id: 'idn-2', friendlyName: 'Codex spare', colourKey: 'c2' }],
  accounts: [
    { id: WORK, providerId: 'codex', identityId: 'idn-1', lifecycle: 'active', operationalState: 'ready', external: false },
    { id: SPARE, providerId: 'codex', identityId: 'idn-2', lifecycle: 'active', operationalState: 'ready', external: false },
  ],
} as unknown as AccountsSnapshot

const page = () => <MachinesPage active />
const rows = () => $$('machines-bar-accounts-row')
const row = (key: string) => rows().find((r) => r.dataset.key === key) ?? null
const menuOf = (key: string) => row(key)?.querySelector('[data-testid="machines-bar-accounts-row-menu"]') as HTMLElement
const toastText = () => visible($('machines-toast'))

const sshTab = (over: Record<string, unknown> = {}) => ({
  id: 'tab-1', label: 'app', workingDirectory: '', model: '', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'ssh', provider: 'claude', profileId: 'p1',
  remoteDid: ONE.did, sshConfig: { host: 'build-box.lan', port: 22, username: 'dev', remotePath: '~' }, ...over,
})

async function openAccounts(): Promise<void> {
  await click($('remote-machine-accounts'))
}

beforeEach(() => {
  resetHostAccountsStore()
  useAccountProfilesStore.setState({ profiles: [
    { id: 'p1', name: 'Work', accountEmail: '', active: true },
    { id: 'p2', name: 'Spare', accountEmail: '', active: true },
    { id: 'p3', name: 'Shared', accountEmail: '', active: true },
    { id: 'p4', name: 'Idle', accountEmail: '', active: true },
  ] as never })
  useProviderAccountsStore.setState({ snapshot: SNAPSHOT } as never)
  useSessionStore.setState({ sessions: [], activeSessionId: null })
})
afterEach(() => unmount())

describe('the accounts a machine lists', () => {
  it('only those signed in or in use there: a count on the card that opens the bar on them, folded open', async () => {
    install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ, CODEX_READ] } })
    await mount(page())
    expect(visible($('remote-machine-accounts'))).toBe('4 accounts')
    await openAccounts()
    expect($('machines-bar-accounts-toggle')?.getAttribute('aria-expanded')).toBe('true')
    expect(visible($('machines-bar-accounts-count'))).toBe('4 signed in')
    expect(rows().map((r) => r.dataset.key)).toEqual(['claude:p1', 'claude:p2', 'claude:p3', `codex:${WORK}`])
    await click($('machines-bar-accounts-toggle'))
    expect(rows()).toHaveLength(0)
    expect(visible($('machines-bar-accounts-count'))).toBe('4 signed in')
  })

  it('a card opened from its body keeps the accounts folded', async () => {
    install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ] } })
    await mount(page())
    await click($('remote-machine'))
    expect($('machines-bar-accounts-toggle')?.getAttribute('aria-expanded')).toBe('false')
    expect(rows()).toHaveLength(0)
  })

  it('each row: the harness\'s mark, the name, D54\'s word where it is not plain Signed in', async () => {
    install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ, CODEX_READ] } })
    await mount(page())
    await openAccounts()
    expect(rows().map((r) => [visible(r.querySelector('[data-testid="machines-bar-accounts-name"]')), visible(r.querySelector('[data-testid="machines-bar-accounts-role"]'))])).toEqual([
      ['Work', ''], ['Spare', 'Machine\'s own'], ['Shared', 'Other account'], ['Codex work', ''],
    ])
    expect(rows().map((r) => r.querySelector('[data-provider]')?.getAttribute('data-provider'))).toEqual(['claude', 'claude', 'claude', 'codex'])
  })

  it('the Signed in hover is on a signed-in row, and not on the Other account row, which the count still includes', async () => {
    install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ] } })
    await mount(page())
    await openAccounts()
    const end = (key: string) => row(key)?.querySelector('[data-testid="machines-bar-accounts-end"]')
    expect(end('claude:p1')?.getAttribute('title')).toBe('Signed in')
    expect(end('claude:p2')?.getAttribute('title')).toBe('Signed in')
    // Shared (p3) draws Other account: a sign-in sits in its folder, as someone else.
    expect(visible(row('claude:p3')?.querySelector('[data-testid="machines-bar-accounts-role"]'))).toBe('Other account')
    expect(end('claude:p3')).not.toBeNull()
    expect(end('claude:p3')?.hasAttribute('title')).toBe(false)
    expect(visible($('machines-bar-accounts-count'))).toBe('3 signed in')
  })

  it('a session on an account there puts it in the list, with its count, even when it is not signed in there', async () => {
    useSessionStore.setState({ sessions: [sshTab({ profileId: 'p4' }) as never], activeSessionId: null })
    install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ] } })
    await mount(page())
    await openAccounts()
    expect(visible(row('claude:p4')?.querySelector('[data-testid="machines-bar-accounts-in-use"]'))).toBe('1')
    expect(visible($('remote-machine-sessions-pill'))).toBe('1 session')
    // Listed for its session, and not signed in there: the bar does not count it as signed in (p1, p2 and p3 are).
    expect(rows()).toHaveLength(4)
    expect(visible($('machines-bar-accounts-count'))).toBe('3 signed in')
  })

  it('a machine whose accounts were never read lists none, and its card shows no count', async () => {
    install({ remote: remoteState([ONE]) })
    await mount(page())
    expect($('remote-machine-accounts')).toBeNull()
  })
})

describe('Sign out of an account there', () => {
  it('signs it out there and toasts Signed out; no Sign in and no Adopt on this page', async () => {
    const f = install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ] } })
    await mount(page())
    await openAccounts()
    await click(menuOf('claude:p1'))
    expect($('machines-bar-accounts-row-menu-sign-in')).toBeNull()
    expect($('machines-bar-accounts-row-menu-adopt')).toBeNull()
    // Whose: the menu's name (the one menu part names a menu, not each item).
    expect($('machines-bar-accounts-row-menu-menu')?.getAttribute('aria-label')).toBe('Work: Actions')
    expect($('machines-bar-accounts-row-menu-sign-out')?.textContent).toBe('Sign out')
    await click($('machines-bar-accounts-row-menu-sign-out'))
    expect(f.remote.accountSignOut).toHaveBeenCalledWith({ did: ONE.did, profileId: 'p1' })
    expect(toastText()).toBe('Signed out')
  })

  it('the machine\'s own sign-in asks first, Keep it focused; confirming says so to main', async () => {
    const f = install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ] } })
    await mount(page())
    await openAccounts()
    await click(await pick(menuOf('claude:p2'), 'sign-out'))
    expect(f.remote.accountSignOut).not.toHaveBeenCalled()
    expect(visible($('machines-bar-accounts-question-text'))).toBe('Sign out Spare?')
    expect(document.activeElement).toBe($('machines-bar-accounts-question-keep'))
    await click($('machines-bar-accounts-question-confirm'))
    expect(f.remote.accountSignOut).toHaveBeenCalledWith({ did: ONE.did, profileId: 'p2', confirmMachineOwn: true })
  })

  it('main finding it is the machine\'s own sign-in asks then, and nothing is said until it is answered', async () => {
    const f = install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ] } })
    f.remote.accountSignOut.mockImplementationOnce(async () => ({ ok: false, message: '', needsConfirm: 'machine-own' }))
    await mount(page())
    await openAccounts()
    await click(await pick(menuOf('claude:p3'), 'sign-out'))
    expect(toastText()).toBe('')
    expect(visible($('machines-bar-accounts-question-text'))).toBe('Sign out Shared?')
    await click($('machines-bar-accounts-question-keep'))
    expect($('machines-bar-accounts-question')).toBeNull()
    expect(f.remote.accountSignOut).toHaveBeenCalledTimes(1)
  })

  it('held back while a session runs on it there, saying in use', async () => {
    useSessionStore.setState({ sessions: [sshTab() as never], activeSessionId: null })
    const f = install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ] } })
    await mount(page())
    await openAccounts()
    const item = await pick(menuOf('claude:p1'), 'sign-out')
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(visible($('machines-bar-accounts-row-menu-sign-out-why'))).toBe('In use')
    await click(item)
    expect(f.remote.accountSignOut).not.toHaveBeenCalled()
  })

  it('a Codex account is signed out by its own id; a sign-out refused toasts its reason', async () => {
    const f = install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ, CODEX_READ] } })
    f.remote.accountSignOut.mockImplementationOnce(async () => ({ ok: false, message: 'refused there' }))
    await mount(page())
    await openAccounts()
    await click(await pick(menuOf(`codex:${WORK}`), 'sign-out'))
    expect(f.remote.accountSignOut).toHaveBeenCalledWith({ did: ONE.did, profileId: WORK })
    expect(toastText()).toBe('refused there')
    expect($('machines-toast')?.querySelector('[data-ok]')?.getAttribute('data-ok')).toBe('false')
  })
})

describe('Open in Accounts', () => {
  it('opens the Accounts page on that account; the fold\'s menu opens the page', async () => {
    install({ remote: remoteState([ONE]), accounts: { machines: [CLAUDE_READ, CODEX_READ] } })
    const seen: unknown[] = []
    const on = (e: Event) => seen.push((e as CustomEvent).detail)
    window.addEventListener('app:openAccounts', on)
    await mount(page())
    await openAccounts()
    await click(await pick(menuOf(`codex:${WORK}`), 'open-in-accounts'))
    await click(await pick($('machines-bar-accounts-menu'), 'open-accounts'))
    window.removeEventListener('app:openAccounts', on)
    expect(seen).toEqual([{ providerId: 'codex', accountId: WORK }, null])
  })
})
