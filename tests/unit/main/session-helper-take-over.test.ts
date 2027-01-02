/**
 * 2.1.3-beta.17, plan section B1 (S16 steps 5 and 6): the
 * next start after an app update keeps a Claude Code session the update kept
 * running for its restored tab, and the tab takes it over with no launch:
 * the same holder and CLI, attached, its replay shown, the hook events its
 * holder queued in the gap delivered from the attach, and the tool stream its
 * holder kept given back and served with `toolsChanged` (the CLI is told its
 * tool list may have changed) for a provider whose CLI lists its tools again.
 * A kept session of a provider with no take-over wired, one whose tab is not
 * among the saved sessions, a start that does not follow an update, a tab
 * that starts a new CLI instead, a tab
 * that does not take it over in time, a holder the start cannot reach, and a
 * quit: each ended, its record and what it left on disk removed. A tab asking
 * on another account (a Codex lease's, or the account a Claude Code launch
 * names) takes nothing over, and its launch ends the kept session first. A
 * take-over that cannot attach says so in the tab, exits 1 and starts nothing;
 * one whose holder is gone when it attaches again later tells its tab first,
 * so the tab starts again on its own.
 * A Codex session kept on its resume list carries its pick through the record
 * to the take-over, or to the removal when it is ended.
 *
 * PURE: the real manager and HelperPty against the fake helper, in memory; the
 * launch's bindings (kept-launches.ts) are a stand-in that records what it is
 * asked. The take-over is asked through the seam, as launch-bindings.ts asks
 * it (takeKeptSession). tests/unit/main/launch-bindings-take-over.test.ts
 * holds pty-manager.ts and the launch bindings to the launch it replaces.
 *
 * Not checked here: off Windows (nothing is let go of there); a holder whose
 * screen read gives a size (session-helper-held-screen.test.ts owns the plain
 * take-over's holder size, which this one shares).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'

// node-pty is the usual way: the spy shows every terminal that did NOT go
// through the helper.
const ptySpawn = vi.hoisted(() => vi.fn())
vi.mock('node-pty', () => ({ spawn: ptySpawn }))
// What the window is told of each card: Needs you, or no longer.
const told = vi.hoisted(() => [] as Array<[tab: string, needsYou: boolean]>)
vi.mock('../../../src/main/ipc/channel-handlers', () => ({ pushAttention: (tab: string, needsYou: boolean) => { told.push([tab, needsYou]) } }))

import { HELPER_SENTENCES, SessionHelperManager, keptSessionIdsIn, setSessionHelper, spawnAgentPty, type HelperHookDeps, type HelperToolDeps, type HelperToolLink } from '../../../src/main/session-helper/manager'
import { setKeptLaunchBindings, takeKeptSession, type KeptLaunch, type KeptLaunchBindings, type KeptLaunchFacts, type KeptUnseen } from '../../../src/main/sessions/kept-launches'
// The seam the pty handlers tell (keptTabsRestored,
// keptTabShown, keptTabClosed), read off the module so a case still loads on
// the code before it.
import * as keptSeam from '../../../src/main/sessions/kept-launches'
import { heldAgentSessionId } from '../../../src/main/session-helper/protocol'
import type { HookEventFrame } from '../../../src/main/session-helper/protocol'
import { LOST_EXIT_CODE, setHeldTerminalLostNotice, type HelperPty } from '../../../src/main/session-helper/helper-pty'
import { FakeHelper, type FakeHolder } from './session-helper-fake-holder'
import { block, runCut } from '../../helpers/main-index-cut'
import { ClaudeProvider } from '../../../src/main/providers/claude'
import { CodexProvider } from '../../../src/main/providers/codex'
import { CODEX_HOOK_EVENTS } from '../../../src/main/providers/codex/hooks'
import { feedEntryOf } from '../../../src/main/hooks/hooks-gateway'
import { hookEvent, _resetHookSignalsForTest } from '../../../src/main/session-signals/hooks'
import { startAttentionSource, _resetAttentionSourceForTest } from '../../../src/main/attention-source'
import { idleMarks, pendingQuestions } from '../../../src/main/attention-state'
import { heldRows, letGoAtKeptEnd, letGoAtNewRun } from '../../../src/main/sessions/release-table'
import type { InboxHolderPort } from '../../../src/main/canvas/decision-inbox'

const SHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const CWD = 'C:\\Users\\someone\\project'
const agentOpts = () => ({ name: 'xterm-256color', cols: 120, rows: 30, cwd: CWD, env: { Path: 'C:\\Windows' }, useConpty: true })
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await tick(5)
  }
}
/**
 * Holds what each timer armed for `ms` does until release(): the timer still
 * runs as the code under test set it (a clear before it runs out cancels it),
 * but its callback waits for the case. So a wait cannot run out between the
 * code arming it and the case's read, however slow the machine is. Every
 * other timer runs as usual. release() also puts the real setTimeout back.
 */
function holdTimersOf(ms: number): { armed: () => number; release: () => void } {
  const real = globalThis.setTimeout
  let open!: () => void
  const gate = new Promise<void>((r) => { open = r })
  let armed = 0
  const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: (...a: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    if (delay !== ms) return real(fn, delay, ...args)
    armed++
    return real(() => { void gate.then(() => fn(...args)) }, delay)
  }) as unknown as typeof setTimeout)
  return { armed: () => armed, release: () => { spy.mockRestore(); open() } }
}
function fakeDirect(): IPty {
  return { pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} } as unknown as IPty
}

const CLAUDE_TAB = 'abcdef0123456789abcdee11'
const OTHER_TAB = 'abcdef0123456789abcdee12'
const CONV = '019dd000-0001-7000-8000-00000000001a'
const OTHER_CONV = '019dd000-0002-7000-8000-00000000001b'
const HOOK_FOLDER = join(tmpdir(), 'aicc-data', 'codex-hooks', 'ccc-codex-hook-XyZ789')
const claudeTab = (sessionId: string) => ({ sessionId, kind: 'claude' as const })
const otherTab = (sessionId: string) => ({ sessionId, kind: 'codex' as const })
const claudeSid = heldAgentSessionId(CLAUDE_TAB, 'claude')
const otherSid = heldAgentSessionId(OTHER_TAB, 'codex')
const ON = { atStartup: true }
const SAVED = new Set([CLAUDE_TAB, OTHER_TAB])
const SIZE = { cols: 120, rows: 30 }

let dir: string
let bundled: string
let root: string
let helper: FakeHelper
let logs: string[]
const managers: SessionHelperManager[] = []
const starts: Promise<unknown>[] = []
const gone = new WeakSet<SessionHelperManager>()

let facts: Record<string, KeptLaunchFacts>
let removed: KeptLaunch[]
/** Every stream the stand-in tool host was asked to serve, with what it was told. */
let served: Array<{ id: string; link: HelperToolLink; opts: { toolsChanged?: boolean } | undefined }>
/** The same, for the other provider's (Codex's) tool functions. */
let servedOther: Array<{ id: string; opts: { toolsChanged?: boolean } | undefined }>
/** Every hook event the stand-in signals module was handed. */
let events: Array<{ id: string; e: HookEventFrame }>
/** B1e: each tab whose hook record the stand-in signals module was told is over (endHelperHooks). */
let endedHooks: string[]
/** The other provider's (Codex's) hook functions, for every run of a case; null: none, its events stay on the gateway. */
let otherHooks: HelperHookDeps | null
/** The saved tabs the stand-in app-wiring answers; null: none given. */
let savedTabs: ReadonlySet<string> | null
/** Whether Claude Code's tool functions say its CLI lists its tools again. */
let listsAgain: boolean | undefined

function claudeTools(): HelperToolDeps {
  return {
    serve: (id, link, opts) => { served.push({ id, link, opts }); return true },
    serving: () => true,
    useRelayConfig: () => 'switched',
    ...(listsAgain === undefined ? {} : { listsAgain }),
  }
}
const otherTools: HelperToolDeps = { serve: (id, _link, opts) => { servedOther.push({ id, opts }); return true }, serving: () => true, relayLaunch: (_id, launch) => ({ args: typeof launch.args === 'string' ? launch.args : [...launch.args] }) }
const hooks: HelperHookDeps = { taking: () => true, useHelperHooks: () => 'switched', event: (id, e) => { events.push({ id, e }) }, ended: (id) => { endedHooks.push(id) } }

function makeManager(o: { takeOver?: false | 'claude' | 'both'; waitMs?: number; serveMs?: number; keptOver?: (tab: string) => void } = {}): SessionHelperManager {
  let self: SessionHelperManager | undefined
  const alive = () => { if (self && gone.has(self)) throw new Error('this app is gone') }
  const m = new SessionHelperManager({
    platform: 'win32', root, bundled,
    exec: async (file, args) => { alive(); return helper.exec(file, args) },
    openStream: async (endpoint) => { alive(); return helper.openStream(endpoint) },
    spawnDirect: (file, args, opts) => ptySpawn(file, args, opts),
    conptySource: () => null,
    log: (l) => logs.push(l),
    hooks: { claude: hooks, ...(otherHooks ? { codex: otherHooks } : {}) },
    tools: { claude: claudeTools(), codex: otherTools },
    ...(o.keptOver ? { keptOver: o.keptOver } : {}),
    ...(o.takeOver === false ? {} : { takeOver: o.takeOver === 'both' ? { claude: true as const, codex: true as const } : { claude: true as const } }),
    ...(savedTabs ? { savedTabs: () => savedTabs! } : {}),
    ...(o.waitMs !== undefined ? { keptTakeOverWaitMs: o.waitMs } : {}),
    ...(o.serveMs !== undefined ? { unseenServeAfterMs: o.serveMs } : {}),
  })
  self = m
  managers.push(m)
  const start = m.start.bind(m)
  m.start = (opts) => { const p = start(opts); starts.push(p); return p }
  return m
}

async function startedWith(m: SessionHelperManager, o = ON): Promise<SessionHelperManager> {
  await m.start(o)
  await until(() => m.serviceState().state === 'ready', 'the helper to be ready')
  setSessionHelper(m)
  return m
}

/** The app exits for the installer: no quit, so nothing more reaches a holder from it. */
function exit(m: SessionHelperManager): void {
  managers.splice(managers.indexOf(m), 1)
  gone.add(m)
  // 2.1.3-beta.38: a process that is gone removes nothing. Its terminals live
  // on in this test and see their connections drop; they must not touch the
  // records a crash leaves (the launch records the next start keeps).
  const dead = m as unknown as Record<string, unknown>
  dead.removeKeptRecord = () => {}
  dead.writeLaunchRecord = () => {}
  setSessionHelper(null)
  for (const h of helper.holders.values()) h.dropAll()
}

const keptDir = () => join(root, 'kept')
const keptOnDisk = (): string[] => (existsSync(keptDir()) ? readdirSync(keptDir()).sort() : [])
const markerFile = () => join(root, 'app-running.json')

beforeEach(() => {
  ptySpawn.mockReset()
  ptySpawn.mockImplementation(() => fakeDirect())
  dir = mkdtempSync(join(tmpdir(), 'aicc-helper-takeover-'))
  mkdirSync(join(dir, 'install', 'helper'), { recursive: true })
  bundled = join(dir, 'install', 'helper', 'aicc-helper.exe')
  writeFileSync(bundled, 'MZ the installed helper')
  root = join(dir, 'user', 'helper')
  helper = new FakeHelper()
  logs = []
  facts = {
    [CLAUDE_TAB]: { conversation: CONV, account: 'profile-abcd1234-0a1b2c', hookFolder: null },
    [OTHER_TAB]: { conversation: OTHER_CONV, account: 'acct-7', hookFolder: HOOK_FOLDER },
  }
  removed = []
  served = []
  servedOther = []
  events = []
  endedHooks = []
  otherHooks = null
  savedTabs = null
  listsAgain = true
  setKeptLaunchBindings({ describe: (id) => facts[id] ?? { conversation: null, account: null, hookFolder: null }, remove: (k) => { removed.push(k) } })
})

afterEach(async () => {
  const quits = managers.splice(0).map((m) => { try { return m.shutdown() } catch { return null } })
  setSessionHelper(null)
  setKeptLaunchBindings(null)
  for (const h of helper.holders.values()) h.dropAll()
  let timer: NodeJS.Timeout | undefined
  await Promise.race([
    Promise.allSettled([...quits, ...starts.splice(0)]),
    new Promise<void>((r) => { timer = setTimeout(r, 3000) }),
  ]).finally(() => clearTimeout(timer))
  // The starts include the self-test each began (session-helper-manager.test.ts
  // says why that matters): a folder that cannot go here is a real failure.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 })
})

/** A holder of this session that `hold` started after `prev`, attached. */
function freshAttached(sid: string, prev: FakeHolder | undefined): boolean {
  const h = helper.holders.get(sid)
  return !!h && h !== prev && !!h.attached
}

/**
 * Run 1: a Claude Code tab and a Codex tab through their holders, both saved,
 * the Claude Code tab with a tool stream its relay kept when the link goes;
 * the update lets both go, kills every PTY and exits. Then, in the gap, the
 * CLI writes and its hook mode posts an event, which its holder queues.
 */
