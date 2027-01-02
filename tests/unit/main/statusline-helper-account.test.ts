/**
 * A tab through the session helper on another machine: its account label,
 * and its per-model weekly bars and extra usage (plan 2.1.3-beta.19, section
 * 3), session-signals/helper-status.ts setHelperAccount and
 * dispatchHelperStatus:
 *
 * - the label is the account its start read on the host, through the one
 *   display gate every account label passes (no email, no label);
 * - the bars and extra usage come from this computer, never the host: for an
 *   account it holds (an account profile with that email), its own usage
 *   reading of that account, through the bucket and extra usage gates; for
 *   one it does not hold, "not available: this machine uses its own sign-in";
 *   never an empty or zero bar for a source that is missing;
 * - a host frame's usage buckets, extra usage, account label and not-shown
 *   reasons are dropped, whatever the provider's mapping gave;
 * - the bars' source is the tab's provider package's (its accountUsage,
 *   handed with each start's read): a provider that gives none has nothing
 *   looked up, and one source's reading never serves another's tab;
 * - one reading of an account serves every tab on it for 60 s: never asked
 *   twice;
 * - both are set again at each start (launch or attach); end to end, each
 *   start's field read (remote-helper/host-reads.ts readHostForStart, over a
 *   fake ssh) reaches the strip through the tab's signals as the app wires
 *   them, and section 1.2's join runs that test again on its attach path.
 *
 * PURE: electron and the fan-out's neighbours are mocked, as in
 * statusline-helper-status.test.ts; the account list and the usage read are
 * a stand-in usage source, handed as the provider package's (setHelperAccount's
 * third argument); a real temp resources folder is made for the watcher and
 * removed after.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import type { AccountUsage, UsageBucket } from '../../../src/shared/usage-types'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { RemoteLaunchPlan } from '../../../src/main/remote-helper/session'
import type { RemoteAccountUsage } from '../../../src/main/providers/types'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { EXTRA_USAGE_OFF } from '../../../src/main/usage/remote-tab-usage'

const h = vi.hoisted(() => ({
  dir: (() => {
    const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path')
    return fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-helper-account-')) as string
  })(),
}))

vi.mock('electron', () => ({ BrowserWindow: class {} }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.dir, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/account-color', () => ({ decorateStatuslineWithColour: (d: Record<string, unknown>) => d }))
vi.mock('../../../src/main/background-context', () => ({ isBackgroundContext: () => false }))
vi.mock('../../../src/main/sentinel/index', () => ({ sentinelObserve: () => {} }))
vi.mock('../../../src/main/providers', () => {
  const provider = { deliverStatusline: () => {}, healGlobalStatusline: () => {} }
  const providerMembers = (members: readonly string[]) => (members.includes('deliverStatusline') ? [{ id: 'claude', member: 'deliverStatusline', call: provider.deliverStatusline }] : [])
  return { getProvider: () => provider, tryGetProvider: () => provider, providerMembers }
})
vi.mock('../../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {}, logError: () => {} }))
// Claude Code's own account list and usage read on this computer: what its package's usage source asks (providers/claude/remote-launch.ts CLAUDE_ACCOUNT_USAGE), and what core asked for every helper tab before the source was the package's. It holds me@example.com too, so a look-up for a tab handed no source would show its bars.
const core = vi.hoisted(() => ({ profiles: 0, usage: [] as unknown[][] }))
vi.mock('../../../src/main/account-profiles', () => ({ listProfiles: () => { core.profiles++; return [{ id: 'profile-core', name: 'Core', accountEmail: 'me@example.com' }] } }))
// A helper tab reads what main holds (accountUsageNow), never the background check. What it returns for an idle account is its last reading, marked stale; the tab's session hooks are kept to be checked.
const tabHooks = vi.hoisted(() => ({ calls: [] as unknown[][], status: [] as unknown[][] }))
vi.mock('../../../src/main/usage/account-usage', () => ({
  fetchAccountUsage: () => { throw new Error('a helper tab never starts a usage check') },
  accountUsageNow: async (...args: unknown[]) => { core.usage.push(args); return { profileId: 'profile-core', email: 'me@example.com', name: 'Core', isPrimary: false, active: true, status: 'ok', stale: true, fetchedAt: 1, buckets: [{ key: 'weekly:Core', label: 'Core', group: 'weekly', percent: 5, resetsAt: '2026-11-27T10:00:00.000Z', severity: 'normal' }] } },
  noteHelperTabSession: (...args: unknown[]) => { tabHooks.calls.push(['session', ...args]) },
  recordHelperTabUsage: (...args: unknown[]) => { tabHooks.calls.push(['reading', ...args]) },
  // PARI42 D18: the tab has sent a status. Kept apart from `calls`, with the number of calls made before it, so the order is checked without moving the cases above.
  noteHelperTabStatus: (...args: unknown[]) => { tabHooks.status.push([...args, tabHooks.calls.length]) },
}))
// Fix round 1: this computer's Codex accounts and their usage, as the accounts
// service gives them, for Codex's own usage source (providers/codex/remote-launch.ts
// codexAccountUsage): its account list, and one account's usage view.
const acct = vi.hoisted(() => ({ accounts: [] as unknown[], view: null as Record<string, unknown> | null }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({
    snapshot: () => ({ registry: { mode: 'ready' }, identities: [], accounts: acct.accounts }),
    readAccountUsage: async () => (acct.view ? { ok: true, usage: acct.view } : { ok: false, reason: 'not-found' }),
  }),
}))

const { dispatchHelperStatus, setHelperAccount, endHelperAccount, _resetHelperUsageForTest, noteHelperStart, noteHelperRelinked, moveHelperAccount, noteHelperSignInMethod } = await import('../../../src/main/session-signals/helper-status')
const { deliverStatusPost } = await import('../../../src/main/session-signals/status-post')
const { startStatuslineWatcher } = await import('../../../src/main/session-signals/status-file')
const { setStatuslineUsageSink } = await import('../../../src/main/session-signals/status')
const { _resetTabLaunchAccountsForTest, filesOnAgreement, noteTabLaunch, tabLaunchRecord } = await import('../../../src/main/remote-helper/tab-launch-account')
// The start's read and the tab's signals, as the app wires them
// (ipc/remote-machines-handlers.ts: account -> setHelperAccount).
const { readHostForStart } = await import('../../../src/main/remote-helper/host-reads')
const { RemoteSignals } = await import('../../../src/main/remote-helper/signals')
const { claudeRemoteLaunch } = await import('../../../src/main/providers/claude/remote-launch')
const { codexAccountUsage } = await import('../../../src/main/providers/codex/remote-launch')
const { FakeSsh } = await import('../remote-helper/fake-ssh')

const bucket = (label: string, group: string, percent: number): UsageBucket => ({ key: `${group}:${label}`, label, group, percent, resetsAt: '2026-11-27T10:00:00.000Z', severity: 'normal' })
const BUCKETS = [bucket('5h', 'session', 12), bucket('Weekly', 'weekly', 40), bucket('Fable', 'weekly', 63)]
const usageOk = (over: Partial<AccountUsage> = {}): AccountUsage => ({
  profileId: 'profile-work', email: 'me@example.com', name: 'Work', isPrimary: false, active: true, status: 'ok', buckets: BUCKETS, fetchedAt: 1, ...over,
})

let sent: Array<Record<string, unknown>> = []
const fakeWin = { isDestroyed: () => false, webContents: { send: (_ch: string, payload: Record<string, unknown>) => { sent.push(payload) } } }
let usageSink: Array<{ id: string; transcriptPath: unknown }> = []
let stopWatcher: (() => void) | null = null
let profiles: Array<{ id: string; accountEmail?: string }> = []
let reads: string[] = []
let answer: (id: string) => Promise<AccountUsage> = async () => usageOk()
let now = 1_000_000
let profilesAsked = 0
/** The provider package's usage source, as a stand-in: this computer's account list and its usage read. */
const SOURCE: RemoteAccountUsage = {
  profiles: async () => { profilesAsked++; return profiles },
  usage: (id) => { reads.push(id); return answer(id) },
}

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)) }
const last = (): Record<string, unknown> => sent[sent.length - 1]

/** Fresh usage readers and tab map, as each test starts with. */
const RESET_USAGE = () => _resetHelperUsageForTest({ now: () => now })

/** A start that launched its session: its first status is its own (PARI42 D9). Without a start's kind every window is held back. */
const LAUNCH_DID = '0123456789abcdef0123456789abcdef'
const startLaunched = (tab: string, read: Parameters<typeof setHelperAccount>[1], usage: RemoteAccountUsage | undefined) => { setHelperAccount(tab, read, usage); noteHelperStart(tab, 'launch', LAUNCH_DID) }

beforeEach(() => {
  sent = []; usageSink = []; reads = []; profilesAsked = 0; core.profiles = 0; core.usage = []; tabHooks.calls.length = 0; tabHooks.status.length = 0
  profiles = [{ id: 'profile-work', accountEmail: 'Me@Example.com' }, { id: 'profile-home', accountEmail: 'home@example.com' }]
  answer = async () => usageOk()
  now = 1_000_000
  RESET_USAGE()
  stopWatcher = startStatuslineWatcher(() => fakeWin as never)
  setStatuslineUsageSink((sessionId, _buckets, _hasCredits, transcriptPath) => { usageSink.push({ id: sessionId, transcriptPath }) })
})
afterEach(() => { stopWatcher?.(); stopWatcher = null; _resetHelperUsageForTest() })
afterAll(() => { try { require('node:fs').rmSync(h.dir, { recursive: true, force: true }) } catch { /* best effort */ } })

describe('a helper tab\'s account label', () => {
  it('the label from the read reaches the strip at once, as the tab\'s own, and rides every status frame', async () => {
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    expect(sent[0]).toMatchObject({ sessionId: 'tab-remote', accountEmail: 'me@example.com' })
    expect(sent[0].remoteAccountNotShown).toBeUndefined()
    await settle()
    sent = []
    dispatchHelperStatus('tab-remote', { model: 'Opus', rateLimitCurrent: 42 })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ sessionId: 'tab-remote', model: 'Opus', rateLimitCurrent: 42, accountEmail: 'me@example.com' })
  })

  it('the display gate refuses what is not plainly an email: no label, and the reason instead', () => {
    for (const bad of ['not an email', 'me@example.com\u202e', `${'a'.repeat(250)}@example.com`, '<b>me@example.com</b>', '']) {
      sent = []
      setHelperAccount('tab-remote', { account: bad }, SOURCE)
      expect(sent[0].accountEmail, bad).toBeUndefined()
      expect(sent[0].remoteAccountNotShown, bad).toBe('no-account')
    }
  })

  it('a read that named none, or did not answer, says which', () => {
    setHelperAccount('tab-a', { notShown: 'no-account' }, SOURCE)
    setHelperAccount('tab-b', { notShown: 'not-read' }, SOURCE)
    expect(sent.map((s) => [s.sessionId, s.remoteAccountNotShown, s.accountEmail])).toEqual([['tab-a', 'no-account', undefined], ['tab-b', 'not-read', undefined]])
  })
})

