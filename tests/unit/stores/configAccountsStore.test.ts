// 2.1.3-beta.37 (crash recovery, phase 2): the renderer's copy of main's
// config accounts record (stores/configAccountsStore.ts), and the read a
// fresh start makes of it (utils/configAccount.ts lastAccountFor).
//
//  - hydrate subscribes before it fetches, once per renderer; a push that
//    lands while the fetch is in flight is never rolled back by its answer.
//  - Only well-formed entries are kept; a preload without the members (an
//    older build) answers as no record.
//  - forgetConfigAccount drops the config's entries here at once and asks
//    main; a push main sent before it took the forget does not bring them
//    back; it never throws.
//  - A record that names a machine asks for the added machines once, so a
//    fresh start of a config there finds its place after Don't open too.
//  - lastAccountFor: the entry for the config at its place (This computer,
//    or the added machine its target is) and its provider, while that
//    account can start a session there now.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { ConfigAccountEntry } from '../../../src/shared/account-types'
import type { AccountsSnapshot } from '../../../src/shared/providers/accounts-view'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import {
  useConfigAccountsStore, forgetConfigAccount, lastAccountFieldsNow, _resetConfigAccountsStoreForTest,
} from '../../../src/renderer/stores/configAccountsStore'
import { lastAccountFor, lastAccountFields, configMachineId, type ConfigAccountContext } from '../../../src/renderer/utils/configAccount'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { composeRendererProviders } from '../../../src/renderer/providers'

const [PROFILES, REGISTRY] = PROVIDER_IDS
const DID = '0123456789abcdef0123456789abcdef'
const ACCT_A = 'acct-0123456789abcdef'
const ACCT_B = 'acct-fedcba9876543210'
const entry = (over: Partial<ConfigAccountEntry> = {}): ConfigAccountEntry => ({ configId: 'cfgX', providerId: PROFILES, accountId: 'profile-b', ...over })

const api = window.electronAPI as unknown as Record<string, unknown>
const before = api.accounts
const machinesBefore = api.machines
let pushTo: ((list: ConfigAccountEntry[]) => void) | null
afterEach(() => { api.accounts = before; api.machines = machinesBefore })
beforeEach(() => {
  _resetConfigAccountsStoreForTest()
  pushTo = null
})
composeRendererProviders()
/** The switch (Settings: remote sessions through the session helper). */

function bridge(over: Record<string, unknown> = {}): Record<string, ReturnType<typeof vi.fn>> {
  const b = {
    configAccounts: vi.fn(async () => [entry()]),
    forgetConfigAccount: vi.fn(async () => true),
    onConfigAccountsChanged: vi.fn((cb: (l: ConfigAccountEntry[]) => void) => { pushTo = cb; return () => {} }),
    ...over,
  }
  api.accounts = { ...(before as object), ...b }
  return b as never
}

describe('hydrate', () => {
  it('subscribes once, before it fetches, and keeps the answer', async () => {
    const order: string[] = []
    const b = bridge({
      onConfigAccountsChanged: vi.fn((cb) => { order.push('subscribe'); pushTo = cb; return () => {} }),
      configAccounts: vi.fn(async () => { order.push('fetch'); return [entry()] }),
    })
    await useConfigAccountsStore.getState().hydrate()
    await useConfigAccountsStore.getState().hydrate()
    expect(order.slice(0, 2)).toEqual(['subscribe', 'fetch'])
    expect(b.onConfigAccountsChanged).toHaveBeenCalledTimes(1)
    expect(useConfigAccountsStore.getState()).toMatchObject({ entries: [entry()], loaded: true })
  })

  it('a push that lands during the fetch is not rolled back by its answer', async () => {
    let answer: (v: ConfigAccountEntry[]) => void = () => {}
    bridge({ configAccounts: vi.fn(() => new Promise((r) => { answer = r })) })
    const done = useConfigAccountsStore.getState().hydrate()
    pushTo!([entry({ accountId: 'profile-a' })])
    answer([entry({ accountId: 'profile-old' })])
    await done
    expect(useConfigAccountsStore.getState().entries).toEqual([entry({ accountId: 'profile-a' })])
  })

  it('keeps only well-formed entries', async () => {
    bridge({ configAccounts: vi.fn(async () => [entry(), { configId: 1 }, null, 'x', entry({ machineId: 7 as never })]) })
    await useConfigAccountsStore.getState().hydrate()
    expect(useConfigAccountsStore.getState().entries).toEqual([entry()])
  })

  it('a preload without the members, or a failed fetch, is no record', async () => {
    api.accounts = { sessions: async () => [] }
    await useConfigAccountsStore.getState().hydrate()
    expect(useConfigAccountsStore.getState()).toMatchObject({ entries: [], loaded: true })
    _resetConfigAccountsStoreForTest()
    bridge({ configAccounts: vi.fn(async () => { throw new Error('gone') }) })
    await expect(useConfigAccountsStore.getState().hydrate()).resolves.toBeUndefined()
    expect(useConfigAccountsStore.getState()).toMatchObject({ entries: [], loaded: true })
  })
})

