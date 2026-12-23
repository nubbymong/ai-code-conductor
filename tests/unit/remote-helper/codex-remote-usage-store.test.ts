/**
 * 2.1.3-beta.42 (PARI42 PR 5, D36): a Codex session on a machine keeps its account's reading fresh, as a local one does.
 *
 * A local Codex session reports its limits into the app's own store of what an account's open sessions reported (providers/codex/
 * usage.ts createCodexLiveUsage, held by the package), and the Accounts page and the strip read an account in use through it
 * (accounts-service.ts readAccountUsage). A tab on a machine ran in the account's own folder there and handed that store nothing,
 * as Claude Code's tab hands its own (the usage source's tabSession/tabReading). Now Codex's does, through the service and the
 * package's port, with the same checks of the account (usage/helper-frame-check.ts), so:
 *
 *  - a tab in an account's own folder reports, and the figure is read back through readAccountUsage of that account (so through
 *    Codex's own store, `live`), until its session ends;
 *  - one on the machine's own sign-in has no source and files nothing;
 *  - a frame whose windows reset at other times than the reading held for the account (another account's) is refused, and a tab
 *    attached with no launch kept for it files only a frame that agrees. The held reading's windows have Codex's own keys
 *    (`codex/300:`, `codex/10080:`): they are mapped onto the two keys the check compares;
 *  - a local session's limit by model is still there after a machine's frame;
 *  - Claude Code's maps and saved file are not touched.
 *
 * PURE: the real Codex package, accounts service and live store on the WP1 harness's in-memory registry.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { harness, addCodexAccount, managedHome, EMPTY_USAGE_FS } from '../../wp1/accounts-harness'
import type { Harness } from '../../wp1/accounts-harness'
import { createCodexLiveUsage, CODEX_DEFAULT_LIMIT_ID } from '../../../src/main/providers/codex'
import type { CodexLiveUsage } from '../../../src/main/providers/codex'
import { codexAccountUsage } from '../../../src/main/providers/codex/remote-launch'
import { _resetTabLaunchAccountsForTest, setFilesOnAgreement, filesOnAgreement } from '../../../src/main/remote-helper/tab-launch-account'
import type { RemoteAccountUsage, RemoteLaunchOptions } from '../../../src/main/providers/types'
import type { AllowanceReading, UsageBucket } from '../../../src/shared/usage-types'
import type { ProviderAccountUsageView } from '../../../src/shared/providers'

// Claude Code's side of the tab's usage: never reached from a Codex tab.
const claudeSide = vi.hoisted(() => ({ noteHelperTabSession: vi.fn(), recordHelperTabUsage: vi.fn(), noteHelperTabStatus: vi.fn(), fileLiveReading: vi.fn() }))
vi.mock('../../../src/main/usage/account-usage', () => claudeSide)

const HOUR = 3_600_000
const sessionsOf = (h: Harness, accountId: string) => `${managedHome(h.doc().accounts.find((a) => a.id === accountId)!.authRealmId)}\\sessions`
/** The machine's folder for an account, as a tab launched in it names it. */
const folderOf = (accountId: string): RemoteLaunchOptions => ({ configDir: `/home/dev/.aicc/accounts/${accountId}` } as RemoteLaunchOptions)

let h: Harness
let live: CodexLiveUsage
let spy: { mockRestore(): void }
let now: number
let at: (h: number) => string
const window = (windowMinutes: number, usedPercent: number, hours: number) => ({ windowMinutes, usedPercent, resetsAt: now + hours * HOUR })
/** A local session's reading of an account, as its telemetry records it (default limit, and one limit by model). */
const localReading = (over: Partial<AllowanceReading> = {}): AllowanceReading => ({
  limits: [
    { limitId: CODEX_DEFAULT_LIMIT_ID, limitName: null, readingAt: now - 5_000, primary: window(300, 52, 2), secondary: window(10080, 10, 72) },
    { limitId: 'codex_spark', limitName: 'Spark', readingAt: now - 6_000, primary: window(300, 33, 2), secondary: null },
  ],
  planType: 'plus', readingAt: now - 6_000, ...over,
})
/** What a tab's status frame reports of the account's two windows (usage/remote-tab-usage.ts helperFrameBuckets). */
const frame = (five: number, week: number, fiveHours = 2, weekHours = 72): UsageBucket[] => [
  { key: 'session:', label: '5h', group: 'session', percent: five, resetsAt: at(fiveHours), severity: 'normal' },
  { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: week, resetsAt: at(weekHours), severity: 'normal' },
]
const viewOf = async (accountId: string): Promise<ProviderAccountUsageView> => {
  const r = await h.service.readAccountUsage({ accountId }, { read: false })
  if (!r.ok) throw new Error(`read: ${r.code}`)
  return r.usage
}
const figure = (v: ProviderAccountUsageView): Record<string, number> => Object.fromEntries(v.buckets.map((b) => [b.key, b.percent]))
const sourceOf = (accountId: string): RemoteAccountUsage => codexAccountUsage(folderOf(accountId))!

