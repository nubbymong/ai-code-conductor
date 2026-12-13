/**
 * 2.1.3-beta.34 (lane UH; planning #532, the approved update hand-over
 * mockup v1, frames b and c): the session helper says what came of each
 * restored tab's session through the app update the next start follows
 * (SessionHelperManager.handoverOutcomes, asked through app-wiring.ts
 * localHandoverOutcomes): `kept` for a Claude Code session kept for its tab
 * and for a Terminal only tab's held terminal (before and after its tab takes
 * it over), `stopped` for a kept session whose holder ended while the app was
 * closed (its store record gone, or the holder not reached at the start), and
 * nothing for a tab nothing kept: one whose kept session ended before its tab
 * took it over, a tab never held, and every tab on a start that does not
 * follow an update. It waits for this start's listing and keepers, at most
 * its limit.
 *
 * PURE: the real manager against the fake helper, in memory (the harness of
 * session-helper-take-over.test.ts, cut to one provider).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'

const ptySpawn = vi.hoisted(() => vi.fn())
vi.mock('node-pty', () => ({ spawn: ptySpawn }))

import { SessionHelperManager, setSessionHelper, spawnAgentPty, spawnPlainPty, type HelperHookDeps, type HelperToolDeps } from '../../../src/main/session-helper/manager'
import { localHandoverOutcomes } from '../../../src/main/session-helper/app-wiring'
import { setKeptLaunchBindings, takeKeptSession, type KeptLaunchFacts } from '../../../src/main/sessions/kept-launches'
import { heldAgentSessionId, heldSessionId } from '../../../src/main/session-helper/protocol'
import { HelperPty } from '../../../src/main/session-helper/helper-pty'
import { FakeHelper, type FakeHolder } from './session-helper-fake-holder'

const SHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const CWD = 'C:\\Users\\someone\\project'
const agentOpts = () => ({ name: 'xterm-256color', cols: 120, rows: 30, cwd: CWD, env: { Path: 'C:\\Windows' }, useConpty: true })
const plainOpts = () => ({ name: 'xterm-256color', cols: 120, rows: 30, cwd: CWD, env: { Path: 'C:\\Windows', SystemRoot: 'C:\\Windows' }, useConpty: true })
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

const AGENT = 'abcdef0123456789abcdee21'
const PLAIN = 'abcdef0123456789abcdee22'
const NEVER = 'abcdef0123456789abcdee23'
const CONV = '019dd000-0001-7000-8000-00000000002a'
const agentSid = heldAgentSessionId(AGENT, 'claude')
const plainSid = heldSessionId(PLAIN)
const ON_BOTH = { atStartup: true, plain: true, agents: true }
const SAVED = new Set([AGENT, PLAIN])
const SIZE = { cols: 120, rows: 30 }
const TABS = [{ id: AGENT, terminal: false }, { id: PLAIN, terminal: true }, { id: NEVER, terminal: false }, { id: 'not an id', terminal: true }]

let dir: string
let bundled: string
let root: string
let helper: FakeHelper
let logs: string[]
let facts: Record<string, KeptLaunchFacts>
const managers: SessionHelperManager[] = []
const starts: Promise<unknown>[] = []
const gone = new WeakSet<SessionHelperManager>()

const tools: HelperToolDeps = { serve: () => true, serving: () => true, useRelayConfig: () => 'switched', listsAgain: true }
const hooks: HelperHookDeps = { taking: () => true, useHelperHooks: () => 'switched', event: () => {}, ended: () => {} }

function makeManager(o: { waitMs?: number } = {}): SessionHelperManager {
  let self: SessionHelperManager | undefined
  const alive = () => { if (self && gone.has(self)) throw new Error('this app is gone') }
  const m = new SessionHelperManager({
    platform: 'win32', root, bundled,
    exec: async (file, args) => { alive(); return helper.exec(file, args) },
    openStream: async (endpoint) => { alive(); return helper.openStream(endpoint) },
    spawnDirect: (file, args, opts) => ptySpawn(file, args, opts),
    conptySource: () => null,
    log: (l) => logs.push(l),
    hooks: { claude: hooks },
    tools: { claude: tools },
    takeOver: { claude: true as const },
    ...(o.waitMs !== undefined ? { keptTakeOverWaitMs: o.waitMs } : {}),
  })
  self = m
  managers.push(m)
  const start = m.start.bind(m)
  m.start = (opts) => { const p = start(opts); starts.push(p); return p }
  return m
}

async function startedWith(m: SessionHelperManager, o = ON_BOTH): Promise<SessionHelperManager> {
  await m.start(o)
  await until(() => m.serviceState().state === 'ready', 'the helper to be ready')
  setSessionHelper(m)
  return m
}

/** The app exits for the installer: no quit, so nothing more reaches a holder from it. */
function exit(m: SessionHelperManager): void {
  managers.splice(managers.indexOf(m), 1)
  gone.add(m)
  setSessionHelper(null)
  for (const h of helper.holders.values()) h.dropAll()
}

