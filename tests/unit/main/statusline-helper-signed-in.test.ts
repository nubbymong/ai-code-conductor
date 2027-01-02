/**
 * 2.1.3-beta.42 (PARI42 PR 5, D8): a tab on a machine that signs in as another account inside its session.
 *
 * The tab's account was read at its start and kept as its launch's (remote-helper/tab-launch-account.ts), so that a later attach
 * files its figures under the account the session runs on. A /login in the session changes the account the session runs on:
 * its hook events carry the sign-in notice, watchingSignIn (remote-helper/sign-in-notice.ts) reads the machine once, and
 * moveHelperAccount (session-signals/helper-status.ts) hands the tab the new account AND rewrites the launch's record, so that:
 *  - the tab's label and its figures' account are the new account's from then on;
 *  - the earlier account's last windows are neither drawn nor filed under the new one;
 *  - THE ONE THAT MATTERS: launched on account A, signed in as B in the session, the app starts again and the tab attaches: its
 *    label is B and nothing is filed under A. The same when this computer does not hold B (the record says none, and nothing is
 *    filed), and when the read failed (the tab and the record as they were, filing on agreement only);
 *  - a tab that did not sign in, and a second account's tab on the same machine, are as they were.
 *
 * PURE: electron and the fan-out's neighbours are mocked, as in statusline-helper-account.test.ts; the machine read is a stand-in;
 * the tab's signals are the real wrapper over the real account state.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import type { AccountUsage, UsageBucket } from '../../../src/shared/usage-types'
import type { RemoteAccountUsage } from '../../../src/main/providers/types'
import type { HostAccountSignIn, HostMachineAccounts, HostSignInFacts, HostSignInState } from '../../../src/shared/host-accounts'
import type { HookEventFrame } from '../../../src/main/session-helper/protocol'

const h = vi.hoisted(() => ({
  dir: (() => {
    const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path')
    return fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-helper-signed-in-')) as string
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
vi.mock('../../../src/main/account-profiles', () => ({ listProfiles: () => [] }))
vi.mock('../../../src/main/usage/account-usage', () => ({
  fetchAccountUsage: () => { throw new Error('a helper tab never starts a usage check') },
  accountUsageNow: async () => null,
  noteHelperTabSession: () => {},
  recordHelperTabUsage: () => {},
  noteHelperTabStatus: () => {},
}))

const { dispatchHelperStatus, setHelperAccount, noteHelperStart, moveHelperAccount, _resetHelperUsageForTest } = await import('../../../src/main/session-signals/helper-status')
const { startStatuslineWatcher } = await import('../../../src/main/session-signals/status-file')
const { setStatuslineUsageSink } = await import('../../../src/main/session-signals/status')
const { _resetTabLaunchAccountsForTest, filesOnAgreement, tabLaunchRecord } = await import('../../../src/main/remote-helper/tab-launch-account')
const { watchingSignIn, _resetSignInReadsForTest } = await import('../../../src/main/remote-helper/sign-in-notice')
const { claudeRemoteLaunch } = await import('../../../src/main/providers/claude/remote-launch')

const DID = '0123456789abcdef0123456789abcdef'
const WORK = 'acct-00000000000000a1'
const RESET = '2026-11-27T10:00:00.000Z'
const NOTICE: HookEventFrame = { seq: 1, kind: 'Notification', payload: { hook_event_name: 'Notification', notification_type: 'auth_success' } }
const frame = (five: number, week = 40) => ({ model: 'Opus', rateLimitCurrent: five, rateLimitCurrentResets: RESET, rateLimitWeekly: week, rateLimitWeeklyResets: RESET })
const bucket = (key: string, percent: number): UsageBucket => ({ key, label: key, group: key.startsWith('session') ? 'session' : 'weekly', percent, resetsAt: RESET, severity: 'normal' })
const usageOk = (profileId: string, email: string): AccountUsage => ({ profileId, email, name: profileId, isPrimary: false, active: true, status: 'ok', buckets: [bucket('session:', 12), bucket('weekly_all:', 40)], fetchedAt: 1 })
const facts = (identity: string | null): HostSignInFacts => ({ identity, plan: 'max', tier: null, expiresAt: 1, credentials: true })
const entry = (profileId: string, state: HostSignInState, identity: string | null): HostAccountSignIn => ({ profileId, state, facts: state === 'not-signed-in' ? null : facts(identity), folder: true })

let sent: Array<Record<string, unknown>> = []
const fakeWin = { isDestroyed: () => false, webContents: { send: (_ch: string, payload: Record<string, unknown>) => { sent.push(payload) } } }
let stopWatcher: (() => void) | null = null
let now = 1_000_000
let landed: unknown[][] = []
let machine: () => Promise<HostMachineAccounts>

/** The two accounts this computer holds: Work (the launch's) and Home. Any other address is not held. */
const SOURCE: RemoteAccountUsage = {
  profiles: async () => [{ id: 'profile-work', accountEmail: 'work@example.com' }, { id: 'profile-home', accountEmail: 'home@example.com' }],
  usage: async (id) => usageOk(id, id === 'profile-home' ? 'home@example.com' : 'work@example.com'),
  tabSession: async (tab, id) => { landed.push(['session', tab, id]) },
  tabReading: async (_tab, id, buckets) => { landed.push(['reading', id, buckets.map((b) => b.percent)]) },
}
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)) }
const last = (): Record<string, unknown> => sent[sent.length - 1]
const readings = () => landed.filter((c) => c[0] === 'reading')

