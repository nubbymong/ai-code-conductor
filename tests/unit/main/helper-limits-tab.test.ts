// A machine's saved copy of the limits on a tab (2.1.3-beta.42, PARI42 PR 8):
// session-signals/helper-status.ts noteHelperLimits, fed with the limits read's
// report (the holder's `limits.report`, or an older holder's field read).
//  - The copy belongs to the folder's sign-in when its accountUuid is the
//    folder's account's uuid, and that sign-in is the tab's when the folder's
//    address, in its canonical form, is the tab's. Either missing or different:
//    neither drawn nor filed, and the tab's account never moves.
//  - An account this computer does not hold shows its limits from the copy.
//  - The copy is one more reading of windowsDrawn, with the age the machine's
//    own clock gives it (now minus at), so a wrong clock there does no harm.
//  - A held account's copy is filed with the copy's own time.
//  - A copy older than the one held replaces nothing; a new start forgets it.
//
// PURE: electron and the fan-out's neighbours are mocked, as in
// statusline-helper-account.test.ts; the account list, the usage read and the
// filing are a stand-in usage source.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import { join } from 'path'
import { createHash } from 'crypto'
import type { AccountUsage, UsageBucket } from '../../../src/shared/usage-types'
import type { RemoteAccountUsage } from '../../../src/main/providers/types'
import type { HelperLimitsReport } from '../../../src/shared/helper-limits'

vi.mock('electron', () => ({ BrowserWindow: class {} }))
vi.mock('../../../src/main/account-color', () => ({ decorateStatuslineWithColour: (d: Record<string, unknown>) => d }))
vi.mock('../../../src/main/background-context', () => ({ isBackgroundContext: () => false }))
vi.mock('../../../src/main/sentinel/index', () => ({ sentinelObserve: () => {} }))
vi.mock('../../../src/main/providers', () => {
  const provider = { deliverStatusline: () => {}, healGlobalStatusline: () => {} }
  const providerMembers = (members: readonly string[]) => (members.includes('deliverStatusline') ? [{ id: 'claude', member: 'deliverStatusline', call: provider.deliverStatusline }] : [])
  return { getProvider: () => provider, tryGetProvider: () => provider, providerMembers }
})
vi.mock('../../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {}, logError: () => {} }))

const { setHelperAccount, moveHelperAccount, noteHelperLimits, noteHelperSignInMethod, dispatchHelperStatus, noteHelperStart, endHelperAccount, _resetHelperUsageForTest } = await import('../../../src/main/session-signals/helper-status')
const { setStatusWindow } = await import('../../../src/main/session-signals/status-post')
const { _resetTabLaunchAccountsForTest, initTabLaunchAccounts, noteTabLaunch } = await import('../../../src/main/remote-helper/tab-launch-account')

const { codexRemoteStatusLine, CODEX_REMOTE_STATUS_KEEP } = await import('../../../src/main/providers/codex/remote-status')
const { keepFields } = await import('../../../src/main/remote-helper/session-files')

const DID = '0123456789abcdef0123456789abcdef'
const NOW = Date.parse('2026-12-22T01:00:00.000Z')
const MINUTE = 60_000
const UUID = '00000000-0000-4000-8000-000000000001'
const OTHER_UUID = '00000000-0000-4000-8000-000000000009'
const SESSION_RESET = '2026-12-22T04:00:00.000Z'
const WEEK_RESET = '2026-12-27T09:00:00.000Z'

/** A report whose copy was read `ageMs` before the machine's `now`, at `skewMs` from this computer's clock. */
function report(over: { email?: string; uuid?: string; copyUuid?: string; ageMs?: number; skewMs?: number; percent?: number; model?: number; extra?: boolean } = {}): HelperLimitsReport {
  const now = NOW + (over.skewMs ?? 0)
  const limit = (group: string, kind: string, percent: number, resetsAt: string, model: string | null = null) => ({ group, kind, percent, resetsAt, severity: 'normal', model })
  return {
    now,
    copy: {
      at: now - (over.ageMs ?? 30 * MINUTE),
      accountUuid: over.copyUuid ?? UUID,
      limits: [
        limit('session', 'session', over.percent ?? 40, SESSION_RESET),
        limit('weekly', 'weekly_all', 20, WEEK_RESET),
        limit('weekly', 'weekly_scoped', over.model ?? 55, WEEK_RESET, 'Model Name'),
      ],
      extra: over.extra === false ? null : { is_enabled: true, utilization: 12, used_credits: 120, monthly_limit: 1000, decimal_places: 2, currency: 'USD' },
    },
    account: { uuid: over.uuid ?? UUID, email: over.email ?? 'me@example.com' },
  }
}

let sent: Array<Record<string, unknown>> = []
const fakeWin = { isDestroyed: () => false, webContents: { send: (_ch: string, payload: Record<string, unknown>) => { sent.push(payload) } } }
let filed: Array<{ tab: string; profile: string; keys: string[]; at: number }> = []
let profiles: Array<{ id: string; accountEmail?: string }> = []
let held: AccountUsage | null = null
const SOURCE: RemoteAccountUsage = {
  profiles: async () => profiles,
  usage: async () => held ?? ({ status: 'error' } as AccountUsage),
  tabCopy: (tab, profile, reading) => { filed.push({ tab, profile, keys: reading.buckets.map((b) => b.key), at: reading.at }) },
}
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)) }
const last = (): Record<string, unknown> => sent[sent.length - 1]
const buckets = (): UsageBucket[] => (last().usageBuckets ?? []) as UsageBucket[]
const shown = () => buckets().map((b) => `${b.key}=${b.percent}`)

