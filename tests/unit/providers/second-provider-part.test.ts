/**
 * S2.7 (review round 1, MINOR): the second provider's package on its own, with a fake core: its run part and its tab
 * facts, read and written only through its lifecycle object's members and its own exports, the session directory's
 * doors real. The spawnPty-driven tests (tests/unit/sessions/provider-part-run.test.ts, provider-facts-pins.test.ts)
 * hold what the part answers by the tab's id at each moment; this file holds what the package does with it.
 *
 * Names no provider by its word (the WP1 gate): the second provider is the one PROVIDER_IDS lists after the default,
 * its package's folder is its id, and the names its exports spell with its word are built from it.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as os from 'os'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../src/shared/providers'
import * as dir from '../../../src/main/sessions/session-directory'
import type { LifecycleCore, ProviderLifecycle } from '../../../src/main/providers/types'

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), on: () => {}, quit: () => {} },
  nativeTheme: { shouldUseDarkColors: false },
  BrowserWindow: class {},
}))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ registerClaudeReviewSession: () => {} }))
// [host] The real logger keeps its log inside the test's own folder (tests/helpers/test-data-dir.ts).
await vi.hoisted(async () => (await import('../../helpers/test-data-dir')).useTestDataDirectory())

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
type Pkg = Record<string, unknown>
const pkg = (await import(`../../../src/main/providers/${SECOND}/lifecycle`)) as Pkg
const lifecycle = pkg[`${SECOND.toUpperCase()}_LIFECYCLE`] as Required<ProviderLifecycle>
type Fn = (...a: any[]) => any
const fn = (name: string): Fn => pkg[name] as Fn

const calls: string[] = []
/** The core the package is handed: the session directory's doors, and the core's own records as fakes. */
const core = {
  partOf: dir.partOf, spawnPartOf: dir.spawnPartOf, partsOf: dir.partsOf, tabPartsOf: dir.tabPartsOf, isCurrentProcess: dir.isCurrentProcess,
  tabFact: dir.tabFact, setTabFact: dir.setTabFact, dropTabFact: dir.dropTabFact, tabFacts: dir.tabFacts,
  currentAgent: (sid: string) => dir.currentRun(sid)?.agent ?? null,
  ptySessions: new Map(), notIndexedSessions: new Map(), claudeTranscripts: new Map(),
  noteGatewayToken: (sid: string, through: boolean) => { calls.push(`noteGatewayToken ${sid} ${through}`) },
  dropGatewayToken: (sid: string) => { calls.push(`dropGatewayToken ${sid}`) },
  dropConversationDoubt: (uuid: string) => { calls.push(`dropConversationDoubt ${uuid}`) },
  conversationUncertain: () => false,
  endSessionNotIndexed: () => {},
} as unknown as LifecycleCore

let n = 0
const fresh = (): string => `pkg-part-${++n}`
const proc = (pid: number) => ({ pid }) as never
const adopt = (sid: string, p = proc(++n)) => dir.adoptRun(sid, { ptyProcess: p, window: {} as never, agent: SECOND, appStartedCli: true })
const lease = (tag: string) => ({ accountId: `acct-${tag}`, release: vi.fn() })
const source = () => ({ stop: vi.fn(), recheckShared: vi.fn(), noteExactRollout: vi.fn(() => ({ id: 'x' })), refuteInferredClaim: vi.fn(() => false) })
/** The reached part, as only this package reads it. */
const own = (sid: string) => dir.partOf(sid)?.part as Record<string, any> | undefined
const ID = '019dd000-0001-7000-8000-00000000000a'

beforeEach(() => { calls.length = 0 })

describe('the run part: made on the spawn, the run\'s from its adoption', () => {
  it('a lease held by the spawn\'s part is the run\'s; the kill takes it once; the session\'s end releases what is left once', () => {
    const sid = fresh()
    const first = lease('a')
    lifecycle.holdLease(sid, first as never, core)
    expect(dir.partOf(sid)?.id, 'the spawn\'s part, of this provider').toBe(SECOND)
    const run = adopt(sid)
    expect(lifecycle.partLease(run.provider!.part)).toBe(first)
    expect(lifecycle.takePartLease(run.provider!.part), 'the kill takes it').toBe(first)
    expect(lifecycle.takePartLease(run.provider!.part), 'once').toBeUndefined()
    const second = lease('b')
    lifecycle.holdLease(sid, second as never, core)
    lifecycle.unbind(sid, core)
    lifecycle.unbind(sid, core)
    expect(second.release).toHaveBeenCalledTimes(1)
    expect(first.release, 'the kill\'s lease is its process\'s end\'s to release').not.toHaveBeenCalled()
    dir.dropRun(sid, 'ended')
  })

  it('a spawn whose part is another provider\'s: nothing of this provider is held in it', () => {
    const sid = fresh()
    dir.spawnPartOf(sid, DEFAULT_PROVIDER_ID, () => ({}))
    const l = lease('c')
    lifecycle.holdLease(sid, l as never, core)
    lifecycle.holdHooks(sid, { hookFile: '/h/hook.json', dispose: vi.fn() }, core)
    expect(dir.partsOf(SECOND).some(([id]) => id === sid)).toBe(false)
    expect(lifecycle.factsForTest(sid, core).launchLeases).toBe(false)
    dir.dropSpawnClaims(sid)
  })
})