describe('forgetConfigAccount', () => {
  it('drops the config\'s entries here at once (one provider, or every one) and asks main', async () => {
    const b = bridge()
    useConfigAccountsStore.getState().receive([entry(), entry({ providerId: REGISTRY, accountId: ACCT_A }), entry({ configId: 'cfgY' })])
    expect(await forgetConfigAccount('cfgX', REGISTRY)).toBe(true)
    expect(b.forgetConfigAccount).toHaveBeenCalledWith({ configId: 'cfgX', providerId: REGISTRY })
    expect(useConfigAccountsStore.getState().entries).toEqual([entry(), entry({ configId: 'cfgY' })])
    expect(await forgetConfigAccount('cfgX')).toBe(true)
    expect(b.forgetConfigAccount).toHaveBeenLastCalledWith({ configId: 'cfgX' })
    expect(useConfigAccountsStore.getState().entries).toEqual([entry({ configId: 'cfgY' })])
  })

  it('this computer only: the mark goes to main, and a machine\'s entry stays here, at once and on a push', async () => {
    let answer: (v: boolean) => void = () => {}
    const b = bridge({ forgetConfigAccount: vi.fn(() => new Promise<boolean>((r) => { answer = r })) })
    await useConfigAccountsStore.getState().hydrate()
    const here = entry()
    const there = entry({ machineId: DID })
    pushTo!([here, there])
    const forgot = forgetConfigAccount('cfgX', PROFILES, true)
    expect(b.forgetConfigAccount).toHaveBeenCalledWith({ configId: 'cfgX', providerId: PROFILES, thisComputer: true })
    expect(useConfigAccountsStore.getState().entries).toEqual([there])
    pushTo!([here, there])
    expect(useConfigAccountsStore.getState().entries).toEqual([there])
    answer(true)
    await forgot
  })

  // Review round 1, NIT 2: a push main sent before it took the forget (from
  // a launch, say) must not bring the dropped entry back; once the forget has
  // answered, main's pushes are taken whole again.
  it('a push sent before main took the forget does not bring the entry back', async () => {
    let answer: (v: boolean) => void = () => {}
    bridge({ forgetConfigAccount: vi.fn(() => new Promise<boolean>((r) => { answer = r })) })
    await useConfigAccountsStore.getState().hydrate()
    const forgot = forgetConfigAccount('cfgX', PROFILES)
    expect(useConfigAccountsStore.getState().entries).toEqual([])
    pushTo!([entry(), entry({ configId: 'cfgY' })])
    expect(useConfigAccountsStore.getState().entries).toEqual([entry({ configId: 'cfgY' })])
    answer(true)
    await forgot
    pushTo!([entry({ accountId: 'profile-a' })])
    expect(useConfigAccountsStore.getState().entries).toEqual([entry({ accountId: 'profile-a' })])
  })

  it('never throws: no bridge, or one that fails, answers false', async () => {
    api.accounts = undefined
    await expect(forgetConfigAccount('cfgX')).resolves.toBe(false)
    bridge({ forgetConfigAccount: vi.fn(async () => { throw new Error('gone') }) })
    await expect(forgetConfigAccount('cfgX')).resolves.toBe(false)
  })
})

