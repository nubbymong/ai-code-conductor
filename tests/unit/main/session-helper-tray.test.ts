/**
 * The helper's tray icon, the app's side (2.1.3-beta.37, lane TRAY37). On
 * Windows, once the helper is ready with either setting on, the manager runs
 * `aicc-helper tray` from the checked helper copy, once a run, naming the
 * store, this app's process and the installed app the tray's menu opens (none
 * in a dev run). At a normal quit, once the quit's terminals have ended, it
 * asks that tray to end (`tray --end`); the tray itself declines while agent
 * sessions are held (`AICC-TRAY kept`, helper/src/tray.rs). A tray the app's
 * job did not let leave it says `inside-job` after its pid, and is up all the
 * same. The tray reads the app's running mark beside the store by the name the
 * manager writes it, and only its "update" reason as a start that keeps the
 * held agent sessions (helper/src/tray.rs MARK, next_start). No tray on macOS
 * or Linux, with both settings off, or with no `tray` given: the manager's
 * other tests give none, and run exactly as before.
 *
 * 2.1.3-beta.38 (RECP3 PR 3): the start names `--agents` while agent sessions
 * go through the helper (the tray's first notice, once per store); the
 * running mark says `"window":"unresponsive"` while the window's page does
 * not answer (noteWindowStall), only on a mark this run wrote and never
 * during a quit; and the lifecycle a held agent session and the tray go
 * through on the app's side: a normal quit ends both, an update keeps both,
 * and a crash leaves the run's own mark and a hold that waits 30 minutes (the
 * crash's keep itself is proved by session-helper-crash-keep.test.ts for the
 * app's start and helper/tests/tray.rs for the tray: a crash does nothing in
 * this process to assert on).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import type { IPty } from 'node-pty'

const ptySpawn = vi.hoisted(() => vi.fn())
vi.mock('node-pty', () => ({ spawn: ptySpawn }))
// As session-helper-manager.test.ts: the settings writer's secure write as a
// plain one, and no Conductor tool host.
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const fs = await import('node:fs')
  return {
    ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
    mkdirSecure: (d: string) => { fs.mkdirSync(d, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (f: string, data: string) => { fs.writeFileSync(f, data) },
  }
})
vi.mock('../../../src/main/conductor-mcp-server', () => ({}))

import { SessionHelperManager, setSessionHelper, spawnAgentPty, spawnPlainPty, type ExecResult, type HelperHookDeps, type HelperToolDeps } from '../../../src/main/session-helper/manager'
import { setKeptLaunchBindings } from '../../../src/main/sessions/kept-launches'
import { heldAgentSessionId, heldSessionId } from '../../../src/main/session-helper/protocol'
import { FakeHelper } from './session-helper-fake-holder'

const OPEN = 'C:\\Program Files\\AI Code Conductor\\AI Code Conductor.exe'
const APP_PID = 4242
const SHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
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

const ptyOpts = () => ({ name: 'xterm-256color', cols: 120, rows: 30, cwd: 'C:\\Users\\someone\\project', env: { Path: 'C:\\Windows' }, useConpty: true })

interface TrayCall { file: string; args: string[]; state: string; ended: boolean }

let dir: string
let bundled: string
let root: string
let helper: FakeHelper
let logs: string[]
let trayCalls: TrayCall[]
/** What the helper's tray command answers, by its arguments. */
let trayAnswer: (args: string[]) => ExecResult
const managers: SessionHelperManager[] = []
const starts: Promise<unknown>[] = []

function makeManager(over: Partial<ConstructorParameters<typeof SessionHelperManager>[0]> = {}): SessionHelperManager {
  let self: SessionHelperManager | undefined
  const m = new SessionHelperManager({
    platform: 'win32', root, bundled,
    exec: async (file, args) => {
      if (args[0] !== 'tray') return helper.exec(file, args)
      // The state the manager was in, and whether every holder had ended, when it asked.
      trayCalls.push({ file, args, state: self?.serviceState().state ?? 'none', ended: [...helper.holders.values()].every((h) => h.ended) })
      return trayAnswer(args)
    },
    openStream: async (endpoint) => helper.openStream(endpoint),
    spawnDirect: (file, args, o) => ptySpawn(file, args, o),
    newTabId: () => 'newtab0123456789abcdef01',
    conptySource: () => null,
    log: (line) => { logs.push(line) },
    tray: { appPid: APP_PID, open: OPEN },
    ...over,
  })
  self = m
  managers.push(m)
  const start = m.start.bind(m)
  m.start = (o) => {
    const p = start(o)
    starts.push(p)
    return p
  }
  return m
}