async function updated(startSeq = 0, lost?: number): Promise<{ hc: FakeHolder; ho: FakeHolder; stream: number }> {
  const m1 = await startedWith(makeManager())
  const claude = spawnAgentPty(claudeTab(CLAUDE_TAB), SHELL, [], agentOpts())
  const other = spawnAgentPty(otherTab(OTHER_TAB), SHELL, [], agentOpts())
  // 2.1.3-beta.19 section 6.2: a held agent session names its provider, which
  // helper-pty.ts asks how long a queued lone Enter waits.
  expect(claude).toHaveProperty('provider', 'claude')
  expect(other).toHaveProperty('provider', 'codex')
  await until(() => freshAttached(claudeSid, undefined) && freshAttached(otherSid, undefined), 'both sessions to attach')
  const hc = helper.holders.get(claudeSid)!
  const ho = helper.holders.get(otherSid)!
  hc.output('claude says hello\r\n')
  const stream = hc.openToolStream({ away: true })!
  ho.openToolStream({ away: true })
  await until(() => served.length === 1 && servedOther.length === 1, 'run 1 to serve both tool streams')
  // 2.1.3-beta.38: the record the Claude Code session's launch wrote is in
  // place before the update, as it is long before a real one: a write still
  // in flight at the release is dropped, and its staging file would sit
  // beside the update's record until that write removed it.
  await until(() => keptOnDisk().join() === `${claudeSid}.json`, 'its launch record to be in place')
  m1.noteSavedTabs([{ id: CLAUDE_TAB, label: 'Claude' }, { id: OTHER_TAB, label: 'Other' }])
  expect(m1.releaseForUpdate(SAVED)).toBe(2)
  claude.kill()
  other.kill()
  exit(m1)
  await until(() => hc.conns.size === 0 && ho.conns.size === 0, 'run 1 to let go')
  expect(hc.keptStreams.has(stream)).toBe(true)
  hc.output('written while no app was there\r\n')
  // The session's own numbering: a session that ran for hours has sent many events already.
  hc.seq = startSeq
  // `lost`: how many events the holder dropped just before this one (its queue was full while no app was there).
  if (lost === undefined) hc.hookEvent('Stop', { hook_event_name: 'Stop', session_id: CONV })
  else hc.sendEvent({ t: 'event', seq: ++hc.seq, kind: 'Stop', payload: { hook_event_name: 'Stop', session_id: CONV }, lost })
  served = []
  servedOther = []
  return { hc, ho, stream }
}

describe('the count of agent sessions the update dialog shows: only one a restored tab takes over is counted as kept', () => {
  async function bothHeld(m: SessionHelperManager): Promise<void> {
    spawnAgentPty(claudeTab(CLAUDE_TAB), SHELL, [], agentOpts())
    spawnAgentPty(otherTab(OTHER_TAB), SHELL, [], agentOpts())
    await until(() => freshAttached(claudeSid, undefined) && freshAttached(otherSid, undefined), 'both sessions to attach')
  }
  const BOTH = new Set([CLAUDE_TAB, OTHER_TAB])
  const count = (m: SessionHelperManager) => [...m.tabsKeptThroughUpdate(BOTH)].sort()

  it('a take-over wired for Claude Code only: the Claude Code tab counts, the Codex tab does not (the next start would end its session)', async () => {
    const m = await startedWith(makeManager())
    await bothHeld(m)
    // 2.1.3-beta.38: the Claude Code session's launch wrote its record (a
    // start after a crash takes it back); the count leaves it as it is.
    await until(() => keptOnDisk().join() === `${claudeSid}.json`, 'the launch\'s record, its write done')
    const before = readFileSync(join(keptDir(), `${claudeSid}.json`), 'utf8')
    expect(count(m)).toEqual([CLAUDE_TAB])
    // A count lets go of nothing and records nothing.
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
    expect(readFileSync(join(keptDir(), `${claudeSid}.json`), 'utf8')).toBe(before)
    expect(helper.holders.get(claudeSid)!.attached).not.toBeNull()
    expect(helper.holders.get(otherSid)!.attached).not.toBeNull()
  })

  it('a take-over wired for both: both count', async () => {
    const m = await startedWith(makeManager({ takeOver: 'both' }))
    await bothHeld(m)
    expect(count(m)).toEqual([CLAUDE_TAB, OTHER_TAB].sort())
  })

  it('no take-over wired: neither counts', async () => {
    const m = await startedWith(makeManager({ takeOver: false }))
    await bothHeld(m)
    expect(count(m)).toEqual([])
  })
})

describe('the next start after an update: a restored tab takes its kept session over (S16 steps 5 and 6)', () => {
  it('keeps the Claude Code session for its tab and ends the other provider\'s; the tab takes it over with no launch: the same holder attached, its replay shown, the queued hook event delivered, the kept tool stream given back and served with toolsChanged; the record goes, the files stay', async () => {
    const beforeRelease = Date.now()
    const { hc, ho, stream } = await updated()
    const afterRelease = Date.now()
    const holdsBefore = helper.holds()
    logs.length = 0
    const m2 = makeManager()
    void m2.start(ON)
    setSessionHelper(m2)
    // Synchronous: decided before any tab can start.
    expect(logs).toContain(`[session-helper] ${claudeSid}: the last run's update kept this claude session of tab ${CLAUDE_TAB} running (conversation ${CONV}, account profile-abcd1234-0a1b2c, hook folder none); it is kept for its tab to take over`)
    expect(logs).toContain(`[session-helper] ${otherSid}: the last run's update kept this codex session of tab ${OTHER_TAB} running (conversation ${OTHER_CONV}, account acct-7, hook folder ccc-codex-hook-XyZ789); it is ended, and its tab resumes the conversation as before, because a take-over of this provider's sessions is not built`)
    expect(logs).toContain('[session-helper] the app was updated; 0 held terminal(s) may be shown again, 1 agent session(s) are kept for their tabs to take over, and 1 agent session(s) it held are ended')
    // The kept one's record and files stay for its tab (and the start-up sweeps pass them by); the other's go.
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
    expect(keptSessionIdsIn(root)).toEqual(new Set([CLAUDE_TAB]))
    expect(removed).toEqual([{ sessionId: OTHER_TAB, provider: 'codex', hookFolder: HOOK_FOLDER }])
    await until(() => ho.ended, 'the other provider\'s session to be ended')
    // A keeper holds the kept one: it takes neither the queued event nor the kept stream.
    await until(() => !!hc.attached, 'the keeper to attach')
    expect(hc.attached!.ackedCaps).not.toContain('hooks')
    expect(hc.attached!.ackedCaps).not.toContain('mcp')
    expect(hc.waitingEvents).toHaveLength(1)
    expect(hc.keptStreams.has(stream)).toBe(true)

    // The restored tab's launch asks for it, as launch-bindings.ts does.
    const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    expect(taken).not.toBeNull()
    // 2.1.3-beta.19 section 6.2: the take-over names its provider too.
    expect(taken!.pty).toHaveProperty('provider', 'claude')
    // The beta.38 merge's follow-up: an update's keep is not a crash's, so the seam names no afterCrash.
    expect(taken!).not.toHaveProperty('afterCrash')
    // `at`: when the update let go of it, read back from its record (the take-over's not-indexed windows open from it).
    expect(taken!.kept).toMatchObject({ conversation: CONV, account: 'profile-abcd1234-0a1b2c', hookFolder: null, folder: CWD, at: expect.any(Number) })
    expect(taken!.kept.at).toBeGreaterThanOrEqual(beforeRelease)
    expect(taken!.kept.at).toBeLessThanOrEqual(afterRelease)
    const shown: string[] = []
    taken!.pty.onData((d) => shown.push(d))
    await until(() => !!hc.attached && hc.attached.ackedCaps.includes('hooks') && hc.attached.ackedCaps.includes('mcp'), 'the tab to attach with hooks and tools')
    // No launch: no second holder, no second launch, no usual start.
    expect(helper.holds()).toBe(holdsBefore)
    expect(hc.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(ptySpawn).not.toHaveBeenCalled()
    expect(hc.ended).toBe(false)
    // The replay, the gap's output included.
    await until(() => shown.join('').includes('written while no app was there'), 'the replay')
    expect(shown.join('')).toContain('claude says hello')
    // The hook event posted in the gap reaches the signals module under the tab's id.
    await until(() => events.length === 1, 'the queued hook event')
    expect(events[0].id).toBe(CLAUDE_TAB)
    expect(events[0].e.kind).toBe('Stop')
    // The kept stream is given back on the take-over's connection and served, the CLI told its tool list may have changed.
    await until(() => served.length === 1, 'the kept stream to be served')
    expect(served[0]).toMatchObject({ id: CLAUDE_TAB, opts: { toolsChanged: true } })
    expect(hc.relayTold.filter((t) => t.stream === stream).map((t) => t.t)).toEqual(['mcp.away', 'mcp.back'])
    // What the tool host sends reaches the CLI on that stream.
    served[0].link.send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })
    await until(() => hc.toolSent.length === 1, 'the message to reach the relay')
    // The files are the session's again (removed at its end). 2.1.3-beta.38:
    // its record stays, now the record of the session its tab shows, so a
    // crash from here keeps it again.
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
    expect(removed.map((k) => k.sessionId)).toEqual([OTHER_TAB])
    expect(logs).toContain(`[session-helper] ${claudeSid}: tab ${CLAUDE_TAB} takes over the claude session the last run's update kept running, with no launch (conversation ${CONV}, account profile-abcd1234-0a1b2c, hook folder none)`)
    // Asked again: nothing more is kept for it.
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
    // Typed input reaches the same CLI.
    taken!.pty.write('next prompt\r')
    await until(() => hc.input.some((b) => b.toString('utf8').includes('next prompt')), 'typed input to reach it')
    // Listed once, with its tab open.
    await until(() => m2.serviceState().state === 'ready', 'the helper to be ready')
    const status = await m2.status()
    expect(status.sessions.filter((s) => s.id === claudeSid)).toEqual([expect.objectContaining({ kind: 'claude', tabOpen: true, attached: true })])
  })

  it('the next update keeps a taken-over session again: its routes are on', async () => {
    const { hc } = await updated()
    const m2 = await startedWith(makeManager())
    const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)!
    await until(() => !!hc.attached?.ackedCaps.includes('mcp'), 'the take-over to attach')
    await until(() => served.length === 1, 'the kept stream to be served')
    m2.noteSavedTabs([{ id: CLAUDE_TAB, label: 'Claude' }])
    expect(m2.releaseForUpdate(new Set([CLAUDE_TAB]))).toBe(1)
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
    taken.pty.kill()
    await until(() => hc.conns.size === 0, 'the session to be let go of')
    expect(hc.ended).toBe(false)
  })

  it('a provider whose CLI does not list its tools again: the kept stream is served with nothing more said', async () => {
    listsAgain = undefined
    const { hc } = await updated()
    await startedWith(makeManager())
    takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    await until(() => !!hc.attached?.ackedCaps.includes('mcp'), 'the take-over to attach')
    await until(() => served.length === 1, 'the kept stream to be served')
    expect(served[0].opts).toBeUndefined()
  })

  it('a stream on a later connection of the take-over (the link dropped and came back) is served with nothing more said', async () => {
    const { hc } = await updated()
    await startedWith(makeManager())
    takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    await until(() => !!hc.attached?.ackedCaps.includes('mcp'), 'the take-over to attach')
    await until(() => served.length === 1, 'the kept stream to be served')
    const first = hc.attached
    hc.fallBehind()
    await until(() => !!hc.attached && hc.attached !== first && hc.attached.ackedCaps.includes('mcp'), 'the attach again')
    await until(() => served.length === 2, 'the stream to be served again')
    expect(served[1].opts).toBeUndefined()
  })

  it('its holder gone when the take-over attaches again: its tab is told, before its exit, so it starts again on its own', async () => {
    const { hc } = await updated()
    await startedWith(makeManager())
    const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)!
    await until(() => !!hc.attached?.ackedCaps.includes('mcp'), 'the take-over to attach')
    // Listened to from now on only: run 1's terminals were let go of, never lost.
    const seen: string[] = []
    setHeldTerminalLostNotice((id) => { seen.push(`told ${id}`) })
    try {
      taken.pty.onExit((e) => seen.push(`exit ${e.exitCode}`))
      hc.vanish()
      await until(() => seen.some((s) => s.startsWith('exit ')), 'the take-over to exit')
      await (taken.pty as HelperPty).ended
      expect(seen).toEqual([`told ${CLAUDE_TAB}`, `exit ${LOST_EXIT_CODE}`])
      expect(ptySpawn).not.toHaveBeenCalled()
    } finally {
      setHeldTerminalLostNotice(undefined)
    }
  })
})