describe('the hooks the part holds', () => {
  it('held with the part and the launch hooked; the hook path marks the part; forgotten once, the file disposed once', () => {
    const sid = fresh()
    const file = { hookFile: '/h/hook.json', dispose: vi.fn() }
    lifecycle.holdHooks(sid, file, core)
    fn('noteResumedById')(sid, ID.toUpperCase(), core)
    const run = adopt(sid)
    own(sid)!.telemetry = source()
    expect(lifecycle.hookTranscript(sid, '/r/rollout.jsonl', core), 'the session is this provider\'s').toBe(true)
    const facts = lifecycle.factsForTest(sid, core)
    expect([facts.hookFiles, facts.hookedLaunches, facts.hooksHeard, facts.lastHookRollout, facts.resumedById]).toEqual([true, true, true, true, true])
    expect(lifecycle.describe(sid, core).hookFolder).toBe('/h')
    fn('forgetHooks')(sid, core)
    fn('forgetHooks')(sid, core)
    expect(file.dispose).toHaveBeenCalledTimes(1)
    const after = lifecycle.factsForTest(sid, core)
    expect([after.hookFiles, after.hookedLaunches, after.hooksHeard, after.lastHookRollout, after.resumedById, after.refusedHookLogged]).toEqual([false, false, false, false, false, false])
    expect(run.provider!.part, 'the part stays the run\'s').toBe(own(sid))
    dir.dropRun(sid, 'ended')
  })

  it('a session that is not this provider\'s, by its run or its token mark: the hook path does not take it', () => {
    expect(lifecycle.hookTranscript(fresh(), '/r/rollout.jsonl', core)).toBe(false)
  })
})

describe('the gateway token mark', () => {
  it('set by a token its own launch minted, replaced by another provider\'s launch\'s, gone with the token; no run or record', () => {
    const sid = fresh()
    lifecycle.gatewayTokenMinted(sid, SECOND)
    expect(lifecycle.holdsGatewayToken(sid)).toBe(true)
    expect(dir.session(sid), 'a mark of a session served while its tab is not shown: no record').toBeUndefined()
    lifecycle.gatewayTokenMinted(sid, DEFAULT_PROVIDER_ID)
    expect(lifecycle.holdsGatewayToken(sid)).toBe(false)
    lifecycle.gatewayTokenMinted(sid, SECOND)
    lifecycle.gatewayTokenDropped(sid)
    expect(lifecycle.holdsGatewayToken(sid)).toBe(false)
  })
})

describe('the Ask mark and a failed launch\'s unwind', () => {
  it('the Ask mark is the reached part\'s, dropped by the teardown', () => {
    const sid = fresh()
    fn('markAsk')(sid, true, core)
    expect(lifecycle.isAsk(sid, core)).toBe(true)
    lifecycle.dropAsk(sid, core)
    expect(lifecycle.isAsk(sid, core)).toBe(false)
    dir.dropSpawnClaims(sid)
  })

  it('its Ask mark and its own lease go from its part; its telemetry stops once and the sessions beside it re-check', () => {
    const beside = fresh()
    fn('markAsk')(beside, false, core)
    adopt(beside)
    const besideSource = source()
    own(beside)!.telemetry = besideSource
    const sid = fresh()
    const l = lease('d')
    lifecycle.holdLease(sid, l as never, core)
    fn('markAsk')(sid, true, core)
    const tel = source()
    own(sid)!.telemetry = tel
    fn('unwindFailedLaunch')(sid, lease('other') as never, core)
    expect(lifecycle.partLease(own(sid)!), 'another lease is not its own: left').toBe(l)
    fn('unwindFailedLaunch')(sid, l as never, core)
    expect(lifecycle.partLease(own(sid)!)).toBeUndefined()
    expect(lifecycle.isAsk(sid, core)).toBe(false)
    expect(tel.stop).toHaveBeenCalledTimes(1)
    expect(besideSource.recheckShared).toHaveBeenCalledTimes(1)
    expect(l.release, 'the lease itself is the launch\'s to let go').not.toHaveBeenCalled()
    dir.dropSpawnClaims(sid)
    dir.dropRun(beside, 'ended')
  })
})

