// @vitest-environment node
//
// Plan P2 (rc.15), made whole in 2.1.3-beta.13 and
// 2.1.3-beta.25: an account a session is open on
// already has its usage on screen (that session's status line delivered it),
// so the Account usage page shows THAT figure and nothing else for it: no GET
// and no token refresh, ever, the primary account too, and however long ago
// the session last reported (an idle session's account is not used, so its
// figure still holds: the 90 s expiry that turned an idle session's card into
// "Last updated 10 min ago" is gone). With several sessions on one account the
// newest reading wins. Before its sessions report, the card says it waits for
// its session's first reading and keeps the last reading with its age. A
// session on another machine (an SSH tab, no local profile) counts too, filed
// by the account email its status line reports. Its report carries no
// transcript path, as the helper tab's status sends none. The background checker never queues an account in use.
//
// The page's read (accountUsageNow, allAccountsUsageNow,
// streamAccountsUsageNow) sends NOTHING for any account. Only the background
// check (fetchAccountUsage, usage-checker.ts) reads an idle account: a GET to
// api.anthropic.com while its token is valid, and nothing at all once it has
// lapsed (#509: the app renews no sign-in). The observable is the network.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { AccountProfile } from '../../src/shared/account-types'
import type { UsageBucket, CreditsInfo } from '../../src/shared/usage-types'

let profiles: AccountProfile[] = []
let tmpHome = ''
/** sessionId -> profileId, as claude-account-identity would resolve it. */
const profileBySession = new Map<string, string | undefined>()
/** profileIds a Claude Code session on this computer is open on (sessionsOnProfile). */
const inUse = new Set<string>()
/** profileIds held only by something that reports no status line: a plain
 *  shell under the account, the sign-in probe, a background run. */
const heldOnly = new Set<string>()
/** The session ids on a profile, where a case names them; otherwise the ids
 *  filed under it in profileBySession, else `session-on-<id>`. */
const sessionsOf = new Map<string, string[]>()
/** As claude-account-identity's remote map: an SSH session's reported profile. */
const remoteProfile = new Map<string, string>()
/** Seeded last-good snapshots (a prior real fetch), by profileId. */
let seededSnapshots: Record<string, { buckets: UsageBucket[]; credits?: unknown; fetchedAt: number }> = {}

function localSessionsOn(id: string): string[] {
  if (!inUse.has(id)) return []
  const named = sessionsOf.get(id)
  if (named) return named
  const filed = [...profileBySession].filter(([, p]) => p === id).map(([s]) => s)
  return filed.length > 0 ? filed : [`session-on-${id}`]
}

vi.mock('../../src/main/account-profiles', () => ({
  listProfiles: () => profiles,
  getProfileConfigDir: () => tmpHome,
  readProfileAccountEmail: () => null,
  atomicWriteSecure: vi.fn(),
  hardenCredentialFile: vi.fn(),
  // The sign-in folder has passed the owner-only check (the rule is off off Windows).
  credentialFoldersVerdict: () => ({ ok: true }),
}))
vi.mock('../../src/main/claude-account-identity', () => ({
  // As the real module: a session on the profile, or any other consumer.
  isProfileInUseByLiveSession: (id: string) => inUse.has(id) || heldOnly.has(id),
  sessionsOnProfile: (id: string) => localSessionsOn(id),
  getClaudeProfileId: (sessionId: string) => profileBySession.get(sessionId),
  noteRemoteSessionProfile: (sid: string, pid: string) => { if (pid) remoteProfile.set(sid, pid); else remoteProfile.delete(sid) },
  // S2.7.4: the tab's account the report names (the session directory's field); this file reads the store above.
  noteStatusLineAccount: () => {},
  remoteSessionsOnProfile: (pid: string) => [...remoteProfile].filter(([, p]) => p === pid).map(([s]) => s),
}))
vi.mock('../../src/main/usage/usage-snapshots', () => ({
  loadSnapshots: () => new Map(Object.entries(seededSnapshots)),
  saveSnapshots: () => true,
}))
vi.mock('../../src/main/debug-logger', () => ({ logWarn: vi.fn(), logInfo: vi.fn() }))

const requestedHosts: string[] = []
vi.mock('https', () => {
  const request = (opts: any, cb: (res: any) => void) => {
    requestedHosts.push(opts?.hostname ?? '')
    // A GET to the usage endpoint returns a tiny valid payload; anything else 400s.
    const isUsageGet = opts?.hostname === 'api.anthropic.com'
    const res: any = {
      statusCode: isUsageGet ? 200 : 400,
      headers: {},
      on: (ev: string, fn: (arg?: unknown) => void) => {
        if (ev === 'data' && isUsageGet) fn(JSON.stringify({ limits: [{ group: 'session', percent: 3, resets_at: '' }] }))
        if (ev === 'end') fn()
        return res
      },
    }
    cb(res)
    return { on: () => ({}), write: () => {}, end: () => {}, destroy: () => {}, setTimeout: () => {} }
  }
  return { default: { request }, request }
})

