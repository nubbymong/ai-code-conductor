/**
 * 2.1.3-beta.38 (crash recovery phase 3, "Sessions outlive the app", PR 1):
 * each held agent session the app can take back has one record in the kept
 * folder beside the store (<root>/kept/<sid>.json), written once its launch
 * has succeeded and again only when one of its facts changes (the
 * conversation, first known or new after /clear; the account, a Switch
 * account being a new launch; its tab's saved entry, a config change reaching
 * it at the next session save). The write is atomic and off the main thread
 * (deps.writeRecord, atomic-write.ts atomicWriteFileDurable here), the latest
 * facts win, and nothing is written for an output chunk, a status line or a
 * hook event that changes no fact. A close, an end and a quit remove it; a
 * session the app cannot take back has none.
 *
 * Mutants each case here turns red: the record written on every chunk (the
 * output case); the write after /clear dropped (the /clear case); two changes
 * in one tick written twice (the coalescing case); the removal at a close
 * dropped (the close case).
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

import { SessionHelperManager, keptSessionIdsIn, setSessionHelper, spawnAgentPty, spawnRunPty, type HelperHookDeps, type HelperToolDeps } from '../../../src/main/session-helper/manager'
import { setKeptLaunchBindings, type KeptLaunchFacts } from '../../../src/main/sessions/kept-launches'
import { heldAgentSessionId } from '../../../src/main/session-helper/protocol'
import { atomicWriteFileDurable } from '../../../src/main/atomic-write'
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

const CLAUDE_TAB = 'abcdef0123456789abcdee21'
const OTHER_TAB = 'abcdef0123456789abcdee22'
const CONV = '019dd000-0001-7000-8000-00000000002a'
const NEW_CONV = '019dd000-0003-7000-8000-00000000002c'
const OTHER_CONV = '019dd000-0002-7000-8000-00000000002b'
const ACCOUNT_A = 'profile-abcd1234-0a1b2c'
const ACCOUNT_B = 'profile-bcde2345-1b2c3d'
const claudeSid = heldAgentSessionId(CLAUDE_TAB, 'claude')
const otherSid = heldAgentSessionId(OTHER_TAB, OTHER)
const ON_AGENTS = { atStartup: true, plain: false, agents: true }

let dir: string
let bundled: string
let root: string
let helper: FakeHelper
let logs: string[]
let facts: Record<string, KeptLaunchFacts>
let writes: Array<{ file: string; text: string; mode: number }>
let serving: boolean
/** A write waits for this before it begins, when set (the quit case). */
let writeGate: Promise<void> | null
/** The writes over (put in place, or dropped). */
let writesDone: number
const managers: SessionHelperManager[] = []
const starts: Promise<unknown>[] = []

const claudeTools = (): HelperToolDeps => ({ serve: () => true, serving: () => serving, useRelayConfig: () => 'switched' })
const otherTools = (): HelperToolDeps => ({ serve: () => true, serving: () => serving, relayLaunch: (_id, launch) => ({ args: typeof launch.args === 'string' ? launch.args : [...launch.args] }) })
const hooks: HelperHookDeps = { taking: () => true, useHelperHooks: () => 'switched', event: () => {}, ended: () => {} }

