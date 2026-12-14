/**
 * 2.1.3-beta.38 (crash recovery phase 3, "Sessions outlive the app", PR 1):
 * a start after a run that did not quit (the running mark is there: a crash,
 * or the app ended in Task Manager) keeps every held agent session whose
 * record its launch wrote and whose holder still runs for its tab, and the
 * tab takes it over exactly as after an update: the same holder and CLI, no
 * launch, on the account it ran on. No limit is armed for it (its tab comes
 * back at once; the renderer restores it with nothing asked). The ones still
 * ended, each with its reason logged and its tab offered resumed: its holder
 * is gone; its provider has no take-over; the agent sessions' setting is off
 * now; not on Windows; its tab is not among the saved tabs, judged only when
 * the saved file reads. When it is missing or does not read, the records
 * decide, and the session load answers their tab entries (tabsFromRecords).
 *
 * Mutants each turns a case here red: end sessions on a crash mark (the first
 * case); arm the 5-minute limit after a crash (the limit case); let the
 * records override a saved file that reads (the saved-file case); one tab
 * sentence for a take-over that cannot attach, after a crash and after an
 * update alike (the cannot-attach case).
 *
 * The second provider is named through the provider list, not by name.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'

const ptySpawn = vi.hoisted(() => vi.fn())
vi.mock('node-pty', () => ({ spawn: ptySpawn }))

import { HELPER_SENTENCES, SessionHelperManager, setSessionHelper, spawnAgentPty, type HelperHookDeps, type HelperToolDeps } from '../../../src/main/session-helper/manager'
import * as keptSeam from '../../../src/main/sessions/kept-launches'
import { setKeptLaunchBindings, takeKeptSession, type KeptLaunch, type KeptLaunchFacts } from '../../../src/main/sessions/kept-launches'
import { heldAgentSessionId } from '../../../src/main/session-helper/protocol'
import { PROVIDER_IDS, type ProviderId } from '../../../src/shared/providers/ids'
import { FakeHelper, type FakeHolder } from './session-helper-fake-holder'

const OTHER = PROVIDER_IDS.find((p) => p !== 'claude') as ProviderId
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
function fakeDirect(): IPty {
  return { pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} } as unknown as IPty
}

const CLAUDE_TAB = 'abcdef0123456789abcdee31'
const OTHER_TAB = 'abcdef0123456789abcdee32'
const CONV = '019dd000-0001-7000-8000-00000000003a'
const OTHER_CONV = '019dd000-0002-7000-8000-00000000003b'
const ACCOUNT_A = 'profile-abcd1234-0a1b2c'
const ACCOUNT_B = 'acct-8'
const claudeSid = heldAgentSessionId(CLAUDE_TAB, 'claude')
const otherSid = heldAgentSessionId(OTHER_TAB, OTHER)
const ON_AGENTS = { atStartup: true, plain: false, agents: true }
const SIZE = { cols: 120, rows: 30 }
const CLAUDE_ENTRY = { id: CLAUDE_TAB, label: 'Claude', workingDirectory: CWD, color: '#89b4fa', sessionType: 'local', provider: 'claude', profileId: ACCOUNT_A }
const OTHER_ENTRY = { id: OTHER_TAB, label: 'Other', workingDirectory: CWD, color: '#a6e3a1', sessionType: 'local', provider: OTHER, providerAccountId: ACCOUNT_B }

let dir: string
let bundled: string
let root: string
let helper: FakeHelper
let logs: string[]
let facts: Record<string, KeptLaunchFacts>
let removed: KeptLaunch[]
let savedTabs: ReadonlySet<string> | null
const managers: SessionHelperManager[] = []
const starts: Promise<unknown>[] = []
const gone = new WeakSet<SessionHelperManager>()

const claudeTools = (): HelperToolDeps => ({ serve: () => true, serving: () => true, useRelayConfig: () => 'switched', listsAgain: true })
const otherTools = (): HelperToolDeps => ({ serve: () => true, serving: () => true, relayLaunch: (_id, launch) => ({ args: typeof launch.args === 'string' ? launch.args : [...launch.args] }) })
const hooks: HelperHookDeps = { taking: () => true, useHelperHooks: () => 'switched', event: () => {}, ended: () => {} }

function makeManager(o: { takeOver?: 'both' | 'claude'; waitMs?: number; platform?: NodeJS.Platform } = {}): SessionHelperManager {
  let self: SessionHelperManager | undefined
  const alive = () => { if (self && gone.has(self)) throw new Error('this app is gone') }
  const m = new SessionHelperManager({
    platform: o.platform ?? 'win32', root, bundled,
    exec: async (file, args) => { alive(); return helper.exec(file, args) },
    openStream: async (endpoint) => { alive(); return helper.openStream(endpoint) },
    spawnDirect: (file, args, opts) => ptySpawn(file, args, opts),
    conptySource: () => null,
    ...(o.platform && o.platform !== 'win32' ? { checkEndpointFolder: () => null } : {}),
    log: (l) => logs.push(l),
    hooks: { claude: hooks },
    tools: { claude: claudeTools(), [OTHER]: otherTools() },
    takeOver: o.takeOver === 'claude' ? { claude: true as const } : { claude: true as const, [OTHER]: true as const },
    savedTabs: () => savedTabs,
    ...(o.waitMs !== undefined ? { keptTakeOverWaitMs: o.waitMs } : {}),
  })
  self = m
  managers.push(m)
  const start = m.start.bind(m)
  m.start = (opts) => { const p = start(opts); starts.push(p); return p }
  return m
}

async function startedWith(m: SessionHelperManager, o = ON_AGENTS): Promise<SessionHelperManager> {
  await m.start(o)
  await until(() => m.serviceState().state === 'ready', 'the helper to be ready')
  setSessionHelper(m)
  return m
}

/** The app is gone without a quit (a crash, or ended in Task Manager): its
 *  running mark stays, and every connection to a holder drops. A process that
 *  is gone removes nothing: its terminals, which in this test live on and see
 *  their connections drop, cannot touch its files either. */
