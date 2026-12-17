// Scope after the usage-method research: the app
// never renews a Claude Code sign-in. Only Claude Code writes the credentials
// file, under its own lock, when a session opens on the account. The
// background check is a usage read only, with the access token the file holds,
// and only while that token is still valid:
//  - a lapsed token with a refresh token beside it: no request of any kind
//    (no token POST, no usage GET), the credentials file byte-identical, and
//    the card keeps its last reading (never "Sign in again");
//  - the primary the same: nothing is synced with the global sign-in and no
//    Claude Code process is started;
//  - a valid token: one GET to the usage address, never a POST, the file
//    untouched; a refused token (401) is not followed by any renewal.
//
// No process starts and nothing goes on the network: https is faked, the
// account folders are a temp dir, and every token is synthetic.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as nodeOs from 'node:os'
import * as path from 'node:path'
import type { AccountProfile } from '../../src/shared/account-types'
import { USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_NOT_SIGNED_IN, USAGE_DETAIL_WRONG_ACCOUNT } from '../../src/shared/usage-types'

const h = vi.hoisted(() => ({
  root: '',
  profiles: [] as AccountProfile[],
  /** Every https request, as "<method> <host><path>". */
  requests: [] as string[],
  /** The usage address's answer. */
  usageStatus: 200,
  /** Calls the usage path must never make. */
  forbidden: [] as string[],
  /** The readings held on disk (usage-snapshots), by account. */
  snaps: new Map<string, { buckets: unknown[]; fetchedAt: number }>(),
}))

vi.mock('../../src/main/account-profiles', () => ({
  listProfiles: () => h.profiles,
  getProfileConfigDir: (id: string) => path.join(h.root, id),
  readProfileAccountEmail: () => null,
  // Present so a call would be seen, not thrown away as a missing export.
  syncPrimaryCredentialsWithGlobal: () => { h.forbidden.push('sync'); return 'none' },
  atomicWriteSecure: () => { h.forbidden.push('atomicWriteSecure') },
  hardenCredentialFile: () => { h.forbidden.push('hardenCredentialFile') },
}))
// The primary's fallback to the global ~/.claude must never reach the real home.
vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  const homedir = () => path.join(h.root, 'home')
  return { ...real, homedir, default: { ...real, homedir } }
})
vi.mock('../../src/main/claude-account-identity', () => ({
  isProfileInUseByLiveSession: () => false,
  sessionsOnProfile: () => [],
  getClaudeProfileId: () => undefined,
  remoteSessionsOnProfile: () => [],
  noteRemoteSessionProfile: () => {},
}))
vi.mock('../../src/main/usage/usage-snapshots', () => ({ loadSnapshots: () => new Map(h.snaps), saveSnapshots: () => true }))
vi.mock('../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {} }))
vi.mock('https', () => {
  const request = (opts: { hostname?: string; path?: string; method?: string }, cb: (res: unknown) => void) => {
    h.requests.push(`${opts?.method ?? 'GET'} ${opts?.hostname}${opts?.path}`)
    const handlers: Record<string, (() => void) | undefined> = {}
    const body = JSON.stringify({ five_hour: { utilization: 7, resets_at: null } })
    const req = {
      on: (ev: string, fn: () => void) => { handlers[ev] = fn; return req },
      write: () => {},
      destroy: () => {},
      setTimeout: () => {},
      end: () => {
        queueMicrotask(() => {
          const res = {
            statusCode: h.usageStatus,
            headers: {},
            on: (ev: string, fn: (arg?: unknown) => void) => { if (ev === 'data') fn(body); if (ev === 'end') fn(); return res },
          }
          cb(res)
        })
      },
    }
    return req
  }
  return { default: { request }, request }
})

const usage = await import('../../src/main/usage/account-usage')
// The neutral usage module reads Anthropic's usage through the package's own reader (HDEF39 PR 2).
;(await import('../../src/main/usage/account-usage')).setClaudeUsageRead((await import('../../src/main/providers/claude/usage-read')).claudeUsageRead)
const { fetchAccountUsage, setClaudeSignInProblem, _resetSnapshotsForTest, _resetUsageCheckerForTest } = usage

const P = 'profile-nren01-a1b2c3'
const PRIMARY = 'profile-nren02-d4e5f6'
const USAGE_GET = 'GET api.anthropic.com/api/oauth/usage'
const SYNTHETIC_RT = ['rt', 'synthetic', 'x'].join('-')

const credsPath = (id: string) => path.join(h.root, id, '.claude', '.credentials.json')
const globalCreds = () => path.join(h.root, 'home', '.claude', '.credentials.json')
function writeCreds(file: string, expiresAt: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ claudeAiOauth: { accessToken: 'at-synthetic', refreshToken: SYNTHETIC_RT, expiresAt, refreshTokenExpiresAt: Date.now() + 9 * 86_400_000 } }))
}
/** The file's bytes and its modified time: what "untouched" means. */
const stamp = (file: string) => ({ bytes: fs.readFileSync(file, 'utf8'), mtime: fs.statSync(file).mtimeMs })
const profile = (over: Partial<AccountProfile>): AccountProfile => ({ id: P, name: 'B', accountEmail: 'b@example.test', createdAt: 1, ...over })

