// The app keeps every reading it sees, and sends
// nothing to get one:
//  - each reading a session delivers is kept as the account's newest reading
//    and written to the usage snapshots (a little later, and at quit), so an
//    idle card and the next start show it;
//  - at start, a status line cache file of an account (the usage answer its
//    status line script last read) is adopted when it is newer than the
//    figure held, and ignored when it is older;
//  - the newest reading wins everywhere, and a background check that fails
//    falls back to the newest reading, not the last check's;
//  - a reading that lacks a window keeps that window from the older reading,
//    with that window's own time (mergeReadings);
//  - a tab through the session helper that ended and started again with the
//    same id on the same account waits for its new session's first reading.
//
// No process starts and nothing goes on the network: https is faked, every
// folder is a temp one, and every figure is synthetic.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as nodeOs from 'node:os'
import * as path from 'node:path'
import type { AccountProfile } from '../../src/shared/account-types'
import type { UsageBucket, CreditsInfo } from '../../src/shared/usage-types'
import { B_OWN_WEEKLY_RESETS, FRAME_AT, foreignFrameBuckets } from './fixtures/past-reset-reading'

const h = vi.hoisted(() => ({
  root: '',
  profiles: [] as AccountProfile[],
  /** Snapshots on disk, as loadSnapshots would read them. */
  disk: {} as Record<string, unknown>,
  /** Every write of the snapshots: the map as it was written. */
  saves: [] as Array<Record<string, unknown>>,
  /** Local sessions open, by profile. */
  sessions: new Map<string, string[]>(),
  /** sessionId -> profileId (getClaudeProfileId). */
  sessionProfile: new Map<string, string>(),
  /** Sessions on other machines, by session id -> profile id. */
  remote: new Map<string, string>(),
  usageStatus: 200,
  requests: 0,
  /** The log's info lines. */
  logs: [] as string[],
  /** The accounts list as read strictly (undefined: the profiles; null: it did not read). */
  strict: undefined as AccountProfile[] | null | undefined,
  /** The usage answer the faked host gives (null: the default). */
  body: null as string | null,
}))

