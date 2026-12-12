// 2.1.3-beta.37 (crash recovery, phase 2): the renderer's copy of main's
// config accounts record (stores/configAccountsStore.ts), and the read a
// fresh start makes of it (utils/configAccount.ts lastAccountFor).
//
//  - hydrate subscribes before it fetches, once per renderer; a push that
//    lands while the fetch is in flight is never rolled back by its answer.
//  - Only well-formed entries are kept; a preload without the members (an
//    older build) answers as no record.
//  - forgetConfigAccount drops the config's entries here at once and asks
//    main; it never throws.
//  - lastAccountFor: the entry for the config at its place (This computer,
//    or the added machine its target is) and its provider, while that
//    account can start a session there now.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { ConfigAccountEntry } from '../../../src/shared/account-types'
import type { AccountsSnapshot } from '../../../src/shared/providers/accounts-view'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import {
  useConfigAccountsStore, forgetConfigAccount, lastAccountForNow, _resetConfigAccountsStoreForTest,
} from '../../../src/renderer/stores/configAccountsStore'
import { lastAccountFor, lastAccountFields, configMachineId, type ConfigAccountContext } from '../../../src/renderer/utils/configAccount'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'

const [PROFILES, REGISTRY] = PROVIDER_IDS
const DID = '0123456789abcdef0123456789abcdef'
const ACCT_A = 'acct-0123456789abcdef'
const ACCT_B = 'acct-fedcba9876543210'
const entry = (over: Partial<ConfigAccountEntry> = {}): ConfigAccountEntry => ({ configId: 'cfgX', providerId: PROFILES, accountId: 'profile-b', ...over })

const api = window.electronAPI as unknown as Record<string, unknown>
const before = api.accounts
let pushTo: ((list: ConfigAccountEntry[]) => void) | null
afterEach(() => { api.accounts = before })
beforeEach(() => {
  _resetConfigAccountsStoreForTest()
  pushTo = null
})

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

describe('lastAccountForNow', () => {
  it('reads the stores as they stand', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-b', name: 'B', accountEmail: '', active: true, createdAt: 1 }] as never })
    useConfigAccountsStore.getState().receive([entry()])
    expect(lastAccountForNow({ id: 'cfgX' })).toBe('profile-b')
    useConfigAccountsStore.getState().dropConfig('cfgX')
    expect(lastAccountForNow({ id: 'cfgX' })).toBeUndefined()
  })
})