/** The tab's signals as the app wires them for a tab on a machine: the real wrapper, over the real account state. */
const signalsOf = (profileId: string | undefined = WORK) => watchingSignIn(
  { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {}, moved: (tab, read, usage, machineId) => moveHelperAccount(tab, read as { account: string }, usage, machineId) },
  claudeRemoteLaunch,
  { machine: { did: DID } as never, accounts: {} as never, profileId, usage: () => SOURCE },
  { read: () => machine(), now: () => now, log: () => {} },
)

/** The tab launched on Work, as its start read it, and its first windows. */
const launchedOnWork = async () => {
  setHelperAccount('tab-1', { account: 'work@example.com' }, SOURCE)
  noteHelperStart('tab-1', 'launch', DID)
  await settle()
  dispatchHelperStatus('tab-1', frame(10))
  await settle()
}

beforeEach(() => {
  sent = []; landed = []; now = 1_000_000
  machine = async () => ({ did: DID, readAt: 1, ok: true, own: null, others: [], accounts: [entry(WORK, 'someone-else', 'home@example.com')] })
  _resetHelperUsageForTest({ now: () => now })
  _resetTabLaunchAccountsForTest()
  _resetSignInReadsForTest()
  stopWatcher = startStatuslineWatcher(() => fakeWin as never)
  setStatuslineUsageSink(() => {})
})
afterEach(() => { stopWatcher?.(); stopWatcher = null; _resetHelperUsageForTest(); _resetTabLaunchAccountsForTest() })
afterAll(() => { try { require('node:fs').rmSync(h.dir, { recursive: true, force: true }) } catch { /* best effort */ } })

