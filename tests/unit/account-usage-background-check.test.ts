// @vitest-environment node
//
// The background check main runs, end to end
// with a faked network, on fake timers. It is a usage read only, and:
//  - only an idle account whose stored access token is still valid is
//    queued (the expiry is read from its credentials file, read only); an
//    account a session uses, one whose token has lapsed and one with no
//    sign-in are never read;
//  - one request at a time, ten minutes apart, each account at most once in
//    three hours;
//  - a 429 pauses the whole queue until its Retry-After;
//  - a read refused for its sign-in (401, 403) is not tried again until that
//    account's credentials file is written again; for the primary, a newer
//    sign-in in the user's own ~/.claude clears it too; the refused request
//    still counts as the account's request of its three hours.
//
// No process starts and nothing goes on the network: https is faked, every
// folder is a temp one, and every value is synthetic.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as nodeOs from 'node:os'
import * as path from 'node:path'
import type { AccountProfile } from '../../src/shared/account-types'
import { USAGE_DETAIL_NO_READING } from '../../src/shared/usage-types'
import type { ProviderReadOutcome } from '../../src/main/usage/account-usage'

const h = vi.hoisted(() => ({
  root: '',
  profiles: [] as AccountProfile[],
  /** Local sessions open, by profile. */
  sessions: new Map<string, string[]>(),
  /** Each request: its host, and when it was sent (fake time). */
  requests: [] as Array<{ host: string; at: number }>,
  status: 200,
  headers: {} as Record<string, string>,
  lines: [] as string[],
}))

vi.mock('../../src/main/account-profiles', () => ({
  listProfiles: () => h.profiles,
  getProfileConfigDir: (id: string) => path.join(h.root, 'homes', id),
  profileClaudeConfigDir: (id: string) => path.join(h.root, 'homes', id, '.claude'),
  readProfileAccountEmail: () => null,
}))
vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  const homedir = () => path.join(h.root, 'home')
  return { ...real, homedir, default: { ...real, homedir } }
})
vi.mock('../../src/main/claude-account-identity', () => ({
  isProfileInUseByLiveSession: () => false,
  sessionsOnProfile: (id: string) => h.sessions.get(id) ?? [],
  getClaudeProfileId: () => undefined,
  noteRemoteSessionProfile: () => {},
  remoteSessionsOnProfile: () => [],
}))
vi.mock('../../src/main/usage/usage-snapshots', () => ({ loadSnapshots: () => new Map(), saveSnapshots: () => true }))
vi.mock('../../src/main/debug-logger', () => ({
  logWarn: (m: string) => { h.lines.push(m) },
  logInfo: (m: string) => { h.lines.push(m) },
}))
vi.mock('https', () => {
  const request = (opts: { hostname?: string }, cb: (res: unknown) => void) => {
    h.requests.push({ host: opts?.hostname ?? '', at: Date.now() })
    const body = h.status === 200 ? JSON.stringify({ five_hour: { utilization: 3, resets_at: null } }) : '{}'
    const res = {
      statusCode: h.status,
      headers: h.headers,
      on: (ev: string, fn: (arg?: unknown) => void) => { if (ev === 'data') fn(body); if (ev === 'end') fn(); return res },
    }
    cb(res)
    return { on: () => ({}), write: () => {}, end: () => {}, destroy: () => {}, setTimeout: () => {} }
  }
  return { default: { request }, request }
})

const {
  setClaudeAccountDataAllowed, accountUsageNow, startAccountUsageChecker, stopAccountUsageChecker, setProviderUsageSource, PROVIDER_USAGE_HOST,
  _usageCheckerForTest, _resetUsageCheckerForTest, _resetSnapshotsForTest, _resetLiveUsageForTest, markRunUsed,
} = await import('../../src/main/usage/account-usage')
// The neutral usage module reads Anthropic's usage through the package's own reader (HDEF39 PR 2).
;(await import('../../src/main/usage/account-usage')).setClaudeUsageRead((await import('../../src/main/providers/claude/usage-read')).claudeUsageRead)
const { CHECK_SPACING_MS, FIRST_CHECK_DELAY_MS, IDLE_CHECK_INTERVAL_MS } = await import('../../src/main/usage/usage-checker')
const { usageHostPauses } = await import('../../src/main/usage/usage-rate-limit')

const NOW = Date.parse('2026-12-02T09:00:00Z')
const MIN = 60_000
const HOUR = 60 * MIN