function crash(m: SessionHelperManager): void {
  managers.splice(managers.indexOf(m), 1)
  gone.add(m)
  const dead = m as unknown as Record<string, unknown>
  dead.removeKeptRecord = () => {}
  dead.writeLaunchRecord = () => {}
  setSessionHelper(null)
  for (const h of helper.holders.values()) h.dropAll()
}

const keptDir = () => join(root, 'kept')
const keptOnDisk = (): string[] => (existsSync(keptDir()) ? readdirSync(keptDir()).filter((n) => n.endsWith('.json')).sort() : [])
const readKept = (sid: string) => JSON.parse(readFileSync(join(keptDir(), `${sid}.json`), 'utf8')) as Record<string, unknown>

beforeEach(() => {
  ptySpawn.mockReset()
  ptySpawn.mockImplementation(() => fakeDirect())
  dir = mkdtempSync(join(tmpdir(), 'aicc-helper-crash-keep-'))
  mkdirSync(join(dir, 'install', 'helper'), { recursive: true })
  bundled = join(dir, 'install', 'helper', 'aicc-helper.exe')
  writeFileSync(bundled, 'MZ the installed helper')
  root = join(dir, 'user', 'helper')
  helper = new FakeHelper()
  logs = []
  removed = []
  savedTabs = new Set([CLAUDE_TAB, OTHER_TAB])
  facts = {
    [CLAUDE_TAB]: { conversation: CONV, account: ACCOUNT_A, hookFolder: null },
    [OTHER_TAB]: { conversation: OTHER_CONV, account: ACCOUNT_B, hookFolder: null },
  }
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
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 })
})

/** Run 1: a Claude Code tab and a tab of the other provider through their
 *  holders, saved, each with its record (its tab entry in it); then the app
 *  is gone without a quit. */