vi.mock('../../src/main/account-profiles', () => ({
  listProfiles: () => h.profiles,
  getProfileConfigDir: (id: string) => path.join(h.root, 'homes', id),
  profileClaudeConfigDir: (id: string) => path.join(h.root, 'homes', id, '.claude'),
  readProfileAccountEmail: () => null,
  readProfilesStrict: () => (h.strict === undefined ? h.profiles : h.strict),
}))
vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  const homedir = () => path.join(h.root, 'home')
  return { ...real, homedir, default: { ...real, homedir } }
})
vi.mock('../../src/main/claude-account-identity', () => ({
  isProfileInUseByLiveSession: () => false,
  sessionsOnProfile: (id: string) => h.sessions.get(id) ?? [],
  getClaudeProfileId: (sid: string) => h.sessionProfile.get(sid),
  noteRemoteSessionProfile: (sid: string, pid: string) => { if (pid) h.remote.set(sid, pid); else h.remote.delete(sid) },
  remoteSessionsOnProfile: (pid: string) => [...h.remote].filter(([, p]) => p === pid).map(([s]) => s),
}))
vi.mock('../../src/main/usage/usage-snapshots', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/main/usage/usage-snapshots')>()
  return {
    ...real,
    // Through the real validation, as the file is read.
    loadSnapshots: () => real.parseSnapshots(JSON.parse(JSON.stringify(h.disk))),
    saveSnapshots: (m: Map<string, unknown>) => { const o = JSON.parse(JSON.stringify(Object.fromEntries(m))); h.saves.push(o); h.disk = o; return true },
  }
})
vi.mock('../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: (m: string) => { h.logs.push(m) } }))
vi.mock('https', () => {
  const request = (_opts: unknown, cb: (res: unknown) => void) => {
    h.requests++
    const body = h.body ?? JSON.stringify({ five_hour: { utilization: 3, resets_at: null } })
    const res = {
      statusCode: h.usageStatus,
      headers: {},
      on: (ev: string, fn: (arg?: unknown) => void) => { if (ev === 'data') fn(body); if (ev === 'end') fn(); return res },
    }
    cb(res)
    return { on: () => ({}), write: () => {}, end: () => {}, destroy: () => {}, setTimeout: () => {} }
  }
  return { default: { request }, request }
})

const usage = await import('../../src/main/usage/account-usage')
// The neutral usage module reads Anthropic's usage through the package's own reader (HDEF39 PR 2).
;(await import('../../src/main/usage/account-usage')).setClaudeUsageRead((await import('../../src/main/providers/claude/usage-read')).claudeUsageRead)
const {
  fetchAccountUsage, accountUsageNow, recordLiveUsageForSession, setLiveUsageTranscriptProfile, setLiveUsageSessionReports,
  noteHelperTabSession, noteHelperTabStatus, recordHelperTabUsage, mergeReadings, statusLineCacheKey, stopAccountUsageChecker,
  SNAPSHOT_SAVE_DELAY_MS, _resetLiveUsageForTest, _resetSnapshotsForTest, _resetUsageCheckerForTest, setClaudeAccountDataAllowed,
} = usage

const P = 'profile-keep01-a1b2c3'
const EMAIL = 'keep@example.test'
const HOUR = 3_600_000
const five = (percent: number, over: Partial<UsageBucket> = {}): UsageBucket => ({ key: 'session:', label: '5h', group: 'session', percent, resetsAt: '', severity: 'normal', ...over })
const week = (percent: number): UsageBucket => ({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent, resetsAt: '', severity: 'normal' })
const model = (percent: number, over: Partial<UsageBucket> = {}): UsageBucket => ({ key: 'weekly:Fable', label: 'Fable', group: 'weekly', percent, resetsAt: '', severity: 'normal', ...over })
const CREDITS: CreditsInfo = { currency: 'USD', used: 2, limit: null, remaining: null, enabled: true }
const transcriptOf = (sid: string) => `/profiles/${P}/projects/p/${sid}.jsonl`

function writeCreds(expiresAt: number): void {
  const file = path.join(h.root, 'homes', P, '.claude', '.credentials.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ claudeAiOauth: { accessToken: 'at-synthetic', refreshToken: 'rt-synthetic', expiresAt } }))
}
/** The account's status line cache file, as the script writes it, dated `at`. */
function writeCache(body: unknown, at: number, email = EMAIL): string {
  const file = path.join(h.root, 'homes', P, '.claude', `ccc-usage-cache-${statusLineCacheKey(email)}.json`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(body))
  fs.utimesSync(file, new Date(at), new Date(at))
  return file
}
/** A session on this computer on P delivered `buckets` `ageMs` ago. */
function sessionDelivered(sid: string, buckets: UsageBucket[], ageMs = 0): void {
  h.sessions.set(P, [...(h.sessions.get(P) ?? []), sid])
  h.sessionProfile.set(sid, P)
  recordLiveUsageForSession(sid, buckets, false, transcriptOf(sid), Date.now() - ageMs)
}
const sessionEnded = () => h.sessions.delete(P)
const percents = (bs: UsageBucket[]) => bs.map((b) => `${b.key}=${b.percent}`)

const PREFIX = 'ccc-usage-keep-'
beforeEach(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(nodeOs.tmpdir(), PREFIX)))
  h.profiles = [{ id: P, name: 'K', accountEmail: EMAIL, createdAt: 1 }]
  h.disk = {}
  h.saves.length = 0
  h.sessions.clear()
  h.sessionProfile.clear()
  h.remote.clear()
  h.usageStatus = 200
  h.requests = 0
  h.logs.length = 0
  h.strict = undefined
  h.body = null
  setClaudeAccountDataAllowed(() => true)
  setLiveUsageTranscriptProfile((t) => /^\/profiles\/([^/]+)\//.exec(t)?.[1])
  setLiveUsageSessionReports(null)
  _resetLiveUsageForTest()
  _resetSnapshotsForTest()
  _resetUsageCheckerForTest()
})
afterEach(() => {
  vi.useRealTimers()
  _resetUsageCheckerForTest()
  _resetSnapshotsForTest()
  setClaudeAccountDataAllowed(() => true)
  // TEST CLEANUP GUARD: this suite's own temp folder only.
  if (h.root && path.basename(h.root).startsWith(PREFIX)) fs.rmSync(h.root, { recursive: true, force: true })
})

