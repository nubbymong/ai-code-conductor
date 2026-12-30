// #929: the real sign-ins of a Codex account (tests/wp1/accounts-harness) joined
// to the real background check, wired as index.ts wires them: once a sign-in
// went through, a pause left by failed reads is over and the account is due.
//
// Host-safe: the harness's processes are scripted, and only one temp folder of
// the test's own is written.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

vi.mock('../../../src/main/config-manager', () => ({ readConfigChecked: () => ({ value: null, outcome: 'absent' }), readConfig: () => null }))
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
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }))
vi.mock('../../../src/main/account-profiles', async (real) => ({ ...(await real() as object), listProfiles: () => [] }))

import { harness } from '../../wp1/accounts-harness'
import { DashboardAccountsService, RegistryDashboardFields, _setAccountsServiceForTest, _setRegistryDashboardFieldsForTest } from '../../../src/main/provider-accounts'
import { setRunEndedListener } from '../../../src/main/usage/run-ended'
import { PROVIDER_USAGE_HOST, markRunUsed, setProviderUsageSource, _resetUsageCheckerForTest, _usageCheckerForTest } from '../../../src/main/usage/account-usage'
import { IDLE_CHECK_INTERVAL_MS } from '../../../src/main/usage/usage-checker'
import { usageHostPauses } from '../../../src/main/usage/usage-rate-limit'

type Harness = Awaited<ReturnType<typeof harness>>
let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'usage-after-sign-in-'))
  _setRegistryDashboardFieldsForTest(new RegistryDashboardFields(() => join(dir, 'fields.json'), () => {}))
  _resetUsageCheckerForTest()
})
afterEach(() => {
  setRunEndedListener(null)
  setProviderUsageSource(null)
  _setAccountsServiceForTest(null)
  _setRegistryDashboardFieldsForTest(null)
  _resetUsageCheckerForTest()
  rmSync(dir, { recursive: true, force: true })
})

/** The service with the check wired to it (index.ts). */
async function setup() {
  const h = await harness()
  const svc = new DashboardAccountsService((h.service as unknown as { deps: ConstructorParameters<typeof DashboardAccountsService>[0] }).deps)
  _setAccountsServiceForTest(svc)
  setProviderUsageSource({
    candidates: () => svc.backgroundUsageCandidates(),
    lastReadingAt: (id) => svc.backgroundUsageLastAt(id),
    read: (id, freshMs) => svc.backgroundUsageRead(id, freshMs),
  })
  setRunEndedListener(markRunUsed)
  return { h, svc }
}
async function add(svc: DashboardAccountsService): Promise<string> {
  const begun = await svc.beginSetup({ providerId: 'codex', method: 'browser' })
  if (!begun.ok) throw new Error(begun.code)
  expect(await svc.signIn({ accountId: begun.accountId, method: 'browser' }, 1)).toMatchObject({ ok: true })
  expect(await svc.completeSetup({ accountId: begun.accountId, identity: { mode: 'new', friendlyName: 'Work', colourKey: 'violet' } })).toMatchObject({ ok: true })
  return begun.accountId
}
const paused = () => usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST) !== null
const waits = (id: string) => _usageCheckerForTest().dueAt(`provider:${id}`) > Date.now()
/** Its last read failed: the check is paused, and the account waits its three hours. */
function failedRead(id: string): void {
  usageHostPauses.failed(PROVIDER_USAGE_HOST, 'x')
  _usageCheckerForTest().noteCheck(`provider:${id}`, 'failed', Date.now() + 1)
  expect(_usageCheckerForTest().dueAt(`provider:${id}`)).toBeGreaterThan(Date.now() + IDLE_CHECK_INTERVAL_MS - 60_000)
}
/** What the account's own folder holds, as the harness's Codex answers it. */
function holds(h: Harness, id: string, what: 'chatgpt' | 'api-key' | null): void {
  const realm = h.doc().accounts.find((a) => a.id === id)!.authRealmId
  const home = [...h.signedIn.keys()].find((k) => k.endsWith(realm.toLowerCase())) ?? `c:\\res\\codex-realms\\${realm}`.toLowerCase()
  if (what === null) h.signedIn.delete(home)
  else h.signedIn.set(home, what)
}