describe('a sign-in in the session moves the tab to the account the machine now names', () => {
  it('the label is the new account\'s at once, its record is rewritten, and its figures are the new account\'s', async () => {
    await launchedOnWork()
    expect(tabLaunchRecord('tab-1')).toMatchObject({ machineId: DID, profileId: 'profile-work' })
    signalsOf().event('tab-1', NOTICE)
    await settle()
    expect(last()).toMatchObject({ sessionId: 'tab-1', accountEmail: 'home@example.com' })
    expect(tabLaunchRecord('tab-1')).toMatchObject({ machineId: DID, profileId: 'profile-home' })
    landed = []
    dispatchHelperStatus('tab-1', frame(20))
    await settle()
    expect(readings()).toEqual([['reading', 'profile-home', [20, 40]]])
  })

  it('the earlier account\'s windows are neither drawn nor filed under the new one', async () => {
    await launchedOnWork()
    signalsOf().event('tab-1', NOTICE)
    await settle()
    landed = []; sent = []
    // The status the CLI last sent is still Work's: the same windows as before the sign-in.
    dispatchHelperStatus('tab-1', frame(10))
    await settle()
    expect(readings()).toEqual([])
    expect(sent.some((p) => p.rateLimitCurrent !== undefined)).toBe(false)
    // Others are the new account's, and are filed under it.
    dispatchHelperStatus('tab-1', frame(25))
    await settle()
    expect(readings()).toEqual([['reading', 'profile-home', [25, 40]]])
  })

  it('a tab that the notice is not of does not move: its account, its record and its figures are as they were', async () => {
    await launchedOnWork()
    setHelperAccount('tab-2', { account: 'work@example.com' }, SOURCE)
    noteHelperStart('tab-2', 'launch', DID)
    await settle()
    signalsOf().event('tab-1', NOTICE)
    await settle()
    expect(tabLaunchRecord('tab-2')).toMatchObject({ profileId: 'profile-work' })
    landed = []
    dispatchHelperStatus('tab-2', frame(33))
    await settle()
    expect(readings()).toEqual([['reading', 'profile-work', [33, 40]]])
  })

  it('a sign-in as the account the tab is on moves nothing: its record and its filing are as they were', async () => {
    await launchedOnWork()
    machine = async () => ({ did: DID, readAt: 1, ok: true, own: null, others: [], accounts: [entry(WORK, 'signed-in-here', 'work@example.com')] })
    signalsOf().event('tab-1', NOTICE)
    await settle()
    expect(tabLaunchRecord('tab-1')).toMatchObject({ profileId: 'profile-work' })
    expect(filesOnAgreement('tab-1')).toBe(false)
    landed = []
    dispatchHelperStatus('tab-1', frame(26))
    await settle()
    expect(readings()).toEqual([['reading', 'profile-work', [26, 40]]])
  })
})

describe('THE ONE THAT MATTERS: launched on A, signed in as B in the session, the app starts again and the tab attaches', () => {
  /** The next run of the app: the tab's start reads the account its CLI names now and attaches to the kept session. */
  const attachesAs = async (email: string) => {
    _resetHelperUsageForTest({ now: () => now })
    landed = []; sent = []
    setHelperAccount('tab-1', { account: email }, SOURCE)
    noteHelperStart('tab-1', 'attach', DID)
    await settle()
  }

  it('its label is B and nothing is filed under A', async () => {
    await launchedOnWork()
    signalsOf().event('tab-1', NOTICE)
    await settle()
    await attachesAs('home@example.com')
    expect(last()).toMatchObject({ sessionId: 'tab-1', accountEmail: 'home@example.com' })
    expect(landed.filter((c) => c[0] === 'session' && c[2] === 'profile-work')).toEqual([])
    // The kept status is held back; the next, other windows, is filed: under B.
    dispatchHelperStatus('tab-1', frame(8))
    dispatchHelperStatus('tab-1', frame(9))
    await settle()
    expect(readings().map((c) => c[1])).toEqual(['profile-home'])
    expect(readings().some((c) => c[1] === 'profile-work')).toBe(false)
  })

  it('without the notice (the control), the same attach is on A: its label and its figures are A\'s', async () => {
    await launchedOnWork()
    await attachesAs('home@example.com')
    expect(last()).toMatchObject({ accountEmail: 'work@example.com' })
    dispatchHelperStatus('tab-1', frame(8))
    dispatchHelperStatus('tab-1', frame(9))
    await settle()
    expect(readings().map((c) => c[1])).toEqual(['profile-work'])
  })

  it('a B this computer does not hold: the record says none, nothing is filed, and the label is B\'s', async () => {
    await launchedOnWork()
    machine = async () => ({ did: DID, readAt: 1, ok: true, own: null, others: [], accounts: [entry(WORK, 'someone-else', 'stranger@example.com')] })
    signalsOf().event('tab-1', NOTICE)
    await settle()
    expect(tabLaunchRecord('tab-1')).toMatchObject({ machineId: DID, profileId: null })
    await attachesAs('stranger@example.com')
    expect(last()).toMatchObject({ accountEmail: 'stranger@example.com', remoteUsageNotShown: 'own-sign-in' })
    dispatchHelperStatus('tab-1', frame(8))
    dispatchHelperStatus('tab-1', frame(9))
    await settle()
    expect(readings()).toEqual([])
    expect(landed.filter((c) => c[0] === 'session' && c[2] === 'profile-work')).toEqual([])
  })

  it('a read that fails: the tab and the record are as they were, and the tab files on agreement only', async () => {
    await launchedOnWork()
    machine = async () => { throw new Error('ssh failed') }
    signalsOf().event('tab-1', NOTICE)
    await settle()
    expect(tabLaunchRecord('tab-1')).toMatchObject({ machineId: DID, profileId: 'profile-work' })
    expect(last()).toMatchObject({ accountEmail: 'work@example.com' })
    expect(filesOnAgreement('tab-1')).toBe(true)
  })
})