beforeEach(async () => {
  now = Date.now()
  at = (hours) => new Date(now + hours * HOUR).toISOString()
  live = createCodexLiveUsage('win32')
  h = await harness({ usageFs: EMPTY_USAGE_FS, liveUsage: live, preference: { codex: 'on' } })
  const pa = await import('../../../src/main/provider-accounts')
  spy = vi.spyOn(pa, 'getAccountsService').mockReturnValue(h.service as never)
  _resetTabLaunchAccountsForTest()
  for (const fn of Object.values(claudeSide)) fn.mockClear()
})
afterEach(() => { spy.mockRestore(); _resetTabLaunchAccountsForTest() })

describe('a tab in an account\'s own folder reports its account\'s windows, and the figure is read back from Codex\'s own store', () => {
  it('its frame is the account\'s live figure until its session ends', async () => {
    const a = await addCodexAccount(h, 'A')
    const source = sourceOf(a)
    await source.tabSession?.('tab-1', a)
    await source.tabReading?.('tab-1', a, frame(41, 12))
    const shown = await viewOf(a)
    expect(shown).toMatchObject({ status: 'ok', source: 'live' })
    expect(figure(shown)).toEqual({ 'codex/300:': 41, 'codex/10080:': 12 })
    // The figure is the store's, under the account's own sessions folder: a read of the store says the same.
    expect(live.get(sessionsOf(h, a))?.limits[0]).toMatchObject({ limitId: CODEX_DEFAULT_LIMIT_ID, primary: { windowMinutes: 300, usedPercent: 41 }, secondary: { windowMinutes: 10080, usedPercent: 12 } })
    // Its session ends: the account is idle again and the tab's figure goes with it.
    await source.tabSession?.('tab-1', null)
    expect(live.get(sessionsOf(h, a))).toBeNull()
    expect((await viewOf(a)).source).not.toBe('live')
  })

  it('a frame that says when it was read is filed with that time, not now (PARI42 PR 8 review)', async () => {
    const a = await addCodexAccount(h, 'A')
    const source = sourceOf(a)
    await source.tabSession?.('tab-1', a)
    const readAt = now - 10 * HOUR
    await source.tabReading?.('tab-1', a, frame(41, 12).map((b) => ({ ...b, readingAt: readAt })))
    expect(live.get(sessionsOf(h, a))?.readingAt).toBe(readAt)
    // An older frame after a newer one changes nothing.
    await source.tabReading?.('tab-1', a, frame(99, 99).map((b) => ({ ...b, readingAt: readAt - HOUR })))
    expect(live.get(sessionsOf(h, a))?.limits[0]).toMatchObject({ primary: { usedPercent: 41 } })
  })

  it('a later frame replaces the earlier one; a frame with one window gives that one only', async () => {
    const a = await addCodexAccount(h, 'A')
    const source = sourceOf(a)
    await source.tabSession?.('tab-1', a)
    await source.tabReading?.('tab-1', a, frame(10, 5))
    await source.tabReading?.('tab-1', a, frame(20, 6))
    expect(figure(await viewOf(a))).toEqual({ 'codex/300:': 20, 'codex/10080:': 6 })
    await source.tabReading?.('tab-1', a, [frame(30, 7)[0]])
    expect(figure(await viewOf(a))).toMatchObject({ 'codex/300:': 30 })
  })

  it('a frame of a tab with no open session on that account files nothing (not opened, ended, or on another account)', async () => {
    const a = await addCodexAccount(h, 'A')
    const b = await addCodexAccount(h, 'B')
    const source = sourceOf(a)
    await source.tabReading?.('tab-1', a, frame(41, 12))
    expect(live.get(sessionsOf(h, a))).toBeNull()
    await source.tabSession?.('tab-1', a)
    await source.tabReading?.('tab-1', b, frame(41, 12))
    expect(live.get(sessionsOf(h, a))).toBeNull()
    expect(live.get(sessionsOf(h, b))).toBeNull()
    await source.tabSession?.('tab-1', null)
    await source.tabReading?.('tab-1', a, frame(41, 12))
    expect(live.get(sessionsOf(h, a))).toBeNull()
  })

  it('a new start of the tab on another account moves its session: the earlier account lets the figure go', async () => {
    const a = await addCodexAccount(h, 'A')
    const b = await addCodexAccount(h, 'B')
    await sourceOf(a).tabSession?.('tab-1', a)
    await sourceOf(a).tabReading?.('tab-1', a, frame(41, 12))
    await sourceOf(b).tabSession?.('tab-1', b)
    expect(live.get(sessionsOf(h, a))).toBeNull()
    await sourceOf(b).tabReading?.('tab-1', b, frame(7, 3))
    expect(figure(await viewOf(b))).toEqual({ 'codex/300:': 7, 'codex/10080:': 3 })
  })
})

