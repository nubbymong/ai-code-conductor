// 2.1.3-beta.31, lane L1 (plan section 3.1): an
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
  _setAccountsServiceForTest, _setRegistryDashboardFieldsForTest, markRegistryThrowawayExpired, makeRegistryInactiveForItsDay, makeRegistryAccountActive,
} from '../../../src/main/provider-accounts'
import { logError, logWarn } from '../../../src/main/debug-logger'
import { AccountsService } from '../../../src/main/providers/core'
import type { AccountsServiceDeps } from '../../../src/main/providers/core'
import { UsageHistoryStore, _setUsageHistoryForTest } from '../../../src/main/usage/usage-history'
import { setRunEndedListener, type RunAccount } from '../../../src/main/usage/run-ended'
import { PROVIDER_IDS, type AccountsSnapshot } from '../../../src/shared/providers'
import type { UsageBucket } from '../../../src/shared/usage-types'
import { localDay } from '../../../src/shared/account-types'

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
  it("marks it, with its day, on the registry's snapshot, and publishes the snapshot again", async () => {
    const svc = service()
    _setAccountsServiceForTest(svc)
    const changed = vi.fn()
    svc.subscribe(changed)
    expect(await setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-12-09' })).toEqual({ ok: true })
    expect(changed).toHaveBeenCalledTimes(1)
    expect(svc.snapshot().accounts.find((a) => a.id === A1)).toMatchObject({ throwaway: true, throwawayUntil: '2026-12-09' })
    // A mark with no day drops the day; clearing it drops both.
    expect(await setRegistryThrowaway(A1, { throwaway: true })).toEqual({ ok: true })
    expect(svc.snapshot().accounts.find((a) => a.id === A1)).not.toHaveProperty('throwawayUntil')
    expect(await setRegistryThrowaway(A1, { throwaway: false })).toEqual({ ok: true })
    expect(svc.snapshot().accounts.find((a) => a.id === A1)).not.toHaveProperty('throwaway')
  })

  it('refuses an account the registry does not list, one that mirrors an app profile, and a day no calendar has', async () => {
    _setAccountsServiceForTest(service())
    expect(await setRegistryThrowaway('acct-00000000000000ff', { throwaway: true })).toMatchObject({ ok: false })
    expect(await setRegistryThrowaway(LINKED, { throwaway: true })).toMatchObject({ ok: false })
    expect(await setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-02-31' })).toMatchObject({ ok: false })
    expect(fields.all().size).toBe(0)
  })

  it('refuses while the accounts are not ready', async () => {
    expect(await setRegistryThrowaway(A1, { throwaway: true })).toMatchObject({ ok: false })
  })

  // Owner, 12 Dec 2026: the expiry keeps the day it was applied beside the other
  // fields; a new day the user enters keeps it (a later day re-arms the rule).
  it('the day an expiry was applied is kept, on the snapshot, and stays when the day is changed', async () => {
    const svc = service()
    _setAccountsServiceForTest(svc)
    expect(await setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-12-09' })).toEqual({ ok: true })
    expect(markRegistryThrowawayExpired(A1, '2026-12-10')).toBe(true)
    expect(svc.snapshot().accounts.find((a) => a.id === A1)).toMatchObject({ throwawayUntil: '2026-12-09', throwawayExpiredOn: '2026-12-10' })
    expect(await setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-12-20' })).toEqual({ ok: true })
    expect(fields.get(A1)).toEqual({ throwaway: true, throwawayUntil: '2026-12-20', throwawayExpiredOn: '2026-12-10' })
    expect(markRegistryThrowawayExpired(A1, 'not-a-day')).toBe(false)
  })
})

// #910: an account its day made inactive comes back once that day no longer
// stands; one the user made inactive stays so. Signing in makes it active.
describe('an inactive registry account that comes back (#910)', () => {
  let lifecycle: 'active' | 'inactive' | 'archived' = 'active'
  let answer: { ok: true } | { ok: false; code: string; message: string } = { ok: true }
  let asked: string[] = []
  let svc: DashboardAccountsService
  const account = () => svc.snapshot().accounts.find((a) => a.id === A1) as unknown as { lifecycle: string; inactiveByHand?: boolean }
  beforeEach(() => {
    lifecycle = 'active'
    answer = { ok: true }
    asked = []
    vi.spyOn(AccountsService.prototype, 'snapshot').mockImplementation(() => {
      const s = snapshotOf()
      return { ...s, accounts: s.accounts.map((a) => (a.id === A1 ? { ...a, lifecycle } : a)) }
    })
    vi.spyOn(AccountsService.prototype, 'setLifecycle').mockImplementation(async (i) => {
      asked.push(i.lifecycle)
      if (answer.ok) lifecycle = i.lifecycle as typeof lifecycle
      return answer as never
    })
    svc = service()
    _setAccountsServiceForTest(svc)
  })
  /** Its day passed: what the expiry does. */
  const expire = async () => {
    fields.update(A1, () => ({ throwaway: true, throwawayUntil: '2026-12-09' }))
    expect(await makeRegistryInactiveForItsDay(A1)).toBe(true)
    expect(markRegistryThrowawayExpired(A1, '2026-12-10')).toBe(true)
    asked = []
  }

  it('its throwaway mark cleared: active again', async () => {
    await expire()
    expect(account()).not.toHaveProperty('inactiveByHand')
    expect(await setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')).toEqual({ ok: true })
    expect(asked).toEqual(['active'])
    expect(account().lifecycle).toBe('active')
    // The day it applied goes with the lift.
    expect(fields.get(A1)).toBeUndefined()
  })

  it('its mark cleared on an account the user made active meanwhile: the applied day goes with it', async () => {
    await expire()
    await svc.setLifecycle({ accountId: A1, lifecycle: 'active' })
    asked = []
    expect(fields.get(A1)).toHaveProperty('throwawayExpiredOn')
    expect(await setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')).toEqual({ ok: true })
    expect(asked).toEqual([])
    expect(fields.get(A1)).toBeUndefined()
  })

  it('its day moved to one that has not passed: active again; to one that has, or no day: not', async () => {
    await expire()
    for (const mark of [{ throwaway: true, throwawayUntil: '2026-12-27' }, { throwaway: true }]) {
      expect(await setRegistryThrowaway(A1, mark, '2026-12-28')).toEqual({ ok: true })
      expect(asked, JSON.stringify(mark)).toEqual([])
    }
    expect(await setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-12-28' }, '2026-12-28')).toEqual({ ok: true })
    expect(asked).toEqual(['active'])
  })

  it('made inactive by the user: clearing the mark changes nothing else, also after its day', async () => {
    await expire()
    expect(await svc.setLifecycle({ accountId: A1, lifecycle: 'active' })).toEqual({ ok: true })
    expect(await svc.setLifecycle({ accountId: A1, lifecycle: 'inactive' })).toEqual({ ok: true })
    expect(account().inactiveByHand).toBe(true)
    asked = []
    expect(await setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')).toEqual({ ok: true })
    expect(asked).toEqual([])
    expect(account().lifecycle).toBe('inactive')
    // Its own Make active takes the mark away.
    await svc.setLifecycle({ accountId: A1, lifecycle: 'active' })
    expect(account()).not.toHaveProperty('inactiveByHand')
  })

  it('a check of its sign-in that refuses leaves it inactive: the mark is written all the same, and the answer carries the refusal', async () => {
    await expire()
    answer = { ok: false, code: 'not-signed-in', message: 'Signed out.' }
    expect(await setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')).toEqual({ ok: false, error: 'Signed out.' })
    expect(account().lifecycle).toBe('inactive')
    // Still one its day made inactive: the next change can lift it.
    expect(fields.get(A1)).toEqual({ throwawayExpiredOn: '2026-12-10' })
    // The same when the change of state throws.
    vi.mocked(AccountsService.prototype.setLifecycle).mockRejectedValueOnce(new TypeError('no'))
    expect(await setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')).toEqual({ ok: true })
    expect(fields.get(A1)).toEqual({ throwawayExpiredOn: '2026-12-10' })
    answer = { ok: true }
    expect(await setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')).toEqual({ ok: true })
    expect(account().lifecycle).toBe('active')
  })

  /** The next change of state waits until `answerIt` is called. */
  const holdCheck = () => {
    const held = { answerIt: () => {} }
    vi.mocked(AccountsService.prototype.setLifecycle).mockImplementationOnce((i) => new Promise((done) => {
      held.answerIt = () => { lifecycle = i.lifecycle as typeof lifecycle; done({ ok: true } as never) }
    }))
    return held
  }

  it('the applied day is kept until the check of its sign-in answers, and goes with the answer', async () => {
    await expire()
    const held = holdCheck()
    const pending = setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')
    // A stop here leaves the day as it was.
    expect(fields.get(A1)).toEqual({ throwawayExpiredOn: '2026-12-10' })
    held.answerIt()
    expect(await pending).toEqual({ ok: true })
    expect(fields.get(A1)).toBeUndefined()
  })

  it('an applied day that could not be taken off is warned of, by id', async () => {
    await expire()
    vi.mocked(logWarn).mockClear()
    const held = holdCheck()
    const pending = setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')
    vi.spyOn(fields, 'update').mockReturnValue(false)
    held.answerIt()
    expect(await pending).toEqual({ ok: true })
    expect(vi.mocked(logWarn).mock.calls.map((c) => String(c[0]))).toEqual([expect.stringContaining(A1)])
  })

  it('a day marked as passed again while the check is under way keeps its applied day', async () => {
    await expire()
    const held = holdCheck()
    const first = setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')
    expect(await setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-12-09' }, '2026-12-28')).toEqual({ ok: true })
    held.answerIt()
    expect(await first).toEqual({ ok: true })
    expect(fields.get(A1)).toEqual({ throwaway: true, throwawayUntil: '2026-12-09', throwawayExpiredOn: '2026-12-10' })
    // Inactive again, as its day makes it: nothing says the user did it.
    expect(asked).toEqual(['inactive'])
    expect(account().lifecycle).toBe('inactive')
    expect(account()).not.toHaveProperty('inactiveByHand')
  })

  it('a passed day set during the check, on an account that cannot go back to inactive: the day is left to apply', async () => {
    await expire()
    const held = holdCheck()
    const first = setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')
    await setRegistryThrowaway(A1, { throwaway: true, throwawayUntil: '2026-12-09' }, '2026-12-28')
    answer = { ok: false, code: 'in-use', message: 'In use.' }
    held.answerIt()
    expect(await first).toEqual({ ok: true })
    expect(account().lifecycle).toBe('active')
    expect(fields.get(A1)).toEqual({ throwaway: true, throwawayUntil: '2026-12-09' })
  })

  it('lifted a second time while the check is under way: active, and it stays so', async () => {
    await expire()
    const held = holdCheck()
    const first = setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')
    expect(await setRegistryThrowaway(A1, { throwaway: false }, '2026-12-28')).toEqual({ ok: true })
    held.answerIt()
    expect(await first).toEqual({ ok: true })
    expect(asked).toEqual(['active'])
    expect(account().lifecycle).toBe('active')
    expect(fields.get(A1)).toBeUndefined()
  })

  it('a sign in again whose account the check refuses to make active answers with the refusal', async () => {
    await change('inactive')
    vi.spyOn(AccountsService.prototype, 'signInAgain').mockResolvedValue({ ok: true, state: 'signed-in' } as never)
    answer = { ok: false, code: 'in-use', message: 'In use.' }
    expect(await svc.signInAgain({ accountId: A1, method: 'browser', sameAccount: true } as never)).toEqual(answer)
    expect(account().lifecycle).toBe('inactive')
  })

  it('made active on an account whose day has passed and was not applied yet: today is kept as applied', async () => {
    await change('inactive')
    fields.update(A1, (p) => ({ ...p, throwaway: true, throwawayUntil: '2020-01-01' }))
    await change('active')
    expect(fields.get(A1)).toEqual({ throwaway: true, throwawayUntil: '2020-01-01', throwawayExpiredOn: localDay(Date.now()) })
    // A day still to come is left to apply.
    await change('inactive')
    fields.update(A1, () => ({ throwaway: true, throwawayUntil: '2099-01-01' }))
    await change('active')
    expect(fields.get(A1)).toEqual({ throwaway: true, throwawayUntil: '2099-01-01' })
  })

  // Mutation to prove this can fail: leave an active account as it is.
  it('a sign-in after its day, before the pass has made it inactive, keeps today as applied', async () => {
    const PASSED = { throwaway: true, throwawayUntil: '2020-01-01' }
    fields.update(A1, () => PASSED)
    expect(account().lifecycle).toBe('active')
    expect(await makeRegistryAccountActive(A1)).toBe(false)
    expect(fields.get(A1)).toEqual({ ...PASSED, throwawayExpiredOn: localDay(Date.now()) })
    fields.update(A1, () => PASSED)
    vi.spyOn(AccountsService.prototype, 'signInAgain').mockResolvedValue({ ok: true, state: 'signed-in' } as never)
    await svc.signInAgain({ accountId: A1, method: 'browser', sameAccount: true } as never)
    expect(fields.get(A1)).toEqual({ ...PASSED, throwawayExpiredOn: localDay(Date.now()) })
    // A day still to come is left to apply.
    fields.update(A1, () => ({ throwaway: true, throwawayUntil: '2099-01-01' }))
    expect(await makeRegistryAccountActive(A1)).toBe(false)
    expect(fields.get(A1)).toEqual({ throwaway: true, throwawayUntil: '2099-01-01' })
    expect(account().lifecycle).toBe('active')
  })

  // Mutation to prove this can fail: keep the day of a linked account too.
  it('a sign-in to a linked account, whose day the app keeps elsewhere, writes no day here', async () => {
    const PASSED = { throwaway: true, throwawayUntil: '2020-01-01' }
    fields.update(LINKED, () => PASSED)
    vi.mocked(AccountsService.prototype.snapshot).mockImplementation(() => {
      const s = snapshotOf()
      return { ...s, accounts: s.accounts.map((x) => ({ ...x, lifecycle: 'active' as const })) }
    })
    expect(await makeRegistryAccountActive(LINKED)).toBe(false)
    expect(fields.get(LINKED)).toEqual(PASSED)
    expect(asked).toEqual([])
  })

  // Mutation to prove this can fail: read the accounts outside the try.
  it('a sign-in whose accounts cannot be read changes nothing and never rejects', async () => {
    vi.mocked(logError).mockClear()
    vi.mocked(AccountsService.prototype.snapshot).mockImplementationOnce(() => { throw Object.assign(new Error('me@example.com'), { code: 'EBUSY' }) })
    expect(await makeRegistryAccountActive(A1)).toBe(false)
    expect(asked).toEqual([])
    expect(vi.mocked(logError).mock.calls.map((c) => c.join(' '))).toEqual([`[accounts] ${A1}: what a sign-in to it changes was not done: EBUSY`])
  })

  it('a change the service throws on is logged by its code or name, never its message', async () => {
    await expire()
    vi.mocked(logError).mockClear()
    vi.mocked(AccountsService.prototype.setLifecycle).mockRejectedValueOnce(Object.assign(new Error('me@example.com'), { code: 'EBUSY' }))
    expect(await makeRegistryAccountActive(A1)).toBe(false)
    vi.mocked(AccountsService.prototype.setLifecycle).mockRejectedValueOnce(new TypeError('me@example.com'))
    expect(await makeRegistryAccountActive(A1)).toBe(false)
    expect(vi.mocked(logError).mock.calls.map((c) => c.join(' '))).toEqual([
      `[accounts] ${A1} was not made active: EBUSY`,
      `[accounts] ${A1} was not made active: TypeError`,
    ])
  })

  const change = (to: 'active' | 'inactive' | 'archived') => svc.setLifecycle({ accountId: A1, lifecycle: to })

  it('the mark is written as an active account is put away, stays between inactive and archived, and goes on Make active', async () => {
    for (const first of ['inactive', 'archived'] as const) {
      await change(first)
      expect(account().inactiveByHand, first).toBe(true)
      await change(first === 'inactive' ? 'archived' : 'inactive')
      expect(account().inactiveByHand, first).toBe(true)
      await change('active')
      expect(account(), first).not.toHaveProperty('inactiveByHand')
    }
  })

  it('one its day made inactive is not called the user\'s by being archived and restored', async () => {
    await expire()
    await change('archived')
    await change('inactive')
    expect(account()).not.toHaveProperty('inactiveByHand')
  })

  it('a mark that could not be written is warned of, by id', async () => {
    vi.mocked(logWarn).mockClear()
    vi.spyOn(fields, 'update').mockReturnValue(false)
    await change('inactive')
    expect(vi.mocked(logWarn).mock.calls).toHaveLength(1)
    expect(String(vi.mocked(logWarn).mock.calls[0][0])).toContain(A1)
  })

  it('the day an expiry writes: with the user\'s mark, without it, or leaving it as it was', () => {
    const on = (byHand?: boolean) => {
      expect(markRegistryThrowawayExpired(A1, '2026-12-10', byHand)).toBe(true)
      return fields.get(A1)?.inactiveByHand
    }
    expect(on(true)).toBe(true)
    expect(on()).toBe(true)
    expect(on(false)).toBeUndefined()
    expect(on()).toBeUndefined()
    expect(fields.get(A1)).toEqual({ throwawayExpiredOn: '2026-12-10' })
  })

  it('Make inactive that the service refuses keeps no mark', async () => {
    answer = { ok: false, code: 'in-use', message: 'In use.' }
    await svc.setLifecycle({ accountId: A1, lifecycle: 'inactive' })
    expect(fields.get(A1)).toBeUndefined()
  })

  it('signing in to it again makes it active; a failed sign-in, one that set up another account, or an active account: nothing', async () => {
    const again = vi.spyOn(AccountsService.prototype, 'signInAgain')
    const signIn = () => svc.signInAgain({ accountId: A1, method: 'browser', sameAccount: true } as never)
    again.mockResolvedValue({ ok: true, state: 'signed-in' } as never)
    await signIn()
    expect(asked).toEqual([])
    await svc.setLifecycle({ accountId: A1, lifecycle: 'inactive' })
    asked = []
    for (const r of [{ ok: false, code: 'cancelled', message: '' }, { ok: true, state: 'signed-out' }, { ok: true, state: 'signed-in', separateAccountId: A2 }]) {
      again.mockResolvedValueOnce(r as never)
      expect(await signIn()).toEqual(r)
      expect(asked, JSON.stringify(r)).toEqual([])
    }
    expect(await signIn()).toEqual({ ok: true, state: 'signed-in' })
    expect(asked).toEqual(['active'])
    expect(fields.get(A1)).toBeUndefined()
  })
})

// #929: its usage is due for a read once its sign-in went through.
describe('a sign-in that went through is said to the background check (#929)', () => {
  let heard: RunAccount[] = []
  beforeEach(() => { heard = []; setRunEndedListener((a) => { heard.push(a) }) })
  afterEach(() => { setRunEndedListener(null) })

  it('signed in again as the account it is, once it is active; no other answer', async () => {
    let refuse = false
    vi.spyOn(AccountsService.prototype, 'snapshot').mockImplementation(() => {
      const s = snapshotOf()
      return { ...s, accounts: s.accounts.map((a) => (a.id === A1 ? { ...a, lifecycle: refuse ? 'inactive' : 'active' } : a)) } as AccountsSnapshot
    })
    vi.spyOn(AccountsService.prototype, 'setLifecycle').mockResolvedValue({ ok: false, code: 'in-use', message: 'In use.' } as never)
    const again = vi.spyOn(AccountsService.prototype, 'signInAgain')
    const svc = service()
    _setAccountsServiceForTest(svc)
    const signIn = () => svc.signInAgain({ accountId: A1, method: 'browser', sameAccount: true } as never)
    for (const r of [{ ok: false, code: 'cancelled', message: '' }, { ok: true, state: 'signed-out' }, { ok: true, state: 'signed-in', separateAccountId: A2 }]) {
      again.mockResolvedValueOnce(r as never)
      await signIn()
      expect(heard, JSON.stringify(r)).toEqual([])
    }
    again.mockResolvedValue({ ok: true, state: 'signed-in' } as never)
    refuse = true
    expect(await signIn()).toMatchObject({ ok: false, code: 'in-use' })
    expect(heard).toEqual([])
    refuse = false
    await signIn()
    expect(heard).toEqual([{ accountId: A1, signedIn: true }])
  })

  it('an account added, once its setup is done; a setup that is refused, not', async () => {
    const complete = vi.spyOn(AccountsService.prototype, 'completeSetup').mockResolvedValueOnce({ ok: false, code: 'not-signed-in', message: '' } as never)
    const svc = service()
    const finish = () => svc.completeSetup({ accountId: A2, identity: { mode: 'link', identityId: IDN1 } })
    await finish()
    expect(heard).toEqual([])
    complete.mockResolvedValue({ ok: true, accountId: A2 })
    await finish()
    expect(heard).toEqual([{ accountId: A2, signedIn: true }])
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