const { logInfo } = await import('../../src/main/debug-logger')
const {
  fetchAccountUsage, accountUsageNow, allAccountsUsageNow, streamAccountsUsageNow, recordLiveUsageForSession,
  setLiveUsageTranscriptProfile, setLiveUsageSessionReports, _resetLiveUsageForTest, _resetSnapshotsForTest,
  _usageCheckerForTest, _resetUsageCheckerForTest, noteHelperTabSession, noteHelperTabStatus, recordHelperTabUsage,
  setClaudeSignInProblem, setClaudeSignInProblems,
} = await import('../../src/main/usage/account-usage')
// The neutral usage module reads Anthropic's usage through the package's own reader (HDEF39 PR 2).
;(await import('../../src/main/usage/account-usage')).setClaudeUsageRead((await import('../../src/main/providers/claude/usage-read')).claudeUsageRead)
// The page's grouping, as the renderer computes it from the reading.
const { bandOf, usageRowEntry } = await import('../../src/renderer/utils/accountUsageGrid')

// P3.2: the recorder files a figure under a profile only when the session's
// transcript lies in that profile's folder (the Tokenomics folder rule, tested
// in tk-attribution). Here a stand-in for that rule: /profiles/<id>/projects/...
const transcriptOf = (sessionId: string, profileId = profileBySession.get(sessionId)) =>
  `/profiles/${profileId}/projects/p/00000000-0000-4000-8000-000000000000.jsonl`
const fakeFolderRule = (transcriptPath: string) => /^\/profiles\/([^/]+)\/projects\/[^/]+\/[^/]+\.jsonl$/.exec(transcriptPath)?.[1]

const USAGE_HOST = 'api.anthropic.com'

const profile = (over: Partial<AccountProfile>): AccountProfile => ({
  id: 'profile-x-1', name: 'Acct', accountEmail: 'x@example.com', createdAt: 0, ...over,
})
const bucket = (over: Partial<UsageBucket> = {}): UsageBucket =>
  ({ key: 'session:', label: '5h', group: 'session', percent: 12, resetsAt: '', severity: 'normal', ...over })
const CREDITS: CreditsInfo = { currency: 'USD', used: 1, limit: null, remaining: null, enabled: true }

/** A credentials file so a closed account's GET has a token: fresh (non-lapsed)
 *  by default; pass a past `expiresAt` for a lapsed token (nothing is sent for it). */
function writeCreds(expiresAt = Date.now() + 3_600_000): void {
  const dir = path.join(tmpHome, '.claude')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '.credentials.json'), JSON.stringify({
    claudeAiOauth: { accessToken: 'live-token', refreshToken: 'r', expiresAt },
  }))
}

/** A session on the profile on this computer, and the figure it delivered `ageMs` ago. */
function sessionDelivered(profileId: string, buckets: unknown[], opts: { hasCredits?: boolean; ageMs?: number; sessionId?: string } = {}): void {
  const sessionId = opts.sessionId ?? `sess-${profileId}`
  inUse.add(profileId)
  profileBySession.set(sessionId, profileId)
  recordLiveUsageForSession(sessionId, buckets, !!opts.hasCredits, transcriptOf(sessionId), Date.now() - (opts.ageMs ?? 0))
}

/** A session on another machine (no local profile) whose status line names
 *  `email`. By default with no transcript path: the SSH shim sends none (#516). */
function sshDelivered(sessionId: string, email: unknown, buckets: unknown[], transcript: unknown = undefined, ageMs = 0): void {
  profileBySession.set(sessionId, undefined)
  recordLiveUsageForSession(sessionId, buckets, false, transcript, Date.now() - ageMs, email)
}

beforeEach(() => {
  setLiveUsageTranscriptProfile(fakeFolderRule)
  setLiveUsageSessionReports(null) // every session reports, as main wires it for one launched with the status line
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-live-open-'))
  profiles = [profile({ id: 'profile-x-1' })]
  profileBySession.clear()
  inUse.clear()
  heldOnly.clear()
  sessionsOf.clear()
  remoteProfile.clear()
  seededSnapshots = {}
  requestedHosts.length = 0
  vi.mocked(logInfo).mockClear()
  _resetLiveUsageForTest()
  _resetSnapshotsForTest() // so each test's seededSnapshots is hydrated fresh
  _resetUsageCheckerForTest()
  writeCreds()
})
afterEach(() => {
  _resetUsageCheckerForTest()
  setClaudeSignInProblem(null)
  setClaudeSignInProblems(null)
  try { fs.rmSync(tmpHome, { recursive: true, force: true }) } catch { /* ignore */ }
})

