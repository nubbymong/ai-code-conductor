// @vitest-environment node
//
// HDEF39 PR 2 (the harness definition's weeklyUsage item): the Claude package
// gains usage operations, `live` and `lastSeen`, and the Anthropic usage read
// (the token read from the account's own credentials file and the one GET to
// the usage host) moves into the package. The neutral parts (the figures an
// open session delivered, the last reading kept, the pause, the checker) stay
// in src/main/usage.
//
// The operations answer what `fetchAccountUsage` answered for the same
// fixtures: the open session's figure as `live`, the newest kept reading as
// `lastSeen`; neither sends anything. A realm that is not a Claude profile's
// is refused, and a reading is a windows reading (no kind, no budget), carrying
// no credits: Claude's credits are money, which a reading's count is not.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { AccountProfile } from '../../../../src/shared/account-types'
import type { UsageBucket } from '../../../../src/shared/usage-types'
import type { AuthRealm } from '../../../../src/shared/providers'

let profiles: AccountProfile[] = []
let tmpHome = ''
const profileBySession = new Map<string, string | undefined>()
const inUse = new Set<string>()
let seededSnapshots: Record<string, { buckets: UsageBucket[]; credits?: unknown; fetchedAt: number }> = {}

vi.mock('../../../../src/main/account-profiles', () => ({
  listProfiles: () => profiles,
  getProfileConfigDir: () => tmpHome,
  readProfileAccountEmail: () => null,
  atomicWriteSecure: vi.fn(),
  hardenCredentialFile: vi.fn(),
  credentialFoldersVerdict: () => ({ ok: true }),
}))
vi.mock('../../../../src/main/claude-account-identity', () => ({
  isProfileInUseByLiveSession: (id: string) => inUse.has(id),
  sessionsOnProfile: (id: string) => (inUse.has(id) ? [...profileBySession].filter(([, p]) => p === id).map(([s]) => s) : []),
  getClaudeProfileId: (sessionId: string) => profileBySession.get(sessionId),
  noteRemoteSessionProfile: () => {},
  noteStatusLineAccount: () => {},
  remoteSessionsOnProfile: () => [],
}))
vi.mock('../../../../src/main/usage/usage-snapshots', () => ({
  loadSnapshots: () => new Map(Object.entries(seededSnapshots)),
  saveSnapshots: () => true,
}))
vi.mock('../../../../src/main/debug-logger', () => ({ logWarn: vi.fn(), logInfo: vi.fn() }))

const requestedHosts: string[] = []
vi.mock('https', () => {
  const request = (opts: any, cb: (res: any) => void) => {
    requestedHosts.push(opts?.hostname ?? '')
    const res: any = {
      statusCode: 200, headers: {},
      on: (ev: string, fn: (arg?: unknown) => void) => {
        if (ev === 'data') fn(JSON.stringify({ limits: [{ group: 'session', percent: 3, resets_at: '' }] }))
        if (ev === 'end') fn()
        return res
      },
    }
    cb(res)
    return { on: () => ({}), write: () => {}, end: () => {}, destroy: () => {}, setTimeout: () => {} }
  }
  return { default: { request }, request }
})

const usage = await import('../../../../src/main/usage/account-usage')
const { claudeUsageRead } = await import('../../../../src/main/providers/claude/usage-read')
const { createClaudePackage, claudeCapabilities, claudeProfilePathRef } = await import('../../../../src/main/providers/claude')

const PROFILE = 'profile-x-1'
const bucket = (over: Partial<UsageBucket> = {}): UsageBucket =>
  ({ key: 'session:', label: '5h', group: 'session', percent: 12, resetsAt: '', severity: 'normal', ...over })
const realmOf = (over: Partial<AuthRealm> = {}): AuthRealm => ({
  id: 'realm-1', providerId: 'claude', ownerProviderAccountId: 'acct-1', kind: 'claude-config-home', ownership: 'conductor-managed',
  pathRef: claudeProfilePathRef(PROFILE), lifecycle: 'active', createdAt: 1, ...over,
})
const REF = { authRealmId: 'realm-1' }