/** The store and the checked copy the manager's own listing used. */
function listing(): { exe: string; store: string } {
  const list = helper.calls.find((c) => c.args[0] === 'list')
  if (!list) throw new Error('the helper was never listed')
  return { exe: list.file, store: list.args[list.args.indexOf('--store') + 1] }
}

beforeEach(() => {
  ptySpawn.mockReset()
  ptySpawn.mockImplementation(() => fakeDirect())
  dir = mkdtempSync(join(tmpdir(), 'aicc-helper-tray-'))
  mkdirSync(join(dir, 'install', 'helper'), { recursive: true })
  bundled = join(dir, 'install', 'helper', 'aicc-helper.exe')
  writeFileSync(bundled, 'MZ the installed helper')
  root = join(dir, 'user', 'helper')
  helper = new FakeHelper()
  logs = []
  trayCalls = []
  trayAnswer = (args) => ({ code: 0, stdout: args.includes('--end') ? 'AICC-TRAY end asked\n' : 'AICC-TRAY started 777\n', stderr: '' })
})

afterEach(async () => {
  const quits = managers.splice(0).map((m) => { try { return m.shutdown() } catch { return null } })
  setSessionHelper(null)
  for (const h of helper.holders.values()) h.dropAll()
  let timer: NodeJS.Timeout | undefined
  await Promise.race([
    Promise.allSettled([...quits, ...starts.splice(0)]),
    new Promise<void>((r) => { timer = setTimeout(r, 3000) }),
  ]).finally(() => clearTimeout(timer))
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 })
})

