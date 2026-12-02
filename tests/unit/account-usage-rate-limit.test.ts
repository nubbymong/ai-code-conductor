// @vitest-environment node
//
// nubbymong/aicc_planning#509: a 429 from the usage read or from the sign-in
// renewal pauses EVERY background call to that host, for every account: the
// next account's check sends nothing to it until the pause ends (its
// Retry-After here). One log line for the pause, none per account, and none
// that names an account. A success resets the back-off. While the pause holds,
// each idle card carries the time it ends (its countdown).
//
// The observable is the network, the log, and the cards' figures.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { AccountProfile } from '../../src/shared/account-types'

let profiles: AccountProfile[] = []
let tmpRoot = ''
const warned: string[] = []
const infos: string[] = []

vi.mock('../../src/main/account-profiles', () => ({
  listProfiles: () => profiles,
  getProfileConfigDir: (id: string) => path.join(tmpRoot, id),
  readProfileAccountEmail: () => null,
  atomicWriteSecure: vi.fn(),
  hardenCredentialFile: vi.fn(),
  credentialFoldersVerdict: () => ({ ok: true }),
}))
vi.mock('../../src/main/claude-account-identity', () => ({
  isProfileInUseByLiveSession: () => false,
  sessionsOnProfile: () => [],
  getClaudeProfileId: () => undefined,
  remoteSessionsOnProfile: () => [],
  noteRemoteSessionProfile: () => {},
}))
vi.mock('../../src/main/usage/usage-snapshots', () => ({ loadSnapshots: () => new Map(), saveSnapshots: () => true }))
vi.mock('../../src/main/debug-logger', () => ({
  logWarn: (m: string) => { warned.push(m) },
  logInfo: (m: string) => { infos.push(m) },
}))

/** What each host answers next: status and headers. */
const answer: Record<string, { status: number; headers?: Record<string, string> }> = {}
const requestedHosts: string[] = []
vi.mock('https', () => {
  const request = (opts: any, cb: (res: any) => void) => {
    const host = opts?.hostname ?? ''
    requestedHosts.push(host)
    const a = answer[host] ?? { status: 500 }
    const body = a.status === 200 ? JSON.stringify({ five_hour: { utilization: 10, resets_at: null } }) : '{}'
    const res: any = {
      statusCode: a.status,
      headers: a.headers ?? {},
      on: (ev: string, fn: (arg?: unknown) => void) => {
        if (ev === 'data') fn(body)
        if (ev === 'end') fn()
        return res
      },
    }
    cb(res)
    return { on: () => ({}), write: () => {}, end: () => {}, destroy: () => {}, setTimeout: () => {} }
  }
  return { default: { request }, request }
})

const { fetchAccountUsage, accountUsageNow, _resetSnapshotsForTest, _resetLiveUsageForTest, _resetUsageCheckerForTest, _usageCheckerForTest } =
  await import('../../src/main/usage/account-usage')
const { usageHostPauses } = await import('../../src/main/usage/usage-rate-limit')

const USAGE = 'api.anthropic.com'
const TOKEN = 'platform.claude.com'
const NOW = Date.parse('2026-12-02T11:00:00Z')

function signIn(id: string, expiresAt: number): void {
  const dir = path.join(tmpRoot, id, '.claude')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '.credentials.json'), JSON.stringify({
    claudeAiOauth: { accessToken: `access-${id}`, refreshToken: `refresh-${id}`, expiresAt },
  }))
}

const rateLimitLines = () => warned.filter((l) => l.includes('rate limited by'))

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-rate-limit-'))
  profiles = ['profile-a-1', 'profile-b-2', 'profile-c-3'].map((id) => ({ id, name: id, accountEmail: `${id}@example.com`, createdAt: 0, active: true }))
  warned.length = 0
  infos.length = 0
  requestedHosts.length = 0
  for (const k of Object.keys(answer)) delete answer[k]
  _resetSnapshotsForTest()
  _resetLiveUsageForTest()
  _resetUsageCheckerForTest()
})
afterEach(() => {
  _resetUsageCheckerForTest()
  vi.useRealTimers()
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }) } catch { /* ignore */ }
})