beforeEach(() => {
  sent = []
  filed = []
  held = null
  profiles = [{ id: 'profile-work', accountEmail: 'me@example.com' }]
  _resetHelperUsageForTest({ now: () => NOW })
  _resetTabLaunchAccountsForTest()
  setStatusWindow(() => fakeWin as never)
})

async function start(tab: string, email = 'me@example.com'): Promise<void> {
  setHelperAccount(tab, { account: email }, SOURCE)
  noteHelperStart(tab, 'launch', 'machine-1')
  await settle()
}

describe('a copy of an account this computer does not hold', () => {
  it('shows its limits, with their age and the extra usage, and no "not available" note', async () => {
    await start('t1', 'other@example.com')
    expect(last().remoteUsageNotShown).toBe('own-sign-in')
    noteHelperLimits('t1', report({ email: 'Other@Example.com' }), NOW)
    expect(shown()).toEqual(['session:=40', 'weekly_all:=20', 'weekly_scoped:Model Name=55'])
    expect(buckets().every((b) => b.readingAt === NOW - 30 * MINUTE)).toBe(true)
    expect(last().remoteUsageNotShown).toBeUndefined()
    expect(last().rateLimitExtra).toEqual({ enabled: true, utilization: 12, usedUsd: 1.2, limitUsd: 10 })
    expect(last().rateLimitExtraAt).toBe(NOW - 30 * MINUTE)
    expect(filed).toEqual([])
  })

  it('a clock five hours off on the machine gives the true age', async () => {
    await start('t1', 'other@example.com')
    noteHelperLimits('t1', report({ email: 'other@example.com', skewMs: 5 * 60 * MINUTE, ageMs: 12 * MINUTE }), NOW)
    expect(buckets()[0].readingAt).toBe(NOW - 12 * MINUTE)
  })

  it('a reset further ahead than a limit can be is not taken', async () => {
    await start('t1', 'other@example.com')
    const r = report({ email: 'other@example.com' })
    r.copy!.limits[1].resetsAt = '2027-03-01T00:00:00.000Z'
    noteHelperLimits('t1', r, NOW)
    expect(buckets().find((b) => b.key === 'weekly_all:')!.resetsAt).toBe('')
  })
})

describe('both names must agree (5.2)', () => {
  it('a copy whose accountUuid is not the folder\'s account is neither drawn nor filed', async () => {
    await start('t1')
    const before = shown()
    noteHelperLimits('t1', report({ copyUuid: OTHER_UUID }), NOW)
    await settle()
    expect(shown()).toEqual(before)
    expect(filed).toEqual([])
  })

  it('a folder signed in as another address than the tab\'s is neither drawn nor filed, and the tab\'s account does not move', async () => {
    await start('t1')
    noteHelperLimits('t1', report({ email: 'someone@else.example' }), NOW)
    await settle()
    expect(shown()).toEqual([])
    expect(filed).toEqual([])
    expect(sent.some((p) => p.accountEmail === 'someone@else.example')).toBe(false)
  })

  it('a report with no account, or with no copy, draws and files nothing', async () => {
    await start('t1')
    noteHelperLimits('t1', { ...report(), account: null }, NOW)
    noteHelperLimits('t1', { ...report(), copy: null }, NOW)
    await settle()
    expect(shown()).toEqual([])
    expect(filed).toEqual([])
  })

  it('a tab whose account was not read draws nothing', async () => {
    setHelperAccount('t1', { notShown: 'not-read' }, SOURCE)
    noteHelperStart('t1', 'launch', 'machine-1')
    await settle()
    noteHelperLimits('t1', report(), NOW)
    expect(shown()).toEqual([])
  })
})