describe('the tray icon starts once the helper is ready on Windows', () => {
  it('runs `tray` from the checked copy once the helper is ready, with the store, this app\'s process and the installed app', async () => {
    const m = makeManager()
    await m.start({ atStartup: true, plain: true })
    const { exe, store } = listing()
    expect(trayCalls.map((c) => c.args)).toEqual([['tray', '--store', store, '--app-pid', String(APP_PID), '--open', OPEN]])
    expect(trayCalls[0].file).toBe(exe)
    expect(trayCalls[0].file).not.toBe(bundled)
    expect(trayCalls[0].state).toBe('ready')
    expect(logs).toContain('[session-helper] tray: started 777')
  })

  it('a dev run names no app for the menu to open', async () => {
    const m = makeManager({ tray: { appPid: APP_PID, open: null } })
    await m.start({ atStartup: true, plain: true })
    expect(trayCalls.map((c) => c.args)).toEqual([['tray', '--store', listing().store, '--app-pid', String(APP_PID)]])
  })

  it('once a run: a later start or a setting changed starts no second one', async () => {
    const m = makeManager()
    await m.start({ atStartup: true, plain: true })
    await m.start({ atStartup: false, plain: true, agents: true })
    m.setRouting({ plain: false, agents: true })
    await tick(20)
    expect(trayCalls).toHaveLength(1)
  })

  it('a tray already running is handed this app (the helper answers `handed`)', async () => {
    trayAnswer = () => ({ code: 0, stdout: 'AICC-TRAY handed\n', stderr: '' })
    const m = makeManager()
    await m.start({ atStartup: true, agents: true, plain: false })
    expect(logs).toContain('[session-helper] tray: handed')
  })

  it('both settings off: none, until one is switched on', async () => {
    const m = makeManager()
    await m.start({ atStartup: true, plain: false, agents: false })
    expect(trayCalls).toHaveLength(0)
    await m.start({ atStartup: false, plain: true, agents: false })
    expect(trayCalls.map((c) => c.args[0])).toEqual(['tray'])
    expect(trayCalls[0].args).toContain('--app-pid')
  })

  it('none on Linux (nor on macOS: the helper has no tray there), and none when no tray is given', async () => {
    const linux = makeManager({ platform: 'linux', checkEndpointFolder: () => null })
    await linux.start({ atStartup: true, plain: true })
    await until(() => linux.serviceState().state === 'ready', 'the helper to be ready')
    const none = makeManager({ tray: undefined })
    await none.start({ atStartup: true, plain: true })
    await until(() => none.serviceState().state === 'ready', 'the helper to be ready')
    expect(trayCalls).toHaveLength(0)
    expect(none.shutdown()).toBeNull()
  })

  it('a tray the app\'s job keeps (`inside-job`) is up all the same: logged in the helper\'s words, and asked to end at the quit', async () => {
    trayAnswer = (args) => ({ code: 0, stdout: args.includes('--end') ? 'AICC-TRAY end asked\n' : 'AICC-TRAY started 777 inside-job\n', stderr: '' })
    const m = makeManager()
    await m.start({ atStartup: true, plain: true })
    expect(logs).toContain('[session-helper] tray: started 777 inside-job')
    await m.shutdown()
    expect(trayCalls.map((c) => c.args.includes('--end'))).toEqual([false, true])
  })

  it('the tray reads the running mark by the name the manager writes it, beside the store, and "update" as an update writes it', async () => {
    const mark = /pub const MARK: &str = "([^"]+)";/.exec(readFileSync(resolve(__dirname, '../../../helper/src/tray.rs'), 'utf8'))?.[1]
    expect(mark).toBe('app-running.json')
    const m = makeManager()
    await m.start({ atStartup: true, plain: true })
    const markPath = join(dirname(listing().store), mark!)
    expect(existsSync(markPath)).toBe(true)
    expect(JSON.parse(readFileSync(markPath, 'utf8')).reason).toBeUndefined()
    m.releaseForUpdate(new Set())
    expect(JSON.parse(readFileSync(markPath, 'utf8')).reason).toBe('update')
  })

  it('a start that fails is logged with the helper\'s own words, and the quit asks no tray to end', async () => {
    trayAnswer = () => ({ code: 1, stdout: '', stderr: 'aicc-helper: the tray (process 5) did not show its window in 10 s\n' })
    const m = makeManager()
    await m.start({ atStartup: true, plain: true })
    expect(logs).toContain('[session-helper] the tray icon could not be started (exit 1): aicc-helper: the tray (process 5) did not show its window in 10 s')
    expect(m.shutdown()).toBeNull()
    expect(trayCalls).toHaveLength(1)
  })
})

describe('a normal quit asks the tray to end', () => {
  it('with nothing through the helper: the quit waits only for that ask', async () => {
    const m = makeManager()
    await m.start({ atStartup: true, plain: true })
    const done = m.shutdown()
    expect(done).not.toBeNull()
    await done
    expect(trayCalls.map((c) => c.args)).toEqual([
      ['tray', '--store', listing().store, '--app-pid', String(APP_PID), '--open', OPEN],
      ['tray', '--store', listing().store, '--end'],
    ])
    expect(trayCalls[1].file).toBe(listing().exe)
    expect(logs).toContain('[session-helper] tray: end asked')
  })

  it('only once the quit\'s terminals have ended', async () => {
    const m = makeManager()
    await m.start({ atStartup: true, plain: true })
    setSessionHelper(m)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef14' }, SHELL, [], ptyOpts())
    const sid = heldSessionId('abcdef0123456789abcdef14')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    const done = m.shutdown()
    expect(done).not.toBeNull()
    await done
    expect(helper.holders.get(sid)!.ended).toBe(true)
    const end = trayCalls.find((c) => c.args.includes('--end'))
    expect(end).toBeDefined()
    expect(end!.ended).toBe(true)
  })

  it('a tray that keeps held agent sessions says so, and the app logs it', async () => {
    trayAnswer = (args) => ({ code: 0, stdout: args.includes('--end') ? 'AICC-TRAY kept\n' : 'AICC-TRAY started 777\n', stderr: '' })
    const m = makeManager()
    await m.start({ atStartup: true, plain: true })
    await m.shutdown()
    expect(logs).toContain('[session-helper] tray: kept')
  })
})