/** The package, as compose.ts builds it: the realm lookup and the neutral figures. */
function packageWith(lookup: () => Promise<{ ok: true; realm: AuthRealm } | { ok: false }>) {
  return createClaudePackage({
    usage: { lookupRealm: lookup, liveFigure: usage.liveUsageFigure, lastSeenFigure: usage.lastSeenUsageFigure },
  })
}
const found = async () => ({ ok: true as const, realm: realmOf() })

function writeCreds(expiresAt = Date.now() + 3_600_000): void {
  const dir = path.join(tmpHome, '.claude')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'live-token', refreshToken: 'r', expiresAt } }))
}
function sessionDelivered(buckets: UsageBucket[], ageMs = 0): void {
  const sessionId = `sess-${PROFILE}`
  inUse.add(PROFILE)
  profileBySession.set(sessionId, PROFILE)
  usage.recordLiveUsageForSession(sessionId, buckets, true, `/profiles/${PROFILE}/projects/p/00000000-0000-4000-8000-000000000000.jsonl`, Date.now() - ageMs)
}

beforeEach(() => {
  usage.setLiveUsageTranscriptProfile((p) => /^\/profiles\/([^/]+)\/projects\//.exec(p)?.[1])
  usage.setLiveUsageSessionReports(null)
  usage.setClaudeUsageRead(claudeUsageRead)
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-claude-usage-ops-'))
  profiles = [{ id: PROFILE, name: 'Acct', accountEmail: 'x@example.com', createdAt: 0 } as AccountProfile]
  profileBySession.clear()
  inUse.clear()
  seededSnapshots = {}
  requestedHosts.length = 0
  usage._resetLiveUsageForTest()
  usage._resetSnapshotsForTest()
  usage._resetUsageCheckerForTest()
  writeCreds()
})
afterEach(() => {
  usage._resetUsageCheckerForTest()
  try { fs.rmSync(tmpHome, { recursive: true, force: true }) } catch { /* ignore */ }
})

describe('live: the figure an open session delivered, as the page shows it', () => {
  it('answers the session\'s buckets and its time, as fetchAccountUsage does for the same account', async () => {
    sessionDelivered([bucket({ percent: 41 }), bucket({ key: 'week:', label: 'Weekly', group: 'weekly', percent: 62 })], 5_000)
    const asked = await usage.fetchAccountUsage(PROFILE)
    const ops = packageWith(found).usage!
    const live = await ops.live(REF)
    expect(live.ok).toBe(true)
    if (!live.ok || !live.reading) throw new Error('no reading')
    expect(live.reading.buckets).toEqual(asked.buckets)
    expect(live.reading.readingAt).toBe(asked.fetchedAt)
    expect(live.reading.buckets.map((b) => b.percent)).toEqual([41, 62])
    expect(live.reading.planLabel).toBeNull()
    // A windows reading: no kind, no budget, and no credits (Claude's are money, a reading's are a count).
    expect(live.reading).not.toHaveProperty('kind')
    expect(live.reading).not.toHaveProperty('budget')
    expect(live.reading).not.toHaveProperty('credits')
    expect(requestedHosts).toEqual([])
  })

  it('no session open: no reading, and nothing sent', async () => {
    seededSnapshots[PROFILE] = { buckets: [bucket({ percent: 33 })], fetchedAt: 1234 }
    const live = await packageWith(found).usage!.live(REF)
    expect(live).toEqual({ ok: true, reading: null })
    expect(requestedHosts).toEqual([])
  })
})

describe('lastSeen: the newest reading the app holds for the account', () => {
  it('answers the kept reading with its time, sending nothing, whatever the token', async () => {
    writeCreds(Date.now() - 60_000)
    seededSnapshots[PROFILE] = { buckets: [bucket({ percent: 33 })], fetchedAt: 1234 }
    const asked = await usage.fetchAccountUsage(PROFILE)
    expect(requestedHosts).toEqual([])
    const seen = await packageWith(found).usage!.lastSeen(REF)
    expect(seen.ok).toBe(true)
    if (!seen.ok || !seen.reading) throw new Error('no reading')
    expect(seen.reading.buckets.map((b) => b.percent)).toEqual([33])
    expect(seen.reading.buckets).toEqual(asked.buckets)
    expect(seen.reading.readingAt).toBe(1234)
    expect(requestedHosts).toEqual([])
  })

  it('nothing kept: no reading', async () => {
    expect(await packageWith(found).usage!.lastSeen(REF)).toEqual({ ok: true, reading: null })
  })
})

describe('the realm is held to the same check a launch makes', () => {
  it.each([
    ['a realm the registry cannot find', async () => ({ ok: false as const })],
    ['a realm that is not a Claude profile\'s folder', async () => ({ ok: true as const, realm: realmOf({ kind: 'other-home' as never }) })],
    ['a realm whose reference names no valid profile', async () => ({ ok: true as const, realm: realmOf({ pathRef: 'claude-profile:../../x' }) })],
    ['a lookup that throws', async () => { throw new Error('boom') }],
  ])('%s is refused, with nothing read', async (_name, lookup) => {
    sessionDelivered([bucket({ percent: 41 })])
    const ops = packageWith(lookup as () => Promise<{ ok: false }>).usage!
    expect(await ops.live(REF)).toEqual({ ok: false })
    expect(await ops.lastSeen(REF)).toEqual({ ok: false })
    expect(requestedHosts).toEqual([])
  })

  it('starts no process and reads no fresh figure: it has no read of its own (the background check is the app\'s)', () => {
    const ops = packageWith(found).usage!
    // `lastSeenHeld`: the package says its last-seen reading is in memory.
    expect(Object.keys(ops).sort()).toEqual(['lastSeen', 'lastSeenHeld', 'live'])
  })
})

describe('the package declares usage only where it is backed', () => {
  it('with the usage ports: the operations, and account.usage supported', () => {
    const pkg = packageWith(found)
    expect(pkg.usage).toBeDefined()
    expect(pkg.capabilities['account.usage'].state).toBe('supported')
  })

  it('without them: no operations, and the capabilities as they were (unknown stays unknown)', () => {
    const pkg = createClaudePackage()
    expect(pkg.usage).toBeUndefined()
    expect(pkg.capabilities['account.usage'].state).toBe('unknown')
    expect(pkg.capabilities).toBe(claudeCapabilities)
  })
})

describe('the Anthropic read lives in the package', () => {
  const root = path.resolve(__dirname, '../../../..')
  const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')

  it('the neutral usage module holds neither the credentials read nor the request; the package file holds both', () => {
    const neutral = read('src/main/usage/account-usage.ts')
    expect(neutral).not.toMatch(/https\.request|import\('https'\)/)
    expect(neutral).not.toMatch(/function readProfileToken|function fetchUsageRaw/)
    expect(neutral).not.toMatch(/anthropic-beta|Bearer /)
    const own = read('src/main/providers/claude/usage-read.ts')
    expect(own).toMatch(/\.credentials\.json/)
    expect(own).toMatch(/\/api\/oauth\/usage/)
  })

  it('the composition root hands the neutral module the package\'s reader', () => {
    expect(read('src/main/providers/compose.ts')).toMatch(/setClaudeUsageRead\(/)
  })

  it('the package\'s reader gives what the neutral module read before: the token, its expiry and whether anything is signed in', async () => {
    writeCreds(Date.now() + 5_000)
    const creds = await claudeUsageRead.token(PROFILE, false)
    expect(creds).toMatchObject({ token: 'live-token', signedIn: true })
    expect(creds.expiresAt).toBeGreaterThan(Date.now())
    expect(creds.credsPath).toBe(path.join(tmpHome, '.claude', '.credentials.json'))
    fs.rmSync(path.join(tmpHome, '.claude', '.credentials.json'))
    expect(await claudeUsageRead.token(PROFILE, false)).toEqual({ token: null, expiresAt: 0, credsPath: null, signedIn: false })
    const raw = await claudeUsageRead.fetch('live-token')
    expect(raw.ok).toBe(true)
    expect(requestedHosts).toEqual(['api.anthropic.com'])
  })
})