async function crashedWithTwo(): Promise<{ hc: FakeHolder; ho: FakeHolder }> {
  const m1 = await startedWith(makeManager())
  spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
  spawnAgentPty({ sessionId: OTHER_TAB, kind: OTHER }, SHELL, [], agentOpts())
  await until(() => !!helper.holders.get(claudeSid)?.attached && !!helper.holders.get(otherSid)?.attached, 'both sessions to attach')
  m1.noteSavedTabs([CLAUDE_ENTRY, OTHER_ENTRY])
  await until(() => keptOnDisk().length === 2 && !!readKept(claudeSid).tab && !!readKept(otherSid).tab, 'both records, with their tabs')
  const hc = helper.holders.get(claudeSid)!
  const ho = helper.holders.get(otherSid)!
  hc.output('written before the crash\r\n')
  crash(m1)
  await until(() => hc.conns.size === 0 && ho.conns.size === 0, 'run 1 to be gone')
  hc.output('written while no app was there\r\n')
  expect(existsSync(join(root, 'app-running.json')), 'the running mark the crash left').toBe(true)
  return { hc, ho }
}

const keptLine = (sid: string, provider: string, tab: string) =>
  (l: string) => l.startsWith(`[session-helper] ${sid}: the last run held this ${provider} session of tab ${tab} when it did not quit`) && l.endsWith('it is kept for its tab to take over')
const endedLine = (sid: string, why: string) =>
  (l: string) => l.startsWith(`[session-helper] ${sid}: the last run held this`) && l.endsWith(`it is ended, and its tab resumes the conversation as before, because ${why}`)