describe('a helper tab\'s extra usage says when it was read (PARI42 PR 2)', () => {
  const CREDITS = { currency: 'USD', used: 5, limit: 20, remaining: 15, enabled: true }
  it('carries the time of the reading it was drawn from; a host line\'s own claim of it is dropped', async () => {
    answer = async () => usageOk({ credits: CREDITS, fetchedAt: now - 3 * 3_600_000 })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    await settle()
    expect(last()).toMatchObject({ rateLimitExtra: { enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 }, rateLimitExtraAt: now - 3 * 3_600_000 })
    // The host's line says its own: dropped, as main's mark of a time not known is.
    sent = []
    dispatchHelperStatus('tab-remote', { model: 'Opus', rateLimitExtraAt: now })
    expect(sent[0].rateLimitExtraAt).toBe(now - 3 * 3_600_000)
    // No extra usage: no time of one (a reading serves the tabs of an account for a minute).
    now += 2 * 60_000
    answer = async () => usageOk({ credits: undefined })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    await settle()
    expect(last().rateLimitExtra).toEqual({ ...EXTRA_USAGE_OFF })
    expect(last().rateLimitExtraAt).toBeUndefined()
  })
})

describe('a helper tab\'s weekly bars and extra usage, from this computer', () => {
  it('bars for an account this computer holds: its own usage reading of that account, and its extra usage', async () => {
    answer = async () => usageOk({ credits: { currency: 'USD', used: 5, limit: 20, remaining: 15, enabled: true } })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    // Never a zero bar while the reading comes: no bars at all until it lands.
    expect(sent[0].usageBuckets).toBeUndefined()
    expect(sent[0].remoteUsageNotShown).toBeUndefined()
    await settle()
    expect(reads).toEqual(['profile-work'])
    expect(last()).toMatchObject({ sessionId: 'tab-remote', accountEmail: 'me@example.com', usageBuckets: BUCKETS, rateLimitExtra: { enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 } })
    expect(last().remoteUsageNotShown).toBeUndefined()
    // The bars joined to the tab are this
    // computer's own reading, so they never reach the usage sink, which would
    // file them back as the tab's live reading; the tab's own windows reach
    // its account by recordHelperTabUsage. The sink no longer tells a helper
    // frame by its missing transcript path (a plain SSH tab's report has none
    // either), so the fan-out is told instead.
    expect(usageSink).toEqual([])
    // A host frame carries the same, from this computer's reading.
    dispatchHelperStatus('tab-remote', { model: 'Opus', transcriptPath: '/home/dev/.claude/projects/x/y.jsonl' })
    expect(last()).toMatchObject({ model: 'Opus', usageBuckets: BUCKETS })
    expect(usageSink).toEqual([])
  })

  it('an account with no extra usage switched on shows no extra usage block', async () => {
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    await settle()
    expect(last().rateLimitExtra).toEqual({ enabled: false, utilization: 0, usedUsd: 0, limitUsd: 0 })
  })

  it('a stale reading from a source that does not mark its stale readings shown is no reading: the host\'s own five-hour and weekly bars show beside the note', async () => {
    // An idle session's last tick, and the last fetch before a token lapsed.
    for (const over of [{ stale: true, inSession: true }, { stale: true }]) {
      RESET_USAGE()
      answer = async () => usageOk(over)
      setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
      await settle()
      dispatchHelperStatus('tab-remote', { rateLimitCurrent: 30, rateLimitWeekly: 40 })
      expect(last(), JSON.stringify(over)).toMatchObject({ rateLimitCurrent: 30, rateLimitWeekly: 40, remoteUsageNotShown: 'no-reading', usageBuckets: [] })
    }
  })

  // Review MAJOR: the reading main holds of an
  // idle account is always stale, so a strip that dropped every stale reading
  // never showed one. A source whose stale reading is the account's own
  // (Claude Code's) has it shown as the page shows it.
  it('a source whose stale reading is the account\'s own shows it, each window past its reset kept with its reset time (no figure: never 0%)', async () => {
    const PAST = '1970-01-01T00:00:01.000Z' // before the readers' clock (now = 1_000_000)
    const idle = [{ ...BUCKETS[0], resetsAt: PAST }, BUCKETS[1], BUCKETS[2]]
    // An idle account's last reading, and an in-use one's before its session reports.
    for (const over of [{ stale: true }, { stale: true, inSession: true }]) {
      RESET_USAGE()
      answer = async () => usageOk({ ...over, buckets: idle })
      setHelperAccount('tab-remote', { account: 'me@example.com' }, { ...SOURCE, staleReadingShown: true })
      await settle()
      expect(last(), JSON.stringify(over)).toMatchObject({ sessionId: 'tab-remote', usageBuckets: [{ ...BUCKETS[0], resetsAt: PAST }, BUCKETS[1], BUCKETS[2]] })
      expect(last().remoteUsageNotShown, JSON.stringify(over)).toBeUndefined()
    }
  })

  it('credits of an earlier fetch beside a running session\'s figure are drawn with their own time, never the figure\'s', async () => {
    answer = async () => usageOk({ inSession: true, creditsFetchedAt: 1, credits: { currency: 'USD', used: 5, limit: 20, remaining: 15, enabled: true } })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    await settle()
    expect(last()).toMatchObject({ usageBuckets: BUCKETS, rateLimitExtra: { enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 }, rateLimitExtraAt: 1 })
  })

  it('"not available" for an account this computer does not hold, and nothing is read', async () => {
    setHelperAccount('tab-remote', { account: 'stranger@example.com' }, SOURCE)
    await settle()
    expect(reads).toEqual([])
    expect(last()).toMatchObject({ sessionId: 'tab-remote', accountEmail: 'stranger@example.com', remoteUsageNotShown: 'own-sign-in', usageBuckets: [] })
    dispatchHelperStatus('tab-remote', { model: 'Opus', rateLimitCurrent: 30 })
    expect(last()).toMatchObject({ rateLimitCurrent: 30, remoteUsageNotShown: 'own-sign-in', usageBuckets: [] })
    expect(reads).toEqual([])
  })

  it('no account named: "not available" too, and nothing is read', async () => {
    setHelperAccount('tab-remote', { notShown: 'no-account' }, SOURCE)
    await settle()
    expect(reads).toEqual([])
    expect(last()).toMatchObject({ remoteAccountNotShown: 'no-account', remoteUsageNotShown: 'own-sign-in', usageBuckets: [] })
  })

  it('never an empty or zero bar for a missing source: a held account with no reading says "not available", no reading yet sends no bars', async () => {
    let release: (u: AccountUsage) => void = () => {}
    answer = () => new Promise<AccountUsage>((r) => { release = r })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    await settle()
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    for (const s of sent) {
      expect(s.usageBuckets).toBeUndefined()
      expect(s.rateLimitExtra).toBeUndefined()
    }
    release(usageOk({ status: 'waiting', buckets: [] }))
    await settle()
    expect(last()).toMatchObject({ remoteUsageNotShown: 'no-reading', usageBuckets: [] })
    // A reading whose buckets cannot be drawn is no reading either.
    now += 61_000
    answer = async () => usageOk({ buckets: [{ ...BUCKETS[0], percent: Number.NaN }, { ...BUCKETS[1], label: '' }] })
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    await settle()
    expect(last()).toMatchObject({ remoteUsageNotShown: 'no-reading', usageBuckets: [] })
    for (const s of sent) for (const b of (s.usageBuckets as UsageBucket[] | undefined) ?? []) expect(b.percent).toBeGreaterThan(0)
  })

  it('the bucket gate bounds this computer\'s reading too: at most 32 bars, and an over-long string in a bar is dropped', async () => {
    const many = Array.from({ length: 40 }, (_, i) => bucket(`Model ${i}`, 'weekly', 10))
    many[0] = { ...many[0], severity: 'x'.repeat(300) }
    answer = async () => usageOk({ buckets: many })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    await settle()
    const shown = last().usageBuckets as Array<Record<string, unknown>>
    expect(shown).toHaveLength(32)
    expect(shown[0].severity).toBeUndefined()
  })

  it('the extra usage gate bounds this computer\'s reading too: a share that is not a finite number switches the block off, also over an earlier reading\'s, and the bars still show', async () => {
    answer = async () => usageOk({ credits: { currency: 'USD', used: 5, limit: 20, remaining: 15, enabled: true } })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    await settle()
    expect(last().rateLimitExtra).toEqual({ enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 })
    // The next reading's share overflows (used over a limit near zero): the gate refuses it.
    now += 61_000
    answer = async () => usageOk({ credits: { currency: 'USD', used: 1e308, limit: 0.5, remaining: 0, enabled: true } })
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    await settle()
    expect(reads).toEqual(['profile-work', 'profile-work'])
    expect(last()).toMatchObject({ accountEmail: 'me@example.com', usageBuckets: BUCKETS, rateLimitExtra: { enabled: false, utilization: 0, usedUsd: 0, limitUsd: 0 } })
    for (const s of sent) for (const v of Object.values((s.rateLimitExtra ?? {}) as Record<string, unknown>)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true)
  })

  it('one reading serves every tab on the account for 60 s: never asked twice', async () => {
    setHelperAccount('tab-a', { account: 'me@example.com' }, SOURCE)
    setHelperAccount('tab-b', { account: 'ME@example.com' }, SOURCE)
    await settle()
    for (let i = 0; i < 5; i++) { dispatchHelperStatus('tab-a', { model: 'Opus' }); dispatchHelperStatus('tab-b', { model: 'Opus' }) }
    await settle()
    expect(reads).toEqual(['profile-work'])
    now += 59_000
    dispatchHelperStatus('tab-a', { model: 'Opus' })
    await settle()
    expect(reads).toEqual(['profile-work'])
    now += 2_000
    dispatchHelperStatus('tab-a', { model: 'Opus' })
    dispatchHelperStatus('tab-b', { model: 'Opus' })
    await settle()
    expect(reads).toEqual(['profile-work', 'profile-work'])
  })
})