describe('a held account: the copy is one more reading, filed with its own time', () => {
  it('draws the copy\'s limits beside the held reading and files the copy under the account', async () => {
    held = { profileId: 'profile-work', email: 'me@example.com', name: 'Work', isPrimary: false, active: true, status: 'ok', fetchedAt: NOW - 60 * MINUTE,
      buckets: [{ key: 'session:', label: '5h', group: 'session', percent: 10, resetsAt: SESSION_RESET, severity: 'normal' }] }
    await start('t1')
    noteHelperLimits('t1', report(), NOW)
    await settle()
    expect(shown()).toEqual(['session:=40', 'weekly_all:=20', 'weekly_scoped:Model Name=55'])
    expect(filed).toEqual([{ tab: 't1', profile: 'profile-work', keys: ['session:', 'weekly_all:', 'weekly_scoped:Model Name'], at: NOW - 30 * MINUTE }])
  })

  it('the tab\'s own window stands where it is higher, and a copy its windows contradict is not drawn', async () => {
    await start('t1', 'other@example.com')
    dispatchHelperStatus('t1', { rateLimitCurrent: 61, rateLimitCurrentResets: SESSION_RESET })
    noteHelperLimits('t1', report({ email: 'other@example.com' }), NOW)
    expect(shown()[0]).toBe('session:=61')
    await start('t2', 'other@example.com')
    dispatchHelperStatus('t2', { rateLimitCurrent: 61, rateLimitCurrentResets: '2026-12-22T02:00:00.000Z' })
    noteHelperLimits('t2', report({ email: 'other@example.com' }), NOW)
    expect(shown().join()).not.toContain('Model Name')
  })

  // PARI42 PR 8, review (C4): the newer statement of extra usage wins, on or off.
  describe('extra usage: the newer statement wins, on or off', () => {
    const heldWith = (enabled: boolean, ageMs: number): AccountUsage => ({
      profileId: 'profile-work', email: 'me@example.com', name: 'Work', isPrimary: false, active: true, status: 'ok', fetchedAt: NOW - ageMs,
      buckets: [{ key: 'session:', label: '5h', group: 'session', percent: 10, resetsAt: SESSION_RESET, severity: 'normal' }],
      credits: { currency: 'USD', used: 9, limit: 10, remaining: 1, enabled },
    })
    const off = (r: HelperLimitsReport): HelperLimitsReport => ({ ...r, copy: { ...r.copy!, extra: { is_enabled: false, utilization: null, used_credits: null, monthly_limit: null, decimal_places: null, currency: null } } })
    const extra = () => last().rateLimitExtra as { enabled: boolean }

    it('a reading a minute old that says off beats a copy five hours old that says on', async () => {
      held = heldWith(false, MINUTE)
      await start('t1')
      noteHelperLimits('t1', report({ ageMs: 5 * 60 * MINUTE }), NOW)
      await settle()
      expect(extra().enabled).toBe(false)
      expect(last().rateLimitExtraAt).toBeUndefined()
    })

    it('a copy a minute old that says off beats a reading five hours old that says on', async () => {
      held = heldWith(true, 5 * 60 * MINUTE)
      await start('t1')
      noteHelperLimits('t1', off(report({ ageMs: MINUTE })), NOW)
      await settle()
      expect(extra().enabled).toBe(false)
    })

    it('control: a copy a minute old that says on beats a reading five hours old that says off', async () => {
      held = heldWith(false, 5 * 60 * MINUTE)
      await start('t1')
      noteHelperLimits('t1', report({ ageMs: MINUTE }), NOW)
      await settle()
      expect(extra().enabled).toBe(true)
      expect(last().rateLimitExtraAt).toBe(NOW - MINUTE)
    })

    // Credits of their own time (creditsFetchedAt: a tab at work holds them so) compete at that time, on or off, never the
    // figure's, and what is drawn carries it.
    const owned = (enabled: boolean, figureAgeMs: number, creditsAgeMs: number): AccountUsage =>
      ({ ...heldWith(enabled, figureAgeMs), creditsFetchedAt: NOW - creditsAgeMs, credits: { currency: 'USD', used: 1, limit: 10, remaining: 9, enabled } })
    const at = () => last().rateLimitExtraAt

    it.each([
      ['on, read a minute ago, beats a copy two hours old that says off', true, MINUTE, 'off', 120 * MINUTE, true, 10, MINUTE],
      ['on, read a minute ago, beats a copy five hours old that says on', true, MINUTE, 'on', 5 * 60 * MINUTE, true, 10, MINUTE],
      ['on, read five hours ago, gives way to a copy a minute old that says on', true, 5 * 60 * MINUTE, 'on', MINUTE, true, 12, MINUTE],
      ['on, read five hours ago, gives way to a copy a minute old that says off', true, 5 * 60 * MINUTE, 'off', MINUTE, false, null, null],
      ['off, read a minute ago, beats a copy five hours old that says on', false, MINUTE, 'on', 5 * 60 * MINUTE, false, null, null],
      ['off, read five hours ago, gives way to a copy a minute old that says on', false, 5 * 60 * MINUTE, 'on', MINUTE, true, 12, MINUTE],
    ] as const)('credits of their own time that say %s', async (_name, on, creditsAge, copySays, copyAge, shownOn, percent, shownAge) => {
      // The figure's own time is the other way round from the credits', and younger than the copy where the credits are old,
      // so a rule that reads the figure's time picks another winner.
      held = owned(on, creditsAge === MINUTE ? 8 * 60 * MINUTE : MINUTE / 6, creditsAge)
      await start('t1')
      const copy = report({ ageMs: copyAge })
      noteHelperLimits('t1', copySays === 'off' ? off(copy) : copy, NOW)
      await settle()
      expect(extra().enabled).toBe(shownOn)
      if (percent !== null) expect((extra() as { utilization?: number }).utilization).toBe(percent)
      expect(at()).toBe(shownAge === null ? undefined : NOW - shownAge)
    })

    it('a copy with no extra usage object says nothing: the reading\'s statement stands', async () => {
      held = heldWith(true, 5 * 60 * MINUTE)
      await start('t1')
      noteHelperLimits('t1', report({ ageMs: MINUTE, extra: false }), NOW)
      await settle()
      expect(extra().enabled).toBe(true)
    })
  })

  it('a copy older than the one held replaces nothing', async () => {
    await start('t1', 'other@example.com')
    noteHelperLimits('t1', report({ email: 'other@example.com', ageMs: 5 * MINUTE, model: 60 }), NOW)
    noteHelperLimits('t1', report({ email: 'other@example.com', ageMs: 50 * MINUTE, model: 90 }), NOW)
    expect(shown()).toContain('weekly_scoped:Model Name=60')
    expect(buckets()[0].readingAt).toBe(NOW - 5 * MINUTE)
  })

  it('a new start of the tab forgets the copy', async () => {
    await start('t1', 'other@example.com')
    noteHelperLimits('t1', report({ email: 'other@example.com' }), NOW)
    endHelperAccount('t1', true)
    await start('t1', 'other@example.com')
    expect(shown()).toEqual([])
    expect(last().remoteUsageNotShown).toBe('own-sign-in')
  })
})