const profile = (id: string, isPrimary = false): AccountProfile => ({ id, name: id, accountEmail: `${id}@example.test`, createdAt: 1, isPrimary } as AccountProfile)

/** The file a sign-in lives in: a profile's own, or the user's ~/.claude. */
const credsFile = (id: string | null) => id === null
  ? path.join(h.root, 'home', '.claude', '.credentials.json')
  : path.join(h.root, 'homes', id, '.claude', '.credentials.json')

/** Write a synthetic sign-in whose access token expires at `expiresAt`, dated `writtenAt`. */
function signIn(id: string | null, expiresAt: number, writtenAt = NOW - HOUR): void {
  const file = credsFile(id)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ claudeAiOauth: { accessToken: 'at-synthetic', refreshToken: 'rt-synthetic', expiresAt } }))
  fs.utimesSync(file, new Date(writtenAt), new Date(writtenAt))
}

const queued = () => [...(_usageCheckerForTest().queueNow().keys())].sort()

const PREFIX = 'ccc-usage-bg-'
beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(nodeOs.tmpdir(), PREFIX)))
  h.profiles = []
  h.sessions.clear()
  h.requests.length = 0
  h.status = 200
  h.headers = {}
  h.lines.length = 0
  setClaudeAccountDataAllowed(() => true)
  _resetLiveUsageForTest()
  _resetSnapshotsForTest()
  _resetUsageCheckerForTest()
})
afterEach(() => {
  setProviderUsageSource(null)
  stopAccountUsageChecker()
  _resetUsageCheckerForTest()
  vi.useRealTimers()
  try { fs.rmSync(h.root, { recursive: true, force: true }) } catch { /* ignore */ }
})

describe('who is queued', () => {
  it('only an idle account whose stored access token is still valid', () => {
    h.profiles = [profile('p-valid'), profile('p-lapsed'), profile('p-none'), profile('p-in-use'), profile('p-nearly')]
    signIn('p-valid', NOW + 2 * HOUR)
    signIn('p-lapsed', NOW - MIN)
    signIn('p-in-use', NOW + 2 * HOUR)
    signIn('p-nearly', NOW + 30_000) // inside the 60 s guard: as good as lapsed
    h.sessions.set('p-in-use', ['s1'])
    expect(queued()).toEqual(['p-valid'])
  })

  it('a token that lapses while the app runs leaves the queue; a session that renews it brings it back', () => {
    h.profiles = [profile('p-a')]
    signIn('p-a', NOW + 20 * MIN)
    expect(queued()).toEqual(['p-a'])
    vi.setSystemTime(NOW + 20 * MIN)
    expect(queued()).toEqual([])
    // Claude Code renews it when a session opens: the file is written again.
    signIn('p-a', NOW + 9 * HOUR, NOW + 20 * MIN + 1_000)
    expect(queued()).toEqual(['p-a'])
  })

  it('the primary\'s sign-in may be the user\'s own ~/.claude one', () => {
    h.profiles = [profile('p-main', true), profile('p-other')]
    signIn(null, NOW + 2 * HOUR)
    expect(queued()).toEqual(['p-main'])
  })

  it('an account with a lapsed token or a session on it is never sent a request, however long the app runs', async () => {
    h.profiles = [profile('p-lapsed'), profile('p-in-use')]
    signIn('p-lapsed', NOW - MIN)
    signIn('p-in-use', NOW + 48 * HOUR)
    h.sessions.set('p-in-use', ['s1'])
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(h.requests).toEqual([])
  })

  it('its card is an idle card with no request behind it', async () => {
    h.profiles = [profile('p-lapsed')]
    signIn('p-lapsed', NOW - MIN)
    const card = await accountUsageNow('p-lapsed')
    expect(card.inSession).toBeFalsy()
    expect(h.requests).toEqual([])
  })
})