describe('the bars\' source is the provider package\'s', () => {
  it('a tab whose provider gives no usage source names an email this computer holds: nothing is looked up, and the strip says "not available"', async () => {
    const { accountUsage: _none, ...noSource } = claudeRemoteLaunch
    const tab = new RemoteSignals({
      appPtyId: 'tab-remote', provider: DEFAULT_PROVIDER_ID, via: noSource, launch: { statusKeep: [], hookKeep: [] }, tools: false, log: () => {},
      deps: { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {}, account: (id, read, usage) => setHelperAccount(id, read, usage) },
    })
    tab.account({ account: 'me@example.com' })
    await settle()
    dispatchHelperStatus('tab-remote', { model: 'Opus', rateLimitCurrent: 30 })
    await settle()
    expect(reads).toEqual([])
    expect(profilesAsked).toBe(0)
    // Nor through Claude Code's own account list and usage read, which hold that email here.
    expect(core).toEqual({ profiles: 0, usage: [] })
    expect(last()).toMatchObject({ accountEmail: 'me@example.com', rateLimitCurrent: 30, remoteUsageNotShown: 'own-sign-in', usageBuckets: [] })
  })

  it('Claude Code\'s own source asks its account profiles on this computer and the Account usage page\'s read of one, the same object at every start', async () => {
    const source = claudeRemoteLaunch.accountUsage?.()
    expect(source).toBeDefined()
    expect(claudeRemoteLaunch.accountUsage?.()).toBe(source)
    expect(await source!.profiles()).toEqual([{ id: 'profile-core', name: 'Core', accountEmail: 'me@example.com' }])
    expect(await source!.usage('profile-core')).toMatchObject({ profileId: 'profile-core', status: 'ok' })
    expect(core).toEqual({ profiles: 1, usage: [['profile-core']] })
    // #509: its idle reading (stale) is the account's own, so it is shown.
    expect(source!.staleReadingShown).toBe(true)
  })

  it('one source\'s reading never serves another\'s tab, even for the same profile id', async () => {
    const other: RemoteAccountUsage = {
      profiles: async () => [{ id: 'profile-work', accountEmail: 'me@example.com' }],
      usage: async (id) => { reads.push(`other:${id}`); return usageOk({ buckets: [bucket('Other', 'weekly', 9)] }) },
    }
    setHelperAccount('tab-a', { account: 'me@example.com' }, SOURCE)
    setHelperAccount('tab-b', { account: 'me@example.com' }, other)
    await settle()
    expect(reads.sort()).toEqual(['other:profile-work', 'profile-work'])
    dispatchHelperStatus('tab-a', { model: 'Opus' })
    expect(last()).toMatchObject({ sessionId: 'tab-a', usageBuckets: BUCKETS })
    dispatchHelperStatus('tab-b', { model: 'Opus' })
    expect(last()).toMatchObject({ sessionId: 'tab-b', usageBuckets: [bucket('Other', 'weekly', 9)] })
  })
})

// Review MAJOR: a helper tab on an account this
// computer holds is a session open on that account. Claude Code's source tells
// the Account usage page so (In use there, never in the background check's
// queue), files the 5-hour and weekly windows the tab's frames report as that
// session's live reading, and ends it when the tab ends or a new start of it
// reads its account again; the strip reads the page's figure again when the
// windows change.
describe('#509: a helper tab is a session open on the account it holds', () => {
  const claude = (): RemoteAccountUsage => claudeRemoteLaunch.accountUsage!()!
  const RESET = '2026-11-27T10:00:00.000Z'
  const frame = (five: number, week: number) => ({ model: 'Opus', rateLimitCurrent: five, rateLimitCurrentResets: RESET, rateLimitWeekly: week })
  const windows = (five: number, week: number) => [
    { key: 'session:', label: '5h', group: 'session', percent: five, resetsAt: RESET, severity: 'normal' },
    { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: week, resetsAt: '', severity: 'normal' },
  ]

  it('Claude Code\'s source: open from the start, each frame\'s windows filed as its reading, new windows read again at once, and closed at the end', async () => {
    startLaunched('tab-remote', { account: 'me@example.com' }, claude())
    await settle()
    expect(tabHooks.calls).toEqual([['session', 'tab-remote', 'profile-core']])
    expect(core.usage).toEqual([['profile-core']])
    // The page's figure for the account (its idle reading, stale) shows.
    expect(last()).toMatchObject({ sessionId: 'tab-remote', usageBuckets: [{ key: 'weekly:Core', label: 'Core', percent: 5 }] })
    dispatchHelperStatus('tab-remote', frame(30, 40))
    await settle()
    expect(tabHooks.calls.slice(1)).toEqual([['reading', 'tab-remote', 'profile-core', windows(30, 40)]])
    // New windows: the strip's figure is read again at once, inside the 60 s.
    expect(core.usage).toHaveLength(2)
    // The same windows again: filed again, and no new read inside the 60 s.
    dispatchHelperStatus('tab-remote', frame(30, 40))
    await settle()
    expect(tabHooks.calls).toHaveLength(3)
    expect(core.usage).toHaveLength(2)
    dispatchHelperStatus('tab-remote', frame(31, 40))
    await settle()
    expect(tabHooks.calls[3]).toEqual(['reading', 'tab-remote', 'profile-core', windows(31, 40)])
    expect(core.usage).toHaveLength(3)
    endHelperAccount('tab-remote')
    await settle()
    expect(tabHooks.calls.slice(4)).toEqual([['session', 'tab-remote', null]])
    // After its end a frame files nothing.
    dispatchHelperStatus('tab-remote', frame(50, 50))
    await settle()
    expect(tabHooks.calls).toHaveLength(5)
  })

  it('a new start closes the earlier start\'s session before anything of its own; one for an account not held opens none and files nothing', async () => {
    startLaunched('tab-remote', { account: 'me@example.com' }, claude())
    await settle()
    startLaunched('tab-remote', { account: 'stranger@example.com' }, claude())
    await settle()
    dispatchHelperStatus('tab-remote', frame(30, 40))
    await settle()
    expect(tabHooks.calls).toEqual([['session', 'tab-remote', 'profile-core'], ['session', 'tab-remote', null]])
    endHelperAccount('tab-remote')
    await settle()
    expect(tabHooks.calls).toHaveLength(2)
  })

  // Claude Code's source loads its module on the first call, so an open can
  // take longer than the end that follows it: each lands in the order made.
  it('the session calls of the tab land in the order they were made: a slow open is not undone by an end made after it', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const landed: unknown[][] = []
    const slow: RemoteAccountUsage = {
      ...SOURCE,
      tabSession: async (tab, id) => { if (id) await gate; landed.push(['session', tab, id]) },
      tabReading: async (tab, id, buckets) => { landed.push(['reading', tab, id, buckets.length]) },
    }
    startLaunched('tab-remote', { account: 'me@example.com' }, slow)
    await settle()
    dispatchHelperStatus('tab-remote', frame(30, 40))
    endHelperAccount('tab-remote')
    await settle()
    expect(landed).toEqual([])
    release()
    await settle()
    // The frame came before the start's kind was known (its account's look-up waited on the slow open) and the tab ended first: not known to be new, so not filed (PARI42 D9).
    expect(landed).toEqual([['session', 'tab-remote', 'profile-work'], ['session', 'tab-remote', null]])
  })

  it('a tab ended before its account is found opens no session', async () => {
    startLaunched('tab-remote', { account: 'me@example.com' }, claude())
    endHelperAccount('tab-remote')
    await settle()
    expect(tabHooks.calls).toEqual([])
  })

  // F1.2 (owner, 12 Dec 2026): a tab that starts again on another account
  // (its CLI there signed in as another) is first sent the newest status its
  // holder kept: the earlier account's windows. Frames equal to the earlier
  // start's last windows are not filed under the new account, until a
  // different frame arrives.
  it('a start on another account files no frame equal to the earlier start\'s last windows, until a different one arrives', async () => {
    const landed: unknown[][] = []
    const src: RemoteAccountUsage = {
      ...SOURCE,
      tabSession: async (tab, id) => { landed.push(['session', tab, id]) },
      tabReading: async (_tab, id, buckets) => { landed.push(['reading', id, buckets.map((b) => b.percent)]) },
    }
    startLaunched('tab-remote', { account: 'me@example.com' }, src)
    await settle()
    dispatchHelperStatus('tab-remote', frame(30, 40))
    await settle()
    startLaunched('tab-remote', { account: 'home@example.com' }, src)
    await settle()
    // The holder's replay of the earlier account's newest status: not filed.
    dispatchHelperStatus('tab-remote', frame(30, 40))
    dispatchHelperStatus('tab-remote', frame(30, 40))
    await settle()
    expect(landed.filter((c) => c[0] === 'reading')).toEqual([['reading', 'profile-work', [30, 40]]])
    // A different frame: the new account's own, filed; and from then on any.
    dispatchHelperStatus('tab-remote', frame(5, 10))
    dispatchHelperStatus('tab-remote', frame(30, 40))
    await settle()
    expect(landed.filter((c) => c[0] === 'reading')).toEqual([['reading', 'profile-work', [30, 40]], ['reading', 'profile-home', [5, 10]], ['reading', 'profile-home', [30, 40]]])
  })

  it('the earlier start on an account this computer does not hold: its windows are not filed under the next start\'s account either', async () => {
    const landed: unknown[][] = []
    const src: RemoteAccountUsage = { ...SOURCE, tabSession: async () => {}, tabReading: async (_tab, id, buckets) => { landed.push([id, buckets.map((b) => b.percent)]) } }
    startLaunched('tab-remote', { account: 'stranger@example.com' }, src)
    await settle()
    dispatchHelperStatus('tab-remote', frame(30, 40))
    await settle()
    startLaunched('tab-remote', { account: 'me@example.com' }, src)
    await settle()
    dispatchHelperStatus('tab-remote', frame(30, 40))
    await settle()
    expect(landed).toEqual([])
    dispatchHelperStatus('tab-remote', frame(2, 3))
    await settle()
    expect(landed).toEqual([['profile-work', [2, 3]]])
  })

  it('a start on the same account files the same windows again (nothing carried)', async () => {
    const landed: unknown[][] = []
    const src: RemoteAccountUsage = { ...SOURCE, tabSession: async () => {}, tabReading: async (_tab, id, buckets) => { landed.push([id, buckets.length]) } }
    startLaunched('tab-remote', { account: 'me@example.com' }, src)
    await settle()
    dispatchHelperStatus('tab-remote', frame(30, 40))
    await settle()
    startLaunched('tab-remote', { account: 'me@example.com' }, src)
    await settle()
    dispatchHelperStatus('tab-remote', frame(30, 40))
    await settle()
    expect(landed).toEqual([['profile-work', 2], ['profile-work', 2]])
  })

  it('a frame with neither window files nothing and reads nothing again', async () => {
    startLaunched('tab-remote', { account: 'me@example.com' }, claude())
    await settle()
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    await settle()
    expect(tabHooks.calls).toEqual([['session', 'tab-remote', 'profile-core']])
    expect(core.usage).toHaveLength(1)
  })
})