// 2.1.3-beta.31 fix round 1: the holder
// takes the inbox frames from the connection attached to the terminal alone
// (helper serve.rs inbox_app; the fake holder answers any other
// `not-connected`). Mutant: attach the take-over's port at its connection's
// open, before its term.attach is answered: its list is refused, and the
// app's record took that for "keeps no decision" for the rest of the run.
describe('the canvas decisions of a take-over (2.1.3-beta.31 fix round 1)', () => {
  it('its port is attached once its term.attach is answered, marked adopted, and its list is answered; the launch of run 1 the same, not adopted', async () => {
    const lists: Array<Promise<string>> = []
    const ports: InboxHolderPort[] = []
    hooks.inbox = {
      attach: (_id, port) => {
        ports.push(port)
        lists.push(port.list().then(() => 'ok', (e: unknown) => String((e as { code?: unknown }).code ?? 'error')))
      },
      detach: () => {},
      state: () => {},
      noReply: () => {},
    }
    try {
      helper.holderCaps = ['core', 'local', 'hooks', 'mcp', 'inbox']
      const { hc } = await updated()
      expect(hc.launch?.inbox).toBe(true)
      await expect(Promise.all(lists)).resolves.toEqual(['ok'])
      expect(ports[0].adopted).toBe(false)
      await startedWith(makeManager())
      const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
      expect(taken).not.toBeNull()
      await until(() => ports.length === 2, 'the port of the take-over')
      await expect(Promise.all(lists)).resolves.toEqual(['ok', 'ok'])
      expect(ports[1].adopted).toBe(true)
      expect(hc.attached!.ackedCaps).toContain('inbox')
      taken!.pty.kill()
    } finally {
      delete hooks.inbox
    }
  })
})

/**
 * 2.1.3-beta.35: at the update from beta.33 to beta.34 the
 * first start of the new version read the update's mark, kept the five
 * sessions the update kept for their tabs, and wrote the running mark again
 * without its reason before it did (manager.ts start: writeMarker()). It then
 * held the main thread (each kept session's status line file was written
 * through a re-lock of ~/.claude) and was ended before it
 * logged anything; the start after it read a crash's mark and ended all five.
 * A start that does not finish now leaves the update's mark and the update's
 * records as it found them, so the start after it keeps the sessions for
 * their tabs, and their tabs take them over. Once it has kept them, the mark
 * says "kept" while a session the update kept waits for its tab (review: not
 * "update", so a crash then is logged as a crash, with no restore notice of
 * an update, and the waiting sessions are still kept for their tabs).
 * Mutations to prove these can fail: the start writing the usual mark before
 * it keeps (writeMarker() ahead of keptAtStart, as in beta.34); markRunning
 * not asking keptForTabs; markRunning writing "update" for a waiting session
 * (the first build of this lane); the next start not keeping for a "kept"
 * mark; keptForTabsChanged doing nothing; a start after an update never
 * writing the mark; reclaim writing the usual mark.
 */
describe('a start after an update that does not finish leaves the update\'s mark, and the next start still keeps the kept sessions for their tabs', () => {
  const markReason = (): unknown => (JSON.parse(readFileSync(markerFile(), 'utf8')) as { reason?: unknown }).reason
  const keptLine = `[session-helper] ${claudeSid}: the last run's update kept this claude session of tab ${CLAUDE_TAB} running (conversation ${CONV}, account profile-abcd1234-0a1b2c, hook folder none); it is kept for its tab to take over`

  it('a start that keeps the session for its tab and is gone before any tab takes it over (no quit): the mark says kept and the record stays; the next start logs a crash, gives no notice of an update, and keeps the session for its tab, which takes it over with no launch', async () => {
    const { hc } = await updated()
    expect(markReason(), 'the update wrote its mark').toBe('update')
    logs.length = 0
    const m2 = makeManager()
    void m2.start(ON)
    expect(logs).toContain(keptLine)
    expect(logs.some((l) => l.startsWith('[session-helper] the app was updated')), 'the start after the update reads as one').toBe(true)
    // Soft, so a run that loses the mark here goes on to show what the next start then does.
    expect.soft(markReason(), 'the mark while the session waits for its tab').toBe('kept')
    expect((await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false }], 10)).get(CLAUDE_TAB), 'the restore notice after the update').toBe('kept')
    await until(() => !!hc.attached, 'the second run\'s keeper to attach')
    // The second run is ended while it holds: no quit, no exit flush.
    exit(m2)
    await until(() => hc.conns.size === 0, 'the second run to be gone')
    expect(hc.ended).toBe(false)
    expect.soft(markReason(), 'the mark the second run left').toBe('kept')
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`])

    logs.length = 0
    const holdsBefore = helper.holds()
    const m3 = makeManager()
    void m3.start(ON)
    setSessionHelper(m3)
    expect(logs.some((l) => l.startsWith('[session-helper] the app did not quit normally')), 'read as the crash it was').toBe(true)
    expect(logs.some((l) => l.startsWith('[session-helper] the app was updated')), 'not as an update').toBe(false)
    expect(logs.some((l) => l.includes('this start does not follow an app update')), 'nothing ended for not following an update').toBe(false)
    expect(logs).toContain(keptLine)
    // 2.1.3-beta.38: a start after a crash keeps as one after an update does,
    // and answers the restore notice the same way.
    expect((await m3.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false }], 10)).get(CLAUDE_TAB), 'the restore notice after a crash').toBe('kept')
    const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    expect(taken, 'the restored tab takes the kept session over').not.toBeNull()
    await until(() => !!hc.attached && hc.attached.ackedCaps.includes('hooks') && hc.attached.ackedCaps.includes('mcp'), 'the tab to attach with hooks and tools')
    expect(helper.holds(), 'no new holder, no launch').toBe(holdsBefore)
    expect(ptySpawn).not.toHaveBeenCalled()
    expect(hc.ended).toBe(false)
    // None waits for its tab now: the usual mark, so a crash from here is a crash.
    expect(markReason()).toBeUndefined()
  })

  it('a start that is gone before it gets as far as the keeping (killed in between) leaves the update\'s mark as it was', async () => {
    await updated()
    const before = readFileSync(markerFile(), 'utf8')
    // What the start reads before it keeps anything; it writes the mark only after.
    const m2 = makeManager()
    // 2.1.3-beta.38 fix round 1: it answers the sessions it ended (the sweep after it names none again).
    const keptAtStart = (m2 as unknown as { keptAtStart: (...a: unknown[]) => unknown }).keptAtStart.bind(m2)
    ;(m2 as unknown as { keptAtStart: (...a: unknown[]) => unknown }).keptAtStart = (...a: unknown[]) => {
      expect(readFileSync(markerFile(), 'utf8'), 'the mark as the update left it while the start keeps what it kept').toBe(before)
      return keptAtStart(...a)
    }
    void m2.start(ON)
    expect(markReason(), 'once it has kept it: the session waits for its tab').toBe('kept')
  })

  it('once the last session the update kept is ended (its tab did not take it over in time), the mark is the usual one', async () => {
    const { hc } = await updated()
    // 2.1.3-beta.37 (UXS1): the take-over wait is armed inside start(), and
    // `await m.start` resolves only once the helper is up. On a loaded machine
    // that took longer than the wait, so the session was already ended and the
    // first read saw the usual mark. The wait now runs out only once this case
    // has read the "kept" mark (holdTimersOf); the manager's own timer, end and
    // mark are unchanged.
    const wait = holdTimersOf(60)
    try {
      await (async () => { const m = makeManager({ waitMs: 60 }); await m.start(ON); setSessionHelper(m) })()
      expect(wait.armed(), 'the one kept session\'s take-over wait').toBe(1)
      expect(markReason()).toBe('kept')
      expect(hc.ended, 'not ended before its wait runs out').toBe(false)
    } finally {
      wait.release()
    }
    await until(() => hc.ended, 'the kept session to be ended')
    expect(markReason()).toBeUndefined()
  })

  // 2.1.3-beta.38 (crash recovery phase 3): before, a crash after the
  // take-over ended the session at the next start. Now its record stays from
  // the take-over on, so the next start keeps it for its tab again.
  it('a crash after the take-over: the next start keeps the session for its tab again, and the tab takes it over with no launch', async () => {
    const { hc } = await updated()
    const m2 = await startedWith(makeManager())
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).not.toBeNull()
    await until(() => !!hc.attached?.ackedCaps.includes('mcp'), 'the take-over to attach')
    expect(markReason()).toBeUndefined()
    exit(m2)
    await until(() => hc.conns.size === 0, 'the second run to be gone')
    logs.length = 0
    const holdsBefore = helper.holds()
    const m3 = makeManager()
    void m3.start(ON)
    setSessionHelper(m3)
    expect(logs.some((l) => l.startsWith('[session-helper] the app did not quit normally'))).toBe(true)
    expect(logs.some((l) => l.startsWith(`[session-helper] ${claudeSid}: the last run held this claude session of tab ${CLAUDE_TAB} when it did not quit`) && l.endsWith('it is kept for its tab to take over'))).toBe(true)
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE), 'its tab takes it over').not.toBeNull()
    await until(() => !!hc.attached?.ackedCaps.includes('mcp'), 'the take-over to attach')
    expect(helper.holds()).toBe(holdsBefore)
    expect(hc.ended).toBe(false)
  })

  it('an update that does not start, with a session the last update kept still waiting for its tab: the mark says kept again', async () => {
    await updated()
    const m2 = await startedWith(makeManager())
    m2.noteSavedTabs([{ id: CLAUDE_TAB, label: 'Claude' }])
    m2.releaseForUpdate(new Set([CLAUDE_TAB]))
    expect(markReason(), 'while the update lets go').toBe('update')
    m2.reclaim()
    expect(markReason()).toBe('kept')
  })
})

describe('the next start after an update: a kept session no tab takes over is ended as before', () => {
  /** A start of a new run, made this run's manager. */
  async function nextStart(m: SessionHelperManager, o = ON): Promise<void> {
    await m.start(o)
    setSessionHelper(m)
  }

  /** The start ended the kept Claude Code session: no take-over, its record and files gone, its holder ended. */
  async function endedAtStart(hc: FakeHolder, why: string): Promise<void> {
    expect(logs.some((l) => l.startsWith(`[session-helper] ${claudeSid}: the last run's update kept this claude session`) && l.endsWith(`it is ended, and its tab resumes the conversation as before, because ${why}`))).toBe(true)
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
    expect(keptOnDisk()).toEqual([])
    expect(removed.map((k) => k.sessionId).sort()).toEqual([CLAUDE_TAB, OTHER_TAB])
    await until(() => hc.ended, 'the kept session to be ended')
  }

  it('its tab is not among the saved sessions this start restores', async () => {
    const { hc } = await updated()
    savedTabs = new Set([OTHER_TAB])
    logs.length = 0
    await nextStart(makeManager())
    await endedAtStart(hc, 'its tab is not among the saved sessions')
  })

  // 2.1.3-beta.38: a crash's running mark keeps them now (the crash-keep
  // suite); a start with no running mark (the last run quit normally) still
  // ends a record left behind.
  it('the last run quit normally (no running mark): a record left behind is ended', async () => {
    const { hc } = await updated()
    rmSync(markerFile(), { force: true })
    logs.length = 0
    await nextStart(makeManager())
    expect(logs.some((l) => l.startsWith(`[session-helper] ${claudeSid}: the last run left a record of this claude session of tab ${CLAUDE_TAB}`) && l.endsWith('because the last run quit normally'))).toBe(true)
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
    expect(keptOnDisk()).toEqual([])
    await until(() => hc.ended, 'the kept session to be ended')
  })

  it('no take-over is wired for the provider (the end at start, as before)', async () => {
    const { hc } = await updated()
    logs.length = 0
    await nextStart(makeManager({ takeOver: false }))
    await endedAtStart(hc, 'a take-over of this provider\'s sessions is not built')
  })

  it('its holder ended in the gap (its record is no longer in the store)', async () => {
    const { hc, ho } = await updated()
    for (const h of [hc, ho]) {
      h.vanish()
      rmSync(join(root, 'store', `${h.sid}.json`), { force: true })
    }
    logs.length = 0
    await nextStart(makeManager())
    expect(logs.some((l) => l.includes(`${claudeSid}: the last run's update kept this claude session`) && l.endsWith("because its holder's record is not in the store (its holder ended)"))).toBe(true)
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
    expect(keptOnDisk()).toEqual([])
  })

  it('its tab starts a new CLI instead: the kept session is ended first, its record and files go, then the new CLI starts', async () => {
    const { hc } = await updated()
    const m2 = makeManager()
    void m2.start(ON)
    setSessionHelper(m2)
    const holdsBefore = helper.holds()
    spawnAgentPty(claudeTab(CLAUDE_TAB), SHELL, [], agentOpts())
    expect(logs).toContain(`[session-helper] ${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because its tab started a new CLI instead of taking it over`)
    expect(keptOnDisk()).toEqual([])
    expect(removed.map((k) => k.sessionId).sort()).toEqual([CLAUDE_TAB, OTHER_TAB])
    await until(() => hc.ended, 'the kept session to be ended')
    await until(() => helper.holds() === holdsBefore + 1 && freshAttached(claudeSid, hc), 'the new CLI after that end')
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
  })

  it('its tab does not take it over in time: it is ended, its record and files go', async () => {
    const { hc } = await updated()
    await nextStart(makeManager({ waitMs: 60 }))
    await until(() => hc.ended, 'the kept session to be ended')
    expect(logs).toContain(`[session-helper] ${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because its tab did not take it over within 60 ms`)
    expect(keptOnDisk()).toEqual([])
    expect(removed.map((k) => k.sessionId).sort()).toEqual([CLAUDE_TAB, OTHER_TAB])
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
  })

  it('its holder cannot be reached at the start (gone, its store record left, as after a reboot during the update): ended, its record and files go, and its tab starts a new CLI', async () => {
    const { hc } = await updated()
    hc.vanish()
    logs.length = 0
    await startedWith(makeManager())
    await until(() => logs.includes(`[session-helper] ${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because its holder could not be reached`), 'the keeper to give it up')
    expect(keptOnDisk()).toEqual([])
    expect(removed.map((k) => k.sessionId)).toContain(CLAUDE_TAB)
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
    spawnAgentPty(claudeTab(CLAUDE_TAB), SHELL, [], agentOpts())
    await until(() => freshAttached(claudeSid, hc), 'a new holder for the new CLI')
  })

  it('a take-over that cannot attach (its holder went after the keeper attached): the tab says so and exits 1, and nothing starts in its place', async () => {
    const { hc } = await updated()
    await startedWith(makeManager())
    await until(() => !!hc.attached, 'the keeper to attach')
    const holdsBefore = helper.holds()
    hc.vanish()
    logs.length = 0
    const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    expect(taken).not.toBeNull()
    const shown: string[] = []
    let exitCode: number | undefined
    taken!.pty.onData((d) => shown.push(d))
    taken!.pty.onExit((e) => { exitCode = e.exitCode })
    await until(() => exitCode !== undefined, 'the take-over to end')
    expect(shown.join('')).toContain(HELPER_SENTENCES.agentNotTakenOver)
    // After an update (the crash-keep test pins the other): the update kept it, and the tab says so.
    expect(HELPER_SENTENCES.agentNotTakenOver).toBe('[The session the update kept running could not be shown again here, so it was ended. Restart this tab to resume its conversation.]')
    expect(shown.join('')).not.toContain(HELPER_SENTENCES.agentNotTakenOverAfterCrash)
    expect(exitCode).toBe(1)
    expect(ptySpawn).not.toHaveBeenCalled()
    expect(helper.holds()).toBe(holdsBefore)
    expect(keptOnDisk()).toEqual([])
    expect(logs.some((l) => l.startsWith(`[session-helper] ${claudeSid}: nothing is started for this terminal, because the held terminal could not be reached`))).toBe(true)
    expect(logs.some((l) => l.includes('starting it the usual way'))).toBe(false)
  })

  it('a normal quit before its tab took it over ends it, and its record and files go', async () => {
    const { hc } = await updated()
    const m2 = await startedWith(makeManager())
    await until(() => !!hc.attached, 'the keeper to attach')
    const done = m2.shutdown()
    expect(done).not.toBeNull()
    await done
    managers.splice(managers.indexOf(m2), 1)
    expect(hc.ended).toBe(true)
    expect(keptOnDisk()).toEqual([])
    expect(removed.map((k) => k.sessionId).sort()).toEqual([CLAUDE_TAB, OTHER_TAB])
  })
})