describe('pace', () => {
  it('one request at a time, ten minutes apart, each account once in three hours', async () => {
    h.profiles = ['p-1', 'p-2', 'p-3'].map((id) => profile(id))
    for (const p of h.profiles) signIn(p.id, NOW + 48 * HOUR)
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 2 * CHECK_SPACING_MS)
    expect(h.requests.map((r) => r.at - NOW)).toEqual([FIRST_CHECK_DELAY_MS, FIRST_CHECK_DELAY_MS + 10 * MIN, FIRST_CHECK_DELAY_MS + 20 * MIN])
    // Each was read: none again until its three hours are up.
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_INTERVAL_MS - 2 * CHECK_SPACING_MS - MIN)
    expect(h.requests).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(2 * CHECK_SPACING_MS + MIN)
    expect(h.requests.length).toBeGreaterThan(3)
    for (let i = 1; i < h.requests.length; i++) expect(h.requests[i].at - h.requests[i - 1].at).toBeGreaterThanOrEqual(10 * MIN)
  })

  it('stop leaves no timer behind', async () => {
    h.profiles = [profile('p-1')]
    signIn('p-1', NOW + 48 * HOUR)
    startAccountUsageChecker()
    stopAccountUsageChecker()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(HOUR)
    expect(h.requests).toEqual([])
  })
})

describe('a 429 pauses the whole queue', () => {
  it('nothing more is sent until its Retry-After, however far off; then the next account goes', async () => {
    h.profiles = ['p-1', 'p-2', 'p-3'].map((id) => profile(id))
    for (const p of h.profiles) signIn(p.id, NOW + 48 * HOUR)
    h.status = 429
    h.headers = { 'retry-after': String(7 * 3600) } // seven hours: kept, no cap
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(h.requests).toHaveLength(1)
    h.status = 200
    h.headers = {}
    const paused = await accountUsageNow('p-2')
    expect(paused.rateLimitedUntil).toBe(NOW + FIRST_CHECK_DELAY_MS + 7 * HOUR)
    await vi.advanceTimersByTimeAsync(7 * HOUR - 1_000)
    expect(h.requests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(h.requests).toHaveLength(2)
    // One line for the pause and one for its end; none names an account.
    expect(h.lines.filter((l) => l.includes('rate limited by'))).toHaveLength(1)
    expect(h.lines.filter((l) => l.includes('rate limit pause on'))).toHaveLength(1)
    expect(h.lines.join('\n')).not.toMatch(/p-\d|example\.test|synthetic/)
  })
})

describe('a read refused for its sign-in', () => {
  it('is not tried again until the account\'s credentials file is written again', async () => {
    h.profiles = [profile('p-1')]
    signIn('p-1', NOW + 48 * HOUR)
    h.status = 401
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(h.requests).toHaveLength(1)
    h.status = 200
    await vi.advanceTimersByTimeAsync(12 * HOUR)
    expect(h.requests).toHaveLength(1)
    // Claude Code writes the sign-in again (a session opened on it, then ended).
    signIn('p-1', Date.now() + 9 * HOUR, Date.now())
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + 1_000)
    expect(h.requests).toHaveLength(2)
  })

  it('403 too', async () => {
    h.profiles = [profile('p-1')]
    signIn('p-1', NOW + 48 * HOUR)
    h.status = 403
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 12 * HOUR)
    expect(h.requests).toHaveLength(1)
  })

  it('the primary: a sign-in written to the user\'s own ~/.claude clears the wait too', async () => {
    h.profiles = [profile('p-main', true)]
    signIn('p-main', NOW + 48 * HOUR)
    signIn(null, NOW + 48 * HOUR, NOW - 2 * HOUR)
    h.status = 401
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(h.requests).toHaveLength(1)
    h.status = 200
    await vi.advanceTimersByTimeAsync(6 * HOUR)
    expect(h.requests).toHaveLength(1)
    // A sign-in outside the app, in the user's own folder.
    signIn(null, Date.now() + 9 * HOUR, Date.now())
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + 1_000)
    expect(h.requests).toHaveLength(2)
  })

  it('another account\'s sign-in does not clear it', async () => {
    h.profiles = [profile('p-1'), profile('p-2')]
    signIn('p-1', NOW + 48 * HOUR)
    signIn('p-2', NOW + 48 * HOUR, NOW - 4 * HOUR)
    h.status = 401
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + CHECK_SPACING_MS)
    expect(h.requests).toHaveLength(2)
    // Both accounts' three hours are up. Then p-2's own file is written, and
    // the user's own ~/.claude (not p-1's folder, p-1 is not the primary).
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_INTERVAL_MS)
    expect(h.requests).toHaveLength(2)
    signIn('p-2', Date.now() + 9 * HOUR, Date.now())
    signIn(null, Date.now() + 9 * HOUR, Date.now())
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + 1_000)
    expect(h.requests).toHaveLength(3) // p-2 only
    await vi.advanceTimersByTimeAsync(6 * HOUR)
    expect(h.requests).toHaveLength(3)
  })

  // The refused request was a request: a sign-in written soon after it brings
  // the account back at its three hours, not ten minutes after the refusal.
  it('a sign-in written inside the three hours brings no second request before they are up', async () => {
    h.profiles = [profile('p-1')]
    signIn('p-1', NOW + 48 * HOUR)
    h.status = 401
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(h.requests).toHaveLength(1)
    const first = h.requests[0].at
    h.status = 200
    await vi.advanceTimersByTimeAsync(11 * MIN)
    // Claude Code writes the sign-in again (a session opened on it, then ended).
    signIn('p-1', Date.now() + 9 * HOUR, Date.now())
    // Its card counts down to the three hours, not to the next turn.
    expect((await accountUsageNow('p-1')).nextCheckAt).toBe(first + IDLE_CHECK_INTERVAL_MS)
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_INTERVAL_MS - 12 * MIN - 1_000)
    expect(h.requests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + 2_000)
    expect(h.requests).toHaveLength(2)
    expect(h.requests[1].at - first).toBeGreaterThanOrEqual(IDLE_CHECK_INTERVAL_MS)
  })
})

