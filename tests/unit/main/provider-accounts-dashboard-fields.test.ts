// 2.1.3-beta.31, lane L1 (nubbymong/aicc_planning#534; plan section 3.1): an
// account the provider registry manages takes the Accounts dashboard's three
// fields (throwaway, throwawayUntil, nameIsDefault), kept beside the registry
// in account-dashboard.json and carried on each account's view in the
// registry's snapshot; an account finished with no name takes the default
// name; each reading the registry shows is counted into the usage history.
//
// Host-safe: only files in a temp folder of the test's own are written. The
// registry itself is not loaded: the service's own methods are stood in for.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

vi.mock('../../../src/main/config-manager', () => ({
  readConfigChecked: () => ({ value: null, outcome: 'absent' }),
  readConfig: () => null,
}))
vi.mock('../../../src/main/provider-account-registry', () => ({
  accountRegistryLoadSettled: () => false,
  getAccountRegistry: () => null,
  getAccountRegistryResourcesDir: () => null,
  getConsumerLeases: () => ({ subscribe: () => () => {} }),
  initAccountRegistry: vi.fn(),
  reconcileLegacyAccountStore: vi.fn(async () => {}),
  reconcileLegacyAccountStores: vi.fn(async () => {}),
  sameDirectory: () => false,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

import {
  DashboardAccountsService, RegistryDashboardFields, dashboardFieldsOf, setRegistryThrowaway,
  _setAccountsServiceForTest, _setRegistryDashboardFieldsForTest, markRegistryThrowawayExpired,
} from '../../../src/main/provider-accounts'
import { AccountsService } from '../../../src/main/providers/core'
import type { AccountsServiceDeps } from '../../../src/main/providers/core'
import { UsageHistoryStore, _setUsageHistoryForTest } from '../../../src/main/usage/usage-history'
import { PROVIDER_IDS, type AccountsSnapshot } from '../../../src/shared/providers'
import type { UsageBucket } from '../../../src/shared/usage-types'

const [, SECOND] = PROVIDER_IDS
const A1 = 'acct-00000000000000a1'
const A2 = 'acct-00000000000000a2'
const LINKED = 'acct-00000000000000b1'
const IDN1 = 'idn-00000000000000c1'
const IDN2 = 'idn-00000000000000c2'

let dir = ''
let fields: RegistryDashboardFields
let file = ''

/** The registry as the service would show it: two of one provider's accounts
 *  (one named "Provider B 1"), one that mirrors an app profile, and a setup
 *  under way. */
function snapshotOf(): AccountsSnapshot {
  return {
    revision: 1,
    registry: { mode: 'ready' },
    providers: [{ providerId: SECOND, displayName: 'Provider B' }],
    identities: [{ id: IDN1, friendlyName: 'Provider B 1' }, { id: IDN2, friendlyName: 'Home' }],
    accounts: [
      { id: A1, providerId: SECOND, identityId: IDN1, legacyLinked: false },
      { id: LINKED, providerId: SECOND, identityId: IDN2, legacyLinked: true, legacyId: 'profile-home1' },
    ],
    pendingSetups: [{ accountId: A2, providerId: SECOND }],
    groups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
  } as unknown as AccountsSnapshot
}

function service(): DashboardAccountsService {
  const deps = { store: () => null, leases: { subscribe: () => () => {} } } as unknown as AccountsServiceDeps
  return new DashboardAccountsService(deps)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dashboard-fields-'))
  file = join(dir, 'CONFIG', 'account-dashboard.json')
  fields = new RegistryDashboardFields(() => file, () => {})
  _setRegistryDashboardFieldsForTest(fields)
  vi.spyOn(AccountsService.prototype, 'snapshot').mockImplementation(snapshotOf)
})
afterEach(() => {
  vi.restoreAllMocks()
  _setRegistryDashboardFieldsForTest(null)
  _setAccountsServiceForTest(null)
  _setUsageHistoryForTest(null)
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

describe("a registry account's three fields, as they are kept", () => {
  it('take a day only with the throwaway mark, and only a day a calendar has', () => {
    expect(dashboardFieldsOf({ throwaway: true, throwawayUntil: '2026-12-09' })).toEqual({ throwaway: true, throwawayUntil: '2026-12-09' })
    expect(dashboardFieldsOf({ throwaway: true })).toEqual({ throwaway: true })
    expect(dashboardFieldsOf({ throwawayUntil: '2026-12-09' })).toBeNull()
    expect(dashboardFieldsOf({ throwaway: true, throwawayUntil: '2026-02-31' })).toBeNull()
    expect(dashboardFieldsOf({ nameIsDefault: true, token: 'x' })).toEqual({ nameIsDefault: true })
    expect(dashboardFieldsOf({ throwaway: false })).toBeNull()
    // Owner, 12 Dec 2026: the day a throwaway expiry applied for; a day no
    // calendar has is dropped, the rest kept.
    expect(dashboardFieldsOf({ throwaway: true, throwawayUntil: '2026-12-09', throwawayExpiredOn: '2026-12-09' })).toEqual({ throwaway: true, throwawayUntil: '2026-12-09', throwawayExpiredOn: '2026-12-09' })
    expect(dashboardFieldsOf({ throwawayExpiredOn: '2026-12-09' })).toEqual({ throwawayExpiredOn: '2026-12-09' })
    expect(dashboardFieldsOf({ throwaway: true, throwawayExpiredOn: '2026-02-31' })).toEqual({ throwaway: true })
  })

  it('are written to account-dashboard.json, read back by the next start, and an account the registry no longer lists goes', () => {
    expect(fields.update(A1, () => ({ throwaway: true, throwawayUntil: '2026-12-09' }))).toBe(true)
    expect(fields.update(A2, () => ({ nameIsDefault: true }))).toBe(true)
    const again = new RegistryDashboardFields(() => file, () => {})
    expect(again.get(A1)).toEqual({ throwaway: true, throwawayUntil: '2026-12-09' })
    expect(again.update(A1, (p) => p, new Set([A1]))).toBe(true)
    expect(new RegistryDashboardFields(() => file, () => {}).get(A2)).toBeUndefined()
    // Ids and the three fields only.
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, accounts: { [A1]: { throwaway: true, throwawayUntil: '2026-12-09' } } })
  })

  it('a file that is there and cannot be read is never written over', () => {
    const logs: string[] = []
    fields = new RegistryDashboardFields(() => file, (m) => logs.push(m))
    mkdirSync(file, { recursive: true })
    expect(fields.update(A1, () => ({ throwaway: true }))).toBe(false)
    // No write was tried: the store says why it is not writing, never that a write failed.
    expect(logs.some((m) => m.includes('could not be read'))).toBe(true)
    expect(logs.filter((m) => m.includes('was not written'))).toEqual([])
    expect(fields.get(A1)).toBeUndefined()
    expect(() => readFileSync(file, 'utf8')).toThrow()
  })

  it('an entry that does not check is dropped on read, and only that one', () => {
    mkdirSync(join(dir, 'CONFIG'), { recursive: true })
    writeFileSync(file, JSON.stringify({ accounts: { [A1]: { throwaway: true }, [A2]: { throwawayUntil: 'soon' }, '../x': { throwaway: true } } }))
    expect([...fields.all().keys()]).toEqual([A1])
  })
})

describe('the throwaway write for a registry account (accounts:set-throwaway)', () => {
  it("marks it, with its day, on the registry's snapshot, and publishes the snapshot again", () => {
    const svc = service()
    _setAccountsServiceForTest(svc)
    const changed = vi.fn()
    svc.subscribe(changed)
    expect(setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-12-09' })).toEqual({ ok: true })
    expect(changed).toHaveBeenCalledTimes(1)
    expect(svc.snapshot().accounts.find((a) => a.id === A1)).toMatchObject({ throwaway: true, throwawayUntil: '2026-12-09' })
    // A mark with no day drops the day; clearing it drops both.
    expect(setRegistryThrowaway(A1, { throwaway: true })).toEqual({ ok: true })
    expect(svc.snapshot().accounts.find((a) => a.id === A1)).not.toHaveProperty('throwawayUntil')
    expect(setRegistryThrowaway(A1, { throwaway: false })).toEqual({ ok: true })
    expect(svc.snapshot().accounts.find((a) => a.id === A1)).not.toHaveProperty('throwaway')
  })

  it('refuses an account the registry does not list, one that mirrors an app profile, and a day no calendar has', () => {
    _setAccountsServiceForTest(service())
    expect(setRegistryThrowaway('acct-00000000000000ff', { throwaway: true })).toMatchObject({ ok: false })
    expect(setRegistryThrowaway(LINKED, { throwaway: true })).toMatchObject({ ok: false })
    expect(setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-02-31' })).toMatchObject({ ok: false })
    expect(fields.all().size).toBe(0)
  })

  it('refuses while the accounts are not ready', () => {
    expect(setRegistryThrowaway(A1, { throwaway: true })).toMatchObject({ ok: false })
  })

  // Owner, 12 Dec 2026: the expiry keeps its day beside the other fields;
  // a new day the user enters keeps it (a later day re-arms the rule).
  it('the day an expiry applied for is kept, on the snapshot, and stays when the day is changed', () => {
    const svc = service()
    _setAccountsServiceForTest(svc)
    expect(setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-12-09' })).toEqual({ ok: true })
    expect(markRegistryThrowawayExpired(A1, '2026-12-09')).toBe(true)
    expect(svc.snapshot().accounts.find((a) => a.id === A1)).toMatchObject({ throwawayUntil: '2026-12-09', throwawayExpiredOn: '2026-12-09' })
    expect(setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-12-20' })).toEqual({ ok: true })
    expect(fields.get(A1)).toEqual({ throwaway: true, throwawayUntil: '2026-12-20', throwawayExpiredOn: '2026-12-09' })
    expect(markRegistryThrowawayExpired(A1, 'not-a-day')).toBe(false)
  })
})

describe('the default name of a registry account', () => {
  it('an account finished with no name takes the provider name and the next number, marked as the default', async () => {
    const complete = vi.spyOn(AccountsService.prototype, 'completeSetup').mockResolvedValue({ ok: true, accountId: A2 })
    const svc = service()
    await svc.completeSetup({ accountId: A2, identity: { mode: 'new', colourKey: 'blue' } })
    expect(complete.mock.calls[0][0]).toEqual({ accountId: A2, identity: { mode: 'new', colourKey: 'blue', friendlyName: 'Provider B 3' } })
    expect(fields.get(A2)).toEqual({ nameIsDefault: true })
    // The default the Add bar filled in, sent back unchanged, is marked too.
    await svc.completeSetup({ accountId: A2, identity: { mode: 'new', colourKey: 'blue', friendlyName: 'Provider B 3' } })
    expect(complete.mock.calls[1][0].identity).toMatchObject({ friendlyName: 'Provider B 3' })
  })

  it("keeps a name of the user's own, unmarked; a link to an identity is left alone", async () => {
    const complete = vi.spyOn(AccountsService.prototype, 'completeSetup').mockResolvedValue({ ok: true, accountId: A2 })
    const svc = service()
    await svc.completeSetup({ accountId: A2, identity: { mode: 'new', colourKey: 'blue', friendlyName: 'Side project' } })
    await svc.completeSetup({ accountId: A2, identity: { mode: 'link', identityId: IDN1 } })
    expect(complete.mock.calls.map((c) => c[0].identity)).toEqual([
      { mode: 'new', colourKey: 'blue', friendlyName: 'Side project' },
      { mode: 'link', identityId: IDN1 },
    ])
    expect(fields.get(A2)).toBeUndefined()
  })

  it("a rename of the account's identity clears the mark", async () => {
    vi.spyOn(AccountsService.prototype, 'updateIdentity').mockResolvedValue({ ok: true })
    fields.update(A1, () => ({ nameIsDefault: true, throwaway: true }))
    const svc = service()
    await svc.updateIdentity({ identityId: IDN1, colourKey: 'red' })
    expect(fields.get(A1)).toEqual({ nameIsDefault: true, throwaway: true })
    await svc.updateIdentity({ identityId: IDN1, friendlyName: 'Day job' })
    expect(fields.get(A1)).toEqual({ throwaway: true })
  })
})

describe("a registry account's readings", () => {
  const bucket = (percent: number): UsageBucket => ({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent, resetsAt: new Date(Date.now() + 86_400_000).toISOString(), severity: 'normal' })

  it('each reading it shows is counted into its usage history', async () => {
    const history = new UsageHistoryStore(() => join(dir, 'CONFIG', 'usage-history.json'))
    _setUsageHistoryForTest(history)
    const t0 = Date.now() - 3_600_000
    vi.spyOn(AccountsService.prototype, 'readAccountUsage').mockResolvedValueOnce({ ok: true, usage: { accountId: A1, buckets: [bucket(10)], readingAt: t0 } } as never)
    vi.spyOn(AccountsService.prototype, 'streamAccountUsage').mockImplementation(async (_i, onResult) => {
      onResult({ accountId: A1, buckets: [bucket(15)], readingAt: t0 + 20 * 60_000 } as never)
      return { ok: true, provider: 'on', accounts: 1 } as never
    })
    const svc = service()
    await svc.readAccountUsage({ accountId: A1 })
    const seen: unknown[] = []
    await svc.streamAccountUsage({ providerId: SECOND }, (v) => seen.push(v))
    expect(seen).toHaveLength(1)
    const answer = history.answer()
    expect(answer).toHaveLength(1)
    expect(answer[0]).toMatchObject({ source: 'registry', id: A1, weekly: [{ percent: 10 }, { percent: 15 }] })
    expect(answer[0].days.reduce((n, d) => n + d.rise, 0)).toBe(5)
  })

  it('a background read is counted, and so is a pass that read nothing because the reading was young enough', async () => {
    const history = new UsageHistoryStore(() => join(dir, 'CONFIG', 'usage-history.json'))
    _setUsageHistoryForTest(history)
    const t0 = Date.now() - 3_600_000
    const bg = vi.spyOn(AccountsService.prototype, 'backgroundUsageRead')
    // The cached view the page would be shown: never a fresh read.
    const view = vi.spyOn(AccountsService.prototype, 'readAccountUsage')
    const svc = service()

    bg.mockResolvedValueOnce('ok')
    view.mockResolvedValueOnce({ ok: true, usage: { accountId: A1, buckets: [bucket(10)], readingAt: t0 } } as never)
    expect(await svc.backgroundUsageRead(A1, 60_000)).toBe('ok')

    // Nothing was read ('skipped': its latest session's reading is young enough), and the view holds a newer figure.
    bg.mockResolvedValueOnce('skipped')
    view.mockResolvedValueOnce({ ok: true, usage: { accountId: A1, buckets: [bucket(16)], readingAt: t0 + 30 * 60_000 } } as never)
    expect(await svc.backgroundUsageRead(A1, 60_000)).toBe('skipped')

    // The view is asked for as the page asks (no `read`: never a fresh read).
    expect(view.mock.calls).toEqual([[{ accountId: A1 }], [{ accountId: A1 }]])

    // A read that failed brings no new reading: the view is not asked for.
    view.mockClear()
    bg.mockResolvedValueOnce('transient')
    expect(await svc.backgroundUsageRead(A1, 60_000)).toBe('transient')
    bg.mockResolvedValueOnce('failed')
    expect(await svc.backgroundUsageRead(A1, 60_000)).toBe('failed')
    expect(view).not.toHaveBeenCalled()

    const answer = history.answer()
    expect(answer).toHaveLength(1)
    expect(answer[0]).toMatchObject({ source: 'registry', id: A1, weekly: [{ percent: 10 }, { percent: 16 }] })
    expect(answer[0].days.reduce((n, d) => n + d.rise, 0)).toBe(6)
  })
})