describe('an account a session is open on reads live from that session only (#378, #509)', () => {
  it('serves the delivered buckets, live, with NO network request', async () => {
    sessionDelivered('profile-x-1', [bucket({ percent: 41 })])

    const r = await accountUsageNow('profile-x-1')
    expect(r.status).toBe('ok')
    expect(r.stale).toBe(false)
    expect(r.inSession).toBe(true)
    expect(r.sessionReading).toBe(true)
    expect(r.buckets.map((b) => b.percent)).toEqual([41])
    expect(requestedHosts).toEqual([])
  })

  it('the background check of an account in use sends nothing either', async () => {
    writeCreds(Date.now() - 60_000) // lapsed: the case in which an idle account WOULD renew
    sessionDelivered('profile-x-1', [bucket({ percent: 41 })], { hasCredits: true })

    const r = await fetchAccountUsage('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.inSession).toBe(true)
    expect(r.buckets.map((b) => b.percent)).toEqual([41])
  })

  // #509: the app renews no sign-in, so a lapsed token sends nothing at all.
  it('control: an idle account\'s background check does hit the usage endpoint; a lapsed token sends nothing', async () => {
    const r = await fetchAccountUsage('profile-x-1')
    expect(requestedHosts).toContain(USAGE_HOST)
    expect(r.status).toBe('ok')
    expect(r.inSession).toBeUndefined()

    requestedHosts.length = 0
    writeCreds(Date.now() - 60_000)
    await fetchAccountUsage('profile-x-1')
    expect(requestedHosts).toEqual([])
  })

  it('the status line reading wins over a newer polled one: an account in use never shows a poll', async () => {
    // The background check read the account 1 s ago (77%); its session reported 11% a minute ago.
    seededSnapshots = { 'profile-x-1': { buckets: [bucket({ percent: 77 })], fetchedAt: Date.now() - 1_000 } }
    sessionDelivered('profile-x-1', [bucket({ percent: 11 })], { ageMs: 60_000 })

    const r = await accountUsageNow('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.buckets.map((b) => b.percent)).toEqual([11])
    expect(r.sessionReading).toBe(true)
    expect(r.stale).toBe(false)
  })

  it('a reading from a session idle for ten minutes is still live, not "Last updated"', async () => {
    const age = 10 * 60_000
    const before = Date.now()
    sessionDelivered('profile-x-1', [bucket({ percent: 64 })], { ageMs: age })
    const after = Date.now()

    const r = await accountUsageNow('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.status).toBe('ok')
    expect(r.stale).toBe(false)
    expect(r.sessionReading).toBe(true)
    // The figure's own time, not the time of this read (the card adds its age).
    expect(r.fetchedAt).toBeGreaterThanOrEqual(before - age)
    expect(r.fetchedAt).toBeLessThanOrEqual(after - age)
  })

  it('with several sessions on one account the newest reading wins', async () => {
    sessionDelivered('profile-x-1', [bucket({ percent: 30 })], { sessionId: 'sess-a', ageMs: 5_000 })
    sessionDelivered('profile-x-1', [bucket({ percent: 35 })], { sessionId: 'sess-b', ageMs: 1_000 })
    sessionDelivered('profile-x-1', [bucket({ percent: 20 })], { sessionId: 'sess-c', ageMs: 9_000 })

    const r = await accountUsageNow('profile-x-1')
    expect(r.buckets.map((b) => b.percent)).toEqual([35])
  })

  it('a delivered figure with credits: no credits fetched before, so no credits row', async () => {
    sessionDelivered('profile-x-1', [bucket({ percent: 22 })], { hasCredits: true })

    const r = await accountUsageNow('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.credits).toBeUndefined()
    expect(r.creditsFetchedAt).toBeUndefined()
  })

  it('credits a prior check cached are shown with the time of that check', async () => {
    const fetchedAt = Date.now() - 3 * 3_600_000
    seededSnapshots = { 'profile-x-1': { buckets: [bucket({ percent: 5 })], credits: CREDITS, fetchedAt } }
    sessionDelivered('profile-x-1', [bucket({ percent: 30 })])

    const r = await accountUsageNow('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.buckets.map((b) => b.percent)).toEqual([30])
    expect(r.credits).toEqual(CREDITS)
    expect(r.creditsFetchedAt).toBe(fetchedAt)
  })

  it('before its session reports: waiting for its session\'s first reading, with the last reading and its own time', async () => {
    const fetchedAt = Date.now() - 2 * 3_600_000
    seededSnapshots = { 'profile-x-1': { buckets: [bucket({ percent: 9 })], credits: CREDITS, fetchedAt } }
    inUse.add('profile-x-1') // session just spawned; nothing recorded

    const r = await accountUsageNow('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.status).toBe('ok')
    expect(r.inSession).toBe(true)
    expect(r.sessionReading).toBe(false)
    expect(r.fetchedAt).toBe(fetchedAt)
    expect(r.buckets.map((b) => b.percent)).toEqual([9])
  })

  it('before its session reports, with no reading at all: waiting, with no request', async () => {
    inUse.add('profile-x-1')

    const r = await accountUsageNow('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.status).toBe('waiting')
    expect(r.inSession).toBe(true)
    expect(r.sessionReading).toBe(false)
    expect(r.buckets).toEqual([])
  })

  it('a reading from the account\'s earlier session is not its open session\'s first reading', async () => {
    // An earlier session reported 50%, then ended; a new one opened and has not reported.
    sessionDelivered('profile-x-1', [bucket({ percent: 50 })], { sessionId: 'sess-old' })
    sessionsOf.set('profile-x-1', ['sess-new'])

    const r = await accountUsageNow('profile-x-1')
    expect(r.sessionReading).toBe(false)
    expect(r.buckets.map((b) => b.percent)).toEqual([50]) // the last reading, with its time
  })

  it('in use with no sign-in at all: Not signed in, with no request', async () => {
    fs.rmSync(path.join(tmpHome, '.claude', '.credentials.json'))
    seededSnapshots = { 'profile-x-1': { buckets: [bucket()], fetchedAt: Date.now() - 3_600_000 } }
    inUse.add('profile-x-1')

    const r = await accountUsageNow('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.status).toBe('needs-login')
  })

  it('the PRIMARY account reads live from its session the same way, with no request', async () => {
    profiles = [profile({ id: 'profile-x-1', isPrimary: true })]
    sessionDelivered('profile-x-1', [bucket({ percent: 51 })])

    const r = await accountUsageNow('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.isPrimary).toBe(true)
    expect(r.buckets.map((b) => b.percent)).toEqual([51])
  })

  it('an account held only by something with no status line is idle: the check reads it, never renewing', async () => {
    heldOnly.add('profile-x-1')
    const r = await fetchAccountUsage('profile-x-1')
    expect(requestedHosts).toEqual([USAGE_HOST])
    expect(r.inSession).toBeUndefined()

    requestedHosts.length = 0
    writeCreds(Date.now() - 60_000)
    await fetchAccountUsage('profile-x-1')
    expect(requestedHosts).toEqual([]) // a lapsed token: nothing is sent (#509)
  })

  it('another account\'s delivered or fetched figure is never shown for this one', async () => {
    profiles = [profile({ id: 'profile-a-1' }), profile({ id: 'profile-b-2' })]
    seededSnapshots = { 'profile-a-1': { buckets: [bucket({ percent: 88 })], credits: CREDITS, fetchedAt: Date.now() - 1_000 } }
    sessionDelivered('profile-a-1', [bucket({ percent: 99 })])
    inUse.add('profile-b-2') // a session on B that has delivered nothing

    const r = await accountUsageNow('profile-b-2')
    expect(requestedHosts).toEqual([])
    expect(r.status).toBe('waiting')
    expect(r.buckets).toEqual([])
    expect(r.credits).toBeUndefined()
  })
})

describe('a session on another machine (SSH) counts as open on the account its status line names (#509)', () => {
  it('its reading is filed under the profile with that email, live, and the account is in use', async () => {
    sshDelivered('ssh-1', 'X@Example.com ', [bucket({ percent: 44 })])

    const r = await accountUsageNow('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.inSession).toBe(true)
    expect(r.sessionReading).toBe(true)
    expect(r.buckets.map((b) => b.percent)).toEqual([44])
  })

  // The shape a real SSH shim sends. Its report
  // carried no transcript path, and the sink dropped it for that alone, so
  // an account in use only over SSH read Not in use at its last reading.
  it('the report a real SSH tab sends, with no transcript path, is filed under the account, and the account is in use (#516)', async () => {
    sshDelivered('ssh-1', 'x@example.com', [bucket({ percent: 13 })], undefined)

    expect(remoteProfile.get('ssh-1')).toBe('profile-x-1')
    const r = await accountUsageNow('profile-x-1')
    expect(r).toMatchObject({ status: 'ok', inSession: true, sessionReading: true })
    expect(r.buckets.map((b) => b.percent)).toEqual([13])
    expect(requestedHosts).toEqual([])
  })

  it('a report that is not filed says why in the log, once per session, with neither the email nor a path (#516)', async () => {
    sshDelivered('ssh-1', 'someone-else@example.com', [bucket()])
    sshDelivered('ssh-1', 'someone-else@example.com', [bucket()])
    sshDelivered('ssh-2', undefined, [bucket()])
    sshDelivered('ssh-3', 'x@example.com', [bucket()]) // filed: no line

    const lines = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[account-usage]'))
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain('session ssh-1 ')
    expect(lines[0]).toContain('no account profile on this computer has the email its status line names')
    expect(lines[1]).toContain('session ssh-2 ')
    expect(lines[1]).toContain('its status line names no account email')
    for (const l of lines) expect(l).not.toMatch(/@|example|\//)
  })

  it('an email this computer holds no profile for, or none at all, files nothing', async () => {
    sshDelivered('ssh-1', 'someone-else@example.com', [bucket()])
    sshDelivered('ssh-2', undefined, [bucket()])
    sshDelivered('ssh-3', 42, [bucket()])

    const r = await accountUsageNow('profile-x-1')
    expect(r.inSession).toBeUndefined()
    expect(remoteProfile.size).toBe(0)
  })

  it('a session that switches to an account this computer does not hold no longer counts as open on the earlier one', async () => {
    sshDelivered('ssh-1', 'x@example.com', [bucket()])
    expect((await accountUsageNow('profile-x-1')).inSession).toBe(true)
    sshDelivered('ssh-1', 'someone-else@example.com', [bucket()])
    expect((await accountUsageNow('profile-x-1')).inSession).toBeUndefined()
  })

  it('local and SSH sessions on one account: the newest reading wins', async () => {
    sessionDelivered('profile-x-1', [bucket({ percent: 10 })], { ageMs: 30_000 })
    sshDelivered('ssh-1', 'x@example.com', [bucket({ percent: 15 })], undefined, 1_000)

    expect((await accountUsageNow('profile-x-1')).buckets.map((b) => b.percent)).toEqual([15])
  })
})

describe('the background checker never queues an account in use (#509)', () => {
  it('local and SSH sessions both take their accounts out of the queue; a parked one is never in it', async () => {
    profiles = [
      profile({ id: 'profile-local', accountEmail: 'l@example.com' }),
      profile({ id: 'profile-ssh', accountEmail: 's@example.com' }),
      profile({ id: 'profile-waiting', accountEmail: 'w@example.com' }),
      profile({ id: 'profile-idle', accountEmail: 'i@example.com' }),
      profile({ id: 'profile-parked', accountEmail: 'p@example.com', active: false }),
    ]
    sessionDelivered('profile-local', [bucket()])
    sshDelivered('ssh-1', 's@example.com', [bucket()])
    inUse.add('profile-waiting') // open, not reported yet: still in use

    const queued = [..._usageCheckerForTest().queueNow().keys()]
    expect(queued).toEqual(['profile-idle'])
  })

  it('an account whose only session was launched without the app\'s status line is idle, so it is queued', async () => {
    inUse.add('profile-x-1')
    setLiveUsageSessionReports((sid) => sid !== 'session-on-profile-x-1')

    expect([..._usageCheckerForTest().queueNow().keys()]).toEqual(['profile-x-1'])
    const r = await accountUsageNow('profile-x-1')
    expect(r.inSession).toBeUndefined()
  })

  it('an account with one reporting and one non-reporting session is in use', async () => {
    inUse.add('profile-x-1')
    sessionsOf.set('profile-x-1', ['sess-quiet', 'sess-reporting'])
    setLiveUsageSessionReports((sid) => sid !== 'sess-quiet')

    expect([..._usageCheckerForTest().queueNow().keys()]).toEqual([])
    expect((await accountUsageNow('profile-x-1')).inSession).toBe(true)
  })

  it('a session the check cannot answer for counts as reporting', async () => {
    inUse.add('profile-x-1')
    setLiveUsageSessionReports(() => { throw new Error('boom') })

    expect((await accountUsageNow('profile-x-1')).inSession).toBe(true)
    expect(requestedHosts).toEqual([])
  })
})

describe('the page never sends a request (#509)', () => {
  it('every way the page reads sends nothing, for idle, lapsed and in-use accounts alike', async () => {
    writeCreds(Date.now() - 60_000) // lapsed: a check would renew it
    profiles = [profile({ id: 'profile-open-1' }), profile({ id: 'profile-closed-2' }), profile({ id: 'profile-primary', isPrimary: true })]
    sessionDelivered('profile-open-1', [bucket({ percent: 10 })], { sessionId: 's1' })

    const all = await allAccountsUsageNow()
    const streamed: string[] = []
    await streamAccountsUsageNow((u) => streamed.push(u.profileId))
    const one = await accountUsageNow('profile-closed-2')
    expect(requestedHosts).toEqual([])
    expect(all.map((r) => r.profileId)).toEqual(['profile-open-1', 'profile-closed-2', 'profile-primary'])
    expect(streamed).toEqual(['profile-open-1', 'profile-closed-2', 'profile-primary'])
    expect(one.status).toBe('error')
    expect(one.detail).toBe('no reading yet')
  })

  it('an idle account shows its last reading, marked stale (the page projects it), with its own time', async () => {
    const fetchedAt = Date.now() - 4 * 3_600_000
    seededSnapshots = { 'profile-x-1': { buckets: [bucket({ percent: 70, resetsAt: new Date(Date.now() - 60_000).toISOString() })], fetchedAt } }

    const r = await accountUsageNow('profile-x-1')
    expect(requestedHosts).toEqual([])
    expect(r.status).toBe('ok')
    expect(r.stale).toBe(true)
    expect(r.fetchedAt).toBe(fetchedAt)
    expect(r.buckets[0].percent).toBe(70) // the reading as it was: the page reads it 0% used past its reset
  })

  it('an idle account\'s last session reading, newer than its last check, is its last reading', async () => {
    seededSnapshots = { 'profile-x-1': { buckets: [bucket({ percent: 5 })], fetchedAt: Date.now() - 3_600_000 } }
    sessionDelivered('profile-x-1', [bucket({ percent: 25 })], { ageMs: 60_000 })
    inUse.delete('profile-x-1') // the session ended

    const r = await accountUsageNow('profile-x-1')
    expect(r.inSession).toBeUndefined()
    expect(r.buckets.map((b) => b.percent)).toEqual([25])
  })

  it('reading what main holds starts no background check', async () => {
    await allAccountsUsageNow()
    await accountUsageNow('profile-x-1')
    // No checker was made by the page's reads: the queue is empty until main starts it.
    expect((await accountUsageNow('profile-x-1')).nextCheckAt).toBeUndefined()
    expect(requestedHosts).toEqual([])
  })

  it('propagates a throw from onResult (the caller owns its handler)', async () => {
    await expect(streamAccountsUsageNow(() => { throw new Error('handler boom') })).rejects.toThrow('handler boom')
  })
})

describe('recordLiveUsageForSession: what it stores', () => {
  it('ignores an empty or all-malformed bucket set', async () => {
    inUse.add('profile-x-1')
    profileBySession.set('sess-1', 'profile-x-1')
    recordLiveUsageForSession('sess-1', [], false, transcriptOf('sess-1'))
    recordLiveUsageForSession('sess-1', [{ nope: 1 }, 'bad', null], false, transcriptOf('sess-1'))

    const r = await accountUsageNow('profile-x-1')
    expect(r.status).toBe('waiting')
    expect(requestedHosts).toEqual([])
  })

  it('drops malformed buckets but keeps the valid ones', async () => {
    inUse.add('profile-x-1')
    profileBySession.set('sess-1', 'profile-x-1')
    recordLiveUsageForSession('sess-1', [bucket({ percent: 7 }), { key: 1 }, bucket({ key: 'weekly:', label: 'Weekly', group: 'weekly', percent: 20 })], false, transcriptOf('sess-1'))

    const r = await accountUsageNow('profile-x-1')
    expect(r.buckets.map((b) => b.percent)).toEqual([7, 20])
  })
})

describe('the delivered figure belongs to the profile whose folder holds the transcript (P3.2, Switch account)', () => {
  it('a write from the session\'s previous run under another profile is not filed under its current one', async () => {
    inUse.add('profile-x-1')
    profileBySession.set('sess-1', 'profile-x-1')
    recordLiveUsageForSession('sess-1', [bucket({ percent: 99 })], false, transcriptOf('sess-1', 'profile-old-1'))
    const r = await accountUsageNow('profile-x-1')
    expect(r.status).toBe('waiting')
    expect(r.buckets?.some((b) => b.percent === 99) ?? false).toBe(false)
  })

  it('with no transcript path nothing is recorded, as for a default-home session', async () => {
    inUse.add('profile-x-1')
    profileBySession.set('sess-1', 'profile-x-1')
    recordLiveUsageForSession('sess-1', [bucket({ percent: 98 })], false)
    recordLiveUsageForSession('sess-1', [bucket({ percent: 97 })], false, 42)
    const r = await accountUsageNow('profile-x-1')
    expect(r.status).toBe('waiting')
  })

  it('its own transcript files it (the same write, the right folder)', async () => {
    inUse.add('profile-x-1')
    profileBySession.set('sess-1', 'profile-x-1')
    recordLiveUsageForSession('sess-1', [bucket({ percent: 41 })], false, transcriptOf('sess-1'))
    const r = await accountUsageNow('profile-x-1')
    expect(r.buckets?.[0]?.percent).toBe(41)
  })
})

// Review fixes.
describe('#509 review: whose reading a session filed, and how long it is kept', () => {
  // Review mutant V9: after Switch account (the session id is kept), a reading
  // filed under the previous profile showed as the new account's.
  it('after the session switches account, the reading it filed under the old one is not the new one\'s', async () => {
    profiles = [profile({ id: 'profile-a-1', accountEmail: 'a@example.com' }), profile({ id: 'profile-b-2', accountEmail: 'b@example.com' })]
    sessionDelivered('profile-a-1', [bucket({ percent: 41 })], { sessionId: 'sess-1' })
    inUse.delete('profile-a-1')
    inUse.add('profile-b-2')
    profileBySession.set('sess-1', 'profile-b-2')
    expect(await accountUsageNow('profile-b-2')).toMatchObject({ status: 'waiting', inSession: true, sessionReading: false })
    // The old account keeps that reading as its last one.
    expect(await accountUsageNow('profile-a-1')).toMatchObject({ status: 'ok', stale: true, buckets: [{ percent: 41 }] })
    expect(requestedHosts).toEqual([])
  })

  // Review NIT: an update kept a session's place in the map, so the bound
  // dropped a session still reporting.
  it('the bound drops the session that reported longest ago, never one still reporting', async () => {
    profiles = [profile({ id: 'profile-x-1' }), profile({ id: 'profile-y-2', accountEmail: 'y@example.com' })]
    sessionDelivered('profile-x-1', [bucket({ percent: 41 })], { sessionId: 'keep' })
    for (let i = 0; i < 255; i++) sessionDelivered('profile-y-2', [bucket({ percent: 5 })], { sessionId: `other-${i}` })
    sessionDelivered('profile-x-1', [bucket({ percent: 42 })], { sessionId: 'keep' })
    sessionDelivered('profile-y-2', [bucket({ percent: 6 })], { sessionId: 'other-255' })
    expect(await accountUsageNow('profile-x-1')).toMatchObject({ status: 'ok', inSession: true, sessionReading: true, buckets: [{ percent: 42 }] })
  })

  // Review NIT: a miss was cached, so an account added while an SSH tab
  // reported as it was never matched for that tab.
  it('an account added here while an SSH tab reports as it is matched at the tab\'s next report', async () => {
    sshDelivered('ssh-1', 'new@example.com', [bucket({ percent: 30 })])
    expect(remoteProfile.size).toBe(0)
    profiles = [...profiles, profile({ id: 'profile-n-2', accountEmail: 'new@example.com' })]
    sshDelivered('ssh-1', 'new@example.com', [bucket({ percent: 31 })])
    expect(remoteProfile.get('ssh-1')).toBe('profile-n-2')
    expect(await accountUsageNow('profile-n-2')).toMatchObject({ status: 'ok', inSession: true, sessionReading: true, buckets: [{ percent: 31 }] })
  })
})

// Review MAJOR: a tab through the session helper on another machine, on an
// account this computer holds, is a session open on that account.
describe('#509 review: a helper tab is a session open on its account', () => {
  const FIVE = bucket({ percent: 33 })
  const WEEK = bucket({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 50 })
  const entry = async (id: string) => usageRowEntry('claude', id, 'Acct', await accountUsageNow(id), { active: true, now: Date.now(), loading: false })

  it('the page groups it In use from the tab\'s first status, takes its windows as the live reading, and never queues it for a check', async () => {
    seededSnapshots = { 'profile-x-1': { buckets: [bucket({ percent: 9 })], fetchedAt: Date.now() - 5 * 3_600_000 } }
    _resetSnapshotsForTest()
    expect(bandOf(await entry('profile-x-1'))).not.toBe('in-use')
    noteHelperTabSession('tab-h', 'profile-x-1')
    // PARI42 D18: from its start to its first status the tab holds nothing: the account is idle, with the last reading, and the check reads it.
    expect(await accountUsageNow('profile-x-1')).toMatchObject({ status: 'ok', stale: true })
    expect((await accountUsageNow('profile-x-1')).inSession).toBeUndefined()
    expect(bandOf(await entry('profile-x-1'))).not.toBe('in-use')
    expect(_usageCheckerForTest().queueNow().has('profile-x-1')).toBe(true)
    // Its first status, with no window in it: In use, with the last reading, and no longer read by the check.
    noteHelperTabStatus('tab-h')
    expect(await accountUsageNow('profile-x-1')).toMatchObject({ status: 'ok', inSession: true, sessionReading: false, stale: true })
    expect(bandOf(await entry('profile-x-1'))).toBe('in-use')
    expect(_usageCheckerForTest().queueNow().has('profile-x-1')).toBe(false)
    recordHelperTabUsage('tab-h', 'profile-x-1', [FIVE, WEEK])
    const r = await accountUsageNow('profile-x-1')
    expect(r).toMatchObject({ status: 'ok', inSession: true, sessionReading: true, stale: false })
    expect(r.buckets).toEqual([FIVE, WEEK])
    expect(bandOf(await entry('profile-x-1'))).toBe('in-use')
    expect(requestedHosts).toEqual([])
  })

  it('its end, or a move to another account, ends it: the account is idle again, with that reading as its last', async () => {
    noteHelperTabSession('tab-h', 'profile-x-1')
    recordHelperTabUsage('tab-h', 'profile-x-1', [FIVE])
    noteHelperTabSession('tab-h', null)
    expect(remoteProfile.size).toBe(0)
    const r = await accountUsageNow('profile-x-1')
    expect(r).toMatchObject({ status: 'ok', stale: true, buckets: [FIVE] })
    expect(r.inSession).toBeUndefined()
    expect(bandOf(await entry('profile-x-1'))).not.toBe('in-use')
    expect(_usageCheckerForTest().queueNow().has('profile-x-1')).toBe(true)
  })

  it('with a session on this computer open on the same account, the card keeps the other windows of that session when the tab reports', async () => {
    const MODEL = bucket({ key: 'weekly:Fable', label: 'Fable', group: 'weekly', percent: 70 })
    sessionDelivered('profile-x-1', [bucket({ percent: 10 }), bucket({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 40 }), MODEL], { ageMs: 5_000 })
    noteHelperTabSession('tab-h', 'profile-x-1')
    recordHelperTabUsage('tab-h', 'profile-x-1', [FIVE, WEEK])
    // The window only the older session reports keeps that session's own time (PARI42 D2).
    expect((await accountUsageNow('profile-x-1')).buckets).toEqual([FIVE, WEEK, { ...MODEL, readingAt: expect.any(Number) }])
  })

  it('a reading of a tab not open on that profile (ended, never opened, or on another) is not filed', async () => {
    recordHelperTabUsage('tab-h', 'profile-x-1', [FIVE])
    noteHelperTabSession('tab-h', 'profile-y-2')
    recordHelperTabUsage('tab-h', 'profile-x-1', [FIVE])
    recordHelperTabUsage('tab-h', 'profile-x-1', [{ percent: 'x' }])
    const r = await accountUsageNow('profile-x-1')
    expect(r.status).not.toBe('ok')
    expect(r.inSession).toBeUndefined()
  })
})

// PARI42 PR 6 (D18, the other half): the app's status line can be off, and then a session on a machine runs on the user's own
// status line and the app is sent none. Such a tab holds no account: nothing of it reaches the page. A local session launched
// without the app's status line is idle the same way (setLiveUsageSessionReports); one question, asked of both lists.
describe('PARI42 D18: a tab on a machine holds its account only once it has sent a status in this run', () => {
  const FIVE = bucket({ percent: 33 })
  const queued = (): string[] => [..._usageCheckerForTest().queueNow().keys()]

  it('from its start until its first status the account is idle: the background check reads it, and the page does not call it In use', async () => {
    noteHelperTabSession('tab-h', 'profile-x-1')
    expect(queued()).toEqual(['profile-x-1'])
    expect((await accountUsageNow('profile-x-1')).inSession).toBeUndefined()
    expect(await allAccountsUsageNow()).toMatchObject([{ profileId: 'profile-x-1' }])
    expect((await allAccountsUsageNow())[0].inSession).toBeUndefined()
  })

  it('from its first status on it holds the account, whether the status carries a window or none', async () => {
    noteHelperTabSession('tab-h', 'profile-x-1')
    noteHelperTabStatus('tab-h')
    expect(queued()).toEqual([])
    expect((await accountUsageNow('profile-x-1')).inSession).toBe(true)
    // The same through a status that carried a window.
    _resetLiveUsageForTest(); remoteProfile.clear()
    noteHelperTabSession('tab-w', 'profile-x-1')
    expect(queued()).toEqual(['profile-x-1'])
    recordHelperTabUsage('tab-w', 'profile-x-1', [FIVE])
    expect(queued()).toEqual([])
    expect((await accountUsageNow('profile-x-1')).inSession).toBe(true)
  })

  it('a new start of the tab clears it: idle again until that start\'s first status; so does its end', async () => {
    noteHelperTabSession('tab-h', 'profile-x-1')
    noteHelperTabStatus('tab-h')
    expect(queued()).toEqual([])
    noteHelperTabSession('tab-h', 'profile-x-1') // the next start, on the same account
    expect(queued()).toEqual(['profile-x-1'])
    noteHelperTabStatus('tab-h')
    expect(queued()).toEqual([])
    noteHelperTabSession('tab-h', null) // its end
    noteHelperTabSession('tab-h', 'profile-x-1') // a start after it
    expect(queued()).toEqual(['profile-x-1'])
  })

  it('an app restart carries nothing: an attach to a kept session is idle until its holder sends a status', async () => {
    noteHelperTabSession('tab-h', 'profile-x-1')
    noteHelperTabStatus('tab-h')
    expect(queued()).toEqual([])
    // The app starts again: nothing of the earlier run is held, and the tab attaches to the session kept for it.
    _resetLiveUsageForTest()
    remoteProfile.clear()
    noteHelperTabSession('tab-h', 'profile-x-1')
    expect(queued()).toEqual(['profile-x-1'])
    expect((await accountUsageNow('profile-x-1')).inSession).toBeUndefined()
    // The kept status, replayed by its holder, is the first status of this run.
    noteHelperTabStatus('tab-h')
    expect(queued()).toEqual([])
    expect((await accountUsageNow('profile-x-1')).inSession).toBe(true)
  })

  it('a status of a tab that holds no account here counts for no account, and the start that follows clears it; a malformed id is ignored', async () => {
    noteHelperTabStatus('tab-none')
    noteHelperTabStatus('')
    noteHelperTabStatus(undefined as unknown as string)
    noteHelperTabSession('tab-none', 'profile-x-1') // its start comes after: the earlier status was another start's
    expect(queued()).toEqual(['profile-x-1'])
  })

  it('one question for both sides: a local session launched without the status line and a tab with no status are both idle, each held as it reports', async () => {
    profiles = [profile({ id: 'profile-local', accountEmail: 'l@example.com' }), profile({ id: 'profile-tab', accountEmail: 't@example.com' })]
    inUse.add('profile-local')
    setLiveUsageSessionReports((sid) => sid !== 'session-on-profile-local')
    noteHelperTabSession('tab-h', 'profile-tab')
    expect(queued().sort()).toEqual(['profile-local', 'profile-tab'])
    setLiveUsageSessionReports(null) // the local session reports
    noteHelperTabStatus('tab-h') // the tab reports
    expect(queued()).toEqual([])
    expect((await accountUsageNow('profile-local')).inSession).toBe(true)
    expect((await accountUsageNow('profile-tab')).inSession).toBe(true)
  })

  it('a session on another machine whose status line named the account has reported by that: it holds the account', async () => {
    sshDelivered('ssh-1', 'x@example.com', [bucket()])
    expect(queued()).toEqual([])
    expect((await accountUsageNow('profile-x-1')).inSession).toBe(true)
  })
})

// Review MINOR: the page's pass read every profile's sign-in files once per
// account.
describe('#509 review: the page\'s pass reads the sign-in files once', () => {
  it('the check for the whole pass is asked once and the one-profile check never; its answers reach each card', async () => {
    profiles = [profile({ id: 'profile-x-1' }), profile({ id: 'profile-y-2', accountEmail: 'y@example.com' }), profile({ id: 'profile-z-3', accountEmail: 'z@example.com' })]
    const one = vi.fn(() => null)
    const lookup = vi.fn((id: string) => (id === 'profile-y-2' ? { kind: 'wrong-account' as const, signedInAs: 'other@example.com', labelledAs: 'y@example.com' } : null))
    const all = vi.fn(() => lookup)
    setClaudeSignInProblem(one)
    setClaudeSignInProblems(all)
    const rows = await allAccountsUsageNow()
    expect(all).toHaveBeenCalledTimes(1)
    expect(one).not.toHaveBeenCalled()
    expect(lookup.mock.calls.map((c) => c[0])).toEqual(['profile-x-1', 'profile-y-2', 'profile-z-3'])
    expect(rows.map((r) => r.status)).toEqual(['error', 'needs-login', 'error'])
    // A pass of accounts all in use reads no sign-in at all.
    for (const p of profiles) sessionDelivered(p.id, [bucket()])
    await allAccountsUsageNow()
    expect(all).toHaveBeenCalledTimes(1)
  })

  it('with no check for the whole pass, the one-profile check answers each account', async () => {
    profiles = [profile({ id: 'profile-x-1' }), profile({ id: 'profile-y-2', accountEmail: 'y@example.com' })]
    const one = vi.fn(() => null)
    setClaudeSignInProblem(one)
    await allAccountsUsageNow()
    expect(one.mock.calls.map((c) => c[0])).toEqual(['profile-x-1', 'profile-y-2'])
  })
})
