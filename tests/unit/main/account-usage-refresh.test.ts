// Refresh (owner, 12 Dec 2026): one account's usage read now, on the user's
// ask, outside the background checker's pacing, only while the account says
// No reading since reset. One function in main decides all of it
// (usage/account-usage.ts readUsageOnAsk):
//  - the request: a store and an id in that store's shape, exact keys;
//  - only an active account, not in use, whose held reading is in the state;
//  - one read per account at a time (a second ask gets the first's answer),
//    and at most one per minute;
//  - nothing while a rate limit pauses the host;
//  - never a sign-in renewal, and never a sign-in the service refused sent
//    again: either is said as lapsed, and the line offers Sign in until the
//    sign-in is written again;
//  - a reading is stored whole and counted into the history, and the
//    checker is told, so it does not read the account again inside its
//    interval;
//  - a registry account's is the background check's own read: a failure
//    feeds its host's back-off, and one that sent nothing counts for nothing;
//  - the state is judged as the card judges it (cards.ts canRefresh).
// No process starts and nothing goes on the network: https is faked, every
// folder is a temp one, and every figure is synthetic.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as nodeOs from 'node:os'
import * as path from 'node:path'
import type { AccountProfile } from '../../../src/shared/account-types'
import type { UsageBucket } from '../../../src/shared/usage-types'
import type { ProviderAccountUsageView } from '../../../src/shared/providers'

const h = vi.hoisted(() => ({
  root: '',
  profiles: [] as AccountProfile[],
  disk: {} as Record<string, unknown>,
  sessions: new Map<string, string[]>(),
  usageStatus: 200,
  body: '',
  requests: [] as string[],
  /** Each answer waits for this before it is sent (null: at once). */
  gate: null as Promise<void> | null,
}))