describe('the log', () => {
  it('a failed read is one line per kind in a run, naming no account; no line per account per try', async () => {
    h.profiles = ['p-1', 'p-2', 'p-3'].map((id) => profile(id))
    for (const p of h.profiles) signIn(p.id, NOW + 48 * HOUR)
    h.status = 500
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 2 * CHECK_SPACING_MS)
    expect(h.requests).toHaveLength(3)
    expect(h.lines.filter((l) => l.includes('background usage read failed'))).toHaveLength(1)
    expect(h.lines.join('\n')).not.toMatch(/p-\d|example\.test|synthetic/)
  })
})

describe('an idle account no check will read is an estimate (#509)', () => {
  it('its token lapsed: the last reading, marked an estimate, and no request; a session on it corrects it', async () => {
    h.profiles = [profile('p-1')]
    signIn('p-1', NOW + 48 * HOUR)
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(h.requests).toHaveLength(1)
    const read = await accountUsageNow('p-1')
    expect(read.status).toBe('ok')
    expect(read.estimate).toBeUndefined()
    // Its token lapses: nothing renews it, nothing is sent, the card is an estimate.
    signIn('p-1', Date.now() - MIN, Date.now())
    await vi.advanceTimersByTimeAsync(4 * HOUR)
    expect(h.requests).toHaveLength(1)
    const lapsed = await accountUsageNow('p-1')
    expect(lapsed.status).toBe('ok')
    expect(lapsed.estimate).toBe(true)
    expect(lapsed.fetchedAt).toBe(NOW + FIRST_CHECK_DELAY_MS)
    // A session opens on it: its card is that session's, not an estimate.
    h.sessions.set('p-1', ['s1'])
    const inUse = await accountUsageNow('p-1')
    expect(inUse.inSession).toBe(true)
    expect(inUse.estimate).toBeUndefined()
  })

  it('its read was refused: an estimate until its sign-in is written again', async () => {
    h.profiles = [profile('p-1')]
    signIn('p-1', NOW + 48 * HOUR)
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    h.status = 401
    await vi.advanceTimersByTimeAsync(3 * HOUR + CHECK_SPACING_MS)
    expect(h.requests).toHaveLength(2)
    expect((await accountUsageNow('p-1')).estimate).toBe(true)
    signIn('p-1', Date.now() + 9 * HOUR, Date.now())
    expect((await accountUsageNow('p-1')).estimate).toBeUndefined()
  })
})

// An idle account with no reading at all, that no check will read, must not be
// told "the background check reads it": that is not so until a session opens.
describe('an idle account with no reading at all (#509)', () => {
  it('one a check will read: no estimate (its card says the background check reads it)', async () => {
    h.profiles = [profile('p-valid')]
    signIn('p-valid', NOW + 48 * HOUR)
    const card = await accountUsageNow('p-valid')
    expect(card.status).toBe('error')
    expect(card.detail).toBe(USAGE_DETAIL_NO_READING)
    expect(card.estimate).toBeUndefined()
  })

  it('its token lapsed: flagged, so its card says a session gives the first reading; no request', async () => {
    h.profiles = [profile('p-lapsed')]
    signIn('p-lapsed', NOW - MIN)
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(h.requests).toEqual([])
    const card = await accountUsageNow('p-lapsed')
    expect(card.status).toBe('error')
    expect(card.detail).toBe(USAGE_DETAIL_NO_READING)
    expect(card.estimate).toBe(true)
  })

  it('its read was refused and nothing was ever read: flagged until its sign-in is written again', async () => {
    h.profiles = [profile('p-1')]
    signIn('p-1', NOW + 48 * HOUR)
    h.status = 401
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(h.requests).toHaveLength(1)
    const refused = await accountUsageNow('p-1')
    expect(refused.detail).toBe(USAGE_DETAIL_NO_READING)
    expect(refused.estimate).toBe(true)
    await vi.advanceTimersByTimeAsync(MIN)
    signIn('p-1', Date.now() + 9 * HOUR, Date.now())
    const again = await accountUsageNow('p-1')
    expect(again.detail).toBe(USAGE_DETAIL_NO_READING)
    expect(again.estimate).toBeUndefined()
  })
})