const PREFIX = 'ccc-usage-norenew-'
beforeEach(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(nodeOs.tmpdir(), PREFIX)))
  h.profiles = [profile({})]
  h.requests.length = 0
  h.forbidden.length = 0
  h.usageStatus = 200
  h.snaps.clear()
  setClaudeSignInProblem(null)
  _resetSnapshotsForTest()
  _resetUsageCheckerForTest()
  usage._resetAskedReadsForTest()
})

afterEach(() => {
  setClaudeSignInProblem(null)
  _resetUsageCheckerForTest()
  // TEST CLEANUP GUARD: this suite's own temp folder only.
  if (h.root && path.basename(h.root).startsWith(PREFIX)) fs.rmSync(h.root, { recursive: true, force: true })
})

describe('the app renews no sign-in (#509)', () => {
  it('a lapsed token with a refresh token beside it: no request of any kind, the file untouched, never Sign in again', async () => {
    writeCreds(credsPath(P), 1)
    const before = stamp(credsPath(P))
    const r = await fetchAccountUsage(P)
    expect(h.requests).toEqual([])
    expect(stamp(credsPath(P))).toEqual(before)
    expect(r.status).not.toBe('needs-login')
    expect(h.forbidden).toEqual([])
  })

  // Owner, 12 Dec 2026: Refresh is one read, asked; it never renews.
  it('Refresh on a lapsed token with a refresh token beside it: no request of any kind, the file untouched, the answer says the sign-in lapsed', async () => {
    usage.setClaudeAccountDataAllowed(() => true)
    writeCreds(credsPath(P), 1)
    // Written before the ask (a file stamped later than the ask reads as a
    // new sign-in; the clock and the file system round differently).
    const earlier = new Date(Date.now() - 2 * 3_600_000)
    fs.utimesSync(credsPath(P), earlier, earlier)
    const before = stamp(credsPath(P))
    const past = new Date(Date.now() - 3_600_000).toISOString()
    h.snaps.set(P, { buckets: [{ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 96, resetsAt: past, severity: 'normal' }], fetchedAt: Date.now() - 4 * 86_400_000 })
    const r = await usage.readUsageOnAsk({ source: 'profile', id: P })
    expect(r).toMatchObject({ ok: true, outcome: 'sign-in-lapsed', usage: { signInLapsed: true } })
    expect(h.requests).toEqual([])
    expect(stamp(credsPath(P))).toEqual(before)
    expect(h.forbidden).toEqual([])
  })

  it('the primary with a lapsed token: nothing is synced with the global sign-in, nothing is sent, both files untouched', async () => {
    h.profiles = [profile({ id: PRIMARY, isPrimary: true })]
    writeCreds(credsPath(PRIMARY), 1)
    writeCreds(globalCreds(), 1)
    const own = stamp(credsPath(PRIMARY))
    const global = stamp(globalCreds())
    const r = await fetchAccountUsage(PRIMARY)
    expect(h.requests).toEqual([])
    expect(h.forbidden).toEqual([])
    expect(stamp(credsPath(PRIMARY))).toEqual(own)
    expect(stamp(globalCreds())).toEqual(global)
    expect(r.status).not.toBe('needs-login')
  })

  it('a valid token: one usage GET and nothing else, the file untouched', async () => {
    writeCreds(credsPath(P), Date.now() + 3_600_000)
    const before = stamp(credsPath(P))
    const r = await fetchAccountUsage(P)
    expect(h.requests).toEqual([USAGE_GET])
    expect(r.status).toBe('ok')
    expect(stamp(credsPath(P))).toEqual(before)
  })

  it('a refused token (401): no renewal follows, the file untouched, never Sign in again', async () => {
    writeCreds(credsPath(P), Date.now() + 3_600_000)
    h.usageStatus = 401
    const before = stamp(credsPath(P))
    const r = await fetchAccountUsage(P)
    expect(h.requests).toEqual([USAGE_GET])
    expect(stamp(credsPath(P))).toEqual(before)
    expect(r.status).not.toBe('needs-login')
    expect(h.forbidden).toEqual([])
  })

  it('the module offers no way to set a renewal any more', () => {
    expect(Object.keys(usage)).not.toContain('setClaudeCliRenewal')
    expect(Object.keys(usage).filter((k) => /refresh|renew/i.test(k))).toEqual([])
  })
})