vi.mock('../../../src/main/account-profiles', () => ({
  listProfiles: () => h.profiles,
  getProfileConfigDir: (id: string) => path.join(h.root, 'homes', id),
  profileClaudeConfigDir: (id: string) => path.join(h.root, 'homes', id, '.claude'),
  readProfileAccountEmail: () => null,
  readProfilesStrict: () => h.profiles,
}))
vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  const homedir = () => path.join(h.root, 'home')
  return { ...real, homedir, default: { ...real, homedir } }
})
vi.mock('../../../src/main/claude-account-identity', () => ({
  isProfileInUseByLiveSession: () => false,
  sessionsOnProfile: (id: string) => h.sessions.get(id) ?? [],
  getClaudeProfileId: () => undefined,
  noteRemoteSessionProfile: () => {},
  remoteSessionsOnProfile: () => [],
}))
vi.mock('../../../src/main/usage/usage-snapshots', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/usage/usage-snapshots')>()
  const history = await import('../../../src/main/usage/usage-history')
  return {
    ...real,
    loadSnapshots: () => real.parseSnapshots(JSON.parse(JSON.stringify(h.disk))),
    // As the real one: the history is told, then the file written.
    saveSnapshots: (m: Map<string, { buckets: UsageBucket[]; fetchedAt: number }>) => { history.noteProfileReadings(m); h.disk = JSON.parse(JSON.stringify(Object.fromEntries(m))); return true },
  }
})
vi.mock('../../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {} }))
vi.mock('https', () => {
  const request = (opts: { path?: string }, cb: (res: unknown) => void) => {
    h.requests.push(String(opts?.path ?? ''))
    const res = {
      statusCode: h.usageStatus,
      headers: {},
      on: (ev: string, fn: (arg?: unknown) => void) => { if (ev === 'data') fn(h.body); if (ev === 'end') fn(); return res },
    }
    void (h.gate ?? Promise.resolve()).then(() => cb(res))
    return { on: () => ({}), write: () => {}, end: () => {}, destroy: () => {}, setTimeout: () => {} }
  }
  return { default: { request }, request }
})

const usage = await import('../../../src/main/usage/account-usage')
// The neutral usage module reads Anthropic's usage through the package's own reader (HDEF39 PR 2).
;(await import('../../../src/main/usage/account-usage')).setClaudeUsageRead((await import('../../../src/main/providers/claude/usage-read')).claudeUsageRead)
const history = await import('../../../src/main/usage/usage-history')
const { usageHostPauses, USAGE_HOST } = await import('../../../src/main/usage/usage-rate-limit')
const {
  readUsageOnAsk, usageAskOf, accountUsageNow, setProviderUsageSource, setClaudeAccountDataAllowed, setLiveUsageSessionReports,
  _resetLiveUsageForTest, _resetSnapshotsForTest, _resetUsageCheckerForTest, _resetAskedReadsForTest, _usageCheckerForTest, ASKED_READ_FLOOR_MS, PROVIDER_USAGE_HOST, markRunUsed,
} = usage

const P = 'profile-refresh01-a1b2c3'
const Q = 'profile-refresh02-d4e5f6'
const ACCT = 'acct-0123456789abcdef'
const HOUR = 3_600_000
const iso = (t: number) => new Date(t).toISOString()
const week = (percent: number, resetsAt: number): UsageBucket => ({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent, resetsAt: iso(resetsAt), severity: 'normal' })

function writeCreds(id: string, expiresAt: number): string {
  const file = path.join(h.root, 'homes', id, '.claude', '.credentials.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ claudeAiOauth: { accessToken: 'at-synthetic', refreshToken: 'rt-synthetic', expiresAt } }))
  return file
}
/** The account's held reading: its week at `percent`, resetting at `resetsAt`. */
function held(id: string, percent: number, resetsAt: number, at: number = Date.now() - 4 * 86_400_000): void {
  h.disk = { ...h.disk, [id]: { buckets: [week(percent, resetsAt)], fetchedAt: at } }
}
/** The host's answer: the week at `percent`, resetting in a week. */
function answers(percent: number): void {
  h.body = JSON.stringify({ seven_day: { utilization: percent, resets_at: iso(Date.now() + 7 * 86_400_000) } })
}
const PAST = () => Date.now() - 2 * HOUR
const AHEAD = () => Date.now() + 2 * 86_400_000

const PREFIX = 'ccc-usage-refresh-'
beforeEach(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(nodeOs.tmpdir(), PREFIX)))
  h.profiles = [{ id: P, name: 'R', accountEmail: 'r@example.test', createdAt: 1 }, { id: Q, name: 'S', accountEmail: 's@example.test', createdAt: 2 }]
  h.disk = {}
  h.sessions.clear()
  h.usageStatus = 200
  h.requests = []
  h.gate = null
  answers(12)
  setClaudeAccountDataAllowed(() => true)
  setLiveUsageSessionReports(null)
  setProviderUsageSource(null)
  _resetLiveUsageForTest()
  _resetSnapshotsForTest()
  _resetUsageCheckerForTest()
  _resetAskedReadsForTest()
  history._setUsageHistoryForTest(new history.UsageHistoryStore(() => path.join(h.root, 'usage-history.json')))
})
afterEach(() => {
  vi.useRealTimers()
  _resetUsageCheckerForTest()
  _resetSnapshotsForTest()
  _resetAskedReadsForTest()
  setProviderUsageSource(null)
  history._setUsageHistoryForTest(null)
  // TEST CLEANUP GUARD: this suite's own temp folder only.
  if (h.root && path.basename(h.root).startsWith(PREFIX)) fs.rmSync(h.root, { recursive: true, force: true })
})