describe('the teardown\'s second part', () => {
  it('the folders go now; the telemetry stops at its place; a hook file kept for an update is let go of, not disposed', () => {
    const sid = fresh()
    const file = { hookFile: '/h/hook.json', dispose: vi.fn() }
    lifecycle.holdHooks(sid, file, core)
    adopt(sid)
    own(sid)!.folders = ['/proj']
    const tel = source()
    own(sid)!.telemetry = tel
    const stop = lifecycle.unbindTelemetry(sid, true, core)
    expect(own(sid)!.folders).toBeUndefined()
    expect(own(sid)!.hookFile, 'kept for the update: let go of here').toBeUndefined()
    expect(tel.stop, 'not before its place').not.toHaveBeenCalled()
    stop!()
    expect(tel.stop).toHaveBeenCalledWith({ keepPickFolder: true })
    fn('forgetHooks')(sid, core)
    expect(file.dispose, 'a file kept for an update is never disposed by the teardown').not.toHaveBeenCalled()
    expect(lifecycle.unbindTelemetry(fresh(), false, core), 'nothing reached: nothing to stop').toBeNull()
    dir.dropRun(sid, 'ended')
  })
})

describe('the tab facts', () => {
  it('the kept conversation and the context rollout: kept with no run, read whole, each let go of on its own', () => {
    const sid = fresh()
    fn('keepConversation')(sid, { uuid: ID, cwd: '/proj' }, 'acct-e', { inferred: true }, core)
    expect(lifecycle.keptConversation(sid, core)).toEqual({ uuid: ID, cwd: '/proj' })
    expect(lifecycle.keptConversationSource(sid, core)).toEqual({ uuid: ID, cwd: '/proj', accountId: 'acct-e', uncertain: false, unconfirmed: false })
    fn('keepConversation')(sid, { uuid: 'not-an-id', cwd: '/proj' }, 'acct-e', undefined, core)
    expect(lifecycle.keptConversation(sid, core)?.uuid, 'only a conversation id is kept').toBe(ID)
    expect(dir.isLive(sid)).toBe(false)
    expect(lifecycle.contextRollout(sid, core)).toBeNull()
    fn('dropConversation')(sid, core)
    expect(lifecycle.keptConversation(sid, core)).toBeUndefined()
    expect(dir.session(sid), 'nothing held: no record').toBeUndefined()
  })

  it('the conversations other leased tabs of the same account are on, and whether another holds one', () => {
    const a = fresh(); const b = fresh(); const c = fresh()
    for (const [sid, acct] of [[a, 'acct-f'], [b, 'acct-f'], [c, 'acct-g']] as const) {
      lifecycle.holdLease(sid, lease(sid) as never, core)
      adopt(sid)
      fn('keepConversation')(sid, { uuid: ID, cwd: '/proj' }, acct, undefined, core)
    }
    expect(lifecycle.conversationsOpenElsewhere(a, 'acct-f', core)).toEqual([ID])
    expect(lifecycle.conversationHeldElsewhere(a, ID.toUpperCase(), core)).toBe(true)
    lifecycle.takePartLease(dir.currentRun(b)!.provider!.part)
    lifecycle.takePartLease(dir.currentRun(c)!.provider!.part)
    expect(lifecycle.conversationsOpenElsewhere(a, 'acct-f', core), 'no lease: not open elsewhere').toEqual([])
    expect(lifecycle.conversationHeldElsewhere(a, ID, core)).toBe(false)
    for (const sid of [a, b, c]) { fn('dropConversation')(sid, core); dir.dropRun(sid, 'ended') }
  })
})

describe('the ledger\'s reader', () => {
  it('names the thirteen facts the teardown ledger reads, each false for a session it holds nothing for', () => {
    const facts = lifecycle.factsForTest(fresh(), core)
    expect(Object.keys(facts).sort()).toEqual([
      'askSessions', 'contextRollouts', 'folderSpellings', 'gatewayTokens', 'hookFiles', 'hookedLaunches', 'hooksHeard',
      'keptConversations', 'lastHookRollout', 'launchLeases', 'refusedHookLogged', 'resumedById', 'telemetrySources',
    ])
    expect(Object.values(facts).every((held) => held === false)).toBe(true)
  })
})

// What this file reaches by name in the package (a renamed export fails here, not as an undefined call above).
it('exports what this file reaches by name', () => {
  expect(typeof lifecycle).toBe('object')
  for (const name of ['noteResumedById', 'markAsk', 'unwindFailedLaunch', 'forgetHooks', 'keepConversation', 'dropConversation']) expect(typeof pkg[name], name).toBe('function')
})