// 2.1.3-beta.38 (RECP3 PR 3): the tray's first notice is told once per store
// by the tray itself (helper/src/tray.rs FIRST_TITLE, TOLD); the app names
// `--agents` while agent sessions go through the helper, and only then.
describe('the tray start names --agents while agent sessions go through the helper', () => {
  it('agents on: the start ends with --agents; plain terminals alone: no --agents', async () => {
    const m = makeManager()
    await m.start({ atStartup: true, plain: false, agents: true })
    expect(trayCalls.map((c) => c.args)).toEqual([['tray', '--store', listing().store, '--app-pid', String(APP_PID), '--open', OPEN, '--agents']])
    const tray = readFileSync(resolve(__dirname, '../../../helper/src/tray.rs'), 'utf8')
    expect(tray).toContain('"--end" || name == "--agents"')
    expect(tray).toContain('pub const TOLD: &str = ".told";')
  })

  it('a dev run with agents on: --agents with no app to open', async () => {
    const m = makeManager({ tray: { appPid: APP_PID, open: null } })
    await m.start({ atStartup: true, plain: true, agents: true })
    expect(trayCalls.map((c) => c.args)).toEqual([['tray', '--store', listing().store, '--app-pid', String(APP_PID), '--agents']])
  })
})

describe('the running mark says when the window\'s page does not answer (freeze detection)', () => {
  const markOf = () => JSON.parse(readFileSync(join(dirname(listing().store), 'app-running.json'), 'utf8')) as Record<string, unknown>

  it('written again with "window":"unresponsive" while the page does not answer, and without it once it does; the reason as the run has it', async () => {
    const m = makeManager()
    await m.start({ atStartup: true, plain: true })
    expect(markOf().window).toBeUndefined()
    m.noteWindowStall(true)
    expect(markOf()).toMatchObject({ v: 1, pid: process.pid, window: 'unresponsive' })
    expect(markOf().reason).toBeUndefined()
    m.noteWindowStall(true)
    m.noteWindowStall(false)
    expect(markOf().window).toBeUndefined()
    // During an update's release the mark keeps saying "update" (the tray
    // counts neither stall signal then).
    m.noteWindowStall(true)
    m.releaseForUpdate(new Set())
    expect(markOf()).toMatchObject({ reason: 'update', window: 'unresponsive' })
    // The tray reads that field by the name written here, for this pid alone.
    const tray = readFileSync(resolve(__dirname, '../../../helper/src/tray.rs'), 'utf8')
    expect(tray).toContain('v.get("window").and_then(Value::as_str) == Some("unresponsive")')
    expect(tray).toContain('v.get("pid").and_then(Value::as_u64) == Some(u64::from(app_pid))')
  })

  it('a quit\'s removal of the mark stands: a page that stops answering after it writes nothing', async () => {
    const m = makeManager()
    await m.start({ atStartup: true, plain: true })
    const markPath = join(dirname(listing().store), 'app-running.json')
    await m.shutdown()
    expect(existsSync(markPath)).toBe(false)
    m.noteWindowStall(true)
    expect(existsSync(markPath)).toBe(false)
  })

  it('before this run has written its own mark (a start after a crash keeps the last run\'s): nothing is written', () => {
    const m = makeManager()
    mkdirSync(root, { recursive: true })
    const markPath = join(root, 'app-running.json')
    writeFileSync(markPath, JSON.stringify({ v: 1, pid: 1, at: 1 }))
    m.noteWindowStall(true)
    expect(JSON.parse(readFileSync(markPath, 'utf8'))).toEqual({ v: 1, pid: 1, at: 1 })
  })

  it('none on Linux and macOS: no tray reads it there', async () => {
    const linux = makeManager({ platform: 'linux', checkEndpointFolder: () => null })
    await linux.start({ atStartup: true, plain: true })
    await until(() => linux.serviceState().state === 'ready', 'the helper to be ready')
    const markPath = join(root, 'app-running.json')
    const before = existsSync(markPath) ? readFileSync(markPath, 'utf8') : null
    linux.noteWindowStall(true)
    expect(existsSync(markPath) ? readFileSync(markPath, 'utf8') : null).toBe(before)
  })
})