// PARI42 PR 8, review (focus 1): an attach takes the account its session was launched on, and a copy is then judged by that
// account's own address: this computer's for an account it holds, else the one-way digest the launch kept of it. With neither
// there is no copy. The start's read names the folder's account of now. Each report here arrives after the attach is applied,
// as the holder's answer does.
describe('after an attach moves the account, a copy is judged by the launch account alone', () => {
  async function attach(tab: string, email: string): Promise<void> {
    setHelperAccount(tab, { account: email }, SOURCE)
    noteHelperStart(tab, 'attach', DID)
    await settle()
  }

  it('a launch on an account with no address here: the folder\'s present account\'s copy is neither drawn nor filed under it', async () => {
    profiles = [{ id: 'profile-aaaaaaaa', accountEmail: 'me@example.com' }, { id: 'profile-bbbbbbbb' }]
    noteTabLaunch('tab-a', DID, 'profile-bbbbbbbb')
    await attach('tab-a', 'me@example.com')
    noteHelperLimits('tab-a', report(), NOW)
    await settle()
    expect(shown()).toEqual([])
    expect(filed).toEqual([])
    expect(sent.some((p) => (p.rateLimitExtra as { enabled?: boolean } | undefined)?.enabled === true)).toBe(false)
  })

  it('a launch record that names no account: the "not available" note stays, and nothing of the folder\'s copy is drawn', async () => {
    noteTabLaunch('tab-b', DID, null)
    await attach('tab-b', 'me@example.com')
    noteHelperLimits('tab-b', report(), NOW)
    await settle()
    expect(last().remoteUsageNotShown).toBe('own-sign-in')
    expect(shown()).toEqual([])
    expect(filed).toEqual([])
  })

  /** A launch on an account this computer does not hold, let go of with its session running on. */
  async function launchedElsewhere(tab: string, email: string): Promise<void> {
    profiles = []
    setHelperAccount(tab, { account: email }, SOURCE)
    noteHelperStart(tab, 'launch', DID)
    await settle()
    endHelperAccount(tab, true)
    sent = []
  }

  it('a session launched on an account not held here shows its copy again after an attach', async () => {
    await launchedElsewhere('tab-c', 'First@Example.com')
    await attach('tab-c', 'first@example.com')
    noteHelperLimits('tab-c', report({ email: ' first@example.COM ' }), NOW)
    await settle()
    expect(shown()).toContain('weekly_scoped:Model Name=55')
    expect(last().remoteUsageNotShown).toBeUndefined()
    expect((last().rateLimitExtra as { enabled?: boolean }).enabled).toBe(true)
  })

  it('and no other account\'s: the folder signed in as another since the launch', async () => {
    await launchedElsewhere('tab-f', 'first@example.com')
    await attach('tab-f', 'second@example.com')
    noteHelperLimits('tab-f', report({ email: 'second@example.com' }), NOW)
    await settle()
    expect(shown()).toEqual([])
    expect(last().remoteUsageNotShown).toBe('own-sign-in')
    expect(sent.some((p) => (p.rateLimitExtra as { enabled?: boolean } | undefined)?.enabled === true)).toBe(false)
  })

  it('an account held at the launch and removed from this computer since is known by the same digest', async () => {
    setHelperAccount('tab-g', { account: 'me@example.com' }, SOURCE)
    noteHelperStart('tab-g', 'launch', DID)
    await settle()
    endHelperAccount('tab-g', true)
    profiles = []
    sent = []
    await attach('tab-g', 'me@example.com')
    noteHelperLimits('tab-g', report(), NOW)
    await settle()
    expect(shown()).toContain('weekly_scoped:Model Name=55')
  })

  // A held profile can sign in as another account after the launch, here and in the machine's folder alike: the kept session still
  // runs on the first account, so neither account's copy is its own.
  it.each([
    ['the folder reads the same new account', 'second@example.com'],
    ['the folder reads another account', 'third@example.com'],
  ])('a profile that has signed in as another since the launch gives no copy, when %s', async (_name, folder) => {
    profiles = [{ id: 'profile-work', accountEmail: 'first@example.com' }]
    setHelperAccount('tab-j', { account: 'first@example.com' }, SOURCE)
    noteHelperStart('tab-j', 'launch', DID)
    await settle()
    endHelperAccount('tab-j', true)
    profiles = [{ id: 'profile-work', accountEmail: 'second@example.com' }]
    sent = []
    filed = []
    await attach('tab-j', folder)
    noteHelperLimits('tab-j', report({ email: 'second@example.com' }), NOW)
    await settle()
    expect(shown()).toEqual([])
    expect(filed).toEqual([])
  })

  it('a copy that came before the attach, of the profile\'s new account, is dropped by it', async () => {
    profiles = [{ id: 'profile-work', accountEmail: 'first@example.com' }]
    setHelperAccount('tab-k', { account: 'first@example.com' }, SOURCE)
    noteHelperStart('tab-k', 'launch', DID)
    await settle()
    endHelperAccount('tab-k', true)
    profiles = [{ id: 'profile-work', accountEmail: 'second@example.com' }]
    setHelperAccount('tab-k', { account: 'second@example.com' }, SOURCE)
    await settle()
    noteHelperLimits('tab-k', report({ email: 'second@example.com' }), NOW)
    expect(shown()).toContain('weekly_scoped:Model Name=55') // the start's read, until the attach is known
    noteHelperStart('tab-k', 'attach', DID)
    await settle()
    expect(shown()).toEqual([])
  })

  it('a profile still signed in as it was at the launch gives its copy, whatever the folder reads now', async () => {
    profiles = [{ id: 'profile-work', accountEmail: 'first@example.com' }]
    setHelperAccount('tab-l', { account: 'first@example.com' }, SOURCE)
    noteHelperStart('tab-l', 'launch', DID)
    await settle()
    endHelperAccount('tab-l', true)
    sent = []
    filed = []
    await attach('tab-l', 'second@example.com')
    noteHelperLimits('tab-l', report({ email: 'first@example.com' }), NOW)
    await settle()
    expect(shown()).toContain('weekly_scoped:Model Name=55')
    expect(filed.map((f) => f.profile)).toEqual(['profile-work'])
  })

  // A /login typed in the session moves the tab and writes its launch again, so the new account's copy is not refused at the
  // next attach.
  it('a sign-in in the session writes the launch again: the new account\'s copy is taken after an attach', async () => {
    profiles = [{ id: 'profile-work', accountEmail: 'first@example.com' }, { id: 'profile-home', accountEmail: 'home@example.com' }]
    setHelperAccount('tab-m', { account: 'first@example.com' }, SOURCE)
    noteHelperStart('tab-m', 'launch', DID)
    await settle()
    expect(moveHelperAccount('tab-m', { account: 'home@example.com' }, SOURCE, DID)).toBe('moved')
    await settle()
    endHelperAccount('tab-m', true)
    sent = []
    filed = []
    await attach('tab-m', 'first@example.com')
    noteHelperLimits('tab-m', report({ email: 'home@example.com' }), NOW)
    await settle()
    expect(shown()).toContain('weekly_scoped:Model Name=55')
    expect(filed.map((f) => f.profile)).toEqual(['profile-home'])
  })

  describe('what the launch keeps on disk of the address', () => {
    const PREFIX = 'ccc-limits-tab-'
    let dir = ''
    let file = ''
    beforeEach(() => {
      dir = fs.mkdtempSync(join(os.tmpdir(), PREFIX))
      file = join(dir, 'tab-launch-accounts.json')
      initTabLaunchAccounts({ file: () => file, now: () => NOW })
    })
    afterEach(() => {
      _resetTabLaunchAccountsForTest()
      // TEST CLEANUP GUARD: this suite's own temp folder only.
      if (dir && dir.includes(PREFIX)) fs.rmSync(dir, { recursive: true, force: true })
    })

    it('a one-way digest with a fixed text in front, never the address, and the next run reads it', async () => {
      await launchedElsewhere('tab-h', 'First@Example.com')
      const text = fs.readFileSync(file, 'utf8')
      expect(text).not.toMatch(/@|first|example/i)
      const kept = (JSON.parse(text) as { tabs: Array<Record<string, unknown>> }).tabs[0]
      expect(Object.keys(kept).sort()).toEqual(['addressDigest', 'at', 'machineId', 'profileId', 'tabId'])
      expect(kept.addressDigest).toMatch(/^[0-9a-f]{64}$/)
      expect(kept.addressDigest).not.toBe(createHash('sha256').update('first@example.com').digest('hex'))
      initTabLaunchAccounts({ file: () => file, now: () => NOW }) // the app started again
      await attach('tab-h', 'first@example.com')
      noteHelperLimits('tab-h', report({ email: 'first@example.com' }), NOW)
      await settle()
      expect(shown()).toContain('weekly_scoped:Model Name=55')
    })

    it('a record written before the digest (a session kept from an earlier version) gives no copy', async () => {
      fs.writeFileSync(file, JSON.stringify({ version: 1, tabs: [{ tabId: 'tab-i', machineId: DID, profileId: null, at: NOW }] }))
      initTabLaunchAccounts({ file: () => file, now: () => NOW })
      profiles = []
      await attach('tab-i', 'first@example.com')
      noteHelperLimits('tab-i', report({ email: 'first@example.com' }), NOW)
      await settle()
      expect(shown()).toEqual([])
      expect(last().remoteUsageNotShown).toBe('own-sign-in')
    })
  })

  it('a copy that came before the attach was applied is filed under the launch account when it agrees with it', async () => {
    profiles = [{ id: 'profile-work', accountEmail: 'me@example.com' }, { id: 'profile-home', accountEmail: 'home@example.com' }]
    noteTabLaunch('tab-e', DID, 'profile-home')
    setHelperAccount('tab-e', { account: 'me@example.com' }, SOURCE)
    noteHelperLimits('tab-e', report({ email: 'home@example.com' }), NOW)
    await settle()
    noteHelperStart('tab-e', 'attach', DID)
    await settle()
    expect(filed.map((f) => f.profile)).toEqual(['profile-home'])
  })

  it('control: a launch on a held account with an address here takes that account\'s copy, and files it there', async () => {
    profiles = [{ id: 'profile-work', accountEmail: 'me@example.com' }, { id: 'profile-home', accountEmail: 'home@example.com' }]
    noteTabLaunch('tab-d', DID, 'profile-home')
    await attach('tab-d', 'me@example.com')
    noteHelperLimits('tab-d', report({ email: 'home@example.com' }), NOW)
    await settle()
    expect(shown()).toContain('weekly_scoped:Model Name=55')
    expect(filed.map((f) => f.profile)).toEqual(['profile-home'])
  })
})