describe('the pause is told to the status line scripts (#509)', () => {
  const pauseFileIn = (id: string | null) => path.join(path.dirname(credsFile(id)), 'ccc-usage-pause.json')

  it('a 429 writes its end, and nothing else, beside each account\'s status line cache; its end takes the files away', async () => {
    h.profiles = [profile('p-1', true), profile('p-2'), { ...profile('p-parked'), active: false } as AccountProfile]
    signIn('p-1', NOW + 48 * HOUR)
    signIn('p-2', NOW + 48 * HOUR)
    signIn('p-parked', NOW + 48 * HOUR)
    signIn(null, NOW + 48 * HOUR) // the user's own ~/.claude: a session in the default home
    h.status = 429
    h.headers = { 'retry-after': '3600' }
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    const until = NOW + FIRST_CHECK_DELAY_MS + HOUR
    for (const id of ['p-1', 'p-2', null]) {
      const raw = fs.readFileSync(pauseFileIn(id), 'utf8')
      expect(JSON.parse(raw)).toEqual({ pausedUntil: until })
      expect(raw).not.toMatch(/synthetic|example\.test|p-\d/)
    }
    // A parked account's folder is left alone.
    expect(fs.existsSync(pauseFileIn('p-parked'))).toBe(false)
    h.status = 200
    h.headers = {}
    await vi.advanceTimersByTimeAsync(HOUR + 5_000)
    for (const id of ['p-1', 'p-2', null]) expect(fs.existsSync(pauseFileIn(id))).toBe(false)
  })

  it('no folder is made for it', async () => {
    h.profiles = [profile('p-1')]
    signIn('p-1', NOW + 48 * HOUR)
    h.status = 429
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(fs.existsSync(pauseFileIn('p-1'))).toBe(true)
    expect(fs.existsSync(path.join(h.root, 'home'))).toBe(false)
  })
})