describe('the request Refresh takes', () => {
  it('a store and an id of that store, exact keys; anything else is refused before anything is read', async () => {
    expect(usageAskOf({ source: 'profile', id: P })).toEqual({ source: 'profile', id: P })
    expect(usageAskOf({ source: 'registry', id: ACCT })).toEqual({ source: 'registry', id: ACCT })
    for (const bad of [null, [], 'x', { source: 'profile' }, { source: 'profile', id: P, extra: 1 }, { source: 'registry', id: P.toUpperCase() }, { source: 'other', id: P }, { source: 'profile', id: '../x' }]) {
      expect(usageAskOf(bad), JSON.stringify(bad)).toBeNull()
      expect(await readUsageOnAsk(bad)).toMatchObject({ ok: false, code: 'invalid' })
    }
    expect(await readUsageOnAsk({ source: 'profile', id: 'profile-unknown01-a1b2c3' })).toMatchObject({ ok: false, code: 'not-found' })
    expect(h.requests).toEqual([])
  })
})

describe('an app profile', () => {
  it('in the state: read now, stored whole, counted into the history, and the checker told', async () => {
    writeCreds(P, Date.now() + HOUR)
    held(P, 96, PAST())
    const r = await readUsageOnAsk({ source: 'profile', id: P })
    expect(r).toMatchObject({ ok: true, outcome: 'read' })
    expect(h.requests).toEqual(['/api/oauth/usage'])
    if (!r.ok) throw new Error('refused')
    expect(r.usage?.buckets.find((b) => b.key === 'weekly_all:')?.percent).toBe(12)
    expect((h.disk[P] as { buckets: UsageBucket[] }).buckets.map((b) => b.key)).toEqual(['weekly_all:'])
    expect(history.usageHistory().answer().find((a) => a.id === P)?.weekly.map((p) => p.percent)).toEqual([12])
    expect(_usageCheckerForTest().dueAt(P)).toBeGreaterThan(Date.now() + 2 * HOUR)
  })

  it('not in the state (its week still ahead), parked, or in use: nothing read, its present view answered', async () => {
    writeCreds(P, Date.now() + HOUR)
    held(P, 40, AHEAD(), Date.now() - HOUR)
    expect(await readUsageOnAsk({ source: 'profile', id: P })).toMatchObject({ ok: true, outcome: 'not-in-state', usage: { profileId: P } })
    // In the state from here: held again.
    held(P, 96, PAST())
    _resetSnapshotsForTest()
    h.profiles = [{ ...h.profiles[0], active: false }]
    expect(await readUsageOnAsk({ source: 'profile', id: P })).toMatchObject({ ok: true, outcome: 'not-in-state' })
    h.profiles = [{ ...h.profiles[0], active: true }, { id: Q, name: 'S', accountEmail: 's@example.test', createdAt: 2 }]
    h.sessions.set(P, ['s1'])
    expect(await readUsageOnAsk({ source: 'profile', id: P })).toMatchObject({ ok: true, outcome: 'not-in-state' })
    // No reading held at all: nothing to say is past its reset.
    h.sessions.clear()
    expect(await readUsageOnAsk({ source: 'profile', id: Q })).toMatchObject({ ok: true, outcome: 'not-in-state' })
    expect(h.requests).toEqual([])
  })

  // 2.1.3-beta.45 (#904): a reading over 6 hours old is one to read again,
  // its week still ahead or used up; in use or parked, never.
  it('an old reading: read now, a used-up week too; in use or parked, nothing', async () => {
    writeCreds(P, Date.now() + HOUR)
    for (const percent of [40, 100]) {
      held(P, percent, AHEAD(), Date.now() - 7 * HOUR)
      _resetSnapshotsForTest()
      _resetAskedReadsForTest()
      h.requests = []
      expect(await readUsageOnAsk({ source: 'profile', id: P }), String(percent)).toMatchObject({ ok: true, outcome: 'read' })
      expect(h.requests).toEqual(['/api/oauth/usage'])
    }
    held(P, 40, AHEAD(), Date.now() - 7 * HOUR)
    _resetSnapshotsForTest()
    _resetAskedReadsForTest()
    h.requests = []
    h.sessions.set(P, ['s1'])
    expect(await readUsageOnAsk({ source: 'profile', id: P })).toMatchObject({ ok: true, outcome: 'not-in-state' })
    h.sessions.clear()
    h.profiles = [{ ...h.profiles[0], active: false }]
    expect(await readUsageOnAsk({ source: 'profile', id: P })).toMatchObject({ ok: true, outcome: 'not-in-state' })
    expect(h.requests).toEqual([])
  })

  it('a reading with no account-wide weekly window (its 5h window alone, past its reset): not in the state, as the card judges it (cards.ts canRefresh)', async () => {
    writeCreds(P, Date.now() + HOUR)
    h.disk = { [P]: { buckets: [{ key: 'session:', label: '5h', group: 'session', percent: 80, resetsAt: iso(PAST()), severity: 'normal' }], fetchedAt: Date.now() - 4 * HOUR } }
    expect(await readUsageOnAsk({ source: 'profile', id: P })).toMatchObject({ ok: true, outcome: 'not-in-state' })
    expect(h.requests).toEqual([])
  })

  it('one read at a time: a second ask while one runs gets its answer, and sends nothing', async () => {
    writeCreds(P, Date.now() + HOUR)
    held(P, 96, PAST())
    let open = () => {}
    h.gate = new Promise<void>((res) => { open = res })
    const first = readUsageOnAsk({ source: 'profile', id: P })
    const second = readUsageOnAsk({ source: 'profile', id: P })
    open()
    const [a, b] = await Promise.all([first, second])
    expect(a).toBe(b)
    expect(h.requests).toHaveLength(1)
  })

  it('at most one read per minute: a failed read is not tried again sooner', async () => {
    writeCreds(P, Date.now() + HOUR)
    held(P, 96, PAST())
    h.usageStatus = 500
    const t0 = Date.now()
    expect(await readUsageOnAsk({ source: 'profile', id: P }, t0)).toMatchObject({ ok: true, outcome: 'unavailable' })
    expect(await readUsageOnAsk({ source: 'profile', id: P }, t0 + ASKED_READ_FLOOR_MS - 1)).toMatchObject({ ok: true, outcome: 'too-soon' })
    expect(h.requests).toHaveLength(1)
    h.usageStatus = 200
    expect(await readUsageOnAsk({ source: 'profile', id: P }, t0 + ASKED_READ_FLOOR_MS)).toMatchObject({ ok: true, outcome: 'read' })
    expect(h.requests).toHaveLength(2)
  })

  it('nothing while a rate limit pauses the host', async () => {
    writeCreds(P, Date.now() + HOUR)
    held(P, 96, PAST())
    usageHostPauses.rateLimited(USAGE_HOST, HOUR, 'a test pause')
    expect(await readUsageOnAsk({ source: 'profile', id: P })).toMatchObject({ ok: true, outcome: 'paused' })
    expect(h.requests).toEqual([])
  })

  it('a lapsed sign-in is never renewed: it is said, the line offers Sign in until the sign-in is written again', async () => {
    const file = writeCreds(P, Date.now() - HOUR)
    fs.utimesSync(file, new Date(Date.now() - 2 * HOUR), new Date(Date.now() - 2 * HOUR))
    held(P, 96, PAST())
    const r = await readUsageOnAsk({ source: 'profile', id: P })
    expect(r).toMatchObject({ ok: true, outcome: 'sign-in-lapsed', usage: { signInLapsed: true } })
    expect(h.requests).toEqual([])
    expect((await accountUsageNow(P)).signInLapsed).toBe(true)
    // Signed in again: the file is written anew, with a token that is valid.
    writeCreds(P, Date.now() + HOUR)
    expect((await accountUsageNow(P)).signInLapsed).toBeUndefined()
  })

  it('a sign-in the service refused (401) is said as lapsed, and not sent again by a later Refresh until it is written again', async () => {
    // A token still in date that the service no longer accepts.
    const file = writeCreds(P, Date.now() + 2 * HOUR)
    fs.utimesSync(file, new Date(Date.now() - 2 * HOUR), new Date(Date.now() - 2 * HOUR))
    held(P, 96, PAST())
    h.usageStatus = 401
    const t0 = Date.now()
    expect(await readUsageOnAsk({ source: 'profile', id: P }, t0)).toMatchObject({ ok: true, outcome: 'sign-in-lapsed', usage: { signInLapsed: true } })
    expect(h.requests).toHaveLength(1)
    // Past the minute: nothing goes out, the same answer, and the line keeps
    // offering Sign in.
    h.usageStatus = 200
    expect(await readUsageOnAsk({ source: 'profile', id: P }, t0 + ASKED_READ_FLOOR_MS + 1_000)).toMatchObject({ ok: true, outcome: 'sign-in-lapsed', usage: { signInLapsed: true } })
    expect(h.requests).toHaveLength(1)
    expect((await accountUsageNow(P)).signInLapsed).toBe(true)
    // Signed in again: the file is written anew (dated after both asks, so no
    // two stamps share a millisecond); the next Refresh reads.
    const again = writeCreds(P, Date.now() + 2 * HOUR)
    fs.utimesSync(again, new Date(t0 + 10 * ASKED_READ_FLOOR_MS), new Date(t0 + 10 * ASKED_READ_FLOOR_MS))
    expect((await accountUsageNow(P)).signInLapsed).toBeUndefined()
    expect(await readUsageOnAsk({ source: 'profile', id: P }, t0 + 3 * ASKED_READ_FLOOR_MS)).toMatchObject({ ok: true, outcome: 'read' })
    expect(h.requests).toHaveLength(2)
  })
})