// PARI42 PR 8, review (focus 2): the age of a machine's report is its own, from the whole path: the helper's status through the
// provider's mapping to the strip and to the account's figure. An old report never poses as read now.
describe('the age of a report reaches the strip and the account\'s figure', () => {
  const TEN_HOURS = 10 * 60 * MINUTE
  const HOST_NOW = NOW - 5 * 60 * MINUTE
  const iso = (t: number) => new Date(t).toISOString()
  const WEEK_S = Math.floor(Date.parse(WEEK_RESET) / 1000)
  /** A status as the helper posts it: the account's own report (a weekly window) or one limit by name only. */
  const posted = (at: string | undefined, named = false) => codexRemoteStatusLine(keepFields({
    model: 'gpt-5.5',
    now: HOST_NOW,
    reports: [named
      ? { id: 'codex_other', name: 'A model', at, primary: { used: 90, minutes: 10080, resets: WEEK_S } }
      : { id: 'codex', at, secondary: { used: 40, minutes: 10080, resets: WEEK_S } }],
  }, CODEX_REMOTE_STATUS_KEEP), NOW)!
  /** When each filed frame says it was read. */
  let read: Array<Array<number | undefined>> = []
  const FILING: RemoteAccountUsage = { ...SOURCE, tabReading: (_t, _p, frame) => { read.push(frame.map((b) => b.readingAt)) } }
  beforeEach(() => { read = [] })

  async function begin(tab: string, kind: 'launch' | 'attach'): Promise<void> {
    setHelperAccount(tab, { account: 'me@example.com' }, FILING)
    noteHelperStart(tab, kind, DID)
    await settle()
  }

  it('on a launch: ten hours old is shown and filed as ten hours old', async () => {
    await begin('tab-old', 'launch')
    dispatchHelperStatus('tab-old', posted(iso(HOST_NOW - TEN_HOURS)))
    await settle()
    // The frame's own delivery (a later one, after the account's reading, carries the account fields alone).
    expect(sent.filter((p) => p.rateLimitWeekly !== undefined).map((p) => p.rateLimitsAt)).toEqual([NOW - TEN_HOURS])
    expect(buckets().map((b) => b.readingAt)).toEqual([NOW - TEN_HOURS])
    expect(read).toEqual([[NOW - TEN_HOURS]])
  })

  it('on an attach: the kept status with only a limit by name is held, of a time not known', async () => {
    await begin('tab-kept', 'attach')
    dispatchHelperStatus('tab-kept', posted(iso(HOST_NOW - TEN_HOURS), true))
    await settle()
    expect(buckets().map((b) => b.key)).toEqual(['codex_other/10080:A model'])
    expect(buckets().every((b) => b.timeUnknown === true && b.readingAt === undefined)).toBe(true)
    expect(read).toEqual([])
  })

  it('a status with only a limit by name, held before the start\'s kind is known, is released with its own time', async () => {
    setHelperAccount('tab-early', { account: 'me@example.com' }, FILING)
    dispatchHelperStatus('tab-early', posted(iso(HOST_NOW - TEN_HOURS), true))
    noteHelperStart('tab-early', 'launch', DID)
    await settle()
    expect(buckets().map((b) => b.readingAt)).toEqual([NOW - TEN_HOURS])
    expect(read).toEqual([])
  })

  // The pair alone, with no list of limits by name beside it to give a time of its own: the tab's own window takes the pair's.
  it('a pair the machine dated is the tab\'s own window of that time, drawn and filed', async () => {
    held = {
      profileId: 'profile-work', email: 'me@example.com', name: 'Work', isPrimary: false, active: true, status: 'ok', fetchedAt: NOW - 2 * TEN_HOURS,
      buckets: [{ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 10, resetsAt: WEEK_RESET, severity: 'normal' }],
    } as AccountUsage
    await begin('tab-pair', 'launch')
    dispatchHelperStatus('tab-pair', { rateLimitWeekly: 40, rateLimitWeeklyResets: WEEK_RESET, rateLimitsAt: NOW - TEN_HOURS })
    await settle()
    expect(shown()).toEqual(['weekly_all:=40'])
    expect(buckets().map((b) => b.readingAt)).toEqual([NOW - TEN_HOURS])
    expect(read).toEqual([[NOW - TEN_HOURS]])
  })

  it('a report with no time is drawn as of a time not known, and filed nowhere', async () => {
    await begin('tab-notime', 'launch')
    dispatchHelperStatus('tab-notime', posted(undefined))
    await settle()
    expect(last().windowsTimeUnknown).toBe(true)
    expect(last().rateLimitsAt).toBeUndefined()
    expect(buckets().every((b) => b.timeUnknown === true && b.readingAt === undefined)).toBe(true)
    expect(read).toEqual([])
  })
})