describe('a Codex session an update kept running (B1.2)', () => {
  it('its restored tab, on the account the session runs on, takes it over with no launch: the kept tool stream is served with nothing more said (Codex does not list its tools again), and a colour query in the replay is not passed on', async () => {
    const beforeRelease = Date.now()
    const { ho } = await updated()
    const afterRelease = Date.now()
    // The CLI asked its terminal's colour in the gap: the replay must not carry it on.
    ho.output('\x1b]11;?\x07before the take-over\r\n')
    const holdsBefore = helper.holds()
    logs.length = 0
    await startedWith(makeManager({ takeOver: 'both' }))
    expect(logs).toContain(`[session-helper] ${otherSid}: the last run's update kept this codex session of tab ${OTHER_TAB} running (conversation ${OTHER_CONV}, account acct-7, hook folder ccc-codex-hook-XyZ789); it is kept for its tab to take over`)
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`, `${otherSid}.json`].sort())
    const taken = takeKeptSession(OTHER_TAB, 'codex', SIZE, 'acct-7')
    expect(taken).not.toBeNull()
    expect(taken!.pty).toHaveProperty('provider', 'codex')
    expect(taken!.kept).toMatchObject({ conversation: OTHER_CONV, account: 'acct-7', hookFolder: HOOK_FOLDER, folder: CWD, at: expect.any(Number) })
    expect(taken!.kept.at).toBeGreaterThanOrEqual(beforeRelease)
    expect(taken!.kept.at).toBeLessThanOrEqual(afterRelease)
    const shown: string[] = []
    taken!.pty.onData((d) => shown.push(d))
    await until(() => !!ho.attached?.ackedCaps.includes('mcp'), 'the take-over to attach')
    await until(() => shown.join('').includes('before the take-over'), 'the replay')
    expect(shown.join('')).not.toContain('\x1b]11;?')
    await until(() => servedOther.length === 1, 'the kept stream to be served')
    expect(servedOther[0]).toEqual({ id: OTHER_TAB, opts: undefined })
    expect(helper.holds()).toBe(holdsBefore)
    expect(ho.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(ptySpawn).not.toHaveBeenCalled()
    // 2.1.3-beta.38: the taken-over session's record stays too.
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`, `${otherSid}.json`].sort())
    expect(removed.map((k) => k.sessionId)).toEqual([])
  })

  it('its tab\'s launch prepared on another account: not taken over, and the launch that follows ends it first', async () => {
    const { ho } = await updated()
    const m2 = await startedWith(makeManager({ takeOver: 'both' }))
    expect(takeKeptSession(OTHER_TAB, 'codex', SIZE, 'acct-other')).toBeNull()
    expect(logs).toContain(`[session-helper] ${otherSid}: the kept session runs on another account than tab ${OTHER_TAB}'s launch, so the tab starts a new CLI`)
    expect(keptOnDisk()).toContain(`${otherSid}.json`)
    void m2
    spawnAgentPty(otherTab(OTHER_TAB), SHELL, [], agentOpts())
    expect(logs).toContain(`[session-helper] ${otherSid}: the session kept for tab ${OTHER_TAB} to take over is ended, because its tab started a new CLI instead of taking it over`)
    await until(() => ho.ended, 'the kept session to be ended')
    expect(removed).toEqual([{ sessionId: OTHER_TAB, provider: 'codex', hookFolder: HOOK_FOLDER }])
  })
})

describe('a Codex session an update kept running on its resume list', () => {
  const PICK_DIR = join(tmpdir(), 'ccc-codex-pick-Ab12Cd')
  const PICK = { file: join(PICK_DIR, 'pick.json'), folder: { id: '1234567:89012345', real: PICK_DIR }, decided: { fresh: 1_790_000_000_000 } }
  const recordFile = () => join(keptDir(), `${otherSid}.json`)

  it('the release records its pick (the file, the folder as made, the decision read last), and the next start hands it to the tab that takes it over', async () => {
    facts[OTHER_TAB] = { conversation: null, account: 'acct-7', hookFolder: HOOK_FOLDER, pick: PICK }
    await updated()
    expect(JSON.parse(readFileSync(recordFile(), 'utf8')).pick).toEqual(PICK)
    await startedWith(makeManager({ takeOver: 'both' }))
    const taken = takeKeptSession(OTHER_TAB, 'codex', SIZE, 'acct-7')
    expect(taken).not.toBeNull()
    expect(taken!.kept.pick).toEqual(PICK)
  })

  it('one no tab takes over is ended, its pick handed to the removal with its other files', async () => {
    facts[OTHER_TAB] = { conversation: null, account: 'acct-7', hookFolder: HOOK_FOLDER, pick: PICK }
    const { ho } = await updated()
    await startedWith(makeManager())
    await until(() => ho.ended, 'the Codex session to be ended')
    expect(removed).toEqual([{ sessionId: OTHER_TAB, provider: 'codex', hookFolder: HOOK_FOLDER, pick: PICK }])
  })

  it.each([
    ['a file not named pick.json', { ...PICK, file: join(PICK_DIR, 'notes.txt') }],
    ['a relative file', { ...PICK, file: join('ccc-codex-pick-Ab12Cd', 'pick.json') }],
    ['a folder id that is not a device and file id', { ...PICK, folder: { ...PICK.folder, id: '../x' } }],
    ['a relative real folder', { ...PICK, folder: { ...PICK.folder, real: 'ccc-codex-pick-Ab12Cd' } }],
    ['no folder', { file: PICK.file }],
  ])('a record whose pick is %s reads with no pick', async (_what, bad) => {
    facts[OTHER_TAB] = { conversation: null, account: 'acct-7', hookFolder: HOOK_FOLDER, pick: PICK }
    await updated()
    // Written over on disk, as a record the start acts on could be.
    writeFileSync(recordFile(), JSON.stringify({ ...JSON.parse(readFileSync(recordFile(), 'utf8')), pick: bad }))
    await startedWith(makeManager({ takeOver: 'both' }))
    const taken = takeKeptSession(OTHER_TAB, 'codex', SIZE, 'acct-7')
    expect(taken).not.toBeNull()
    expect(taken!.kept.pick).toBeUndefined()
    expect(taken!.kept.hookFolder).toBe(HOOK_FOLDER)
  })

  it('a decision that does not read is left out; the pick stays', async () => {
    facts[OTHER_TAB] = { conversation: null, account: 'acct-7', hookFolder: HOOK_FOLDER, pick: PICK }
    await updated()
    writeFileSync(recordFile(), JSON.stringify({ ...JSON.parse(readFileSync(recordFile(), 'utf8')), pick: { ...PICK, decided: { id: '--config=x' } } }))
    await startedWith(makeManager({ takeOver: 'both' }))
    expect(takeKeptSession(OTHER_TAB, 'codex', SIZE, 'acct-7')!.kept.pick).toEqual({ file: PICK.file, folder: PICK.folder })
  })
})

describe('a kept record\'s launch folder is read by the rule the helper checks a launch folder by, on the helper\'s system', () => {
  const recordFile = () => join(keptDir(), `${claudeSid}.json`)

  // These managers run the Windows helper (platform win32) on whatever system
  // runs the test, so the folder is read by the Windows rule on every one.
  it.each([
    ['a folder on a drive: read', CWD, CWD],
    ['a folder with no drive (rooted, as Unix writes one): none', '/home/someone/project', null],
    ['a folder relative to a drive: none', 'C:project', null],
  ])('%s', async (_what, folder, read) => {
    await updated()
    // Written over on disk, as a record the start acts on could be.
    writeFileSync(recordFile(), JSON.stringify({ ...JSON.parse(readFileSync(recordFile(), 'utf8')), folder }))
    await startedWith(makeManager())
    const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    expect(taken).not.toBeNull()
    expect(taken!.kept.folder).toBe(read)
  })
})

/**
 * beta.17 B1c: a restored tab that is not on screen
 * mounts its terminal only when it is shown (App.tsx renders it with
 * display: none, and TerminalView waits for a size before it starts), so its
 * take-over is asked for only then. The renderer says which tabs Resume
 * restored (restoredTabs), and which tab is shown and starts (tabShown); a
 * close says which tab went (tabClosed), each for that tab's session alone;
 * the Machines page reads the kept session as a tab's, not as being ended.
 * The default 5-minute limit runs under fake timers. The three are called
 * optionally (`?.`): on the code
 * before this fix they do not exist, and each case fails on what it checks.
 */