// The pause files outlive the app and the pause in memory does not: at start,
// the latest end the files name is this run's pause, so a restart in the
// middle of a long Retry-After sends no request into the limit while the
// status line scripts hold off. A restart is the test's own reset of the
// in-memory pause (beforeEach) with the files left in place.
describe('a rate limit pause carried over a restart (#509)', () => {
  const pauseFileIn = (id: string | null) => path.join(path.dirname(credsFile(id)), 'ccc-usage-pause.json')
  const writePause = (id: string | null, until: number) => fs.writeFileSync(pauseFileIn(id), JSON.stringify({ pausedUntil: until }))
  const pauseOf = (id: string | null) => JSON.parse(fs.readFileSync(pauseFileIn(id), 'utf8')).pausedUntil as number
  const setUp = () => {
    h.profiles = [profile('p-1', true), profile('p-2')]
    signIn('p-1', NOW + 48 * HOUR)
    signIn('p-2', NOW + 48 * HOUR)
    signIn(null, NOW + 48 * HOUR)
  }

  it('the latest end the files name is this run\'s pause: nothing is sent until it ends, and every folder is told it again', async () => {
    setUp()
    writePause('p-1', NOW + HOUR)
    writePause(null, NOW + 3 * HOUR)
    startAccountUsageChecker()
    expect(usageHostPauses.pausedUntil('api.anthropic.com')).toBe(NOW + 3 * HOUR)
    for (const id of ['p-1', 'p-2', null]) expect(pauseOf(id)).toBe(NOW + 3 * HOUR)
    await vi.advanceTimersByTimeAsync(3 * HOUR - 1_000)
    expect(h.requests).toEqual([])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(h.requests).toHaveLength(1)
    expect(h.requests[0].at).toBeGreaterThanOrEqual(NOW + 3 * HOUR)
    // One line for the pause carried over and one for its end; no account named.
    // The first says it was carried over a restart, not that a 429 came now
    // with a Retry-After (the recheck's X1 on #509).
    const carried = h.lines.filter((l) => l.includes('carried over a restart'))
    expect(carried).toHaveLength(1)
    expect(carried[0]).not.toMatch(/Retry-After|back-off/)
    expect(h.lines.filter((l) => l.includes('rate limited by'))).toEqual([])
    expect(h.lines.filter((l) => l.includes('rate limit pause on'))).toHaveLength(1)
    expect(h.lines.join('\n')).not.toMatch(/p-\d|example\.test|synthetic/)
    // Its end took the files away.
    for (const id of ['p-1', 'p-2', null]) expect(fs.existsSync(pauseFileIn(id))).toBe(false)
  })

  it('a pause already over is not carried: its files are taken away and the first check goes at its time', async () => {
    setUp()
    writePause('p-1', NOW - HOUR)
    writePause(null, NOW - 5 * MIN)
    startAccountUsageChecker()
    expect(usageHostPauses.pausedUntil('api.anthropic.com')).toBeNull()
    for (const id of ['p-1', null]) expect(fs.existsSync(pauseFileIn(id))).toBe(false)
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(h.requests).toHaveLength(1)
    expect(h.lines.filter((l) => l.includes('rate limited by'))).toEqual([])
  })

  it('a file naming a time more than 30 days off, one that is not JSON and a large one hold nothing', async () => {
    setUp()
    writePause('p-1', NOW + 40 * 24 * HOUR)
    fs.writeFileSync(pauseFileIn('p-2'), 'not json')
    fs.writeFileSync(pauseFileIn(null), JSON.stringify({ pausedUntil: NOW + 2 * HOUR, pad: 'x'.repeat(5_000) }))
    startAccountUsageChecker()
    expect(usageHostPauses.pausedUntil('api.anthropic.com')).toBeNull()
    for (const id of ['p-1', 'p-2', null]) expect(fs.existsSync(pauseFileIn(id))).toBe(false)
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(h.requests).toHaveLength(1)
  })

  it('a restart is no new rate limit: the first 429 with no Retry-After after the carried pause waits the first back-off step, not the second', async () => {
    setUp()
    writePause('p-1', NOW + HOUR)
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5) // no jitter
    try {
      startAccountUsageChecker()
      h.status = 429 // and no Retry-After
      await vi.advanceTimersByTimeAsync(HOUR + 10_000)
      expect(h.requests).toHaveLength(1)
      const sent = h.requests[0].at
      expect(sent).toBeGreaterThanOrEqual(NOW + HOUR)
      expect(usageHostPauses.pausedUntil('api.anthropic.com')).toBe(sent + 15 * MIN)
    } finally {
      random.mockRestore()
    }
  })

  it('a pause 29 days off is carried, however far (the service\'s own time has no cap)', () => {
    setUp()
    writePause('p-1', NOW + 29 * 24 * HOUR)
    startAccountUsageChecker()
    expect(usageHostPauses.pausedUntil('api.anthropic.com')).toBe(NOW + 29 * 24 * HOUR)
  })

  it('with Claude Code switched off nothing is read, adopted or taken away', () => {
    setUp()
    writePause('p-1', NOW + HOUR)
    setClaudeAccountDataAllowed(() => false)
    startAccountUsageChecker()
    expect(usageHostPauses.pausedUntil('api.anthropic.com')).toBeNull()
    expect(pauseOf('p-1')).toBe(NOW + HOUR)
  })
})