// 2.1.3-beta.25 plan phase 5 (the phase 4 leftover): a provider whose
// accounts on this computer carry no email (Codex) names the tab's account
// by the folder its CLI runs in on the machine (RemoteAccountUsage.account).
// PARI42 PR 6 (D18, the other half): when the app's status line is off, a session on a machine sends the app no status, and the account
// it runs on is not held by it (usage/account-usage.ts openSessionsOn). Core tells the tab's usage source at each status of the tab,
// after the tab's session on the account is open, and again when it opens if the status came first.
describe('PARI42 D18: a status of a helper tab is told to its usage source (tabStatus)', () => {
  const claude = (): RemoteAccountUsage => claudeRemoteLaunch.accountUsage!()!
  const withStatus = (calls: unknown[][]): RemoteAccountUsage => ({
    ...SOURCE,
    tabSession: async (tab, id) => { calls.push(['session', tab, id]) },
    tabReading: async (tab, _id, buckets) => { calls.push(['reading', tab, buckets.length]) },
    tabStatus: async (tab) => { calls.push(['status', tab]) },
  })

  it('Claude Code\'s source is told at each status of a held account\'s tab, after the tab\'s session opened, with or without a window in it', async () => {
    startLaunched('tab-remote', { account: 'me@example.com' }, claude())
    await settle()
    expect(tabHooks.status).toEqual([])
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    await settle()
    dispatchHelperStatus('tab-remote', { model: 'Opus', rateLimitCurrent: 30, rateLimitCurrentResets: '2026-11-27T10:00:00.000Z', rateLimitWeekly: 40 })
    await settle()
    // Told twice, each with the calls made before it: the session open (1) first, and the window frame's reading after its status.
    expect(tabHooks.status.map((c) => c[0])).toEqual(['tab-remote', 'tab-remote'])
    expect(tabHooks.status[0][1]).toBe(1)
    expect(tabHooks.calls[0]).toEqual(['session', 'tab-remote', 'profile-core'])
  })

  it('a status that came before the account\'s look-up was done is told once the tab\'s session is open, and before its next reading', async () => {
    const calls: unknown[][] = []
    startLaunched('tab-remote', { account: 'me@example.com' }, withStatus(calls))
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    await settle()
    expect(calls).toEqual([['session', 'tab-remote', 'profile-work'], ['status', 'tab-remote']])
  })

  it('a start sets none of it: the next start\'s first status is told once that start\'s session is open, and not before', async () => {
    const calls: unknown[][] = []
    startLaunched('tab-remote', { account: 'me@example.com' }, withStatus(calls))
    await settle()
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    await settle()
    calls.length = 0
    startLaunched('tab-remote', { account: 'me@example.com' }, withStatus(calls))
    await settle()
    expect(calls.filter((c) => c[0] === 'status')).toEqual([])
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    await settle()
    expect(calls.filter((c) => c[0] === 'status')).toEqual([['status', 'tab-remote']])
  })

  it('the kept status an attach replays counts too, held back or not', async () => {
    const calls: unknown[][] = []
    setHelperAccount('tab-remote', { account: 'me@example.com' }, withStatus(calls))
    noteHelperStart('tab-remote', 'attach', LAUNCH_DID)
    await settle()
    dispatchHelperStatus('tab-remote', { model: 'Opus', rateLimitCurrent: 30, rateLimitCurrentResets: '2026-11-27T10:00:00.000Z', rateLimitWeekly: 40 })
    await settle()
    expect(calls.filter((c) => c[0] === 'status')).toEqual([['status', 'tab-remote']])
    expect(calls.filter((c) => c[0] === 'reading')).toEqual([])
  })

  it('a tab that holds no account here, an ended tab and a source with no hook tell nothing', async () => {
    const calls: unknown[][] = []
    startLaunched('tab-stranger', { account: 'stranger@example.com' }, withStatus(calls))
    await settle()
    dispatchHelperStatus('tab-stranger', { model: 'Opus' })
    startLaunched('tab-remote', { account: 'me@example.com' }, withStatus(calls))
    await settle()
    endHelperAccount('tab-remote')
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    await settle()
    expect(calls.filter((c) => c[0] === 'status')).toEqual([])
    startLaunched('tab-plain', { account: 'me@example.com' }, { ...SOURCE, tabSession: async () => {} })
    await settle()
    expect(() => dispatchHelperStatus('tab-plain', { model: 'Opus' })).not.toThrow()
  })
})

describe('a usage source that names the tab\'s account (Codex)', () => {
  const codexProfiles = [{ id: 'acct-00000000000000a1' }, { id: 'acct-00000000000000a2' }]
  const named = (account: string): RemoteAccountUsage => ({ account, profiles: async () => codexProfiles, usage: (id) => { reads.push(id); return answer(id) } })

  it('bars for that account, though no account here has an email: the label is the host\'s read, the reading this computer\'s of that account', async () => {
    setHelperAccount('tab-codex', { account: 'work@example.com' }, named('acct-00000000000000a2'))
    await settle()
    expect(reads).toEqual(['acct-00000000000000a2'])
    expect(last()).toMatchObject({ sessionId: 'tab-codex', accountEmail: 'work@example.com', usageBuckets: BUCKETS })
    expect(last().remoteUsageNotShown).toBeUndefined()
  })

  it('an account this computer no longer lists: "not available", and nothing is read', async () => {
    setHelperAccount('tab-codex', { account: 'work@example.com' }, named('acct-00000000000000ff'))
    await settle()
    expect(reads).toEqual([])
    expect(last()).toMatchObject({ sessionId: 'tab-codex', accountEmail: 'work@example.com', remoteUsageNotShown: 'own-sign-in', usageBuckets: [] })
  })

  it('end to end: each start\'s read hands the provider the start\'s launch options, and the source it gives for them is the one read', async () => {
    const SHA = 'a'.repeat(64)
    const machine = {
      did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
      os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: null,
      path: '/usr/bin:/bin', lang: null, helper: { version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
    } as unknown as RemoteMachineRecord
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'field' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\nwork@example.com\n`, code: 0 } : { code: 1 }) })
    const given: unknown[] = []
    const options = { reconnect: false, cwd: '/home/dev', settings: null, tools: false, configDir: '/home/dev/.aicc/accounts/acct-00000000000000a1' }
    const via = { ...claudeRemoteLaunch, accountField: () => ({ file: '.aicc/accounts/acct-00000000000000a1/auth.json', key: 'tokens.id_token.email' }), accountUsage: (o?: unknown) => { given.push(o); return named('acct-00000000000000a1') } }
    const tab = new RemoteSignals({
      appPtyId: 'tab-codex', provider: 'codex', via, launch: { statusKeep: [], hookKeep: [] }, tools: false, log: () => {},
      deps: { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {}, account: (id, read, usage) => setHelperAccount(id, read, usage) },
    })
    const plan = { via, options, reads: [] } as unknown as RemoteLaunchPlan
    await readHostForStart({ runner: ssh, machine, installId: 'f'.repeat(32), log: () => {}, signals: tab }, plan, 'rs-tab-codex')
    await settle()
    expect(given).toEqual([options])
    expect(reads).toEqual(['acct-00000000000000a1'])
    expect(last()).toMatchObject({ sessionId: 'tab-codex', accountEmail: 'work@example.com', usageBuckets: BUCKETS })
  })
})

// Fix round 1 (review MAJOR 2): Codex's own source, through the accounts
// service. The machine's own status line already carries the account's live
// five-hour and weekly figures; the last reading in this computer's own
// history never sees the machine's sessions, so drawn in their place it showed
// a figure days old (Weekly 10% for the machine's 60%).
describe('Codex\'s own usage source: only a current reading of the tab\'s account is drawn', () => {
  const ACCOUNT = 'acct-00000000000000a1'
  const OPTIONS = { reconnect: false, cwd: '/home/dev', settings: null, tools: false, configDir: `/home/dev/.aicc/accounts/${ACCOUNT}` } as never
  const OLD = [bucket('5h', 'session', 3), bucket('Weekly', 'weekly', 10)]
  beforeEach(() => {
    acct.accounts = [{ id: ACCOUNT, providerId: 'codex', identityId: 'id-work', lifecycle: 'active', operationalState: 'ready', external: false }]
    acct.view = null
  })

  it('the last reading in this computer\'s own history: no bar of it, the machine\'s own five-hour and weekly bars stay, and the note says why', async () => {
    acct.view = { accountId: ACCOUNT, providerId: 'codex', status: 'ok', source: 'last-seen', readingAt: Date.now() - 3 * 24 * 3600_000, buckets: OLD }
    setHelperAccount('tab-codex', { account: 'work@example.com' }, codexAccountUsage(OPTIONS))
    await settle()
    dispatchHelperStatus('tab-codex', { rateLimitCurrent: 40, rateLimitWeekly: 60 })
    expect(last()).toMatchObject({ sessionId: 'tab-codex', accountEmail: 'work@example.com', rateLimitCurrent: 40, rateLimitWeekly: 60, remoteUsageNotShown: 'no-reading', usageBuckets: [] })
  })

  it('an open Codex session\'s figure on this computer, taken just now: its bars, the limits by model among them', async () => {
    const NOW_BARS = [bucket('5h', 'session', 41), bucket('Weekly', 'weekly', 60), bucket('Spark Weekly', 'weekly', 7)]
    acct.view = { accountId: ACCOUNT, providerId: 'codex', status: 'ok', source: 'live', readingAt: Date.now() - 1_000, buckets: NOW_BARS }
    setHelperAccount('tab-codex', { account: 'work@example.com' }, codexAccountUsage(OPTIONS))
    await settle()
    dispatchHelperStatus('tab-codex', { rateLimitCurrent: 40, rateLimitWeekly: 60 })
    expect(last()).toMatchObject({ sessionId: 'tab-codex', usageBuckets: NOW_BARS })
    expect(last().remoteUsageNotShown).toBeUndefined()
  })
})

describe('a host frame gives none of them', () => {
  it('a host frame\'s usage buckets, extra usage, account label and not-shown reasons are dropped', async () => {
    dispatchHelperStatus('tab-plain', {
      model: 'Opus',
      usageBuckets: [bucket('Fable', 'weekly', 99)],
      rateLimitExtra: { enabled: true, utilization: 90, usedUsd: 90, limitUsd: 100 },
      accountEmail: 'host-said@example.com',
      remoteAccountNotShown: 'not-read',
      remoteUsageNotShown: 'no-reading',
    })
    expect(sent).toEqual([{ sessionId: 'tab-plain', model: 'Opus' }])
    expect(usageSink).toEqual([])
    // With the tab's own account read, the frame's still go nowhere: the tab's own win.
    setHelperAccount('tab-plain', { account: 'stranger@example.com' }, SOURCE)
    await settle()
    dispatchHelperStatus('tab-plain', { model: 'Opus', usageBuckets: [bucket('Fable', 'weekly', 99)], accountEmail: 'host-said@example.com' })
    expect(last()).toMatchObject({ accountEmail: 'stranger@example.com', usageBuckets: [], remoteUsageNotShown: 'own-sign-in' })
  })

  it('the not-shown reasons are main\'s alone: a status from any other path that names them has them dropped', () => {
    deliverStatusPost(JSON.stringify({ sessionId: 'ssh-tab', model: 'Opus', remoteAccountNotShown: 'not-read', remoteUsageNotShown: 'own-sign-in' }))
    expect(sent).toEqual([{ sessionId: 'ssh-tab', model: 'Opus' }])
  })
})

describe('set again at each start (launch or attach)', () => {
  it('a re-attach to another account: the new label, and the earlier account\'s bars and extra usage cleared', async () => {
    answer = async () => usageOk({ credits: { currency: 'USD', used: 5, limit: 20, remaining: 15, enabled: true } })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    await settle()
    // Each window carries the time of the figure it came from (PARI42 D2: usageOk reads at 1).
    expect(last().usageBuckets).toEqual(BUCKETS.map((x) => ({ ...x, readingAt: 1 })))
    setHelperAccount('tab-remote', { account: 'stranger@example.com' }, SOURCE)
    await settle()
    expect(last()).toMatchObject({ accountEmail: 'stranger@example.com', usageBuckets: [], rateLimitExtra: { enabled: false }, remoteUsageNotShown: 'own-sign-in' })
  })

  it('a late reading from an earlier start is not taken', async () => {
    let release: (u: AccountUsage) => void = () => {}
    answer = () => new Promise<AccountUsage>((r) => { release = r })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    await settle()
    setHelperAccount('tab-remote', { notShown: 'no-account' }, SOURCE)
    await settle()
    const count = sent.length
    release(usageOk())
    await settle()
    expect(sent.length).toBe(count)
    expect(last()).toMatchObject({ remoteAccountNotShown: 'no-account', remoteUsageNotShown: 'own-sign-in' })
  })

  it('the tab\'s end: its account and usage source go', async () => {
    setHelperAccount('tab-remote', { account: 'me@example.com' }, SOURCE)
    await settle()
    endHelperAccount('tab-remote')
    sent = []
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    expect(sent).toEqual([{ sessionId: 'tab-remote', model: 'Opus' }])
  })

  // Section 3's re-attach test, run again at section 1.2's join with the
  // second start made by 1.2's attach path (the contract: "the label and the
  // bars' source are set again at each attach").
  it('with a fake attach, a re-attached tab shows the label: each start\'s field read reaches the strip through the tab\'s signals, and sets the label and the bars\' source again', async () => {
    const SHA = 'a'.repeat(64)
    const machine: RemoteMachineRecord = {
      did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
      os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
      path: '/usr/bin:/bin', lang: null, helper: { version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
    }
    // Each account's own bars, so the attach's bars are told from the launch's.
    answer = async (id) => usageOk({ buckets: id === 'profile-home' ? [bucket('Sonnet', 'weekly', 7)] : BUCKETS })
    // What the host's Claude Code is signed in as at each start: the fake
    // field mode prints it after the launcher's hash line, or nothing.
    let hostAccount: string | null = 'me@example.com'
    const asked: string[][] = []
    const ssh = new FakeSsh({
      answer: (c) => {
        if (c.script !== 'field') return { code: 1 }
        asked.push(c.values.slice(5))
        return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${hostAccount ? `${hostAccount}\n` : ''}`, code: 0 }
      },
    })
    const tab = new RemoteSignals({
      appPtyId: 'tab-remote', provider: DEFAULT_PROVIDER_ID, via: { ...claudeRemoteLaunch, accountUsage: () => SOURCE }, launch: { statusKeep: [], hookKeep: [] }, tools: false, log: () => {},
      deps: { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {}, account: (id, read, usage) => setHelperAccount(id, read, usage) },
    })
    // No host files named: the start reads the account's field alone.
    const plan = { via: claudeRemoteLaunch, options: { reconnect: false, cwd: '/home/dev', settings: null, tools: false }, reads: [] } as unknown as RemoteLaunchPlan
    const start = () => readHostForStart({ runner: ssh, machine, installId: 'f'.repeat(32), log: () => {}, signals: tab }, plan, 'rs-tab-remote')

    // The launch.
    await start()
    await settle()
    expect(asked).toEqual([['.claude.json', 'oauthAccount.emailAddress']])
    expect(last()).toMatchObject({ sessionId: 'tab-remote', accountEmail: 'me@example.com', usageBuckets: BUCKETS })
    expect(reads).toEqual(['profile-work'])

    // An attach after the app was away: the host's Claude Code is now signed
    // in as another account this computer holds.
    hostAccount = 'home@example.com'
    sent = []
    await start()
    await settle()
    expect(asked).toHaveLength(2)
    expect(sent[0]).toMatchObject({ sessionId: 'tab-remote', accountEmail: 'home@example.com' })
    expect(last()).toMatchObject({ sessionId: 'tab-remote', accountEmail: 'home@example.com', usageBuckets: [bucket('Sonnet', 'weekly', 7)] })
    expect(reads).toEqual(['profile-work', 'profile-home'])
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    expect(last()).toMatchObject({ model: 'Opus', accountEmail: 'home@example.com' })

    // Another attach, the host's Claude Code signed out: no label, and the
    // earlier account's bars and extra usage cleared.
    hostAccount = null
    await start()
    await settle()
    expect(asked).toHaveLength(3)
    expect(last().accountEmail).toBeUndefined()
    expect(last()).toMatchObject({ remoteAccountNotShown: 'no-account', remoteUsageNotShown: 'own-sign-in', usageBuckets: [] })
    expect(reads).toEqual(['profile-work', 'profile-home'])
  })
})

