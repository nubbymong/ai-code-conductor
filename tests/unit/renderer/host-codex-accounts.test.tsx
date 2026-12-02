// @vitest-environment jsdom
//
// 2.1.3-beta.25 plan phase 4 (aicc_planning#482): Codex accounts sign in on a
// machine, as Claude Code's have since 2.1.3-beta.20, on the renderer's side:
// - which provider's accounts are registry accounts is its descriptor's word
//   (Codex's), and a Codex tab names its account by providerAccountId, on its
//   spawn and on a sign-in tab;
// - the store keeps each provider's read of each machine apart;
// - a machine's card lists the Codex accounts after Claude Code's: Sign in
//   opens Codex's own sign-in there, Sign out runs its own, and Sign out is
//   never offered while a tab on that account runs there;
// - Switch Account on a Codex tab through the helper switches its
//   providerAccountId, or opens the notice for an account not signed in there;
// - a Codex account's card on the Account usage page shows its On machines lines.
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
const { default: RemoteMachinesSection } = await import('../../../src/renderer/components/RemoteMachinesSection')
const { CodexAccountCard } = await import('../../../src/renderer/components/AccountUsagePanel')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { hostAccountsOf, resetHostAccountsStore, useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { hostSignInWords, registryHostAccounts, registryHostProviders, remoteSpawnAccount, sessionHostAccountId, signsInByRegistry } = await import('../../../src/renderer/utils/hostProviderAccounts')
const { openHostSignInTab } = await import('../../../src/renderer/utils/hostSignIn')
const { switchHelperTabAccount } = await import('../../../src/renderer/utils/helperSwitch')
const { DEFAULT_HOST_SIGN_IN_WORDS, cardMachineLine } = await import('../../../src/renderer/utils/hostAccounts')
const { default: HostSignInNotice } = await import('../../../src/renderer/components/HostSignInNotice')
const { switchAccountItems } = await import('../../../src/renderer/utils/switchAccountItems')

composeRendererProviders()

const DID = 'd'.repeat(32)
const ROCKY = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: Date.now(), ok: true }, helperVersion: '0.1.0', kind: 'rocky' as const, os: 'Rocky Linux 9.5', arch: 'x86-64', reachable: true, inUse: 0 }
const STATE: RemoteMachinesState = { available: true, switchOn: true, bundled: { ok: true, version: '0.1.0', files: [] }, machines: [ROCKY], candidates: [] }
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
  ;(window as any).electronAPI = { machines: { remote } }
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
const rows = () => [...container.querySelectorAll('[data-testid="remote-account-row"]')] as HTMLElement[]
const row = (who: string) => rows().find((r) => r.dataset.who === who) ?? null

const codexTab = (over: Record<string, unknown> = {}) => ({
  id: 'tab-1', label: 'Codex on Rocky', workingDirectory: '', model: '', color: '#fff', status: 'idle', createdAt: 1,
  sessionType: 'ssh', provider: 'codex', providerAccountId: WORK, codexOptions: { permissionsPreset: 'standard' },
  sshConfig: { ...SSH, detachable: false }, ...over,
})