// PARI42 PR 8 (D31, D32, D15): what a machine's session reports of its limits by name and its credits (the provider's mapping,
// `machineLimits` and `machineCredits`) reaches the strip, whether or not this computer holds the account; a payload's own names
// stay dropped. How its sign-in pays reaches the tab as `remoteSignInMethod`.
describe('the limits, credits and sign-in method a machine reports for a tab (PARI42 PR 8)', () => {
  const bucket = (key: string, percent: number, readingAt = NOW): UsageBucket => ({ key, label: key, group: 'session', percent, resetsAt: SESSION_RESET, severity: 'normal', readingAt })
  const machineLine = {
    model: 'gpt-5.5', rateLimitCurrent: 12, rateLimitCurrentResets: SESSION_RESET,
    machineLimits: [bucket('codex/300:', 12), bucket('codex_other/300:A model', 90, NOW - MINUTE)],
    machineCredits: { hasCredits: true, unlimited: false, balance: 12.5 },
  }

  it('a tab on the machine\'s own sign-in shows the limits its session reports, by name, and its credits', async () => {
    profiles = []
    await start('tab-own', 'other@example.com')
    dispatchHelperStatus('tab-own', machineLine)
    await settle()
    expect(shown()).toEqual(['codex/300:=12', 'codex_other/300:A model=90'])
    expect(buckets().map((b) => b.readingAt)).toEqual([NOW, NOW - MINUTE])
    expect(last().remoteUsageNotShown).toBeUndefined()
    expect(last().allowanceCredits).toEqual({ hasCredits: true, unlimited: false, balance: 12.5 })
    expect(filed).toEqual([])
  })

  it('a frame held as not known to be new marks the reported limits\' time as not known', async () => {
    profiles = []
    setHelperAccount('tab-held', { account: 'other@example.com' }, SOURCE)
    dispatchHelperStatus('tab-held', machineLine)
    await settle()
    expect(buckets().map((b) => b.timeUnknown)).toEqual([true, true])
    expect(buckets().some((b) => b.readingAt !== undefined)).toBe(false)
  })

  it('a payload that names the strip\'s own fields itself sets neither', async () => {
    profiles = []
    await start('tab-host', 'other@example.com')
    dispatchHelperStatus('tab-host', { model: 'm', usageBuckets: [bucket('x:', 1)], allowanceCredits: { hasCredits: true, unlimited: true, balance: 1 }, remoteSignInMethod: 'apiKey' })
    expect(last().allowanceCredits).toBeUndefined()
    expect(last().remoteSignInMethod).toBeUndefined()
    expect(shown()).toEqual([])
  })

  it('how the machine\'s sign-in pays reaches the tab', async () => {
    await start('tab-key')
    noteHelperSignInMethod('tab-key', 'apiKey')
    expect(last().remoteSignInMethod).toBe('apiKey')
  })

  // The read is of the account the start found, and may land after a /login in the session has moved the tab to another.
  it('a start\'s late answer of how the sign-in pays is dropped for a tab that moved since that start', async () => {
    profiles = [{ id: 'profile-work', accountEmail: 'me@example.com' }, { id: 'profile-home', accountEmail: 'home@example.com' }]
    await start('tab-moved')
    expect(moveHelperAccount('tab-moved', { account: 'home@example.com' }, SOURCE, DID)).toBe('moved')
    await settle()
    const before = sent.length
    noteHelperSignInMethod('tab-moved', 'apiKey')
    expect(sent.length).toBe(before)
    expect(sent.some((p) => p.remoteSignInMethod !== undefined)).toBe(false)
    // The next start reads it again, and its answer is taken.
    await start('tab-moved', 'home@example.com')
    noteHelperSignInMethod('tab-moved', 'account')
    expect(last().remoteSignInMethod).toBe('account')
  })
})