// Owner, 12 Dec 2026: an attach to a kept session files the tab's usage
// under the account its launch was on (remote-helper/tab-launch-account.ts),
// whatever the machine's CLI names at the attach; with no launch kept, it
// keeps the start's read and files only on agreement (usage/account-usage.ts).
describe('launch or attach: the account a tab\'s usage is filed under', () => {
  const DID = '0123456789abcdef0123456789abcdef'
  const RESET = '2026-11-27T10:00:00.000Z'
  const frame = (five: number) => ({ model: 'Opus', rateLimitCurrent: five, rateLimitCurrentResets: RESET, rateLimitWeekly: 40 })
  let landed: unknown[][] = []
  const src = (): RemoteAccountUsage => ({
    ...SOURCE,
    tabSession: async (tab, id) => { landed.push(['session', tab, id]) },
    tabReading: async (_tab, id, buckets) => { landed.push(['reading', id, buckets.length]) },
  })
  beforeEach(() => { landed = []; _resetTabLaunchAccountsForTest() })
  afterEach(() => { _resetTabLaunchAccountsForTest() })

  it('a launch keeps the account it read; an attach where the machine\'s CLI now names another files under the launch\'s, with its label and bars', async () => {
    answer = async (id) => usageOk({ buckets: id === 'profile-home' ? [bucket('Sonnet', 'weekly', 7)] : BUCKETS })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    expect(tabLaunchRecord('tab-remote')).toMatchObject({ machineId: DID, profileId: 'profile-work' })
    // An attach: the machine's CLI signed in as home since.
    setHelperAccount('tab-remote', { account: 'home@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    expect(last()).toMatchObject({ sessionId: 'tab-remote', accountEmail: 'Me@Example.com', usageBuckets: BUCKETS })
    expect(filesOnAgreement('tab-remote')).toBe(false)
    landed = []
    // The first status of an attach is the one its holder kept: held back, not filed (PARI42 D9); the next, another figure, is.
    dispatchHelperStatus('tab-remote', frame(8))
    dispatchHelperStatus('tab-remote', frame(9))
    await settle()
    expect(landed).toEqual([['reading', 'profile-work', 2]])
  })

  it('the attach told before the account\'s look-up is done is acted on once it is', async () => {
    noteTabLaunch('tab-remote', DID, 'profile-work')
    setHelperAccount('tab-remote', { account: 'home@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    expect(landed.filter((c) => c[0] === 'session')).toEqual([['session', 'tab-remote', 'profile-home'], ['session', 'tab-remote', null], ['session', 'tab-remote', 'profile-work']])
    dispatchHelperStatus('tab-remote', frame(8))
    dispatchHelperStatus('tab-remote', frame(9))
    await settle()
    expect(landed[landed.length - 1]).toEqual(['reading', 'profile-work', 2])
  })

  it('an attach with no launch kept (or one kept on another machine) keeps the start\'s read, and its frames are filed only on agreement', async () => {
    setHelperAccount('tab-remote', { account: 'home@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    expect(filesOnAgreement('tab-remote')).toBe(true)
    expect(last()).toMatchObject({ accountEmail: 'home@example.com' })
    noteTabLaunch('tab-other', 'fedcba9876543210fedcba9876543210', 'profile-work')
    setHelperAccount('tab-other', { account: 'home@example.com' }, src())
    noteHelperStart('tab-other', 'attach', DID)
    await settle()
    expect(filesOnAgreement('tab-other')).toBe(true)
  })

  it('a launch on an account this computer does not hold keeps none: an attach then files nothing, whatever the CLI names now', async () => {
    setHelperAccount('tab-remote', { account: 'stranger@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    expect(tabLaunchRecord('tab-remote')).toMatchObject({ profileId: null })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    landed = []
    dispatchHelperStatus('tab-remote', frame(9))
    await settle()
    expect(landed.filter((c) => c[0] === 'reading')).toEqual([])
    expect(last()).toMatchObject({ remoteUsageNotShown: 'own-sign-in', remoteAccountNotShown: 'other-account' })
    expect(last().accountEmail).toBeUndefined()
  })

  it('the tab\'s end drops its launch', async () => {
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    endHelperAccount('tab-remote')
    expect(tabLaunchRecord('tab-remote')).toBeUndefined()
  })

  it('a kept session only let go of (its link stayed down) keeps its launch: the Restart\'s attach files under the launch\'s account', async () => {
    answer = async () => usageOk({ buckets: BUCKETS })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    // The link stayed down: the holder runs on there.
    endHelperAccount('tab-remote', true)
    expect(tabLaunchRecord('tab-remote')).toMatchObject({ machineId: DID, profileId: 'profile-work' })
    // Restart attaches again; the machine's CLI signed in as home since.
    setHelperAccount('tab-remote', { account: 'home@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    expect(filesOnAgreement('tab-remote')).toBe(false)
    landed = []
    // The first status of an attach is the one its holder kept: held back, not filed (PARI42 D9); the next, another figure, is.
    dispatchHelperStatus('tab-remote', frame(8))
    dispatchHelperStatus('tab-remote', frame(9))
    await settle()
    expect(landed).toEqual([['reading', 'profile-work', 2]])
  })

  // PARI42 PR 8 judged the machine's saved copy by the launch's address; the profile is judged by the same comparison. A profile
  // that has signed in as another account since the launch is not the account the kept session runs on, whatever the machine's
  // folder reads at the attach.
  it.each([
    ['the profile\'s new account', 'second@example.com', undefined],
    ['the launch\'s account, as before', 'first@example.com', 'first@example.com'],
    ['another account again', 'third@example.com', undefined],
  ])('a profile that has signed in as another since the launch takes nothing of the kept session, when the folder reads %s', async (_name, folder, label) => {
    profiles = [{ id: 'profile-work', accountEmail: 'first@example.com' }]
    setHelperAccount('tab-remote', { account: 'first@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    endHelperAccount('tab-remote', true)
    profiles = [{ id: 'profile-work', accountEmail: 'second@example.com' }]
    setHelperAccount('tab-remote', { account: folder }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    // No session is left open on the profile. The tab is named only by the launch's own address: another read is another account's.
    expect(landed.filter((c) => c[0] === 'session').at(-1)).toEqual(['session', 'tab-remote', null])
    expect(last()).toMatchObject({ remoteUsageNotShown: 'own-sign-in' })
    expect(last().accountEmail).toBe(label)
    expect(last().remoteAccountNotShown).toBe(label ? undefined : 'other-account')
    landed = []
    dispatchHelperStatus('tab-remote', frame(8))
    dispatchHelperStatus('tab-remote', frame(9))
    await settle()
    expect(landed).toEqual([])
    // Its own windows stand on the tab, filed under nobody, and every frame says the same of its account.
    expect(last()).toMatchObject({ rateLimitCurrent: 9, rateLimitWeekly: 40, usageBuckets: [], remoteUsageNotShown: 'own-sign-in' })
    expect(last().accountEmail).toBe(label)
  })

  it('a launch on an account not held here, and a folder that reads a third account at the attach: no label of it', async () => {
    setHelperAccount('tab-remote', { account: 'stranger@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    endHelperAccount('tab-remote', true)
    setHelperAccount('tab-remote', { account: 'third@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    expect(last()).toMatchObject({ remoteAccountNotShown: 'other-account' })
    expect(last().accountEmail).toBeUndefined()
  })

  it('a launch on an account not held here keeps its label when the folder still reads it', async () => {
    setHelperAccount('tab-remote', { account: 'stranger@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    endHelperAccount('tab-remote', true)
    setHelperAccount('tab-remote', { account: 'Stranger@Example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    expect(last()).toMatchObject({ accountEmail: 'Stranger@Example.com' })
    expect(last().remoteAccountNotShown).toBeUndefined()
  })

  // The label an attach took away is still what that start read: the next start of the tab is judged against it, and a sign-in
  // inside the session is a change of account.
  const attachedUnnamed = async () => {
    profiles = [{ id: 'profile-work', accountEmail: 'first@example.com' }]
    setHelperAccount('tab-remote', { account: 'first@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    endHelperAccount('tab-remote', true)
    profiles = [{ id: 'profile-work', accountEmail: 'second@example.com' }]
    setHelperAccount('tab-remote', { account: 'second@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    dispatchHelperStatus('tab-remote', frame(8))
    dispatchHelperStatus('tab-remote', frame(9))
    await settle()
  }

  it('attached once more, the folder reading the same: the kept windows are drawn muted as this session\'s, not dropped as another\'s', async () => {
    await attachedUnnamed()
    setHelperAccount('tab-remote', { account: 'second@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    dispatchHelperStatus('tab-remote', frame(9))
    await settle()
    expect(last()).toMatchObject({ rateLimitCurrent: 9, windowsTimeUnknown: true, remoteAccountNotShown: 'other-account' })
  })

  it('a sign-in inside the session to the account the folder reads moves the tab to it, and the windows seen under no label are not filed there', async () => {
    await attachedUnnamed()
    expect(moveHelperAccount('tab-remote', { account: 'second@example.com' }, src(), DID)).toBe('moved')
    await settle()
    expect(last()).toMatchObject({ accountEmail: 'second@example.com' })
    expect(tabLaunchRecord('tab-remote')).toMatchObject({ profileId: 'profile-work' })
    landed = []
    dispatchHelperStatus('tab-remote', frame(9))
    await settle()
    expect(landed.filter((c) => c[0] === 'reading')).toEqual([])
    expect(last().rateLimitCurrent).toBeUndefined()
  })

  it('a launch kept with no address digest (an earlier version) keeps its profile, whatever address the profile has now', async () => {
    profiles = [{ id: 'profile-work', accountEmail: 'second@example.com' }]
    noteTabLaunch('tab-remote', DID, 'profile-work')
    setHelperAccount('tab-remote', { account: 'first@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    landed = []
    dispatchHelperStatus('tab-remote', frame(8))
    dispatchHelperStatus('tab-remote', frame(9))
    await settle()
    expect(landed).toEqual([['reading', 'profile-work', 2]])
  })

  it('a source that names its account (Codex) keeps it at an attach: that account is named, not found by its address', async () => {
    const named = (): RemoteAccountUsage => ({ ...src(), account: 'profile-work' })
    profiles = [{ id: 'profile-work' }]
    setHelperAccount('tab-remote', { account: 'first@example.com' }, named())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    endHelperAccount('tab-remote', true)
    setHelperAccount('tab-remote', { account: 'first@example.com' }, named())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    landed = []
    dispatchHelperStatus('tab-remote', frame(8))
    dispatchHelperStatus('tab-remote', frame(9))
    await settle()
    expect(landed).toEqual([['reading', 'profile-work', 2]])
  })

  it('the tab\'s signals tell the start\'s kind with the machine, and only with one', () => {
    const told: unknown[][] = []
    const deps = { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {}, started: (...a: unknown[]) => { told.push(a) } }
    const base = { appPtyId: 'tab-remote', provider: DEFAULT_PROVIDER_ID, via: claudeRemoteLaunch, launch: { statusKeep: [], hookKeep: [] }, tools: false, log: () => {}, deps }
    new RemoteSignals({ ...base, machineId: DID }).started('launch')
    new RemoteSignals(base).started('attach')
    expect(told).toEqual([['tab-remote', 'launch', DID]])
  })
})

// PARI42 PR 2, D10: what a helper tab draws of its account's limits. The
// tab's own two windows (its last frames' 5-hour and weekly figures, with the
// time they came) and the reading this computer holds of the account are one
// list (usage/reset-agreement.ts windowsDrawn; pinned on its own in
// windows-drawn.test.ts). What is filed is not changed by it: a frame the
// held reading contradicts is refused whole by recordHelperTabUsage
// (account-usage-keeps-readings.test.ts, F1.1) as before.
describe('D10: a helper tab draws its own windows with its account\'s reading', () => {
  const RESET = '2026-11-27T10:00:00.000Z'
  const OTHER_DAY = '2026-11-28T10:00:00.000Z'
  const real = (key: string, label: string, group: string, percent: number, resetsAt = RESET): UsageBucket => ({ key, label, group, percent, resetsAt, severity: 'normal' })
  const READING = (): UsageBucket[] => [real('session:', '5h', 'session', 12), real('weekly_all:', 'Weekly', 'weekly', 40), real('weekly_scoped:Fable', 'Fable', 'weekly', 63)]
  const frame = (five: number, week: number, fiveReset = RESET, weekReset = RESET) => ({ model: 'Opus', rateLimitCurrent: five, rateLimitCurrentResets: fiveReset, rateLimitWeekly: week, rateLimitWeeklyResets: weekReset })
  /** A source that files each frame (so a new window is read again at once), as Claude Code's does. */
  const filing = (): RemoteAccountUsage => ({ ...SOURCE, tabSession: async () => {}, tabReading: async () => {} })
  const drawn = (p: Record<string, unknown>) => (p.usageBuckets as UsageBucket[]).map((b) => `${b.key}=${b.percent}`)

  it('a frame the reading contradicts (another account\'s): its own two are drawn and nothing of the reading, from the frame\'s first delivery and after the re-read; no extra usage of it', async () => {
    answer = async () => usageOk({ buckets: READING(), credits: { currency: 'USD', used: 5, limit: 20, remaining: 15, enabled: true } })
    startLaunched('tab-remote', { account: 'me@example.com' }, filing())
    await settle()
    sent = []
    dispatchHelperStatus('tab-remote', frame(40, 50, OTHER_DAY, OTHER_DAY))
    // The first delivery already draws them: the tab's windows are noted before it.
    expect(drawn(sent[0])).toEqual(['session:=40', 'weekly_all:=50'])
    await settle()
    // The reading came again (a new window asks for it); the last delivery is the one the strip keeps.
    expect(sent.length).toBeGreaterThan(1)
    expect(drawn(last())).toEqual(['session:=40', 'weekly_all:=50'])
    expect(last().rateLimitExtra).toEqual({ ...EXTRA_USAGE_OFF })
    expect(last().remoteUsageNotShown).toBeUndefined()
  })

  it('a frame the reading agrees with: its own two lead (the higher percent of each window), the reading\'s limit by model stays', async () => {
    answer = async () => usageOk({ buckets: READING() })
    startLaunched('tab-remote', { account: 'me@example.com' }, filing())
    await settle()
    dispatchHelperStatus('tab-remote', frame(70, 35))
    await settle()
    expect(drawn(last())).toEqual(['session:=70', 'weekly_all:=40', 'weekly_scoped:Fable=63'])
  })

  it('a figure that stood at 40% gives way to the reading of the same window at 70%, and says the reading\'s time', async () => {
    answer = async () => usageOk({ buckets: [real('session:', '5h', 'session', 70), real('weekly_all:', 'Weekly', 'weekly', 40)], fetchedAt: 777 })
    startLaunched('tab-remote', { account: 'me@example.com' }, filing())
    await settle()
    dispatchHelperStatus('tab-remote', frame(40, 40))
    await settle()
    const out = last().usageBuckets as UsageBucket[]
    expect(out.map((b) => b.percent)).toEqual([70, 40])
    expect(out[0].readingAt).toBe(777)
  })

  it('its own windows keep the time their frame came: a later delivery says so, not the time of the delivery', async () => {
    answer = async () => usageOk({ buckets: READING() })
    startLaunched('tab-remote', { account: 'me@example.com' }, filing())
    await settle()
    dispatchHelperStatus('tab-remote', frame(70, 50))
    await settle()
    expect((last().usageBuckets as UsageBucket[])[0].readingAt).toBe(1_000_000)
    // Three hours on, a frame with no window asks for the reading again (it is due): the tab's windows are three hours old.
    now += 3 * 3_600_000
    dispatchHelperStatus('tab-remote', { model: 'Opus' })
    await settle()
    const out = last().usageBuckets as UsageBucket[]
    expect(out.map((b) => `${b.key}=${b.percent}`)).toEqual(['session:=70', 'weekly_all:=50', 'weekly_scoped:Fable=63'])
    expect(out[0].readingAt).toBe(1_000_000)
  })

  it('an account this computer does not hold: no reading to join, its own two stand beside the note (guard)', async () => {
    startLaunched('tab-remote', { account: 'stranger@example.com' }, filing())
    await settle()
    sent = []
    dispatchHelperStatus('tab-remote', frame(40, 50))
    expect(sent[0]).toMatchObject({ rateLimitCurrent: 40, rateLimitWeekly: 50, usageBuckets: [], remoteUsageNotShown: 'own-sign-in' })
  })

  it('what is filed is as it was: the frame\'s windows, with no time of their own, go to the tab\'s source', async () => {
    const filed: unknown[] = []
    const src: RemoteAccountUsage = { ...SOURCE, tabSession: async () => {}, tabReading: async (_t, _id, buckets) => { filed.push(buckets) } }
    answer = async () => usageOk({ buckets: READING() })
    startLaunched('tab-remote', { account: 'me@example.com' }, src)
    await settle()
    dispatchHelperStatus('tab-remote', frame(70, 50))
    await settle()
    expect(filed).toEqual([[real('session:', '5h', 'session', 70), real('weekly_all:', 'Weekly', 'weekly', 50)]])
  })
})

// PARI42 PR 2, D9: a start's windows are not drawn as current, nor filed,
// until they are known to be new. The holder sends the newest status it kept
// when a start attaches to a session kept for it, and again when a link comes
// back, which may be hours old; every window is held back until the start's
// kind is known (a launch's first status is its own and is released and filed;
// an attach's kept one stays held until a status with other windows comes).
// Two kinds are held back: (a) "not known to be new", drawn muted with no age
// (the mark windowsTimeUnknown, never from a host) and filed nowhere; (b) the
// earlier account's windows replayed at a start on another account, which are
// neither drawn nor filed. A launch lets go of (a) only.
describe('D9: windows held back until they are known to be new', () => {
  const DID = '0123456789abcdef0123456789abcdef'
  const RESET = '2026-11-27T10:00:00.000Z'
  const frame = (five: number, week = 40) => ({ model: 'Opus', rateLimitCurrent: five, rateLimitCurrentResets: RESET, rateLimitWeekly: week, rateLimitWeeklyResets: RESET })
  let landed: unknown[][] = []
  const src = (): RemoteAccountUsage => ({
    ...SOURCE,
    tabSession: async (tab, id) => { landed.push(['session', tab, id]) },
    tabReading: async (_tab, id, buckets) => { landed.push(['reading', id, buckets.map((b) => b.percent)]) },
  })
  const filed = () => landed.filter((c) => c[0] === 'reading')
  const own = (p: Record<string, unknown>) => (p.usageBuckets as UsageBucket[]).filter((b) => b.key === 'session:' || b.key === 'weekly_all:')
  beforeEach(() => { landed = []; _resetTabLaunchAccountsForTest(); answer = async () => usageOk({ buckets: [] as UsageBucket[], status: 'ok' }) })
  afterEach(() => { _resetTabLaunchAccountsForTest() })

  it('an attach: the machine\'s kept status is drawn muted with no age and nothing is filed, again and again, until a status with other windows comes; then it is filed', async () => {
    answer = async () => usageOk({ buckets: [{ key: 'session:', label: '5h', group: 'session', percent: 12, resetsAt: RESET, severity: 'normal' }] })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    landed = []; sent = []
    dispatchHelperStatus('tab-remote', frame(40))
    expect(sent[0].windowsTimeUnknown).toBe(true)
    expect(own(sent[0])).toEqual([expect.objectContaining({ key: 'session:', percent: 40, timeUnknown: true }), expect.objectContaining({ key: 'weekly_all:', percent: 40, timeUnknown: true })])
    expect(own(sent[0]).some((b) => b.readingAt !== undefined)).toBe(false)
    dispatchHelperStatus('tab-remote', frame(40))
    await settle()
    expect(filed()).toEqual([])
    expect(sent.every((s) => s.windowsTimeUnknown === true || s.rateLimitCurrent === undefined)).toBe(true)
    // Another figure: the first to be known new. Filed, drawn with its time.
    sent = []
    dispatchHelperStatus('tab-remote', frame(45))
    expect(sent[0].windowsTimeUnknown).toBeUndefined()
    expect(own(sent[0]).map((b) => [b.percent, b.readingAt])).toEqual([[45, 1_000_000], [40, 1_000_000]])
    await settle()
    expect(filed()).toEqual([['reading', 'profile-work', [45, 40]]])
  })

  it('a launch: its first status is its own, drawn with its time and filed', async () => {
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    landed = []; sent = []
    dispatchHelperStatus('tab-remote', frame(40))
    expect(sent[0].windowsTimeUnknown).toBeUndefined()
    await settle()
    expect(filed()).toEqual([['reading', 'profile-work', [40, 40]]])
  })

  it('an attach on an account this computer does not hold: the kept status stands muted beside the note (its own figures, no bars)', async () => {
    setHelperAccount('tab-remote', { account: 'stranger@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    sent = []
    dispatchHelperStatus('tab-remote', frame(40))
    expect(sent[0]).toMatchObject({ rateLimitCurrent: 40, usageBuckets: [], remoteUsageNotShown: 'own-sign-in', windowsTimeUnknown: true })
    dispatchHelperStatus('tab-remote', frame(41))
    expect(sent[1].windowsTimeUnknown).toBeUndefined()
  })

  it('the kind known only after the status: held until it is told; a launch then releases and files it, an attach keeps it held', async () => {
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    await settle()
    landed = []; sent = []
    dispatchHelperStatus('tab-remote', frame(40))
    expect(sent[0].windowsTimeUnknown).toBe(true)
    await settle()
    expect(filed()).toEqual([])
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    expect(filed()).toEqual([['reading', 'profile-work', [40, 40]]])
    const figures = sent.filter((s) => s.rateLimitCurrent !== undefined)
    expect(figures[figures.length - 1].windowsTimeUnknown).toBeUndefined()
    expect(figures[figures.length - 1].rateLimitCurrent).toBe(40)
    // The same, told an attach: nothing is filed, it stays muted, until other windows.
    landed = []
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    await settle()
    dispatchHelperStatus('tab-remote', frame(50))
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    expect(filed()).toEqual([])
    dispatchHelperStatus('tab-remote', frame(50))
    await settle()
    expect(filed()).toEqual([])
    dispatchHelperStatus('tab-remote', frame(51))
    await settle()
    expect(filed()).toEqual([['reading', 'profile-work', [51, 40]]])
  })

  /** The tab's signals as the app wires them (ipc/remote-machines-handlers.ts: a status goes to dispatchHelperStatus, a link that came back to noteHelperRelinked), and the connections the holder makes: each can send the tab a status with its seq, as the holder does. */
  const wiredTab = () => {
    const keep = ['model', 'rateLimitCurrent', 'rateLimitCurrentResets', 'rateLimitWeekly', 'rateLimitWeeklyResets']
    const deps = { toolsServed: () => false, status: dispatchHelperStatus, event: () => {}, serve: () => false, ended: () => {}, relinked: noteHelperRelinked }
    const signals = new RemoteSignals({ appPtyId: 'tab-remote', provider: DEFAULT_PROVIDER_ID, via: { statusLine: (p: Record<string, unknown>) => p } as never, launch: { statusKeep: keep, hookKeep: [] }, tools: false, log: () => {}, deps })
    return {
      /** A connection of the tab's; the function sends it one status. */
      link: () => {
        const listeners = new Map<string, Array<(...a: unknown[]) => void>>()
        const conn = { on: (n: string, f: (...a: unknown[]) => void) => { listeners.set(n, [...(listeners.get(n) ?? []), f]) }, sendMcp: () => 'sent', closeMcp: () => {} } as never
        signals.connected(conn)
        return (seq: number, payload: Record<string, unknown>) => { for (const f of listeners.get('status') ?? []) f({ seq, payload }) }
      },
    }
  }

  it('a link that came back: the first status on it that the app has not seen was made while the link was down, so it is held (muted, nothing filed) whatever its windows; the next with other windows is filed', async () => {
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    const tab = wiredTab()
    const first = tab.link()
    first(1, frame(40))
    await settle()
    expect(filed()).toEqual([['reading', 'profile-work', [40, 40]]])
    // The link is lost, a status (seq 2, 60%) is made while it is down, and the link comes back
    // hours later: the holder sends that one first. Last night's figure, not this hour's.
    now += 9 * 3_600_000
    const second = tab.link()
    landed = []; sent = []
    second(2, frame(60))
    await settle()
    expect(sent[0].windowsTimeUnknown).toBe(true)
    expect(own(sent[0]).some((b) => b.readingAt !== undefined)).toBe(false)
    expect(filed()).toEqual([])
    second(3, frame(60))
    await settle()
    expect(filed()).toEqual([])
    // A status with other windows is the first known to be new.
    sent = []
    second(4, frame(61))
    await settle()
    expect(sent[0].windowsTimeUnknown).toBeUndefined()
    expect(filed()).toEqual([['reading', 'profile-work', [61, 40]]])
  })

  it('a link that came back: the status the app has already seen is dropped by its seq and nothing is held, so the next status is drawn and filed as it comes', async () => {
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    const tab = wiredTab()
    tab.link()(5, frame(40))
    await settle()
    landed = []; sent = []
    const second = tab.link()
    second(5, frame(40))
    await settle()
    expect(sent).toEqual([])
    expect(filed()).toEqual([])
    second(6, frame(42))
    await settle()
    expect(sent[0].windowsTimeUnknown).toBeUndefined()
    expect(filed()).toEqual([['reading', 'profile-work', [42, 40]]])
  })

  it('an attach with no account read for the tab: its kept status is drawn muted all the same, and the next with other windows is not', async () => {
    // The start's account read was refused (nothing named for the tab): its attach is still told.
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    sent = []
    dispatchHelperStatus('tab-remote', frame(40))
    expect(sent[0]).toMatchObject({ rateLimitCurrent: 40, windowsTimeUnknown: true })
    dispatchHelperStatus('tab-remote', frame(40))
    expect(sent[1].windowsTimeUnknown).toBe(true)
    dispatchHelperStatus('tab-remote', frame(41))
    expect(sent[2].windowsTimeUnknown).toBeUndefined()
    // A launch with no account read has nothing held: its first status is its own.
    endHelperAccount('tab-remote')
    sent = []
    noteHelperStart('tab-remote', 'launch', DID)
    dispatchHelperStatus('tab-remote', frame(40))
    expect(sent[0].windowsTimeUnknown).toBeUndefined()
  })

  it('the earlier account\'s windows, replayed at a start on another account: neither drawn nor filed, whether the kind is known before or after them, and a launch does not let go of them', async () => {
    for (const kindFirst of [true, false]) {
      RESET_USAGE(); landed = []
      setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
      noteHelperStart('tab-remote', 'launch', DID)
      await settle()
      dispatchHelperStatus('tab-remote', frame(30))
      await settle()
      landed = []; sent = []
      setHelperAccount('tab-remote', { account: 'home@example.com' }, src())
      if (kindFirst) noteHelperStart('tab-remote', 'launch', DID)
      await settle()
      sent = []
      dispatchHelperStatus('tab-remote', frame(30))
      if (!kindFirst) noteHelperStart('tab-remote', 'launch', DID)
      await settle()
      const replay = sent.filter((s) => s.rateLimitCurrent !== undefined || s.windowsTimeUnknown !== undefined)
      expect(replay, `kind first: ${kindFirst}`).toEqual([])
      expect(sent.every((s) => !('usageBuckets' in s) || (s.usageBuckets as UsageBucket[]).every((b) => b.key !== 'session:' || b.percent !== 30))).toBe(true)
      expect(filed(), `kind first: ${kindFirst}`).toEqual([])
      dispatchHelperStatus('tab-remote', frame(5))
      await settle()
      expect(filed(), `kind first: ${kindFirst}`).toEqual([['reading', 'profile-home', [5, 40]]])
    }
  })

  it('an attach on another account: once the earlier account\'s windows have passed, the first other windows are the kept status of this start, so held and not filed; a launch\'s are its own', async () => {
    for (const kind of ['attach', 'launch'] as const) {
      RESET_USAGE(); landed = []; _resetTabLaunchAccountsForTest()
      setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
      noteHelperStart('tab-remote', 'attach', DID)
      await settle()
      dispatchHelperStatus('tab-remote', frame(30))
      dispatchHelperStatus('tab-remote', frame(31))
      await settle()
      _resetTabLaunchAccountsForTest()
      landed = []; sent = []
      setHelperAccount('tab-remote', { account: 'home@example.com' }, src())
      noteHelperStart('tab-remote', kind, DID)
      await settle()
      sent = []
      // The earlier account's last windows, replayed: neither drawn nor filed.
      dispatchHelperStatus('tab-remote', frame(31))
      expect(sent.filter((s) => s.rateLimitCurrent !== undefined), kind).toEqual([])
      // Other windows: a launch's own, drawn with their time and filed; an attach's are its kept status, held.
      sent = []
      dispatchHelperStatus('tab-remote', frame(33))
      await settle()
      if (kind === 'attach') {
        expect(sent[0].windowsTimeUnknown, kind).toBe(true)
        expect(filed(), kind).toEqual([])
        dispatchHelperStatus('tab-remote', frame(34))
        await settle()
        expect(filed(), kind).toEqual([['reading', 'profile-home', [34, 40]]])
      } else {
        expect(sent[0].windowsTimeUnknown, kind).toBeUndefined()
        expect(filed(), kind).toEqual([['reading', 'profile-home', [33, 40]]])
      }
    }
  })

  // The recheck's probe R2: a launch on another account, the link drops before its first windows and comes back hours
  // later. The status the holder sends first is the one it kept while the link was down: other windows than the
  // earlier account's, so the replay of the earlier account is over, but not a launch's own.
  it('a launch on another account whose link came back before its first windows: the first other windows are the kept status, so muted and not filed; the next is filed', async () => {
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    dispatchHelperStatus('tab-remote', frame(30))
    await settle()
    _resetTabLaunchAccountsForTest()
    landed = []; sent = []
    setHelperAccount('tab-remote', { account: 'home@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    // The link drops before the launch's first windows, and comes back nine hours later.
    noteHelperRelinked('tab-remote')
    now += 9 * 3_600_000
    sent = []
    dispatchHelperStatus('tab-remote', frame(33))
    await settle()
    expect(sent[0].windowsTimeUnknown, 'muted: its time is not known').toBe(true)
    expect(own(sent[0]).some((b) => b.readingAt !== undefined), 'with no age').toBe(false)
    expect(filed(), 'nothing filed').toEqual([])
    dispatchHelperStatus('tab-remote', frame(33))
    await settle()
    expect(filed(), 'the same windows again: still held').toEqual([])
    sent = []
    dispatchHelperStatus('tab-remote', frame(34))
    await settle()
    expect(sent[0].windowsTimeUnknown).toBeUndefined()
    expect(filed()).toEqual([['reading', 'profile-home', [34, 40]]])
  })

  // The recheck's probe N1, the case beside R2: the status that follows a link's return is the replay of the earlier
  // account's windows, consumed as the earlier account's. That uses the link's mark up: the new account's first status
  // after it is the launch's own, drawn with its time and filed, as it is when no link had come back.
  for (const relink of [false, true]) {
    it(`a launch on another account, ${relink ? 'a link that came back whose replay is' : 'no link that came back, the replay is'} the earlier account's windows: the new account's first status is drawn with its time and filed`, async () => {
      setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
      noteHelperStart('tab-remote', 'launch', DID)
      await settle()
      dispatchHelperStatus('tab-remote', frame(30))
      await settle()
      _resetTabLaunchAccountsForTest()
      landed = []; sent = []
      setHelperAccount('tab-remote', { account: 'home@example.com' }, src())
      noteHelperStart('tab-remote', 'launch', DID)
      await settle()
      if (relink) noteHelperRelinked('tab-remote')
      // The status the holder kept: the earlier account's last windows, neither drawn nor filed.
      sent = []
      dispatchHelperStatus('tab-remote', frame(30))
      await settle()
      expect(sent.filter((s) => s.rateLimitCurrent !== undefined), 'the replay is not drawn').toEqual([])
      expect(filed(), 'the replay is not filed').toEqual([])
      // The new account's own first status.
      now += 5_000
      sent = []
      dispatchHelperStatus('tab-remote', frame(33))
      await settle()
      expect(sent[0].windowsTimeUnknown, 'drawn with its time').toBeUndefined()
      expect(own(sent[0]).every((b) => b.readingAt !== undefined), 'each window with its time').toBe(true)
      expect(filed(), 'filed under the new account').toEqual([['reading', 'profile-home', [33, 40]]])
    })
  }

  it('windows held back do not stop the account\'s reading being read again once it is due: a working attach whose two percents stand still keeps up with this computer\'s newer reading', async () => {
    answer = async () => usageOk({ buckets: [{ key: 'session:', label: '5h', group: 'session', percent: 12, resetsAt: RESET, severity: 'normal' }] })
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'attach', DID)
    await settle()
    dispatchHelperStatus('tab-remote', frame(40))
    await settle()
    const before = reads.length
    // Ten minutes on, the same two percents repeat: still held, and the reading is due.
    now += 10 * 60_000
    sent = []
    dispatchHelperStatus('tab-remote', frame(40))
    await settle()
    expect(sent[0].windowsTimeUnknown).toBe(true)
    expect(reads.length).toBeGreaterThan(before)
    // Nothing of it is filed: reading this computer's own figure files nothing.
    expect(filed()).toEqual([])
  })

  it('main\'s mark is main\'s alone: a host line that carries it has it dropped', async () => {
    setHelperAccount('tab-remote', { account: 'me@example.com' }, src())
    noteHelperStart('tab-remote', 'launch', DID)
    await settle()
    sent = []
    dispatchHelperStatus('tab-remote', { ...frame(40), windowsTimeUnknown: true })
    expect(sent[0].windowsTimeUnknown).toBeUndefined()
    deliverStatusPost(JSON.stringify({ sessionId: 'ssh-tab', model: 'Opus', windowsTimeUnknown: true }))
    expect(last()).toEqual({ sessionId: 'ssh-tab', model: 'Opus' })
  })

  it('the tab\'s signals tell a link that came back only with its first new status, and never for the first link', () => {
    const told: string[] = []
    const statuses: string[] = []
    const listeners: Array<Map<string, Array<(...a: unknown[]) => void>>> = []
    const connection = () => {
      const map = new Map<string, Array<(...a: unknown[]) => void>>()
      listeners.push(map)
      return { on: (n: string, f: (...a: unknown[]) => void) => { map.set(n, [...(map.get(n) ?? []), f]) }, sendMcp: () => 'sent', closeMcp: () => {} } as never
    }
    const send = (link: number, seq: number) => { for (const f of listeners[link].get('status') ?? []) f({ seq, payload: { model: 'Opus' } }) }
    const deps = { toolsServed: () => false, status: (_id: string, line: unknown) => { statuses.push(`${told.length}:${(line as { model: string }).model}`) }, event: () => {}, serve: () => false, ended: () => {}, relinked: (id: string) => { told.push(id) } }
    const signals = new RemoteSignals({ appPtyId: 'tab-remote', provider: DEFAULT_PROVIDER_ID, via: { statusLine: (p: Record<string, unknown>) => p } as never, launch: { statusKeep: ['model'], hookKeep: [] }, tools: false, log: () => {}, deps })
    signals.connected(connection())
    send(0, 1)
    send(0, 2)
    expect(told).toEqual([])
    // A link that came back: its first status is the one the holder kept. Seq 2 was seen: dropped, nothing told.
    signals.connected(connection())
    send(1, 2)
    expect(told).toEqual([])
    send(1, 3)
    expect(told).toEqual([])
    // A link whose kept status was made while the link was down: told once, before that status is passed on, and not for the next.
    signals.connected(connection())
    send(2, 4)
    send(2, 5)
    expect(told).toEqual(['tab-remote'])
    expect(statuses.slice(-2)).toEqual(['1:Opus', '1:Opus'])
  })
})

// 2.1.3-beta.44: a tab whose session runs on a setup token keeps the account this computer chose for it.
describe('a session on a setup token', () => {
  const DID = 'fedcba9876543210fedcba9876543210'
  const usage: RemoteAccountUsage = { profiles: async () => [{ id: 'profile-core', accountEmail: 'me@example.com' }], usage: async () => null }

  it('its launch is recorded as one, and a sign-in the machine reports never moves it', async () => {
    setHelperAccount('tab-token', { account: 'me@example.com', token: true }, usage)
    noteHelperStart('tab-token', 'launch', DID)
    await vi.waitFor(() => expect(tabLaunchRecord('tab-token')).toMatchObject({ machineId: DID, profileId: 'profile-core', token: true }))
    expect(moveHelperAccount('tab-token', { account: 'other@example.com' }, usage, DID)).toBe('same')
    expect(tabLaunchRecord('tab-token')).toMatchObject({ profileId: 'profile-core', token: true })
    endHelperAccount('tab-token')
  })

  it('tells the window the session is on a token, at its launch and again at an attach, from the launch record', async () => {
    const told = async (): Promise<unknown> => { await settle(); return [...sent].reverse().find((d) => d.sessionId === 'tab-told' && d.remoteTokenSignIn !== undefined)?.remoteTokenSignIn }
    setHelperAccount('tab-told', { account: 'me@example.com', token: true }, usage, 'folder')
    noteHelperStart('tab-told', 'launch', DID)
    expect(await told()).toBe(true)
    await vi.waitFor(() => expect(tabLaunchRecord('tab-told')).toMatchObject({ token: true }))
    // The app starts again and attaches: the read names nothing of a token, the record of the launch does.
    endHelperAccount('tab-told', { runsOn: true })
    sent = []
    setHelperAccount('tab-told', { account: 'me@example.com' }, usage)
    noteHelperStart('tab-told', 'attach', DID)
    expect(await told()).toBe(true)
    endHelperAccount('tab-told')
  })

  it('an attach to a session launched without a token is not on one, whatever this start\'s read says: the record of the launch', async () => {
    const told = async (): Promise<unknown> => { await settle(); return [...sent].reverse().find((d) => d.sessionId === 'tab-later' && d.remoteTokenSignIn !== undefined)?.remoteTokenSignIn }
    setHelperAccount('tab-later', { account: 'me@example.com' }, usage)
    noteHelperStart('tab-later', 'launch', DID)
    await vi.waitFor(() => expect(tabLaunchRecord('tab-later')).toBeDefined())
    endHelperAccount('tab-later', { runsOn: true })
    // A token was ticked for the machine since: the session there was not launched with it.
    sent = []
    setHelperAccount('tab-later', { account: 'me@example.com', token: true }, usage)
    noteHelperStart('tab-later', 'attach', DID)
    expect(await told()).toBe(false)
    expect(moveHelperAccount('tab-later', { account: 'other@example.com' }, usage, DID)).toBe('moved')
    endHelperAccount('tab-later')
  })

  it('how the machine\'s own program is signed in says nothing of a tab on a token', async () => {
    setHelperAccount('tab-key', { account: 'me@example.com', token: true }, usage)
    noteHelperStart('tab-key', 'launch', DID)
    await vi.waitFor(() => expect(tabLaunchRecord('tab-key')).toBeDefined())
    sent = []
    noteHelperSignInMethod('tab-key', 'apiKey')
    await settle()
    expect(sent.filter((d) => d.sessionId === 'tab-key' && d.remoteSignInMethod !== undefined)).toEqual([])
    endHelperAccount('tab-key')
  })

  it('a launch on the machine\'s own sign-in is recorded without it, and still moves', async () => {
    setHelperAccount('tab-plain', { account: 'me@example.com' }, usage)
    noteHelperStart('tab-plain', 'launch', DID)
    await vi.waitFor(() => expect(tabLaunchRecord('tab-plain')).toBeDefined())
    expect(tabLaunchRecord('tab-plain')).not.toHaveProperty('token')
    expect(moveHelperAccount('tab-plain', { account: 'other@example.com' }, usage, DID)).toBe('moved')
    endHelperAccount('tab-plain')
  })
})
