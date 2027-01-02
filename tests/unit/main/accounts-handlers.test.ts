// 2.1.3-beta.31, lane L1 (plan section 3.1;
// #320 A13): the Accounts dashboard's three channels answer the app's own
// window only, take ids, a mark and a calendar day and nothing else, and
// route a throwaway write to its account's store.
//
// Host-safe: every store behind the channels is stood in for; nothing is
// written, started or opened.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, fn: (...args: unknown[]) => unknown) => { handlers.set(ch, fn) } } }))
const trust = vi.hoisted(() => ({ ok: true }))
vi.mock('../../../src/main/ipc/trusted-sender', () => ({ appWindowSender: () => () => trust.ok }))

const stores = vi.hoisted(() => ({
  profile: vi.fn((_id: string, _mark: unknown): boolean => true),
  registry: vi.fn((_id: string, _mark: unknown): { ok: true } | { ok: false; error: string } => ({ ok: true })),
  entries: [] as unknown[],
  listings: [] as unknown[],
  status: vi.fn(async (): Promise<unknown> => ({ helper: { state: 'ready' }, sessions: [] })),
  configEntries: [] as unknown[],
  forgets: [] as unknown[][],
  hooks: [] as Array<(list: unknown[]) => void>,
  refresh: vi.fn(async (_req: unknown): Promise<unknown> => ({ ok: true, outcome: 'read' })),
}))
vi.mock('../../../src/main/usage/account-usage', () => ({ readUsageOnAsk: (req: unknown) => stores.refresh(req) }))
vi.mock('../../../src/main/account-profiles', () => {
  class ProfilesUnreadableError extends Error {}
  return { ProfilesUnreadableError, PROFILES_UNREADABLE: 'The accounts list could not be read.', setProfileThrowaway: (id: string, mark: unknown) => stores.profile(id, mark) }
})
vi.mock('../../../src/main/provider-accounts', () => ({ setRegistryThrowaway: (id: string, mark: unknown) => stores.registry(id, mark) }))
vi.mock('../../../src/main/usage/usage-history', () => ({ usageHistory: () => ({ answer: () => [{ source: 'profile', id: 'profile-a1', days: [], weekly: [] }] }) }))
vi.mock('../../../src/main/session-accounts', () => ({
  sessionAccountEntries: () => stores.entries,
  noteThisComputerListing: (s: unknown) => { stores.listings.push(s) },
}))
// 2.1.3-beta.37: the config accounts record (its own suite: config-accounts.test.ts).
vi.mock('../../../src/main/config-accounts', () => ({
  configAccountEntries: () => stores.configEntries,
  forgetConfigAccounts: (...a: unknown[]) => { stores.forgets.push(a) },
  onConfigAccountsChanged: (cb: (list: unknown[]) => void) => { stores.hooks.push(cb); return () => { stores.hooks = stores.hooks.filter((h) => h !== cb) } },
}))
vi.mock('../../../src/main/ipc/machines-handlers', () => ({
  MACHINES_STATUS_TIMEOUT_MS: 1000,
  getMachinesSource: () => ({ status: stores.status }),
  answer: async (_l: string, _ms: number, call: () => Promise<unknown>, onFail: () => unknown) => { try { return await call() } catch { return onFail() } },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

import { registerAccountsHandlers, throwawayRequestOf, setThrowaway, listThisComputerForRecord, forgetConfigAccountRequestOf, THROWAWAY_INVALID } from '../../../src/main/ipc/accounts-handlers'
import { IPC } from '../../../src/shared/ipc-channels'

const PROFILE = 'profile-a1'
const ACCT = 'acct-0123456789abcdef'

beforeEach(() => {
  handlers.clear()
  trust.ok = true
  stores.profile.mockClear()
  stores.registry.mockClear()
  stores.refresh.mockClear()
  stores.entries = []
  stores.listings = []
  stores.configEntries = []
  stores.forgets = []
  registerAccountsHandlers(() => null)
})

describe('the request a throwaway write takes', () => {
  it('names a store, an id of that store, a mark and a day only with the mark', () => {
    expect(throwawayRequestOf({ source: 'profile', id: PROFILE, throwaway: true, throwawayUntil: '2026-12-09' })).toEqual({ source: 'profile', id: PROFILE, mark: { throwaway: true, throwawayUntil: '2026-12-09' } })
    expect(throwawayRequestOf({ source: 'registry', id: ACCT, throwaway: false })).toEqual({ source: 'registry', id: ACCT, mark: { throwaway: false } })
  })

  it.each([
    ['no request', undefined],
    ['a list', []],
    ['another store', { source: 'disk', id: PROFILE, throwaway: true }],
    ['a registry id for a profile', { source: 'profile', id: ACCT.toUpperCase(), throwaway: true }],
    ['a profile id for the registry', { source: 'registry', id: PROFILE, throwaway: true }],
    ['a path for an id', { source: 'profile', id: '../profiles', throwaway: true }],
    ['a mark that is not true or false', { source: 'profile', id: PROFILE, throwaway: 'yes' }],
    ['a day without the mark', { source: 'profile', id: PROFILE, throwaway: false, throwawayUntil: '2026-12-09' }],
    ['a day no calendar has', { source: 'profile', id: PROFILE, throwaway: true, throwawayUntil: '2026-02-30' }],
    ['a day in another shape', { source: 'profile', id: PROFILE, throwaway: true, throwawayUntil: '9 Dec 2026' }],
    ['a key it does not take', { source: 'profile', id: PROFILE, throwaway: true, token: 'x' }],
  ])('refuses %s, writing nothing', async (_what, req) => {
    expect(throwawayRequestOf(req)).toBeNull()
    expect(await setThrowaway(req)).toEqual({ ok: false, error: THROWAWAY_INVALID })
    expect(stores.profile).not.toHaveBeenCalled()
    expect(stores.registry).not.toHaveBeenCalled()
  })
})

describe('the three channels', () => {
  it('answer only the app window', async () => {
    trust.ok = false
    for (const ch of [IPC.ACCOUNTS_USAGE_HISTORY, IPC.ACCOUNTS_SET_THROWAWAY, IPC.ACCOUNTS_SESSIONS, IPC.ACCOUNTS_USAGE_REFRESH]) {
      expect(await handlers.get(ch)!({}, { source: 'profile', id: PROFILE, throwaway: true })).toMatchObject({ ok: false, code: 'untrusted-sender' })
    }
    expect(stores.profile).not.toHaveBeenCalled()
    expect(stores.refresh).not.toHaveBeenCalled()
  })

  it('Refresh hands its request, as sent, to the one function that decides it', async () => {
    const req = { source: 'profile', id: PROFILE }
    expect(await handlers.get(IPC.ACCOUNTS_USAGE_REFRESH)!({}, req)).toEqual({ ok: true, outcome: 'read' })
    expect(stores.refresh).toHaveBeenCalledWith(req)
  })

  it('route a throwaway write to its store', async () => {
    const set = handlers.get(IPC.ACCOUNTS_SET_THROWAWAY)!
    expect(await set({}, { source: 'profile', id: PROFILE, throwaway: true, throwawayUntil: '2026-12-09' })).toEqual({ ok: true })
    expect(stores.profile).toHaveBeenCalledWith(PROFILE, { throwaway: true, throwawayUntil: '2026-12-09' })
    expect(await set({}, { source: 'registry', id: ACCT, throwaway: false })).toEqual({ ok: true })
    expect(stores.registry).toHaveBeenCalledWith(ACCT, { throwaway: false })
    stores.profile.mockReturnValueOnce(false)
    expect(await set({}, { source: 'profile', id: PROFILE, throwaway: false })).toMatchObject({ ok: false })
  })

  it('answer a store that throws with a sentence, never a rejection (either store)', async () => {
    const set = handlers.get(IPC.ACCOUNTS_SET_THROWAWAY)!
    const generic = { ok: false, error: 'The change could not be saved. Try again.' }
    stores.registry.mockImplementationOnce(() => { throw new Error('disk said no, with a secret in it') })
    expect(await set({}, { source: 'registry', id: ACCT, throwaway: true })).toEqual(generic)
    stores.profile.mockImplementationOnce(() => { throw new Error('disk said no, with a secret in it') })
    expect(await set({}, { source: 'profile', id: PROFILE, throwaway: true })).toEqual(generic)
    // The accounts list that could not be read says so, in its own words.
    const { ProfilesUnreadableError } = await import('../../../src/main/account-profiles')
    stores.profile.mockImplementationOnce(() => { throw new ProfilesUnreadableError('unreadable') })
    expect(await set({}, { source: 'profile', id: PROFILE, throwaway: true })).toEqual({ ok: false, error: 'The accounts list could not be read.' })
  })

  it('answer the usage history, and the record with a listing of This computer after it', async () => {
    expect(await handlers.get(IPC.ACCOUNTS_USAGE_HISTORY)!({})).toEqual([{ source: 'profile', id: 'profile-a1', days: [], weekly: [] }])
    stores.entries = [{ sessionId: 't1' }]
    expect(await handlers.get(IPC.ACCOUNTS_SESSIONS)!({})).toEqual([{ sessionId: 't1' }])
    await listThisComputerForRecord()
    expect(stores.listings).toEqual([{ helper: { state: 'ready' }, sessions: [] }])
  })

  it('the page\'s re-read of the record asks quietly: no listing of This computer is begun', async () => {
    const before = stores.status.mock.calls.length
    for (let i = 0; i < 10; i++) expect(await handlers.get(IPC.ACCOUNTS_SESSIONS)!({}, true)).toEqual(stores.entries)
    expect(stores.status.mock.calls.length).toBe(before)
  })

  it('a listing that throws is passed on as none, which removes nothing', async () => {
    stores.status.mockRejectedValueOnce(new Error('no answer'))
    await listThisComputerForRecord()
    expect(stores.listings).toEqual([null])
  })
})

describe('2.1.3-beta.37: the config accounts record\'s two channels and its push', () => {
  const CFG = 'cfgA1'

  it('answer only the app window, and a refused sender forgets nothing', async () => {
    trust.ok = false
    expect(await handlers.get(IPC.ACCOUNTS_CONFIG_ACCOUNTS)!({})).toMatchObject({ ok: false, code: 'untrusted-sender' })
    expect(await handlers.get(IPC.ACCOUNTS_CONFIG_ACCOUNT_FORGET)!({}, { configId: CFG })).toMatchObject({ ok: false, code: 'untrusted-sender' })
    expect(stores.forgets).toEqual([])
  })

  it('the list answers the record as it is', async () => {
    stores.configEntries = [{ configId: CFG, providerId: 'claude', accountId: PROFILE }]
    expect(await handlers.get(IPC.ACCOUNTS_CONFIG_ACCOUNTS)!({})).toEqual([{ configId: CFG, providerId: 'claude', accountId: PROFILE }])
  })

  it('the forget lets a config go, for one provider or for every one', async () => {
    const forget = handlers.get(IPC.ACCOUNTS_CONFIG_ACCOUNT_FORGET)!
    expect(await forget({}, { configId: CFG })).toBe(true)
    expect(await forget({}, { configId: CFG, providerId: 'claude' })).toBe(true)
    expect(stores.forgets).toEqual([[CFG, undefined, undefined], [CFG, 'claude', undefined]])
  })

  it('the forget passes on the this-computer mark, which leaves the machines\' entries', async () => {
    const forget = handlers.get(IPC.ACCOUNTS_CONFIG_ACCOUNT_FORGET)!
    expect(await forget({}, { configId: CFG, providerId: 'claude', thisComputer: true })).toBe(true)
    expect(stores.forgets).toEqual([[CFG, 'claude', true]])
  })

  it.each([
    ['no request', undefined],
    ['a list', [CFG]],
    ['a config id with a path in it', { configId: '../x' }],
    ['a config id past 64', { configId: 'a'.repeat(65) }],
    ['a config id that is not a string', { configId: 7 }],
    ['a provider it does not know', { configId: CFG, providerId: 'other' }],
    ['a key it does not take', { configId: CFG, accountId: PROFILE }],
    ['a this-computer mark that is not true', { configId: CFG, thisComputer: false }],
    ['a this-computer mark that is a word', { configId: CFG, thisComputer: 'yes' }],
  ])('the forget refuses %s, letting nothing go', async (_what, req) => {
    expect(forgetConfigAccountRequestOf(req)).toBeNull()
    expect(await handlers.get(IPC.ACCOUNTS_CONFIG_ACCOUNT_FORGET)!({}, req)).toBe(false)
    expect(stores.forgets).toEqual([])
  })

  it('the push sends the list to the window on a change, once however often the handlers are registered', () => {
    const sent: Array<[string, unknown]> = []
    let destroyed = false
    const win = { isDestroyed: () => destroyed, webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } } }
    stores.hooks = []
    registerAccountsHandlers(() => win as never)
    registerAccountsHandlers(() => win as never)
    expect(stores.hooks).toHaveLength(1)
    const list = [{ configId: CFG, providerId: 'claude', accountId: PROFILE }]
    stores.hooks[0](list)
    expect(sent).toEqual([[IPC.ACCOUNTS_CONFIG_ACCOUNTS_CHANGED, list]])
    destroyed = true
    stores.hooks[0](list)
    expect(sent).toHaveLength(1)
    stores.hooks = []
    registerAccountsHandlers(() => null)
    expect(() => stores.hooks[0](list)).not.toThrow()
  })
})