// A config's account usually runs on the machine's own sign-in there (the account reads machine-own, its own folder holds none), so
// a /login in that session changes the machine's own sign-in and leaves the account's folder empty: the machine's own sign-in is who
// the tab is now.
describe('THE ONE THAT MATTERS, for an account tab that runs on the machine\'s own sign-in', () => {
  const ownRead = (own: string, state: HostSignInState = 'not-signed-in', ofAccount: string | null = null) => async (): Promise<HostMachineAccounts> => ({
    did: DID, readAt: 1, ok: true, own: facts(own), others: [], accounts: [entry(WORK, state, ofAccount)],
  })
  const attachesAs = async (email: string) => {
    _resetHelperUsageForTest({ now: () => now })
    landed = []; sent = []
    setHelperAccount('tab-1', { account: email }, SOURCE)
    noteHelperStart('tab-1', 'attach', DID)
    await settle()
  }

  it('/login as B: the label is B, the record names B, and the app starting again attaches on B, with nothing filed under A', async () => {
    await launchedOnWork()
    machine = ownRead('home@example.com')
    signalsOf().event('tab-1', NOTICE)
    await settle()
    expect(last()).toMatchObject({ sessionId: 'tab-1', accountEmail: 'home@example.com' })
    expect(tabLaunchRecord('tab-1')).toMatchObject({ machineId: DID, profileId: 'profile-home' })
    await attachesAs('home@example.com')
    expect(last()).toMatchObject({ accountEmail: 'home@example.com' })
    dispatchHelperStatus('tab-1', frame(8))
    dispatchHelperStatus('tab-1', frame(9))
    await settle()
    expect(readings().map((c) => c[1])).toEqual(['profile-home'])
    expect(landed.filter((c) => c[0] === 'session' && c[2] === 'profile-work')).toEqual([])
  })

  it('/login as A again: it is the account the tab is on, so nothing moves and the filing is as it was', async () => {
    await launchedOnWork()
    machine = ownRead('work@example.com', 'machine-own', 'work@example.com')
    signalsOf().event('tab-1', NOTICE)
    await settle()
    expect(tabLaunchRecord('tab-1')).toMatchObject({ profileId: 'profile-work' })
    expect(filesOnAgreement('tab-1')).toBe(false)
    landed = []
    dispatchHelperStatus('tab-1', frame(26))
    await settle()
    expect(readings()).toEqual([['reading', 'profile-work', [26, 40]]])
  })

  it('/login as a B this computer does not hold: the record says none, and nothing is filed', async () => {
    await launchedOnWork()
    machine = ownRead('stranger@example.com')
    signalsOf().event('tab-1', NOTICE)
    await settle()
    expect(tabLaunchRecord('tab-1')).toMatchObject({ machineId: DID, profileId: null })
    await attachesAs('stranger@example.com')
    dispatchHelperStatus('tab-1', frame(8))
    dispatchHelperStatus('tab-1', frame(9))
    await settle()
    expect(readings()).toEqual([])
  })
})