describe('a 429 from the usage read pauses every account\'s read', () => {
  it('the next accounts send nothing until the Retry-After, then reads go on and a success resets it', async () => {
    for (const p of profiles) signIn(p.id, NOW + 3_600_000)
    answer[USAGE] = { status: 429, headers: { 'retry-after': '120' } }

    await fetchAccountUsage('profile-a-1')
    expect(requestedHosts).toEqual([USAGE])
    expect(usageHostPauses.pausedUntil(USAGE)).toBe(NOW + 120_000)

    // Every other caller waits: nothing is sent for B or C.
    await fetchAccountUsage('profile-b-2')
    await fetchAccountUsage('profile-c-3')
    expect(requestedHosts).toEqual([USAGE])

    // One line for the pause, and no line per account or naming one.
    expect(rateLimitLines()).toHaveLength(1)
    expect(warned.join('\n')).not.toMatch(/profile-|@example\.com|fetch failed/)

    // The pause ends at its time: the next read goes, and its success resets the back-off.
    vi.setSystemTime(NOW + 120_000)
    answer[USAGE] = { status: 200 }
    const r = await fetchAccountUsage('profile-b-2')
    expect(requestedHosts).toEqual([USAGE, USAGE])
    expect(r.status).toBe('ok')
    expect(infos.filter((l) => l.includes('rate limit pause on api.anthropic.com ended'))).toHaveLength(1)
    // Reset: a later 429 with no Retry-After starts the ladder at its first step again.
    answer[USAGE] = { status: 429 }
    await fetchAccountUsage('profile-c-3')
    const until = usageHostPauses.pausedUntil(USAGE) as number
    expect(until - Date.now()).toBeGreaterThanOrEqual(2 * 60_000 * 0.9)
    expect(until - Date.now()).toBeLessThanOrEqual(2 * 60_000 * 1.1)
  })

  it('while it holds, each idle card carries when it ends, for its countdown', async () => {
    for (const p of profiles) signIn(p.id, NOW + 3_600_000)
    answer[USAGE] = { status: 429, headers: { 'retry-after': 'Wed, 02 Dec 2026 11:04:32 GMT' } }
    await fetchAccountUsage('profile-a-1')
    _usageCheckerForTest() // main's checker, made (not started): the queue the cards read

    const b = await accountUsageNow('profile-b-2')
    expect(b.rateLimitedUntil).toBe(NOW + 4 * 60_000 + 32_000)
    expect(requestedHosts).toEqual([USAGE])
  })
})

describe('a 429 from the sign-in renewal pauses every account\'s renewal', () => {
  it('the next lapsed accounts post nothing to the token address until the pause ends', async () => {
    for (const p of profiles) signIn(p.id, NOW - 60_000) // lapsed: each check would renew
    answer[TOKEN] = { status: 429, headers: { 'retry-after': '300' } }

    await fetchAccountUsage('profile-a-1')
    expect(requestedHosts).toEqual([TOKEN])
    await fetchAccountUsage('profile-b-2')
    await fetchAccountUsage('profile-c-3')
    expect(requestedHosts).toEqual([TOKEN])
    expect(rateLimitLines()).toHaveLength(1)
    expect(rateLimitLines()[0]).toContain(TOKEN)
    expect(warned.join('\n')).not.toMatch(/profile-|@example\.com/)
    // Nothing of a refresh token was spent: the stored sign-ins are as they were.
    for (const p of profiles) {
      const stored = JSON.parse(fs.readFileSync(path.join(tmpRoot, p.id, '.claude', '.credentials.json'), 'utf8'))
      expect(stored.claudeAiOauth.refreshToken).toBe(`refresh-${p.id}`)
    }

    vi.setSystemTime(NOW + 300_000)
    answer[TOKEN] = { status: 500 }
    await fetchAccountUsage('profile-b-2')
    expect(requestedHosts).toEqual([TOKEN, TOKEN])
  })

  // Review mutant V11 (nubbymong/aicc_planning#509): a check the pause stopped
  // counted as the account's own failure, so it waited a back-off of its own.
  it('a background check stopped by a rate limit is the host\'s, not the account\'s: it is due again as soon as the pause ends', async () => {
    for (const p of profiles) signIn(p.id, NOW + 3_600_000)
    // Each sign-in written before the check, so none reads as signed in again after it.
    const before = new Date(NOW - 3_600_000)
    for (const p of profiles) fs.utimesSync(path.join(tmpRoot, p.id, '.claude', '.credentials.json'), before, before)
    answer[USAGE] = { status: 429, headers: { 'retry-after': '600' } }
    const checker = _usageCheckerForTest()
    checker.start()
    await checker.turn()
    expect(requestedHosts).toEqual([USAGE])
    expect(checker.dueAt('profile-a-1')).toBe(-Infinity)
    expect(checker.queueNow().get('profile-a-1')).toEqual({ nextCheckAt: NOW + 600_000, rateLimitedUntil: NOW + 600_000 })
  })

  it('a refusal that is not a rate limit pauses nothing', async () => {
    for (const p of profiles) signIn(p.id, NOW + 3_600_000)
    answer[USAGE] = { status: 500 }
    await fetchAccountUsage('profile-a-1')
    await fetchAccountUsage('profile-b-2')
    expect(requestedHosts).toEqual([USAGE, USAGE])
    expect(usageHostPauses.anyPausedUntil()).toBeNull()
  })
})