beforeEach(() => {
  resetHostAccountsStore()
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

describe('a machine\'s card lists the Codex accounts after Claude Code\'s', () => {
  async function openFold() {
    const fold = container.querySelector('[data-testid="remote-machine-accounts"]') as HTMLDetailsElement
    expect(fold, 'the accounts fold').toBeTruthy()
    fold.open = true
    await settle()
  }

  it('each with its own mark and state; Sign in opens Codex\'s own sign-in there; Sign out runs its own', async () => {
    install()
    await mount(<RemoteMachinesSection active />)
    await openFold()
    expect(rows().map((r) => [r.dataset.who, r.dataset.provider])).toEqual([['Claude work', 'claude'], ['Work', 'codex'], ['Spare', 'codex']])
    const signIn = row('Spare')?.querySelector('[data-testid="remote-account-signin"]') as HTMLButtonElement
    await act(async () => { signIn.click() })
    await settle()
    expect(useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)).toMatchObject({ provider: 'codex', providerAccountId: SPARE })
    const signOut = row('Work')?.querySelector('[data-testid="remote-account-signout"]') as HTMLButtonElement
    expect(signOut.disabled).toBe(false)
    await act(async () => { signOut.click() })
    await settle()
    expect(remote.accountSignOut).toHaveBeenCalledWith({ did: DID, profileId: WORK })
  })

  it('Sign out is never offered while a Codex tab on that account runs there', async () => {
    install()
    useSessionStore.setState({ sessions: [codexTab() as never], activeSessionId: null })
    await mount(<RemoteMachinesSection active />)
    await openFold()
    const signOut = row('Work')?.querySelector('[data-testid="remote-account-signout"]') as HTMLButtonElement
    expect(signOut.disabled).toBe(true)
    expect(signOut.title).toBe('A tab runs on this account here')
    // A tab on another Codex account there does not stop it.
    useSessionStore.setState({ sessions: [codexTab({ providerAccountId: SPARE }) as never], activeSessionId: null })
    await settle()
    expect((row('Work')?.querySelector('[data-testid="remote-account-signout"]') as HTMLButtonElement).disabled).toBe(false)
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

describe('a Codex account\'s card on the Account usage page', () => {
  it('shows its On machines lines, with Sign in on a machine it is not signed in on', async () => {
    const onSignIn = vi.fn()
    const account = SNAPSHOT.accounts[1]
    await mount(
      <CodexAccountCard
        account={account}
        name="Spare"
        method="ChatGPT sign-in"
        colour={null}
        now={Date.now()}
        onSignInAgain={() => {}}
        machines={{ lines: [{ machine: { did: DID, name: ROCKY.name, target: ROCKY.target, label: 'Rocky' }, line: cardMachineLine(CODEX_READ.accounts[1], 'Rocky') }], onSignIn }}
      />,
    )
    const lines = container.querySelector('[data-testid="account-usage-machines"]')
    expect(lines?.textContent).toContain('On machines')
    const rocky = [...container.querySelectorAll('[data-testid="account-usage-machine"]')].find((r) => (r as HTMLElement).dataset.machine === 'Rocky') as HTMLElement
    expect(rocky.textContent).toContain('Not signed in')
    await act(async () => { (rocky.querySelector('[data-testid="account-usage-machine-signin"]') as HTMLButtonElement).click() })
    expect(onSignIn).toHaveBeenCalledWith(expect.objectContaining({ did: DID }))
  })
})

describe('the Switch Account list of a Codex tab through the helper', () => {
  it('marks each Codex account with its sign-in on that machine, leaves out the own sign-in of this computer, and asks nothing of a launch here', () => {
    const items = switchAccountItems({ provider: 'codex', providerAccountId: WORK }, { profiles: [], aliases: undefined, snapshot: SNAPSHOT } as never, { machineName: 'Rocky', accounts: CODEX_READ })
    expect(items.map((i) => [i.value, i.active, i.machine?.text])).toEqual([[WORK, true, 'signed in on Rocky'], [SPARE, false, 'not signed in on Rocky']])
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

  it('the Machines card: Sign in on a Codex row names Codex\'s device sign-in', async () => {
    install()
    await mount(<RemoteMachinesSection active />)
    const fold = container.querySelector('[data-testid="remote-machine-accounts"]') as HTMLDetailsElement
    fold.open = true
    await settle()
    const signIn = row('Spare')?.querySelector('[data-testid="remote-account-signin"]') as HTMLButtonElement
    expect(signIn.title).toBe(CODEX_SIGN_IN_TITLE)
    expect(signIn.title).not.toMatch(/Claude/)
  })

  it('a Codex card\'s On machines line: Sign in names Codex\'s device sign-in', async () => {
    await mount(
      <CodexAccountCard
        account={SNAPSHOT.accounts[1]}
        name="Spare"
        method="ChatGPT sign-in"
        colour={null}
        now={Date.now()}
        onSignInAgain={() => {}}
        machines={{ lines: [{ machine: { did: DID, name: ROCKY.name, target: ROCKY.target, label: 'Rocky' }, line: cardMachineLine(CODEX_READ.accounts[1], 'Rocky') }], onSignIn: vi.fn(), words: hostSignInWords('codex') }}
      />,
    )
    expect((container.querySelector('[data-testid="account-usage-machine-signin"]') as HTMLButtonElement).title).toBe(CODEX_SIGN_IN_TITLE)
  })

  it('the not-signed-in notice of a Codex session: Codex\'s device sign-in and its code, no Remote Control', async () => {
    useHostAccountsStore.setState({ machines: [ROCKY as never] })
    useHostAccountsStore.getState().setAccounts({ machines: [CLAUDE_READ, CODEX_READ] })
    const tab = codexTab()
    useSessionStore.setState({ sessions: [tab as never], activeSessionId: null })
    await mount(<HostSignInNotice />)
    await act(async () => { switchHelperTabAccount(tab as never, SPARE, vi.fn(() => true)) })
    await settle()
    const hint = document.querySelector('[data-testid="host-signin-hint"]')?.textContent ?? ''
    expect(hint).toMatch(/^Runs Codex's own device sign-in in a session on Rocky[^:]*: approve its code in a browser\. It stays signed in there\. The session moves to it once it is signed in\.$/)
    expect(hint).not.toMatch(/Remote Control|Claude/)
  })

  it('Remove on a machine that does not answer: each provider\'s accounts left there, with where to end each', async () => {
    install()
    remote.remove = vi.fn(async () => ({ ok: false, notAnswering: true, message: 'rocky.lan could not be reached: it did not answer.' }))
    await mount(<RemoteMachinesSection active />)
    const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement
    await act(async () => { button('Remove').click() })
    await settle()
    await act(async () => { button('Sign out and remove').click() })
    await settle()
    expect(container.querySelector('[data-testid="remote-remove-not-answering"]')?.textContent).toContain(
      'did not answer, so nothing can be signed out there now. Claude work stays signed in on Rocky (dev@rocky.lan:22) until you sign it out there, or end that sign-in in your Claude account settings on claude.ai. Work stays signed in on Rocky (dev@rocky.lan:22) until you sign it out there, or end that sign-in in your ChatGPT account settings on chatgpt.com. The app forgets',
    )
  })
})