describe('a restored tab not on screen keeps the session an update kept for it until it is shown', () => {
  const FIVE_MIN = 5 * 60_000
  /** Every kept session the stand-in launch bindings were asked to hold. */
  let held: KeptLaunch[]
  beforeEach(() => {
    held = []
    setKeptLaunchBindings({ describe: (id) => facts[id] ?? { conversation: null, account: null, hookFolder: null }, remove: (k) => { removed.push(k) }, hold: (k) => { held.push(k) } })
  })
  /** Fake setTimeout and clearTimeout for `run`, the clock still moving with real time. */
  async function withFakeTimers(run: () => Promise<void>): Promise<void> {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try { await run() } finally { vi.useRealTimers() }
  }
  /** The kept Claude Code session after a start that follows the update, its
   *  keeper attached and the other provider's session ended. */
  async function keptAtNextStart(o: { takeOver?: 'both' } = {}): Promise<{ m2: SessionHelperManager; hc: FakeHolder; ho: FakeHolder; stream: number }> {
    const run1 = await updated()
    logs.length = 0
    const m2 = await startedWith(makeManager(o))
    await until(() => !!run1.hc.attached, 'the keeper to attach')
    if (!o.takeOver) await until(() => run1.ho.ended, 'the other provider\'s session to be ended')
    return { m2, ...run1 }
  }
  const endedForTime = () => logs.some((l) => l.includes(`${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because its tab did not take it over within`))

  it('its tab restored and not shown: past the 5-minute limit the session is still kept, its record and files with it; shown, the tab takes it over with the same CLI and no launch', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try {
      const { m2, hc, stream } = await keptAtNextStart()
      // Resume: the renderer restores the tab (session-persistence.ts) and
      // says so; the tab is not the one on screen, so nothing asks for it.
      m2.restoredTabs?.([{ id: CLAUDE_TAB }, { id: OTHER_TAB }])
      await vi.advanceTimersByTimeAsync(FIVE_MIN + 60_000)
      expect(endedForTime(), 'not ended by the time limit').toBe(false)
      expect(hc.ended).toBe(false)
      expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
      expect(removed.map((k) => k.sessionId)).toEqual([OTHER_TAB])
      // B1e: the hook event its holder queued was taken while the tab was not shown (its keeper acks hooks).
      await until(() => events.length === 1, 'the queued hook event while the tab is not shown')
      expect(hc.waitingEvents).toEqual([])
      // Shown much later: its view starts, and its spawn asks for the take-over.
      await vi.advanceTimersByTimeAsync(30 * 60_000)
      expect(hc.ended).toBe(false)
      m2.tabShown?.(CLAUDE_TAB)
      const holdsBefore = helper.holds()
      const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
      expect(taken).not.toBeNull()
      const shown: string[] = []
      taken!.pty.onData((d) => shown.push(d))
      await until(() => !!hc.attached && hc.attached.ackedCaps.includes('hooks') && hc.attached.ackedCaps.includes('mcp'), 'the tab to attach with hooks and tools')
      expect(helper.holds()).toBe(holdsBefore)
      expect(hc.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
      expect(ptySpawn).not.toHaveBeenCalled()
      await until(() => shown.join('').includes('written while no app was there'), 'the replay')
      await until(() => events.length === 1, 'the hook event its holder queued meanwhile')
      await until(() => served.length === 1, 'the kept tool stream to be served')
      expect(hc.keptStreams.has(stream)).toBe(false)
      // 2.1.3-beta.38: the record stays, the taken-over session's.
      expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
      expect(hc.ended).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  /**
   * 2.1.3-beta.42 (#825): the restore run starts the saved tabs behind its cover, and a view says "shown" only for a tab on screen with no cover over
   * it (terminalview-hidden-before-fit.test.tsx). A tab started behind says nothing, so main must take the session over for it without the word, and
   * must not start its five minutes then or later: the take-over ends the entry, and nothing is left to time out. The word for a tab nobody
   * started comes at the user's first look, as the case above.
   */
  it('a restored tab started behind the cover, which says nothing of being shown, takes its session over, and no time limit ever runs for it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try {
      const { m2, hc, stream } = await keptAtNextStart()
      m2.restoredTabs?.([{ id: CLAUDE_TAB }, { id: OTHER_TAB }])
      // The run starts the tab behind its cover: its view spawns (the take-over) and says nothing of being shown.
      const holdsBefore = helper.holds()
      const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
      expect(taken, 'taken over with no word').not.toBeNull()
      const shown: string[] = []
      taken!.pty.onData((d) => shown.push(d))
      await until(() => !!hc.attached && hc.attached.ackedCaps.includes('hooks') && hc.attached.ackedCaps.includes('mcp'), 'the tab to attach with hooks and tools')
      expect(helper.holds()).toBe(holdsBefore)
      expect(hc.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
      expect(ptySpawn).not.toHaveBeenCalled()
      await until(() => shown.join('').includes('written while no app was there'), 'the replay')
      await until(() => served.length === 1, 'the kept tool stream to be served')
      expect(hc.keptStreams.has(stream)).toBe(false)
      // Long past the five minutes: no limit was started by a word that was never said, and none is left running.
      await vi.advanceTimersByTimeAsync(FIVE_MIN + 60_000)
      expect(endedForTime(), 'no limit ever ran').toBe(false)
      expect(logs.some((l) => l.includes('is shown, so the session kept for it waits for its take-over from now'))).toBe(false)
      expect(hc.ended).toBe(false)
      expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
      // The word that comes later (the tab in front, when the cover goes) finds nothing kept for it and starts nothing.
      m2.tabShown?.(CLAUDE_TAB)
      await vi.advanceTimersByTimeAsync(FIVE_MIN + 60_000)
      expect(endedForTime()).toBe(false)
      expect(hc.ended).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('its tab restored and closed before it was shown (told through the seam the pty handlers use): ended at once, its record and files go, and nothing is kept for it', async () => {
    await withFakeTimers(async () => {
      const { hc } = await keptAtNextStart()
      const seam = keptSeam as Partial<typeof keptSeam>
      seam.keptTabsRestored?.([{ id: CLAUDE_TAB }])
      await vi.advanceTimersByTimeAsync(FIVE_MIN + 60_000)
      expect(hc.ended).toBe(false)
      seam.keptTabClosed?.(CLAUDE_TAB)
      expect(logs).toContain(`[session-helper] ${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because its tab was closed`)
      expect(keptOnDisk()).toEqual([])
      expect(removed.map((k) => k.sessionId).sort()).toEqual([CLAUDE_TAB, OTHER_TAB])
      await until(() => hc.ended, 'the kept session to be ended')
      expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
    })
  })

  it('a tab Resume did not restore (the resume prompt answered with other tabs, or not at all): ended when its 5-minute limit runs out, as before', async () => {
    await withFakeTimers(async () => {
      const { m2, hc } = await keptAtNextStart()
      m2.restoredTabs?.([{ id: OTHER_TAB }])
      // Its limit began at the start, before keptAtNextStart's waits, and fake
      // time also moves with real time: 4 minutes leaves those waits room.
      await vi.advanceTimersByTimeAsync(FIVE_MIN - 60_000)
      expect(hc.ended).toBe(false)
      await vi.advanceTimersByTimeAsync(61_000)
      expect(logs).toContain(`[session-helper] ${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because its tab did not take it over within ${FIVE_MIN} ms`)
      await until(() => hc.ended, 'the kept session to be ended')
      expect(keptOnDisk()).toEqual([])
      expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
    })
  })

  it('its tab shown with no take-over asked (its launch waiting at its account picker; told through the seam): ended 5 minutes after it was shown, not before', async () => {
    await withFakeTimers(async () => {
      const { m2, hc } = await keptAtNextStart()
      m2.restoredTabs?.([{ id: CLAUDE_TAB }])
      await vi.advanceTimersByTimeAsync(20 * 60_000)
      ;(keptSeam as Partial<typeof keptSeam>).keptTabShown?.(CLAUDE_TAB)
      expect(logs).toContain(`[session-helper] ${claudeSid}: tab ${CLAUDE_TAB} is shown, so the session kept for it waits for its take-over from now`)
      await vi.advanceTimersByTimeAsync(FIVE_MIN - 1_000)
      expect(hc.ended).toBe(false)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(logs).toContain(`[session-helper] ${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because its tab did not take it over within ${FIVE_MIN} ms of being shown`)
      await until(() => hc.ended, 'the kept session to be ended')
      expect(keptOnDisk()).toEqual([])
    })
  })

  it('two tabs restored, only the other shown, and a tab with no kept session closed: the 5 minutes run for the shown tab\'s session alone, and a close ends only the session kept for that tab', async () => {
    await withFakeTimers(async () => {
      // Both providers kept; Resume restores both tabs and shows the other
      // one (the tab on screen), and a tab with nothing kept for it is closed.
      const { m2, hc, ho } = await keptAtNextStart({ takeOver: 'both' })
      m2.restoredTabs?.([{ id: CLAUDE_TAB }, { id: OTHER_TAB }])
      m2.tabShown?.(OTHER_TAB)
      m2.tabClosed?.('abcdef0123456789abcdee13')
      await vi.advanceTimersByTimeAsync(FIVE_MIN + 60_000)
      expect(endedForTime(), 'the hidden tab\'s session is not ended by the time limit').toBe(false)
      expect(hc.ended).toBe(false)
      expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
      expect(logs).toContain(`[session-helper] ${otherSid}: the session kept for tab ${OTHER_TAB} to take over is ended, because its tab did not take it over within ${FIVE_MIN} ms of being shown`)
      await until(() => ho.ended, 'the shown tab\'s session to be ended')
      // Its tab closed afterwards: nothing is kept for it, and the hidden
      // tab's session stays kept for its own take-over.
      m2.tabClosed?.(OTHER_TAB)
      expect(hc.ended).toBe(false)
      expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
      expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).not.toBeNull()
      await until(() => !!hc.attached && hc.attached.ackedCaps.includes('hooks') && hc.attached.ackedCaps.includes('mcp'), 'the hidden tab to take its session over')
      expect(hc.ended).toBe(false)
    })
  })

  it('on the Machines page, a session kept for its restored tab reads as a tab\'s (waiting for the app), not as one being ended', async () => {
    const { m2 } = await keptAtNextStart()
    m2.restoredTabs?.([{ id: CLAUDE_TAB }])
    expect((await m2.status()).sessions).toContainEqual(expect.objectContaining({ id: claudeSid, kind: 'claude', attached: false, tabOpen: true }))
  })

  it('its tab shown before main heard of the restore (the tab on screen at Resume): the restore does not stop its limit', async () => {
    await withFakeTimers(async () => {
      const { m2, hc } = await keptAtNextStart()
      m2.tabShown?.(CLAUDE_TAB)
      m2.restoredTabs?.([{ id: CLAUDE_TAB }])
      await vi.advanceTimersByTimeAsync(FIVE_MIN + 1_000)
      expect(endedForTime()).toBe(true)
      await until(() => hc.ended, 'the kept session to be ended')
    })
  })

  // A start after an update with Save sessions names the
  // tabs coming back at its startup load (pty:tabsComingBack, through the seam
  // the pty handlers use), and its restore, after the release notes, names
  // them as any restore does (pty:tabsRestored). The B1d block below holds
  // what is served between the two.
  it('named at the startup load after an update, then restored after the release notes: no time limit from the load on, past the 5 minutes, and the restore is heard once', async () => {
    await withFakeTimers(async () => {
      const { m2, hc } = await keptAtNextStart()
      const seam = keptSeam as Partial<typeof keptSeam>
      seam.keptTabsComingBack?.([CLAUDE_TAB])
      // The release notes stay up for 20 minutes, then the restore names the tab.
      await vi.advanceTimersByTimeAsync(20 * 60_000)
      expect(endedForTime(), 'not ended by the time limit while the release notes are up').toBe(false)
      m2.restoredTabs?.([{ id: CLAUDE_TAB }])
      // A second restore's word (none is real) changes nothing.
      m2.restoredTabs?.([{ id: CLAUDE_TAB }])
      await vi.advanceTimersByTimeAsync(FIVE_MIN + 60_000)
      expect(endedForTime(), 'not ended by the time limit').toBe(false)
      expect(hc.ended).toBe(false)
      expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
      expect(logs.filter((l) => l.includes(`tab ${CLAUDE_TAB} comes back once the pages the app opens with are closed, so the session is kept for it with no time limit until then`))).toHaveLength(1)
      expect(logs.filter((l) => l.includes(`tab ${CLAUDE_TAB} was restored, so the session is kept for it`))).toHaveLength(1)
    })
  })

  it('a tab the startup load did not name keeps its limit: ended when it runs out, as before', async () => {
    await withFakeTimers(async () => {
      const { m2, hc } = await keptAtNextStart()
      m2.tabsComingBack?.([OTHER_TAB])
      await vi.advanceTimersByTimeAsync(FIVE_MIN + 1_000)
      expect(endedForTime()).toBe(true)
      await until(() => hc.ended, 'the kept session to be ended')
    })
  })

  it('named at the startup load, then closed in main (an after-update restore that did not land): ended at once, its record and files with it', async () => {
    const { m2, hc } = await keptAtNextStart()
    m2.tabsComingBack?.([CLAUDE_TAB])
    m2.tabClosed?.(CLAUDE_TAB)
    expect(logs).toContain(`[session-helper] ${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because its tab was closed`)
    expect(keptOnDisk()).toEqual([])
    await until(() => hc.ended, 'the kept session to be ended')
  })

  it('a normal quit with its tab restored and not shown: ended as a quit ends one kept for its tab, its record and files with it', async () => {
    const { m2, hc } = await keptAtNextStart()
    m2.restoredTabs?.([{ id: CLAUDE_TAB }])
    const done = m2.shutdown()
    expect(done).not.toBeNull()
    await done
    managers.splice(managers.indexOf(m2), 1)
    expect(hc.ended).toBe(true)
    expect(keptOnDisk()).toEqual([])
    expect(removed.map((k) => k.sessionId).sort()).toEqual([CLAUDE_TAB, OTHER_TAB])
  })

  it('the start holds what each session kept for its tab left naming the last run (its status line\'s address file), and nothing of one it ends', async () => {
    await keptAtNextStart({ takeOver: 'both' })
    expect(held.slice().sort((a, b) => a.sessionId.localeCompare(b.sessionId))).toEqual([
      { sessionId: CLAUDE_TAB, provider: 'claude', hookFolder: null },
      { sessionId: OTHER_TAB, provider: 'codex', hookFolder: HOOK_FOLDER },
    ])
  })

  it('a session the start ends is not held', async () => {
    await keptAtNextStart()
    expect(held.map((k) => k.sessionId)).toEqual([CLAUDE_TAB])
    expect(removed.map((k) => k.sessionId)).toEqual([OTHER_TAB])
  })
})

describe('a Claude Code session an update kept running, asked for on another account', () => {
  it('its tab\'s launch names another account (Ask each time, another account picked): not taken over, and the launch that follows ends it first', async () => {
    const { hc } = await updated()
    await startedWith(makeManager())
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE, 'profile-other')).toBeNull()
    expect(logs).toContain(`[session-helper] ${claudeSid}: the kept session runs on another account than tab ${CLAUDE_TAB}'s launch, so the tab starts a new CLI`)
    expect(keptOnDisk()).toContain(`${claudeSid}.json`)
    const holdsBefore = helper.holds()
    spawnAgentPty(claudeTab(CLAUDE_TAB), SHELL, [], agentOpts())
    expect(logs).toContain(`[session-helper] ${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because its tab started a new CLI instead of taking it over`)
    await until(() => hc.ended, 'the kept session to be ended')
    expect(removed.map((k) => k.sessionId)).toContain(CLAUDE_TAB)
    await until(() => helper.holds() === holdsBefore + 1 && freshAttached(claudeSid, hc), 'the new CLI after that end')
  })
})

/**
 * B1d (review:B1c's three findings): while a restored tab
 * is not shown, the session kept for it has its Conductor tool calls served
 * (finding 1), and one whose CLI ends by itself is ended with its record, so
 * the tab, shown, resumes in a new CLI (finding 3). A short wait after Resume
 * first (unseenServeAfterMs; the app's is 3 s): a tab shown within it is
 * taken over without being served first. The launch bindings are a stand-in
 * that answers whether it served (serve) and records what it is told to
 * unbind (unserve); launch-bindings-take-over.test.ts holds the real ones.
 * Every case but one fails on the code before it (restoredTabs took ids
 * alone, and nothing was served or ended for these); 'its tab shown within
 * the wait' passes there by design, since nothing was served at all, and is
 * held by its two mutants (serve with no wait, serve when shown).
 */
describe('B1d: a session kept for a restored tab not shown is served its tool calls, and ended when its CLI ends', () => {
  /** What the stand-in bindings were asked to serve, and told to unserve. */
  let servedUnseen: Array<{ kept: KeptUnseen; cwd: string | undefined }>
  let unserved: string[]
  /** What the stand-in answers: served, or not (the tool host not serving). */
  let serveAnswer: boolean
  beforeEach(() => {
    servedUnseen = []
    unserved = []
    serveAnswer = true
    const bindings = {
      describe: (id: string) => facts[id] ?? { conversation: null, account: null, hookFolder: null },
      remove: (k: KeptLaunch) => { removed.push(k) },
      hold: () => {},
      serve: (kept: KeptUnseen, cwd: string | undefined) => { servedUnseen.push({ kept, cwd }); return serveAnswer },
      unserve: (id: string) => { unserved.push(id) },
    }
    setKeptLaunchBindings(bindings as KeptLaunchBindings)
  })
  /** The kept Claude Code session after a start that follows the update, its keeper attached. */
  async function keptAtNextStart(o: { serveMs?: number; takeOver?: 'both' } = {}): Promise<{ m2: SessionHelperManager; hc: FakeHolder; ho: FakeHolder; stream: number }> {
    const run1 = await updated()
    logs.length = 0
    const m2 = await startedWith(makeManager(o))
    await until(() => !!run1.hc.attached, 'the keeper to attach')
    return { m2, ...run1 }
  }
  const endedBecause = (why: string) => `[session-helper] ${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because ${why}`

  it('finding 1: not shown past the wait, its kept tool stream is served under the tab\'s id (told its tool list may have changed); a call its turn makes reaches the tool host and the answer its CLI; shown, the tab takes it over and the stream is served there again', async () => {
    const { m2, hc, stream } = await keptAtNextStart({ serveMs: 30 })
    expect(hc.attached!.ackedCaps).not.toContain('mcp')
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }, { id: OTHER_TAB }])
    await until(() => served.length === 1, 'the kept stream to be served while the tab is not shown')
    expect(servedUnseen).toEqual([{ kept: { sessionId: CLAUDE_TAB, provider: 'claude', hookFolder: null, folder: CWD, hooks: 'holder' }, cwd: CWD }])
    expect(served[0]).toMatchObject({ id: CLAUDE_TAB, opts: { toolsChanged: true } })
    // A keeper that takes tool streams, and (B1e) hook events: the one its holder queued is taken now.
    expect(hc.attached!.ackedCaps).toContain('mcp')
    expect(hc.attached!.ackedCaps).toContain('hooks')
    await until(() => events.length === 1, 'the queued hook event while the tab is not shown')
    expect(hc.relayTold.filter((t) => t.stream === stream).map((t) => t.t)).toEqual(['mcp.away', 'mcp.back'])
    expect(logs).toContain(`[session-helper] ${CLAUDE_TAB}: its Conductor tools go through its holder while its tab is not shown`)
    expect(logs).toContain(`[session-helper] ${CLAUDE_TAB}: a tool stream is served on its keeper's connection while its tab is not shown, and its CLI is told its tool list may have changed`)
    expect(logs.some((l) => l.includes('served on the take-over\'s connection'))).toBe(false)
    const got: unknown[] = []
    served[0].link.take((m) => { got.push(m) }, () => {})
    hc.relay(stream, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'canvas_review' } })
    await until(() => got.length === 1, 'the call to reach the tool host')
    served[0].link.send({ jsonrpc: '2.0', id: 7, result: { content: [] } })
    await until(() => hc.toolSent.length === 1, 'the answer to reach its CLI')
    // Still kept, nothing ended, nothing unbound.
    expect(hc.ended).toBe(false)
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
    expect(hc.waitingEvents).toEqual([])
    expect(unserved).toEqual([])
    // Shown: its take-over attaches in the keeper's place, with hooks and tools.
    const keeper = hc.attached
    m2.tabShown?.(CLAUDE_TAB)
    const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    expect(taken).not.toBeNull()
    await until(() => !!hc.attached && hc.attached !== keeper && hc.attached.ackedCaps.includes('hooks') && hc.attached.ackedCaps.includes('mcp'), 'the take-over to attach')
    await until(() => served.length === 2, 'the stream to be served on the take-over')
    expect(served[1]).toMatchObject({ id: CLAUDE_TAB, opts: { toolsChanged: true } })
    expect(logs).toContain(`[session-helper] ${CLAUDE_TAB}: a tool stream is served on the take-over's connection, and its CLI is told its tool list may have changed`)
    await until(() => events.length === 1, 'the hook event its holder queued')
    expect(hc.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(ptySpawn).not.toHaveBeenCalled()
    // The take-over's own teardown (its spawn's killPty) clears what serving bound; the manager unbinds nothing more.
    expect(unserved).toEqual([])
    // 2.1.3-beta.38: the record stays, the taken-over session's.
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
  })

  it('both providers kept, each tab restored with its own folder: each is served under its own tab with that tab\'s folder, the Codex one with its kept hook folder and by its own tool functions, not told a tool list changed', async () => {
    const OTHER_CWD = 'D:\\repo'
    const { m2, hc, ho } = await keptAtNextStart({ serveMs: 30, takeOver: 'both' })
    await until(() => !!ho.attached, 'the other keeper to attach')
    // The other tab listed first: a folder taken from the first tab, not each tab's own, gives the Claude Code session the wrong one.
    m2.restoredTabs?.([{ id: OTHER_TAB, cwd: OTHER_CWD }, { id: CLAUDE_TAB, cwd: CWD }])
    await until(() => served.length === 1 && servedOther.length === 1, 'both kept streams to be served while their tabs are not shown')
    expect(servedUnseen).toHaveLength(2)
    expect(servedUnseen).toContainEqual({ kept: { sessionId: CLAUDE_TAB, provider: 'claude', hookFolder: null, folder: CWD, hooks: 'holder' }, cwd: CWD })
    expect(servedUnseen).toContainEqual({ kept: { sessionId: OTHER_TAB, provider: 'codex', hookFolder: HOOK_FOLDER, folder: CWD }, cwd: OTHER_CWD })
    expect(served[0]).toMatchObject({ id: CLAUDE_TAB, opts: { toolsChanged: true } })
    expect(servedOther).toEqual([{ id: OTHER_TAB, opts: undefined }])
    expect(ho.attached!.ackedCaps).toContain('mcp')
    expect(hc.ended || ho.ended).toBe(false)
  })

  // Fix round 5: the start after an update with Save
  // sessions names its tabs at the startup load, before the release notes and
  // so before any tab is in the renderer's store. A hook event or a status
  // line its serving delivered then would reach no tab and be dropped (the
  // store's updateSession skips an id it does not hold), and the hook route's
  // last sequence would stop the take-over from sending it again. So that word
  // only takes the time limit off; the restore's own word arms the serving.
  // The app's own waits (3 s to serve, 5 minutes to take over), under fake
  // timers.
  it('named at the startup load after an update: well past the serve wait nothing is served and no hook route is taken (its event waits in its holder); the restore\'s word then serves it and delivers that event; no time limit throughout', async () => {
    const FIVE_MIN = 5 * 60_000
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try {
      const { m2, hc, stream } = await keptAtNextStart()
      m2.tabsComingBack?.([CLAUDE_TAB, OTHER_TAB])
      // The release notes stay up for 20 minutes.
      await vi.advanceTimersByTimeAsync(20 * 60_000)
      expect(servedUnseen, 'nothing served before the restore').toEqual([])
      expect(served).toEqual([])
      expect(hc.attached!.ackedCaps, 'no hook route taken before the restore').not.toContain('hooks')
      expect(hc.attached!.ackedCaps).not.toContain('mcp')
      expect(events).toEqual([])
      expect(hc.waitingEvents).toHaveLength(1)
      expect(hc.keptStreams.has(stream)).toBe(true)
      expect(hc.ended, 'not ended by the time limit while the release notes are up').toBe(false)
      expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
      // The restore: the tabs are in the store now.
      m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }, { id: OTHER_TAB }])
      await vi.advanceTimersByTimeAsync(4_000)
      await until(() => served.length === 1, 'the kept stream to be served once the restore names its tab')
      expect(servedUnseen).toEqual([{ kept: { sessionId: CLAUDE_TAB, provider: 'claude', hookFolder: null, folder: CWD, hooks: 'holder' }, cwd: CWD }])
      expect(hc.attached!.ackedCaps).toContain('hooks')
      await until(() => events.length === 1, 'the hook event its holder queued, once its tab is in the store')
      expect(hc.waitingEvents).toEqual([])
      // Still no time limit, past the 5 minutes.
      await vi.advanceTimersByTimeAsync(FIVE_MIN + 60_000)
      expect(hc.ended).toBe(false)
      expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
      expect(logs.some((l) => l.includes(`${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended`))).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('its tab shown within the wait (the tab on screen at Resume): nothing is served before its take-over', async () => {
    const { m2, hc } = await keptAtNextStart({ serveMs: 150 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    m2.tabShown?.(CLAUDE_TAB)
    await tick(400)
    expect(servedUnseen).toEqual([])
    expect(served).toEqual([])
    expect(hc.attached!.ackedCaps).not.toContain('mcp')
  })

  it('the bindings answer that it is not served (the tool host is not serving): no keeper takes the tool streams, and its calls wait for the take-over as before', async () => {
    serveAnswer = false
    const { m2, hc, stream } = await keptAtNextStart({ serveMs: 30 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    await until(() => servedUnseen.length === 1, 'the bindings to be asked')
    await tick(150)
    expect(logs).toContain(`[session-helper] ${claudeSid}: tab ${CLAUDE_TAB} is not shown, and its Conductor tool calls wait for its take-over, because the tool host is not serving, or its bindings could not be made`)
    expect(served).toEqual([])
    expect(hc.attached!.ackedCaps).not.toContain('mcp')
    expect(hc.keptStreams.has(stream)).toBe(true)
    expect(hc.ended).toBe(false)
  })

  it('the keeper that takes the tool streams attaches only once the one holding the session is up, so it is the one left attached', async () => {
    const run1 = await updated()
    // The first connection this start makes to the kept holder (its keeper's) is slow.
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const open = helper.openStream
    let first = true
    helper.openStream = async (endpoint) => {
      if (endpoint === run1.hc.endpoint && first) {
        first = false
        await gate
      }
      return open(endpoint)
    }
    const m2 = makeManager({ serveMs: 0 })
    void m2.start(ON)
    setSessionHelper(m2)
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    await until(() => servedUnseen.length === 1, 'the bindings to be asked')
    await tick(100)
    release()
    await until(() => !!run1.hc.attached?.ackedCaps.includes('mcp'), 'the keeper that takes tool streams to attach')
    await until(() => served.length === 1, 'the kept stream to be served')
    await tick(150)
    expect(run1.hc.attached!.ackedCaps).toContain('mcp')
    expect(run1.hc.keptStreams.size).toBe(0)
  })

  it('served, then its tab closed: ended at once, and what serving bound is unbound', async () => {
    const { m2, hc } = await keptAtNextStart({ serveMs: 30 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    await until(() => served.length === 1, 'the kept stream to be served')
    m2.tabClosed?.(CLAUDE_TAB)
    expect(logs).toContain(endedBecause('its tab was closed'))
    expect(unserved).toEqual([CLAUDE_TAB])
    await until(() => hc.ended, 'the kept session to be ended')
    expect(keptOnDisk()).toEqual([])
  })

  it('served, then a normal quit: ended through the keeper that serves it, and what serving bound is unbound', async () => {
    const { m2, hc } = await keptAtNextStart({ serveMs: 30 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    await until(() => served.length === 1, 'the kept stream to be served')
    const done = m2.shutdown()
    expect(done).not.toBeNull()
    await done
    managers.splice(managers.indexOf(m2), 1)
    expect(hc.ended).toBe(true)
    expect(unserved).toEqual([CLAUDE_TAB])
    expect(keptOnDisk()).toEqual([])
  })

  it('finding 3: its CLI ends by itself while its tab is not shown: ended at once with its record and files, nothing is kept for the tab, and the tab, shown, starts a new CLI after that end', async () => {
    const { m2, hc } = await keptAtNextStart()
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    hc.exitChild(0)
    await until(() => logs.includes(endedBecause('its CLI ended before its tab took it over')), 'the kept session to be ended')
    expect(keptOnDisk()).toEqual([])
    expect(removed.map((k) => k.sessionId)).toContain(CLAUDE_TAB)
    expect(unserved).toEqual([CLAUDE_TAB])
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
    await until(() => hc.ended, 'its holder to be ended')
    spawnAgentPty(claudeTab(CLAUDE_TAB), SHELL, [], agentOpts())
    await until(() => freshAttached(claudeSid, hc), 'a new CLI for the tab')
  })

  it('finding 3: its CLI ended before this start (in the gap): the keeper\'s attach reads it over, and it is ended at once', async () => {
    const run1 = await updated()
    run1.hc.exitChild(0)
    logs.length = 0
    await startedWith(makeManager())
    await until(() => logs.includes(endedBecause('its CLI ended before its tab took it over')), 'the kept session to be ended')
    expect(keptOnDisk()).toEqual([])
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).toBeNull()
  })

  it('a kept session taken over and then ending: its tab\'s terminal reads the end, and nothing kept is ended again', async () => {
    const { m2, hc } = await keptAtNextStart({ serveMs: 30 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    await until(() => served.length === 1, 'the kept stream to be served')
    // B1e: the keeper acks hooks too, so the take-over is the connection after it.
    const keeper = hc.attached
    m2.tabShown?.(CLAUDE_TAB)
    const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)!
    let exitCode: number | undefined
    taken.pty.onExit((e) => { exitCode = e.exitCode })
    await until(() => !!hc.attached && hc.attached !== keeper && hc.attached.ackedCaps.includes('hooks'), 'the take-over to attach')
    hc.exitChild(3)
    await until(() => exitCode !== undefined, 'the tab to read the end')
    expect(exitCode).toBe(3)
    expect(logs.some((l) => l.includes('its CLI ended before its tab took it over'))).toBe(false)
    expect(unserved).toEqual([])
  })
})

/**
 * B1e (vm:B1d's notes 3 and 4): a restored tab may stay
 * unseen for a long time while its kept CLI works. From the same wait after
 * Resume as B1d's serving, a kept Claude Code session's hook events reach the
 * app at once (the keeper acks `hooks`, so its holder hands it the queue and
 * each new event): the tab's attention mark and its hook record, and none
 * lost to the holder's queue limit. The take-over goes on from the last event
 * the keeper took, so none is taken twice, and nothing ends that record at the
 * take-over; an end without one ends it, and takes nothing more. Whether a
 * session waits for its tab's take-over is answered through the seam
 * (keptForItsTab: no transcript is bound from what it says until then;
 * launch-bindings-take-over.test.ts holds that gate). The stand-in bindings
 * answer whether they served, as B1d's do.
 */
describe('B1e: a session kept for a restored tab not shown has its hook events taken at once', () => {
  let serveAnswer: boolean
  beforeEach(() => {
    serveAnswer = true
    setKeptLaunchBindings({
      describe: (id: string) => facts[id] ?? { conversation: null, account: null, hookFolder: null },
      remove: (k: KeptLaunch) => { removed.push(k) },
      hold: () => {},
      serve: () => serveAnswer,
      unserve: () => {},
    } as KeptLaunchBindings)
  })
  async function keptAtNextStart(o: { serveMs?: number; startSeq?: number; lost?: number } = {}): Promise<{ m2: SessionHelperManager; hc: FakeHolder }> {
    const run1 = await updated(o.startSeq, o.lost)
    logs.length = 0
    // Run 1's own terminal ended its hook record at the update's kill: only this start's count.
    endedHooks = []
    const m2 = await startedWith(makeManager({ serveMs: o.serveMs }))
    await until(() => !!run1.hc.attached, 'the keeper to attach')
    return { m2, hc: run1.hc }
  }
  /** The seam's answer, read off the module so a case still loads on the code before it. */
  const waitsForTakeOver = (id: string): unknown => (keptSeam as Partial<Record<string, unknown>> as { keptForItsTab?: (id: string) => boolean }).keptForItsTab?.(id)
  const providerKept = (id: string): unknown => (keptSeam as Partial<Record<string, unknown>> as { keptProviderOf?: (id: string) => string | null }).keptProviderOf?.(id)
  const permissionPrompt = { hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' }

  it('gap 1: not shown past the wait, the event its holder queued and each new one (Claude Code asking for approval) reach the app under the tab\'s id before any take-over; shown, the take-over takes only what came after, never one again, and the tab\'s hook record is not ended', async () => {
    const { m2, hc } = await keptAtNextStart({ serveMs: 30 })
    expect(waitsForTakeOver(CLAUDE_TAB)).toBe(true)
    // Per tab: the other tab's Codex session is ended at this start, so nothing waits for it.
    expect(waitsForTakeOver(OTHER_TAB)).toBe(false)
    // Whose it is, for what reads its events before its take-over.
    expect([CLAUDE_TAB, OTHER_TAB].map(providerKept)).toEqual(['claude', null])
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    // The turn's end its holder queued in the gap (seq 1).
    await until(() => events.length === 1, 'the queued hook event while the tab is not shown')
    expect(events[0]).toMatchObject({ id: CLAUDE_TAB, e: { seq: 1, kind: 'Stop' } })
    expect(hc.attached!.ackedCaps).toContain('hooks')
    expect(hc.waitingEvents).toEqual([])
    expect(logs).toContain(`[session-helper] ${CLAUDE_TAB}: its hook events go through its holder while its tab is not shown`)
    // Claude Code stops at its own approval question: at once, not at the take-over.
    hc.hookEvent('Notification', permissionPrompt)
    await until(() => events.length === 2, 'the approval question while the tab is not shown')
    expect(events[1]).toMatchObject({ id: CLAUDE_TAB, e: { seq: 2, kind: 'Notification' } })
    expect(waitsForTakeOver(CLAUDE_TAB)).toBe(true)
    expect(waitsForTakeOver(OTHER_TAB)).toBe(false)
    // Shown: the take-over attaches in the keeper's place.
    const keeper = hc.attached
    m2.tabShown?.(CLAUDE_TAB)
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).not.toBeNull()
    expect(waitsForTakeOver(CLAUDE_TAB)).toBe(false)
    expect(providerKept(CLAUDE_TAB)).toBeNull()
    await until(() => !!hc.attached && hc.attached !== keeper && hc.attached.ackedCaps.includes('hooks') && hc.attached.ackedCaps.includes('mcp'), 'the take-over to attach')
    // One the keeper took, sent again (section 15: the app drops a seq it has seen), then the next.
    hc.sendEvent({ t: 'event', seq: 2, kind: 'Notification', payload: permissionPrompt })
    hc.hookEvent('Stop', { hook_event_name: 'Stop', session_id: CONV })
    await until(() => events.length >= 3, 'the event after the take-over')
    await tick(50)
    expect(events.map((x) => [x.id, x.e.seq])).toEqual([[CLAUDE_TAB, 1], [CLAUDE_TAB, 2], [CLAUDE_TAB, 3]])
    expect(endedHooks).toEqual([])
  })

  // CLIC40 (2.1.3-beta.40), the owner's log of the beta.39 update: "16734 hook
  // event(s) missing before PostToolUse #16735 ... 16734 not accounted for".
  // The new app counted from 0 while the session's own numbering went on, so
  // the first event after the attach was read as a loss of every event before
  // it. The first event after an attach sets the count; a real gap after it is
  // still said. Nothing else reads the first number as a loss: the signals
  // module (session-signals/hooks.ts helperHookEvent) never reads `seq`. The
  // holder's own count of what it dropped just before an event (the frame's
  // `lost`, most likely while no app was attached) is real, so the first
  // event's count is set `lost` below its number: with none nothing is said,
  // with some the line says them, as "N lost by its holder" (the keeper's
  // first event and a take-over's with no keeper before it, both below).
  // Mutants: the count not set by the first event (the first case fails);
  // every gap silenced (the later cases fail); the first event's `lost`
  // dropped (the two `lost` cases fail); the count set only for an unseen
  // keeper (the direct take-over case fails).
  const missing = (): string[] => logs.filter((l) => l.includes('hook event(s) missing'))

  it('a session that went on numbering while the app was away: the first event after the attach, at any number, says nothing; a jump after it is said, with the right count', async () => {
    const { m2, hc } = await keptAtNextStart({ serveMs: 30, startSeq: 16733 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    await until(() => events.length === 1, 'the event its holder queued while the app was away')
    expect(events[0]).toMatchObject({ id: CLAUDE_TAB, e: { seq: 16734, kind: 'Stop' } })
    expect(missing(), 'the first event sets the count: no gap of 16733').toEqual([])
    hc.hookEvent('Notification', permissionPrompt)
    await until(() => events.length === 2, 'the next event')
    expect(events[1]).toMatchObject({ e: { seq: 16735 } })
    expect(missing(), 'an event in step with the count says nothing').toEqual([])
    // Four events the app never took (16736 to 16739), then the next: a real gap, counted from the first.
    hc.seq = 16739
    hc.hookEvent('Stop', { hook_event_name: 'Stop', session_id: CONV })
    await until(() => events.length === 3, 'the event after the jump')
    expect(events[2]).toMatchObject({ e: { seq: 16740 } })
    expect(missing()).toEqual([`[session-helper] ${CLAUDE_TAB}: 4 hook event(s) missing before Stop #16740: 0 dropped here while its hook route was off, 0 lost by its holder, 4 not accounted for`])
  })

  it('the first event carries the holder\'s own count of what it dropped: the line still says them, as lost by its holder, and no more', async () => {
    // Events 16731 to 16733 were dropped by the holder's full queue while no app was there; 16734 is the first the app reads.
    const { m2 } = await keptAtNextStart({ serveMs: 30, startSeq: 16733, lost: 3 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    await until(() => events.length === 1, 'the event its holder queued while the app was away')
    expect(events[0]).toMatchObject({ id: CLAUDE_TAB, e: { seq: 16734, kind: 'Stop', lost: 3 } })
    expect(missing()).toEqual([`[session-helper] ${CLAUDE_TAB}: 3 hook event(s) missing before Stop #16734: 0 dropped here while its hook route was off, 3 lost by its holder, 0 not accounted for`])
  })

  it('a tab shown at once, taken over with no keeper before it (the commoner restart): its first event, at any number, says nothing, a jump after it is said, and a first event that carries a loss says it', async () => {
    const { hc } = await keptAtNextStart({ startSeq: 16733 })
    const keeper = hc.attached
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).not.toBeNull()
    await until(() => !!hc.attached && hc.attached !== keeper && hc.attached.ackedCaps.includes('hooks'), 'the take-over to attach')
    await until(() => events.length === 1, 'the event its holder queued')
    expect(events[0]).toMatchObject({ id: CLAUDE_TAB, e: { seq: 16734 } })
    expect(missing(), 'no keeper, no count: the first event sets it').toEqual([])
    hc.hookEvent('Stop', { hook_event_name: 'Stop', session_id: CONV })
    await until(() => events.length === 2, 'the next event')
    expect(missing(), 'in step with the count').toEqual([])
    // Two the app never took (16736, 16737), then 16738.
    hc.seq = 16737
    hc.hookEvent('Stop', { hook_event_name: 'Stop', session_id: CONV })
    await until(() => events.length === 3, 'the event after the jump')
    expect(missing()).toEqual([`[session-helper] ${CLAUDE_TAB}: 2 hook event(s) missing before Stop #16738: 0 dropped here while its hook route was off, 0 lost by its holder, 2 not accounted for`])
  })

  it('the same take-over with no keeper, the first event carrying the holder\'s loss: the line says it and nothing is left unaccounted for', async () => {
    const { hc } = await keptAtNextStart({ startSeq: 16733, lost: 2 })
    const keeper = hc.attached
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).not.toBeNull()
    await until(() => !!hc.attached && hc.attached !== keeper && hc.attached.ackedCaps.includes('hooks'), 'the take-over to attach')
    await until(() => events.length === 1, 'the event its holder queued')
    expect(missing()).toEqual([`[session-helper] ${CLAUDE_TAB}: 2 hook event(s) missing before Stop #16734: 0 dropped here while its hook route was off, 2 lost by its holder, 0 not accounted for`])
  })

  it('the take-over after the keeper goes on from the keeper\'s count: the keeper\'s first event set it, so a real gap after the take-over is still said, and none is said for the first', async () => {
    const { m2, hc } = await keptAtNextStart({ serveMs: 30, startSeq: 16733 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    await until(() => events.length === 1, 'the queued event')
    const keeper = hc.attached
    m2.tabShown?.(CLAUDE_TAB)
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).not.toBeNull()
    await until(() => !!hc.attached && hc.attached !== keeper && hc.attached.ackedCaps.includes('hooks'), 'the take-over to attach')
    hc.hookEvent('Stop', { hook_event_name: 'Stop', session_id: CONV })
    await until(() => events.length === 2, 'the event after the take-over')
    expect(events[1]).toMatchObject({ e: { seq: 16735 } })
    expect(missing(), 'in step with the keeper\'s count').toEqual([])
    // Two the app never took (16736, 16737), then 16738.
    hc.seq = 16737
    hc.hookEvent('Stop', { hook_event_name: 'Stop', session_id: CONV })
    await until(() => events.length === 3, 'the event after the jump')
    expect(missing()).toEqual([`[session-helper] ${CLAUDE_TAB}: 2 hook event(s) missing before Stop #16738: 0 dropped here while its hook route was off, 0 lost by its holder, 2 not accounted for`])
  })

  it('the bindings answer that it is not served (the tool host is not serving): its hook events still reach the app while its tab is not shown; its tool streams wait for the take-over', async () => {
    serveAnswer = false
    const { m2, hc } = await keptAtNextStart({ serveMs: 30 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    await until(() => events.length === 1, 'the queued hook event while the tab is not shown')
    expect(hc.attached!.ackedCaps).toContain('hooks')
    expect(hc.attached!.ackedCaps).not.toContain('mcp')
    expect(served).toEqual([])
    expect(hc.keptStreams.size).toBe(1)
  })

  it('served, then its tab closed: the tab\'s hook record is ended with it, and an event its keeper still reads is not taken', async () => {
    const { m2, hc } = await keptAtNextStart({ serveMs: 30 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    await until(() => events.length === 1, 'the queued hook event while the tab is not shown')
    m2.tabClosed?.(CLAUDE_TAB)
    expect(endedHooks).toEqual([CLAUDE_TAB])
    expect(waitsForTakeOver(CLAUDE_TAB)).toBe(false)
    hc.hookEvent('Stop', { hook_event_name: 'Stop', session_id: CONV })
    await until(() => hc.ended, 'the kept session to be ended')
    await tick(50)
    expect(events).toHaveLength(1)
  })

  it('its tab shown within the wait (the tab on screen at Resume): its hook events wait in its holder for the take-over, as before', async () => {
    const { m2, hc } = await keptAtNextStart({ serveMs: 150 })
    m2.restoredTabs?.([{ id: CLAUDE_TAB, cwd: CWD }])
    m2.tabShown?.(CLAUDE_TAB)
    await tick(400)
    expect(events).toEqual([])
    expect(hc.attached!.ackedCaps).not.toContain('hooks')
    expect(hc.waitingEvents).toHaveLength(1)
    expect(waitsForTakeOver(CLAUDE_TAB)).toBe(true)
  })
})

// #936: from the event its holder queued, by the real manager, the real hook
// signals and the real attention source, to the mark on the card. The wiring
// (whose session an event is of; what goes when a kept one is over) is the
// app's own, cut from its files.
describe('a Codex session kept for its tab: its turn\'s end and its question, before the take-over and after it', () => {
  const src = (f: string): string => readFileSync(join(__dirname, '../../../src/main', f), 'utf8').replace(/\r\n/g, '\n')
  const INDEX = src('index.ts')
  const WIRING = src('session-helper/app-wiring.ts')
  const SOURCE = 'startAttentionSource('
  const providers = { codex: new CodexProvider(), claude: new ClaudeProvider() } as Record<string, unknown>
  const WAIT_MS = new CodexProvider().attentionHooks!.waitingMarkAfterTurnMs!
  let runs: Record<string, string>
  let heard: Array<[string, string]>
  let timers: Array<{ cb: () => void; ms: number; cleared: boolean }>
  const waitIsOver = (): void => { for (const t of timers.splice(0)) if (!t.cleared) t.cb() }
  const codexHooks: HelperHookDeps = {
    taking: () => true, kinds: () => CODEX_HOOK_EVENTS, byLaunch: true, keptOnGateway: true, ended: () => {},
    event: (id, e) => { heard.push([id, e.kind]); hookEvent(feedEntryOf(id, e.kind, e.payload), 'helper') },
  }
  const names = { providerOfSession: (id: string) => runs[id] ?? null }

  beforeEach(() => {
    _resetHookSignalsForTest()
    _resetAttentionSourceForTest()
    helper.holderCaps = ['core', 'local', 'hooks', 'mcp', 'status']
    otherHooks = codexHooks
    runs = {}
    heard = []
    told.length = 0
    timers = []
    setKeptLaunchBindings({ describe: (id) => facts[id] ?? { conversation: null, account: null, hookFolder: null }, remove: (k) => { removed.push(k) }, hold: () => {}, serve: () => true, unserve: () => {} } as KeptLaunchBindings)
    const { assistantOf } = runCut<{ assistantOf: (id: string) => never }>(block(INDEX, INDEX.indexOf(SOURCE) + SOURCE.length), {
      ...names,
      gatewayTokenProvider: () => null, // its hooks go through its holder: no token is written for it
      keptProviderOf: keptSeam.keptProviderOf,
      tryGetProvider: (id: string) => providers[id] ?? null,
    })
    startAttentionSource({
      assistantOf,
      setTimer: (cb, ms) => { const t = { cb, ms, cleared: false }; timers.push(t); return t as never },
      clearTimer: (h) => { (h as never as { cleared: boolean }).cleared = true },
    })
  })
  afterEach(() => { _resetAttentionSourceForTest(); _resetHookSignalsForTest() })

  async function kept(kind = 'Stop', payload: Record<string, unknown> = {}): Promise<{ m2: SessionHelperManager; ho: FakeHolder }> {
    const { ho } = await updated()
    ho.hookEvent(kind as never, { hook_event_name: kind, session_id: OTHER_CONV, ...payload })
    heard = []
    const at = WIRING.indexOf('new SessionHelperManager(')
    expect(at).toBeGreaterThan(0)
    const { keptOver } = runCut<{ keptOver: (id: string) => void }>(block(WIRING, at + 'new SessionHelperManager('.length), { ...names, letGoAtKeptEnd, process: { pid: 1, execPath: '' } })
    const m2 = await startedWith(makeManager({ takeOver: 'both', serveMs: 30, keptOver }))
    await until(() => !!ho.attached, 'the keeper')
    m2.restoredTabs?.([{ id: OTHER_TAB, cwd: CWD }])
    await until(() => heard.length === 1, 'the event its holder queued')
    expect(keptSeam.keptProviderOf(OTHER_TAB)).toBe('codex')
    return { m2, ho }
  }
  const cliEnds = async (ho: FakeHolder): Promise<void> => {
    ho.exitChild(0)
    await until(() => logs.some((l) => l.includes('its CLI ended before its tab took it over')), 'its end')
  }
  const asks = { tool_name: 'Bash', tool_input: { command: 'x' } }

  it('the turn that ended while no app ran is heard before the take-over: one wait, one mark after it, and the event is not taken again', async () => {
    const { m2, ho } = await kept()
    expect(timers.map((t) => t.ms)).toEqual([WAIT_MS])
    expect(heldRows(OTHER_TAB)).toEqual(['idleMarks'])
    const keeper = ho.attached
    m2.tabShown?.(OTHER_TAB)
    expect(takeKeptSession(OTHER_TAB, 'codex', SIZE, 'acct-7')).not.toBeNull()
    runs[OTHER_TAB] = 'codex'
    await until(() => !!ho.attached && ho.attached !== keeper && ho.attached.ackedCaps.includes('hooks'), 'the take-over')
    expect(keptSeam.keptProviderOf(OTHER_TAB)).toBeNull()
    await tick(40)
    expect(heard).toEqual([[OTHER_TAB, 'Stop']])
    waitIsOver()
    expect(told).toEqual([[OTHER_TAB, true]])
    expect(timers).toEqual([])
  })

  it('the wait is over while the tab is still not shown: one mark, which stays when its CLI ends, as any finished turn\'s does', async () => {
    const { ho } = await kept()
    waitIsOver()
    expect(told).toEqual([[OTHER_TAB, true]])
    await cliEnds(ho)
    expect(told).toEqual([[OTHER_TAB, true]])
  })

  it('its tab closed within the wait: nothing is kept of it and no mark comes', async () => {
    const { m2 } = await kept()
    expect(idleMarks.has(OTHER_TAB)).toBe(true)
    m2.tabClosed?.(OTHER_TAB)
    expect(idleMarks.has(OTHER_TAB)).toBe(false)
    waitIsOver()
    expect(told).toEqual([])
  })

  it('its CLI ended within the wait: the same', async () => {
    const { ho } = await kept()
    expect(idleMarks.has(OTHER_TAB)).toBe(true)
    await cliEnds(ho)
    expect(idleMarks.has(OTHER_TAB)).toBe(false)
    waitIsOver()
    expect(told).toEqual([])
  })

  it('it asks, and its CLI ends before its tab takes it over: the question goes with it', async () => {
    const { ho } = await kept('PermissionRequest', asks)
    expect(told).toEqual([[OTHER_TAB, true]])
    expect(pendingQuestions.has(OTHER_TAB)).toBe(true)
    await cliEnds(ho)
    expect(pendingQuestions.has(OTHER_TAB)).toBe(false)
    expect(heldRows(OTHER_TAB)).toEqual([])
    expect(told).toEqual([[OTHER_TAB, true], [OTHER_TAB, false]])
  })

  it('it asks, and is ended on the Machines page: the question goes with it', async () => {
    const { m2, ho } = await kept('PermissionRequest', asks)
    expect(pendingQuestions.has(OTHER_TAB)).toBe(true)
    const cameBack = async () => (await m2.handoverOutcomes([{ id: OTHER_TAB, terminal: false }])).get(OTHER_TAB)
    expect(await cameBack()).toBe('kept')
    expect(await m2.endSession(otherSid)).toMatchObject({ ok: true })
    expect(await cameBack()).toBeUndefined()
    expect(ho.ended).toBe(true)
    expect(keptSeam.keptProviderOf(OTHER_TAB)).toBeNull()
    expect(pendingQuestions.has(OTHER_TAB)).toBe(false)
    expect(told).toEqual([[OTHER_TAB, true], [OTHER_TAB, false]])
  })

  it('its tab runs another assistant by the time it ends: its own question went at that start, and the one asked there since stays', async () => {
    const { ho } = await kept('PermissionRequest', asks)
    // What the tab's start does before it starts anything (pty-manager.ts; launch-bindings-take-over.test.ts runs it).
    letGoAtNewRun(OTHER_TAB, false, undefined)
    expect(told).toEqual([[OTHER_TAB, true], [OTHER_TAB, false]])
    runs[OTHER_TAB] = 'claude'
    hookEvent(feedEntryOf(OTHER_TAB, 'PermissionRequest', { hook_event_name: 'PermissionRequest', session_id: CONV, tool_name: 'Write', tool_input: { file_path: 'y' } }), 'gateway')
    await cliEnds(ho)
    expect(pendingQuestions.get(OTHER_TAB)?.map((q) => q.tool)).toEqual(['Write'])
    expect(told).toEqual([[OTHER_TAB, true], [OTHER_TAB, false], [OTHER_TAB, true]])
  })

  it('a start of its tab ends it: that start has let go already, so nothing is let go of a second time', async () => {
    const over: string[] = []
    await updated()
    const m2 = await startedWith(makeManager({ takeOver: 'both', keptOver: (tab) => { over.push(tab) } }))
    m2.restoredTabs?.([{ id: OTHER_TAB, cwd: CWD }])
    await until(() => keptSeam.keptProviderOf(OTHER_TAB) !== null, 'the session to be kept')
    spawnAgentPty(otherTab(OTHER_TAB), SHELL, [], agentOpts())
    expect(logs.some((l) => l.includes('its tab started a new CLI instead of taking it over'))).toBe(true)
    expect(over).toEqual([])
  })
})