describe('lastAccountFor', () => {
  const profiles = [
    { id: 'primary', isPrimary: true, active: true },
    { id: 'profile-a', active: true },
    { id: 'profile-b', active: true },
    { id: 'profile-parked', active: false },
  ]
  const machines = [{ did: DID, name: 'Rocky', label: 'Rocky', target: 'dev@rocky.lan:22' }]
  const account = (id: string, over: Record<string, unknown> = {}) => ({ id, providerId: REGISTRY, lifecycle: 'active', operationalState: 'ready', external: false, ...over })
  const snapshot = (accounts: unknown[]) => ({ accounts, revision: 1 } as unknown as AccountsSnapshot)
  const ctx = (over: Partial<ConfigAccountContext> = {}): ConfigAccountContext => ({ entries: [], machines, profiles, snapshot: snapshot([account(ACCT_A), account(ACCT_B)]), ...over })
  const local = { id: 'cfgX' }
  const remote = { id: 'cfgX', sessionType: 'ssh' as const, sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } }

  it('the profile the record names for the config, while it is active', () => {
    expect(lastAccountFor(local, ctx({ entries: [entry()] }))).toBe('profile-b')
    expect(lastAccountFor(local, ctx({ entries: [entry({ accountId: 'profile-parked' })] }))).toBeUndefined()
    expect(lastAccountFor(local, ctx({ entries: [entry({ accountId: 'profile-gone' })] }))).toBeUndefined()
    expect(lastAccountFor({ id: 'cfgY' }, ctx({ entries: [entry()] }))).toBeUndefined()
  })

  it('the key holds the config, the place and the provider', () => {
    const entries = [entry(), entry({ machineId: DID, accountId: 'profile-a' }), entry({ providerId: REGISTRY, accountId: ACCT_B })]
    expect(lastAccountFor(local, ctx({ entries }))).toBe('profile-b')
    expect(lastAccountFor(remote, ctx({ entries }))).toBe('profile-a')
    expect(lastAccountFor({ ...local, provider: REGISTRY }, ctx({ entries }))).toBe(ACCT_B)
  })

  it('a registry account while it is active and not blocked; as it is until the list arrives', () => {
    const entries = [entry({ providerId: REGISTRY, accountId: ACCT_A })]
    const cfg = { ...local, provider: REGISTRY }
    expect(lastAccountFor(cfg, ctx({ entries }))).toBe(ACCT_A)
    expect(lastAccountFor(cfg, ctx({ entries, snapshot: snapshot([account(ACCT_A, { lifecycle: 'inactive' })]) }))).toBeUndefined()
    expect(lastAccountFor(cfg, ctx({ entries, snapshot: snapshot([account(ACCT_A, { operationalState: 'blocked' })]) }))).toBeUndefined()
    expect(lastAccountFor(cfg, ctx({ entries, snapshot: snapshot([account(ACCT_A, { lifecycle: 'archived' })]) }))).toBeUndefined()
    expect(lastAccountFor(cfg, ctx({ entries, snapshot: null }))).toBe(ACCT_A)
  })

  it('on a machine: a registry account its lists offer (never this computer\'s own sign-in)', () => {
    const entries = [entry({ providerId: REGISTRY, accountId: ACCT_A, machineId: DID })]
    const cfg = { ...remote, provider: REGISTRY }
    expect(lastAccountFor(cfg, ctx({ entries }))).toBe(ACCT_A)
    expect(lastAccountFor(cfg, ctx({ entries, snapshot: snapshot([account(ACCT_A, { external: true })]) }))).toBeUndefined()
  })

  // 2.1.3-beta.38 fix round (the remote cutover): no switch decides it, so a
  // machine's record is read for every start there (the option that asked,
  // viaHelper, always answered yes, and is gone).
  it('on a machine, its record is read: a start there goes through the session helper', () => {
    const entries = [entry(), entry({ machineId: DID, accountId: 'profile-a' })]
    expect(lastAccountFor(remote, ctx({ entries }))).toBe('profile-a')
    expect(lastAccountFor(local, ctx({ entries }))).toBe('profile-b')
  })

  it('lastAccountFields names it in the field its provider starts on', () => {
    expect(lastAccountFields(local, ctx({ entries: [entry()] }))).toEqual({ profileId: 'profile-b' })
    expect(lastAccountFields({ ...local, provider: REGISTRY }, ctx({ entries: [entry({ providerId: REGISTRY, accountId: ACCT_B })] }))).toEqual({ providerAccountId: ACCT_B })
    expect(lastAccountFields({ id: 'cfgY' }, ctx({ entries: [entry()] }))).toEqual({})
  })

  it('none for a terminal only config, a config with no id, or a computer that is not an added machine', () => {
    const entries = [entry(), entry({ machineId: DID })]
    expect(lastAccountFor({ ...local, shellOnly: true }, ctx({ entries }))).toBeUndefined()
    expect(lastAccountFor({ id: '' }, ctx({ entries }))).toBeUndefined()
    expect(lastAccountFor({ ...remote, sshConfig: { host: 'other.lan', port: 22, username: 'dev' } }, ctx({ entries }))).toBeUndefined()
    expect(configMachineId(remote, machines)).toEqual({ machineId: DID })
    expect(configMachineId(local, machines)).toEqual({})
    expect(configMachineId({ sessionType: 'ssh' }, machines)).toBeNull()
  })
})