describe('a sign-in that went through, and the background check (#929)', () => {
  it('an account added', async () => {
    const { svc } = await setup()
    usageHostPauses.failed(PROVIDER_USAGE_HOST, 'x')
    const id = await add(svc)
    expect(paused()).toBe(false)
    expect(waits(id)).toBe(false)
  })

  it('signed in again: in a new folder, in its own after a sign-out, and from inactive', async () => {
    const { svc } = await setup()
    const id = await add(svc)
    for (const before of [
      async () => {},
      async () => { expect(await svc.logout({ accountId: id })).toMatchObject({ ok: true }) },
      async () => { expect(await svc.setLifecycle({ accountId: id, lifecycle: 'inactive' })).toMatchObject({ ok: true }) },
    ]) {
      await before()
      // Dated after now: a mark at the same millisecond would hide a missing one.
      failedRead(id)
      await new Promise((r) => setTimeout(r, 5))
      expect(await svc.signInAgain({ accountId: id, method: 'browser', sameAccount: true }, 1)).toMatchObject({ ok: true, state: 'signed-in' })
      expect(paused()).toBe(false)
      expect(waits(id)).toBe(false)
    }
  })

  it('Check sign-in: one that finds it signed in where it was not; one that confirms a good sign-in changes nothing', async () => {
    const { h, svc } = await setup()
    const id = await add(svc)
    failedRead(id)
    expect(await svc.refreshStatus({ accountId: id })).toMatchObject({ ok: true, state: 'signed-in' })
    expect(paused()).toBe(true)
    expect(waits(id)).toBe(true)
    holds(h, id, null)
    expect(await svc.refreshStatus({ accountId: id })).toMatchObject({ ok: true, state: 'signed-out' })
    expect(paused()).toBe(true)
    holds(h, id, 'chatgpt')
    await new Promise((r) => setTimeout(r, 5))
    expect(await svc.refreshStatus({ accountId: id })).toMatchObject({ ok: true, state: 'signed-in' })
    expect(paused()).toBe(false)
    expect(waits(id)).toBe(false)
  })

  it('Check sign-in beside something else that uses the account: the sign-in was good all along, so nothing changes', async () => {
    const { h, svc } = await setup()
    const id = await add(svc)
    failedRead(id)
    await new Promise((r) => setTimeout(r, 5))
    // A second check while the first runs.
    const first = svc.refreshStatus({ accountId: id })
    for (let i = 0; i < 200 && h.leases.count(id) === 0; i++) await Promise.resolve()
    expect(svc.backgroundUsageCandidates()).toEqual([])
    const second = svc.refreshStatus({ accountId: id })
    expect(await first).toMatchObject({ ok: true, state: 'signed-in' })
    await second
    expect([paused(), waits(id)]).toEqual([true, true])
    // Something that holds the account as the check begins, and lets it go before the check ends.
    const held = h.leases.add(id, 'codex', { kind: 'session', ownerId: 's1', sessionId: 's1' })
    if (!held.ok) throw new Error('lease')
    expect(svc.backgroundUsageCandidates()).toEqual([])
    const check = svc.refreshStatus({ accountId: id })
    await Promise.resolve()
    held.lease.release()
    expect(await check).toMatchObject({ ok: true, state: 'signed-in' })
    expect(svc.backgroundUsageCandidates()).toEqual([id])
    expect([paused(), waits(id)]).toEqual([true, true])
  })

  it('"This is still my account", once its own sign-in is there again', async () => {
    const { h, svc } = await setup()
    const id = await add(svc)
    holds(h, id, 'api-key')
    await svc.refreshStatus({ accountId: id })
    expect(h.doc().accounts.find((a) => a.id === id)!.operationalState).toBe('blocked')
    failedRead(id)
    holds(h, id, 'chatgpt')
    await new Promise((r) => setTimeout(r, 5))
    expect(await svc.reconcileSignIn({ accountId: id })).toMatchObject({ ok: true, state: 'signed-in' })
    expect(paused()).toBe(false)
    expect(waits(id)).toBe(false)
  })
})