// Moved from the renewal suite that #509 retired: these never depended on a
// renewal, only on the sign-in the profile holds.
const DUP = { kind: 'duplicate' as const, account: 'b@example.test', profileIds: ['profile-twin01-a1b2c3'] }
const WRONG = { kind: 'wrong-account' as const, signedInAs: 'c@example.test', labelledAs: 'b@example.test' }

describe('a duplicate or wrong-account sign-in is asked to sign in again, and nothing is sent', () => {
  it('signed in to the same account as another profile: needs-login, no usage read', async () => {
    writeCreds(credsPath(P), Date.now() + 3_600_000)
    setClaudeSignInProblem((id) => (id === P ? DUP : null))
    const r = await fetchAccountUsage(P)
    expect(r.status).toBe('needs-login')
    expect(r.detail).toBe(USAGE_DETAIL_DUPLICATE)
    // The card names the twin and the account from the reading itself.
    expect(r.signInProblem).toEqual(DUP)
    expect(h.requests).toEqual([])
  })

  it('signed in as a different account than its label: needs-login, nothing sent', async () => {
    writeCreds(credsPath(P), Date.now() + 3_600_000)
    setClaudeSignInProblem(() => WRONG)
    const r = await fetchAccountUsage(P)
    expect(r.status).toBe('needs-login')
    expect(r.detail).toBe(USAGE_DETAIL_WRONG_ACCOUNT)
    expect(r.signInProblem).toEqual(WRONG)
    expect(h.requests).toEqual([])
  })

  it('a check that throws or answers nothing known is no problem: read as before', async () => {
    writeCreds(credsPath(P), Date.now() + 3_600_000)
    setClaudeSignInProblem(() => { throw new Error('unreadable') })
    expect((await fetchAccountUsage(P)).status).toBe('ok')
    for (const odd of ['duplicate', { kind: 'duplicate' }, { kind: 'duplicate', account: 'x', profileIds: [] }, { kind: 'wrong-account', signedInAs: 'a' }, { kind: 'other' }]) {
      setClaudeSignInProblem(() => odd as never)
      expect((await fetchAccountUsage(P)).status).toBe('ok')
    }
  })

  it('a profile with no sign-in at all says not signed in, before any identity check', async () => {
    setClaudeSignInProblem(() => DUP)
    const r = await fetchAccountUsage(P)
    expect(r.status).toBe('needs-login')
    expect(r.detail).toBe(USAGE_DETAIL_NOT_SIGNED_IN)
    expect(h.requests).toEqual([])
  })
})