describe('lastAccountFieldsNow', () => {
  it('reads the stores as they stand', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-b', name: 'B', accountEmail: '', active: true, createdAt: 1 }] as never })
    useConfigAccountsStore.getState().receive([entry()])
    expect(lastAccountFieldsNow({ id: 'cfgX' })).toEqual({ profileId: 'profile-b' })
    useConfigAccountsStore.getState().dropConfig('cfgX')
    expect(lastAccountFieldsNow({ id: 'cfgX' })).toEqual({})
  })
})

// Review round 1, MAJOR 2: nothing else reads the added machines at start-up
// when no tab runs on one (after Don't open), so a record that names a
// machine asks for them, once; a fresh start of a config there then finds
// its place.
describe('a record that names a machine', () => {
  const view = { did: DID, name: 'Rocky', label: 'Rocky', target: 'dev@rocky.lan:22' }
  const remote = { id: 'cfgX', sessionType: 'ssh' as const, sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } }
  let state: ReturnType<typeof vi.fn>
  beforeEach(() => {
    useHostAccountsStore.setState({ machines: [], loaded: false })
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-a', name: 'A', accountEmail: '', active: true, createdAt: 1 }] as never })
    state = vi.fn(async () => ({ available: true, machines: [view], candidates: [] }))
    api.machines = { remote: { state, accounts: vi.fn(async () => ({ machines: [] })) } }
  })
  afterEach(() => { useHostAccountsStore.setState({ machines: [], loaded: false }) })

  it('asks for the added machines once, and a start there then finds its record', async () => {
    bridge({ configAccounts: vi.fn(async () => [entry({ machineId: DID, accountId: 'profile-a' })]) })
    expect(lastAccountFieldsNow(remote), 'no machines read yet: no place').toEqual({})
    await useConfigAccountsStore.getState().hydrate()
    await vi.waitFor(() => expect(useHostAccountsStore.getState().loaded).toBe(true))
    expect(lastAccountFieldsNow(remote)).toEqual({ profileId: 'profile-a' })
    pushTo!([entry({ machineId: DID, accountId: 'profile-a' })])
    expect(state).toHaveBeenCalledTimes(1)
  })

  it('a record with no machine asks for none', async () => {
    bridge()
    await useConfigAccountsStore.getState().hydrate()
    pushTo!([entry()])
    expect(state).not.toHaveBeenCalled()
  })

  // Review round 1, NIT 3: on the usual SSH path the machine's own sign-in
  // runs the tab, so a machine's record is read only while a start there goes
  // through the session helper. 2.1.3-beta.38 (the remote cutover): every
  // start there does (a NOT-YET shape's is main's route to say), so its
  // switch-off half went with the switch.
  it('is read while a start there goes through the session helper', () => {
    useHostAccountsStore.setState({ machines: [view as never], loaded: true })
    useProviderAccountsStore.setState({ snapshot: null })
    useConfigAccountsStore.getState().receive([
      entry({ machineId: DID, accountId: 'profile-a' }),
      entry({ machineId: DID, providerId: REGISTRY, accountId: ACCT_A }),
      entry({ accountId: 'profile-a' }),
    ])
    expect(lastAccountFieldsNow(remote)).toEqual({ profileId: 'profile-a' })
    expect(lastAccountFieldsNow({ id: 'cfgX' }), 'This computer reads its own as before').toEqual({ profileId: 'profile-a' })
    expect(lastAccountFieldsNow({ ...remote, provider: REGISTRY }), 'a provider through the helper only').toEqual({ providerAccountId: ACCT_A })
  })
})