/** Run 1: a Claude Code tab and a Terminal only tab through their holders,
 *  both saved; the update lets both go, kills every PTY and exits. */
async function updated(): Promise<{ ha: FakeHolder; hp: FakeHolder }> {
  const m1 = await startedWith(makeManager())
  const agent = spawnAgentPty({ sessionId: AGENT, kind: 'claude' }, SHELL, [], agentOpts())
  const plain = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], plainOpts())
  await until(() => !!helper.holders.get(agentSid)?.attached && !!helper.holders.get(plainSid)?.attached, 'both to attach')
  m1.noteSavedTabs([{ id: AGENT, label: 'Claude' }, { id: PLAIN, label: 'Build' }])
  expect(m1.releaseForUpdate(SAVED)).toBe(2)
  agent.kill()
  plain.kill()
  exit(m1)
  const ha = helper.holders.get(agentSid)!
  const hp = helper.holders.get(plainSid)!
  await until(() => ha.conns.size === 0 && hp.conns.size === 0, 'run 1 to let go')
  return { ha, hp }
}

const asObject = (m: ReadonlyMap<string, string>) => Object.fromEntries([...m].sort(([a], [b]) => a.localeCompare(b)))

beforeEach(() => {
  ptySpawn.mockReset()
  ptySpawn.mockImplementation(() => fakeDirect())
  dir = mkdtempSync(join(tmpdir(), 'aicc-handover-'))
  mkdirSync(join(dir, 'install', 'helper'), { recursive: true })
  bundled = join(dir, 'install', 'helper', 'aicc-helper.exe')
  writeFileSync(bundled, 'MZ the installed helper')
  root = join(dir, 'user', 'helper')
  helper = new FakeHelper()
  logs = []
  facts = { [AGENT]: { conversation: CONV, account: 'profile-abcd1234-0a1b2c', hookFolder: null } }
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

describe('what came of each restored tab\'s session through the update (handoverOutcomes)', () => {
  it('kept: the Claude Code session kept for its tab and the Terminal only tab\'s held terminal; a tab never held and an id that is not one are left out', async () => {
    await updated()
    const m2 = await startedWith(makeManager())
    expect(asObject(await m2.handoverOutcomes(TABS))).toEqual({ [AGENT]: 'kept', [PLAIN]: 'kept' })
    // The same through app-wiring, as update-handlers.ts asks it.
    expect(asObject(await localHandoverOutcomes(TABS))).toEqual({ [AGENT]: 'kept', [PLAIN]: 'kept' })
  })

  it('still kept once each tab has taken its session over', async () => {
    await updated()
    const m2 = await startedWith(makeManager())
    const plain = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], plainOpts())
    expect(plain).toBeInstanceOf(HelperPty)
    expect(await (plain as HelperPty).adoption).toBe(true)
    expect(takeKeptSession(AGENT, 'claude', SIZE)).not.toBeNull()
    expect(asObject(await m2.handoverOutcomes(TABS))).toEqual({ [AGENT]: 'kept', [PLAIN]: 'kept' })
  })

  it('stopped: its holder ended while the app was closed (its record is no longer in the store)', async () => {
    const { ha } = await updated()
    ha.vanish()
    rmSync(join(root, 'store', `${ha.sid}.json`), { force: true })
    const m2 = await startedWith(makeManager())
    expect(logs.some((l) => l.includes(`${agentSid}: the last run's update kept this claude session`) && l.endsWith("because its holder's record is not in the store (its holder ended)"))).toBe(true)
    expect(asObject(await m2.handoverOutcomes(TABS))).toEqual({ [AGENT]: 'stopped', [PLAIN]: 'kept' })
  })

  it('stopped: its holder could not be reached at the start (its store record left); the answer waits for that keeper', async () => {
    const { ha } = await updated()
    ha.vanish()
    const m2 = makeManager()
    void m2.start(ON_BOTH)
    setSessionHelper(m2)
    // Asked at once: the answer is what holds once the keeper gave up.
    const asked = m2.handoverOutcomes([{ id: AGENT, terminal: false }])
    expect(asObject(await asked)).toEqual({ [AGENT]: 'stopped' })
    expect(logs).toContain(`[session-helper] ${agentSid}: the session kept for tab ${AGENT} to take over is ended, because its holder could not be reached`)
  })

  it('nothing for a kept session that ended before its tab took it over (its tab resumes the conversation)', async () => {
    const { ha } = await updated()
    const m2 = await startedWith(makeManager({ waitMs: 60 }))
    await until(() => ha.ended, 'the kept session to be ended')
    expect(asObject(await m2.handoverOutcomes(TABS))).toEqual({ [PLAIN]: 'kept' })
  })

  it('nothing for a Terminal only tab whose holder ended while the app was closed (read as not kept)', async () => {
    const { hp } = await updated()
    hp.vanish()
    rmSync(join(root, 'store', `${hp.sid}.json`), { force: true })
    const m2 = await startedWith(makeManager())
    expect(asObject(await m2.handoverOutcomes(TABS))).toEqual({ [AGENT]: 'kept' })
  })

  it('2.1.3-beta.38: a start after a crash (the running mark says so) answers kept too: the agent session kept for its tab, and the held terminal shown again', async () => {
    await updated()
    writeFileSync(join(root, 'app-running.json'), JSON.stringify({ v: 1, pid: 1, at: 1 }))
    const m2 = await startedWith(makeManager())
    expect(asObject(await m2.handoverOutcomes(TABS))).toEqual({ [AGENT]: 'kept', [PLAIN]: 'kept' })
  })

  it('nothing on a first start, and none from app-wiring with no helper this run', async () => {
    const m = await startedWith(makeManager())
    expect(asObject(await m.handoverOutcomes(TABS))).toEqual({})
    setSessionHelper(null)
    expect(asObject(await localHandoverOutcomes(TABS))).toEqual({})
  })

  it('waits for the listing at most its limit, then answers with what holds by then', async () => {
    await updated()
    let open!: () => void
    helper.listGate = new Promise<void>((r) => { open = r })
    const m2 = makeManager()
    void m2.start(ON_BOTH)
    setSessionHelper(m2)
    const t0 = Date.now()
    const answer = await m2.handoverOutcomes(TABS, 80)
    expect(Date.now() - t0).toBeGreaterThanOrEqual(70)
    expect(Date.now() - t0).toBeLessThan(2000)
    // The agent session is kept from the start's first step; the terminal's
    // listing has not come yet.
    expect(answer.get(AGENT)).toBe('kept')
    helper.listGate = null
    open()
  })
})