describe('each reading a session delivers is kept (#509)', () => {
  it('is written to the snapshots once SNAPSHOT_SAVE_DELAY_MS has passed, one write for every reading in that time', () => {
    vi.useFakeTimers({ now: Date.now(), toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    sessionDelivered('s1', [five(21)])
    sessionDelivered('s1', [five(22)])
    expect(h.saves).toHaveLength(0)
    vi.advanceTimersByTime(SNAPSHOT_SAVE_DELAY_MS)
    expect(h.saves).toHaveLength(1)
    expect(percents((h.saves[0][P] as { buckets: UsageBucket[] }).buckets)).toEqual(['session:=22'])
    expect(h.requests).toBe(0)
  })

  it('a reading still waiting is written at quit, and no timer is left', () => {
    vi.useFakeTimers({ now: Date.now(), toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    sessionDelivered('s1', [five(31)])
    stopAccountUsageChecker()
    expect(h.saves).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('after its session ends the idle card shows it, and so does the next start', async () => {
    writeCreds(Date.now() + HOUR)
    h.disk = { [P]: { buckets: [five(5)], fetchedAt: Date.now() - 5 * HOUR } }
    sessionDelivered('s1', [five(44)], 60_000)
    sessionEnded()
    expect(percents((await accountUsageNow(P)).buckets)).toEqual(['session:=44'])
    stopAccountUsageChecker()
    // A new start: the snapshots on disk are all there is.
    _resetLiveUsageForTest()
    _resetSnapshotsForTest()
    const r = await accountUsageNow(P)
    expect(percents(r.buckets)).toEqual(['session:=44'])
    expect(r.stale).toBe(true)
    expect(h.requests).toBe(0)
  })
})

describe('a status line cache file is adopted at start when newer (#509)', () => {
  const ANSWER = { five_hour: { utilization: 61, resets_at: null }, seven_day: { utilization: 12, resets_at: null } }

  it('newer than the saved figure: its windows are the reading, with the file\'s time, and they are saved', async () => {
    writeCreds(Date.now() + HOUR)
    const saved = Date.now() - 6 * HOUR
    const cached = Date.now() - HOUR
    h.disk = { [P]: { buckets: [five(5)], fetchedAt: saved } }
    writeCache(ANSWER, cached)
    const r = await accountUsageNow(P)
    expect(r.buckets.find((b) => b.key.startsWith('session'))?.percent).toBe(61)
    expect(Math.abs(r.fetchedAt - cached)).toBeLessThan(1_000)
    expect(h.saves.length).toBeGreaterThan(0)
    expect(h.requests).toBe(0)
  })

  it('older than the saved figure: ignored', async () => {
    writeCreds(Date.now() + HOUR)
    h.disk = { [P]: { buckets: [five(5)], fetchedAt: Date.now() - HOUR } }
    writeCache(ANSWER, Date.now() - 6 * HOUR)
    expect(percents((await accountUsageNow(P)).buckets)).toEqual(['session:=5'])
  })

  it('only the file named by the account\'s own email; none with Claude Code off', async () => {
    writeCreds(Date.now() + HOUR)
    h.disk = { [P]: { buckets: [five(5)], fetchedAt: Date.now() - 6 * HOUR } }
    writeCache(ANSWER, Date.now() - HOUR, 'someone-else@example.test')
    expect(percents((await accountUsageNow(P)).buckets)).toEqual(['session:=5'])
    _resetSnapshotsForTest()
    writeCache(ANSWER, Date.now() - HOUR)
    setClaudeAccountDataAllowed(() => false)
    await accountUsageNow(P)
    setClaudeAccountDataAllowed(() => true)
    // Adopted on the first read with Claude Code on, not before.
    expect(h.saves).toHaveLength(0)
    expect((await accountUsageNow(P)).buckets.find((b) => b.key.startsWith('session'))?.percent).toBe(61)
  })

  it('an answer with no window (an error the script cached) is not a reading', async () => {
    writeCreds(Date.now() + HOUR)
    h.disk = { [P]: { buckets: [five(5)], fetchedAt: Date.now() - 6 * HOUR } }
    writeCache({ error: { type: 'rate_limit_error' } }, Date.now() - HOUR)
    expect(percents((await accountUsageNow(P)).buckets)).toEqual(['session:=5'])
  })
})

describe('the newest reading wins, and a failed check falls back to it (#509)', () => {
  it('a check that fails shows the session\'s reading that is newer than the last check, not the check\'s', async () => {
    writeCreds(Date.now() + HOUR)
    h.disk = { [P]: { buckets: [five(40)], fetchedAt: Date.now() - 2 * HOUR } }
    sessionDelivered('s1', [five(60)], HOUR)
    sessionEnded()
    h.usageStatus = 500
    const r = await fetchAccountUsage(P)
    expect(h.requests).toBe(1)
    expect(r).toMatchObject({ status: 'ok', stale: true })
    expect(percents(r.buckets)).toEqual(['session:=60'])
  })

  it('a reading older than the one held changes none of its windows', async () => {
    h.disk = { [P]: { buckets: [five(70)], fetchedAt: Date.now() - 60_000 } }
    sessionDelivered('s1', [five(10)], HOUR)
    sessionEnded()
    writeCreds(Date.now() + HOUR)
    expect(percents((await accountUsageNow(P)).buckets)).toEqual(['session:=70'])
  })
})

describe('a window a newer reading lacks keeps its own age (#509 recheck)', () => {
  it('mergeReadings: the newer one\'s windows, then the older one\'s others with the older time; credits with their own time', () => {
    const older = { buckets: [five(10), week(20), model(30)], credits: CREDITS, fetchedAt: 1_000 }
    const newer = { buckets: [five(50), week(60)], fetchedAt: 9_000 }
    const m = mergeReadings(newer, older)
    expect(percents(m.buckets)).toEqual(['session:=50', 'weekly_all:=60', 'weekly:Fable=30'])
    expect(m.buckets[0].readingAt).toBeUndefined()
    expect(m.buckets[2].readingAt).toBe(1_000)
    expect(m.fetchedAt).toBe(9_000)
    expect(m.credits).toEqual(CREDITS)
    expect(m.creditsFetchedAt).toBe(1_000)
    // A window already older keeps its own time, not the reading's.
    const again = mergeReadings({ buckets: [five(55)], fetchedAt: 12_000 }, m)
    expect(again.buckets.find((b) => b.key === 'weekly:Fable')?.readingAt).toBe(1_000)
    expect(again.buckets.find((b) => b.key === 'weekly_all:')?.readingAt).toBe(9_000)
  })

  it('a helper tab\'s 5-hour and weekly windows keep the account\'s weekly limit by model, with that window\'s age', async () => {
    const checkedAt = Date.now() - 4 * HOUR
    h.disk = { [P]: { buckets: [five(10), week(20), model(30)], fetchedAt: checkedAt } }
    noteHelperTabSession('tab-1', P)
    recordHelperTabUsage('tab-1', P, [five(51), week(52)])
    const r = await accountUsageNow(P)
    expect(r).toMatchObject({ inSession: true, sessionReading: true })
    expect(percents(r.buckets)).toEqual(['session:=51', 'weekly_all:=52', 'weekly:Fable=30'])
    expect(r.buckets[2].readingAt).toBe(checkedAt)
    expect(r.buckets[0].readingAt).toBeUndefined()
  })
})

// PARI42 PR 2, D2: a window only an OLDER open session reports is shown with
// that session's time, not the newest session's (openSessionFigure used to
// hand it over with no time of its own, so it posed as read at the newest
// session's time).
describe('two open sessions: a window only the older one reports keeps that session\'s time', () => {
  it('the older session alone has the window of one model: it comes back with the older session\'s time', async () => {
    const t0 = Date.now()
    sessionDelivered('s-old', [five(10), week(20), model(30)], 3 * HOUR)
    sessionDelivered('s-new', [five(50), week(60)], 0)
    const r = await accountUsageNow(P)
    expect(percents(r.buckets)).toEqual(['session:=50', 'weekly_all:=60', 'weekly:Fable=30'])
    const fable = r.buckets.find((x) => x.key === 'weekly:Fable')
    expect(fable?.readingAt).toBeGreaterThanOrEqual(t0 - 3 * HOUR)
    expect(fable?.readingAt).toBeLessThan(t0 - 3 * HOUR + 60_000)
    // The newest session's own windows carry no time of their own: they are the figure's.
    expect(r.buckets[0].readingAt).toBeUndefined()
  })

  it('a window the older session reports with a time of its own keeps that time', async () => {
    const t0 = Date.now()
    sessionDelivered('s-old', [five(10), model(30, { readingAt: t0 - 5 * HOUR })], 3 * HOUR)
    sessionDelivered('s-new', [five(50)], 0)
    const r = await accountUsageNow(P)
    expect(r.buckets.find((x) => x.key === 'weekly:Fable')?.readingAt).toBe(t0 - 5 * HOUR)
  })
})

describe('a helper tab that ends and starts again with the same id (#509 recheck)', () => {
  it('ended, then started on the same account: holds nothing until its first status, then waits for its session\'s first reading until its first frame', async () => {
    writeCreds(Date.now() + HOUR)
    noteHelperTabSession('tab-1', P)
    recordHelperTabUsage('tab-1', P, [five(41)])
    noteHelperTabSession('tab-1', null)
    noteHelperTabSession('tab-1', P)
    // PARI42 D18: a start that has sent no status holds no account; the earlier start's reading is the account's last.
    expect((await accountUsageNow(P)).inSession).toBeUndefined()
    noteHelperTabStatus('tab-1')
    const before = await accountUsageNow(P)
    expect(before).toMatchObject({ inSession: true, sessionReading: false })
    recordHelperTabUsage('tab-1', P, [five(42)])
    const after = await accountUsageNow(P)
    expect(after).toMatchObject({ inSession: true, sessionReading: true })
    expect(percents(after.buckets)).toEqual(['session:=42'])
  })

  it('a window a machine dated keeps that time when it is filed, however late the frame came', () => {
    const dated = Date.now() - 10 * HOUR
    noteHelperTabSession('tab-1', P)
    recordHelperTabUsage('tab-1', P, [five(41, { readingAt: dated })])
    expect(usage.lastKnownUsage().find((u) => u.profileId === P)?.buckets.map((b) => b.readingAt)).toEqual([dated])
  })

  it('started again with no end between: the earlier start\'s reading is not its new session\'s', async () => {
    writeCreds(Date.now() + HOUR)
    noteHelperTabSession('tab-1', P)
    recordHelperTabUsage('tab-1', P, [five(41)])
    noteHelperTabSession('tab-1', P)
    noteHelperTabStatus('tab-1') // the new start's first status, with no window in it
    const r = await accountUsageNow(P)
    expect(r).toMatchObject({ inSession: true, sessionReading: false })
    // The earlier reading is still the account's last reading, with its time.
    expect(percents(r.buckets)).toEqual(['session:=41'])
  })
})

// F1.1 (owner, 12 Dec 2026): a helper tab's frame whose 5h or weekly window
// cannot be the account's is refused whole. One account has one reset per
// live window: when the frame and the account's held reading both carry a
// window with its reset still ahead, and the two resets are more than 5
// minutes apart, the frame is another account's (a tab's first frames after
// its CLI signed in as another account), and nothing of it is filed.
describe('a helper tab\'s frame that names another account\'s windows is refused whole (F1.1)', () => {
  const at = (iso: string) => Date.parse(iso)
  const win = (key: 'session:' | 'weekly_all:', percent: number, resetsAt: string): UsageBucket =>
    key === 'session:' ? five(percent, { resetsAt }) : { ...week(percent), resetsAt }
  const known = () => lastKnown().map((b) => `${b.key}=${b.percent}@${b.resetsAt}`)
  const lastKnown = () => usage.lastKnownUsage().find((u) => u.profileId === P)?.buckets ?? []

  it('the incident: the account held its own week (resetting 13 Dec); a frame with a week resetting 12 Dec is not filed, and the held reading stays', () => {
    const heldAt = at('2026-12-08T07:49:28.445Z')
    h.disk = { [P]: { buckets: [win('weekly_all:', 40, B_OWN_WEEKLY_RESETS), model(66)], fetchedAt: heldAt } }
    noteHelperTabSession('tab-1', P)
    recordHelperTabUsage('tab-1', P, foreignFrameBuckets(), FRAME_AT)
    expect(known()).toEqual([`weekly_all:=40@${B_OWN_WEEKLY_RESETS}`, 'weekly:Fable=66@'])
    expect(usage.lastKnownUsage().find((u) => u.profileId === P)?.fetchedAt).toBe(heldAt)
  })

  it('the 5h window alone disagreeing refuses the whole frame, its week too', () => {
    h.disk = { [P]: { buckets: [win('session:', 10, '2026-12-08T12:00:00.000Z')], fetchedAt: FRAME_AT - HOUR } }
    noteHelperTabSession('tab-1', P)
    recordHelperTabUsage('tab-1', P, foreignFrameBuckets(), FRAME_AT)
    expect(known()).toEqual(['session:=10@2026-12-08T12:00:00.000Z'])
  })

  it('a frame refused says so once in the log, with the tab id and counts only', () => {
    h.disk = { [P]: { buckets: [win('weekly_all:', 40, B_OWN_WEEKLY_RESETS)], fetchedAt: FRAME_AT - HOUR } }
    noteHelperTabSession('tab-1', P)
    recordHelperTabUsage('tab-1', P, foreignFrameBuckets(), FRAME_AT)
    recordHelperTabUsage('tab-1', P, foreignFrameBuckets(), FRAME_AT + 1000)
    const said = h.logs.filter((m) => m.includes('tab-1'))
    expect(said).toHaveLength(1)
    expect(said[0]).not.toMatch(/@/)
  })
})

// F1.1 guards: what is not a contradiction is filed as before.
describe('a helper tab\'s frame is filed when nothing says it is another account\'s (F1.1 guards)', () => {
  const at = (iso: string) => Date.parse(iso)
  const win = (key: 'session:' | 'weekly_all:', percent: number, resetsAt: string): UsageBucket =>
    key === 'session:' ? five(percent, { resetsAt }) : { ...week(percent), resetsAt }
  const filed = () => usage.lastKnownUsage().find((u) => u.profileId === P)?.fetchedAt

  const cases: Array<[string, UsageBucket[]]> = [
    // The held week's reset has passed: a new week began, its reset is new.
    ['the held window is past its reset', [win('weekly_all:', 90, '2026-12-08T06:00:00.000Z')]],
    // A reading's reset carries a fraction of a second, or a minute or two.
    ['the two resets are within 5 minutes', [win('weekly_all:', 90, '2026-12-12T06:04:00.000Z'), win('session:', 3, '2026-12-08T10:50:00.048574+00:00')]],
    // A held window with no reset time says nothing.
    ['the held window has no reset time', [{ ...week(90), resetsAt: '' }]],
    // Only one of them carries the window.
    ['no window both carry', [model(66)]],
  ]
  for (const [name, held] of cases) {
    it(`${name}: filed`, () => {
      h.disk = { [P]: { buckets: held, fetchedAt: FRAME_AT - HOUR } }
      noteHelperTabSession('tab-1', P)
      recordHelperTabUsage('tab-1', P, foreignFrameBuckets(), FRAME_AT)
      expect(filed()).toBe(FRAME_AT)
    })
  }

  it('a frame whose own reset has passed is not compared: filed', () => {
    h.disk = { [P]: { buckets: [win('session:', 10, '2026-12-08T12:00:00.000Z')], fetchedAt: FRAME_AT - HOUR } }
    noteHelperTabSession('tab-1', P)
    const late = at('2026-12-08T11:00:00.000Z')
    recordHelperTabUsage('tab-1', P, [win('session:', 7, '2026-12-08T10:50:00.000Z')], late)
    expect(filed()).toBe(late)
  })

  it('no held reading at all: filed', () => {
    noteHelperTabSession('tab-1', P)
    recordHelperTabUsage('tab-1', P, foreignFrameBuckets(), FRAME_AT)
    expect(filed()).toBe(FRAME_AT)
  })
})

// Owner, 12 Dec 2026: a tab that attached to a kept session with no launch
// kept for it files a frame only when it agrees with the account's held
// reading; the first that agrees files, and the tab's frames are filed as
// any other's from then on.
describe('an attach with no launch kept files only on agreement', () => {
  const win = (key: 'session:' | 'weekly_all:', percent: number, resetsAt: string): UsageBucket =>
    key === 'session:' ? five(percent, { resetsAt }) : { ...week(percent), resetsAt }
  const filed = () => usage.lastKnownUsage().find((u) => u.profileId === P)?.fetchedAt
  const HELD_RESET = '2026-12-12T06:00:00.000Z'
  beforeEach(async () => { (await import('../../src/main/remote-helper/tab-launch-account'))._resetTabLaunchAccountsForTest() })

  it('nothing held to compare: nothing filed', async () => {
    const { setFilesOnAgreement } = await import('../../src/main/remote-helper/tab-launch-account')
    noteHelperTabSession('tab-1', P)
    setFilesOnAgreement('tab-1', true)
    recordHelperTabUsage('tab-1', P, foreignFrameBuckets(), FRAME_AT)
    expect(filed()).toBeUndefined()
  })

  it('a frame with no window the held reading carries ahead: not filed; the first that agrees is, and the next frames are filed as any other\'s', async () => {
    const { filesOnAgreement, setFilesOnAgreement } = await import('../../src/main/remote-helper/tab-launch-account')
    h.disk = { [P]: { buckets: [win('weekly_all:', 90, HELD_RESET)], fetchedAt: FRAME_AT - HOUR } }
    noteHelperTabSession('tab-1', P)
    setFilesOnAgreement('tab-1', true)
    // Only a 5h window: nothing both carry, so nothing agrees.
    recordHelperTabUsage('tab-1', P, [win('session:', 7, '2026-12-08T10:50:00.000Z')], FRAME_AT)
    expect(filed()).toBe(FRAME_AT - HOUR)
    // The week, its reset within a minute of the held one: agrees, filed.
    recordHelperTabUsage('tab-1', P, [win('weekly_all:', 91, '2026-12-12T06:00:30.000Z')], FRAME_AT + 1)
    expect(filed()).toBe(FRAME_AT + 1)
    expect(filesOnAgreement('tab-1')).toBe(false)
    // From then on, as any other tab's.
    recordHelperTabUsage('tab-1', P, [win('session:', 8, '2026-12-08T10:50:00.000Z')], FRAME_AT + 2)
    expect(filed()).toBe(FRAME_AT + 2)
  })

  it('a tab not marked files as before', () => {
    noteHelperTabSession('tab-1', P)
    recordHelperTabUsage('tab-1', P, foreignFrameBuckets(), FRAME_AT)
    expect(filed()).toBe(FRAME_AT)
  })
})

// Owner, 12 Dec 2026: what earlier builds filed is repaired once per build.
// At start the held readings (and histories) of removed accounts go; a
// removed account's go with it; an account's first whole reading repairs its
// weekly history before it is counted.
describe('the repair of what earlier builds filed', () => {
  const GONE = 'profile-gone01-a1b2c3'
  const BUILD = '2.1.3-beta.37'
  const snap = (percent: number) => ({ buckets: [five(percent)], fetchedAt: Date.now() - HOUR })
  let historyFile = ''
  async function history() {
    const mod = await import('../../src/main/usage/usage-history')
    historyFile = path.join(h.root, 'usage-history.json')
    const store = new mod.UsageHistoryStore(() => historyFile)
    mod._setUsageHistoryForTest(store)
    return { mod, store }
  }
  afterEach(async () => {
    usage.setUsageRepairBuild(null)
    ;(await import('../../src/main/usage/usage-history'))._setUsageHistoryForTest(null)
  })

  it('at start, once per build: a removed account\'s held reading and history go; an account on the list keeps them', async () => {
    await history()
    const at = Date.now() - 2 * HOUR
    fs.writeFileSync(historyFile, JSON.stringify({ version: 1, accounts: { [`profile:${GONE}`]: { days: [], weekly: [{ at, percent: 5 }] }, [`profile:${P}`]: { days: [], weekly: [{ at, percent: 6 }] }, 'registry:acct-b': { days: [], weekly: [{ at, percent: 7 }] } } }))
    h.disk = { [P]: snap(11), [GONE]: snap(12) }
    usage.setUsageRepairBuild(BUILD)
    expect(usage.pruneRemovedAccountsUsage()).toBe(1)
    expect(Object.keys(h.disk)).toEqual([P])
    const kept = JSON.parse(fs.readFileSync(historyFile, 'utf8'))
    expect(Object.keys(kept.accounts).sort()).toEqual([`profile:${P}`, 'registry:acct-b'])
    expect(kept.orphansPrunedFor).toBe(BUILD)
    // The same build again: nothing.
    h.disk = { [P]: snap(11), [GONE]: snap(12) }
    _resetSnapshotsForTest()
    expect(usage.pruneRemovedAccountsUsage()).toBeNull()
    expect(Object.keys(h.disk).sort()).toEqual([GONE, P].sort())
    expect(h.logs.join('\n')).not.toMatch(/@/)
  })

  it('a list that did not read, or names no account, removes nothing; with no build set nothing runs', async () => {
    await history()
    h.disk = { [P]: snap(11), [GONE]: snap(12) }
    usage.setUsageRepairBuild(BUILD)
    h.strict = null
    expect(usage.pruneRemovedAccountsUsage()).toBeNull()
    h.strict = []
    expect(usage.pruneRemovedAccountsUsage()).toBeNull()
    h.strict = undefined
    usage.setUsageRepairBuild(null)
    expect(usage.pruneRemovedAccountsUsage()).toBeNull()
    expect(Object.keys(h.disk).sort()).toEqual([GONE, P].sort())
    expect(fs.existsSync(historyFile)).toBe(false)
  })

  it('a removed account\'s held reading and history go with it; another\'s stay', async () => {
    await history()
    const at = Date.now() - 2 * HOUR
    fs.writeFileSync(historyFile, JSON.stringify({ version: 1, accounts: { [`profile:${GONE}`]: { days: [], weekly: [{ at, percent: 5 }] }, [`profile:${P}`]: { days: [], weekly: [{ at, percent: 6 }] } } }))
    h.disk = { [P]: snap(11), [GONE]: snap(12) }
    usage.forgetAccountUsage(GONE)
    expect(Object.keys(h.disk)).toEqual([P])
    expect(Object.keys(JSON.parse(fs.readFileSync(historyFile, 'utf8')).accounts)).toEqual([`profile:${P}`])
  })

  it('the first whole reading this build takes repairs the account\'s weekly history, before it is counted', async () => {
    const { store } = await history()
    const now = Date.now()
    const reset = now + 3 * 86_400_000
    const otherReset = now + 86_400_000
    // As an earlier build filed it: the account's own 30, another account's
    // 96 with its own reset, then the account's 32 (a false reset).
    store.note([{ ref: { source: 'profile', id: P }, reading: { at: now - 3 * HOUR, percent: 30, resetsAt: reset } }])
    store.note([{ ref: { source: 'profile', id: P }, reading: { at: now - 2 * HOUR, percent: 96, resetsAt: otherReset } }])
    store.note([{ ref: { source: 'profile', id: P }, reading: { at: now - HOUR, percent: 32, resetsAt: reset } }])
    writeCreds(now + HOUR)
    h.body = JSON.stringify({ seven_day: { utilization: 35, resets_at: new Date(reset).toISOString() } })
    usage.setUsageRepairBuild(BUILD)
    const r = await fetchAccountUsage(P)
    expect(r.status).toBe('ok')
    const rec = JSON.parse(fs.readFileSync(historyFile, 'utf8')).accounts[`profile:${P}`]
    expect(rec.weekly.map((p: { percent: number }) => p.percent)).toEqual([30, 32])
    expect(rec.weekly.some((p: { reset?: boolean }) => p.reset)).toBe(false)
    expect(rec.repairedFor).toBe(BUILD)
    expect(h.logs.some((m) => m.includes('repaired'))).toBe(true)
  })
})

// 2.1.3-beta.42 (PARI42 PR 8): a machine's saved copy of the limits, filed for a helper tab whose two names agree, with the
// copy's own time, by a frame's own checks; it is no status of the tab's.
describe('a machine\'s saved copy of the limits, filed for a helper tab (PARI42 PR 8)', () => {
  it('an older copy never replaces a newer window, and adds the windows the held figure lacks, with its own time', async () => {
    writeCreds(Date.now() + HOUR)
    const checkedAt = Date.now() - HOUR
    h.disk = { [P]: { buckets: [five(50), week(20)], fetchedAt: checkedAt } }
    noteHelperTabSession('tab-1', P)
    usage.recordHelperTabCopy('tab-1', P, { buckets: [five(10), model(30)], at: checkedAt - HOUR })
    const r = await accountUsageNow(P)
    expect(percents(r.buckets)).toEqual(['session:=50', 'weekly_all:=20', 'weekly:Fable=30'])
    expect(r.buckets[2].readingAt).toBe(checkedAt - HOUR)
    expect(r.inSession).toBeUndefined()
  })

  // PARI42 PR 8, review: the rule is per window, by the window's own time, not the figure's: a working tab files its frames every
  // few seconds, so the held figure as a whole is newer than any copy, and the limits by model and the credits would freeze.
  it('a newer copy renews a window by model and the credits, while the windows a frame has just filed stay', async () => {
    writeCreds(Date.now() + HOUR)
    const heldAt = Date.now() - 3 * HOUR
    h.disk = { [P]: { buckets: [five(50), week(20), model(41)], credits: { ...CREDITS, used: 1 }, fetchedAt: heldAt } }
    noteHelperTabSession('tab-1', P)
    usage.recordHelperTabUsage('tab-1', P, [five(60), week(21)])
    const copiedAt = Date.now() - 60_000
    usage.recordHelperTabCopy('tab-1', P, { buckets: [five(10), week(5), model(88)], credits: { ...CREDITS, used: 9 }, at: copiedAt })
    const r = await accountUsageNow(P)
    expect(percents(r.buckets)).toEqual(['session:=60', 'weekly_all:=21', 'weekly:Fable=88'])
    expect(r.buckets[2].readingAt).toBe(copiedAt)
    expect(r.credits?.used).toBe(9)
    expect(r.creditsFetchedAt).toBe(copiedAt)
  })

  it('an older copy renews neither: the model window and the credits held stay, with their own time', async () => {
    writeCreds(Date.now() + HOUR)
    const heldAt = Date.now() - HOUR
    h.disk = { [P]: { buckets: [five(50), model(41)], credits: { ...CREDITS, used: 1 }, fetchedAt: heldAt } }
    noteHelperTabSession('tab-1', P)
    usage.recordHelperTabUsage('tab-1', P, [five(60)])
    usage.recordHelperTabCopy('tab-1', P, { buckets: [model(88)], credits: { ...CREDITS, used: 9 }, at: heldAt - HOUR })
    const r = await accountUsageNow(P)
    expect(percents(r.buckets)).toEqual(['session:=60', 'weekly:Fable=41'])
    expect(r.buckets[1].readingAt).toBe(heldAt)
    expect(r.credits?.used).toBe(1)
  })

  it('a tab not open on the account files nothing', async () => {
    writeCreds(Date.now() + HOUR)
    usage.recordHelperTabCopy('tab-9', P, { buckets: [five(10)], at: Date.now() })
    expect((await accountUsageNow(P)).buckets).toEqual([])
  })
})