// #509: idle Codex accounts are read by the same background check: one queue,
// one request at a time, ten minutes apart, each account once in three
// hours; a Codex failure pauses Codex reads alone, on the back-off ladder.
describe('Codex accounts in the same queue (#509)', () => {
  type Answer = ProviderReadOutcome
  function codex(ids: string[]) {
    const reads: Array<{ id: string; at: number; freshMs: number }> = []
    const last = new Map<string, number>()
    const state = { answer: (_id: string): Answer => 'ok', listed: [...ids] }
    setProviderUsageSource({
      candidates: () => state.listed,
      lastReadingAt: (id) => last.get(id) ?? null,
      read: async (id, freshMs) => {
        reads.push({ id, at: Date.now(), freshMs })
        const r = state.answer(id)
        if (r === 'ok') last.set(id, Date.now())
        return r
      },
    })
    return { reads, state }
  }
  /** Every request of the check, Claude Code's and Codex's, in order. */
  const allStarts = (cx: { reads: Array<{ at: number }> }) => [...h.requests.map((r) => r.at), ...cx.reads.map((r) => r.at)].sort((x, y) => x - y)

  it('one queue for both: one at a time, ten minutes apart, each account once in three hours', async () => {
    h.profiles = [profile('p-1'), profile('p-2')]
    for (const p of h.profiles) signIn(p.id, NOW + 48 * HOUR)
    const cx = codex(['cx-1', 'cx-2'])
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 3 * CHECK_SPACING_MS)
    expect(h.requests).toHaveLength(2)
    expect(cx.reads.map((r) => r.id).sort()).toEqual(['cx-1', 'cx-2'])
    expect(cx.reads.every((r) => r.freshMs === IDLE_CHECK_INTERVAL_MS)).toBe(true)
    const starts = allStarts(cx)
    for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(10 * MIN)
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(cx.reads).toHaveLength(2)
    expect(h.requests).toHaveLength(2)
  })

  it('an account the source does not list (one in use) is never read', async () => {
    const cx = codex(['cx-idle'])
    cx.state.listed = []
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(6 * HOUR)
    expect(cx.reads).toEqual([])
  })

  it('a Codex failure pauses Codex reads alone, on the back-off; Claude Code\'s go on; one log line naming no account', async () => {
    h.profiles = [profile('p-1'), profile('p-2'), profile('p-3')]
    for (const p of h.profiles) signIn(p.id, NOW + 48 * HOUR)
    const cx = codex(['cx-1', 'cx-2'])
    cx.state.answer = () => 'transient'
    // None read before: the three Claude Code accounts go first, then the first Codex one fails.
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 4 * CHECK_SPACING_MS)
    // One Codex read failed: the other waits the pause (about 15 minutes, at least 13.5).
    expect(cx.reads).toHaveLength(1)
    const failedAt = cx.reads[0].at
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBeGreaterThanOrEqual(failedAt + 13.5 * MIN)
    // Claude Code's reads went on meanwhile.
    expect(h.requests.length).toBeGreaterThanOrEqual(3)
    expect(usageHostPauses.pausedUntil('api.anthropic.com')).toBeNull()
    cx.state.answer = () => 'ok'
    await vi.advanceTimersByTimeAsync(20 * MIN)
    expect(cx.reads).toHaveLength(2)
    expect(cx.reads[1].at - failedAt).toBeGreaterThanOrEqual(13.5 * MIN)
    const lines = h.lines.filter((l) => l.includes(PROVIDER_USAGE_HOST))
    expect(lines.filter((l) => l.includes('failed'))).toHaveLength(1)
    expect(h.lines.join('\n')).not.toMatch(/cx-\d|p-\d|example\.test|synthetic/)
  })

  // A success resets the back-off (item 5): after a failure, a success, and a
  // failure, the second pause is the first step again (about 15 minutes), not
  // the second (about 30).
  it('a Codex success resets its back-off: failure, success, failure pauses 15 minutes again, not 30', async () => {
    const cx = codex(['cx-1', 'cx-2', 'cx-3'])
    cx.state.answer = (id) => (id === 'cx-2' ? 'ok' : 'transient')
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(cx.reads.map((r) => r.id)).toEqual(['cx-1'])
    const firstEnd = usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST) as number
    expect(firstEnd - cx.reads[0].at).toBeGreaterThanOrEqual(13.5 * MIN)
    expect(firstEnd - cx.reads[0].at).toBeLessThanOrEqual(16.5 * MIN)
    // The pause ends; the next account is read and answers.
    await vi.advanceTimersByTimeAsync(firstEnd - Date.now() + 5_000)
    expect(cx.reads.map((r) => r.id)).toEqual(['cx-1', 'cx-2'])
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBeNull()
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(cx.reads.map((r) => r.id)).toEqual(['cx-1', 'cx-2', 'cx-3'])
    const secondEnd = usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST) as number
    expect(secondEnd - cx.reads[2].at).toBeGreaterThanOrEqual(13.5 * MIN)
    expect(secondEnd - cx.reads[2].at).toBeLessThanOrEqual(16.5 * MIN)
  })

  // #929: signed in again, an account is read at the next turn, whatever its reads came to before.
  it('signing in ends the pause its failed reads left, and it is read at the next turn; a run alone does neither', async () => {
    const cx = codex(['cx-1', 'cx-2'])
    cx.state.answer = () => 'transient'
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(cx.reads.map((r) => r.id)).toEqual(['cx-1'])
    const until = usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST) as number
    await vi.advanceTimersByTimeAsync(MIN)
    markRunUsed({ accountId: 'cx-1' })
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBe(until)
    cx.state.answer = () => 'ok'
    markRunUsed({ accountId: 'cx-1', signedIn: true })
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBeNull()
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(cx.reads.map((r) => r.id)).toEqual(['cx-1', 'cx-1'])
    expect(cx.reads[1].at - cx.reads[0].at).toBe(CHECK_SPACING_MS)
    expect(h.lines.join('\n')).not.toMatch(/cx-\d/)
  })

  it('a read begun before the sign-in that fails after it pauses nothing, also in the same millisecond', async () => {
    for (const took of [20_000, 0]) {
      _resetUsageCheckerForTest()
      let end: (a: Answer) => void = () => {}
      const held = new Promise<Answer>((r) => { end = r })
      const reads: number[] = []
      setProviderUsageSource({ candidates: () => ['cx-1'], lastReadingAt: () => null, read: async () => { reads.push(Date.now()); return reads.length === 1 ? held : 'ok' } })
      startAccountUsageChecker()
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
      expect(reads, String(took)).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(took)
      markRunUsed({ accountId: 'cx-1', signedIn: true })
      end('transient')
      await vi.advanceTimersByTimeAsync(0)
      expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST), String(took)).toBeNull()
      await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
      expect(reads, String(took)).toHaveLength(2)
      stopAccountUsageChecker()
    }
  })

  it('a read the service rate-limits pauses the host as one: a sign-in, also one since the read began, does not end it', async () => {
    const cx = codex(['cx-1', 'cx-2'])
    cx.state.answer = (id) => { if (id === 'cx-1') markRunUsed({ accountId: 'cx-1', signedIn: true }); return 'rate-limited' }
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    const until = usageHostPauses.rateLimitedUntil(PROVIDER_USAGE_HOST)
    expect(until).not.toBeNull()
    expect(h.lines.filter((l) => l.includes(PROVIDER_USAGE_HOST))).toEqual([expect.stringContaining('rate limited by')])
    markRunUsed({ accountId: 'cx-2', signedIn: true })
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBe(until)
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(cx.reads).toHaveLength(1)
  })

  it('a sign-in on an account the check does not read (in use, or another program\'s own) changes nothing', async () => {
    const cx = codex(['cx-1'])
    cx.state.answer = () => 'failed'
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    const until = usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)
    expect(until).not.toBeNull()
    // In use: no candidate while a session is on it.
    cx.state.listed = []
    markRunUsed({ accountId: 'cx-1', signedIn: true })
    cx.state.listed = ['cx-1']
    markRunUsed({ accountId: 'other', signedIn: true })
    markRunUsed({ signedIn: true })
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBe(until)
  })

  // A read the source answers `skipped` sent nothing (a young session reading
  // stood, or the account stopped being one to read): it is no failure, so no
  // pause and no log line, and no request of the account, so it is read again
  // at the next turn.
  it('a read answered skipped pauses nothing, logs nothing and is not counted', async () => {
    const cx = codex(['cx-1'])
    cx.state.answer = () => 'skipped'
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(cx.reads).toHaveLength(1)
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBeNull()
    expect(h.lines.filter((l) => l.includes(PROVIDER_USAGE_HOST))).toEqual([])
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(cx.reads).toHaveLength(2)
    expect(cx.reads[1].at - cx.reads[0].at).toBeGreaterThanOrEqual(CHECK_SPACING_MS)
    expect(usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST)).toBeNull()
    expect(h.lines.filter((l) => l.includes(PROVIDER_USAGE_HOST))).toEqual([])
  })

  it('a rate limit pause on Anthropic does not hold a Codex read', async () => {
    h.profiles = [profile('p-1')]
    signIn('p-1', NOW + 48 * HOUR)
    h.status = 429
    h.headers = { 'retry-after': String(6 * 3600) }
    const cx = codex([])
    startAccountUsageChecker()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(h.requests).toHaveLength(1)
    cx.state.listed = ['cx-1']
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + 1_000)
    expect(cx.reads.map((r) => r.id)).toEqual(['cx-1'])
  })
})