function makeManager(o: { takeOver?: 'both' | 'claude' | false; root?: string } = {}): SessionHelperManager {
  const m = new SessionHelperManager({
    platform: 'win32', root: o.root ?? root, bundled,
    exec: async (file, args) => helper.exec(file, args),
    openStream: async (endpoint) => helper.openStream(endpoint),
    spawnDirect: (file, args, opts) => ptySpawn(file, args, opts),
    conptySource: () => null,
    log: (l) => logs.push(l),
    hooks: { claude: hooks },
    tools: { claude: claudeTools(), [OTHER]: otherTools() },
    ...(o.takeOver === false ? {} : { takeOver: o.takeOver === 'claude' ? { claude: true as const } : { claude: true as const, [OTHER]: true as const } }),
    writeRecord: async (file, text, opts) => {
      writes.push({ file, text, mode: opts.mode })
      try {
        if (writeGate) await writeGate
        return await atomicWriteFileDurable(file, text, opts)
      } finally { writesDone++ }
    },
  })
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

const keptDir = (r = root) => join(r, 'kept')
const keptFile = (sid: string, r = root) => join(keptDir(r), `${sid}.json`)
const keptOnDisk = (r = root): string[] => (existsSync(keptDir(r)) ? readdirSync(keptDir(r)).filter((n) => n.endsWith('.json')).sort() : [])
const readKept = (sid: string, r = root) => JSON.parse(readFileSync(keptFile(sid, r), 'utf8')) as Record<string, unknown>
const writesOf = (sid: string) => writes.filter((w) => w.file.endsWith(`${sid}.json`))

beforeEach(() => {
  ptySpawn.mockReset()
  ptySpawn.mockImplementation(() => fakeDirect())
  dir = mkdtempSync(join(tmpdir(), 'aicc-helper-launch-record-'))
  mkdirSync(join(dir, 'install', 'helper'), { recursive: true })
  bundled = join(dir, 'install', 'helper', 'aicc-helper.exe')
  writeFileSync(bundled, 'MZ the installed helper')
  root = join(dir, 'user', 'helper')
  helper = new FakeHelper()
  logs = []
  writes = []
  serving = true
  writeGate = null
  writesDone = 0
  facts = {
    [CLAUDE_TAB]: { conversation: CONV, account: ACCOUNT_A, hookFolder: null },
    [OTHER_TAB]: { conversation: OTHER_CONV, account: 'acct-7', hookFolder: null },
  }
  setKeptLaunchBindings({ describe: (id) => facts[id] ?? { conversation: null, account: null, hookFolder: null }, remove: () => {} })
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

/** A Claude Code tab launched through its holder, attached, its record on the disk. */
async function claudeLaunched(): Promise<{ pty: IPty; holder: FakeHolder }> {
  const pty = spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
  await until(() => !!helper.holders.get(claudeSid)?.attached, 'the Claude Code session to attach')
  await until(() => existsSync(keptFile(claudeSid)), 'its record')
  return { pty, holder: helper.holders.get(claudeSid)! }
}

/** Settled: no write in flight, and the microtask that looks at the facts run. */
async function settled(): Promise<void> {
  await tick(30)
}

describe('the record of a held agent session, from its launch (2.1.3-beta.38)', () => {
  it('the cost of a 10-tab start: one write per tab at its launch, one more when the session save first hands its tab entry over, one more when a conversation is first known, and none for a save that changes nothing', async () => {
    const m = await startedWith(makeManager())
    const tabs = Array.from({ length: 10 }, (_, i) => `abcdef0123456789abcd${String(i).padStart(4, '0')}`)
    for (const t of tabs) facts[t] = { conversation: null, account: ACCOUNT_A, hookFolder: null }
    for (const t of tabs) spawnAgentPty({ sessionId: t, kind: 'claude' }, SHELL, [], agentOpts())
    await until(() => keptOnDisk().length === 10, 'ten records')
    await settled()
    const launched = writes.length
    // The save right after the restore: each tab's entry reaches its record.
    m.noteSavedTabs(tabs.map((id) => ({ id, label: id })))
    // The ten writes are waited for (a flat settle missed one under a loaded
    // run), then the settle, so a write past them still shows.
    await until(() => writes.length >= launched + 10, 'the ten tab entries written')
    await settled()
    const saved = writes.length
    // Each conversation becomes known (the hook event that follows its start is the look).
    for (const t of tabs) facts[t] = { conversation: `019dd000-0004-7000-8000-${t.slice(-12)}`, account: ACCOUNT_A, hookFolder: null }
    for (const t of tabs) helper.holders.get(heldAgentSessionId(t, 'claude'))!.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: facts[t].conversation, source: 'startup' })
    await until(() => writes.length >= saved + 10, 'the ten conversations written')
    await settled()
    const known = writes.length
    // The next saves, with nothing changed: no write.
    m.noteSavedTabs(tabs.map((id) => ({ id, label: id })))
    await settled()
    expect({ launched, saved, known, after: writes.length }).toEqual({ launched: 10, saved: 20, known: 30, after: 30 })
  })

  it('a held Claude Code session and a held session of the other provider each have a record once launched, owner-only, with the facts its launch knows', async () => {
    await startedWith(makeManager())
    spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
    spawnAgentPty({ sessionId: OTHER_TAB, kind: OTHER }, SHELL, [], agentOpts())
    await until(() => keptOnDisk().length === 2, 'both records')
    expect(keptOnDisk()).toEqual([`${claudeSid}.json`, `${otherSid}.json`].sort())
    expect(readKept(claudeSid)).toEqual({ v: 1, session: claudeSid, label: CLAUDE_TAB, provider: 'claude', conversation: CONV, account: ACCOUNT_A, hookFolder: null, folder: CWD, hooks: 'holder', at: expect.any(Number) })
    expect(readKept(otherSid)).toMatchObject({ session: otherSid, label: OTHER_TAB, provider: OTHER, conversation: OTHER_CONV, account: 'acct-7', folder: CWD })
    expect(readKept(otherSid)).not.toHaveProperty('hooks')
    for (const w of writes) expect(w.mode).toBe(0o600)
    await settled()
    // One write each: the launch.
    expect(writesOf(claudeSid)).toHaveLength(1)
    expect(writesOf(otherSid)).toHaveLength(1)
    // The start-up sweeps would pass their files by, as for a session an update kept.
    expect(keptSessionIdsIn(root)).toEqual(new Set([CLAUDE_TAB, OTHER_TAB]))
  })

  it('when the run began is kept with it, for a take-over\'s reading of its rights; a value that does not read is none (#847)', async () => {
    facts[OTHER_TAB] = { conversation: OTHER_CONV, account: 'acct-7', hookFolder: null, run: { since: 1790000000000, full: true, version: '0.179.0' } }
    facts[CLAUDE_TAB] = { conversation: CONV, account: ACCOUNT_A, hookFolder: null, run: { since: -1 } }
    await startedWith(makeManager())
    spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
    spawnAgentPty({ sessionId: OTHER_TAB, kind: OTHER }, SHELL, [], agentOpts())
    await until(() => keptOnDisk().length === 2, 'both records')
    expect(readKept(otherSid).run).toEqual({ since: 1790000000000, full: true, version: '0.179.0' })
    expect(readKept(claudeSid)).not.toHaveProperty('run')
  })

  it('after /clear the record names the new conversation (the hook event that follows it is the look)', async () => {
    await startedWith(makeManager())
    const { holder } = await claudeLaunched()
    await settled()
    facts[CLAUDE_TAB] = { ...facts[CLAUDE_TAB], conversation: NEW_CONV }
    holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: NEW_CONV, source: 'clear' })
    await until(() => readKept(claudeSid).conversation === NEW_CONV, 'the new conversation in the record')
    await settled()
    expect(writesOf(claudeSid)).toHaveLength(2)
  })

  it('a conversation not known for a moment keeps the last one known', async () => {
    await startedWith(makeManager())
    const { holder } = await claudeLaunched()
    facts[CLAUDE_TAB] = { ...facts[CLAUDE_TAB], conversation: null }
    holder.hookEvent('Notification', { hook_event_name: 'Notification', session_id: CONV })
    await settled()
    expect(readKept(claudeSid).conversation).toBe(CONV)
    expect(writesOf(claudeSid)).toHaveLength(1)
  })

  it('a Switch account (a new launch on the new account) leaves the new account in the record', async () => {
    await startedWith(makeManager())
    const { pty, holder } = await claudeLaunched()
    expect(readKept(claudeSid).account).toBe(ACCOUNT_A)
    // The switch ends the session on the old account and starts it again on the new one.
    facts[CLAUDE_TAB] = { conversation: CONV, account: ACCOUNT_B, hookFolder: null }
    pty.kill()
    expect(existsSync(keptFile(claudeSid)), 'the old launch\'s record goes with it').toBe(false)
    await until(() => holder.ended, 'the old holder to end')
    spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
    await until(() => helper.holders.get(claudeSid) !== holder && !!helper.holders.get(claudeSid)?.attached, 'the new launch to attach')
    await until(() => existsSync(keptFile(claudeSid)) && readKept(claudeSid).account === ACCOUNT_B, 'the new account in the record')
  })

  it('a config change reaches the record at the next session save (the tab entry as the save hands it over)', async () => {
    const m = await startedWith(makeManager())
    await claudeLaunched()
    const entry = { id: CLAUDE_TAB, label: 'Claude', workingDirectory: CWD, color: '#89b4fa', sessionType: 'local', provider: 'claude', profileId: ACCOUNT_A, claudeOptions: { model: 'opus' } }
    m.noteSavedTabs([entry])
    await until(() => JSON.stringify(readKept(claudeSid).tab) === JSON.stringify(entry), 'the tab entry in the record')
    // The same save again changes nothing: no write.
    const before = writesOf(claudeSid).length
    m.noteSavedTabs([entry])
    await settled()
    expect(writesOf(claudeSid)).toHaveLength(before)
    // The config changed (its model): the next save carries it to the record.
    const changed = { ...entry, claudeOptions: { model: 'sonnet' } }
    m.noteSavedTabs([changed])
    await until(() => (readKept(claudeSid).tab as { claudeOptions?: { model?: string } }).claudeOptions?.model === 'sonnet', 'the changed config in the record')
    await settled()
    expect(writesOf(claudeSid)).toHaveLength(before + 1)
  })

  it('1000 output chunks, 100 status lines drawn and 100 hook events that change no fact write nothing', async () => {
    await startedWith(makeManager())
    const { holder } = await claudeLaunched()
    await settled()
    const before = writesOf(claudeSid).length
    for (let i = 0; i < 1000; i++) holder.output(`chunk ${i}\r\n`)
    for (let i = 0; i < 100; i++) holder.output(`\x1b[30;1H  opus · project · ${i}% context\x1b[K`)
    for (let i = 0; i < 100; i++) holder.hookEvent('PostToolUse', { hook_event_name: 'PostToolUse', session_id: CONV, tool_name: 'Read' })
    await settled()
    await settled()
    expect(writesOf(claudeSid)).toHaveLength(before)
  })

  it('two changes in one tick make one write, with both', async () => {
    const m = await startedWith(makeManager())
    const { holder } = await claudeLaunched()
    await settled()
    const before = writesOf(claudeSid).length
    // In one turn: a /clear's hook event is taken (a new conversation) and a
    // session save hands over a renamed tab.
    facts[CLAUDE_TAB] = { ...facts[CLAUDE_TAB], conversation: NEW_CONV }
    const asked = holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: NEW_CONV, source: 'clear' })
    expect(asked).toBeTruthy()
    m.noteSavedTabs([{ id: CLAUDE_TAB, label: 'Renamed' }])
    m.noteSavedTabs([{ id: CLAUDE_TAB, label: 'Renamed again' }])
    await until(() => readKept(claudeSid).conversation === NEW_CONV && (readKept(claudeSid).tab as { label?: string } | undefined)?.label === 'Renamed again', 'both changes in the record')
    await settled()
    // The two saves of one tick are one write; the event, taken on a later
    // turn of its connection, at most one more.
    expect(writesOf(claudeSid).length - before).toBeLessThanOrEqual(2)
    // Strictly in one tick, nothing else in flight: one write with both.
    const n = writesOf(claudeSid).length
    facts[CLAUDE_TAB] = { ...facts[CLAUDE_TAB], account: ACCOUNT_B }
    m.noteSavedTabs([{ id: CLAUDE_TAB, label: 'Third' }])
    m.noteSavedTabs([{ id: CLAUDE_TAB, label: 'Fourth' }])
    await until(() => (readKept(claudeSid).tab as { label?: string }).label === 'Fourth' && readKept(claudeSid).account === ACCOUNT_B, 'the changes of that tick')
    await settled()
    expect(writesOf(claudeSid)).toHaveLength(n + 1)
  })

  it('a close removes it at once', async () => {
    await startedWith(makeManager())
    const { pty } = await claudeLaunched()
    pty.kill()
    expect(existsSync(keptFile(claudeSid))).toBe(false)
    await settled()
    expect(keptOnDisk()).toEqual([])
  })

  it('its CLI ending (the session over) removes it', async () => {
    await startedWith(makeManager())
    const { holder } = await claudeLaunched()
    holder.exitChild(0)
    await until(() => !existsSync(keptFile(claudeSid)), 'the record to go')
    await settled()
    expect(keptOnDisk()).toEqual([])
  })

  it('a quit removes it, and leaves no record', async () => {
    const m = await startedWith(makeManager())
    await claudeLaunched()
    const done = m.shutdown()
    expect(existsSync(keptFile(claudeSid)), 'gone as the quit begins').toBe(false)
    managers.splice(managers.indexOf(m), 1)
    await done
    expect(keptOnDisk()).toEqual([])
  })

  it('a quit waits for a record write in flight, so none is left half done once the quit settles', async () => {
    const m = await startedWith(makeManager())
    let open!: () => void
    writeGate = new Promise<void>((r) => { open = r })
    spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
    await until(() => writesOf(claudeSid).length === 1, 'its launch write to begin')
    const done = m.shutdown()
    managers.splice(managers.indexOf(m), 1)
    setTimeout(open, 200)
    await done
    expect(writesDone, 'the write over before the quit settles').toBe(1)
    // Nothing in the folder: no record, and no staging file of the write the quit overtook.
    expect(existsSync(keptDir()) ? readdirSync(keptDir()) : []).toEqual([])
  })

  // Fix round 1 (review NIT): a write an update overtook (its staging file
  // not put in place: the update began) is asked again; reclaim() looks at
  // the facts again and finds them unwritten. Red without the fix: the want
  // stayed set, so the look found the facts written and wrote nothing.
  it('a write an update overtook is written again when the update does not go ahead', async () => {
    const m = await startedWith(makeManager())
    let open!: () => void
    writeGate = new Promise<void>((r) => { open = r })
    spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
    await until(() => writesOf(claudeSid).length === 1, 'its launch write to begin')
    // The update begins while that write is in flight; its tab is not one it lets go of.
    expect(m.releaseForUpdate(new Set())).toBe(0)
    open()
    await until(() => writesDone === 1, 'the overtaken write to be over')
    expect(existsSync(keptFile(claudeSid)), 'not put in place while the update is on').toBe(false)
    writeGate = null
    expect(m.reclaim()).toBe(0)
    await until(() => existsSync(keptFile(claudeSid)), 'its record, written again')
    expect(readKept(claudeSid)).toMatchObject({ session: claudeSid, label: CLAUDE_TAB, conversation: CONV })
  })

  it('the agent sessions switched off removes it; on again writes it again', async () => {
    const m = await startedWith(makeManager())
    await claudeLaunched()
    m.setRouting({ plain: false, agents: false })
    expect(existsSync(keptFile(claudeSid))).toBe(false)
    m.setRouting({ plain: false, agents: true })
    await until(() => existsSync(keptFile(claudeSid)), 'the record again')
  })

  it('a session that is not keepable has none: its provider\'s take-over not wired, its tools not through its holder, a run of the app\'s own', async () => {
    await startedWith(makeManager({ takeOver: 'claude' }))
    spawnAgentPty({ sessionId: OTHER_TAB, kind: OTHER }, SHELL, [], agentOpts())
    await until(() => !!helper.holders.get(otherSid)?.attached, 'the other session to attach')
    serving = false
    spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
    await until(() => !!helper.holders.get(claudeSid)?.attached, 'the Claude Code session to attach')
    spawnRunPty({ runId: 'insights-work', kind: 'claude' }, 'C:\\Users\\someone\\.local\\bin\\claude.exe', [], { name: 'xterm-256color', cols: 120, rows: 30, cwd: CWD, env: { Path: 'C:\\Windows' } })
    await until(() => !!helper.holders.get(heldAgentSessionId('insights-work', 'claude'))?.attached, 'the run to attach')
    await settled()
    expect(keptOnDisk()).toEqual([])
    expect(writes).toEqual([])
  })

  it('the agent sessions\' setting off: the session starts the usual way, with no record', async () => {
    await startedWith(makeManager(), { atStartup: true, plain: true, agents: false })
    spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
    await settled()
    expect(keptOnDisk()).toEqual([])
  })
})

// Windows user folders with a space, an accent or an apostrophe: the record is
// written under each and read back by the reader a start uses.
describe('the record under a user folder with a space, an accent or an apostrophe', () => {
  for (const name of ['first last', 'Zoë Müller', "o'brien"]) {
    it(`writes and reads back its record under "${name}"`, async () => {
      const r = join(dir, name, 'AppData', 'Local', 'aicc', 'helper')
      await startedWith(makeManager({ root: r }))
      spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], agentOpts())
      await until(() => existsSync(keptFile(claudeSid, r)), 'its record')
      expect(readKept(claudeSid, r)).toMatchObject({ session: claudeSid, label: CLAUDE_TAB, conversation: CONV })
      expect(keptSessionIdsIn(r)).toEqual(new Set([CLAUDE_TAB]))
    })
  }
})