describe('a tab on the machine\'s own sign-in files nothing', () => {
  it('no source names an account for it, so no frame of it is ever handed to the store', async () => {
    const a = await addCodexAccount(h, 'A')
    expect(codexAccountUsage({} as RemoteLaunchOptions)).toBeUndefined()
    expect(codexAccountUsage({ configDir: undefined, signIn: undefined } as unknown as RemoteLaunchOptions)).toBeUndefined()
    expect(codexAccountUsage()).toBeUndefined()
    expect(live.get(sessionsOf(h, a))).toBeNull()
    expect((await viewOf(a)).source).not.toBe('live')
  })
})

describe('the checks of the account: a frame another account\'s is refused, a tab attached with no launch kept files only on agreement', () => {
  /** A local session of the account holds its reading (the account in use, its figure live). */
  async function localSessionOn(a: string): Promise<void> {
    expect(h.leases.add(a, 'codex', { kind: 'session', ownerId: 'local-1' }).ok).toBe(true)
    live.open(sessionsOf(h, a))
    live.record(sessionsOf(h, a), localReading())
  }

  it('a frame that resets when the held reading does is filed (its windows lead); one that resets at other times is refused, nothing of it filed', async () => {
    const a = await addCodexAccount(h, 'A')
    await localSessionOn(a)
    const source = sourceOf(a)
    await source.tabSession?.('tab-1', a)
    // The same windows (both resets ahead and the same): the account's own, filed.
    await source.tabReading?.('tab-1', a, frame(60, 15))
    expect(figure(await viewOf(a))).toMatchObject({ 'codex/300:': 60, 'codex/10080:': 15 })
    // Another account's windows (the tab signed in as another there): they reset at other times, so the whole frame is refused.
    await source.tabReading?.('tab-1', a, frame(90, 80, 4, 120))
    expect(figure(await viewOf(a))).toMatchObject({ 'codex/300:': 60, 'codex/10080:': 15 })
    // The weekly window alone resetting at another time refuses the frame too.
    await source.tabReading?.('tab-1', a, frame(61, 16, 2, 100))
    expect(figure(await viewOf(a))).toMatchObject({ 'codex/300:': 60, 'codex/10080:': 15 })
  })

  it('a tab attached with no launch kept for it files only a frame that agrees with the held reading; with nothing to compare, nothing', async () => {
    const a = await addCodexAccount(h, 'A')
    const source = sourceOf(a)
    setFilesOnAgreement('tab-1', true)
    await source.tabSession?.('tab-1', a)
    // No reading held for the account: nothing to compare, nothing is filed.
    await source.tabReading?.('tab-1', a, frame(41, 12))
    expect(live.get(sessionsOf(h, a))).toBeNull()
    expect(filesOnAgreement('tab-1')).toBe(true)
    // A reading held for it (a local session): a frame that does not agree is refused, one that does is filed and the tab files as any from then on.
    await localSessionOn(a)
    await source.tabReading?.('tab-1', a, frame(41, 12, 3, 72))
    expect(figure(await viewOf(a))).toMatchObject({ 'codex/300:': 52 })
    expect(filesOnAgreement('tab-1')).toBe(true)
    await source.tabReading?.('tab-1', a, frame(41, 12))
    expect(figure(await viewOf(a))).toMatchObject({ 'codex/300:': 41, 'codex/10080:': 12 })
    expect(filesOnAgreement('tab-1')).toBe(false)
  })

  it('a local session\'s limit by model is still there after a machine\'s frame', async () => {
    const a = await addCodexAccount(h, 'A')
    await localSessionOn(a)
    const source = sourceOf(a)
    await source.tabSession?.('tab-1', a)
    await source.tabReading?.('tab-1', a, frame(60, 15))
    const f = figure(await viewOf(a))
    expect(f).toMatchObject({ 'codex/300:': 60, 'codex/10080:': 15 })
    expect(f['codex_spark/300:Spark']).toBe(33)
    // The machine's session ends: the local session's own figure stays as it was (its limit by model with it).
    await source.tabSession?.('tab-1', null)
    expect(live.get(sessionsOf(h, a))?.limits.map((l) => l.limitId)).toEqual(expect.arrayContaining([CODEX_DEFAULT_LIMIT_ID, 'codex_spark']))
  })
})

describe('Claude Code\'s side of a tab\'s usage is not touched by a Codex tab', () => {
  it('no session, reading or status of the tab reaches Claude Code\'s maps or the file they are saved in', async () => {
    const a = await addCodexAccount(h, 'A')
    const source = sourceOf(a)
    await source.tabSession?.('tab-1', a)
    await source.tabReading?.('tab-1', a, frame(41, 12))
    await source.tabStatus?.('tab-1')
    await source.tabSession?.('tab-1', null)
    for (const [name, fn] of Object.entries(claudeSide)) expect(fn, name).not.toHaveBeenCalled()
  })
})