// The lifecycle the first notice promises ("If ... crashes or updates, your
// sessions keep running for 30 minutes. Quitting ends them."), on the app's
// side: a held agent session and the tray through a normal quit, an update
// and a crash. The tray's own side (it stays while a counted session is
// held, ends once none is, and ends when asked with none held) is in
// helper/tests/tray.rs and helper/tests/tray_process.rs; what the next start
// does with the session a crash left is in session-helper-crash-keep.test.ts.
describe('the lifecycle of a held agent session and the tray: a quit ends both, an update keeps both, a crash leaves the run\'s mark and a 30-minute hold', () => {
  const TAB = 'abcdef0123456789abcdee51'
  const sid = heldAgentSessionId(TAB, 'claude')
  const tools: HelperToolDeps = { serve: () => true, serving: () => true, useRelayConfig: () => 'switched' }
  const hooks: HelperHookDeps = { taking: () => true, useHelperHooks: () => 'switched', event: () => {}, ended: () => {} }
  const markPath = () => join(dirname(listing().store), 'app-running.json')

  beforeEach(() => {
    setKeptLaunchBindings({ describe: () => ({ conversation: '019dd000-0005-7000-8000-00000000000e', account: 'profile-e2e-life', hookFolder: null }), remove: () => {} })
  })
  afterEach(() => {
    setKeptLaunchBindings(null)
  })

  async function heldTab(): Promise<SessionHelperManager> {
    const m = makeManager({ hooks: { claude: hooks }, tools: { claude: tools } })
    await m.start({ atStartup: true, plain: false, agents: true })
    await until(() => m.serviceState().state === 'ready', 'the helper to be ready')
    setSessionHelper(m)
    spawnAgentPty({ sessionId: TAB, kind: 'claude' }, SHELL, [], ptyOpts())
    await until(() => !!helper.holders.get(sid)?.attached, 'the agent session to attach')
    m.noteSavedTabs([{ id: TAB, label: 'Claude' }])
    return m
  }

  it('a normal quit ends the held session, removes the mark, and then asks the tray to end', async () => {
    const m = await heldTab()
    const done = m.shutdown()
    expect(done).not.toBeNull()
    await done
    expect(helper.holders.get(sid)!.ended).toBe(true)
    expect(existsSync(markPath())).toBe(false)
    const end = trayCalls.find((c) => c.args.includes('--end'))
    expect(end, 'the quit asked the tray to end').toBeDefined()
    expect(end!.ended, 'only once the session had ended').toBe(true)
  })

  it('an update keeps the held session running and asks no tray to end; the mark says "update"', async () => {
    const m = await heldTab()
    expect(m.releaseForUpdate(new Set([TAB]))).toBe(1)
    expect(JSON.parse(readFileSync(markPath(), 'utf8')).reason).toBe('update')
    // The app exits for the installer: no quit.
    managers.splice(managers.indexOf(m), 1)
    setSessionHelper(null)
    await tick(20)
    expect(helper.holders.get(sid)!.ended).toBe(false)
    expect(trayCalls.some((c) => c.args.includes('--end')), 'no end asked of the tray').toBe(false)
  })

  it('a crash leaves the run\'s own mark (no reason) and the session\'s hold waits 30 minutes for the app', async () => {
    const m = await heldTab()
    // The process goes: no quit, no update. Nothing runs in this process to
    // end a session or ask the tray to, so only what was written before the
    // crash can be read: the mark the run wrote, and the hold's own clock.
    managers.splice(managers.indexOf(m), 1)
    setSessionHelper(null)
    await tick(20)
    const mark = JSON.parse(readFileSync(markPath(), 'utf8')) as Record<string, unknown>
    expect(mark.pid).toBe(process.pid)
    expect(mark.reason).toBeUndefined()
    // The holder waits 30 minutes for the app (manager.ts AGENT_AWAY_SECS).
    const hold = helper.calls.find((c) => c.args[0] === 'hold' && c.args.includes(sid))
    expect(hold?.args.join(' ')).toContain('--away 1800')
  })
})