describe('a registry account: through the background check\'s own read', () => {
  /** The service: `shown` before a read, `after` once one ran; `outcome`
   *  what the read came to. */
  function source(shown: ProviderAccountUsageView | null, outcome: import('../../../src/main/usage/account-usage').ProviderReadOutcome = 'skipped', after: ProviderAccountUsageView | null = shown) {
    const calls: string[] = []
    let ran = false
    setProviderUsageSource({
      candidates: () => [],
      lastReadingAt: () => null,
      read: async (_id, freshMs) => { calls.push(`read ${freshMs}`); ran = true; return outcome },
      view: async () => { calls.push('view'); return ran ? after : shown },
    })
    return calls
  }
  const view = (percent: number, resetsAt: number, readingAt: number, over: Partial<ProviderAccountUsageView> = {}): ProviderAccountUsageView =>
    ({ accountId: ACCT, providerId: 'p' as ProviderAccountUsageView['providerId'], status: 'ok', source: 'last-seen', buckets: [week(percent, resetsAt)], readingAt, ...over })

  it('in the state: read once, with the floor; not in the state, in use or parked: nothing read', async () => {
    const t0 = Date.now()
    let calls = source(view(96, PAST(), t0 - 4 * 86_400_000), 'ok', view(9, AHEAD(), t0, { source: 'read' }))
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0)).toMatchObject({ ok: true, outcome: 'read', view: { readingAt: t0 } })
    expect(calls).toEqual(['view', 'read 0', 'view'])
    expect(_usageCheckerForTest().dueAt(`provider:${ACCT}`)).toBeGreaterThan(t0 + 2 * HOUR)
    calls = source(view(96, PAST(), t0 - 4 * 86_400_000), 'ok', view(9, AHEAD(), t0, { source: 'read' }))
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0 + 1_000)).toMatchObject({ ok: true, outcome: 'too-soon' })
    for (const shown of [view(40, AHEAD(), t0), view(96, PAST(), t0, { source: 'live' }), view(96, PAST(), t0, { status: 'inactive' })]) {
      calls = source(shown, 'ok', null)
      expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0 + 2 * ASKED_READ_FLOOR_MS)).toMatchObject({ ok: true, outcome: 'not-in-state' })
      expect(calls).toEqual(['view'])
    }
  })

  it('an old reading is read, a used-up one too; in use (a session\'s figure) or parked, nothing', async () => {
    const t0 = Date.now()
    for (const percent of [40, 100]) {
      _resetAskedReadsForTest()
      const calls = source(view(percent, AHEAD(), t0 - 7 * HOUR), 'ok', view(9, AHEAD(), t0, { source: 'read' }))
      expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0), String(percent)).toMatchObject({ ok: true, outcome: 'read' })
      expect(calls).toEqual(['view', 'read 0', 'view'])
    }
    _resetAskedReadsForTest()
    for (const shown of [view(40, AHEAD(), t0 - 7 * HOUR, { source: 'live' }), view(40, AHEAD(), t0 - 7 * HOUR, { status: 'inactive' }), view(40, AHEAD(), t0 - 6 * HOUR)]) {
      const calls = source(shown, 'ok', null)
      expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0)).toMatchObject({ ok: true, outcome: 'not-in-state' })
      expect(calls).toEqual(['view'])
    }
  })

  it('a read that went out and failed is counted and feeds its host\'s back-off; one that sent nothing is neither, and starts no floor', async () => {
    const t0 = Date.now()
    source(view(96, PAST(), t0 - 86_400_000), 'failed')
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0)).toMatchObject({ ok: true, outcome: 'unavailable' })
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).not.toBeNull()
    expect(_usageCheckerForTest().dueAt(`provider:${ACCT}`)).toBeGreaterThan(t0 + 2 * HOUR)
    _resetUsageCheckerForTest()
    _resetAskedReadsForTest()
    const calls = source(view(96, PAST(), t0 - 86_400_000), 'skipped')
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0)).toMatchObject({ ok: true, outcome: 'not-in-state' })
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBeNull()
    expect(_usageCheckerForTest().dueAt(`provider:${ACCT}`)).toBe(-Infinity)
    // No floor: the next ask reads again.
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0 + 1_000)).toMatchObject({ ok: true, outcome: 'not-in-state' })
    expect(calls.filter((c) => c.startsWith('read'))).toHaveLength(2)
  })

  it('a read whose account turns out signed out says Sign-in lapsed', async () => {
    const t0 = Date.now()
    source(view(96, PAST(), t0 - 86_400_000), 'failed', view(96, PAST(), t0 - 86_400_000, { status: 'not-signed-in' }))
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0)).toMatchObject({ ok: true, outcome: 'sign-in-lapsed', view: { status: 'not-signed-in' } })
  })

  // #929: such a pause is the background check's own; only a rate limit holds a Refresh.
  it('a pause that failed reads left does not hold it: one that fails leaves the pause as it is, one that answers ends it', async () => {
    const t0 = Date.now()
    const until = usageHostPauses.failed(PROVIDER_USAGE_HOST, 'x')
    let calls = source(view(96, PAST(), t0 - 86_400_000), 'transient')
    for (let i = 0; i < 6; i++) expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0 + i * ASKED_READ_FLOOR_MS)).toMatchObject({ ok: true, outcome: 'unavailable' })
    expect(calls.filter((c) => c.startsWith('read'))).toHaveLength(6)
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBe(until)
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0 + 5 * ASKED_READ_FLOOR_MS + 1)).toMatchObject({ outcome: 'too-soon' })
    calls = source(view(96, PAST(), t0 - 86_400_000), 'ok', view(9, AHEAD(), t0, { source: 'read' }))
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0 + 6 * ASKED_READ_FLOOR_MS)).toMatchObject({ ok: true, outcome: 'read' })
    expect(calls).toEqual(['view', 'read 0', 'view'])
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBeNull()
  })

  it('signed in again within the minute after a read that failed: the pause is over, the minute holds', async () => {
    const t0 = Date.now()
    source(view(96, PAST(), t0 - 86_400_000), 'failed')
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0)).toMatchObject({ outcome: 'unavailable' })
    setProviderUsageSource({ candidates: () => [ACCT], lastReadingAt: () => null, read: async () => 'ok', view: async () => view(96, PAST(), t0 - 86_400_000) })
    markRunUsed({ accountId: ACCT, signedIn: true })
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBeNull()
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0 + ASKED_READ_FLOOR_MS - 1)).toMatchObject({ outcome: 'too-soon' })
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0 + ASKED_READ_FLOOR_MS)).toMatchObject({ outcome: 'read' })
  })

  it('what happens while one is out: a sign-in, and its failure pauses nothing; a pause that began meanwhile stays as it is', async () => {
    const t0 = Date.now()
    const asked = async (meanwhile: () => void) => {
      setProviderUsageSource({ candidates: () => [ACCT], lastReadingAt: () => null, read: async () => { meanwhile(); return 'transient' }, view: async () => view(96, PAST(), t0 - 86_400_000) })
      expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0)).toMatchObject({ outcome: 'unavailable' })
    }
    await asked(() => { markRunUsed({ accountId: ACCT, signedIn: true }) })
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBeNull()
    _resetUsageCheckerForTest()
    _resetAskedReadsForTest()
    let until: number | null = null
    await asked(() => { until = usageHostPauses.failed(PROVIDER_USAGE_HOST, 'x') })
    expect(until).not.toBeNull()
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBe(until)
  })

  it('one the service rate-limits holds the next, also where failed reads had paused the check', async () => {
    const t0 = Date.now()
    usageHostPauses.failed(PROVIDER_USAGE_HOST, 'x')
    const calls = source(view(96, PAST(), t0 - 86_400_000), 'rate-limited')
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0)).toMatchObject({ ok: true, outcome: 'unavailable' })
    expect(usageHostPauses.rateLimitedUntil(PROVIDER_USAGE_HOST)).not.toBeNull()
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0 + ASKED_READ_FLOOR_MS)).toMatchObject({ ok: true, outcome: 'paused' })
    expect(calls.filter((c) => c.startsWith('read'))).toHaveLength(1)
  })

  it('a rate limit is kept as soon as the read answers, also where the view after it fails', async () => {
    for (const after of ['waits', 'fails']) {
      _resetUsageCheckerForTest()
      _resetAskedReadsForTest()
      const held = view(96, PAST(), Date.now() - 86_400_000)
      let looks = 0
      let atSecondLook: number | null = null
      setProviderUsageSource({
        candidates: () => [ACCT], lastReadingAt: () => null, read: async () => 'rate-limited',
        view: async () => {
          if (++looks === 1) return held
          atSecondLook = usageHostPauses.rateLimitedUntil(PROVIDER_USAGE_HOST)
          if (after === 'fails') throw new Error('no view')
          return held
        },
      })
      expect(await readUsageOnAsk({ source: 'registry', id: ACCT }), after).toMatchObject({ ok: true, outcome: 'unavailable' })
      expect(looks, after).toBe(2)
      expect(atSecondLook, after).not.toBeNull()
      expect(usageHostPauses.rateLimitedUntil(PROVIDER_USAGE_HOST), after).not.toBeNull()
    }
  })

  it('a read that answered, with no view after it, is counted and never said as fresh figures', async () => {
    let looks = 0
    const t0 = Date.now()
    usageHostPauses.failed(PROVIDER_USAGE_HOST, 'x')
    setProviderUsageSource({
      candidates: () => [ACCT], lastReadingAt: () => null, read: async () => 'ok',
      view: async () => { if (++looks % 2 === 0) throw new Error('no view'); return view(96, PAST(), t0 - 86_400_000) },
    })
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0)).toMatchObject({ ok: true, outcome: 'unavailable' })
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBeNull()
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT }, t0 + 1_000)).toMatchObject({ ok: true, outcome: 'too-soon' })
  })

  it('a rate limit on its own host holds it; an account the service does not have is not found', async () => {
    usageHostPauses.rateLimited(PROVIDER_USAGE_HOST, HOUR, 'a test pause')
    const calls = source(view(96, PAST(), Date.now() - 86_400_000), 'ok', null)
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT })).toMatchObject({ ok: true, outcome: 'paused' })
    expect(calls).toEqual(['view'])
    source(null)
    expect(await readUsageOnAsk({ source: 'registry', id: ACCT })).toMatchObject({ ok: false, code: 'not-found' })
  })
})