describe('a start after a crash keeps the live sessions and their tabs take them back (2.1.3-beta.38)', () => {
  it('with the running mark and two held sessions with records, the start ends neither, and each is taken over by its tab on its own account, with no launch', async () => {
    const { hc, ho } = await crashedWithTwo()
    const holdsBefore = helper.holds()
    logs.length = 0
    const m2 = makeManager()
    void m2.start(ON_AGENTS)
    setSessionHelper(m2)
    // Decided at once, before any tab can start.
    expect(logs.some(keptLine(claudeSid, 'claude', CLAUDE_TAB))).toBe(true)
    expect(logs.some(keptLine(otherSid, OTHER, OTHER_TAB))).toBe(true)
    expect(logs).toContain('[session-helper] the app did not quit normally; 0 held terminal(s) may be shown again, 2 agent session(s) are kept for their tabs to take over, and 0 agent session(s) it held are ended')
    // The restore notice and the window's split read both as kept.
    const outcomes = await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false }, { id: OTHER_TAB, terminal: false }], 50)
    expect([...outcomes]).toEqual([[CLAUDE_TAB, 'kept'], [OTHER_TAB, 'kept']])
    // The window's own question at its load (atStart) too: after a crash its tabs come back at once.
    const atLoad = await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false, atStart: true }, { id: OTHER_TAB, terminal: false, atStart: true }], 50)
    expect([...atLoad]).toEqual([[CLAUDE_TAB, 'kept'], [OTHER_TAB, 'kept']])
    // Each tab takes its session over, on the account it ran on.
    const takenClaude = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    const takenOther = takeKeptSession(OTHER_TAB, OTHER, SIZE, ACCOUNT_B)
    expect(takenClaude).not.toBeNull()
    expect(takenOther).not.toBeNull()
    expect(takenClaude!.kept).toMatchObject({ conversation: CONV, account: ACCOUNT_A, folder: CWD })
    expect(takenOther!.kept).toMatchObject({ conversation: OTHER_CONV, account: ACCOUNT_B, folder: CWD })
    // The beta.38 merge's follow-up: the seam says it was a crash's keep, so the launch bindings' own log line
    // (launch-bindings.ts takeOverKeptLaunch) words it as this one does. Mutant: drop the flag from the answer: red.
    expect(takenClaude!.afterCrash).toBe(true)
    expect(takenOther!.afterCrash).toBe(true)
    const shown: string[] = []
    takenClaude!.pty.onData((d) => shown.push(d))
    await until(() => !!hc.attached?.ackedCaps.includes('mcp') && !!ho.attached?.ackedCaps.includes('mcp'), 'both take-overs to attach')
    await until(() => shown.join('').includes('written while no app was there'), 'the replay')
    expect(helper.holds(), 'no new holder: the same CLIs').toBe(holdsBefore)
    expect(hc.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(ho.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(ptySpawn).not.toHaveBeenCalled()
    expect(hc.ended || ho.ended).toBe(false)
    expect(removed).toEqual([])
    // Fix round 1 (review NIT): the take-over's log line says the last run did not quit, not that an update kept it.
    expect(logs).toContain(`[session-helper] ${claudeSid}: tab ${CLAUDE_TAB} takes over the claude session the last run held when it did not quit, with no launch (conversation ${CONV}, account ${ACCOUNT_A}, hook folder none)`)
    // Their records stay: a crash from here keeps them again.
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`, `${otherSid}.json`].sort())
  })

  it('a crash\'s take-over that cannot attach (its holder went after the keeper attached): the tab says the last run held it, not that an update kept it, and exits 1 with nothing started', async () => {
    const { hc } = await crashedWithTwo()
    await startedWith(makeManager())
    await until(() => !!hc.attached, 'the keeper to attach')
    const holdsBefore = helper.holds()
    hc.vanish()
    const taken = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    expect(taken).not.toBeNull()
    expect(taken!.afterCrash).toBe(true)
    const shown: string[] = []
    let exitCode: number | undefined
    taken!.pty.onData((d) => shown.push(d))
    taken!.pty.onExit((e) => { exitCode = e.exitCode })
    await until(() => exitCode !== undefined, 'the take-over to end')
    // The tab's own sentence is chosen by what kept the session (the manager's takeOverKept, as its log line is):
    // after a crash no update kept it. Mutant: one sentence for both: red.
    expect(shown.join('')).toContain('[The session the last run held could not be shown again here, so it was ended. Restart this tab to resume its conversation.]')
    expect(shown.join('')).not.toContain(HELPER_SENTENCES.agentNotTakenOver)
    expect(HELPER_SENTENCES.agentNotTakenOverAfterCrash).toBe('[The session the last run held could not be shown again here, so it was ended. Restart this tab to resume its conversation.]')
    expect(exitCode).toBe(1)
    expect(ptySpawn).not.toHaveBeenCalled()
    expect(helper.holds()).toBe(holdsBefore)
  })

  it('no limit is armed after a crash: with the limit cut to 30 ms and ten times that waited, with the window not loaded, none is ended', async () => {
    const { hc, ho } = await crashedWithTwo()
    await startedWith(makeManager({ waitMs: 30 }))
    await tick(300)
    expect(hc.ended).toBe(false)
    expect(ho.ended).toBe(false)
    expect(logs.some((l) => l.includes('did not take it over within'))).toBe(false)
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).not.toBeNull()
    expect(takeKeptSession(OTHER_TAB, OTHER, SIZE, ACCOUNT_B)).not.toBeNull()
  })

  it('Don\'t open on the rest ends none: the live tabs restored first, then the open set saved', async () => {
    const { hc, ho } = await crashedWithTwo()
    const m2 = await startedWith(makeManager({ waitMs: 30 }))
    keptSeam.keptTabsRestored([{ id: CLAUDE_TAB, cwd: CWD }, { id: OTHER_TAB, cwd: CWD }])
    // Don't open's save of the tabs open now (session-persistence.ts persistAfterDontOpen).
    m2.noteSavedTabs([CLAUDE_ENTRY, OTHER_ENTRY])
    m2.tabsLoaded(new Set([CLAUDE_TAB, OTHER_TAB]))
    await tick(200)
    expect(hc.ended).toBe(false)
    expect(ho.ended).toBe(false)
  })

  it('a closed tab ends its own session, and only that one', async () => {
    const { hc, ho } = await crashedWithTwo()
    await startedWith(makeManager())
    keptSeam.keptTabClosed(CLAUDE_TAB)
    await until(() => hc.ended, 'the closed tab\'s session to end')
    expect(logs).toContain(`[session-helper] ${claudeSid}: the session kept for tab ${CLAUDE_TAB} to take over is ended, because its tab was closed`)
    expect(ho.ended).toBe(false)
    expect(takeKeptSession(OTHER_TAB, OTHER, SIZE, ACCOUNT_B)).not.toBeNull()
  })

  it('one holder gone beside a live one: the live one is kept, the other ended and offered resumed (the notice reads it stopped)', async () => {
    const { hc, ho } = await crashedWithTwo()
    ho.vanish()
    rmSync(join(root, 'store', `${ho.sid}.json`), { force: true })
    logs.length = 0
    const m2 = await startedWith(makeManager())
    expect(logs.some(endedLine(otherSid, "its holder's record is not in the store (its holder ended)"))).toBe(true)
    expect(logs.some(keptLine(claudeSid, 'claude', CLAUDE_TAB))).toBe(true)
    const outcomes = await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false }, { id: OTHER_TAB, terminal: false }], 50)
    expect(outcomes.get(CLAUDE_TAB)).toBe('kept')
    expect(outcomes.get(OTHER_TAB)).toBe('stopped')
    expect(takeKeptSession(OTHER_TAB, OTHER, SIZE, ACCOUNT_B)).toBeNull()
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).not.toBeNull()
    expect(hc.ended).toBe(false)
  })

  it('the saved file missing: the records decide, both are kept, and the session load answers both tabs from the records', async () => {
    await crashedWithTwo()
    savedTabs = null
    const m2 = await startedWith(makeManager())
    expect(logs.some(keptLine(claudeSid, 'claude', CLAUDE_TAB))).toBe(true)
    expect(logs.some(keptLine(otherSid, OTHER, OTHER_TAB))).toBe(true)
    const tabs = m2.tabsFromRecords()
    expect(tabs.map((r) => r.label).sort()).toEqual([CLAUDE_TAB, OTHER_TAB].sort())
    expect(tabs.find((r) => r.label === CLAUDE_TAB)).toMatchObject({ conversation: CONV, folder: CWD, tab: CLAUDE_ENTRY })
    expect(tabs.find((r) => r.label === OTHER_TAB)).toMatchObject({ conversation: OTHER_CONV, folder: CWD, tab: OTHER_ENTRY })
  })

  it('the saved file present without one tab: that session is ended with its reason, and the records do not override the file', async () => {
    const { hc, ho } = await crashedWithTwo()
    savedTabs = new Set([CLAUDE_TAB])
    logs.length = 0
    await startedWith(makeManager())
    expect(logs.some(endedLine(otherSid, 'its tab is not among the saved sessions'))).toBe(true)
    await until(() => ho.ended, 'the session of the tab not saved to end')
    expect(hc.ended).toBe(false)
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
  })

  it('the session load answering tabs without one: the session kept for it is ended (no tab comes back for it)', async () => {
    const { hc, ho } = await crashedWithTwo()
    savedTabs = null
    const m2 = await startedWith(makeManager())
    m2.tabsLoaded(new Set([CLAUDE_TAB]))
    await until(() => ho.ended, 'the session of the tab not loaded to end')
    expect(logs).toContain(`[session-helper] ${otherSid}: the session kept for tab ${OTHER_TAB} to take over is ended, because its tab is not among the saved sessions`)
    expect(hc.ended).toBe(false)
  })

  it('two starts in a row (the first ended before any tab took over, the second 25 s on) both keep the sessions', async () => {
    const { hc, ho } = await crashedWithTwo()
    const m2 = await startedWith(makeManager())
    await until(() => !!hc.attached && !!ho.attached, 'the first start\'s keepers')
    crash(m2)
    await until(() => hc.conns.size === 0 && ho.conns.size === 0, 'the first start to be gone')
    logs.length = 0
    await startedWith(makeManager())
    // The first start's mark says sessions waited for their tabs ("kept").
    for (const sid of [claudeSid, otherSid]) expect(logs.some((l) => l.startsWith(`[session-helper] ${sid}: `) && l.endsWith('it is kept for its tab to take over'))).toBe(true)
    expect(hc.ended || ho.ended).toBe(false)
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).not.toBeNull()
    expect(takeKeptSession(OTHER_TAB, OTHER, SIZE, ACCOUNT_B)).not.toBeNull()
  })

  it('the agent sessions\' setting off now: each is ended, its tab offered resumed, the reason logged', async () => {
    const { hc, ho } = await crashedWithTwo()
    logs.length = 0
    const m2 = await startedWith(makeManager(), { atStartup: true, plain: true, agents: false })
    expect(logs.some(endedLine(claudeSid, 'agent sessions do not go through the session helper now'))).toBe(true)
    expect(logs.some(endedLine(otherSid, 'agent sessions do not go through the session helper now'))).toBe(true)
    await until(() => hc.ended && ho.ended, 'both to end')
    // Offered resumed: nothing says kept (the window's prompt offers each).
    // Fix round 2 (recheck MINOR): ended by this start's own rule, each is
    // said on screen as stopped with a reason of its own (notKept), never
    // only in the log. Red before: nothing was answered for them.
    const outcomes = await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false }, { id: OTHER_TAB, terminal: false }], 50)
    expect([...outcomes]).toEqual([[CLAUDE_TAB, 'notKept'], [OTHER_TAB, 'notKept']])
  })

  it('a provider with no take-over: its session is ended, its tab offered resumed, the reason logged', async () => {
    const { hc, ho } = await crashedWithTwo()
    logs.length = 0
    const m2 = await startedWith(makeManager({ takeOver: 'claude' }))
    expect(logs.some(endedLine(otherSid, 'a take-over of this provider\'s sessions is not built'))).toBe(true)
    await until(() => ho.ended, 'its session to end')
    expect(hc.ended).toBe(false)
    // Fix round 3 (recheck NIT): ended by this start's own rule, said as notKept.
    expect([...await m2.handoverOutcomes([{ id: OTHER_TAB, terminal: false }], 50)]).toEqual([[OTHER_TAB, 'notKept']])
    // Its reason is logged once: the sweep of record-less sessions does not name it again.
    expect(logs.filter((l) => l.startsWith(`[session-helper] ${otherSid}: `) && l.includes('it is ended'))).toHaveLength(1)
  })

  // Fix round 1 (review MINOR): a held agent session with no record (not
  // keepable when it ran, or its record never written) is ended with its own
  // reason logged, as every other one is, not only counted. Red without the
  // fix: the sweep wrote only the count line.
  it('a held agent session with no record is ended with its own reason logged', async () => {
    const { hc, ho } = await crashedWithTwo()
    rmSync(join(keptDir(), `${otherSid}.json`), { force: true })
    logs.length = 0
    const m2 = await startedWith(makeManager())
    // Fix round 2 (recheck MINOR): said on screen as stopped, with a reason
    // of its own (notKept), beside the kept one. Red before: no outcome.
    const outcomes = await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false }, { id: OTHER_TAB, terminal: false }], 50)
    expect([...outcomes]).toEqual([[CLAUDE_TAB, 'kept'], [OTHER_TAB, 'notKept']])
    expect(logs).toContain(`[session-helper] ${otherSid}: the last run held this agent session (${OTHER_TAB}) with no record of it, so it was not kept for a take-over; it is ended (a run of the app's own is never kept; a session whose routes did not go through its holder, or whose record was not written, is not)`)
    expect(logs).toContain('[session-helper] the app did not quit normally; 0 held terminal(s) may be shown again, 1 agent session(s) are kept for their tabs to take over, and 1 agent session(s) it held are ended')
    await until(() => ho.ended, 'the record-less session to end')
    expect(hc.ended).toBe(false)
  })

  // Fix round 1 (review MINOR): only a start after a crash brings its tabs
  // back at once. Right after an update (its own mark), the window's question
  // at its load (atStart) is answered nothing kept, so a set saved with the
  // resume prompt unanswered (no Save sessions mark) is offered by the
  // prompt and its sessions keep the 5-minute limit, as in beta.37. The
  // restore notice's question still reads them kept. Red without the fix:
  // the load's question read them kept, and the window restored them at once.
  it('right after an update, the window\'s question at its load reads nothing kept; the restore notice\'s still reads them kept', async () => {
    const m1 = await startedWith(makeManager())
    spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
    spawnAgentPty({ sessionId: OTHER_TAB, kind: OTHER }, SHELL, [], agentOpts())
    await until(() => !!helper.holders.get(claudeSid)?.attached && !!helper.holders.get(otherSid)?.attached, 'both sessions to attach')
    m1.noteSavedTabs([CLAUDE_ENTRY, OTHER_ENTRY])
    await until(() => keptOnDisk().length === 2 && !!readKept(claudeSid).tab && !!readKept(otherSid).tab, 'both records, with their tabs')
    expect(m1.releaseForUpdate(new Set([CLAUDE_TAB, OTHER_TAB]))).toBe(2)
    crash(m1)
    await until(() => helper.holders.get(claudeSid)!.conns.size === 0 && helper.holders.get(otherSid)!.conns.size === 0, 'run 1 to let go')
    logs.length = 0
    const m2 = await startedWith(makeManager())
    expect(logs.some((l) => l.startsWith(`[session-helper] ${claudeSid}: the last run's update kept`) && l.endsWith('it is kept for its tab to take over'))).toBe(true)
    const atLoad = await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false, atStart: true }, { id: OTHER_TAB, terminal: false, atStart: true }], 50)
    expect(atLoad.size).toBe(0)
    const notice = await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false }, { id: OTHER_TAB, terminal: false }], 50)
    expect([...notice]).toEqual([[CLAUDE_TAB, 'kept'], [OTHER_TAB, 'kept']])
  })

  // Fix round 3 (recheck MINOR): the notKept answer of fix round 2 is a crash
  // start's alone. The update notice's meaning is the owner's (beta.34), so
  // right after an update's mark a session the start ends by its own rule is
  // answered as before round 2: nothing at all (its tab is offered resumed,
  // and the notice does not name it). Only a holder that ended reads stopped.
  // Red before: each case below read notKept for the tab it ended.
  async function updatedWithTwo(): Promise<void> {
    const m1 = await startedWith(makeManager())
    spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
    spawnAgentPty({ sessionId: OTHER_TAB, kind: OTHER }, SHELL, [], agentOpts())
    await until(() => !!helper.holders.get(claudeSid)?.attached && !!helper.holders.get(otherSid)?.attached, 'both sessions to attach')
    m1.noteSavedTabs([CLAUDE_ENTRY, OTHER_ENTRY])
    await until(() => keptOnDisk().length === 2 && !!readKept(claudeSid).tab && !!readKept(otherSid).tab, 'both records, with their tabs')
    expect(m1.releaseForUpdate(new Set([CLAUDE_TAB, OTHER_TAB]))).toBe(2)
    crash(m1)
    await until(() => helper.holders.get(claudeSid)!.conns.size === 0 && helper.holders.get(otherSid)!.conns.size === 0, 'run 1 to let go')
    logs.length = 0
  }

  it('right after an update, a held agent session with no kept record is answered nothing at the notice, as before the crash answer (not notKept)', async () => {
    await updatedWithTwo()
    rmSync(join(keptDir(), `${otherSid}.json`), { force: true })
    const m2 = await startedWith(makeManager())
    expect(logs.some((l) => l.startsWith(`[session-helper] ${otherSid}: the last run held this agent session (${OTHER_TAB}) with no record of it`))).toBe(true)
    const notice = await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false }, { id: OTHER_TAB, terminal: false }], 50)
    expect([...notice]).toEqual([[CLAUDE_TAB, 'kept']])
  })

  it('right after an update, the agent sessions\' setting off now answers nothing at the notice, as before the crash answer (not notKept)', async () => {
    await updatedWithTwo()
    const m2 = await startedWith(makeManager(), { atStartup: true, plain: true, agents: false })
    const updateEnded = (sid: string) => (l: string) => l.startsWith(`[session-helper] ${sid}: the last run's update kept this`) && l.endsWith('because agent sessions do not go through the session helper now')
    expect(logs.some(updateEnded(claudeSid))).toBe(true)
    expect(logs.some(updateEnded(otherSid))).toBe(true)
    const notice = await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false }, { id: OTHER_TAB, terminal: false }], 50)
    expect([...notice]).toEqual([])
  })

  it('right after an update, a provider with no take-over answers nothing at the notice, and a holder that ended still reads stopped', async () => {
    await updatedWithTwo()
    const hc = helper.holders.get(claudeSid)!
    hc.vanish()
    rmSync(join(root, 'store', `${hc.sid}.json`), { force: true })
    const m2 = await startedWith(makeManager({ takeOver: 'claude' }))
    const notice = await m2.handoverOutcomes([{ id: CLAUDE_TAB, terminal: false }, { id: OTHER_TAB, terminal: false }], 50)
    expect([...notice]).toEqual([[CLAUDE_TAB, 'stopped']])
  })

  it('not on Windows: a record is ended, the reason logged', async () => {
    await crashedWithTwo()
    logs.length = 0
    const m2 = makeManager({ platform: 'linux' })
    void m2.start(ON_AGENTS)
    expect(logs.some(endedLine(claudeSid, 'it is not on Windows'))).toBe(true)
    expect(logs.some(endedLine(otherSid, 'it is not on Windows'))).toBe(true)
    expect([...await m2.handoverOutcomes([{ id: OTHER_TAB, terminal: false }], 50)]).toEqual([[OTHER_TAB, 'notKept']])
  })

  it('a record of an older shape (beta.37\'s, written at an update, no tab) still reads; one that does not read, or is over the size cap, is removed with a log line', async () => {
    const { hc } = await crashedWithTwo()
    const old = readKept(claudeSid)
    delete old.tab
    writeFileSync(join(keptDir(), `${claudeSid}.json`), JSON.stringify(old))
    writeFileSync(join(keptDir(), `${otherSid}.json`), '{ not json')
    const big = heldAgentSessionId('abcdef0123456789abcdee33', 'claude')
    writeFileSync(join(keptDir(), `${big}.json`), JSON.stringify({ ...old, session: big, label: 'abcdef0123456789abcdee33', pad: 'x'.repeat(300 * 1024) }))
    logs.length = 0
    const m2 = await startedWith(makeManager())
    expect(logs.some(keptLine(claudeSid, 'claude', CLAUDE_TAB))).toBe(true)
    expect(logs).toContain(`[session-helper] ${otherSid}: a record of an agent session an update kept running did not read, and is removed`)
    expect(logs).toContain(`[session-helper] ${big}: a record of an agent session an update kept running did not read, and is removed`)
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`])
    // No tab entry in it: the load has nothing to answer from it.
    expect(m2.tabsFromRecords()).toEqual([])
    expect(takeKeptSession(CLAUDE_TAB, 'claude', SIZE)).not.toBeNull()
    expect(hc.ended).toBe(false)
  })

  it('a quit after the take-over ends its sessions and leaves no record', async () => {
    const { hc, ho } = await crashedWithTwo()
    const m2 = await startedWith(makeManager())
    takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    await until(() => !!hc.attached?.ackedCaps.includes('mcp'), 'the take-over to attach')
    const done = m2.shutdown()
    managers.splice(managers.indexOf(m2), 1)
    await done
    expect(keptOnDisk()).toEqual([])
    expect(hc.ended).toBe(true)
    expect(ho.ended).toBe(true)
    expect(existsSync(join(root, 'app-running.json'))).toBe(false)
  })
})
