import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { EventEmitter } from 'events'
import type { IPty } from 'node-pty'

// node-pty is the usual way: the spy shows every terminal that did NOT go
// through the helper, with the exact arguments it was given.
const ptySpawn = vi.hoisted(() => vi.fn())
vi.mock('node-pty', () => ({ spawn: ptySpawn }))
// The settings writer's secure write (an owner-only folder and file) as a
// plain write: the hook tests switch a per-session settings file in a temp
// folder and must not change any folder's permissions. Only the three writers
// are replaced; every other export stays the real one.
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const fs = await import('node:fs')
  return {
    ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
    mkdirSecure: (d: string) => { fs.mkdirSync(d, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (f: string, data: string) => { fs.writeFileSync(f, data) },
  }
})

// The tool host is a stand-in here (deps.tools). The per-session settings
// module the Claude Code relay switch lives in imports the real one, whose
// functions that switch never calls: a stub with none of them.
vi.mock('../../../src/main/conductor-mcp-server', () => ({}))

import { createRequire } from 'module'
import { HELPER_SENTENCES, HOLD_TIMEOUT_MS, HookFeedLog, SessionHelperManager, AGENT_AWAY_SECS, agentRecordsIn, crashMarkIn, execResultOf, holdFailureReason, nodePtyCommandLine, offStillHoldingSentence, setSessionHelper, spawnAgentPty, spawnPlainPty, spawnRunPty, whenHeldKnown, type ExecResult, type HelperToolDeps, type HelperToolLink } from '../../../src/main/session-helper/manager'
import { switchMcpConfigToHelper } from '../../../src/main/hooks/per-session-settings'
import type { HeldToolLaunch, HeldToolLaunchAnswer, HeldToolRelay } from '../../../src/main/providers/types'
import { HolderConnection, TOOL_STREAM_SENTENCES } from '../../../src/main/session-helper/connection'
import { HelperPty, LOST_EXIT_CODE, setHeldTerminalLostNotice } from '../../../src/main/session-helper/helper-pty'
import { heldAgentSessionId, heldIdKind, heldSessionId } from '../../../src/main/session-helper/protocol'
import { versionFolderName } from '../../../src/main/session-helper/install'
import { PTY_IO_FAILED_GRACE_MS, PTY_IO_FAILED_TEXT } from '../../../src/main/pty-input-guard'
import { _resetBundledConptyForTest, bundledConptyChoice } from '../../../src/main/bundled-conpty'
import { createServiceStateLog, sessionHelperRow } from '../../../src/main/services/service-registry'
import { FakeHelper, FakeHolder } from './session-helper-fake-holder'
import { buildHelperHooksBlock, buildHooksBlock, switchHooksToHelper, type HelperHookTarget } from '../../../src/main/hooks/session-hooks-writer'
import { HOOK_ARGS_MIN_CLAUDE } from '../../../src/main/hooks/helper-hook-commands'
import type { InboxHolderPort, NoReplyWhy } from '../../../src/main/canvas/decision-inbox'
import { adoptRun, beginLaunch, dropRun } from '../../../src/main/sessions/session-directory'
import { heldTerminalForItsTab } from '../../../src/main/sessions/kept-launches'
import { ptyStartFailure, watchPtyStart } from '../../../src/main/pty-start-failure'

/** What whenHeldKnown answers now, or undefined while it waits. */
function heldNow(p: unknown): boolean | undefined {
  let known: boolean | undefined
  whenHeldKnown(p, (h) => { known = h })
  return known
}

const SHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const CWD = 'C:\\Users\\someone\\project'
const ENV = { Path: 'C:\\Windows', SECRET_TOKEN: 'do-not-put-me-on-a-command-line' }
const opts = (over: Record<string, unknown> = {}) => ({ name: 'xterm-256color', cols: 120, rows: 30, cwd: CWD, env: { ...ENV }, useConpty: true, ...over })
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await tick(5)
  }
}

// Under fake timers (vi.useFakeTimers with setTimeout, clearTimeout and Date):
// the test's clock moves on in steps, and real time passes briefly between
// them, so file reads (the helper copy's hash) and the in-memory streams move
// on too. Real time is the real setTimeout, kept from before any faking, and
// performance.now, which is never faked here.
const realSetTimeout = globalThis.setTimeout
const realWait = (ms: number) => new Promise<void>((r) => { realSetTimeout(r, ms) })
async function step(ms = 50): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
  await realWait(2)
}
async function stepFor(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 50) await step(50)
}
async function stepUntil(cond: () => boolean, what: string, realMs = 10_000): Promise<void> {
  const end = performance.now() + realMs
  while (!cond()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`)
    await step(50)
  }
}

/** A stand-in for node-pty's terminal, for the usual-way spawns. */
function fakeDirect(): IPty {
  return { pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} } as unknown as IPty
}

/** node-pty's Windows terminal as the app guards it (pty-input-guard.ts): an
 *  input socket, and an `on` for errors on its output. */
function guardableDirect() {
  const inSocket = new EventEmitter()
  const output = new EventEmitter()
  const kill = vi.fn()
  const inner = { ...fakeDirect(), _agent: { inSocket }, on: (event: string, l: (...a: unknown[]) => void) => { output.on(event, l) }, kill } as unknown as IPty
  return {
    inner,
    kill,
    failInput: () => { inSocket.emit('error', Object.assign(new Error('write EAGAIN'), { code: 'EAGAIN' })) },
    failOutput: () => { output.emit('error', Object.assign(new Error('read EPIPE'), { code: 'EPIPE' })) },
  }
}

let dir: string
let bundled: string
let root: string
let helper: FakeHelper
const managers: SessionHelperManager[] = []
/** Every start a test began, awaited or not: the teardown waits for them. */
const starts: Promise<unknown>[] = []

/** Managers whose app is gone (a crash): they reach no helper and no holder again. */
const crashed = new WeakSet<SessionHelperManager>()

function makeManager(over: Partial<ConstructorParameters<typeof SessionHelperManager>[0]> = {}): SessionHelperManager {
  let self: SessionHelperManager | undefined
  const alive = () => { if (self && crashed.has(self)) throw new Error('this app is gone') }
  const m = new SessionHelperManager({
    platform: 'win32', root, bundled,
    exec: async (file, args) => { alive(); return helper.exec(file, args) },
    openStream: async (endpoint) => { alive(); return helper.openStream(endpoint) },
    // node-pty's bundled ConPTY is not copied unless a test names a folder for it.
    spawnDirect: (file, args, o) => ptySpawn(file, args, o), newTabId: () => 'newtab0123456789abcdef01', conptySource: () => null, ...over,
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

beforeEach(() => {
  ptySpawn.mockReset()
  ptySpawn.mockImplementation(() => fakeDirect())
  dir = mkdtempSync(join(tmpdir(), 'aicc-helper-mgr-'))
  mkdirSync(join(dir, 'install', 'helper'), { recursive: true })
  bundled = join(dir, 'install', 'helper', 'aicc-helper.exe')
  writeFileSync(bundled, 'MZ the installed helper')
  root = join(dir, 'user', 'helper')
  helper = new FakeHelper()
})

afterEach(async () => {
  const quits = managers.splice(0).map((m) => { try { return m.shutdown() } catch { return null } })
  setSessionHelper(null)
  for (const h of helper.holders.values()) h.dropAll()
  // The managers' own work settles first: a start still copying, and the
  // self-test a start began, which reads and runs the copy (a start settles
  // once it has). On Node 20 a file still open keeps its folder from going,
  // and rmSync's retries block the event loop that would close it (CI run
  // 45341253799), so a folder that cannot go here is a real failure.
  let timer: NodeJS.Timeout | undefined
  await Promise.race([
    Promise.allSettled([...quits, ...starts.splice(0)]),
    new Promise<void>((r) => { timer = setTimeout(r, 3000) }),
  ]).finally(() => clearTimeout(timer))
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 })
})

/** The app is gone without a quit: its terminals cannot reach their holders
 *  again, and every connection drops; the holders stay. */
function crash(m: SessionHelperManager): void {
  managers.splice(managers.indexOf(m), 1)
  crashed.add(m)
  for (const h of helper.holders.values()) h.dropAll()
}

async function started(m: SessionHelperManager, atStartup = true): Promise<SessionHelperManager> {
  await m.start({ atStartup })
  await until(() => m.serviceState().state === 'ready', 'the helper to be ready')
  return m
}

describe('the switch: off is exactly today\'s launch', () => {
  it('with no helper this run, spawnPlainPty is node-pty\'s spawn with the very same arguments', () => {
    setSessionHelper(null)
    const o = opts()
    const args = ['-NoLogo']
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef01' }, SHELL, args, o)
    expect(ptySpawn).toHaveBeenCalledTimes(1)
    expect(ptySpawn.mock.calls[0][0]).toBe(SHELL)
    expect(ptySpawn.mock.calls[0][1]).toBe(args)
    expect(ptySpawn.mock.calls[0][2]).toBe(o)
  })

  it('with the helper switched off again, the same: nothing is held, nothing is run', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    m.stopRouting()
    const calls = helper.calls.length
    const o = opts()
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef01' }, SHELL, [], o)
    expect(p).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn.mock.calls[0][2]).toBe(o)
    expect(helper.calls.length).toBe(calls)
    expect((await m.status()).helper.state).toBe('off')
  })
})

describe('the branch: on, a plain or partner terminal goes through a holder', () => {
  it('launches with the spawn\'s own argv, folder, environment and size, and the environment never on a command line', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef01' }, SHELL, ['-NoLogo'], opts())
    expect(p).toBeInstanceOf(HelperPty)
    expect(ptySpawn).not.toHaveBeenCalled()
    const sid = heldSessionId('abcdef0123456789abcdef01')
    await until(() => !!helper.holders.get(sid)?.attached, 'the terminal to attach')
    const h = helper.holders.get(sid)!
    expect(h.label).toBe('abcdef0123456789abcdef01')
    expect(h.launch).toMatchObject({ t: 'term.launch', argv: [SHELL, '-NoLogo'], cwd: CWD, env: ENV, cols: 120, rows: 30 })
    for (const c of helper.calls) expect(c.args.join(' ')).not.toContain('do-not-put-me-on-a-command-line')
    // Output reaches the tab, input reaches the program, a resize reaches the holder.
    const seen: string[] = []
    p.onData((d) => seen.push(d))
    h.output('hello from the shell\r\n')
    await until(() => seen.join('').includes('hello from the shell'), 'output')
    p.write('dir\r')
    await until(() => Buffer.concat(h.input).toString() === 'dir\r', 'input')
    p.resize(100, 40)
    await until(() => h.size?.cols === 100, 'the resize')
    expect(h.size).toEqual({ cols: 100, rows: 40 })
    // A new terminal, not a take-over: the launch lines are typed at once.
    expect(heldNow(p)).toBe(false)
    expect(heldNow(fakeDirect())).toBe(false)
  })

  it('an elevated tab, a string argument line or an environment the holder would refuse goes the usual way', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef01', elevated: true }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef02' }, SHELL, '-NoLogo', opts())).not.toBeInstanceOf(HelperPty)
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef03' }, SHELL, [], opts({ env: { http_proxy: 'a', HTTP_PROXY: 'b' } }))).not.toBeInstanceOf(HelperPty)
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef04' }, 'powershell.exe', [], opts())).not.toBeInstanceOf(HelperPty)
    // gsudo as the program is an elevated tab, even when the flag did not come along.
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef4a' }, 'C:\\Program Files\\gsudo\\Current\\gsudo.exe', [SHELL], opts())).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn).toHaveBeenCalledTimes(5)
    expect(helper.holds()).toBe(0)
  })

  it('a holder that refuses the launch: the terminal starts the usual way, with what was typed meanwhile', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    const writes: string[] = []
    ptySpawn.mockImplementation(() => ({ ...fakeDirect(), write: (d: string) => writes.push(d) }))
    const sid = heldSessionId('abcdef0123456789abcdef05')
    // A holder that launched already (busy) refuses this launch.
    helper.holdBusy = true
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef05' }, SHELL, [], opts())
    p.write('typed early\r')
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect(writes).toEqual(['typed early\r'])
    expect((p as HelperPty).throughHelper).toBe(false)
    // The refused holder is ended, not left behind.
    await until(() => helper.holders.get(sid)!.ended, 'the refused holder to end')
  })

  it('a Unix terminal gets PWD and TERM as node-pty gives them; Windows keeps the environment as it is', () => {
    const unix = makeManager({ platform: 'linux' }) as unknown as { launchSpec: (f: string, a: string[], o: object) => unknown }
    expect(unix.launchSpec('/bin/bash', ['-l'], { name: 'xterm-256color', cols: 80, rows: 24, cwd: '/home/u', env: { PATH: '/bin', N: undefined } })).toEqual({
      argv: ['/bin/bash', '-l'], cwd: '/home/u', env: { PATH: '/bin', PWD: '/home/u', TERM: 'xterm-256color' }, cols: 80, rows: 24,
    })
    const win = makeManager() as unknown as { launchSpec: (f: string, a: string[], o: object) => unknown }
    expect(win.launchSpec(SHELL, [], opts())).toEqual({ argv: [SHELL], cwd: CWD, env: ENV, cols: 120, rows: 30 })
  })

  it('a record from the helper that is not of this OS shape: nothing is started through it', async () => {
    const m = await started(makeManager({ platform: 'linux', checkEndpointFolder: () => null }))
    const p = m.spawn({ plain: true, sessionId: 'abcdef0123456789abcdef06' }, '/bin/bash', ['-l'], { name: 'xterm-256color', cols: 80, rows: 24, cwd: '/home/u', env: { PATH: '/bin' } })
    expect(p).toBeInstanceOf(HelperPty)
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect((p as HelperPty).throughHelper).toBe(false)
  })
})

describe('the helper copy: checked before every holder start', () => {
  it('a quit while the helper is being set up: no copy is made, and it never reads ready', async () => {
    let answer!: () => void
    let asked = false
    const gate = new Promise<void>((r) => { answer = r })
    const m = makeManager({
      exec: async (file, args) => {
        if (args[0] === 'version') { asked = true; await gate }
        return helper.exec(file, args)
      },
    })
    const starting = m.start({ atStartup: true })
    await until(() => asked, 'the version question')
    expect(m.shutdown()).toBeNull()
    answer()
    await starting
    expect(readdirSync(root).filter((n) => /^0\.1\.0-[0-9a-f]{12}$/.test(n))).toEqual([])
    expect(m.serviceState().state).not.toBe('ready')
  })

  it('is copied into a version folder outside the install folder, and matches', async () => {
    const m = await started(makeManager())
    const status = await m.status()
    expect(status.helper.state).toBe('ready')
    expect(status.helper.version).toBe('0.1.0')
    const folders = readdirSync(root).filter((n) => /^0\.1\.0-[0-9a-f]{12}$/.test(n))
    expect(folders).toHaveLength(1)
    const hold = helper.calls.find((c) => c.args[0] === 'list')!
    expect(hold.file.startsWith(join(root, folders[0]))).toBe(true)
    expect(hold.file.startsWith(join(dir, 'install'))).toBe(false)
  })

  it('a copy that no longer matches is made again once, and the terminal still goes through it', async () => {
    // What the copy holds when the holder starts from it: the installed helper again.
    const atHold: string[] = []
    const m = await started(makeManager({
      exec: async (file, args) => {
        if (args[0] === 'hold') atHold.push(readFileSync(file, 'utf8'))
        return helper.exec(file, args)
      },
    }))
    setSessionHelper(m)
    const folder = readdirSync(root).find((n) => /^0\.1\.0-/.test(n))!
    writeFileSync(join(root, folder, 'aicc-helper.exe'), 'MZ something else')
    const logs: string[] = []
    ;(m as unknown as { deps: { log: (s: string) => void } }).deps.log = (s) => logs.push(s)
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef07' }, SHELL, [], opts())
    await until(() => helper.holds() === 1, `the hold (${logs.join(' | ')})`)
    expect(p).toBeInstanceOf(HelperPty)
    expect(atHold).toEqual(['MZ the installed helper'])
    expect((await m.status()).helper.state).toBe('ready')
  })

  it('a second mismatch: the helper reads failed, nothing is started through it, the terminal starts the usual way', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    const folder = readdirSync(root).find((n) => /^0\.1\.0-/.test(n))!
    writeFileSync(join(root, folder, 'aicc-helper.exe'), 'MZ something else')
    // The installed file changed under the app: the copy made again cannot match what was checked at start.
    writeFileSync(bundled, 'MZ replaced while running')
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef08' }, SHELL, [], opts())
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect(helper.holds()).toBe(0)
    expect((p as HelperPty).throughHelper).toBe(false)
    const status = await m.status()
    expect(status.helper.state).toBe('failed')
    expect(status.helper.detail).toMatch(/does not match/)
    // 2.1.3-beta.32 (plan D57): its code beside it; the page draws the code's line.
    expect(status.helper.detailCode).toBe('helper-copy-differs')
    // And the next terminal does not even try.
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef09' }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
  })

  it('a helper that is not installed is one line with the reason, beside the state line (#849)', async () => {
    rmSync(bundled)
    const lines: string[] = []
    const state = createServiceStateLog((line) => lines.push(line))
    const m = makeManager({ log: (line) => lines.push(line) })
    m.onChange(() => state([sessionHelperRow(m.serviceState())]))
    await m.start({ atStartup: true })
    await until(() => m.serviceState().state === 'not-installed', 'not installed')
    expect(lines).toEqual([
      '[services] helper: unknown -> starting',
      `[session-helper] ${HELPER_SENTENCES.notInstalled}`,
      '[services] helper: starting -> crashed',
    ])
  })

  it('no helper in the installation reads not installed; a failed self-test reads failed until one passes', async () => {
    rmSync(bundled)
    const m = makeManager()
    await m.start({ atStartup: true })
    await until(() => m.serviceState().state === 'not-installed', 'not installed')
    writeFileSync(bundled, 'MZ the installed helper')
    helper.selfTestOk = false
    const m2 = makeManager({ root: join(dir, 'user2', 'helper') })
    await m2.start({ atStartup: true })
    await until(() => m2.serviceState().state === 'failed', 'the failed self-test')
    expect((await m2.status()).helper.selfTest).toMatchObject({ ok: false, detail: expect.stringContaining('local-transport') })
    helper.selfTestOk = true
    expect(await m2.runSelfTest()).toMatchObject({ ok: true })
    expect(m2.serviceState().state).toBe('ready')
  })

  it('a note on the self-test\'s standard error goes in the log line, never in its result (#317)', async () => {
    // What the Windows self-test writes when its job could not be made: it
    // still runs and passes, but what it starts may outlive it.
    // Longer than the 200 characters the log takes of it.
    const NOTE = `aicc-helper: note: what the self-test starts may outlive it: AssignProcessToJobObject (this process): Access is denied. (os error 5)${' and more'.repeat(12)}`
    expect(NOTE.length).toBeGreaterThan(200)
    let note = `${NOTE}\r\nsecond line\r\n`
    const logs: string[] = []
    const m = await started(makeManager({
      exec: async (file, args) => {
        const r = await helper.exec(file, args)
        return args[0] === 'selftest' ? { ...r, stderr: note } : r
      },
      log: (s) => logs.push(s),
    }))
    await until(() => logs.some((l) => l.startsWith('[session-helper] self-test:')), 'the self-test line')
    const line = logs.find((l) => l.startsWith('[session-helper] self-test:'))!
    // Before: the line had no trace of it, so a self-test without its job
    // went unseen. Its first line only, cut to 200 characters.
    expect(line).toBe(`[session-helper] self-test: passed: All 2 checks passed. Its note: ${NOTE.slice(0, 200)}`)
    expect((await m.status()).helper.selfTest).toMatchObject({ ok: true, detail: 'All 2 checks passed.', detailCode: 'self-test-passed' })
    // With nothing on standard error, the line is as before.
    note = ''
    logs.length = 0
    await m.runSelfTest()
    expect(logs).toContain('[session-helper] self-test: passed: All 2 checks passed.')
  })

  // CI run 45341253799 (Windows, Node 20): a start settled while the
  // self-test it began still read the helper's copy, so a teardown that waited
  // for the start removed the copy's folder with the copy still open. Node 20
  // deletes a file that is still open only when it is closed, and rmSync's
  // retries block the very event loop that would close it: ENOTEMPTY, in this
  // file's teardown in both runs read (8 folders each: that run and the green
  // run 45343419232) and once in session-helper-flow.test.ts.
  it('a start settles only once the self-test it began has, the one a start runs again for a failed self-test too', async () => {
    let release: () => void = () => {}
    let selfTests = 0
    helper.selfTestOk = false
    const m = makeManager({
      exec: async (file, args) => {
        if (args[0] === 'selftest') {
          selfTests++
          await new Promise<void>((r) => { release = r })
        }
        return helper.exec(file, args)
      },
    })
    let settled = false
    const first = m.start({ atStartup: true }).then(() => { settled = true })
    await until(() => selfTests === 1, "the start's self-test")
    await tick(100)
    expect(settled, 'the start settled with its self-test still running').toBe(false)
    release()
    await first
    expect(m.serviceState().state).toBe('failed')
    // Switched on again: the helper that failed is tested again, and that
    // start too settles only once its self-test has.
    m.stopRouting()
    helper.selfTestOk = true
    settled = false
    const again = m.start({ atStartup: false }).then(() => { settled = true })
    await until(() => selfTests === 2, 'the self-test run again')
    await tick(100)
    expect(settled, 'the start settled with the self-test it ran again still running').toBe(false)
    release()
    await again
    expect(m.serviceState().state).toBe('ready')
  })

  it('old version folders no holder runs from are removed, another build of the current version too', async () => {
    mkdirSync(join(root, '0.0.9-aaaaaaaaaaaa'), { recursive: true })
    writeFileSync(join(root, '0.0.9-aaaaaaaaaaaa', 'aicc-helper.exe'), 'old')
    mkdirSync(join(root, '0.1.0-bbbbbbbbbbbb'), { recursive: true })
    mkdirSync(join(root, 'store'), { recursive: true })
    const m = await started(makeManager())
    await until(() => !existsSync(join(root, '0.0.9-aaaaaaaaaaaa')) && !existsSync(join(root, '0.1.0-bbbbbbbbbbbb')), 'both old folders to go')
    expect(existsSync(join(root, 'store'))).toBe(true)
    expect(m.serviceState().state).toBe('ready')
  })

  // #322: an update kept a held terminal, and the app it opens runs the same
  // helper version from another build (another hash). The terminal's holder
  // runs from the old build's folder, so that folder stays while the holder
  // is listed; it goes at a later start, once no holder reports that version.
  it('start-up with a listed holder of the current version keeps that version\'s other build folder', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef30' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef30')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    expect(helper.holders.get(sid)!.helperVersion).toBe('0.1.0')
    crash(first)
    // The build the held terminal runs from, and one no holder can run from.
    mkdirSync(join(root, '0.1.0-bbbbbbbbbbbb'), { recursive: true })
    writeFileSync(join(root, '0.1.0-bbbbbbbbbbbb', 'aicc-helper.exe'), 'the build the holder runs')
    mkdirSync(join(root, '0.0.9-aaaaaaaaaaaa'), { recursive: true })
    const logs: string[] = []
    const second = makeManager({ log: (s) => logs.push(s) })
    setSessionHelper(second)
    await started(second)
    // The line comes once the whole clean-up has run.
    await until(() => logs.some((l) => l.startsWith('[session-helper] removed old helper folder(s):')), 'the clean-up')
    expect(logs.filter((l) => l.startsWith('[session-helper] removed old helper folder(s):'))).toEqual(['[session-helper] removed old helper folder(s): 0.0.9-aaaaaaaaaaaa'])
    expect(existsSync(join(root, '0.0.9-aaaaaaaaaaaa'))).toBe(false)
    expect(existsSync(join(root, '0.1.0-bbbbbbbbbbbb')), 'the folder a listed holder\'s version names').toBe(true)
  })
})

describe('a crash: held terminals come back', () => {
  it('lists and attaches every held terminal at start, and the restored tab shows its scrollback instead of a new shell', async () => {
    // First run: a Terminal only tab and a partner terminal, then the app is gone.
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef10' }, SHELL, [], opts())
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef11-partner' }, SHELL, [], opts())
    const plain = heldSessionId('abcdef0123456789abcdef10')
    const partner = heldSessionId('abcdef0123456789abcdef11-partner')
    await until(() => !!helper.holders.get(plain)?.attached && !!helper.holders.get(partner)?.attached, 'both attached')
    helper.holders.get(plain)!.output('PS C:\\> echo before the crash\r\nbefore the crash\r\n')
    crash(first)
    expect(existsSync(join(root, 'app-running.json'))).toBe(true)

    // Second run: every held terminal is attached at once, before any tab asks
    // (the away clock itself is the holder's: helper/src/serve.rs tests it).
    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true })
    await until(() => helper.holders.get(plain)!.attaches === 2 && helper.holders.get(partner)!.attaches === 2, 'the keepers')

    // The restored tab with the same id: its terminal again, not a new shell.
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef10' }, SHELL, [], opts())
    const seen: string[] = []
    p.onData((d) => seen.push(d))
    // Not known until the take-over attached; then no launch line is typed.
    expect(heldNow(p)).toBeUndefined()
    expect(await (p as HelperPty).adoption).toBe(true)
    expect(heldNow(p)).toBe(true)
    await until(() => seen.join('').includes('before the crash'), 'the replay')
    expect(helper.holds()).toBe(2)
    expect(helper.holders.get(plain)!.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    // The tab's attach replaced the keeper's.
    await until(() => helper.holders.get(plain)!.attaches === 3, 'the tab to replace the keeper')
  })

  it("with holders that offer the screen reads: a plain terminal's connections ack them, a take-over reads its holder's size once, before its attach, and an agent session's connection acks none when its provider is not in deps.screens (2.1.3-beta.13, plan section A1; 2.1.3-beta.14 B2)", async () => {
    helper.holderCaps = ['core', 'local', 'hooks', 'mcp', 'screen']
    const first = await startedWith(makeManager(), ON_BOTH)
    setSessionHelper(first)
    const id = 'abcdef0123456789abcdef1a'
    spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    const sid = heldSessionId(id)
    await until(() => !!helper.holders.get(sid)?.attached, 'the terminal to attach')
    expect(helper.holders.get(sid)!.attached!.ackedCaps).toContain('screen')
    // A new terminal has no replay to wait for: no read.
    expect(helper.holders.get(sid)!.screenReads).toBe(0)
    const agent = 'abcdef0123456789abcdef1b'
    spawnAgentPty(claudeTab(agent), SHELL, [], agentOpts())
    const asid = heldAgentSessionId(agent, 'claude')
    await until(() => !!helper.holders.get(asid)?.attached, 'the agent session to attach')
    expect(helper.holders.get(asid)!.attached!.ackedCaps).not.toContain('screen')
    crash(first)

    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true })
    await until(() => helper.holders.get(sid)!.attaches === 2, 'the keeper')
    const p = spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    expect(await (p as HelperPty).adoption).toBe(true)
    const h = helper.holders.get(sid)!
    expect(h.attached!.ackedCaps).toContain('screen')
    expect(h.screenReads).toBe(1)
    expect(h.attached!.frames.map((f) => f.t).filter((t) => t === 'screen.read' || t === 'term.attach')).toEqual(['screen.read', 'term.attach'])
  })

  it("with holders that offer every cap, paste included: a session on this computer acks no paste, since its pictures go through this computer's own clipboard (2.1.3-beta.21, ADR-032 decision 8)", async () => {
    helper.holderCaps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste']
    const m = await startedWith(makeManager(), ON_BOTH)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdefe8'
    spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    const sid = heldSessionId(id)
    await until(() => !!helper.holders.get(sid)?.attached, 'the terminal to attach')
    const plain = helper.holders.get(sid)!
    expect(plain.caps).toContain('paste')
    // It acks what it asks for and is offered (the screen reads), never paste.
    expect(plain.attached!.ackedCaps).toContain('screen')
    expect(plain.attached!.ackedCaps).not.toContain('paste')
    const agent = 'abcdef0123456789abcdefe9'
    spawnAgentPty(claudeTab(agent), SHELL, [], agentOpts())
    const asid = heldAgentSessionId(agent, 'claude')
    await until(() => !!helper.holders.get(asid)?.attached, 'the agent session to attach')
    const held = helper.holders.get(asid)!
    expect(held.caps).toContain('paste')
    expect(held.attached!.ackedCaps).not.toContain('paste')
  })

  it('a launch names this app process (`appPid`) to a holder whose hello offers `app`, a plain terminal and an agent session alike, and acks nothing for it; a holder from before it gets the launch as before', async () => {
    helper.holderCaps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app']
    const m = await startedWith(makeManager(), ON_BOTH)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdefea'
    spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    const sid = heldSessionId(id)
    await until(() => !!helper.holders.get(sid)?.attached, 'the terminal to attach')
    const plain = helper.holders.get(sid)!
    expect(plain.launch).toMatchObject({ t: 'term.launch', appPid: process.pid })
    expect(plain.attached!.ackedCaps).not.toContain('app')
    const agent = 'abcdef0123456789abcdefeb'
    spawnAgentPty(claudeTab(agent), SHELL, [], agentOpts())
    const asid = heldAgentSessionId(agent, 'claude')
    await until(() => !!helper.holders.get(asid)?.attached, 'the agent session to attach')
    expect(helper.holders.get(asid)!.launch).toMatchObject({ t: 'term.launch', appPid: process.pid })
    // A holder whose hello does not offer `app` (from before 2.1.3-beta.24),
    // which would refuse the field: the launch is the frame it was.
    helper.holderCaps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste']
    const older = 'abcdef0123456789abcdefec'
    spawnPlainPty({ plain: true, sessionId: older }, SHELL, [], opts())
    const osid = heldSessionId(older)
    await until(() => !!helper.holders.get(osid)?.attached, 'the older holder\'s terminal to attach')
    expect(Object.keys(helper.holders.get(osid)!.launch ?? {})).not.toContain('appPid')
  })

  it('after a crash, the keeper\'s attach and the restored tab\'s take-over name this app process to a holder whose hello offers `app`, so a terminal this run did not launch is kept through a stall of it; a holder from before it gets each attach as before', async () => {
    helper.holderCaps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app']
    const first = await started(makeManager())
    setSessionHelper(first)
    const id = 'abcdef0123456789abcdefed'
    spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    const sid = heldSessionId(id)
    await until(() => !!helper.holders.get(sid)?.attached, 'the terminal to attach')
    helper.holderCaps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste']
    const older = 'abcdef0123456789abcdefee'
    spawnPlainPty({ plain: true, sessionId: older }, SHELL, [], opts())
    const osid = heldSessionId(older)
    await until(() => !!helper.holders.get(osid)?.attached, 'the older holder\'s terminal to attach')
    expect(helper.holders.get(sid)!.caps).toContain('app')
    expect(helper.holders.get(osid)!.caps).not.toContain('app')
    crash(first)

    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true })
    await until(() => helper.holders.get(sid)!.attaches === 2 && helper.holders.get(osid)!.attaches === 2, 'the keepers')
    const attachesOf = (s: string) => helper.holders.get(s)!.requests.filter((r) => r.t === 'term.attach')
    expect(attachesOf(sid)[1]).toEqual({ t: 'term.attach', id: expect.any(Number), from: 0, appPid: process.pid })
    expect(attachesOf(osid)[1]).toEqual({ t: 'term.attach', id: expect.any(Number), from: 0 })
    // The restored tab takes it over, naming this process too.
    const p = spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    expect(await (p as HelperPty).adoption).toBe(true)
    await until(() => helper.holders.get(sid)!.attaches === 3, 'the tab to replace the keeper')
    expect(attachesOf(sid)[2]).toMatchObject({ t: 'term.attach', appPid: process.pid })
  })

  it("the redraw after a replay from the middle: one resize at the tab's size on the console built into Windows (a plain terminal, launched or taken over, and a Claude Code session), one row shorter and back on node-pty's bundled ConPTY and off Windows (2.1.3-beta.13, plan section A4)", async () => {
    const first = await startedWith(makeManager(), ON_BOTH)
    setSessionHelper(first)
    const id = 'abcdef0123456789abcdef1c'
    const plain = spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    expect(plain).toBeInstanceOf(HelperPty)
    expect((plain as HelperPty).redrawWay).toBe('same-size')
    const claude = spawnAgentPty(claudeTab('abcdef0123456789abcdef1d'), SHELL, [], agentOpts())
    expect(claude).toBeInstanceOf(HelperPty)
    expect((claude as HelperPty).redrawWay).toBe('same-size')
    const codex = spawnAgentPty(codexTab('abcdef0123456789abcdef1e'), CMD, NPM_LINE, agentOpts({ useConptyDll: true }))
    expect(codex).toBeInstanceOf(HelperPty)
    expect((codex as HelperPty).redrawWay).toBe('nudge')
    const sid = heldSessionId(id)
    await until(() => !!helper.holders.get(sid)?.attached, 'the terminal to attach')
    crash(first)

    const second = makeManager()
    setSessionHelper(second)
    const secondUp = second.start({ atStartup: true })
    await until(() => helper.holders.get(sid)!.attaches === 2, 'the keeper')
    const p = spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    expect(await (p as HelperPty).adoption).toBe(true)
    expect((p as HelperPty).redrawWay).toBe('same-size')

    // The managers below share this root, and their copy of the helper is
    // `aicc-helper`, not `aicc-helper.exe`, so the first of them makes one,
    // through a `.new-` staging folder. second's start ends with its sweep of
    // old folders (removeOldVersionFolders), which removes every staging
    // folder it finds: they start once that sweep is done, or the sweep can
    // take the staging folder mid-copy and that manager never gets ready.
    await secondUp
    for (const platform of ['linux', 'darwin'] as const) {
      const m = await started(makeManager({ platform, checkEndpointFolder: () => null }))
      const q = m.spawn({ plain: true, sessionId: 'abcdef0123456789abcdef1f' }, '/bin/bash', ['-l'], { name: 'xterm-256color', cols: 80, rows: 24, cwd: '/home/u', env: { PATH: '/bin' } })
      expect(q, platform).toBeInstanceOf(HelperPty)
      expect((q as HelperPty).redrawWay, platform).toBe('nudge')
    }
  })

  it('the held terminals are kept from their records at once, even when the listing fails', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef20' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef20')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    crash(first)
    helper.listFails = true
    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true })
    await until(() => helper.holders.get(sid)!.attaches === 2, 'the keeper')
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef20' }, SHELL, [], opts())
    expect(await (p as HelperPty).adoption).toBe(true)
  })

  it('a take-over that cannot reach its holder: a new shell the usual way, and the launch lines are typed', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef21' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef21')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    crash(first)
    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true })
    await until(() => helper.holders.get(sid)!.attaches === 2, 'the keeper')
    // The holder goes after the keeper reached it, before the tab asks.
    const h = helper.holders.get(sid)!
    h.ended = true
    h.dropAll()
    const writes: string[] = []
    ptySpawn.mockImplementation(() => ({ ...fakeDirect(), write: (d: string) => writes.push(d) }))
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef21' }, SHELL, [], opts())
    expect(p).toBeInstanceOf(HelperPty)
    expect(await (p as HelperPty).adoption).toBe(false)
    expect(heldNow(p)).toBe(false)
    expect(ptySpawn).toHaveBeenCalledTimes(1)
    // What pty-manager types once it knows goes to the new shell.
    p.write('Set-Location -LiteralPath x\r')
    expect(writes).toEqual(['Set-Location -LiteralPath x\r'])
  })

  it('a take-over the holder will not attach: the same, a new shell and its launch lines', async () => {
    // A holder whose terminal was never launched answers an attach with not-found.
    const store = join(root, 'store')
    const h = new FakeHolder(heldSessionId('abcdef0123456789abcdef22'), 'abcdef0123456789abcdef22', store)
    helper.holders.set(h.sid, h)
    const record = h.record()
    const direct = vi.fn(() => fakeDirect())
    const p = new HelperPty({
      sid: h.sid, label: h.label, adopt: record,
      spec: { argv: [SHELL], cwd: CWD, env: ENV, cols: 80, rows: 24 },
      driver: {
        hold: async () => { throw new Error('not used') },
        connect: (r) => HolderConnection.open({ record: r, os: 'windows', openStream: helper.openStream }),
        direct, ending: () => {}, attachedChanged: () => {}, log: () => {},
      },
    })
    expect(heldNow(p)).toBeUndefined()
    expect(await p.adoption).toBe(false)
    expect(direct).toHaveBeenCalledTimes(1)
    expect(p.throughHelper).toBe(false)
  })

  it('a new shell it falls back to that does not start is said as this tab\'s, with the library\'s reason (#870)', async () => {
    const store = join(root, 'store')
    const h = new FakeHolder(heldSessionId('abcdef0123456789abcdef23'), 'abcdef0123456789abcdef23', store)
    helper.holders.set(h.sid, h)
    // node-pty's Windows terminal: its agent tells a start that did not connect, and WindowsTerminal, the first to hear it, emits 'exit'.
    const listeners: Array<(e: unknown) => void> = []
    const exits: Array<(e: { exitCode: number }) => void> = []
    const agent = { exitCode: undefined as number | undefined, _onError: { fire: (e: unknown) => { for (const l of [...listeners]) l(e) } } }
    listeners.push(() => { for (const cb of exits) cb({ exitCode: agent.exitCode! }) })
    const failing = { ...fakeDirect(), _agent: agent, onExit: (cb: (e: { exitCode: number }) => void) => { exits.push(cb); return { dispose() {} } } } as unknown as IPty
    const p = new HelperPty({
      sid: h.sid, label: h.label, adopt: h.record(),
      spec: { argv: [SHELL], cwd: CWD, env: ENV, cols: 80, rows: 24 },
      driver: {
        hold: async () => { throw new Error('not used') },
        connect: (r) => HolderConnection.open({ record: r, os: 'windows', openStream: helper.openStream }),
        direct: () => watchPtyStart({ start: 'usual' }, () => failing), ending: () => {}, attachedChanged: () => {}, log: () => {},
      },
    })
    const ended: Array<[number, string | null | undefined]> = []
    p.onExit(({ exitCode }) => { ended.push([exitCode, ptyStartFailure(p)?.reason]) })
    expect(await p.adoption).toBe(false)
    agent.exitCode = -1
    agent._onError.fire(new Error('Timed out waiting for ConPTY output worker'))
    expect(ended).toEqual([[-1, 'Timed out waiting for ConPTY output worker']])
  })

  it('a held terminal no tab shows is listed tabless, and Re-attach opens a Terminal only tab bound to it', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef12' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef12')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    helper.holders.get(sid)!.output('kept output\r\n')
    crash(first)

    const second = await started(makeManager())
    setSessionHelper(second)
    second.noteSavedTabs([])
    const status = await second.status()
    expect(status.sessions).toEqual([{ id: sid, kind: 'plain', label: 'Terminal', startedAt: helper.holders.get(sid)!.started, attached: false, tabOpen: false }])
    const r = await second.reattach(sid)
    expect(r).toEqual({ ok: true, tab: { id: 'newtab0123456789abcdef01', label: 'Terminal', open: true, partner: false } })
    const p = spawnPlainPty({ plain: true, sessionId: 'newtab0123456789abcdef01' }, SHELL, [], opts())
    const seen: string[] = []
    p.onData((d) => seen.push(d))
    expect(await (p as HelperPty).adoption).toBe(true)
    await until(() => seen.join('').includes('kept output'), 'the replay in the new tab')
    second.noteSavedTabs([{ id: 'newtab0123456789abcdef01', label: 'Terminal' }])
    await until(() => (second as unknown as { live: Map<string, HelperPty> }).live.get(sid)?.isAttached === true, 'attached')
    const after = await second.status()
    expect(after.sessions[0]).toMatchObject({ id: sid, attached: true, tabOpen: true })
    expect(await second.reattach(sid)).toEqual({ ok: false, message: 'That terminal is already showing in a tab.', messageCode: 'already-showing' })
    // Its first tab, if it comes back, starts a terminal of its own and leaves this one alone.
    expect(second.sidFor('abcdef0123456789abcdef12')).not.toBe(sid)
  })

  it('a partner terminal with its tab open: Re-attach brings that tab forward on its partner', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef13-partner' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef13-partner')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    crash(first)
    const second = await started(makeManager())
    second.noteSavedTabs([{ id: 'abcdef0123456789abcdef13', label: 'API', customName: 'Payments' }])
    const status = await second.status()
    expect(status.sessions[0]).toMatchObject({ id: sid, kind: 'partner', label: 'Payments, partner terminal', attached: false, tabOpen: true })
    expect(await second.reattach(sid)).toEqual({ ok: true, tab: { id: 'abcdef0123456789abcdef13', label: 'Payments, partner terminal', open: false, partner: true } })
  })

  it("this computer's partner of a far tab (Command buttons v1): Re-attach names its place, so the tab shows that one", async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef14-partner-here' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef14-partner-here')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    crash(first)
    const second = await started(makeManager())
    second.noteSavedTabs([{ id: 'abcdef0123456789abcdef14', label: 'API', customName: 'Payments' }])
    const status = await second.status()
    expect(status.sessions[0]).toMatchObject({ id: sid, kind: 'partner', label: 'Payments, partner terminal', attached: false, tabOpen: true })
    expect(await second.reattach(sid)).toEqual({ ok: true, tab: { id: 'abcdef0123456789abcdef14', label: 'Payments, partner terminal', open: false, partner: true, place: 'here' } })
  })
})

describe('a normal quit ends every terminal through the helper', () => {
  it('ends the tabs\' holders and the kept ones, and removes the running mark', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef14' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef14')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    const done = m.shutdown()
    // The mark goes at once: a normal quit, so nothing is taken over next time.
    expect(existsSync(join(root, 'app-running.json'))).toBe(false)
    expect(done).not.toBeNull()
    await done
    expect(helper.holders.get(sid)!.ended).toBe(true)
    // And nothing new goes through the helper after the quit began.
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef1f' }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
  })

  it('a quit with nothing through the helper waits for nothing', async () => {
    const m = await started(makeManager())
    expect(m.shutdown()).toBeNull()
  })

  it('a quit right after a crash start: the keepers still connecting are ended once they are up, and the quit\'s answer waits for them', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef23' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef23')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    crash(first)
    const second = makeManager()
    void second.start({ atStartup: true })
    // No wait: the keeper is still connecting.
    const done = second.shutdown()
    expect(done).not.toBeNull()
    await done
    expect(helper.holders.get(sid)!.ended).toBe(true)
  })

  it('a terminal still starting at the quit starts no holder at all (PR review: a start no longer wanted starts nothing)', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    const before = helper.holds()
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef24' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef24')
    const exits: number[] = []
    p.onExit((e) => exits.push(e.exitCode))
    const done = m.shutdown()
    expect(done).not.toBeNull()
    await done
    await tick(50)
    expect(helper.holds()).toBe(before)
    expect(helper.holders.get(sid)).toBeUndefined()
    expect(exits).toHaveLength(1)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a terminal whose holder was already being started at the quit is ended once its holder is up', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    let open!: () => void
    helper.holdGate = new Promise<void>((r) => { open = r })
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef25' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef25')
    await until(() => helper.holds() === 1, 'the hold under way')
    const done = m.shutdown()
    expect(done).not.toBeNull()
    helper.holdGate = null
    open()
    await done
    await until(() => helper.holders.get(sid)?.ended === true, 'the end of the late holder')
  })

  it('one a normal quit could not reach is ended at the next start, not kept', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef15' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef15')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    // The quit's end never arrived.
    crash(m)
    rmSync(join(root, 'app-running.json'))
    const next = await started(makeManager())
    await until(() => helper.holders.get(sid)!.ended, 'the leftover to end')
    expect(next.serviceState().held).toBe(0)
  })

  it('a tab closed ends its holder; End on the page ends one too', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef16' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef16')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    const exits: number[] = []
    p.onExit((e) => exits.push(e.exitCode))
    expect(m.serviceState().held).toBe(1)
    p.kill()
    await until(() => helper.holders.get(sid)!.ended && exits.length === 1, 'the end')

    const q = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef17' }, SHELL, [], opts())
    const sid2 = heldSessionId('abcdef0123456789abcdef17')
    await until(() => !!helper.holders.get(sid2)?.attached, 'attached')
    const qExits: number[] = []
    q.onExit((e) => qExits.push(e.exitCode))
    expect(await m.endSession(sid2)).toEqual({ ok: true })
    expect(helper.holders.get(sid2)!.ended).toBe(true)
    expect(qExits).toHaveLength(1)
  })

  it('a program that ends by itself: the tab sees its exit code and the holder is ended', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef18' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef18')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    const exits: number[] = []
    p.onExit((e) => exits.push(e.exitCode))
    helper.holders.get(sid)!.exitChild(3)
    await until(() => exits.length === 1 && helper.holders.get(sid)!.ended, 'the exit')
    expect(exits).toEqual([3])
  })
})

describe('which terminals, and the hold step', () => {
  it('a terminal without the plain mark (a sign-in, an install or update command, the first-run install) starts the usual way with the helper on', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    expect(spawnPlainPty({ sessionId: 'abcdef0123456789abcdef40' }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
    expect(spawnPlainPty({ sessionId: 'abcdef0123456789abcdef41', plain: false }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
    expect(m.spawn({ sessionId: 'abcdef0123456789abcdef42' }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn).toHaveBeenCalledTimes(3)
    expect(helper.holds()).toBe(0)
  })

  it('a holder that runs already for the terminal (hold exits 3) is used, not refused', async () => {
    const m = await started(makeManager({
      exec: async (file, args) => {
        if (args[0] !== 'hold') return helper.exec(file, args)
        // It started meanwhile: the helper says so and the app connects to it.
        await helper.exec(file, args)
        return { code: 3, stdout: '', stderr: 'aicc-helper: a holder for this session is already running\n' }
      },
    }))
    setSessionHelper(m)
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef43' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef43')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    expect((p as HelperPty).throughHelper).toBe(true)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a record left for the terminal whose holder is gone does not stop a new holder', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    const sid = heldSessionId('abcdef0123456789abcdef44')
    // Nobody answers at its endpoint.
    new FakeHolder(sid, 'abcdef0123456789abcdef44', join(root, 'store')).writeRecord()
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef44' }, SHELL, [], opts())
    await until(() => !!helper.holders.get(sid)?.attached, 'a new holder attached')
    expect((p as HelperPty).throughHelper).toBe(true)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a holder Windows keeps inside the app\'s job: the page says a held terminal does not survive a crash', async () => {
    helper.insideJob = true
    const m = await started(makeManager())
    setSessionHelper(m)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef45' }, SHELL, [], opts())
    await until(() => !!helper.holders.get(heldSessionId('abcdef0123456789abcdef45'))?.attached, 'attached')
    expect((await m.status()).helper.detail).toBe(HELPER_SENTENCES.insideJob)
    // 2.1.3-beta.32 (plan D57): the same as its own field, with no reason code beside it.
    expect((await m.status()).helper).toMatchObject({ outlivesApp: false })
    expect((await m.status()).helper.detailCode).toBeUndefined()
  })

  // 2.1.3-beta.37 lane HELPERPROBE round 2: `hold --detach` prints its job note
  // BEFORE it waits for the holder (helper/src/main.rs), so inside a job that
  // forbids leaving it every failed start began with the note, and the app,
  // which kept only the first line, reported the note as the reason.
  const JOB_NOTE = "aicc-helper: note: this process's job does not let a process leave it, so the holder runs inside the job and ends when the job does"

  it('a failed start inside a job gives the helper\'s failure as its reason, not the job note printed before it', async () => {
    helper.holdFails = { code: 1, stderr: `${JOB_NOTE}\naicc-helper: the holder (process 1528) did not write its record in 15 seconds\n` }
    const m = await started(makeManager())
    setSessionHelper(m)
    const logs: string[] = []
    ;(m as unknown as { deps: { log: (s: string) => void } }).deps.log = (s) => logs.push(s)
    const app = 'abcdef0123456789abcdef46'
    const p = spawnPlainPty({ plain: true, sessionId: app }, SHELL, [], opts())
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect((p as HelperPty).throughHelper).toBe(false)
    const said = logs.find((l) => l.includes('because the helper could not hold it'))
    expect(said).toBe(`[session-helper] ${heldSessionId(app)}: starting it the usual way, because the helper could not hold it: aicc-helper: the holder (process 1528) did not write its record in 15 seconds`)
    expect(said).not.toContain('job does not let')
    expect(helper.holders.size).toBe(0)
  })

  // When the app's own wait (HOLD_TIMEOUT_MS) ends `hold --detach`, execFile kills
  // it, and the holder it already started keeps running: only the helper's own
  // deadline ends the holder it started. The start then falls back to the usual
  // way, so a holder of the session must not outlive that start.
  describe('a hold --detach the app\'s own wait ended', () => {
    const NOTE_ONLY = `${JOB_NOTE}\n`

    it('ends the holder that appeared meanwhile, with its record, before the usual start begins, and no other session\'s', async () => {
      const m = await started(makeManager())
      setSessionHelper(m)
      // A holder of another session, up before: it is not this start's to end.
      const other = 'ptother0123456789abcdef0123456789'
      await helper.exec(bundled, ['hold', '--store', join(root, 'store'), '--session', other, '--label', 'other', '--detach'])
      helper.holdTimesOut = { stderr: NOTE_ONLY }
      const logs: string[] = []
      ;(m as unknown as { deps: { log: (s: string) => void } }).deps.log = (s) => logs.push(s)
      const endedWhenTheUsualStartBegan: boolean[] = []
      ptySpawn.mockImplementation(() => {
        endedWhenTheUsualStartBegan.push(helper.made[1]?.ended ?? false)
        return fakeDirect()
      })
      const app = 'abcdef0123456789abcdef48'
      const p = spawnPlainPty({ plain: true, sessionId: app }, SHELL, [], opts())
      await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
      expect((p as HelperPty).throughHelper).toBe(false)
      expect(helper.made).toHaveLength(2)
      const holder = helper.made[1]
      expect(holder.sid).toBe(heldSessionId(app))
      expect(helper.holders.get(other)?.endsAsked).toBe(0)
      expect(helper.holders.get(other)?.ended).toBe(false)
      expect(existsSync(join(root, 'store', `${other}.json`))).toBe(true)
      expect(holder.endsAsked).toBe(1)
      expect(holder.ended).toBe(true)
      expect(endedWhenTheUsualStartBegan).toEqual([true])
      expect(existsSync(join(root, 'store', `${heldSessionId(app)}.json`))).toBe(false)
      expect(helper.holds()).toBe(2)
      expect([...helper.holders.values()].filter((h) => !h.ended && !h.gone).map((h) => h.sid)).toEqual([other])
      // The reason is the wait, as item 2 says; the tab's start is not held.
      expect(logs.find((l) => l.includes('because the helper could not hold it'))).toContain("the helper did not answer within the app's wait")
    })

    it('a holder that does not answer its end is named in the log, and the usual start still begins', async () => {
      helper.holdTimesOut = { stderr: NOTE_ONLY }
      const m = await started(makeManager())
      setSessionHelper(m)
      const logs: string[] = []
      ;(m as unknown as { deps: { log: (s: string) => void } }).deps.log = (s) => logs.push(s)
      // The holder is up and its record is there, but nothing can connect to it.
      const origOpen = helper.openStream
      helper.openStream = async () => { throw new Error('no holder at that endpoint') }
      const app = 'abcdef0123456789abcdef49'
      const p = spawnPlainPty({ plain: true, sessionId: app }, SHELL, [], opts())
      await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
      helper.openStream = origOpen
      expect((p as HelperPty).throughHelper).toBe(false)
      const said = logs.find((l) => l.includes('the timed-out start left'))
      expect(said).toContain(heldSessionId(app))
      expect(said).toContain('did not answer its end')
      expect(said).toContain('no holder at that endpoint')
    })

    // HELPERPROBE round 4 (recheck item 1, a regression of round 3 item 5): the
    // sweep reads the store by session id, and a killed `hold --detach` printed
    // no record, so the sweep alone cannot tell its own holder from another
    // start's. A Restart while that exec is still out starts the same id again:
    // the next start waits at most ENDING_WAIT_MS (5 s) for the first to end,
    // then runs its own hold. Its holder, or the late one it connected to, is
    // not the timed-out start's to end. So is the holder the clean-up before
    // the start found: the start did not start it.
    describe('only a holder this start could have started', () => {
      /** The first `hold` of the test stays out until `endFirst`, then the app's
       *  own wait ends it; `then` runs before it answers (a holder it started). */
      function firstHoldOut(then: () => Promise<void> = async () => {}) {
        let endFirst!: () => void
        const out = new Promise<void>((r) => { endFirst = r })
        const exec = helper.exec
        let holds = 0
        let second: ((file: string, args: string[]) => Promise<ExecResult>) | null = null
        helper.exec = async (file, args) => {
          if (args[0] !== 'hold') return exec(file, args)
          holds++
          if (holds === 1) {
            helper.calls.push({ file, args })
            await out
            await then()
            return { code: null, stdout: '', stderr: NOTE_ONLY, timedOut: true }
          }
          return second ? second(file, args) : exec(file, args)
        }
        return {
          endFirst: () => endFirst(),
          holds: () => holds,
          /** How the holds after the first are answered (default: as the fake does). */
          thenHold: (f: (file: string, args: string[]) => Promise<ExecResult>) => { second = f },
          exec,
        }
      }

      /** A Restart of `app`'s tab while its first hold is out: the first terminal
       *  is ended, the tab starts again, and the next start, past its 5 s wait
       *  for the first to end, comes up through the helper. */
      async function restartWhileHeld(app: string, first: ReturnType<typeof firstHoldOut>): Promise<IPty> {
        const p = spawnPlainPty({ plain: true, sessionId: app }, SHELL, [], opts())
        await until(() => first.holds() === 1, 'the first hold under way')
        p.kill()
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        try {
          const next = spawnPlainPty({ plain: true, sessionId: app }, SHELL, [], opts())
          await stepUntil(() => first.holds() === 2 && helper.made.length >= 1 && !!helper.holders.get(heldSessionId(app))?.attached, 'the next start\'s holder, attached')
          return next
        } finally {
          vi.useRealTimers()
        }
      }

      it('the next start\'s own holder, up while the timed-out start was still out, is not ended, and its tab stays held', async () => {
        const m = await started(makeManager())
        setSessionHelper(m)
        const logs: string[] = []
        ;(m as unknown as { deps: { log: (s: string) => void } }).deps.log = (s) => logs.push(s)
        const app = 'abcdef0123456789abcdef4c'
        const sid = heldSessionId(app)
        const first = firstHoldOut()
        const next = await restartWhileHeld(app, first)
        expect(helper.made).toHaveLength(1)
        const its = helper.made[0]
        expect(its.sid).toBe(sid)
        first.endFirst()
        await until(() => logs.some((l) => l.includes('because the helper could not hold it')), 'the first start to give up')
        await tick(50)
        expect(its.endsAsked).toBe(0)
        expect(its.ended).toBe(false)
        expect(existsSync(join(root, 'store', `${sid}.json`))).toBe(true)
        expect((next as HelperPty).throughHelper).toBe(true)
        expect(ptySpawn).not.toHaveBeenCalled()
        expect(logs.some((l) => l.includes('timed-out start left running'))).toBe(false)
        expect(logs.find((l) => l.includes('a later start of this terminal began'))).toBe(`[session-helper] ${sid}: the holder the store has for it after the timed-out start is not ended: a later start of this terminal began meanwhile, and it is that start's`)
      })

      it('the late holder the next start connected to (its hold found it running) is not ended either', async () => {
        const m = await started(makeManager())
        setSessionHelper(m)
        const logs: string[] = []
        ;(m as unknown as { deps: { log: (s: string) => void } }).deps.log = (s) => logs.push(s)
        const app = 'abcdef0123456789abcdef4d'
        const sid = heldSessionId(app)
        const first = firstHoldOut()
        // The first start's holder comes up late: after the next start's
        // clean-up looked, before its hold, which then finds it running (3).
        first.thenHold(async (file, args) => {
          await first.exec(file, args)
          return first.exec(file, args)
        })
        const next = await restartWhileHeld(app, first)
        expect(helper.made).toHaveLength(1)
        const late = helper.made[0]
        expect(late.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
        first.endFirst()
        await until(() => logs.some((l) => l.includes('because the helper could not hold it')), 'the first start to give up')
        await tick(50)
        expect(late.endsAsked).toBe(0)
        expect(late.ended).toBe(false)
        expect(helper.holders.get(sid)).toBe(late)
        expect((next as HelperPty).throughHelper).toBe(true)
        expect(ptySpawn).not.toHaveBeenCalled()
      })

      it('a start of another session while it was out does not stop it ending its own holder', async () => {
        const m = await started(makeManager())
        setSessionHelper(m)
        const app = 'abcdef0123456789abcdef4e'
        const sid = heldSessionId(app)
        // Its holder comes up and writes its record; then the app's wait ends it.
        const first = firstHoldOut(async () => {
          helper.holdTimesOut = { stderr: NOTE_ONLY }
          try { await first.exec(bundled, ['hold', '--store', join(root, 'store'), '--session', sid, '--label', app, '--detach']) } finally { helper.holdTimesOut = null }
        })
        const p = spawnPlainPty({ plain: true, sessionId: app }, SHELL, [], opts())
        await until(() => first.holds() === 1, 'the first hold under way')
        // Another tab starts, and its hold runs while the first is still out.
        const otherApp = 'abcdef0123456789abcdef4f'
        const other = spawnPlainPty({ plain: true, sessionId: otherApp }, SHELL, [], opts())
        await until(() => !!helper.holders.get(heldSessionId(otherApp))?.attached, 'the other tab\'s holder')
        first.endFirst()
        await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
        expect((p as HelperPty).throughHelper).toBe(false)
        const own = helper.holders.get(sid)!
        expect(own.endsAsked).toBe(1)
        expect(own.ended).toBe(true)
        const others = helper.holders.get(heldSessionId(otherApp))!
        expect(others.endsAsked).toBe(0)
        expect(others.ended).toBe(false)
        expect((other as HelperPty).throughHelper).toBe(true)
      })

      it('the holder the clean-up before the start found, and could not end, is not tried again and not called the timed-out start\'s', async () => {
        const m = await started(makeManager())
        setSessionHelper(m)
        const logs: string[] = []
        ;(m as unknown as { deps: { log: (s: string) => void } }).deps.log = (s) => logs.push(s)
        const app = 'abcdef0123456789abcdef50'
        const sid = heldSessionId(app)
        // A holder an earlier run left for this terminal, that nothing can reach.
        await helper.exec(bundled, ['hold', '--store', join(root, 'store'), '--session', sid, '--label', app, '--detach'])
        const left = helper.holders.get(sid)!
        left.unreachable = true
        const tries: string[] = []
        const open = helper.openStream
        helper.openStream = async (endpoint) => { tries.push(endpoint); return open(endpoint) }
        // Its own hold: out, then ended by the app's wait with no holder of its own written.
        const first = firstHoldOut()
        const p = spawnPlainPty({ plain: true, sessionId: app }, SHELL, [], opts())
        await until(() => first.holds() === 1, 'the hold under way')
        first.endFirst()
        await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
        expect((p as HelperPty).throughHelper).toBe(false)
        expect(tries.filter((e) => e === left.endpoint)).toHaveLength(1)
        expect(logs.filter((l) => l.includes('the holder left for this terminal did not answer'))).toHaveLength(1)
        expect(logs.some((l) => l.includes('timed-out start left running'))).toBe(false)
        expect(logs.find((l) => l.includes('the clean-up before that start found'))).toBe(`[session-helper] ${sid}: the holder the store has for it after the timed-out start is not ended: it is the one the clean-up before that start found, not one that start started`)
      })

      it('a left holder the clean-up ended does not spare the holder the start itself left: that one is still ended', async () => {
        const m = await started(makeManager())
        setSessionHelper(m)
        const app = 'abcdef0123456789abcdef51'
        const sid = heldSessionId(app)
        await helper.exec(bundled, ['hold', '--store', join(root, 'store'), '--session', sid, '--label', app, '--detach'])
        const left = helper.holders.get(sid)!
        // Its holder comes up and writes its record; then the app's wait ends it.
        const first = firstHoldOut(async () => {
          helper.holdTimesOut = { stderr: NOTE_ONLY }
          try { await first.exec(bundled, ['hold', '--store', join(root, 'store'), '--session', sid, '--label', app, '--detach']) } finally { helper.holdTimesOut = null }
        })
        const p = spawnPlainPty({ plain: true, sessionId: app }, SHELL, [], opts())
        await until(() => first.holds() === 1, 'the hold under way')
        expect(left.endsAsked).toBe(1)
        expect(left.ended).toBe(true)
        first.endFirst()
        await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
        expect((p as HelperPty).throughHelper).toBe(false)
        const own = helper.holders.get(sid)!
        expect(own).not.toBe(left)
        expect(own.endsAsked).toBe(1)
        expect(own.ended).toBe(true)
        expect(existsSync(join(root, 'store', `${sid}.json`))).toBe(false)
      })
    })
  })

  describe('holdFailureReason', () => {
    it('skips the job note by its text, wherever it stands, and names the line that says why the start failed', () => {
      const why = 'aicc-helper: the holder (process 1528) did not write its record in 15 seconds'
      expect(holdFailureReason(`${JOB_NOTE}\n${why}\n`, 1)).toBe(why)
      expect(holdFailureReason(`${why}\n${JOB_NOTE}\n`, 1)).toBe(why)
      expect(holdFailureReason(`\r\n  ${JOB_NOTE}\r\n  ${why}  \r\n`, 1)).toBe(why)
      const exited = 'aicc-helper: the holder (process 77) exited before it was ready (exit code: 1): the pipe could not be bound'
      expect(holdFailureReason(`${JOB_NOTE}\n${exited}\n`, 1)).toBe(exited)
    })

    it('a stderr that has no note is read as before: its first line', () => {
      expect(holdFailureReason('aicc-helper: could not start the holder: access denied\nsecond line\n', 1)).toBe('aicc-helper: could not start the holder: access denied')
      expect(holdFailureReason('timed out', null)).toBe('timed out')
    })

    it('when stderr says nothing, the reason is the exit code, or the app\'s own wait when that wait ended it', () => {
      const waited = `the helper did not answer within the app's wait of ${HOLD_TIMEOUT_MS / 1000} seconds`
      expect(holdFailureReason('', 4)).toBe('the helper exited with 4')
      expect(holdFailureReason('\n  \n', 4)).toBe('the helper exited with 4')
      expect(holdFailureReason('', null, { timedOut: true })).toBe(waited)
      expect(holdFailureReason('\n  \n', null, { timedOut: true })).toBe(waited)
    })

    // HELPERPROBE round 4 (recheck item 3): no exit code is not always the
    // app's wait. A helper that could not be run (a spawn error) and one the
    // app stopped for printing too much leave none either, and took no 20 s:
    // only Node's own mark of its timeout (execResultOf) gives the wait.
    it('no exit code without the app\'s own wait: a spawn error, a stop for printing too much, a signal, each in its own words', () => {
      const wait = "the app's wait"
      expect(holdFailureReason('', null, { failure: 'ENOENT' })).toBe('the helper could not be run (ENOENT)')
      expect(holdFailureReason(`${JOB_NOTE}\n`, null, { failure: 'EACCES' })).toBe('the helper could not be run (EACCES)')
      expect(holdFailureReason('', null, { failure: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' })).toBe('the app stopped the helper: it printed more than the app reads (ERR_CHILD_PROCESS_STDIO_MAXBUFFER)')
      expect(holdFailureReason('', null, { failure: 'SIGKILL' })).toBe('the helper was ended by SIGKILL')
      expect(holdFailureReason('', null)).toBe('the helper ended with no exit code')
      for (const failure of ['ENOENT', 'EACCES', 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', 'SIGKILL', undefined]) {
        expect(holdFailureReason('', null, failure ? { failure } : {})).not.toContain(wait)
      }
    })

    // `hold --detach` prints the note before it waits. When the app's own wait
    // (HOLD_TIMEOUT_MS, longer than the helper's 15 s) ends it first, execFile
    // kills it with the note as everything it said and no exit code: the
    // note is then the one line that says nothing of why.
    it('the note is never the reason when it is all there is: no exit code gives the app\'s own wait, an exit code gives the code', () => {
      expect(holdFailureReason(`${JOB_NOTE}\n`, null, { timedOut: true })).toBe(`the helper did not answer within the app's wait of ${HOLD_TIMEOUT_MS / 1000} seconds`)
      expect(holdFailureReason(`\r\n  ${JOB_NOTE}  \r\n`, null, { timedOut: true })).toContain('did not answer')
      expect(holdFailureReason(`${JOB_NOTE}\n`, 1)).toBe('the helper exited with 1')
      expect(holdFailureReason(`${JOB_NOTE}\n`, 1)).not.toContain('job does not let')
      expect(holdFailureReason(`${JOB_NOTE}\n`, null, { timedOut: true })).not.toContain('job does not let')
      expect(holdFailureReason(`${JOB_NOTE}\n`, null)).not.toContain('job does not let')
    })

    it('matches the note by its fixed words, not by the line being first or by the word note alone', () => {
      expect(holdFailureReason('aicc-helper: note: something else the helper may say one day\naicc-helper: the holder (process 5) did not write its record in 15 seconds\n', 1))
        .toBe('aicc-helper: note: something else the helper may say one day')
    })
  })

  // HELPERPROBE round 4 (recheck item 3): Node's own marks, as execFile gives
  // them (child_process.js execFile): its timeout kills the command with
  // killSignal and marks the error `killed`, with that signal and no exit
  // code; a spawn error is the spawn's own error (a string code); a stop for
  // printing past maxBuffer is ERR_CHILD_PROCESS_STDIO_MAXBUFFER, unmarked.
  // The real marks on each system: session-helper-exec-marks.test.ts (CI).
  describe('execResultOf', () => {
    const failed = (fields: Record<string, unknown>) => Object.assign(new Error('Command failed'), fields)

    it('the app\'s own wait: killed, with the kill signal and no exit code', () => {
      expect(execResultOf(failed({ killed: true, signal: 'SIGTERM', code: null }), '', 'note\n')).toEqual({ code: null, stdout: '', stderr: 'note\n', timedOut: true })
    })

    it('a spawn error: its code is the failure, and it is no timeout', () => {
      const r = execResultOf(failed({ code: 'ENOENT', errno: -4058, syscall: 'spawn' }), undefined, undefined)
      expect(r).toEqual({ code: null, stdout: '', stderr: '', failure: 'ENOENT' })
      expect(r.timedOut).toBeUndefined()
    })

    it('a stop for printing past maxBuffer: its code is the failure, and it is no timeout', () => {
      const r = execResultOf(Object.assign(new RangeError('stdout maxBuffer length exceeded'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }), 'x', '')
      expect(r).toEqual({ code: null, stdout: 'x', stderr: '', failure: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' })
      expect(r.timedOut).toBeUndefined()
    })

    it('a signal from another program: not killed by the app, so the signal is the failure', () => {
      expect(execResultOf(failed({ killed: false, signal: 'SIGKILL', code: null }), '', '')).toEqual({ code: null, stdout: '', stderr: '', failure: 'SIGKILL' })
    })

    it('an exit code is kept as it was, and no error is exit code 0', () => {
      expect(execResultOf(failed({ killed: false, signal: null, code: 3 }), '', 'already\n')).toEqual({ code: 3, stdout: '', stderr: 'already\n' })
      expect(execResultOf(null, 'out\n', '')).toEqual({ code: 0, stdout: 'out\n', stderr: '' })
    })
  })

  // The sweep of round 3 item 5 runs only after the app's own wait: a start
  // that left no exit code another way is reported in its own words and
  // ends nothing. The fake's holdStopped starts the holder before it gives
  // that result, so a sweep that ran would have found its record.
  describe('a hold --detach that gave no exit code but was not ended by the app\'s own wait', () => {
    for (const [failure, words] of [
      ['ENOENT', 'the helper could not be run (ENOENT)'],
      ['ERR_CHILD_PROCESS_STDIO_MAXBUFFER', 'the app stopped the helper: it printed more than the app reads (ERR_CHILD_PROCESS_STDIO_MAXBUFFER)'],
    ] as const) {
      it(`${failure}: logs that, not the app's wait, and ends no holder`, async () => {
        helper.holdStopped = { stderr: '', failure }
        const m = await started(makeManager())
        setSessionHelper(m)
        const logs: string[] = []
        ;(m as unknown as { deps: { log: (s: string) => void } }).deps.log = (s) => logs.push(s)
        const app = failure === 'ENOENT' ? 'abcdef0123456789abcdef4a' : 'abcdef0123456789abcdef4b'
        const p = spawnPlainPty({ plain: true, sessionId: app }, SHELL, [], opts())
        await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
        expect((p as HelperPty).throughHelper).toBe(false)
        const said = logs.find((l) => l.includes('because the helper could not hold it'))
        expect(said).toBe(`[session-helper] ${heldSessionId(app)}: starting it the usual way, because the helper could not hold it: ${words}`)
        expect(said).not.toContain("the app's wait")
        expect(helper.made).toHaveLength(1)
        expect(helper.made[0].endsAsked).toBe(0)
        expect(logs.some((l) => l.includes('timed-out start'))).toBe(false)
      })
    }
  })

  it('a start the app\'s own wait ended, with the job note as everything the helper said, logs the wait and not the note', async () => {
    helper.holdFails = { code: null, stderr: `${JOB_NOTE}\n`, timedOut: true }
    const m = await started(makeManager())
    setSessionHelper(m)
    const logs: string[] = []
    ;(m as unknown as { deps: { log: (s: string) => void } }).deps.log = (s) => logs.push(s)
    const app = 'abcdef0123456789abcdef47'
    const p = spawnPlainPty({ plain: true, sessionId: app }, SHELL, [], opts())
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect((p as HelperPty).throughHelper).toBe(false)
    const said = logs.find((l) => l.includes('because the helper could not hold it'))
    expect(said).toBe(`[session-helper] ${heldSessionId(app)}: starting it the usual way, because the helper could not hold it: the helper did not answer within the app's wait of ${HOLD_TIMEOUT_MS / 1000} seconds`)
    expect(said).not.toContain('job does not let')
    expect(said).not.toContain('exited with null')
  })

  it('a copy that could not be put in place is tried again by a terminal started a minute later', async () => {
    let now = 1_000_000
    writeFileSync(join(dir, 'blocker'), 'a file where the folder should be')
    const m = makeManager({ root: join(dir, 'blocker', 'helper'), now: () => now })
    setSessionHelper(m)
    await m.start({ atStartup: true })
    await until(() => m.serviceState().state === 'failed', 'the failed copy')
    expect((await m.status()).helper.detail).toMatch(/could not be copied into place/)
    rmSync(join(dir, 'blocker'))
    now += 30_000
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef46' }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
    now += 31_000
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef47' }, SHELL, [], opts())
    expect(p).toBeInstanceOf(HelperPty)
    await until(() => (p as HelperPty).isAttached, 'the terminal through the helper')
    await until(() => m.serviceState().state === 'ready', 'ready after the second copy')
    // The copy tried again for that terminal runs its own self-test, which
    // reads and runs the copy and which no start or quit waits for: waited for
    // here, so the teardown never removes the copy while it is still open.
    await until(() => !!(m as unknown as { selfTest?: unknown }).selfTest, 'the self-test after the second copy')
  })

  it('switching on again tests a helper that failed its self-test again, and a pass makes it ready', async () => {
    helper.selfTestOk = false
    const m = makeManager()
    await m.start({ atStartup: true })
    await until(() => m.serviceState().state === 'failed', 'the failed self-test')
    m.stopRouting()
    const selfTests = () => helper.calls.filter((c) => c.args[0] === 'selftest').length
    const before = selfTests()
    helper.selfTestOk = true
    await m.start({ atStartup: false })
    await until(() => m.serviceState().state === 'ready', 'ready after the new self-test')
    expect(selfTests()).toBe(before + 1)
  })

  it('a quit waits only for terminals still through a holder, not for one that started the usual way', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    helper.holdBusy = true
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef48' }, SHELL, [], opts())
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect((p as HelperPty).throughHelper).toBe(false)
    expect(m.shutdown()).toBeNull()
  })
})

// 2.1.3-beta.43 (#849): what the Session helper row kept in a list of its own
// is the app log's: one state line each time the row's state changes
// (createServiceStateLog, as index.ts and app-wiring.ts wire it), and a
// failure's reason in the manager's own [session-helper] line (above). The
// terminals it holds stay a figure, never a line.
describe('this computer\'s helper in the app log: one state line each time the row\'s state changes', () => {
  /** A manager with the app's push wired, and the state lines it writes. `push` is the next push of any other row. */
  function wired() {
    const states: string[] = []
    const state = createServiceStateLog((line) => states.push(line))
    const m = makeManager()
    const push = () => state([sessionHelperRow(m.serviceState())])
    m.onChange(push)
    return { m, states, push }
  }

  it('starting, then ready; a push that changes nothing adds none; switched off: stopped; on again: listening', async () => {
    const { m, states, push } = wired()
    await started(m)
    for (let i = 0; i < 3; i++) push()
    expect(states).toEqual(['[services] helper: unknown -> starting', '[services] helper: starting -> listening'])
    m.stopRouting()
    push()
    expect(states.slice(2)).toEqual(['[services] helper: listening -> stopped'])
    await m.start({ atStartup: false })
    await until(() => m.serviceState().state === 'ready', 'ready again')
    push()
    expect(states.at(-1)).toBe('[services] helper: stopped -> listening')
  })

  it('the terminals it holds stay a figure: one held, switched off while held, then let go of, says only stopped at the end', async () => {
    const { m, states, push } = wired()
    await started(m)
    setSessionHelper(m)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef5a' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef5a')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    expect(m.serviceState().held).toBe(1)
    m.stopRouting()
    push()
    expect(m.serviceState()).toMatchObject({ state: 'ready', held: 1 })
    expect(states).toEqual(['[services] helper: unknown -> starting', '[services] helper: starting -> listening'])
    expect(await m.endSession(sid)).toEqual({ ok: true })
    await until(() => m.serviceState().state === 'off', 'off once nothing is held')
    push()
    expect(states.slice(2)).toEqual(['[services] helper: listening -> stopped'])
  })
})

describe('switched off, or not set up, while it holds terminals', () => {
  it('switched off while it holds a terminal: the page lists it, End still works, and the Services row reads off only after', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef50' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef50')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    m.stopRouting()
    expect(m.serviceState()).toMatchObject({ state: 'ready', held: 1 })
    const s = await m.status()
    expect(s.helper.state).toBe('off')
    expect(s.helper.detail).toBe(offStillHoldingSentence(1))
    // 2.1.3-beta.32 (plan D57): what it still holds, as its own field beside the joined sentence.
    expect(s.helper.stillHolds).toEqual({ terminals: 1, runs: 0 })
    expect(s.helper.outlivesApp).toBeUndefined()
    expect(s.sessions.map((x) => x.id)).toEqual([sid])
    // A new terminal starts the usual way meanwhile.
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef51' }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
    expect(await m.endSession(sid)).toEqual({ ok: true })
    expect(helper.holders.get(sid)!.ended).toBe(true)
    await until(() => m.serviceState().state === 'off', 'off once nothing is held')
    expect(await m.status()).toEqual({ id: 'this-computer', name: 'This computer', helper: { state: 'off' }, sessions: [] })
    expect(offStillHoldingSentence(2)).toBe('Switched off. It still holds 2 terminals until their tabs close or you end them here.')
  })

  it('after a crash with a helper that cannot be set up, a restored tab still shows its held terminal, and the page lists it', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef52' }, SHELL, [], opts())
    const sid = heldSessionId('abcdef0123456789abcdef52')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    helper.holders.get(sid)!.output('still here\r\n')
    crash(first)
    // The installation lost its helper meanwhile.
    rmSync(bundled)
    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true })
    await until(() => second.serviceState().state === 'not-installed', 'not installed')
    await until(() => helper.holders.get(sid)!.attaches === 2, 'the keeper')
    const s = await second.status()
    expect(s.helper.state).toBe('not-installed')
    expect(s.helper.detailCode).toBe('helper-not-installed')
    expect(s.sessions.map((x) => x.id)).toEqual([sid])
    const p = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef52' }, SHELL, [], opts())
    const seen: string[] = []
    p.onData((d) => seen.push(d))
    expect(await (p as HelperPty).adoption).toBe(true)
    await until(() => seen.join('').includes('still here'), 'the replay')
    expect(ptySpawn).not.toHaveBeenCalled()
  })
})

describe('the Machines page and the Services row', () => {
  it('status maps the helper and its held terminals; off says off', async () => {
    const m = await started(makeManager())
    await until(() => !!(m as unknown as { selfTest?: unknown }).selfTest, 'the self-test')
    const s = await m.status()
    expect(s).toMatchObject({ id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.1.0', selfTest: { ok: true, detail: 'All 2 checks passed.' } }, sessions: [] })
    expect(versionFolderName('0.1.0', 'a'.repeat(64))).toBe('0.1.0-aaaaaaaaaaaa')
    m.stopRouting()
    expect(await m.status()).toEqual({ id: 'this-computer', name: 'This computer', helper: { state: 'off' }, sessions: [] })
    expect(await m.endSession('pt0123456789abcdef0123456789abcd')).toEqual({ ok: false, message: 'The session helper is off, so it holds no terminal to end.', messageCode: 'helper-off' })
    expect(await m.reattach('pt0123456789abcdef0123456789abcd')).toEqual({ ok: false, message: 'The session helper is off, so it holds no terminal to re-attach.', messageCode: 'helper-off' })
    // 2.1.3-beta.32 (plan D57, section 3.4): the self-test's row, Self-test: Not available, never the action's Helper is off.
    expect(await m.runSelfTest()).toMatchObject({ ok: false, detail: 'The session helper is off, so there is nothing to test.', detailCode: 'self-test-not-available' })
  })

  it('the Services row: the state, how many it holds, and no restart', () => {
    expect(sessionHelperRow({ state: 'ready', held: 2, lastError: null })).toMatchObject({ id: 'helper', label: 'Session helper', host: 'helper', state: 'listening', heldSessions: 2, lastError: null })
    expect(sessionHelperRow({ state: 'starting', held: 0, lastError: null }).state).toBe('starting')
    expect(sessionHelperRow({ state: 'off', held: 0, lastError: null }).state).toBe('stopped')
    const failed = sessionHelperRow({ state: 'failed', held: 0, lastError: { message: 'does not match', ts: 5 } })
    expect(failed).toMatchObject({ state: 'crashed', lastError: { message: 'does not match', ts: 5 } })
    expect(sessionHelperRow({ state: 'not-installed', held: 0, lastError: null }).state).toBe('crashed')
  })
})

// ── 2.1.3-beta.7 (plan section A3): local agent sessions through the helper ──

const CMD = 'C:\\Windows\\System32\\cmd.exe'
/** What the PTY manager hands an agent spawn: the account by USERPROFILE, the
 *  session's own id and worktree, and the colour hint (pty-manager.ts). */
const AGENT_ENV = {
  Path: 'C:\\Windows',
  USERPROFILE: 'C:\\Users\\someone\\.claude-profiles\\work',
  CLAUDE_MULTI_SESSION_ID: 'abcdef0123456789abcdef60',
  CCC_SESSION_WORKTREE: 'C:\\Users\\someone\\project\\.wt\\one',
  COLORFGBG: '15;0',
}
const agentOpts = (over: Record<string, unknown> = {}) => ({ name: 'xterm-256color', cols: 120, rows: 30, cwd: CWD, env: { ...AGENT_ENV }, useConpty: true, ...over })
/** The line an npm codex.cmd runs by (providers/codex/spawn.ts codexCmdExeTarget). */
const NPM_LINE = '/d /v:off /s /c ""C:\\Users\\someone\\AppData\\Roaming\\npm\\codex.cmd" --no-alt-screen"'
const claudeTab = (sessionId: string) => ({ sessionId, kind: 'claude' as const })
const codexTab = (sessionId: string) => ({ sessionId, kind: 'codex' as const })
const ON_AGENTS = { atStartup: true, plain: false, agents: true }
const ON_BOTH = { atStartup: true, plain: true, agents: true }

async function startedWith(m: SessionHelperManager, o: { atStartup: boolean; plain?: boolean; agents?: boolean }): Promise<SessionHelperManager> {
  await m.start(o)
  await until(() => m.serviceState().state === 'ready', 'the helper to be ready')
  return m
}

/** A node-pty `conpty` folder with the two files, as installHelperCopy reads it. */
function conptyFolder(): string {
  const d = join(dir, 'node-pty', 'conpty')
  mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'conpty.dll'), 'MZ conpty')
  writeFileSync(join(d, 'OpenConsole.exe'), 'MZ console')
  return d
}

describe('agent sessions: the setting off is exactly today\'s launch', () => {
  it('with no helper this run, or with the helper on for plain terminals only, spawnAgentPty is node-pty\'s spawn with the very same arguments', async () => {
    setSessionHelper(null)
    const o = agentOpts()
    const args = ['-NoLogo']
    spawnAgentPty(claudeTab('abcdef0123456789abcdef60'), SHELL, args, o)
    expect(ptySpawn).toHaveBeenCalledTimes(1)
    expect(ptySpawn.mock.calls[0]).toEqual([SHELL, args, o])
    expect(ptySpawn.mock.calls[0][1]).toBe(args)
    expect(ptySpawn.mock.calls[0][2]).toBe(o)
    // The helper on for plain terminals: an agent start is still node-pty's own,
    // a string line and the bundled ConPTY included.
    const m = await started(makeManager())
    setSessionHelper(m)
    const c = agentOpts({ useConptyDll: true })
    const p = spawnAgentPty(codexTab('abcdef0123456789abcdef61'), CMD, NPM_LINE, c)
    expect(p).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn.mock.calls[1]).toEqual([CMD, NPM_LINE, c])
    expect(ptySpawn.mock.calls[1][2]).toBe(c)
    expect(helper.holds()).toBe(0)
  })

  it('the agent setting alone carries no plain terminal', async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    const o = opts()
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef62' }, SHELL, [], o)).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn.mock.calls[0][2]).toBe(o)
    expect(helper.holds()).toBe(0)
  })
})

describe('agent sessions: the setting on', () => {
  it('a Claude Code session: the launch carries the spawn\'s own program, arguments, folder and environment, and the typed launch line reaches the program', async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef63'
    const p = spawnAgentPty(claudeTab(id), SHELL, ['-NoLogo'], agentOpts())
    expect(p).toBeInstanceOf(HelperPty)
    expect(ptySpawn).not.toHaveBeenCalled()
    // An id of its own kind, never a plain terminal's.
    const sid = heldAgentSessionId(id, 'claude')
    expect(heldIdKind(sid)).toBe('agent')
    expect(heldIdKind(heldSessionId(id))).toBe('plain')
    expect(sid).not.toBe(heldAgentSessionId(id, 'codex'))
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    const h = helper.holders.get(sid)!
    expect(h.label).toBe(id)
    expect(h.launch).toEqual({ t: 'term.launch', id: expect.anything(), argv: [SHELL, '-NoLogo'], cwd: CWD, env: AGENT_ENV, cols: 120, rows: 30 })
    // What the PTY manager types 300 ms after the spawn, then the program's own output.
    const line = "Set-Location -LiteralPath 'C:\\Users\\someone\\project'; & 'C:\\Users\\someone\\.local\\bin\\claude.exe' --settings x; exit"
    p.write(line + '\r')
    await until(() => Buffer.concat(h.input).toString() === line + '\r', 'the launch line')
    const seen: string[] = []
    p.onData((d) => seen.push(d))
    h.output('Claude Code\r\n')
    await until(() => seen.join('').includes('Claude Code'), 'output')
    // A new session, never a take-over.
    expect(heldNow(p)).toBe(false)
    expect(m.serviceState().held).toBe(1)
  })

  it('a Codex session by its npm launcher: the string line goes as `line`, as node-pty would make it, with the program alone, and the bundled ConPTY as the helper\'s', async () => {
    const source = conptyFolder()
    const m = await startedWith(makeManager({ conptySource: () => source }), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef64'
    const p = spawnAgentPty(codexTab(id), CMD, NPM_LINE, agentOpts({ useConptyDll: true }))
    expect(p).toBeInstanceOf(HelperPty)
    const sid = heldAgentSessionId(id, 'codex')
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    expect(helper.holders.get(sid)!.launch).toEqual({
      t: 'term.launch', id: expect.anything(), argv: [CMD], cwd: CWD, env: AGENT_ENV, cols: 120, rows: 30, line: `${CMD} ${NPM_LINE}`, conpty: 'bundled',
    })
    expect(ptySpawn).not.toHaveBeenCalled()
    // The two files went beside the helper's copy, checked before the launch.
    const folder = readdirSync(root).find((n) => /^0\.1\.0-/.test(n))!
    expect(readFileSync(join(root, folder, 'conpty', 'conpty.dll'), 'utf8')).toBe('MZ conpty')
    // A native codex.exe (an argument list) on the system ConPTY: neither field.
    const q = spawnAgentPty(codexTab('abcdef0123456789abcdef65'), 'C:\\Users\\someone\\bin\\codex.exe', ['--no-alt-screen'], agentOpts())
    const qsid = heldAgentSessionId('abcdef0123456789abcdef65', 'codex')
    await until(() => !!helper.holders.get(qsid)?.attached, 'the second session to attach')
    expect(q).toBeInstanceOf(HelperPty)
    expect(helper.holders.get(qsid)!.launch).toEqual({ t: 'term.launch', id: expect.anything(), argv: ['C:\\Users\\someone\\bin\\codex.exe', '--no-alt-screen'], cwd: CWD, env: AGENT_ENV, cols: 120, rows: 30 })
  })

  it('the command line is node-pty\'s own for the same program and line', () => {
    const { argsToCommandLine } = createRequire(__filename)('node-pty/lib/windowsPtyAgent.js') as { argsToCommandLine: (f: string, a: string) => string }
    const programs = [CMD, 'C:\\Program Files\\Tools\\cmd.exe', 'C:\\odd "name"\\x.exe', 'C:\\trailing\\', 'C:\\with tab\t\\x.exe', '"C:\\Already Quoted\\cmd.exe"', '"C:\\lopsided\\cmd.exe']
    for (const file of programs) {
      for (const line of [NPM_LINE, '', '/c echo hi']) expect(nodePtyCommandLine(file, line), `${file} | ${line}`).toBe(argsToCommandLine(file, line))
    }
  })

  it('no bundled ConPTY copy beside the helper: the Codex session starts the usual way, on node-pty\'s own, and no holder starts', async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    const o = agentOpts({ useConptyDll: true })
    const p = spawnAgentPty(codexTab('abcdef0123456789abcdef66'), CMD, NPM_LINE, o)
    expect(p).toBeInstanceOf(HelperPty)
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect(ptySpawn.mock.calls[0]).toEqual([CMD, NPM_LINE, o])
    expect(ptySpawn.mock.calls[0][2]).toBe(o)
    expect((p as HelperPty).throughHelper).toBe(false)
    expect(helper.holds()).toBe(0)
  })

  it('node-pty failing on its bundled ConPTY in that usual start: started on the system ConPTY, and the rest of the run uses it', async () => {
    _resetBundledConptyForTest({ platform: 'win32', arch: 'x64', nodePtyLibDir: join(dir, 'node-pty', 'lib'), exists: () => true })
    try {
      expect(bundledConptyChoice().kind).toBe('bundled')
      ptySpawn.mockImplementation((_f: string, _a: unknown, o: { useConptyDll?: boolean }) => {
        if (o.useConptyDll) throw new Error('conpty.dll would not load')
        return fakeDirect()
      })
      const m = await startedWith(makeManager(), ON_AGENTS)
      setSessionHelper(m)
      const p = spawnAgentPty(codexTab('abcdef0123456789abcdef67'), CMD, NPM_LINE, agentOpts({ useConptyDll: true }))
      await until(() => ptySpawn.mock.calls.length === 2, 'the system ConPTY start')
      expect(ptySpawn.mock.calls[1]).toEqual([CMD, NPM_LINE, agentOpts()])
      expect((p as HelperPty).throughHelper).toBe(false)
      expect(bundledConptyChoice().kind).toBe('system')
    } finally {
      _resetBundledConptyForTest(null)
    }
  })

  it('off Windows a string line or the bundled ConPTY is never sent: the session starts the usual way', async () => {
    const m = await startedWith(makeManager({ platform: 'linux', checkEndpointFolder: () => null }), ON_AGENTS)
    const o = { name: 'xterm-256color', cols: 80, rows: 24, cwd: '/home/u', env: { PATH: '/bin' } }
    expect(m.spawnAgent(codexTab('abcdef0123456789abcdef68'), '/bin/sh', '-c codex', o)).not.toBeInstanceOf(HelperPty)
    const b = { ...o, useConptyDll: true }
    expect(m.spawnAgent(codexTab('abcdef0123456789abcdef69'), '/usr/bin/codex', [], b)).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn.mock.calls).toEqual([['/bin/sh', '-c codex', o], ['/usr/bin/codex', [], b]])
    expect(helper.holds()).toBe(0)
  })

  it('a normal quit: Escape, Ctrl-C and /exit reach a held Claude Code session in order, then its holder is ended', async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    const p = spawnAgentPty(claudeTab('abcdef0123456789abcdef6a'), SHELL, [], agentOpts())
    const sid = heldAgentSessionId('abcdef0123456789abcdef6a', 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    const h = helper.holders.get(sid)!
    // gracefulExitPty's keys (sendExitKeys, session-input), through the helper's terminal.
    p.write('\x1b')
    p.write('\x03')
    p.write('/exit\r')
    await until(() => Buffer.concat(h.input).toString() === '\x1b\x03/exit\r', 'the exit keys')
    expect(h.ended).toBe(false)
    const done = m.shutdown()
    expect(done).not.toBeNull()
    await done
    expect(h.ended).toBe(true)
    expect(h.requests.map((r) => r.t).filter((t) => t !== 'ping')).toEqual(['term.launch', 'term.attach', 'term.end'])
  })
})

describe('agent sessions after a crash (plan s11, Q1): ended, never shown again', () => {
  async function crashedWith(): Promise<{ plainSid: string; claudeSid: string }> {
    const first = await startedWith(makeManager(), ON_BOTH)
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef70' }, SHELL, [], opts())
    spawnAgentPty(claudeTab('abcdef0123456789abcdef71'), SHELL, [], agentOpts())
    const plainSid = heldSessionId('abcdef0123456789abcdef70')
    const claudeSid = heldAgentSessionId('abcdef0123456789abcdef71', 'claude')
    await until(() => !!helper.holders.get(plainSid)?.attached && !!helper.holders.get(claudeSid)?.attached, 'both attached')
    crash(first)
    return { plainSid, claudeSid }
  }

  it('a store with one plain and one Claude Code record keeps the plain one for its tab and ends the Claude one, which its tab never takes over', async () => {
    const { plainSid, claudeSid } = await crashedWith()
    const oldClaude = helper.holders.get(claudeSid)!
    const second = makeManager()
    setSessionHelper(second)
    void second.start(ON_BOTH)
    await until(() => helper.holders.get(plainSid)!.attaches === 2 && oldClaude.ended, 'the keeper and the end')
    expect(oldClaude.attaches).toBe(1)
    expect(second.holdsFor('abcdef0123456789abcdef70')).toBe(true)
    // The plain tab shows its terminal again.
    const plain = spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef70' }, SHELL, [], opts())
    expect(await (plain as HelperPty).adoption).toBe(true)
    // The Claude tab, restored, starts a new session (and resumes its conversation by its launch line).
    const p = spawnAgentPty(claudeTab('abcdef0123456789abcdef71'), SHELL, [], agentOpts())
    expect(heldNow(p)).toBe(false)
    await until(() => helper.holders.get(claudeSid) !== oldClaude && !!helper.holders.get(claudeSid)?.attached, 'a new holder')
    expect(helper.holders.get(claudeSid)!.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a Claude Code tab that starts again while that end is under way waits for it, then launches anew', async () => {
    const { claudeSid } = await crashedWith()
    const oldClaude = helper.holders.get(claudeSid)!
    let release!: () => void
    oldClaude.endGate = new Promise<void>((r) => { release = r })
    const second = makeManager()
    setSessionHelper(second)
    void second.start(ON_AGENTS)
    await until(() => oldClaude.endsAsked === 1, 'the end to be asked')
    const holdsBefore = helper.holds()
    const p = spawnAgentPty(claudeTab('abcdef0123456789abcdef71'), SHELL, [], agentOpts())
    await tick(150)
    // Nothing started for the tab while the old session still runs.
    expect(helper.holds()).toBe(holdsBefore)
    expect(ptySpawn).not.toHaveBeenCalled()
    // The page lists the old one as no tab's, being ended, though its tab
    // waits under the same id to start a new one (PR review).
    expect((await second.status()).sessions.find((s) => s.id === claudeSid)).toMatchObject({ kind: 'claude', attached: false, tabOpen: false })
    release()
    await until(() => helper.holders.get(claudeSid) !== oldClaude && !!helper.holders.get(claudeSid)?.attached, 'the new holder')
    expect(oldClaude.ended).toBe(true)
    expect((p as HelperPty).throughHelper).toBe(true)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a tab that starts again waits past five seconds for that end (PR review: no start before the old CLI is gone)', async () => {
    const { claudeSid } = await crashedWith()
    const oldClaude = helper.holders.get(claudeSid)!
    let release!: () => void
    oldClaude.endGate = new Promise<void>((r) => { release = r })
    // The end's answer times out quickly, so a start that went ahead after a
    // five-second wait and one unanswered end would have gone ahead by then.
    const second = makeManager({ replyTimeoutMs: 500 })
    setSessionHelper(second)
    void second.start(ON_AGENTS)
    await until(() => oldClaude.endsAsked >= 1 && second.serviceState().state === 'ready', 'the end to be asked, and the helper ready')
    // From here the timers are the test's: more than five seconds
    // (ENDING_WAIT_MS) pass in steps, with no real waiting beyond what the
    // file reads need.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      const holdsBefore = helper.holds()
      const p = spawnAgentPty(claudeTab('abcdef0123456789abcdef71'), SHELL, [], agentOpts())
      await stepFor(6500)
      await realWait(300)
      expect(helper.holds()).toBe(holdsBefore)
      expect(ptySpawn).not.toHaveBeenCalled()
      expect(oldClaude.ended).toBe(false)
      release()
      // The next try (every 2 s) finds it gone.
      await stepUntil(() => helper.holders.get(claudeSid) !== oldClaude && !!helper.holders.get(claudeSid)?.attached, 'the new holder')
      expect((p as HelperPty).throughHelper).toBe(true)
      expect(ptySpawn).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('an earlier holder that still runs and cannot be reached: the tab starts nothing and says why; once the helper no longer lists it, the next start goes ahead', async () => {
    const { claudeSid } = await crashedWith()
    const oldClaude = helper.holders.get(claudeSid)!
    oldClaude.unreachable = true
    // The away clock passes in a few fake steps: each wait between tries moves the clock on 30 s.
    let clock = Date.now()
    const second = makeManager({ now: () => clock, sleep: async () => { clock += 30_000 } })
    setSessionHelper(second)
    void second.start(ON_AGENTS)
    const holdsBefore = helper.holds()
    const p = spawnAgentPty(claudeTab('abcdef0123456789abcdef71'), SHELL, [], agentOpts())
    const seen: string[] = []
    const exits: number[] = []
    p.onData((d) => seen.push(d))
    p.onExit((e) => exits.push(e.exitCode))
    await until(() => exits.length === 1, 'the tab to end with nothing started')
    expect(exits).toEqual([1])
    expect(seen.join('')).toContain(HELPER_SENTENCES.agentNotCleared)
    expect(ptySpawn).not.toHaveBeenCalled()
    expect(helper.holds()).toBe(holdsBefore)
    // The gate stays: any later start for this tab, with the setting off too, asks again first.
    expect(second.endingFor(claudeTab('abcdef0123456789abcdef71'))).toBe(true)
    // It is gone at last (its away clock ended it): the next start goes ahead.
    oldClaude.vanish()
    const q = spawnAgentPty(claudeTab('abcdef0123456789abcdef71'), SHELL, [], agentOpts())
    await until(() => helper.holders.get(claudeSid) !== oldClaude && !!helper.holders.get(claudeSid)?.attached, 'the new holder')
    expect((q as HelperPty).throughHelper).toBe(true)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('with both settings off and the crash mark there, the agent session is still ended, and a tab that starts meanwhile waits for it, then starts node-pty\'s own way', async () => {
    const { plainSid, claudeSid } = await crashedWith()
    const oldClaude = helper.holders.get(claudeSid)!
    let release!: () => void
    oldClaude.endGate = new Promise<void>((r) => { release = r })
    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true, plain: false, agents: false })
    await until(() => oldClaude.endsAsked === 1, 'the end to be asked')
    expect(second.isEnabled()).toBe(false)
    const o = agentOpts()
    const p = spawnAgentPty(claudeTab('abcdef0123456789abcdef71'), SHELL, [], o)
    await tick(150)
    expect(ptySpawn).not.toHaveBeenCalled()
    release()
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect(oldClaude.ended).toBe(true)
    expect(ptySpawn.mock.calls[0]).toEqual([SHELL, [], o])
    expect(ptySpawn.mock.calls[0][2]).toBe(o)
    expect((p as HelperPty).throughHelper).toBe(false)
    // Its plain terminal is still kept for its tab, as with the setting on.
    await until(() => helper.holders.get(plainSid)!.attaches === 2, 'the keeper')
    // Once the end is over, a start is node-pty's own straight away.
    expect(spawnAgentPty(claudeTab('abcdef0123456789abcdef72'), SHELL, [], o)).not.toBeInstanceOf(HelperPty)
    // And the page lists no agent session left.
    expect((await second.status()).sessions.map((s) => s.id)).toEqual([plainSid])
  })

  it('the same wait for a tab\'s agent session: node-pty\'s failing output is ended after the grace, saying why (a run\'s is not: see the run cases)', async () => {
    const { claudeSid } = await crashedWith()
    const oldClaude = helper.holders.get(claudeSid)!
    let release!: () => void
    oldClaude.endGate = new Promise<void>((r) => { release = r })
    const g = guardableDirect()
    ptySpawn.mockImplementation(() => g.inner)
    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true, plain: false, agents: false })
    await until(() => oldClaude.endsAsked === 1, 'the end to be asked')
    const p = spawnAgentPty(claudeTab('abcdef0123456789abcdef71'), SHELL, [], agentOpts())
    const seen: string[] = []
    p.onData((d) => seen.push(d))
    release()
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect((p as HelperPty).throughHelper).toBe(false)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      g.failOutput()
      await vi.advanceTimersByTimeAsync(PTY_IO_FAILED_GRACE_MS - 1)
      expect(g.kill).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(g.kill).toHaveBeenCalledTimes(1)
      expect(seen.join('')).toBe(PTY_IO_FAILED_TEXT)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('agent sessions on the Machines page', () => {
  it('listed by provider under their tab names and counted on the Services row; End ends one, Re-attach is refused', async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    m.noteSavedTabs([{ id: 'abcdef0123456789abcdef80', label: 'API', customName: 'Payments' }, { id: 'abcdef0123456789abcdef81', label: 'Docs' }])
    spawnAgentPty(claudeTab('abcdef0123456789abcdef80'), SHELL, [], agentOpts())
    const q = spawnAgentPty(codexTab('abcdef0123456789abcdef81'), 'C:\\Users\\someone\\bin\\codex.exe', [], agentOpts())
    const c = heldAgentSessionId('abcdef0123456789abcdef80', 'claude')
    const x = heldAgentSessionId('abcdef0123456789abcdef81', 'codex')
    await until(() => !!helper.holders.get(c)?.attached && !!helper.holders.get(x)?.attached, 'both attached')
    // A record with an agent id no provider of this app makes for its label is not listed.
    const stray = new FakeHolder(`ag${'0'.repeat(30)}`, 'abcdef0123456789abcdef82', join(root, 'store'))
    helper.holders.set(stray.sid, stray)
    const s = await m.status()
    const byId = new Map(s.sessions.map((x) => [x.id, x]))
    expect(s.sessions).toHaveLength(2)
    // Each names the tab that shows it (its record's label).
    expect(byId.get(c)).toEqual({ id: c, kind: 'claude', label: 'Payments', startedAt: helper.holders.get(c)!.started, attached: true, tabOpen: true, tabId: 'abcdef0123456789abcdef80' })
    expect(byId.get(x)).toEqual({ id: x, kind: 'codex', label: 'Docs', startedAt: helper.holders.get(x)!.started, attached: true, tabOpen: true, tabId: 'abcdef0123456789abcdef81' })
    expect(m.serviceState().held).toBe(2)
    expect(await m.reattach(c)).toEqual({ ok: false, message: HELPER_SENTENCES.agentNotReattached, messageCode: 'resumes-in-tab' })
    const exits: number[] = []
    q.onExit((e) => exits.push(e.exitCode))
    expect(await m.endSession(x)).toEqual({ ok: true })
    expect(helper.holders.get(x)!.ended).toBe(true)
    expect(exits).toHaveLength(1)
    await until(() => m.serviceState().held === 1, 'one left')
  })
})

// Section 10, items 1 and 4: main names, on each held
// session, the tab that shows it (tabId, for the page's Go to tab) and, on an
// agent session, the account its tab runs on (accountId, for the row). Both
// are main's own: worked out from its holder records and the app's last save,
// each only in its id's own shape. The page only reads them.
describe('the tab that shows a held session, and the account it runs on', () => {
  const PLAIN = 'abcdef0123456789abcdef90'
  const PARENT = 'abcdef0123456789abcdef91'
  const CLAUDE = 'abcdef0123456789abcdef92'
  const CODEX = 'abcdef0123456789abcdef93'
  const WORK = 'work-profile'
  const ACCT = 'acct-0123456789abcdef0123'

  it('each kind: a plain terminal its tab, a partner terminal the tab beside it, an agent session its tab and its account (its registry account when its save names one, else its profile)', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    setSessionHelper(m)
    spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    spawnPlainPty({ plain: true, sessionId: `${PARENT}-partner` }, SHELL, [], opts())
    spawnAgentPty(claudeTab(CLAUDE), SHELL, [], agentOpts())
    spawnAgentPty(codexTab(CODEX), 'C:\\Users\\someone\\bin\\codex.exe', [], agentOpts())
    const sids = { plain: heldSessionId(PLAIN), partner: heldSessionId(`${PARENT}-partner`), claudeTab: heldAgentSessionId(CLAUDE, 'claude'), codexTab: heldAgentSessionId(CODEX, 'codex') }
    await until(() => Object.values(sids).every((sid) => !!helper.holders.get(sid)?.attached), 'all four to attach')
    // Every tab saved with an account: a terminal names none whatever its
    // save says; a Claude Code tab its profile (its launch takes no registry
    // account); a tab saved with both its registry account, not the profile.
    m.noteSavedTabs([
      { id: PLAIN, label: 'Build', profileId: WORK },
      { id: PARENT, label: 'API', profileId: WORK },
      { id: CLAUDE, label: 'Claude', profileId: WORK },
      { id: CODEX, label: 'Codex', profileId: WORK, providerAccountId: ACCT },
    ])
    const byId = new Map((await m.status()).sessions.map((s) => [s.id, s]))
    expect(byId.get(sids.plain)).toEqual({ id: sids.plain, kind: 'plain', label: 'Build', startedAt: helper.holders.get(sids.plain)!.started, attached: true, tabOpen: true, tabId: PLAIN })
    expect(byId.get(sids.partner)).toEqual({ id: sids.partner, kind: 'partner', label: 'API, partner terminal', startedAt: helper.holders.get(sids.partner)!.started, attached: true, tabOpen: true, tabId: PARENT })
    expect(byId.get(sids.claudeTab)).toEqual({ id: sids.claudeTab, kind: 'claude', label: 'Claude', startedAt: helper.holders.get(sids.claudeTab)!.started, attached: true, tabOpen: true, tabId: CLAUDE, accountId: WORK })
    expect(byId.get(sids.codexTab)).toEqual({ id: sids.codexTab, kind: 'codex', label: 'Codex', startedAt: helper.holders.get(sids.codexTab)!.started, attached: true, tabOpen: true, tabId: CODEX, accountId: ACCT })
  })

  it('an account id not in its own shape is not passed on (a registry id of the wrong shape leaves the profile); no provider is asked: an id is passed as saved; a tab saved with no account names none', async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    spawnAgentPty(claudeTab(CLAUDE), SHELL, [], agentOpts())
    spawnAgentPty(codexTab(CODEX), 'C:\\Users\\someone\\bin\\codex.exe', [], agentOpts())
    const c = heldAgentSessionId(CLAUDE, 'claude')
    const x = heldAgentSessionId(CODEX, 'codex')
    await until(() => !!helper.holders.get(c)?.attached && !!helper.holders.get(x)?.attached, 'both attached')
    // Main compares no provider name: each tab's id goes as its save names
    // it, and the page looks it up under the session's own provider, where
    // an id of the other provider's accounts names nothing (the renderer's
    // machines-page-518.test.tsx holds that side).
    m.noteSavedTabs([{ id: CLAUDE, label: 'Claude', providerAccountId: ACCT }, { id: CODEX, label: 'Codex', profileId: WORK }])
    let byId = new Map((await m.status()).sessions.map((s) => [s.id, s]))
    expect(byId.get(c)).toMatchObject({ accountId: ACCT })
    expect(byId.get(x)).toMatchObject({ accountId: WORK })
    // A registry id of the wrong shape is dropped, and the profile stands.
    m.noteSavedTabs([{ id: CLAUDE, label: 'Claude', profileId: WORK, providerAccountId: 'acct-NOTHEX' }, { id: CODEX, label: 'Codex' }])
    byId = new Map((await m.status()).sessions.map((s) => [s.id, s]))
    expect(byId.get(c)).toMatchObject({ accountId: WORK })
    expect(byId.get(x)).not.toHaveProperty('accountId')
    // Ids of the wrong shape: a name, a path, an id of another kind, a non-string.
    const odd: ReadonlyArray<readonly [unknown, unknown]> = [['Work Account', 'acct-NOTHEX'], ['C:\\Users\\someone\\.claude', `conf-${'0'.repeat(16)}`], [42, { id: ACCT }]]
    for (const [profileId, providerAccountId] of odd) {
      m.noteSavedTabs([{ id: CLAUDE, label: 'Claude', profileId, providerAccountId }, { id: CODEX, label: 'Codex', profileId, providerAccountId }])
      byId = new Map((await m.status()).sessions.map((s) => [s.id, s]))
      expect(byId.get(c)).not.toHaveProperty('accountId')
      expect(byId.get(x)).not.toHaveProperty('accountId')
      // Its tab still shows it.
      expect(byId.get(c)).toMatchObject({ tabOpen: true, tabId: CLAUDE })
    }
    m.noteSavedTabs([{ id: CLAUDE, label: 'Claude' }, { id: CODEX, label: 'Codex' }])
    byId = new Map((await m.status()).sessions.map((s) => [s.id, s]))
    expect(byId.get(c)).not.toHaveProperty('accountId')
    expect(byId.get(x)).not.toHaveProperty('accountId')
  })

  it('no tab shows it: no tabId (a terminal a crash left, its tab not saved); a tab whose id is not of the app\'s shape gives none either', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const sid = heldSessionId(PLAIN)
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    crash(first)
    const second = await started(makeManager())
    setSessionHelper(second)
    // A holder whose record names a tab by a string no app tab id has.
    const odd = new FakeHolder(`pt${'1'.repeat(30)}`, 'not a tab id', join(root, 'store'))
    helper.holders.set(odd.sid, odd)
    second.noteSavedTabs([{ id: 'not a tab id', label: 'Odd' }])
    const byId = new Map((await second.status()).sessions.map((s) => [s.id, s]))
    expect(byId.get(sid)).toEqual({ id: sid, kind: 'plain', label: 'Terminal', startedAt: helper.holders.get(sid)!.started, attached: false, tabOpen: false })
    expect(byId.get(odd.sid)).toMatchObject({ kind: 'plain', label: 'Odd', tabOpen: true })
    expect(byId.get(odd.sid)).not.toHaveProperty('tabId')
  })
})

// ── PR #705 review: the branches each fix or check below rests on ────────────

describe('agent sessions: the switches, the marks and the waits (PR review)', () => {
  const TAB = 'abcdef0123456789abcdefa1'
  const SID = heldAgentSessionId(TAB, 'claude')

  /** A held Claude Code session the last run left: by a crash (its running
   *  mark stays), or by a normal quit whose end never arrived (it went). */
  async function leftHeld(how: 'crash' | 'quit'): Promise<FakeHolder> {
    const first = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(first)
    spawnAgentPty(claudeTab(TAB), SHELL, [], agentOpts())
    await until(() => !!helper.holders.get(SID)?.attached, 'the session to attach')
    crash(first)
    if (how === 'quit') rmSync(join(root, 'app-running.json'))
    return helper.holders.get(SID)!
  }

  it('the crash mark is the file start() writes and a normal quit removes; an agent session\'s record in the store is found, a plain one\'s is not', async () => {
    expect(crashMarkIn(root)).toBe(false)
    expect(agentRecordsIn(root, 'win32')).toBe(false)
    const m = await started(makeManager(), false)
    expect(crashMarkIn(root)).toBe(true)
    setSessionHelper(m)
    m.setRouting({ plain: true, agents: true })
    spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdefa2' }, SHELL, [], opts())
    await until(() => !!helper.holders.get(heldSessionId('abcdef0123456789abcdefa2'))?.attached, 'the plain terminal')
    expect(agentRecordsIn(root, 'win32')).toBe(false)
    spawnAgentPty(claudeTab(TAB), SHELL, [], agentOpts())
    await until(() => !!helper.holders.get(SID)?.attached, 'the agent session')
    expect(agentRecordsIn(root, 'win32')).toBe(true)
    await m.shutdown()
    expect(crashMarkIn(root)).toBe(false)
    expect(agentRecordsIn(root, 'win32')).toBe(false)
  })

  it('setRouting decides each kind on its own, and once a quit began nothing new is carried, whatever a late save says', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    m.setRouting({ plain: false, agents: true })
    expect(spawnAgentPty(claudeTab('abcdef0123456789abcdefa3'), SHELL, [], agentOpts())).toBeInstanceOf(HelperPty)
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdefa4' }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
    m.setRouting({ plain: true, agents: false })
    expect(spawnAgentPty(claudeTab('abcdef0123456789abcdefa5'), SHELL, [], agentOpts())).not.toBeInstanceOf(HelperPty)
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdefa6' }, SHELL, [], opts())).toBeInstanceOf(HelperPty)
    await m.shutdown()
    m.setRouting({ plain: true, agents: true })
    expect(m.routesAgents()).toBe(false)
    expect(m.routesPlain()).toBe(false)
    expect(spawnAgentPty(claudeTab('abcdef0123456789abcdefa7'), SHELL, [], agentOpts())).not.toBeInstanceOf(HelperPty)
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdefa8' }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
  })

  it('a start the tab ends while it waits for the earlier holder starts nothing, and the next start gets a holder of its own whose launch is never ended', async () => {
    const old = await leftHeld('crash')
    let release!: () => void
    old.endGate = new Promise<void>((r) => { release = r })
    const second = makeManager()
    setSessionHelper(second)
    void second.start(ON_AGENTS)
    await until(() => old.endsAsked === 1 && second.serviceState().state === 'ready', 'the end to be asked, and the helper ready')
    const madeBefore = helper.made.length
    const holdsBefore = helper.holds()
    const first = spawnAgentPty(claudeTab(TAB), SHELL, [], agentOpts())
    const firstExits: number[] = []
    first.onExit((e) => firstExits.push(e.exitCode))
    await tick(50)
    // A Restart: the waiting start is ended, and the tab starts again at once.
    first.kill()
    const next = spawnAgentPty(claudeTab(TAB), SHELL, [], agentOpts())
    release()
    await until(() => helper.holders.get(SID) !== old && !!helper.holders.get(SID)?.attached, 'the new holder')
    await tick(100)
    // One hold, for the next start: the ended one asked for none.
    expect(helper.holds() - holdsBefore).toBe(1)
    expect(helper.made.length - madeBefore).toBe(1)
    const fresh = helper.holders.get(SID)!
    expect(fresh.ended).toBe(false)
    expect(fresh.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(fresh.requests.filter((r) => r.t === 'term.end')).toHaveLength(0)
    expect((next as HelperPty).throughHelper).toBe(true)
    expect(firstExits).toHaveLength(1)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('Restart of a held Claude Code session still starting: the new start waits until the old holder is up and ended, then starts its own', async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    let open!: () => void
    helper.holdGate = new Promise<void>((r) => { open = r })
    const first = spawnAgentPty(claudeTab(TAB), SHELL, [], agentOpts())
    await until(() => helper.holds() === 1, 'the first hold under way')
    first.kill()
    const next = spawnAgentPty(claudeTab(TAB), SHELL, [], agentOpts())
    await tick(100)
    expect(helper.holds()).toBe(1)
    // The ended flag of every holder started so far, at each later hold.
    const seenAtHold: boolean[][] = []
    const exec = helper.exec
    helper.exec = async (file, args) => {
      if (args[0] === 'hold') seenAtHold.push(helper.made.map((h) => h.ended))
      return exec(file, args)
    }
    helper.holdGate = null
    open()
    await until(() => helper.made.length === 2 && !!helper.made[1].attached, 'the second holder')
    await tick(100)
    expect(seenAtHold).toEqual([[true]])
    expect(helper.made[0].ended).toBe(true)
    expect(helper.made[0].requests.filter((r) => r.t === 'term.launch')).toHaveLength(0)
    expect(helper.made[1].ended).toBe(false)
    expect(helper.made[1].requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(helper.made[1].requests.filter((r) => r.t === 'term.end')).toHaveLength(0)
    expect((next as HelperPty).throughHelper).toBe(true)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('an agent session a normal quit could not end is ended at the next start, with its setting off too, and its tab, restored at once, waits for that end', async () => {
    const old = await leftHeld('quit')
    let release!: () => void
    old.endGate = new Promise<void>((r) => { release = r })
    // The start-up makes a manager for it (app-wiring), whatever the settings say.
    expect(crashMarkIn(root)).toBe(false)
    expect(agentRecordsIn(root, 'win32')).toBe(true)
    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true, plain: true, agents: false })
    const o = agentOpts()
    const p = spawnAgentPty(claudeTab(TAB), SHELL, [], o)
    await tick(150)
    expect(ptySpawn).not.toHaveBeenCalled()
    release()
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect(old.ended).toBe(true)
    expect(ptySpawn.mock.calls[0][2]).toBe(o)
    expect((p as HelperPty).throughHelper).toBe(false)
  })

  it('a quit\'s leftover whose store record does not read is still ended, from the listing', async () => {
    const old = await leftHeld('quit')
    writeFileSync(join(root, 'store', `${SID}.json`), 'not a record')
    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true, plain: false, agents: false })
    await until(() => old.ended, 'the end from the listing')
  })

  it('after a crash, an agent session the store read missed but the listing has is ended too, never kept', async () => {
    const old = await leftHeld('crash')
    writeFileSync(join(root, 'store', `${SID}.json`), 'not a record')
    const second = makeManager()
    setSessionHelper(second)
    void second.start(ON_AGENTS)
    await until(() => old.ended, 'the end from the listing')
    expect(old.attaches).toBe(1)
  })

  it('an unreachable earlier holder while the helper cannot list: the start waits until no process has its id, then goes ahead', async () => {
    const old = await leftHeld('crash')
    old.unreachable = true
    helper.listFails = true
    let clock = Date.now()
    let tries = 0
    const asked: number[] = []
    const second = makeManager({
      now: () => clock,
      // Its process goes after the third wait between tries.
      sleep: async () => { clock += 2_000; if (++tries === 3) old.vanish() },
      processGone: (pid) => { asked.push(pid); return old.gone },
    })
    setSessionHelper(second)
    void second.start(ON_AGENTS)
    const p = spawnAgentPty(claudeTab(TAB), SHELL, [], agentOpts())
    await until(() => helper.holders.get(SID) !== old && !!helper.holders.get(SID)?.attached, 'the new holder')
    expect(asked.length).toBeGreaterThanOrEqual(4)
    expect(new Set(asked)).toEqual(new Set([old.pid]))
    expect((p as HelperPty).throughHelper).toBe(true)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('an earlier holder with a long away clock is waited for 5 minutes and 10 s at most, then the tab starts nothing', async () => {
    const old = await leftHeld('crash')
    old.unreachable = true
    old.away = 3600
    old.writeRecord()
    const t0 = Date.now()
    let clock = t0
    const second = makeManager({ now: () => clock, sleep: async () => { clock += 30_000 } })
    setSessionHelper(second)
    void second.start(ON_AGENTS)
    const p = spawnAgentPty(claudeTab(TAB), SHELL, [], agentOpts())
    let gaveUpAt = 0
    p.onExit(() => { gaveUpAt = clock })
    await until(() => gaveUpAt > 0, 'the tab to end with nothing started')
    expect(gaveUpAt - t0).toBeGreaterThanOrEqual(5 * 60_000 + 10_000)
    expect(gaveUpAt - t0).toBeLessThan(5 * 60_000 + 10_000 + 30_000)
    expect(ptySpawn).not.toHaveBeenCalled()
  })
})

describe('an app update on Windows: held plain and partner terminals are let go of, not ended (plan section B2)', () => {
  const PLAIN = 'abcdef0123456789abcdefc1'
  const PARENT = 'abcdef0123456789abcdefc2'
  const PARTNER = `${PARENT}-partner`
  const UNSAVED = 'abcdef0123456789abcdefc3'
  const AGENT = 'abcdef0123456789abcdefc4'
  /** The tabs in the saved file the next start restores from. */
  const SAVED = new Set([PLAIN, PARENT, AGENT])
  const sids = () => ({ plain: heldSessionId(PLAIN), partner: heldSessionId(PARTNER), unsaved: heldSessionId(UNSAVED), agent: heldAgentSessionId(AGENT, 'claude') })
  const mark = () => JSON.parse(readFileSync(join(root, 'app-running.json'), 'utf8')) as Record<string, unknown>
  const liveOf = (m: SessionHelperManager) => (m as unknown as { live: Map<string, HelperPty> }).live

  /** A plain terminal, a partner terminal, a plain terminal whose tab is not
   *  saved, and a Claude Code session, each through a holder and attached;
   *  the app saved the other three tabs. */
  async function fourHeld(m: SessionHelperManager): Promise<Record<'plain' | 'partner' | 'unsaved' | 'agent', IPty>> {
    setSessionHelper(m)
    const ptys = {
      plain: spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts()),
      partner: spawnPlainPty({ plain: true, sessionId: PARTNER }, SHELL, [], opts()),
      unsaved: spawnPlainPty({ plain: true, sessionId: UNSAVED }, SHELL, [], opts()),
      agent: spawnAgentPty(claudeTab(AGENT), SHELL, [], agentOpts()),
    }
    const s = sids()
    await until(() => Object.values(s).every((sid) => !!helper.holders.get(sid)?.attached), 'all four to attach')
    m.noteSavedTabs([{ id: PLAIN, label: 'Build' }, { id: PARENT, label: 'API' }, { id: AGENT, label: 'Claude' }])
    return ptys
  }

  /** What update-handlers.ts does next: killAllPty. */
  const killAll = (ptys: Record<string, IPty>) => { for (const p of Object.values(ptys)) p.kill() }

  it('after the release and a kill of every PTY: the saved plain and partner terminals get no end, still run, and their connections are closed; the unsaved one and the Claude session are ended; the mark says update', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    const ptys = await fourHeld(m)
    const exits: string[] = []
    for (const [k, p] of Object.entries(ptys)) p.onExit(() => exits.push(k))
    expect(m.releaseForUpdate(SAVED)).toBe(2)
    killAll(ptys)
    const s = sids()
    const [plain, partner, unsaved, agent] = [s.plain, s.partner, s.unsaved, s.agent].map((sid) => helper.holders.get(sid)!)
    await until(() => unsaved.ended && agent.ended, 'the unsaved terminal and the Claude session to end')
    await until(() => plain.conns.size === 0 && partner.conns.size === 0, 'the released connections to close')
    // Every tab reads its terminal as ended, so the PTY manager drops each one.
    await until(() => exits.length === 4, 'four exits')
    for (const h of [plain, partner]) {
      expect(h.endsAsked).toBe(0)
      expect(h.ended).toBe(false)
      expect(h.child).toBe('running')
      expect(h.attached).toBeNull()
    }
    expect(unsaved.endsAsked).toBe(1)
    expect(agent.endsAsked).toBe(1)
    expect(mark()).toMatchObject({ v: 1, reason: 'update' })
    // While the update goes on nothing new is held, and a tab started again
    // meanwhile does not touch the holder it let go of.
    expect(spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdefc5' }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
    expect(spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())).not.toBeInstanceOf(HelperPty)
    await tick(30)
    expect(plain.endsAsked).toBe(0)
    expect(liveOf(m).size).toBe(0)
    crash(m)
  })

  it('the count the update dialog shows (tabsKeptThroughUpdate) names the tabs whose own terminal the update would keep, by the same rule, each asked about taken as saved; it lets go of nothing', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    const ptys = await fourHeld(m)
    const s = sids()
    // A partner terminal is beside its tab, not the tab's own session; the
    // Claude session's routes are not kept here (it ends at the update below);
    // the unsaved tab counts once it is asked about, as Save sessions saves it.
    expect([...m.tabsKeptThroughUpdate(new Set([PLAIN, PARENT, UNSAVED, AGENT]))].sort()).toEqual([PLAIN, UNSAVED].sort())
    expect([...m.tabsKeptThroughUpdate(new Set([PLAIN]))]).toEqual([PLAIN])
    expect([...m.tabsKeptThroughUpdate(new Set([PARENT, AGENT]))]).toEqual([])
    expect([...m.tabsKeptThroughUpdate(new Set())]).toEqual([])
    // Nothing was let go of, ended or marked: the update itself still does all of it.
    for (const sid of Object.values(s)) {
      expect(helper.holders.get(sid)!.endsAsked).toBe(0)
      expect(helper.holders.get(sid)!.attached).not.toBeNull()
    }
    expect(liveOf(m).size).toBe(4)
    expect(m.releaseForUpdate(SAVED)).toBe(2)
    // The ones the update let go of are not counted again.
    expect([...m.tabsKeptThroughUpdate(new Set([PLAIN, PARENT]))]).toEqual([])
    killAll(ptys)
  })

  it('a quit keeps none, so the count is none once quitting', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    await fourHeld(m)
    ;(m as unknown as { quitting: boolean }).quitting = true
    expect([...m.tabsKeptThroughUpdate(new Set([PLAIN, PARENT, UNSAVED, AGENT]))]).toEqual([])
    ;(m as unknown as { quitting: boolean }).quitting = false
  })

  it('the installer could not start: reclaim keeps them for their tabs and lists them on the Machines page; the mark is the usual one again, and a tab started again takes its terminal over', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    const ptys = await fourHeld(m)
    const s = sids()
    helper.holders.get(s.plain)!.output('before the update\r\n')
    expect(m.releaseForUpdate(SAVED)).toBe(2)
    killAll(ptys)
    expect(m.reclaim()).toBe(2)
    expect(m.holdsFor(PLAIN)).toBe(true)
    expect(m.holdsFor(PARTNER)).toBe(true)
    expect(m.holdsFor(UNSAVED)).toBe(false)
    // #877: and the start's answer can ask it of the module, as pty:spawn does.
    expect(heldTerminalForItsTab(PLAIN)).toBe(true)
    expect(heldTerminalForItsTab(UNSAVED)).toBe(false)
    await until(() => helper.holders.get(s.plain)!.attaches === 2 && helper.holders.get(s.partner)!.attaches === 2, 'the keepers')
    const status = await m.status()
    expect(status.sessions.find((x) => x.id === s.plain)).toMatchObject({ kind: 'plain', label: 'Build', attached: false, tabOpen: true })
    expect(status.sessions.find((x) => x.id === s.partner)).toMatchObject({ kind: 'partner', label: 'API, partner terminal', attached: false, tabOpen: true })
    expect(mark().reason).toBeUndefined()
    expect(m.routesPlain()).toBe(true)
    // Its tab, started again, takes it over with what it wrote before.
    const again = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const seen: string[] = []
    again.onData((d) => seen.push(d))
    expect(await (again as HelperPty).adoption).toBe(true)
    await until(() => seen.join('').includes('before the update'), 'the replay')
    expect(helper.holders.get(s.plain)!.endsAsked).toBe(0)
  })

  it('after reclaim, Re-attach opens a new Terminal only tab on it (its own tab\'s terminal read as ended, so bringing that tab forward would show nothing), and that tab shows it with its output (PR review)', async () => {
    let k = 0
    const m = await startedWith(makeManager({ newTabId: () => `newtab0123456789abcdef${String(k++).padStart(2, '0')}` }), ON_BOTH)
    const ptys = await fourHeld(m)
    const s = sids()
    helper.holders.get(s.partner)!.output('partner before the update\r\n')
    m.releaseForUpdate(SAVED)
    killAll(ptys)
    m.reclaim()
    await until(() => helper.holders.get(s.plain)!.attaches === 2 && helper.holders.get(s.partner)!.attaches === 2, 'the keepers')
    expect(await m.reattach(s.plain)).toEqual({ ok: true, tab: { id: 'newtab0123456789abcdef00', label: 'Build', open: true, partner: false } })
    expect(await m.reattach(s.partner)).toEqual({ ok: true, tab: { id: 'newtab0123456789abcdef01', label: 'API, partner terminal', open: true, partner: false } })
    const p = spawnPlainPty({ plain: true, sessionId: 'newtab0123456789abcdef01' }, SHELL, [], opts())
    const seen: string[] = []
    p.onData((d) => seen.push(d))
    expect(await (p as HelperPty).adoption).toBe(true)
    await until(() => seen.join('').includes('partner before the update'), 'the replay in the new tab')
    // Shown again: Re-attach now says so, as for any terminal a tab shows.
    await until(() => liveOf(m).get(s.partner)?.isAttached === true, 'attached')
    expect(await m.reattach(s.partner)).toEqual({ ok: false, message: 'That terminal is already showing in a tab.', messageCode: 'already-showing' })
    expect(helper.holders.get(s.partner)!.endsAsked).toBe(0)
  })

  it('Re-attach moves the binding: a tab an earlier Re-attach bound to the terminal gets a terminal of its own when it starts again, and never takes or ends this one (PR review)', async () => {
    // A crash, then Re-attach moves the held terminal to tab N1.
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const sid = heldSessionId(PLAIN)
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    helper.holders.get(sid)!.output('kept output\r\n')
    crash(first)
    let k = 0
    const second = await started(makeManager({ newTabId: () => `newtab0123456789abcdef${String(k++).padStart(2, '0')}` }))
    setSessionHelper(second)
    second.noteSavedTabs([])
    const N1 = 'newtab0123456789abcdef00'
    const N2 = 'newtab0123456789abcdef01'
    expect(await second.reattach(sid)).toMatchObject({ ok: true, tab: { id: N1, open: true } })
    const p1 = spawnPlainPty({ plain: true, sessionId: N1 }, SHELL, [], opts())
    expect(await (p1 as HelperPty).adoption).toBe(true)
    await until(() => liveOf(second).get(sid)?.isAttached === true, 'attached in N1')
    // The first tab, started again, runs a shell of its own under an id
    // derived from N1 (PR review, round 3: that id must not change later).
    const a = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const aSid = (a as HelperPty).sid
    expect(aSid).toBe(heldSessionId(`${PLAIN}/after/${N1}`))
    await until(() => !!helper.holders.get(aSid)?.attached, 'the first tab\'s own shell')
    helper.holders.get(aSid)!.output('its own shell\r\n')
    // An update that does not start: released, killed, reclaimed; then Re-attach to N2.
    second.noteSavedTabs([{ id: N1, label: 'Terminal' }, { id: PLAIN, label: 'Build' }])
    expect(second.releaseForUpdate(new Set([N1, PLAIN]))).toBe(2)
    p1.kill()
    a.kill()
    second.reclaim()
    // Attaches: run 1, run 2's keeper, N1, then reclaim's keeper.
    await until(() => !liveOf(second).has(sid) && helper.holders.get(sid)!.attaches === 4, 'the keeper')
    expect(await second.reattach(sid)).toMatchObject({ ok: true, tab: { id: N2, open: true } })
    expect(JSON.parse(readFileSync(join(root, 'bindings.json'), 'utf8')).bindings).toEqual({ [N2]: sid, [PLAIN]: aSid })
    // The first tab still finds its own shell, not a fresh one.
    expect(second.sidFor(PLAIN)).toBe(aSid)
    const a2 = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const aSeen: string[] = []
    a2.onData((d) => aSeen.push(d))
    expect(await (a2 as HelperPty).adoption).toBe(true)
    await until(() => aSeen.join('').includes('its own shell'), 'the first tab\'s replay')
    // N1 started again: a terminal of its own, not this one.
    const again = spawnPlainPty({ plain: true, sessionId: N1 }, SHELL, [], opts())
    expect(second.sidFor(N1)).not.toBe(sid)
    const p2 = spawnPlainPty({ plain: true, sessionId: N2 }, SHELL, [], opts())
    const seen: string[] = []
    p2.onData((d) => seen.push(d))
    expect(await (p2 as HelperPty).adoption).toBe(true)
    await until(() => seen.join('').includes('kept output'), 'the replay in N2')
    expect(await (again as HelperPty).adoption).toBe(false)
    await tick(50)
    expect(helper.holders.get(sid)!.endsAsked).toBe(0)
    expect(helper.holders.get(aSid)!.endsAsked).toBe(0)
  })

  it('a chain of moves: the first tab\'s shell moved, then its replacement moved too; the first tab then gets a third id of its own and takes neither (PR review)', async () => {
    let k = 0
    const tabs = () => `newtab0123456789abcdef${String(k++).padStart(2, '0')}`
    // Run 1: the tab's shell, then the app is gone.
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const s0 = heldSessionId(PLAIN)
    await until(() => !!helper.holders.get(s0)?.attached, 'attached')
    crash(first)
    // Run 2: Re-attach moves it to N1; the first tab starts a replacement; the app is gone.
    const second = await started(makeManager({ newTabId: tabs }))
    setSessionHelper(second)
    second.noteSavedTabs([])
    const N1 = 'newtab0123456789abcdef00'
    expect(await second.reattach(s0)).toMatchObject({ ok: true, tab: { id: N1 } })
    const p1 = spawnPlainPty({ plain: true, sessionId: N1 }, SHELL, [], opts())
    expect(await (p1 as HelperPty).adoption).toBe(true)
    const a = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const s1 = (a as HelperPty).sid
    expect(s1).toBe(heldSessionId(`${PLAIN}/after/${N1}`))
    await until(() => !!helper.holders.get(s1)?.attached && liveOf(second).get(s0)?.isAttached === true, 'both attached')
    crash(second)
    // Run 3: no tab restored; Re-attach moves the replacement to N2.
    k = 2
    const third = await started(makeManager({ newTabId: tabs }))
    setSessionHelper(third)
    third.noteSavedTabs([])
    const N2 = 'newtab0123456789abcdef02'
    expect(await third.reattach(s1)).toMatchObject({ ok: true, tab: { id: N2 } })
    // The first tab: neither the original (N1's) nor the replacement (N2's).
    const s2 = third.sidFor(PLAIN)
    expect(s2).not.toBe(s0)
    expect(s2).not.toBe(s1)
    expect(s2).toBe(heldSessionId(`${PLAIN}/after/${N1}/after/${N2}`))
    const a2 = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    expect(await (a2 as HelperPty).adoption).toBe(false)
    const p2 = spawnPlainPty({ plain: true, sessionId: N2 }, SHELL, [], opts())
    expect(await (p2 as HelperPty).adoption).toBe(true)
    await tick(50)
    expect(helper.holders.get(s1)!.endsAsked).toBe(0)
    expect(helper.holders.get(s0)!.endsAsked).toBe(0)
  })

  it('a tab started again before its earlier terminal finished ending keeps the binding its new terminal runs under (PR review)', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const s0 = heldSessionId(PLAIN)
    await until(() => !!helper.holders.get(s0)?.attached, 'attached')
    crash(first)
    const second = await started(makeManager())
    setSessionHelper(second)
    second.noteSavedTabs([])
    const N1 = 'newtab0123456789abcdef01'
    await second.reattach(s0)
    const p1 = spawnPlainPty({ plain: true, sessionId: N1 }, SHELL, [], opts())
    expect(await (p1 as HelperPty).adoption).toBe(true)
    // The first tab's own shell, under its derived id (kept as its binding).
    const a = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const s1 = (a as HelperPty).sid
    await until(() => !!helper.holders.get(s1)?.attached, 'attached')
    // A Restart: the old terminal's end is slow to be answered.
    let answer!: () => void
    helper.holders.get(s1)!.endGate = new Promise<void>((r) => { answer = r })
    a.kill()
    const again = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    expect((again as HelperPty).sid).toBe(s1)
    answer()
    await until(() => helper.made.filter((h) => h.sid === s1).length === 2 && !!helper.holders.get(s1)?.attached, 'the new terminal')
    await tick(50)
    // The old terminal's end left the new one's binding alone.
    expect(JSON.parse(readFileSync(join(root, 'bindings.json'), 'utf8')).bindings).toEqual({ [N1]: s0, [PLAIN]: s1 })
    expect(second.sidFor(PLAIN)).toBe(s1)
  })

  it('Re-attach is refused while an update goes on, also when the update began while its listing ran (PR review)', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    const ptys = await fourHeld(m)
    const s = sids()
    m.releaseForUpdate(SAVED)
    killAll(ptys)
    m.reclaim()
    await until(() => helper.holders.get(s.plain)!.attaches === 2, 'the keeper')
    let open!: () => void
    helper.listGate = new Promise<void>((r) => { open = r })
    const asked = m.reattach(s.plain)
    await until(() => helper.calls.filter((c) => c.args[0] === 'list').length > 0 && !!helper.listGate, 'the listing under way')
    // A retry begins while the listing runs.
    expect(m.releaseForUpdate(SAVED)).toBe(0)
    helper.listGate = null
    open()
    expect(await asked).toEqual({ ok: false, message: HELPER_SENTENCES.updating, messageCode: 'app-updating' })
    expect(await m.reattach(s.plain)).toEqual({ ok: false, message: HELPER_SENTENCES.updating, messageCode: 'app-updating' })
    expect(JSON.parse(readFileSync(join(root, 'bindings.json'), 'utf8')).bindings).toEqual({})
    expect(m.holdsFor(PLAIN)).toBe(true)
  })

  it('while an update goes on, a tab started again does not take over a terminal kept for it, so the kill that follows cannot end it (PR review)', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    const ptys = await fourHeld(m)
    const s = sids()
    m.releaseForUpdate(SAVED)
    killAll(ptys)
    m.reclaim()
    await until(() => helper.holders.get(s.plain)!.attaches === 2, 'the keeper')
    // A retry, its tab still saved: the kept terminal stays kept.
    expect(m.releaseForUpdate(SAVED)).toBe(0)
    const p = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    expect(p).not.toBeInstanceOf(HelperPty)
    p.kill()
    await tick(50)
    expect(helper.holders.get(s.plain)!.endsAsked).toBe(0)
    expect(helper.holders.get(s.plain)!.ended).toBe(false)
    expect(m.holdsFor(PLAIN)).toBe(true)
  })

  it('after an update that did not start, a retry with Save leaves what reclaim kept running, its tab saved or not; a retry with "Close sessions" ends it (PR review, section B3)', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    const ptys = await fourHeld(m)
    const s = sids()
    m.releaseForUpdate(SAVED)
    killAll(ptys)
    m.reclaim()
    await until(() => helper.holders.get(s.plain)!.attaches === 2 && helper.holders.get(s.partner)!.attaches === 2, 'the keepers')
    // The retry with Save: only the plain terminal's tab is still saved.
    // Neither kept terminal is ended: both run on past the exit.
    m.noteSavedTabs([{ id: PLAIN, label: 'Build' }])
    expect(m.releaseForUpdate(new Set([PLAIN]))).toBe(0)
    await m.endsForUpdate()
    await tick(30)
    for (const sid of [s.plain, s.partner]) {
      expect(helper.holders.get(sid)!.endsAsked).toBe(0)
      expect(helper.holders.get(sid)!.ended).toBe(false)
    }
    expect(m.holdsFor(PARTNER)).toBe(true)
    expect(m.holdsFor(PLAIN)).toBe(true)
    // The retry with "Close sessions": the saved file is cleared, so both go.
    // The ends are answered by the time endsForUpdate settles (app-wiring
    // waits for it, bounded, before the update goes on).
    expect(m.releaseForUpdate(null)).toBe(0)
    await m.endsForUpdate()
    expect(helper.holders.get(s.partner)!.ended).toBe(true)
    expect(helper.holders.get(s.plain)!.ended).toBe(true)
    expect(m.holdsFor(PARTNER)).toBe(false)
    expect(m.holdsFor(PLAIN)).toBe(false)
  })

  it('a normal quit that overtakes the update ends what was let go of too (PR review)', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    const ptys = await fourHeld(m)
    const s = sids()
    expect(m.releaseForUpdate(SAVED)).toBe(2)
    killAll(ptys)
    const done = m.shutdown()
    expect(done).not.toBeNull()
    await done
    expect(helper.holders.get(s.plain)!.ended).toBe(true)
    expect(helper.holders.get(s.partner)!.ended).toBe(true)
    expect(existsSync(join(root, 'app-running.json'))).toBe(false)
  })

  it('a start-up listing that answers after the release neither ends what was let go of nor keeps it (PR review)', async () => {
    let open!: () => void
    helper.listGate = new Promise<void>((r) => { open = r })
    const m = makeManager()
    setSessionHelper(m)
    void m.start({ atStartup: true })
    await until(() => helper.calls.some((c) => c.args[0] === 'list'), 'the start-up listing under way')
    const p = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const sid = heldSessionId(PLAIN)
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    m.noteSavedTabs([{ id: PLAIN, label: 'Build' }])
    expect(m.releaseForUpdate(new Set([PLAIN]))).toBe(1)
    p.kill()
    await until(() => !liveOf(m).has(sid), 'the tab\'s terminal to drop')
    helper.listGate = null
    open()
    await until(() => m.serviceState().state === 'ready', 'the listing to answer')
    await tick(50)
    const h = helper.holders.get(sid)!
    expect(h.endsAsked).toBe(0)
    expect(h.ended).toBe(false)
    expect(h.attaches).toBe(1)
    expect(m.holdsFor(PLAIN)).toBe(false)
  })

  it('a tab in the app\'s last save but not in the saved file (Close without saving cleared it), or the other way round: not let go of, and ended as before', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    const p = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const sid = heldSessionId(PLAIN)
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    m.noteSavedTabs([{ id: PLAIN, label: 'Build' }])
    expect(m.releaseForUpdate(null)).toBe(0)
    p.kill()
    await until(() => helper.holders.get(sid)!.ended, 'the end')
    expect(m.reclaim()).toBe(0)
    const q = spawnPlainPty({ plain: true, sessionId: UNSAVED }, SHELL, [], opts())
    const sid2 = heldSessionId(UNSAVED)
    await until(() => !!helper.holders.get(sid2)?.attached, 'attached')
    m.noteSavedTabs([])
    expect(m.releaseForUpdate(new Set([UNSAVED]))).toBe(0)
    q.kill()
    await until(() => helper.holders.get(sid2)!.ended, 'the end')
  })

  it('a terminal still starting at the update is not let go of: the kill ends it once its holder is up', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    let open!: () => void
    helper.holdGate = new Promise<void>((r) => { open = r })
    const p = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    m.noteSavedTabs([{ id: PLAIN, label: 'Build' }])
    await until(() => helper.holds() === 1, 'the hold under way')
    expect(m.releaseForUpdate(new Set([PLAIN]))).toBe(0)
    p.kill()
    helper.holdGate = null
    open()
    await until(() => helper.holders.get(heldSessionId(PLAIN))?.ended === true, 'the late holder to end')
  })

  it('off Windows nothing is let go of: new terminals still go through the helper, and the mark is left as it was', async () => {
    const m = await started(makeManager({ platform: 'linux', checkEndpointFolder: () => null }))
    const before = readFileSync(join(root, 'app-running.json'), 'utf8')
    m.noteSavedTabs([{ id: PLAIN, label: 'Build' }])
    expect(m.releaseForUpdate(new Set([PLAIN]))).toBe(0)
    expect(m.routesPlain()).toBe(true)
    expect(readFileSync(join(root, 'app-running.json'), 'utf8')).toBe(before)
  })

  it('a tab Re-attach opened keeps its terminal through the update: its binding stays, and the next start shows the terminal in that tab', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const sid = heldSessionId(PLAIN)
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    helper.holders.get(sid)!.output('kept output\r\n')
    crash(first)
    const second = await started(makeManager())
    setSessionHelper(second)
    second.noteSavedTabs([])
    const NEW = 'newtab0123456789abcdef01'
    expect(await second.reattach(sid)).toMatchObject({ ok: true, tab: { id: NEW, open: true } })
    const p = spawnPlainPty({ plain: true, sessionId: NEW }, SHELL, [], opts())
    expect(await (p as HelperPty).adoption).toBe(true)
    await until(() => liveOf(second).get(sid)?.isAttached === true, 'attached in the new tab')
    second.noteSavedTabs([{ id: NEW, label: 'Terminal' }])
    expect(second.releaseForUpdate(new Set([NEW]))).toBe(1)
    p.kill()
    await until(() => !liveOf(second).has(sid), 'the tab\'s terminal to drop')
    expect(JSON.parse(readFileSync(join(root, 'bindings.json'), 'utf8')).bindings).toEqual({ [NEW]: sid })
    crash(second)
    const third = makeManager()
    setSessionHelper(third)
    void third.start({ atStartup: true })
    const q = spawnPlainPty({ plain: true, sessionId: NEW }, SHELL, [], opts())
    const seen: string[] = []
    q.onData((d) => seen.push(d))
    expect(await (q as HelperPty).adoption).toBe(true)
    await until(() => seen.join('').includes('kept output'), 'the replay in that tab')
    expect(helper.holders.get(sid)!.endsAsked).toBe(0)
  })

  /** Run 1 holds a terminal for each tab, then the app is gone; run 2 takes
   *  the crash path and keeps each one, with no tab of its own showing it. */
  async function keptAfterCrash(tabs: string[], over: Parameters<typeof makeManager>[0] = {}): Promise<SessionHelperManager> {
    const first = await started(makeManager())
    setSessionHelper(first)
    for (const tab of tabs) spawnPlainPty({ plain: true, sessionId: tab }, SHELL, [], opts())
    await until(() => tabs.every((tab) => !!helper.holders.get(heldSessionId(tab))?.attached), 'all attached')
    crash(first)
    const second = await started(makeManager(over))
    setSessionHelper(second)
    await until(() => tabs.every((tab) => helper.holders.get(heldSessionId(tab))!.attaches === 2), 'the keepers')
    for (const tab of tabs) expect(second.holdsFor(tab)).toBe(true)
    return second
  }

  it('kept for a tab that no tab took over (after a crash): with Save it runs on through the update, its tab saved or not, and the log says so; with "Close sessions" every one is ended, so none is left held (PR review, section B3)', async () => {
    const logs: string[] = []
    const second = await keptAfterCrash([PLAIN, UNSAVED], { log: (l) => logs.push(l) })
    const s = sids()
    // "Save sessions" with only the plain terminal's tab saved.
    second.noteSavedTabs([{ id: PLAIN, label: 'Build' }])
    expect(second.releaseForUpdate(new Set([PLAIN]))).toBe(0)
    await second.endsForUpdate()
    await tick(30)
    for (const sid of [s.plain, s.unsaved]) {
      expect(helper.holders.get(sid)!.endsAsked).toBe(0)
      expect(helper.holders.get(sid)!.ended).toBe(false)
    }
    expect(second.holdsFor(UNSAVED)).toBe(true)
    expect(second.holdsFor(PLAIN)).toBe(true)
    expect(logs).toContain(`[session-helper] ${s.unsaved}: kept with no tab showing it; left running through the update, for the next start to keep again`)
    expect(logs).toContain('[session-helper] an app update: 0 held terminal(s) are let go of, for the new version to show again; 2 kept terminal(s) are left running')
    // A retry with "Close sessions": the saved file is cleared, so both go,
    // the one whose tab the last save still names too.
    expect(second.releaseForUpdate(null)).toBe(0)
    await second.endsForUpdate()
    for (const sid of [s.plain, s.unsaved]) {
      expect(helper.holders.get(sid)!.endsAsked).toBe(1)
      expect(helper.holders.get(sid)!.ended).toBe(true)
    }
    expect(second.holdsFor(PLAIN)).toBe(false)
    expect(second.holdsFor(UNSAVED)).toBe(false)
    expect(logs).toContain('[session-helper] an app update: 0 held terminal(s) are let go of, for the new version to show again; the sessions were discarded, so 2 kept terminal(s) are ended')
  })

  it('a terminal kept after a crash whose tab is not shown yet is counted as kept by the update dialog, as the update leaves it running and the next start\'s tab takes it over; one whose tab is not asked about, and a partner terminal beside its tab, are not counted', async () => {
    const second = await keptAfterCrash([PLAIN, UNSAVED, PARTNER])
    const s = sids()
    helper.holders.get(s.plain)!.output('kept output\r\n')
    second.noteSavedTabs([{ id: PLAIN, label: 'Build' }, { id: PARENT, label: 'API' }])
    // No terminal of this run shows any of them: the count reads the kept ones too.
    expect([...second.tabsKeptThroughUpdate(new Set([PLAIN]))]).toEqual([PLAIN])
    expect([...second.tabsKeptThroughUpdate(new Set([PLAIN, UNSAVED]))].sort()).toEqual([PLAIN, UNSAVED].sort())
    // A partner terminal is beside its tab, not the tab's own session.
    expect([...second.tabsKeptThroughUpdate(new Set([PARENT]))]).toEqual([])
    // The update with Save leaves it running, as counted.
    expect(second.releaseForUpdate(new Set([PLAIN]))).toBe(0)
    await second.endsForUpdate()
    crash(second)
    const third = makeManager()
    setSessionHelper(third)
    void third.start({ atStartup: true })
    const q = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const seen: string[] = []
    q.onData((d) => seen.push(d))
    expect(await (q as HelperPty).adoption).toBe(true)
    await until(() => seen.join('').includes('kept output'), 'the replay in its tab')
    expect(helper.holders.get(s.plain)!.endsAsked).toBe(0)
  })

  it('Save with no tab saved at all: a kept terminal no tab shows still runs on through the update (the choice is the user\'s, never read from an empty set) (section B3)', async () => {
    const second = await keptAfterCrash([UNSAVED])
    const sid = heldSessionId(UNSAVED)
    second.noteSavedTabs([])
    expect(second.releaseForUpdate(new Set())).toBe(0)
    await second.endsForUpdate()
    await tick(30)
    expect(helper.holders.get(sid)!.endsAsked).toBe(0)
    expect(helper.holders.get(sid)!.ended).toBe(false)
    expect(second.holdsFor(UNSAVED)).toBe(true)
  })

  it('a saved file that did not read (app-wiring passes an empty set): nothing is let go of, and a kept terminal no tab shows is not ended (section B3)', async () => {
    const second = await keptAfterCrash([UNSAVED])
    const kept = heldSessionId(UNSAVED)
    // A tab of this run, in its last save, through a holder.
    const p = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const live = heldSessionId(PLAIN)
    await until(() => !!helper.holders.get(live)?.attached, 'attached')
    second.noteSavedTabs([{ id: PLAIN, label: 'Build' }])
    expect(second.releaseForUpdate(new Set())).toBe(0)
    p.kill()
    await until(() => helper.holders.get(live)!.ended, 'the tab\'s terminal to end with the kill, as before')
    await second.endsForUpdate()
    await tick(30)
    expect(helper.holders.get(kept)!.endsAsked).toBe(0)
    expect(helper.holders.get(kept)!.ended).toBe(false)
    expect(second.holdsFor(UNSAVED)).toBe(true)
  })

  /** After a crash: the terminal kept for UNSAVED, which no tab shows, and a
   *  live terminal of this run for PLAIN, through a holder and in its last save. */
  async function keptAndLive(logs: string[]): Promise<{ m: SessionHelperManager; p: IPty; kept: string; live: string }> {
    const m = await keptAfterCrash([UNSAVED], { log: (l) => logs.push(l) })
    const p = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const live = heldSessionId(PLAIN)
    await until(() => !!helper.holders.get(live)?.attached, 'attached')
    m.noteSavedTabs([{ id: PLAIN, label: 'Build' }])
    return { m, p, kept: heldSessionId(UNSAVED), live }
  }

  it('Save with a live saved tab and a kept terminal no tab shows, in the same update: the live one is let go of, the kept one is left running, and the log says both (section B3, PR review)', async () => {
    const logs: string[] = []
    const { m, p, kept, live } = await keptAndLive(logs)
    expect(m.releaseForUpdate(new Set([PLAIN]))).toBe(1)
    p.kill()
    await until(() => helper.holders.get(live)!.conns.size === 0, 'the released connection to close')
    await m.endsForUpdate()
    await tick(30)
    for (const sid of [live, kept]) {
      expect(helper.holders.get(sid)!.endsAsked).toBe(0)
      expect(helper.holders.get(sid)!.ended).toBe(false)
    }
    expect(logs).toContain('[session-helper] an app update: 1 held terminal(s) are let go of, for the new version to show again; 1 kept terminal(s) are left running')
    crash(m)
  })

  it('"Close sessions" with a live saved tab and a kept terminal no tab shows: nothing is let go of, the kill ends the live one and the discard ends the kept one (section B3, PR review)', async () => {
    const logs: string[] = []
    const { m, p, kept, live } = await keptAndLive(logs)
    expect(m.releaseForUpdate(null)).toBe(0)
    p.kill()
    await until(() => helper.holders.get(live)!.ended, 'the live terminal to end with the kill')
    await m.endsForUpdate()
    expect(helper.holders.get(kept)!.endsAsked).toBe(1)
    expect(helper.holders.get(kept)!.ended).toBe(true)
    expect(m.holdsFor(UNSAVED)).toBe(false)
    expect(logs).toContain('[session-helper] an app update: 0 held terminal(s) are let go of, for the new version to show again; the sessions were discarded, so 1 kept terminal(s) are ended')
  })

  it('after a crash, a start-up listing that answers after the release neither keeps what was let go of nor ends it (PR review)', async () => {
    // The last run did not quit normally, so this start takes the crash path.
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'app-running.json'), JSON.stringify({ v: 1, pid: 1, at: 1 }))
    let open!: () => void
    helper.listGate = new Promise<void>((r) => { open = r })
    const m = makeManager()
    setSessionHelper(m)
    void m.start({ atStartup: true })
    await until(() => helper.calls.some((c) => c.args[0] === 'list'), 'the start-up listing under way')
    const p = spawnPlainPty({ plain: true, sessionId: PLAIN }, SHELL, [], opts())
    const sid = heldSessionId(PLAIN)
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    m.noteSavedTabs([{ id: PLAIN, label: 'Build' }])
    expect(m.releaseForUpdate(new Set([PLAIN]))).toBe(1)
    p.kill()
    await until(() => !liveOf(m).has(sid), 'the tab\'s terminal to drop')
    helper.listGate = null
    open()
    await until(() => m.serviceState().state === 'ready', 'the listing to answer')
    await tick(50)
    const h = helper.holders.get(sid)!
    expect(h.endsAsked).toBe(0)
    expect(h.ended).toBe(false)
    expect(h.attaches).toBe(1)
    expect(m.holdsFor(PLAIN)).toBe(false)
    expect((m as unknown as { keepers: Map<string, unknown> }).keepers.has(sid)).toBe(false)
  })

  it('a chain of moves deeper than any fixed limit: the first tab still gets an id no other tab is bound to (PR review)', async () => {
    const m = await started(makeManager())
    const bindings = (m as unknown as { bindings: Map<string, string> }).bindings
    // Twenty Re-attach moves, each tab's replacement moved again.
    let seed = PLAIN
    for (let i = 0; i < 20; i++) {
      const tab = `newtab0123456789abcd${String(i).padStart(4, '0')}`
      bindings.set(tab, heldSessionId(seed))
      seed = `${seed}/after/${tab}`
    }
    const sid = m.sidFor(PLAIN)
    expect([...bindings.values()]).not.toContain(sid)
    expect(sid).toBe(heldSessionId(seed))
  })
})

describe('Claude Code sessions: hooks through the holder (2.1.3-beta.8, plan section A4)', () => {
  const PORT = 19334
  const SECRET = '6f1c3d2a-1b2c-4d3e-8f90-a1b2c3d4e5f6'
  let settingsDir: string
  const settingsOf = (id: string) => join(settingsDir, `settings-${id}.json`)
  const targets: Array<[string, HelperHookTarget]> = []
  const events: Array<[string, Record<string, unknown>]> = []
  const ended: string[] = []
  const logs: string[] = []
  /** Whether the app takes hook events now (the hooks gateway on and listening). */
  let taking = true
  /** The launcher the host this test runs on can take its temp paths with: the
   *  manager names Git Bash (the fakes are a Windows helper), which takes only
   *  a drive path; on macOS and Linux the same paths go to /bin/sh. */
  const onThisHost = (t: HelperHookTarget): HelperHookTarget => (process.platform === 'win32' ? t : { ...t, launcher: 'sh' })

  /** As the PTY manager writes it (writeLocalSessionSettings, then injectHooks):
   *  the gateway's hooks. It does so in the same synchronous run as the spawn
   *  call, just after it; a test may write it before the call or after it, in
   *  the same tick, and the holder answers term.launched later either way. */
  function spawnedSettings(id: string, hooks: unknown = buildHooksBlock(id, PORT, SECRET)): string {
    const text = JSON.stringify({ statusLine: { type: 'command', command: 'statusline.js' }, ...(hooks ? { hooks } : {}) }, null, 2)
    writeFileSync(settingsOf(id), text)
    return text
  }

  /** The Claude Code version each switch was given (2.1.3-beta.40): what the stand-in's dep answered, as the manager passed it on. */
  const versionsGiven: Array<[string, string | null | undefined]> = []

  function hooksManager(over: Partial<ConstructorParameters<typeof SessionHelperManager>[0]> = {}, claudeVersion?: () => string | null): SessionHelperManager {
    return makeManager({
      log: (m) => logs.push(m),
      hooks: {
        claude: {
          taking: () => taking,
          ...(claudeVersion ? { claudeVersion } : {}),
          useHelperHooks: (id, target, onSwitched, version) => {
            targets.push([id, target])
            versionsGiven.push([id, version])
            return switchHooksToHelper({ settingsPath: settingsOf(id), sessionId: id, target: onThisHost(target), onSwitched, claudeVersion: version })
          },
          event: (id, e) => { events.push([id, e as unknown as Record<string, unknown>]) },
          ended: (id) => { ended.push(id) },
        },
      },
      ...over,
    })
  }

  /** The per-user copy the holders run from. */
  const helperCopy = () => join(root, readdirSync(root).find((n) => /^0\.1\.0-/.test(n))!, 'aicc-helper.exe')

  /** The helper form the session's file should hold (for `claudeVersion`: the program form when it is at HOOK_ARGS_MIN_CLAUDE or later). */
  function helperForm(id: string, claudeVersion?: string | null): Record<string, unknown[]> {
    const target: HelperHookTarget = { helperPath: helperCopy(), store: join(root, 'store'), sid: heldAgentSessionId(id, 'claude'), launcher: 'git-bash' }
    return buildHelperHooksBlock(onThisHost(target), claudeVersion)!
  }

  beforeEach(() => {
    settingsDir = join(dir, 'claude')
    mkdirSync(settingsDir, { recursive: true })
    targets.length = 0
    versionsGiven.length = 0
    events.length = 0
    ended.length = 0
    logs.length = 0
    taking = true
  })

  it('the PTY manager writes the file just after the spawn call, in the same run: the switch still finds it, before the launch line', async () => {
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef78'
    let atFirstByte: string | null = null
    helper.onTyped = () => { if (atFirstByte === null) atFirstByte = readFileSync(settingsOf(id), 'utf8') }
    // pty-manager.ts: spawnAgentPty, then writeLocalSessionSettings and
    // injectHooks with no await between them.
    const p = spawnAgentPty(claudeTab(id), SHELL, [], agentOpts())
    spawnedSettings(id)
    p.write('claude --settings x\r')
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => Buffer.concat(helper.holders.get(sid)?.input ?? []).toString() === 'claude --settings x\r', 'the launch line')
    expect(atFirstByte).not.toBeNull()
    expect(JSON.parse(atFirstByte!).hooks).toEqual(helperForm(id))
    expect(targets.map(([who]) => who)).toEqual([id])
  })

  /** A native claude.exe by its full path: a direct start launches it with no shell and no typed line. */
  const CLAUDE_EXE = 'C:\\Users\\someone\\.local\\bin\\claude.exe'

  it('2.1.3-beta.34, a direct start (#556): the CLI the holder starts reads its settings file at once, before the holder answers, and finds the helper form; its first event is taken', async () => {
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef7c'
    // The instrumented CLI: it reads its --settings file the moment its holder
    // starts it (the fake CLI of the e2e row did, 1 ms after its start), before
    // the holder's answer to term.launch reaches the app.
    let atStart: string | null = null
    helper.onLaunch = () => { atStart = readFileSync(settingsOf(id), 'utf8') }
    spawnAgentPty(claudeTab(id), CLAUDE_EXE, ['--settings', settingsOf(id)], agentOpts())
    spawnedSettings(id)
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    const h = helper.holders.get(sid)!
    // The launch is the CLI itself: nothing is typed to start it.
    expect(h.launch!.argv).toEqual([CLAUDE_EXE, '--settings', settingsOf(id)])
    expect(atStart).not.toBeNull()
    expect(JSON.parse(atStart!).hooks).toEqual(helperForm(id))
    expect(targets.map(([who]) => who)).toEqual([id])
    expect(logs.filter((l) => l.startsWith(`[session-helper] ${id}: its hook`))).toEqual([`[session-helper] ${id}: its hook events go through its holder, PreToolUse included`])
    // The SessionStart its hook mode passed to its holder reaches the app.
    h.hookEvent('SessionStart', { hook_event_name: 'SessionStart' })
    await until(() => events.length === 1, 'the SessionStart event')
    expect(events.map(([who, e]) => [who, e.kind])).toEqual([[id, 'SessionStart']])
  })

  it('2.1.3-beta.34: a direct start whose launch the holder refuses after the switch: the gateway hooks are back, byte for byte, before the usual start reads the file', async () => {
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef7d'
    let atUsual: string | null = null
    ptySpawn.mockImplementation(() => {
      atUsual = readFileSync(settingsOf(id), 'utf8')
      return fakeDirect()
    })
    // The holder refuses the launch (it has launched already): the usual way.
    helper.holdBusy = true
    const p = spawnAgentPty(claudeTab(id), CLAUDE_EXE, ['--settings', settingsOf(id)], agentOpts())
    const text = spawnedSettings(id)
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect((p as HelperPty).throughHelper).toBe(false)
    // Switched before the launch, then put back before the usual start ran.
    expect(targets.map(([who]) => who)).toEqual([id])
    expect(atUsual).toBe(text)
    expect(readFileSync(settingsOf(id), 'utf8')).toBe(text)
    expect(logs).toContain(`[session-helper] ${id}: its hooks are back on the hooks gateway, because its holder did not take its launch`)
    expect(logs).not.toContain(`[session-helper] ${id}: its hook events go through its holder, PreToolUse included`)
  })

  it('a connection that drops is replaced by one that acks hooks again: events keep coming, those that waited arrive, and a seq seen on the first is dropped on the next', async () => {
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef79'
    spawnedSettings(id)
    spawnAgentPty(claudeTab(id), SHELL, [], agentOpts())
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    const h = helper.holders.get(sid)!
    const first = h.attached!
    expect(first.ackedCaps).toEqual(['core', 'local', 'hooks'])
    const one = h.hookEvent('Stop', { hook_event_name: 'Stop' })
    await until(() => events.length === 1, 'the first event')
    // The holder drops the connection. Its send of seq 1 counts as failed, so
    // seq 1 waits for the next attach and goes first there (section 15: the
    // app drops a seq it has seen); an event while none is attached waits too.
    first.close()
    h.waitingEvents.push(one)
    h.hookEvent('Notification', { hook_event_name: 'Notification', message: 'Claude needs your permission to use Bash' })
    await until(() => h.attaches === 2 && !!h.attached && h.attached !== first, 'the attach again')
    expect(h.attached!.ackedCaps).toEqual(['core', 'local', 'hooks'])
    await until(() => events.length >= 2, 'the event that waited')
    // The first connection's seq again, live on the new one: dropped too.
    h.sendEvent(one)
    h.hookEvent('SubagentStop', { hook_event_name: 'SubagentStop' })
    await until(() => events.some(([, e]) => e.seq === 3), 'the next event')
    await tick(20)
    expect(events.map(([who, e]) => [who, e.seq, e.kind])).toEqual([[id, 1, 'Stop'], [id, 2, 'Notification'], [id, 3, 'SubagentStop']])
    // Switched once, at the launch; the attach again changes no file.
    expect(targets.map(([who]) => who)).toEqual([id])
  })

  it('the gateway not taking hook events at the launch (off, or not listening) keeps the session on it: no switch, and nothing is taken', async () => {
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    taking = false
    const id = 'abcdef0123456789abcdef7a'
    const text = spawnedSettings(id)
    spawnAgentPty(claudeTab(id), SHELL, [], agentOpts()).write('claude\r')
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => helper.holders.get(sid)?.input.length === 1, 'the launch line')
    expect(readFileSync(settingsOf(id), 'utf8')).toBe(text)
    expect(targets).toEqual([])
    expect(logs).toContain(`[session-helper] ${id}: its hooks stay on the hooks gateway, because the hooks gateway is off or not listening, so no hook event would be taken`)
    taking = true
    helper.holders.get(sid)!.hookEvent('Stop', { hook_event_name: 'Stop' })
    await tick(30)
    expect(events).toEqual([])
  })

  it('an event a holder sends to a connection that did not ack hooks reaches nothing (a holder that breaks section 15)', async () => {
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef7b'
    spawnedSettings(id)
    spawnAgentPty(claudeTab(id), SHELL, [], agentOpts())
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    const h = helper.holders.get(sid)!
    h.hookEvent('Stop', { hook_event_name: 'Stop' })
    await until(() => events.length === 1, 'the event while switched')
    // The next connection's hello offers no hooks, so it acks none; the
    // holder sends it events anyway.
    h.caps = ['core', 'local']
    h.forceEvents = true
    const first = h.attached!
    first.close()
    await until(() => h.attaches === 2 && !!h.attached && h.attached !== first, 'the attach again')
    expect(h.attached!.ackedCaps).toEqual(['core', 'local'])
    h.hookEvent('Notification', { hook_event_name: 'Notification' })
    h.hookEvent('SubagentStop', { hook_event_name: 'SubagentStop' })
    await tick(40)
    expect(events.map(([, e]) => e.seq)).toEqual([1])
  })

  it('the settings file holds the helper form before the first typed byte (the launch line) reaches the holder, and the connection acks hooks', async () => {
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef70'
    spawnedSettings(id)
    // The file as it is when the app sends the first typed byte to the holder
    // (from then on the program may read it), and when the holder gets it.
    let atFirstSend: string | null = null
    let atFirstByte: string | null = null
    const sendInput = HolderConnection.prototype.sendInput
    const sending = vi.spyOn(HolderConnection.prototype, 'sendInput').mockImplementation(function (this: HolderConnection, bytes: Buffer) {
      if (atFirstSend === null) atFirstSend = readFileSync(settingsOf(id), 'utf8')
      return sendInput.call(this, bytes)
    })
    helper.onTyped = () => { if (atFirstByte === null) atFirstByte = readFileSync(settingsOf(id), 'utf8') }
    const sid = heldAgentSessionId(id, 'claude')
    try {
      const p = spawnAgentPty(claudeTab(id), SHELL, [], agentOpts())
      // The PTY manager types its launch line 300 ms after the spawn; typed at
      // once here, it waits for the attach, as the line does.
      p.write('claude --settings x\r')
      await until(() => Buffer.concat(helper.holders.get(sid)?.input ?? []).toString() === 'claude --settings x\r', 'the launch line')
    } finally {
      sending.mockRestore()
    }
    expect(atFirstSend).not.toBeNull()
    expect(JSON.parse(atFirstSend!).hooks).toEqual(helperForm(id))
    expect(atFirstByte).not.toBeNull()
    const seen = JSON.parse(atFirstByte!)
    expect(seen.hooks).toEqual(helperForm(id))
    expect(seen.hooks.PreToolUse).toEqual(helperForm(id).PreToolUse)
    expect(seen.statusLine).toEqual({ type: 'command', command: 'statusline.js' })
    // The manager named the per-user copy, its store and the holder's session, for Git Bash.
    expect(targets).toEqual([[id, { helperPath: helperCopy(), store: join(root, 'store'), sid, launcher: 'git-bash' }]])
    expect(helper.holders.get(sid)!.attached!.ackedCaps).toEqual(['core', 'local', 'hooks'])
    expect(logs.filter((l) => l.includes(id) && l.includes('hook'))).toEqual([`[session-helper] ${id}: its hook events go through its holder, PreToolUse included`])
  })

  // CLIC40 (2.1.3-beta.40): only a route that took a session over with no count
  // to go on from lets its first event set the count (session-helper-take-over.test.ts).
  // A launch this app made counts from 0, so a gap before its first event is
  // still said. Mutant: every first event sets the count (this fails).
  it('a launch this app made counts from 0: a first event that is not #1 still says what is missing', async () => {
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef9f'
    spawnedSettings(id)
    spawnAgentPty(claudeTab(id), SHELL, [], agentOpts())
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    const h = helper.holders.get(sid)!
    h.seq = 2 // two events the app never took
    h.hookEvent('Stop', { hook_event_name: 'Stop' })
    await until(() => events.length === 1, 'the event')
    expect(logs.filter((l) => l.includes('hook event(s) missing'))).toEqual([`[session-helper] ${id}: 2 hook event(s) missing before Stop #3: 0 dropped here while its hook route was off, 0 lost by its holder, 2 not accounted for`])
  })

  it("an event frame reaches the signals module under the app's session id, once each, PreToolUse too (2.1.3-beta.14); the end is told", async () => {
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef71'
    spawnedSettings(id)
    const p = spawnAgentPty(claudeTab(id), SHELL, [], agentOpts())
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    const h = helper.holders.get(sid)!
    const stop = h.hookEvent('Stop', { hook_event_name: 'Stop', session_id: 'c1', transcript_path: 'C:\\Users\\someone\\.claude\\projects\\p\\c1.jsonl' })
    await until(() => events.length === 1, 'the event')
    expect(events[0]).toEqual([id, { seq: 1, kind: 'Stop', payload: stop.payload }])
    h.sendEvent(stop) // the same seq again (section 15: dropped)
    h.hookEvent('PreToolUse', { hook_event_name: 'PreToolUse', tool_name: 'Bash' })
    h.sendEvent({ t: 'event', seq: 3, kind: 'Notification', payload: { hook_event_name: 'Notification', message: 'Claude needs your permission to use Bash' }, lost: 2 })
    h.sendEvent({ t: 'event', seq: 4, kind: 'Stop', payload: { hook_event_name: 'Notification' } }) // does not read: dropped
    h.seq = 4
    h.hookEvent('SubagentStop', { hook_event_name: 'SubagentStop' })
    await until(() => events.length === 4, 'the next three events')
    expect(events.map(([who, e]) => [who, e.seq, e.kind, e.lost])).toEqual([[id, 1, 'Stop', undefined], [id, 2, 'PreToolUse', undefined], [id, 3, 'Notification', 2], [id, 5, 'SubagentStop', undefined]])
    expect(ended).toEqual([])
    p.kill()
    await until(() => ended.length === 1, 'the end')
    expect(ended).toEqual([id])
  })

  it('a holder without the hooks cap, a session that fell back to the usual way (its switch put back), a Codex session and the switch off all keep the gateway block, untouched', async () => {
    // No cap: the ack stays core and local, the file stays, one log line.
    helper.holderCaps = ['core', 'local']
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    const noCap = 'abcdef0123456789abcdef72'
    const noCapText = spawnedSettings(noCap)
    spawnAgentPty(claudeTab(noCap), SHELL, [], agentOpts()).write('claude\r')
    const sid = heldAgentSessionId(noCap, 'claude')
    await until(() => helper.holders.get(sid)?.input.length === 1, 'the launch line')
    expect(readFileSync(settingsOf(noCap), 'utf8')).toBe(noCapText)
    expect(helper.holders.get(sid)!.attached!.ackedCaps).toEqual(['core', 'local'])
    expect(logs).toContain(`[session-helper] ${noCap}: its hooks stay on the hooks gateway, because its holder does not offer hook events`)
    helper.holders.get(sid)!.hookEvent('Stop', { hook_event_name: 'Stop' })

    // A Codex session: never asked, and its connections do not ack hooks.
    helper.holderCaps = ['core', 'local', 'hooks']
    const codex = 'abcdef0123456789abcdef73'
    const codexText = spawnedSettings(codex)
    spawnAgentPty(codexTab(codex), SHELL, [], agentOpts()).write('codex\r')
    const csid = heldAgentSessionId(codex, 'codex')
    await until(() => helper.holders.get(csid)?.input.length === 1, 'the Codex launch line')
    expect(readFileSync(settingsOf(codex), 'utf8')).toBe(codexText)
    expect(helper.holders.get(csid)!.attached!.ackedCaps).toEqual(['core', 'local'])

    // The usual way after all (the holder refuses the launch): 2.1.3-beta.34,
    // switched just before the launch and put back once it was refused, so
    // the file is as it was written, byte for byte.
    helper.holdBusy = true
    const usual = 'abcdef0123456789abcdef74'
    const usualText = spawnedSettings(usual)
    const q = spawnAgentPty(claudeTab(usual), SHELL, [], agentOpts())
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect((q as HelperPty).throughHelper).toBe(false)
    expect(readFileSync(settingsOf(usual), 'utf8')).toBe(usualText)
    expect(targets.map(([who]) => who)).toEqual([usual])
    targets.length = 0
    helper.holdBusy = false

    // The switch off: the usual way at once.
    m.setRouting({ plain: true, agents: false })
    const off = 'abcdef0123456789abcdef75'
    const offText = spawnedSettings(off)
    expect(spawnAgentPty(claudeTab(off), SHELL, [], agentOpts())).not.toBeInstanceOf(HelperPty)
    await tick(20)
    expect(readFileSync(settingsOf(off), 'utf8')).toBe(offText)

    expect(targets).toEqual([])
    expect(events).toEqual([])
  })

  it('a file with no gateway hooks (the gateway was down at the spawn) stays as it is, and nothing the holder sends is taken', async () => {
    const m = await startedWith(hooksManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef76'
    const text = spawnedSettings(id, null)
    spawnAgentPty(claudeTab(id), SHELL, [], agentOpts()).write('claude\r')
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => helper.holders.get(sid)?.input.length === 1, 'the launch line')
    expect(readFileSync(settingsOf(id), 'utf8')).toBe(text)
    expect(logs).toContain(`[session-helper] ${id}: its hooks stay on the hooks gateway, because its settings file holds no hooks of the hooks gateway (the gateway was off or not listening when it started, or the file was not written)`)
    // Acked (the holder offers it), but nothing is taken before a switch.
    expect(helper.holders.get(sid)!.attached!.ackedCaps).toEqual(['core', 'local', 'hooks'])
    helper.holders.get(sid)!.hookEvent('Stop', { hook_event_name: 'Stop' })
    await tick(30)
    expect(events).toEqual([])
  })

  it("without the app's hooks wiring (deps.hooks), a Claude Code session acks core and local only, as before", async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef77'
    spawnAgentPty(claudeTab(id), SHELL, [], agentOpts())
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    expect(helper.holders.get(sid)!.attached!.ackedCaps).toEqual(['core', 'local'])
  })

  // 2.1.3-beta.31 (plan section 3.4): each answer of the hooks
  // switch puts a held tab on the right route for its canvas decisions.
  describe('its canvas decisions: the route each answer of the hooks switch gives', () => {
    type Answer = 'switched' | 'unsafe-path' | 'not-written' | 'no-gateway-hooks'
    const INBOX_OFFERS = ['core', 'local', 'hooks', 'mcp', 'inbox']

    function inboxManager(answer: Answer) {
      const notes: Array<[string, NoReplyWhy | null]> = []
      const attached: Array<[string, InboxHolderPort]> = []
      /** Fix round 1 (review BLOCKER 1): what each attached port's list
       *  answered, read at once, as the app's record reads it first
       *  (decision-inbox.ts attachHolder): 'ok', or the holder's code. */
      const lists: Array<Promise<string>> = []
      const m = makeManager({
        log: (msg) => logs.push(msg),
        hooks: {
          claude: {
            taking: () => true,
            useHelperHooks: (id, target) => {
              if (answer !== 'switched') return answer
              return switchHooksToHelper({ settingsPath: settingsOf(id), sessionId: id, target: onThisHost(target) })
            },
            event: (id, e) => { events.push([id, e as unknown as Record<string, unknown>]) },
            ended: (id) => { ended.push(id) },
            inbox: {
              attach: (id, port) => {
                attached.push([id, port])
                lists.push(port.list().then(() => 'ok', (e: unknown) => String((e as { code?: unknown }).code ?? 'error')))
              },
              detach: () => {},
              state: () => {},
              noReply: (id, why) => { notes.push([id, why]) },
            },
          },
        },
      })
      return { m, notes, attached, lists }
    }

    async function launched(answer: Answer, id: string, offers = INBOX_OFFERS) {
      helper.holderCaps = [...offers]
      const r = inboxManager(answer)
      const m = await startedWith(r.m, ON_AGENTS)
      setSessionHelper(m)
      spawnedSettings(id)
      spawnAgentPty(claudeTab(id), SHELL, [], agentOpts())
      const sid = heldAgentSessionId(id, 'claude')
      await until(() => !!helper.holders.get(sid)?.launch, 'the launch')
      await until(() => r.notes.length > 0 || r.attached.length > 0, 'the route to be noted')
      await tick(20)
      return { ...r, h: helper.holders.get(sid)! }
    }

    afterEach(() => { helper.holderCaps = ['core', 'local', 'hooks', 'mcp'] })

    it('switched: the launch asks its holder for the inbox, and the tab is attached on the holder\'s route', async () => {
      const id = 'abcdef0123456789abcdef41'
      const r = await launched('switched', id)
      expect(r.h.launch?.inbox).toBe(true)
      expect(r.h.attached!.ackedCaps).toContain('inbox')
      expect(r.notes).toEqual([[id, null]])
      expect(r.attached.map(([who]) => who)).toEqual([id])
      const port = r.attached[0][1]
      expect(port.routed()).toBe(true)
      await expect(port.put('c0:R1', 'Review #1 - 1 note · canvas_review R1')).resolves.toEqual([{ key: 'c0:R1', state: 'held', offers: 0 }])
      expect(r.h.inbox.get('c0:R1')?.line).toBe('Review #1 - 1 note · canvas_review R1')
      await expect(port.take(['c0:R1'])).resolves.toEqual([{ key: 'c0:R1', was: 'held' }])
    })

    for (const answer of ['unsafe-path', 'not-written'] as const) {
      it(`${answer}: the file's gateway hooks stay, so the gateway's reading decides (no note), and nothing is attached`, async () => {
        const id = answer === 'unsafe-path' ? 'abcdef0123456789abcdef42' : 'abcdef0123456789abcdef43'
        const r = await launched(answer, id)
        expect(r.notes).toEqual([[id, null]])
        expect(r.attached).toEqual([])
      })
    }

    it('no-gateway-hooks: the no-reply route, with why', async () => {
      const id = 'abcdef0123456789abcdef44'
      const r = await launched('no-gateway-hooks', id)
      expect(r.notes).toEqual([[id, 'no-gateway-hooks']])
      expect(r.attached).toEqual([])
    })

    it('switched to a holder that does not offer inbox: the no-reply route, with why, and the launch asks for nothing', async () => {
      const id = 'abcdef0123456789abcdef45'
      const r = await launched('switched', id, ['core', 'local', 'hooks', 'mcp'])
      expect(r.h.launch?.inbox).toBeUndefined()
      expect(r.notes).toEqual([[id, 'holder-no-inbox']])
      expect(r.attached).toEqual([])
    })

    // Fix round 1 (review BLOCKER 1): the holder takes the inbox frames from
    // the connection attached to the terminal alone (helper serve.rs
    // inbox_app; the fake holder answers any other `not-connected`). Mutant:
    // attach the port at the launch (hookRoute's launched) or at a
    // connection's open, before its term.attach is answered: its list is
    // then refused, and the record took that for "keeps no decision".
    it('the launch: the port is attached once the term.attach of the launch is answered, and its list is answered', async () => {
      const id = 'abcdef0123456789abcdef46'
      const r = await launched('switched', id)
      expect(r.attached.map(([who]) => who)).toEqual([id])
      await expect(Promise.all(r.lists)).resolves.toEqual(['ok'])
      const order = r.h.requests.map((q) => String(q.t)).filter((t) => t === 'term.attach' || t.startsWith('inbox.'))
      expect(order[0]).toBe('term.attach')
    })

    it('an attach again over a new connection: the new port is attached after that attach is answered, and its list is answered', async () => {
      const id = 'abcdef0123456789abcdef47'
      const r = await launched('switched', id)
      await expect(Promise.all(r.lists)).resolves.toEqual(['ok'])
      const first = r.h.attached!
      first.close()
      await until(() => r.h.attaches === 2 && !!r.h.attached && r.h.attached !== first, 'the attach again')
      await until(() => r.attached.length === 2, 'the new port')
      await expect(Promise.all(r.lists)).resolves.toEqual(['ok', 'ok'])
      expect(r.attached[1][1]).not.toBe(r.attached[0][1])
      expect(r.attached[1][1].adopted).toBe(false)
    })
  })

  // 2.1.3-beta.40 (OPT40 PR 8, lane HOOK40 PR 1): the version of Claude Code the
  // tab will run decides the form of its hook entries (a program and its
  // arguments from HOOK_ARGS_MIN_CLAUDE, with no shell; the command string before it and
  // wherever the version is not known). The manager asks for it at the launch,
  // never waits for it, and says once per run, not once per tab, that it did not
  // know it.
  describe('the form of the hook entries follows the version of Claude Code the tab will run (2.1.3-beta.40)', () => {
    const UNKNOWN_LINE = '[session-helper] hook events start through a shell: the version of Claude Code is not known (this line is written once a run)'
    const launchTab = async (m: SessionHelperManager, id: string): Promise<void> => {
      setSessionHelper(m)
      spawnedSettings(id)
      spawnAgentPty(claudeTab(id), SHELL, [], agentOpts()).write('claude\r')
      const sid = heldAgentSessionId(id, 'claude')
      await until(() => helper.holders.get(sid)?.input.length === 1, 'the launch line')
    }
    const onDisk = (id: string): Record<string, unknown[]> => JSON.parse(readFileSync(settingsOf(id), 'utf8')).hooks

    it('at the floor: the file holds the program form, and the switch was given that version', async () => {
      const m = await startedWith(hooksManager({}, () => HOOK_ARGS_MIN_CLAUDE), ON_AGENTS)
      const id = 'abcdef0123456789abcdef81'
      await launchTab(m, id)
      expect(onDisk(id)).toEqual(helperForm(id, HOOK_ARGS_MIN_CLAUDE))
      expect(JSON.stringify(onDisk(id))).toContain('"args"')
      expect(JSON.stringify(onDisk(id))).not.toContain(' hook --store ')
      expect(versionsGiven).toEqual([[id, HOOK_ARGS_MIN_CLAUDE]])
      expect(logs.filter((l) => l.includes('version of Claude Code'))).toEqual([])
    })

    it('2.1.277, under the floor: the shell form, as before, and no line about it (an old version is a known one)', async () => {
      const m = await startedWith(hooksManager({}, () => '2.1.277'), ON_AGENTS)
      const id = 'abcdef0123456789abcdef82'
      await launchTab(m, id)
      expect(onDisk(id)).toEqual(helperForm(id))
      expect(JSON.stringify(onDisk(id))).not.toContain('"args"')
      expect(versionsGiven).toEqual([[id, '2.1.277']])
      expect(logs).not.toContain(UNKNOWN_LINE)
    })

    it('the version is asked for at each launch: one tab gets the version it will run, the next its own', async () => {
      let version: string | null = HOOK_ARGS_MIN_CLAUDE
      const m = await startedWith(hooksManager({}, () => version), ON_AGENTS)
      const a = 'abcdef0123456789abcdef83'
      const b = 'abcdef0123456789abcdef84'
      await launchTab(m, a)
      version = '2.1.277'
      await launchTab(m, b)
      expect(onDisk(a)).toEqual(helperForm(a, HOOK_ARGS_MIN_CLAUDE))
      expect(onDisk(b)).toEqual(helperForm(b))
      expect(versionsGiven).toEqual([[a, HOOK_ARGS_MIN_CLAUDE], [b, '2.1.277']])
    })

    it('not known (null): the shell form, and ONE line for the whole run however many tabs launch', async () => {
      const m = await startedWith(hooksManager({}, () => null), ON_AGENTS)
      const ids = ['abcdef0123456789abcdef85', 'abcdef0123456789abcdef86', 'abcdef0123456789abcdef87']
      for (const id of ids) await launchTab(m, id)
      for (const id of ids) expect(onDisk(id), id).toEqual(helperForm(id))
      expect(versionsGiven).toEqual(ids.map((id) => [id, null]))
      expect(logs.filter((l) => l === UNKNOWN_LINE)).toHaveLength(1)
      // Only the one line: nothing about a path, a store or a session.
      expect(logs.filter((l) => l.includes('version of Claude Code'))).toHaveLength(1)
    })

    it('a version check that fails is the same as not known: the shell form, one line, and the launch goes on', async () => {
      const m = await startedWith(hooksManager({}, () => { throw new Error('the probe broke') }), ON_AGENTS)
      const ids = ['abcdef0123456789abcdef88', 'abcdef0123456789abcdef89']
      for (const id of ids) await launchTab(m, id)
      for (const id of ids) expect(onDisk(id), id).toEqual(helperForm(id))
      expect(versionsGiven).toEqual(ids.map((id) => [id, null]))
      expect(logs.filter((l) => l === UNKNOWN_LINE)).toHaveLength(1)
      expect(logs.some((l) => l.includes('probe broke'))).toBe(false)
    })

    it('a text that is no version is not known either, and nothing waits for the answer: the dep is read straight, no promise', async () => {
      let asked = 0
      const m = await startedWith(hooksManager({}, () => { asked += 1; return 'not a version' }), ON_AGENTS)
      const id = 'abcdef0123456789abcdef8a'
      await launchTab(m, id)
      expect(asked).toBe(1)
      expect(onDisk(id)).toEqual(helperForm(id))
      expect(versionsGiven).toEqual([[id, null]])
      expect(logs.filter((l) => l === UNKNOWN_LINE)).toHaveLength(1)
    })

    // Review finding (HOOK40 PR 1): tabs restored before the boot probe answers go to the shell form for their whole life, and the one line a run did
    // not say how many; a count says how far the gain was cut, and when the version was read.
    const BEFORE_LINE = (n: number): string => `[session-helper] hook events: ${n} ${n === 1 ? 'launch' : 'launches'} before the version of Claude Code was read ${n === 1 ? 'was' : 'were'} written without the program form; the later ones read it`
    const COUNT_LINE = (n: number): string => `[session-helper] hook events: the version of Claude Code was not known at ${n} launches this run; each was written without the program form`

    it('says how many launches the unknown version covered once it is read: tabs restored before the probe answers, then the version', async () => {
      let version: string | null = null
      const m = await startedWith(hooksManager({}, () => version), ON_AGENTS)
      const first = ['abcdef0123456789abcdef90', 'abcdef0123456789abcdef91', 'abcdef0123456789abcdef92']
      for (const id of first) await launchTab(m, id)
      expect(logs.filter((l) => l.includes('launches before the version'))).toEqual([])
      version = HOOK_ARGS_MIN_CLAUDE
      const later = ['abcdef0123456789abcdef93', 'abcdef0123456789abcdef94']
      for (const id of later) await launchTab(m, id)
      for (const id of first) expect(onDisk(id), id).toEqual(helperForm(id))
      for (const id of later) expect(onDisk(id), id).toEqual(helperForm(id, HOOK_ARGS_MIN_CLAUDE))
      // One line, once, with the count of the launches before the version was read, and not repeated by the launch after it.
      expect(logs.filter((l) => l.includes('launches before the version'))).toEqual([BEFORE_LINE(3)])
      expect(logs.filter((l) => l === UNKNOWN_LINE)).toHaveLength(1)
      // Nothing about a path, a store or a session in it.
      expect(logs.filter((l) => l.includes('version of Claude Code')).every((l) => !/abcdef|\.json|store/.test(l))).toBe(true)
    })

    it('says the count in the number it has: one launch before the version was read was written, two or more were', async () => {
      let version: string | null = null
      const m = await startedWith(hooksManager({}, () => version), ON_AGENTS)
      await launchTab(m, 'abcdef0123456789abcdef97')
      version = HOOK_ARGS_MIN_CLAUDE
      await launchTab(m, 'abcdef0123456789abcdef98')
      expect(logs.filter((l) => l.includes('before the version of Claude Code was read'))).toEqual([BEFORE_LINE(1)])
      expect(BEFORE_LINE(1)).toMatch(/: 1 launch before .* was written /)
      expect(BEFORE_LINE(2)).toMatch(/: 2 launches before .* were written /)
    })

    it('says nothing about a count when the version was known from the first launch', async () => {
      const m = await startedWith(hooksManager({}, () => HOOK_ARGS_MIN_CLAUDE), ON_AGENTS)
      for (const id of ['abcdef0123456789abcdef95', 'abcdef0123456789abcdef96']) await launchTab(m, id)
      expect(logs.filter((l) => l.includes('launches'))).toEqual([])
    })

    it('with the version never read, gives the count at the tenth launch (not at each), so a run that never learns it says how far it reached', async () => {
      const m = await startedWith(hooksManager({}, () => null), ON_AGENTS)
      const ids = Array.from({ length: 10 }, (_, i) => `abcdef0123456789abcdef${(0xa0 + i).toString(16)}`)
      for (const id of ids.slice(0, 9)) await launchTab(m, id)
      expect(logs.filter((l) => l.includes('launches this run'))).toEqual([])
      await launchTab(m, ids[9])
      expect(logs.filter((l) => l.includes('launches this run'))).toEqual([COUNT_LINE(10)])
      expect(logs.filter((l) => l === UNKNOWN_LINE)).toHaveLength(1)
    })

    it('a manager given no version question counts nothing and says nothing about a count', async () => {
      const m = await startedWith(hooksManager(), ON_AGENTS)
      await launchTab(m, 'abcdef0123456789abcdef9a')
      expect(logs.filter((l) => l.includes('launches'))).toEqual([])
    })

    it('a manager given no version question writes the shell form and says nothing (the question is the app\'s)', async () => {
      const m = await startedWith(hooksManager(), ON_AGENTS)
      const id = 'abcdef0123456789abcdef8b'
      await launchTab(m, id)
      expect(onDisk(id)).toEqual(helperForm(id))
      expect(versionsGiven).toEqual([[id, null]])
      expect(logs.filter((l) => l.includes('version of Claude Code'))).toEqual([])
    })

    it('the program form for a launch the holder refuses: the gateway hooks are back byte for byte, the program form gone, and the second switch finds the file as the gateway left it', async () => {
      const m = await startedWith(hooksManager({}, () => HOOK_ARGS_MIN_CLAUDE), ON_AGENTS)
      setSessionHelper(m)
      const id = 'abcdef0123456789abcdef8c'
      let atUsual: string | null = null
      ptySpawn.mockImplementation(() => {
        atUsual = readFileSync(settingsOf(id), 'utf8')
        return fakeDirect()
      })
      helper.holdBusy = true
      const p = spawnAgentPty(claudeTab(id), CLAUDE_EXE, ['--settings', settingsOf(id)], agentOpts())
      const text = spawnedSettings(id)
      await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
      expect((p as HelperPty).throughHelper).toBe(false)
      expect(versionsGiven).toEqual([[id, HOOK_ARGS_MIN_CLAUDE]])
      expect(atUsual).toBe(text)
      expect(readFileSync(settingsOf(id), 'utf8')).toBe(text)
      expect(readFileSync(settingsOf(id), 'utf8')).not.toContain('"args"')
    })
  })

  // 2.1.3-beta.43 (ADR-061): the two tool events by http to the session's holder,
  // and each way back to the command form, with one line that says why.
  describe('the tool events by http to the holder\'s port', () => {
    const TOKEN = 'cd'.repeat(32)
    const asked: Array<[string, { cwd: string; env: Readonly<Record<string, string>>; version: string | null }]> = []
    let why: string | null = null
    beforeEach(() => {
      asked.length = 0
      why = null
      helper.holderCaps = ['core', 'local', 'hooks', 'mcp', 'hook-http']
    })

    function postManager(version = '2.1.278', switched?: () => 'not-written'): SessionHelperManager {
      return makeManager({
        log: (m) => logs.push(m),
        hooks: {
          claude: {
            taking: () => taking,
            claudeVersion: () => version,
            toolPostRefusal: async (id, launch) => { asked.push([id, launch]); return why },
            useHelperHooks: (id, target, onSwitched, v) => {
              targets.push([id, target])
              return switched ? switched() : switchHooksToHelper({ settingsPath: settingsOf(id), sessionId: id, target: onThisHost(target), onSwitched, claudeVersion: v })
            },
            event: (id, e) => { events.push([id, e as unknown as Record<string, unknown>]) },
            ended: (id) => { ended.push(id) },
          },
        },
      })
    }

    async function launchOne(m: SessionHelperManager, id: string, running = false): Promise<{ h: FakeHolder; hooks: Record<string, Array<{ hooks: Array<Record<string, unknown>> }>> }> {
      if (!running) {
        await startedWith(m, ON_AGENTS)
        setSessionHelper(m)
      }
      spawnAgentPty(claudeTab(id), CLAUDE_EXE, ['--settings', settingsOf(id)], agentOpts())
      spawnedSettings(id)
      const sid = heldAgentSessionId(id, 'claude')
      await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
      return { h: helper.holders.get(sid)!, hooks: JSON.parse(readFileSync(settingsOf(id), 'utf8')).hooks }
    }

    const toolLines = (): string[] => logs.filter((l) => l.includes('its tool events'))
    const commandOnly = (hooks: Record<string, unknown>): void => {
      for (const [kind, entries] of Object.entries(hooks)) expect(JSON.stringify(entries), kind).not.toContain('"type":"http"')
    }

    it('PreToolUse and PostToolUse are posted to the port its holder opened, the rest run the command, and one line says so', async () => {
      const id = 'abcdef0123456789abcdefd1'
      const { h, hooks } = await launchOne(postManager(), id)
      expect(h.listenAsked).toBe(1)
      expect(asked).toEqual([[id, { cwd: CWD, env: expect.objectContaining(AGENT_ENV), version: '2.1.278' }]])
      for (const kind of ['PreToolUse', 'PostToolUse']) {
        expect(hooks[kind], kind).toHaveLength(1)
        expect(hooks[kind][0].hooks, kind).toEqual([{ type: 'http', url: 'http://127.0.0.1:50123/event', headers: { 'X-CCC-Hook-Token': TOKEN }, timeout: 5 }])
      }
      expect(hooks.Stop[0].hooks[0]).toMatchObject({ type: 'command' })
      expect(toolLines()).toEqual([`[session-helper] ${id}: its tool events go to its holder by http, with no process started for them`])
      for (const l of logs) { expect(l).not.toContain(TOKEN); expect(l).not.toContain('50123') }
      // The order: the port is asked before the launch.
      const sent = h.conns.size ? [...h.conns].flatMap((c) => c.log.map((x) => ('t' in x ? x.t : ''))) : []
      expect(sent.indexOf('hook.listen')).toBeGreaterThanOrEqual(0)
      expect(sent.indexOf('hook.listen')).toBeLessThan(sent.indexOf('term.launch'))
    })

    const ways: Array<{ name: string; setup: () => void; line: string; asks: number; refusalAsked: boolean; id: string }> = [
      { id: 'abcdef0123456789abcdefd2', name: 'a holder that does not offer the port', setup: () => { helper.holderCaps = ['core', 'local', 'hooks', 'mcp'] }, line: 'its holder does not offer the tool events port', asks: 0, refusalAsked: false },
      { id: 'abcdef0123456789abcdefd3', name: 'a launch the package refuses (a setting the CLI reads, or its version)', setup: () => { why = 'a settings file it reads has the sandbox on' }, line: 'a settings file it reads has the sandbox on', asks: 0, refusalAsked: true },
      { id: 'abcdef0123456789abcdefd4', name: 'a port that could not be opened', setup: () => { helper.listenAnswer = { code: 'io', text: 'could not open a port on this computer' } }, line: 'its holder did not open the port (io)', asks: 1, refusalAsked: true },
      { id: 'abcdef0123456789abcdefd5', name: 'an answer that takes over 1 s', setup: () => { helper.listenAnswer = 'silent' }, line: 'its holder did not open the port (timeout)', asks: 1, refusalAsked: true },
    ]
    for (const w of ways) {
      it(`${w.name}: every hook is a command, one line says why, and the launch goes on`, async () => {
        w.setup()
        const { h, hooks } = await launchOne(postManager(), w.id)
        commandOnly(hooks)
        expect(hooks.PreToolUse[0].hooks[0]).toMatchObject({ type: 'command' })
        expect(h.listenAsked).toBe(w.asks)
        expect(asked.length > 0).toBe(w.refusalAsked)
        expect(toolLines()).toEqual([`[session-helper] ${w.id}: its tool events go by command, because ${w.line}`])
        expect(logs).toContain(`[session-helper] ${w.id}: its hook events go through its holder, PreToolUse included`)
      })
    }

    it('the gateway off: its hooks stay on the gateway as before, and no port is asked for', async () => {
      taking = false
      const id = 'abcdef0123456789abcdefd6'
      const { h } = await launchOne(postManager(), id)
      expect(h.listenAsked).toBe(0)
      expect(asked).toEqual([])
      expect(toolLines()).toEqual([])
      expect(logs.filter((l) => l.includes('its hooks stay on the hooks gateway'))).toHaveLength(1)
      expect(readFileSync(settingsOf(id), 'utf8')).toContain('/hook/')
    })

    it('a file that cannot be written: the hooks stay on the gateway, and neither the token nor the port is said or written', async () => {
      const id = 'abcdef0123456789abcdefd7'
      await launchOne(postManager('2.1.278', () => 'not-written'), id)
      expect(toolLines()).toEqual([])
      expect(logs.filter((l) => l.includes('its hooks stay on the hooks gateway'))).toHaveLength(1)
      expect(readFileSync(settingsOf(id), 'utf8')).not.toContain(TOKEN)
      for (const l of logs) expect(l).not.toContain(TOKEN)
    })

    it('a launch the holder refuses: the gateway hooks are back, with no token or port in the file', async () => {
      const id = 'abcdef0123456789abcdefd8'
      const m = await startedWith(postManager(), ON_AGENTS)
      setSessionHelper(m)
      ptySpawn.mockImplementation(() => fakeDirect())
      helper.holdBusy = true
      spawnAgentPty(claudeTab(id), CLAUDE_EXE, ['--settings', settingsOf(id)], agentOpts())
      const text = spawnedSettings(id)
      await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
      expect(readFileSync(settingsOf(id), 'utf8')).toBe(text)
      expect(logs.filter((l) => l.includes('are back on the hooks gateway'))).toHaveLength(1)
      for (const l of logs) expect(l).not.toContain(TOKEN)
    })

    // The look: a launch whose tool events never arrive by http.
    const LOOK = /turns ended with no tool event/
    async function turns(h: FakeHolder, n: number): Promise<void> {
      const before = events.length
      for (let i = 0; i < n; i++) {
        h.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit' })
        h.hookEvent('Stop', { hook_event_name: 'Stop' })
      }
      await until(() => events.length >= before + 2 * n, 'the turns')
    }

    it('five turns with no tool event: one line, and later launches of this run send theirs by command', async () => {
      const m = postManager()
      const first = await launchOne(m, 'abcdef0123456789abcdefda')
      await turns(first.h, 4)
      expect(logs.filter((l) => LOOK.test(l))).toEqual([])
      await turns(first.h, 3)
      expect(logs.filter((l) => LOOK.test(l))).toEqual(['[session-helper] abcdef0123456789abcdefda: 5 turns ended with no tool event from it by http, so sessions started later in this run of the app send theirs by command'])
      const id = 'abcdef0123456789abcdefdb'
      const next = await launchOne(m, id, true)
      commandOnly(next.hooks)
      expect(next.h.listenAsked).toBe(0)
      expect(toolLines()).toContain(`[session-helper] ${id}: its tool events go by command, because a session in this run of the app ended turns with no tool event by http`)
    })

    it('one tool event ends the look', async () => {
      const m = postManager()
      const first = await launchOne(m, 'abcdef0123456789abcdefdc')
      await turns(first.h, 4)
      first.h.hookEvent('PostToolUse', { hook_event_name: 'PostToolUse', tool_name: 'Bash' })
      await turns(first.h, 6)
      expect(logs.filter((l) => LOOK.test(l))).toEqual([])
      expect((await launchOne(m, 'abcdef0123456789abcdefdd', true)).h.listenAsked).toBe(1)
    })

    it('a session whose tool events go by command starts no look', async () => {
      why = 'a settings file it reads has the sandbox on'
      const m = postManager()
      const first = await launchOne(m, 'abcdef0123456789abcdefde')
      await turns(first.h, 6)
      expect(logs.filter((l) => LOOK.test(l))).toEqual([])
      why = null
      expect((await launchOne(m, 'abcdef0123456789abcdefdf', true)).h.listenAsked).toBe(1)
    })

    it('a take-over asks for no port and starts no look: it launched nothing', async () => {
      const id = 'abcdef0123456789abcdefe0'
      const m = await startedWith(postManager(), ON_AGENTS)
      setSessionHelper(m)
      const route = (m as unknown as { hookRoute: (ctx: object, sid: string, takenOver: boolean) => { opensPort?: true; prepare?: unknown; event: (e: object) => void } }).hookRoute(claudeTab(id), 'ag' + '0'.repeat(30), true)
      expect(route.opensPort).toBeUndefined()
      expect(route.prepare).toBeUndefined()
      // More turns than the look counts, none with a tool event.
      for (let seq = 1; seq <= 12; seq++) {
        const kind = seq % 2 ? 'UserPromptSubmit' : 'Stop'
        route.event({ t: 'event', seq, kind, payload: { hook_event_name: kind } })
      }
      expect(events.filter(([of]) => of === id)).toHaveLength(12)
      expect(logs.filter((l) => LOOK.test(l))).toEqual([])
      expect((await launchOne(m, 'abcdef0123456789abcdefe1', true)).h.listenAsked).toBe(1)
    })

    it('settings that turn every hook off stay as they are', async () => {
      const id = 'abcdef0123456789abcdefd9'
      await startedWith(postManager(), ON_AGENTS)
      const m = managers[managers.length - 1]
      setSessionHelper(m)
      spawnAgentPty(claudeTab(id), CLAUDE_EXE, ['--settings', settingsOf(id)], agentOpts())
      writeFileSync(settingsOf(id), JSON.stringify({ disableAllHooks: true, hooks: buildHooksBlock(id, PORT, SECRET) }))
      const sid = heldAgentSessionId(id, 'claude')
      await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
      expect(JSON.parse(readFileSync(settingsOf(id), 'utf8')).disableAllHooks).toBe(true)
    })
  })
})

// 2.1.3-beta.31 (plan section 3.4, fact F12): the hook feed's
// log. A gap in `seq` split into the app's own drops while the route was off,
// the holder's `lost`, and the rest; the three numbers at most once a minute.
describe('the hook feed log (HookFeedLog)', () => {
  const ev = (seq: number, extra: Record<string, number> = {}) => ({ seq, kind: 'Stop', payload: { hook_event_name: 'Stop' }, ...extra })

  it('splits a gap in seq into drops here, the holder\'s lost, and the rest', () => {
    const lines: string[] = []
    const f = new HookFeedLog('tab1', (l) => lines.push(l), () => 0)
    f.taken(ev(1), 0)
    expect(lines).toEqual([])
    f.dropped(2)
    f.dropped(3)
    f.taken(ev(8, { lost: 2 }), 1)
    expect(lines).toEqual(['[session-helper] tab1: 6 hook event(s) missing before Stop #8: 2 dropped here while its hook route was off, 2 lost by its holder, 2 not accounted for'])
    // Drops inside a gap already logged are not counted again.
    lines.length = 0
    f.taken(ev(10), 8)
    expect(lines).toEqual(['[session-helper] tab1: 1 hook event(s) missing before Stop #10: 0 dropped here while its hook route was off, 0 lost by its holder, 1 not accounted for'])
  })

  it("the holder's lost never counts more than the gap leaves", () => {
    const lines: string[] = []
    const f = new HookFeedLog('tab1', (l) => lines.push(l), () => 0)
    f.dropped(2)
    f.taken(ev(3, { lost: 9 }), 1)
    expect(lines).toEqual(['[session-helper] tab1: 1 hook event(s) missing before Stop #3: 1 dropped here while its hook route was off, 0 lost by its holder, 0 not accounted for'])
  })

  it('logs the largest spent and held and the refused count at most once a minute, and nothing for an older holder\'s events', () => {
    const lines: string[] = []
    let t = 0
    const f = new HookFeedLog('tab1', (l) => lines.push(l), () => t)
    f.taken(ev(1), 0)
    f.taken(ev(2), 1)
    expect(lines).toEqual([])
    f.taken(ev(3, { spent: 120, held: 4, refused: 1 }), 2)
    expect(lines).toEqual(['[session-helper] tab1: hook feed, largest spent 120 ms, largest held 4 ms, 1 refused by its holder, at its pipe\'s door or its port\'s'])
    t = 30_000
    f.taken(ev(4, { spent: 1900, held: 40, refused: 2 }), 3)
    f.taken(ev(5, { spent: 10, held: 1, refused: 0 }), 4)
    expect(lines).toHaveLength(1)
    t = 60_000
    f.taken(ev(6, { spent: 5 }), 5)
    expect(lines[1]).toBe('[session-helper] tab1: hook feed, largest spent 1900 ms, largest held 40 ms, 2 refused by its holder, at its pipe\'s door or its port\'s')
  })
})

// ── 2.1.3-beta.11, plan section B1: tool calls through the holder ────────────

describe('agent sessions: tool calls through the holder (2.1.3-beta.11, plan section B1)', () => {
  /** Each link the stand-in tool host was handed, with the id it came under. */
  const served: Array<{ id: string; link: HelperToolLink }> = []
  /** What reached the tool host from the CLI, by session id. */
  const received: Array<[string, unknown]> = []
  /** Each stream the tool host heard end, by session id. */
  const ended: string[] = []
  const logs: string[] = []
  /** Whether the tool host serves a stream (false: it refuses, as with no record). */
  let serving = true

  /** A stand-in tool host, as conductor-mcp-server.ts serveToolStream answers.
   *  From section B2 a stream is served only once the session's CLI was
   *  pointed at its holder: the stand-in switches each tab at once (the
   *  switch itself is the next describe block's). */
  const toolHost: HelperToolDeps = {
    serve: (id, link) => {
      served.push({ id, link })
      if (!serving) {
        link.close()
        return false
      }
      link.take((m) => { received.push([id, m]) }, () => { ended.push(id) })
      return true
    },
    serving: () => true,
    useRelayConfig: () => 'switched',
  }
  const codexToolHost: HelperToolDeps = {
    serve: toolHost.serve,
    serving: toolHost.serving,
    relayLaunch: (_id, launch) => ({ args: typeof launch.args === 'string' ? launch.args : [...launch.args] }),
  }
  function toolsManager(over: Partial<ConstructorParameters<typeof SessionHelperManager>[0]> = {}): SessionHelperManager {
    return makeManager({ log: (m) => logs.push(m), tools: { claude: toolHost, codex: codexToolHost }, ...over })
  }
  async function attachedTab(m: SessionHelperManager, tab: { sessionId: string; kind: 'claude' | 'codex' }): Promise<FakeHolder> {
    setSessionHelper(m)
    spawnAgentPty(tab, SHELL, [], agentOpts())
    const sid = heldAgentSessionId(tab.sessionId, tab.kind)
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    return helper.holders.get(sid)!
  }
  const CALL = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
  const toolError = (id: number, message: string) => ({ jsonrpc: '2.0', id, error: { code: -32603, message } })

  beforeEach(() => {
    served.length = 0
    received.length = 0
    ended.length = 0
    logs.length = 0
    serving = true
  })

  it("with the tool functions, a Claude Code tab's connection acks mcp, and an mcp.open reaches them under the tab's id; messages pass both ways; the stream's end and the connection's end each end it", async () => {
    const id = 'abcdef0123456789abcdef90'
    const h = await attachedTab(await startedWith(toolsManager(), ON_AGENTS), claudeTab(id))
    expect(h.attached!.ackedCaps).toEqual(['core', 'local', 'mcp'])
    const n = h.openToolStream()!
    await until(() => served.length === 1, 'the stream to reach the tool host')
    expect(served[0].id).toBe(id)
    h.relay(n, CALL)
    await until(() => received.length === 1, 'the call')
    expect(received).toEqual([[id, CALL]])
    const reply = { jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'vision_status' }] } }
    served[0].link.send(reply)
    await until(() => h.toolSent.length === 1, 'the answer')
    expect(h.toolSent).toEqual([{ stream: n, message: reply }])
    // The relay ends its stream: the tool host hears it.
    h.endToolStream(n)
    await until(() => ended.length === 1, 'the stream\'s end')
    // A second stream, then the connection drops: the holder ends the streams
    // with the attach, and the tool host hears that from the app.
    h.openToolStream()
    await until(() => served.length === 2, 'the second stream')
    expect(served[1].id).toBe(id)
    const first = h.attached!
    first.close()
    await until(() => ended.length === 2, 'the end with the connection')
    expect(ended).toEqual([id, id])
    // The connection that attaches again acks mcp too.
    await until(() => h.attaches === 2 && !!h.attached && h.attached !== first, 'the attach again')
    expect(h.attached!.ackedCaps).toEqual(['core', 'local', 'mcp'])
  })

  it("a Codex tab: its stream reaches the tool functions under its own tab id; with both the hook and the tool functions, a Claude Code tab acks hooks and mcp", async () => {
    const m = await startedWith(toolsManager({
      hooks: { claude: { taking: () => true, useHelperHooks: () => 'switched', event: () => {}, ended: () => {} } },
    }), ON_AGENTS)
    const codex = 'abcdef0123456789abcdef91'
    const hc = await attachedTab(m, codexTab(codex))
    expect(hc.attached!.ackedCaps).toEqual(['core', 'local', 'mcp'])
    hc.openToolStream()
    await until(() => served.length === 1, 'the Codex stream')
    expect(served.map((s) => s.id)).toEqual([codex])
    const claude = 'abcdef0123456789abcdef92'
    const h = await attachedTab(m, claudeTab(claude))
    expect(h.attached!.ackedCaps).toEqual(['core', 'local', 'hooks', 'mcp'])
  })

  it('never for a run of the app\'s own: its connections ack no mcp, and no stream of its holder reaches the tool functions', async () => {
    const m = await startedWith(toolsManager(), ON_AGENTS)
    setSessionHelper(m)
    const runId = 'insights-work'
    spawnRunPty({ runId, kind: 'claude' }, 'C:\\Users\\someone\\.local\\bin\\claude.exe', [], agentOpts())
    const sid = heldAgentSessionId(runId, 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'the run to attach')
    const h = helper.holders.get(sid)!
    expect(h.attached!.ackedCaps).toEqual(['core', 'local'])
    // A relay of it finds no connection that takes tool streams.
    expect(h.openToolStream()).toBeNull()
    await tick(20)
    expect(served).toEqual([])
  })

  it("tool functions for one provider only: the other provider's tab acks no mcp", async () => {
    const m = await startedWith(makeManager({ tools: { claude: toolHost } }), ON_AGENTS)
    const id = 'abcdef0123456789abcdef93'
    const h = await attachedTab(m, codexTab(id))
    expect(h.attached!.ackedCaps).toEqual(['core', 'local'])
    expect(h.openToolStream()).toBeNull()
  })

  it('a stream the tool host refuses ends on the app\'s side: each call on it is answered with an error there, nothing reaches the tool host, no mcp.close goes, and the terminal stays attached', async () => {
    serving = false
    const id = 'abcdef0123456789abcdef94'
    const h = await attachedTab(await startedWith(toolsManager(), ON_AGENTS), claudeTab(id))
    const attached = h.attached!
    const n = h.openToolStream()!
    await until(() => served.length === 1, 'the refused stream')
    h.relay(n, CALL)
    await until(() => h.toolSent.length === 1, 'the error answer')
    expect(h.toolSent).toEqual([{ stream: n, message: toolError(1, TOOL_STREAM_SENTENCES.ended) }])
    expect(received).toEqual([])
    expect(logs).toContain(`[session-helper] ${id}: a tool stream its holder opened was not served`)
    expect(h.requests.some((r) => r.t === 'mcp.close')).toBe(false)
    expect(h.attached).toBe(attached)
    expect(attached.closed).toBe(false)
  })

  it('an answer the holder would not read is not sent: its call is answered with an error, the tool host hears the stream end, and the terminal stays attached', async () => {
    const id = 'abcdef0123456789abcdef95'
    const h = await attachedTab(await startedWith(toolsManager(), ON_AGENTS), claudeTab(id))
    const attached = h.attached!
    const n = h.openToolStream()!
    await until(() => served.length === 1, 'the stream')
    served[0].link.send({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: `a ${String.fromCharCode(0xd800)} b` }] } })
    await until(() => h.toolSent.length === 1 && ended.length === 1, 'the error answer and the end')
    expect(h.toolSent).toEqual([{ stream: n, message: toolError(1, TOOL_STREAM_SENTENCES.notPassed) }])
    expect(ended).toEqual([id])
    expect(h.attached).toBe(attached)
    expect(attached.closed).toBe(false)
  })
})

// ── 2.1.3-beta.11, plan section B2: a held session's CLI pointed at the relay ─

describe('agent sessions: the CLI\'s tool server through the holder (2.1.3-beta.11, plan section B2)', () => {
  const PORT = 19334
  const SECRET = '6f1c3d2a-1b2c-4d3e-8f90-a1b2c3d4e5f6'
  const CODEX_EXE = 'C:\\Users\\someone\\bin\\codex.exe'
  /** A Codex launch as the builder makes it (spawn.ts), for the tab `id`. */
  const codexArgs = (id: string) => ['-m', 'gpt-5.5', '--sandbox', 'workspace-write', '-c', `mcp_servers.conductor.url=http://localhost:${PORT}/mcp?cccSessionId=${id}`, '-c', 'mcp_servers.conductor.enabled=true', '-c', 'mcp_servers.conductor.bearer_token_env_var=CONDUCTOR_MCP_TOKEN', '-c', 'mcp_servers.conductor.tool_timeout_sec=1000.0']
  const RELAY_ARGS = ['-m', 'gpt-5.5', '--sandbox', 'workspace-write', '-c', 'mcp_servers.conductor.command=the-relay', '-c', 'mcp_servers.conductor.args=[the-relay-args]', '-c', 'mcp_servers.conductor.tool_timeout_sec=1000.0']
  let filesDir: string
  const mcpOf = (id: string) => join(filesDir, `mcp-${id}.json`)
  const settingsOf = (id: string) => join(filesDir, `settings-${id}.json`)
  const logs: string[] = []
  const served: string[] = []
  /** Each Claude Code switch the manager asked for, with what the file held then and whether the holder had launched. */
  const configAsks: Array<{ id: string; relay: HeldToolRelay; launched: boolean }> = []
  /** Each Codex relay form the manager asked for. */
  const launchAsks: Array<{ id: string; launch: HeldToolLaunch; relay: HeldToolRelay }> = []
  let hostServing = true
  /** What the stand-in Codex package answers; a function throws. */
  let codexAnswer: HeldToolLaunchAnswer | (() => never) = { args: RELAY_ARGS }
  /** Tabs whose config write the stand-in fails. */
  const failWrite = new Set<string>()
  /** Make the tools' switch throw. */
  let configThrows = false

  const onThisHost = (t: HelperHookTarget): HelperHookTarget => (process.platform === 'win32' ? t : { ...t, launcher: 'sh' })
  /** The per-user copy the holders run from. */
  const helperCopy = () => join(root, readdirSync(root).find((n) => /^0\.1\.0-/.test(n))!, 'aicc-helper.exe')
  const relayFor = (id: string, kind: 'claude' | 'codex'): HeldToolRelay => ({ helperPath: helperCopy(), store: join(root, 'store'), sid: heldAgentSessionId(id, kind) })
  /** As the PTY manager writes it (writeLocalSessionMcpConfig), just after the spawn call. */
  function spawnedMcp(id: string): string {
    const text = JSON.stringify({ mcpServers: { conductor: { type: 'sse', url: `http://localhost:${PORT}/sse?cccSessionId=${id}&token=tok-${id}` } } }, null, 2)
    writeFileSync(mcpOf(id), text)
    return text
  }
  const relayEntry = (id: string) => ({ type: 'stdio', command: helperCopy(), args: ['mcp', '--store', join(root, 'store'), '--session', heldAgentSessionId(id, 'claude')] })
  const toolLines = (id: string) => logs.filter((l) => l.startsWith(`[session-helper] ${id}: its Conductor tools`))

  const host: Pick<HelperToolDeps, 'serve' | 'serving'> = {
    serve: (id, link) => {
      served.push(id)
      link.take(() => {}, () => {})
      return true
    },
    serving: () => hostServing,
  }
  /** As app-wiring.ts gives them: Claude Code's switch is its config file, Codex's its launch. */
  const claudeTools: HelperToolDeps = {
    ...host,
    useRelayConfig: (id, relay, onSwitched) => {
      configAsks.push({ id, relay, launched: !!helper.holders.get(relay.sid)?.launch })
      if (configThrows) throw new Error('the stand-in tools switch threw')
      if (failWrite.has(id)) return 'not-written'
      return switchMcpConfigToHelper({ configPath: mcpOf(id), sessionId: id, relay, onSwitched })
    },
  }
  const codexTools: HelperToolDeps = {
    ...host,
    relayLaunch: (id, launch, relay) => {
      launchAsks.push({ id, launch, relay })
      return typeof codexAnswer === 'function' ? codexAnswer() : codexAnswer
    },
  }
  function relayManager(over: Partial<ConstructorParameters<typeof SessionHelperManager>[0]> = {}): SessionHelperManager {
    return makeManager({ log: (m) => logs.push(m), tools: { claude: claudeTools, codex: codexTools }, ...over })
  }

  beforeEach(() => {
    filesDir = join(dir, 'claude')
    mkdirSync(filesDir, { recursive: true })
    logs.length = 0
    served.length = 0
    configAsks.length = 0
    launchAsks.length = 0
    hostServing = true
    codexAnswer = { args: RELAY_ARGS }
    failWrite.clear()
    configThrows = false
  })

  it('Claude Code: the MCP config file is switched to the relay just before the holder launches the session (2.1.3-beta.34), so before the launch line reaches it; streams are served then', async () => {
    const m = await startedWith(relayManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdefa0'
    let atFirstByte: string | null = null
    helper.onTyped = () => { if (atFirstByte === null) atFirstByte = readFileSync(mcpOf(id), 'utf8') }
    // pty-manager.ts: spawnAgentPty, then writeLocalSessionMcpConfig, no await between.
    const p = spawnAgentPty(claudeTab(id), SHELL, [], agentOpts())
    spawnedMcp(id)
    p.write('claude --mcp-config x\r')
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => Buffer.concat(helper.holders.get(sid)?.input ?? []).toString() === 'claude --mcp-config x\r', 'the launch line')
    expect(atFirstByte).not.toBeNull()
    expect(JSON.parse(atFirstByte!)).toEqual({ mcpServers: { conductor: relayEntry(id) } })
    // Asked before the holder had launched anything.
    expect(configAsks).toEqual([{ id, relay: relayFor(id, 'claude'), launched: false }])
    expect(toolLines(id)).toEqual([`[session-helper] ${id}: its Conductor tools go through its holder`])
    const h = helper.holders.get(sid)!
    expect(h.attached!.ackedCaps).toEqual(['core', 'local', 'mcp'])
    h.openToolStream()
    await until(() => served.length === 1, 'the stream to be served')
    expect(served).toEqual([id])
  })

  /** A native claude.exe by its full path: a direct start launches it with no shell and no typed line. */
  const CLAUDE_EXE = 'C:\\Users\\someone\\.local\\bin\\claude.exe'

  it('2.1.3-beta.34, a direct start (#556): the CLI the holder starts reads its MCP config at once, before the holder answers, and finds the relay; its stream is served', async () => {
    const m = await startedWith(relayManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdefa9'
    // The instrumented CLI: it reads its --mcp-config file the moment its
    // holder starts it, before the holder's answer reaches the app.
    let atStart: string | null = null
    helper.onLaunch = () => { atStart = readFileSync(mcpOf(id), 'utf8') }
    spawnAgentPty(claudeTab(id), CLAUDE_EXE, ['--mcp-config', mcpOf(id)], agentOpts())
    spawnedMcp(id)
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    const h = helper.holders.get(sid)!
    expect(h.launch!.argv).toEqual([CLAUDE_EXE, '--mcp-config', mcpOf(id)])
    expect(atStart).not.toBeNull()
    expect(JSON.parse(atStart!)).toEqual({ mcpServers: { conductor: relayEntry(id) } })
    expect(toolLines(id)).toEqual([`[session-helper] ${id}: its Conductor tools go through its holder`])
    h.openToolStream()
    await until(() => served.length === 1, 'the stream to be served')
    expect(served).toEqual([id])
  })

  it('2.1.3-beta.34: a direct start whose launch the holder refuses after the switch: the loopback entry is back before the usual start reads the file, and no stream is served', async () => {
    const m = await startedWith(relayManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdefaa'
    let atUsual: string | null = null
    ptySpawn.mockImplementation(() => {
      atUsual = readFileSync(mcpOf(id), 'utf8')
      return fakeDirect()
    })
    // The holder refuses the launch (it has launched already): the usual way.
    helper.holdBusy = true
    const p = spawnAgentPty(claudeTab(id), CLAUDE_EXE, ['--mcp-config', mcpOf(id)], agentOpts())
    const text = spawnedMcp(id)
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect((p as HelperPty).throughHelper).toBe(false)
    expect(configAsks.map((a) => a.id)).toEqual([id])
    expect(atUsual).not.toBeNull()
    expect(JSON.parse(atUsual!)).toEqual(JSON.parse(text))
    expect(toolLines(id)).toEqual([`[session-helper] ${id}: its Conductor tools are back on the loopback route, because its holder did not take its launch`])
    expect(served).toEqual([])
  })

  it('Claude Code: a holder without mcp, a tool host that is not serving, or a failed write leaves the file on the loopback route, with one log line each, and serves no stream', async () => {
    const m = await startedWith(relayManager(), ON_AGENTS)
    setSessionHelper(m)
    const cases: Array<{ id: string; why: string; setup: () => void; asked: boolean }> = [
      { id: 'abcdef0123456789abcdefa1', why: 'its holder does not offer tool streams', setup: () => { helper.holderCaps = ['core', 'local', 'hooks'] }, asked: false },
      { id: 'abcdef0123456789abcdefa2', why: 'the tool host is not serving', setup: () => { hostServing = false }, asked: false },
      { id: 'abcdef0123456789abcdefa3', why: 'its MCP config file could not be written', setup: () => { failWrite.add('abcdef0123456789abcdefa3') }, asked: true },
    ]
    for (const c of cases) {
      helper.holderCaps = ['core', 'local', 'hooks', 'mcp']
      hostServing = true
      c.setup()
      const text = spawnedMcp(c.id)
      spawnAgentPty(claudeTab(c.id), SHELL, [], agentOpts()).write('claude\r')
      const sid = heldAgentSessionId(c.id, 'claude')
      await until(() => helper.holders.get(sid)?.input.length === 1, `the launch line of ${c.id}`)
      expect(readFileSync(mcpOf(c.id), 'utf8'), c.why).toBe(text)
      expect(toolLines(c.id), c.why).toEqual([`[session-helper] ${c.id}: its Conductor tools stay on the loopback route, because ${c.why}`])
      expect(configAsks.some((a) => a.id === c.id), c.why).toBe(c.asked)
      // A stream its holder opens anyway is not served.
      if (helper.holders.get(sid)!.openToolStream() !== null) {
        await until(() => logs.includes(`[session-helper] ${c.id}: a tool stream its holder opened was not served, because its CLI was not pointed at its holder`), 'the refusal')
      }
    }
    // A file with no conductor entry (the tools off): the writer's own answer.
    helper.holderCaps = ['core', 'local', 'hooks', 'mcp']
    hostServing = true
    const off = 'abcdef0123456789abcdefa4'
    writeFileSync(mcpOf(off), JSON.stringify({ mcpServers: {} }, null, 2))
    spawnAgentPty(claudeTab(off), SHELL, [], agentOpts()).write('claude\r')
    await until(() => helper.holders.get(heldAgentSessionId(off, 'claude'))?.input.length === 1, 'the launch line')
    expect(readFileSync(mcpOf(off), 'utf8')).toBe(JSON.stringify({ mcpServers: {} }, null, 2))
    expect(toolLines(off)).toEqual([`[session-helper] ${off}: its Conductor tools stay on the loopback route, because its MCP config file holds no conductor entry of the app's (the built-in tools are off, the tool host was not started when it started, or the file was not written)`])
    expect(served).toEqual([])
  })

  it('Claude Code: the hooks\' switch is made when the tools\' switch fails or throws, and the tools\' when the hooks\' fails or throws; each throw has its own log line, naming the session', async () => {
    const hookResults: string[] = []
    /** Tabs whose hooks' switch the stand-in throws on. */
    const hooksThrow = new Set<string>()
    const m = await startedWith(relayManager({
      hooks: {
        claude: {
          taking: () => true,
          useHelperHooks: (id, target) => {
            if (hooksThrow.has(id)) throw new Error('the stand-in hooks switch threw')
            const r = switchHooksToHelper({ settingsPath: settingsOf(id), sessionId: id, target: onThisHost(target) })
            hookResults.push(`${id} ${r}`)
            return r
          },
          event: () => {},
          ended: () => {},
        },
      },
    }), ON_AGENTS)
    setSessionHelper(m)
    const run = async (id: string, gatewayHooks: boolean): Promise<void> => {
      writeFileSync(settingsOf(id), JSON.stringify(gatewayHooks ? { hooks: buildHooksBlock(id, PORT, SECRET) } : {}, null, 2))
      spawnedMcp(id)
      spawnAgentPty(claudeTab(id), SHELL, [], agentOpts()).write('claude\r')
      await until(() => helper.holders.get(heldAgentSessionId(id, 'claude'))?.input.length === 1, `the launch line of ${id}`)
    }
    // The tools' switch fails, then throws: the hooks' is made all the same.
    const failed = 'abcdef0123456789abcdefb0'
    failWrite.add(failed)
    await run(failed, true)
    configThrows = true
    const threw = 'abcdef0123456789abcdefb1'
    await run(threw, true)
    configThrows = false
    expect(hookResults).toEqual([`${failed} switched`, `${threw} switched`])
    for (const id of [failed, threw]) expect(JSON.parse(readFileSync(settingsOf(id), 'utf8')).hooks.Stop[0].hooks[0].type).toBe('command')
    // The tools' throw is the tools' own line, as a failed write is.
    expect(toolLines(threw)).toEqual([`[session-helper] ${threw}: its Conductor tools stay on the loopback route, because its MCP config file could not be switched`])
    // The hooks' switch finds no gateway hooks: the tools' is made all the same.
    const noHooks = 'abcdef0123456789abcdefb2'
    await run(noHooks, false)
    expect(hookResults[2]).toBe(`${noHooks} no-gateway-hooks`)
    expect(JSON.parse(readFileSync(mcpOf(noHooks), 'utf8'))).toEqual({ mcpServers: { conductor: relayEntry(noHooks) } })
    // The hooks' switch throws: the tools' is made all the same, and the throw
    // is logged once, with the holder's id (helper-pty), as before section B2.
    const hooksThrew = 'abcdef0123456789abcdefb3'
    hooksThrow.add(hooksThrew)
    await run(hooksThrew, true)
    expect(JSON.parse(readFileSync(mcpOf(hooksThrew), 'utf8'))).toEqual({ mcpServers: { conductor: relayEntry(hooksThrew) } })
    expect(toolLines(hooksThrew)).toEqual([`[session-helper] ${hooksThrew}: its Conductor tools go through its holder`])
    // 2.1.3-beta.34: the switches are made just before the launch now.
    expect(logs.filter((l) => l.includes('after the launch'))).toEqual([])
    expect(logs.filter((l) => l.includes('before the launch'))).toEqual([`[session-helper] ${heldAgentSessionId(hooksThrew, 'claude')}: before the launch: the stand-in hooks switch threw`])
  })

  it('Codex: the launch its holder runs starts the relay as its tool server; the spawn\'s own arguments are untouched; streams are served then', async () => {
    const m = await startedWith(relayManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdefc0'
    const args = codexArgs(id)
    const before = [...args]
    const o = agentOpts()
    spawnAgentPty(codexTab(id), CODEX_EXE, args, o)
    const sid = heldAgentSessionId(id, 'codex')
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    const h = helper.holders.get(sid)!
    expect(h.launch!.argv).toEqual([CODEX_EXE, ...RELAY_ARGS])
    expect(h.launch!.line).toBeUndefined()
    expect(h.launch!.env).toEqual(AGENT_ENV)
    expect(h.launch!.cwd).toBe(CWD)
    expect(launchAsks).toEqual([{ id, launch: { file: CODEX_EXE, args: before, env: AGENT_ENV }, relay: relayFor(id, 'codex') }])
    expect(args).toEqual(before)
    expect(ptySpawn).not.toHaveBeenCalled()
    expect(toolLines(id)).toEqual([`[session-helper] ${id}: its Conductor tools go through its holder`])
    h.openToolStream()
    await until(() => served.length === 1, 'the stream to be served')
    expect(served).toEqual([id])
    expect(configAsks).toEqual([])
  })

  it('Codex: the fall-back to the usual start uses the spawn\'s own arguments, never the relay form', async () => {
    const m = await startedWith(relayManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdefc2'
    const args = codexArgs(id)
    const before = [...args]
    // The holder refuses the launch (it has launched already): the usual way.
    helper.holdBusy = true
    const o = agentOpts()
    const p = spawnAgentPty(codexTab(id), CODEX_EXE, args, o)
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect((p as HelperPty).throughHelper).toBe(false)
    // The relay form was made for the holder's launch, and only for it.
    expect(launchAsks.length).toBe(1)
    expect(ptySpawn.mock.calls[0][0]).toBe(CODEX_EXE)
    expect(ptySpawn.mock.calls[0][1]).toEqual(before)
    expect(ptySpawn.mock.calls[0][2]).toBe(o)
    // The holder never took the relay form, so no line says the tools go through it.
    expect(toolLines(id)).toEqual([])
  })

  it('Codex: a relay form that throws before the launch sends the spawn\'s own launch, argument list or cmd.exe line, with one log line naming the session', async () => {
    // The tool host's check throws inside the driver's launchArgs: helper-pty's own catch.
    const m = await startedWith(relayManager({ tools: { codex: { ...codexTools, serving: () => { throw new Error('the stand-in tool host threw') } } } }), ON_AGENTS)
    setSessionHelper(m)
    const listId = 'abcdef0123456789abcdefc4'
    const lineId = 'abcdef0123456789abcdefc5'
    spawnAgentPty(codexTab(listId), CODEX_EXE, codexArgs(listId), agentOpts())
    spawnAgentPty(codexTab(lineId), CMD, NPM_LINE, agentOpts())
    for (const id of [listId, lineId]) await until(() => !!helper.holders.get(heldAgentSessionId(id, 'codex'))?.attached, `the session ${id} to attach`)
    const list = helper.holders.get(heldAgentSessionId(listId, 'codex'))!.launch!
    expect(list.argv).toEqual([CODEX_EXE, ...codexArgs(listId)])
    expect(list.line).toBeUndefined()
    const line = helper.holders.get(heldAgentSessionId(lineId, 'codex'))!.launch!
    expect(line.argv).toEqual([CMD])
    expect(line.line).toBe(nodePtyCommandLine(CMD, NPM_LINE))
    expect(logs.filter((l) => l.includes('before the launch')).sort()).toEqual([listId, lineId].map((id) => `[session-helper] ${heldAgentSessionId(id, 'codex')}: before the launch: the stand-in tool host threw`).sort())
    expect(launchAsks).toEqual([])
    expect(ptySpawn).not.toHaveBeenCalled()
    for (const id of [listId, lineId]) expect(toolLines(id)).toEqual([])
  })

  it('Codex: a holder without mcp, a tool host that is not serving, a refused or failed relay form, or one the helper would refuse sends the spawn\'s own launch, with one log line each', async () => {
    const m = await startedWith(relayManager(), ON_AGENTS)
    setSessionHelper(m)
    const many = Array.from({ length: 300 }, (_, i) => `-x${i}`)
    const cases: Array<{ id: string; why: string; setup: () => void; asked: boolean }> = [
      { id: 'abcdef0123456789abcdefd1', why: 'its holder does not offer tool streams', setup: () => { helper.holderCaps = ['core', 'local', 'hooks'] }, asked: false },
      { id: 'abcdef0123456789abcdefd2', why: 'the tool host is not serving', setup: () => { hostServing = false }, asked: false },
      { id: 'abcdef0123456789abcdefd3', why: 'its launch is one command line through cmd.exe, or hands its arguments to one (a launcher the app does not read as npm\'s or pnpm\'s), and the relay\'s arguments are not put on such a line', setup: () => { codexAnswer = { refused: 'cmd-line' } }, asked: true },
      { id: 'abcdef0123456789abcdefd4', why: 'its launch names no conductor tool server of the app\'s (the built-in tools are off, or the tool host was not started when it was built)', setup: () => { codexAnswer = { refused: 'no-tools' } }, asked: true },
      { id: 'abcdef0123456789abcdefd5', why: 'the helper\'s path or its store\'s path cannot be given on its launch exactly', setup: () => { codexAnswer = { refused: 'unsafe-path' } }, asked: true },
      { id: 'abcdef0123456789abcdefd6', why: 'its launch\'s relay form could not be made', setup: () => { codexAnswer = () => { throw new Error('C:\\a\\path\\that\\stays\\out\\of\\the\\log') } }, asked: true },
      { id: 'abcdef0123456789abcdefd7', why: 'the helper would refuse its relay form (more than 256 arguments)', setup: () => { codexAnswer = { args: many } }, asked: true },
    ]
    for (const c of cases) {
      helper.holderCaps = ['core', 'local', 'hooks', 'mcp']
      hostServing = true
      codexAnswer = { args: RELAY_ARGS }
      c.setup()
      const args = codexArgs(c.id)
      spawnAgentPty(codexTab(c.id), CODEX_EXE, args, agentOpts())
      const sid = heldAgentSessionId(c.id, 'codex')
      await until(() => !!helper.holders.get(sid)?.attached, `the session ${c.id} to attach`)
      const h = helper.holders.get(sid)!
      expect(h.launch!.argv, c.why).toEqual([CODEX_EXE, ...codexArgs(c.id)])
      expect(toolLines(c.id), c.why).toEqual([`[session-helper] ${c.id}: its Conductor tools stay on the loopback route, because ${c.why}`])
      expect(launchAsks.some((a) => a.id === c.id), c.why).toBe(c.asked)
      if (h.openToolStream() !== null) {
        await until(() => logs.includes(`[session-helper] ${c.id}: a tool stream its holder opened was not served, because its CLI was not pointed at its holder`), 'the refusal')
      }
    }
    expect(served).toEqual([])
    // No log line names the helper's path, its store, or what a failure said.
    expect(logs.filter((l) => l.includes(helperCopy()) || l.includes(join(root, 'store')) || l.includes('stays\\out'))).toEqual([])
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a provider given both switches is switched once, by its launch: its config file is not asked', async () => {
    const m = await startedWith(relayManager({ tools: { codex: { ...codexTools, useRelayConfig: claudeTools.useRelayConfig } } }), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdefc3'
    const text = spawnedMcp(id)
    spawnAgentPty(codexTab(id), CODEX_EXE, codexArgs(id), agentOpts())
    await until(() => !!helper.holders.get(heldAgentSessionId(id, 'codex'))?.attached, 'the session to attach')
    expect(launchAsks.map((a) => a.id)).toEqual([id])
    expect(configAsks).toEqual([])
    expect(readFileSync(mcpOf(id), 'utf8')).toBe(text)
    expect(toolLines(id)).toEqual([`[session-helper] ${id}: its Conductor tools go through its holder`])
  })

  it('with the agent sessions\' switch off, or for a run of the app\'s own, nothing is asked and nothing changes', async () => {
    const m = await startedWith(relayManager(), { atStartup: true, plain: true, agents: false })
    setSessionHelper(m)
    const claude = 'abcdef0123456789abcdefe0'
    const text = spawnedMcp(claude)
    spawnAgentPty(claudeTab(claude), SHELL, [], agentOpts())
    const codex = 'abcdef0123456789abcdefe1'
    const args = codexArgs(codex)
    spawnAgentPty(codexTab(codex), CODEX_EXE, args, agentOpts())
    await tick(30)
    expect(ptySpawn.mock.calls.map((c) => [c[0], c[1]])).toEqual([[SHELL, []], [CODEX_EXE, codexArgs(codex)]])
    expect(readFileSync(mcpOf(claude), 'utf8')).toBe(text)
    // A run of the app's own, with the switch on: no route at all.
    m.setRouting({ plain: true, agents: true })
    const runId = 'insights-work'
    spawnRunPty({ runId, kind: 'codex' }, CODEX_EXE, codexArgs(runId), agentOpts())
    const sid = heldAgentSessionId(runId, 'codex')
    await until(() => !!helper.holders.get(sid)?.attached, 'the run to attach')
    expect(helper.holders.get(sid)!.launch!.argv).toEqual([CODEX_EXE, ...codexArgs(runId)])
    expect(configAsks).toEqual([])
    expect(launchAsks).toEqual([])
    expect(logs.filter((l) => l.includes('Conductor tools'))).toEqual([])
  })
})

// ── 2.1.3-beta.12, plan section B2: the tools through a dropped link ────────

describe('agent sessions: a held session keeps its tools when its link to its holder drops and comes back (2.1.3-beta.12, plan section B2)', () => {
  // The fake holder keeps a stream whose relay acked `away` when the attached
  // connection lets go, and gives it back to the connection that attaches
  // again, as plan section B1's holder does (session-helper-fake-holder.ts).
  // Not checked here: the relay's hold, its bounds, its fixed answer and the
  // notifications it drops while away (B1's Rust tests); a stream given back
  // to a new run of the app (an agent session is not shown again after a
  // restart).
  /** Each link the stand-in tool host was handed, with the id it came under. */
  const served: Array<{ id: string; link: HelperToolLink }> = []
  /** What reached the tool host from the CLI: the id and the link it came under. */
  const received: Array<{ id: string; link: HelperToolLink; message: unknown }> = []
  /** Each stream the tool host heard end, by session id. */
  const ended: string[] = []
  const logs: string[] = []
  /** Claude Code tabs whose MCP config the stand-in switches to the relay. */
  const switching = new Set<string>()
  /** Tabs the tool host has no record of now: released, as when the tab closed. */
  const released = new Set<string>()

  /** As conductor-mcp-server.ts serveToolStream answers: with no record, the
   *  stream is refused and its link closed. */
  const host: Pick<HelperToolDeps, 'serve' | 'serving'> = {
    serve: (id, link) => {
      served.push({ id, link })
      if (released.has(id)) {
        link.close()
        return false
      }
      link.take((message) => { received.push({ id, link, message }) }, () => { ended.push(id) })
      return true
    },
    serving: () => true,
  }
  const claudeTools: HelperToolDeps = { ...host, useRelayConfig: (id) => (switching.has(id) ? 'switched' : 'no-conductor') }
  const codexTools: HelperToolDeps = { ...host, relayLaunch: (_id, launch) => ({ args: typeof launch.args === 'string' ? launch.args : [...launch.args] }) }
  async function toolsManager(): Promise<SessionHelperManager> {
    const m = await startedWith(makeManager({ log: (l) => logs.push(l), tools: { claude: claudeTools, codex: codexTools } }), ON_AGENTS)
    setSessionHelper(m)
    return m
  }
  /** The tab's holder, once its terminal (`p`) has attached. */
  async function attachedTab(tab: { sessionId: string; kind: 'claude' | 'codex' }): Promise<{ h: FakeHolder; p: IPty }> {
    const p = spawnAgentPty(tab, SHELL, [], agentOpts())
    const sid = heldAgentSessionId(tab.sessionId, tab.kind)
    await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
    return { h: helper.holders.get(sid)!, p }
  }
  const call = (id: number) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'vision_status', arguments: {} } })
  const answer = (id: number) => ({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `answer ${id}` }] } })
  const toolError = (id: number, message: string) => ({ jsonrpc: '2.0', id, error: { code: -32603, message } })
  const givenBackLine = (id: string) => `[session-helper] ${id}: a tool stream is served on the connection that attached again (one its holder kept while the link was down, or a new one)`
  const notSwitchedLine = (id: string) => `[session-helper] ${id}: a tool stream its holder opened was not served, because its CLI was not pointed at its holder`
  const answersOn = (h: FakeHolder, n: number) => h.toolSent.filter((s) => s.stream === n).map((s) => (s.message as { id: number }).id)

  beforeEach(() => {
    served.length = 0
    received.length = 0
    ended.length = 0
    logs.length = 0
    switching.clear()
    released.clear()
  })

  it("a Claude Code tab and a Codex tab: the link drops with a stream open; the attach again acks mcp, is given the stream back, and it is served under the same tab's id, whatever its first call names; a call its relay held meanwhile is answered once, and one that was with the app when the link dropped is never answered on it", async () => {
    await toolsManager()
    const claude = 'abcdef0123456789abcdef60'
    const codex = 'abcdef0123456789abcdef61'
    switching.add(claude)
    for (const tab of [claudeTab(claude), codexTab(codex)]) {
      const id = tab.sessionId
      const of = <T extends { id: string }>(list: T[]): T[] => list.filter((s) => s.id === id)
      const base = served.length
      const { h } = await attachedTab(tab)
      const n = h.openToolStream({ away: true })!
      await until(() => served.length === base + 1, `the stream of ${id}`)
      const before = served[base]
      expect(before.id, id).toBe(id)
      h.relay(n, call(1))
      await until(() => of(received).length === 1, 'the first call')
      before.link.send(answer(1))
      await until(() => answersOn(h, n).length === 1, 'its answer')
      // A second call is with the app when the holder closes the connection,
      // which fell behind its output.
      h.relay(n, call(2))
      await until(() => of(received).length === 2, 'the second call')
      const first = h.attached!
      h.fallBehind()
      // While the link is down its relay holds a call, whose arguments name another tab.
      const held = { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'open_in_app_browser', arguments: { url: 'https://example.com/', sessionId: 'abcdef0123456789abcdef6f' } } }
      h.relay(n, held)
      expect(h.keptStreams.get(n), id).toEqual([held])
      await until(() => served.length === base + 2, `the stream of ${id} given back`)
      const after = served[base + 1]
      expect(h.attached, id).not.toBe(first)
      expect(h.attached!.ackedCaps, id).toContain('mcp')
      expect(after.id, id).toBe(id)
      expect(ended.filter((e) => e === id), id).toEqual([id])
      expect(h.relayTold, id).toEqual([{ stream: n, t: 'mcp.away' }, { stream: n, t: 'mcp.back' }])
      // The held call reaches the tool host once, on the link given back.
      await until(() => of(received).length === 3, 'the held call')
      expect(of(received).map((r) => [r.link === after.link, r.message]), id).toEqual([[false, call(1)], [false, call(2)], [true, held]])
      after.link.send(answer(3))
      // The answer to the call that was with the app when the link dropped
      // goes nowhere: the link it came on ended with that connection.
      before.link.send(answer(2))
      await until(() => answersOn(h, n).length === 2, 'the held call\'s answer')
      await tick(30)
      expect(answersOn(h, n), id).toEqual([1, 3])
      expect(logs.filter((l) => l === givenBackLine(id)), id).toEqual([givenBackLine(id)])
    }
  })

  it('a session that was not switched: a stream its holder gives back is not served either', async () => {
    await toolsManager()
    const id = 'abcdef0123456789abcdef62'
    const { h } = await attachedTab(claudeTab(id))
    // A relay its CLI was not pointed at, started all the same.
    const n = h.openToolStream({ away: true })!
    await until(() => logs.includes(notSwitchedLine(id)), 'the refusal')
    const first = h.attached!
    h.fallBehind()
    h.relay(n, call(5))
    await until(() => logs.filter((l) => l === notSwitchedLine(id)).length === 2, 'the stream given back to be refused')
    expect(h.attached).not.toBe(first)
    // Its held call is answered with an error on the app's side; nothing reaches the tool host.
    await until(() => h.toolSent.length === 1, 'the error answer')
    expect(h.toolSent).toEqual([{ stream: n, message: toolError(5, TOOL_STREAM_SENTENCES.ended) }])
    expect(served).toEqual([])
    expect(logs).not.toContain(givenBackLine(id))
  })

  it('a tab closed meanwhile (its record released): the stream given back is refused as a new one is; its held call is answered with an error, and nothing reaches the tool host; when the tab ends, its stream ends and nothing is kept', async () => {
    await toolsManager()
    const id = 'abcdef0123456789abcdef63'
    switching.add(id)
    const { h, p } = await attachedTab(claudeTab(id))
    const n = h.openToolStream({ away: true })!
    await until(() => served.length === 1, 'the stream')
    released.add(id)
    h.fallBehind()
    h.relay(n, call(4))
    await until(() => served.length === 2, 'the stream given back')
    expect(served[1].id).toBe(id)
    await until(() => h.toolSent.length === 1, 'the error answer')
    expect(h.toolSent).toEqual([{ stream: n, message: toolError(4, TOOL_STREAM_SENTENCES.ended) }])
    expect(received).toEqual([])
    expect(logs).toContain(`[session-helper] ${id}: a tool stream its holder opened was not served`)
    expect(logs).not.toContain(givenBackLine(id))
    // The tab ends: the holder ends its session, and a session that ended
    // keeps nothing, so its relay is told mcp.close, not mcp.away.
    p.kill()
    await until(() => h.ended && !h.attached, 'the tab to end')
    expect(h.relayTold).toEqual([{ stream: n, t: 'mcp.away' }, { stream: n, t: 'mcp.back' }, { stream: n, t: 'mcp.close' }])
    expect(h.keptStreams.size).toBe(0)
  })

  it('two streams through one dropped link, one of them opened by its relay while the link was down: each is given back and served under the tab\'s id on a link of its own, with one log line each; a stream opened new on the connection that attached again has its line too', async () => {
    await toolsManager()
    const id = 'abcdef0123456789abcdef64'
    switching.add(id)
    const { h } = await attachedTab(claudeTab(id))
    const a = h.openToolStream({ away: true })!
    await until(() => served.length === 1, 'the first stream')
    const first = h.attached!
    h.fallBehind()
    // A relay that starts while the link is down: its stream is kept too.
    const b = h.openToolStream({ away: true })!
    expect([...h.keptStreams.keys()]).toEqual([a, b])
    expect(h.relayTold).toEqual([{ stream: a, t: 'mcp.away' }, { stream: b, t: 'mcp.away' }])
    await until(() => served.length === 3, 'both streams given back')
    expect(h.attached).not.toBe(first)
    expect(served.map((s) => s.id)).toEqual([id, id, id])
    expect(logs.filter((l) => l === givenBackLine(id))).toHaveLength(2)
    // One call on each reaches the tool host once, on that stream's own new link.
    h.relay(a, call(6))
    h.relay(b, call(7))
    await until(() => received.length === 2, 'the two calls')
    await tick(30)
    expect(received.map((r) => [served.findIndex((s) => s.link === r.link), r.message])).toEqual([[1, call(6)], [2, call(7)]])
    // A stream its holder opens new on that connection has its line as well.
    h.openToolStream()
    await until(() => served.length === 4, 'the new stream')
    expect(served[3].id).toBe(id)
    expect(logs.filter((l) => l === givenBackLine(id))).toHaveLength(3)
  })

  it('while the link is down one relay ends its kept stream, then the program exits: the attach again is given nothing back, and the other kept stream\'s relay is told mcp.close', async () => {
    await toolsManager()
    const id = 'abcdef0123456789abcdef65'
    switching.add(id)
    const { h, p } = await attachedTab(claudeTab(id))
    const exits: number[] = []
    p.onExit((e) => exits.push(e.exitCode))
    const a = h.openToolStream({ away: true })!
    const b = h.openToolStream({ away: true })!
    await until(() => served.length === 2, 'the two streams')
    h.fallBehind()
    // One relay ends its kept stream (its CLI closed it): it is kept no longer.
    h.endToolStream(a)
    expect([...h.keptStreams.keys()]).toEqual([b])
    // The program exits before the app attaches again.
    h.exitChild(0)
    await until(() => exits.length === 1 && h.ended && !h.attached, 'the exit and the holder\'s end')
    expect(h.attaches).toBe(2)
    expect(h.relayTold).toEqual([{ stream: a, t: 'mcp.away' }, { stream: b, t: 'mcp.away' }, { stream: b, t: 'mcp.close' }])
    expect(h.keptStreams.size).toBe(0)
    expect(served).toHaveLength(2)
    expect(logs).not.toContain(givenBackLine(id))
  })
})

// ── 2.1.3-beta.9, plan section B1: Insights' report terminal ─────────────────

describe('a run of the app\'s own: Insights\' Claude Code report through the helper (2.1.3-beta.9, plan section B1)', () => {
  const RUN = 'insights-work'
  const RUN_SID = heldAgentSessionId(RUN, 'claude')
  const CLAUDE = 'C:\\Users\\someone\\.local\\bin\\claude.exe'
  const RUN_CWD = 'C:\\Program Files\\AI Code Conductor'
  /** What insights-runner.ts hands its start: the account's environment, the trusted folder, 120 by 30. */
  const RUN_ENV = { Path: 'C:\\Windows', USERPROFILE: 'C:\\Users\\someone', CLAUDE_CONFIG_DIR: 'C:\\Users\\someone\\.claude-profiles\\work', NoDefaultCurrentDirectoryInExePath: '1' }
  const runOpts = () => ({ name: 'xterm-256color', cols: 120, rows: 30, cwd: RUN_CWD, env: { ...RUN_ENV } })
  const run = (runId = RUN) => ({ runId, kind: 'claude' as const })
  const logs: string[] = []
  const switched: string[] = []
  const hookEvents: string[] = []

  /** A manager with the app's hooks wiring for Claude Code, taking events: a
   *  tab's Claude Code session would send its hooks through its holder. */
  function runManager(over: Partial<ConstructorParameters<typeof SessionHelperManager>[0]> = {}): SessionHelperManager {
    return makeManager({
      log: (m) => logs.push(m),
      hooks: {
        claude: {
          taking: () => true,
          useHelperHooks: (id) => { switched.push(id); return 'switched' },
          event: (id) => { hookEvents.push(id) },
          ended: () => {},
        },
      },
      ...over,
    })
  }
  const runLogs = () => logs.filter((l) => l.includes(RUN) || l.includes(RUN_SID))

  beforeEach(() => {
    logs.length = 0
    switched.length = 0
    hookEvents.length = 0
  })

  it('with the agent sessions\' switch on: a holder under the run\'s own agent id, with exactly the spawn\'s program, folder, environment and size, and no hooks acked; output and typed input pass; kill sends term.end', async () => {
    const m = await startedWith(runManager(), ON_AGENTS)
    setSessionHelper(m)
    const p = spawnRunPty(run(), CLAUDE, [], runOpts())
    expect(p).toBeInstanceOf(HelperPty)
    expect(ptySpawn).not.toHaveBeenCalled()
    expect(heldIdKind(RUN_SID)).toBe('agent')
    await until(() => !!helper.holders.get(RUN_SID)?.attached, 'the run to attach')
    const h = helper.holders.get(RUN_SID)!
    expect(h.label).toBe(RUN)
    expect(h.launch).toEqual({ t: 'term.launch', id: expect.anything(), argv: [CLAUDE], cwd: RUN_CWD, env: RUN_ENV, cols: 120, rows: 30 })
    // The holder offers hook events and the app's wiring would take them, but
    // a run has no per-session settings file: nothing is switched or acked.
    expect(h.caps).toContain('hooks')
    expect(h.attached!.ackedCaps).toEqual(['core', 'local'])
    expect(switched).toEqual([])
    // What Claude Code writes reaches the run, and what the run types reaches Claude Code.
    const seen: string[] = []
    p.onData((d) => seen.push(d))
    h.output('Do you trust the files in this folder?\r\n')
    await until(() => seen.join('').includes('trust the files'), 'the output')
    p.write('\r')
    p.write('/insights\r')
    await until(() => Buffer.concat(h.input).toString() === '\r/insights\r', 'the typed input')
    h.hookEvent('Stop', { hook_event_name: 'Stop' })
    // A new terminal, never a take-over, and counted on the Services row.
    expect(heldNow(p)).toBe(false)
    expect(m.serviceState().held).toBe(1)
    const exits: number[] = []
    p.onExit((e) => exits.push(e.exitCode))
    p.kill()
    await until(() => h.ended && exits.length === 1, 'the end')
    expect(h.requests.map((r) => r.t).filter((t) => t !== 'ping')).toEqual(['term.launch', 'term.attach', 'term.end'])
    expect(hookEvents).toEqual([])
    // Nothing of it is left (review): no holder runs, the store has no record
    // of it, and the manager no longer counts it.
    await until(() => m.serviceState().held === 0, 'the run to be let go of')
    expect([...helper.holders.values()].filter((x) => !x.ended && !x.gone)).toEqual([])
    expect(existsSync(join(root, 'store', `${RUN_SID}.json`))).toBe(false)
  })

  it('a run\'s Claude Code that exits by itself: the run reads its own exit code, and nothing of it is left; a normal quit ends a live run (review)', async () => {
    const m = await startedWith(runManager(), ON_AGENTS)
    setSessionHelper(m)
    const p = spawnRunPty(run(), CLAUDE, [], runOpts())
    await until(() => !!helper.holders.get(RUN_SID)?.attached, 'the run to attach')
    const h = helper.holders.get(RUN_SID)!
    const exits: number[] = []
    p.onExit((e) => exits.push(e.exitCode))
    h.exitChild(3)
    await until(() => exits.length === 1, 'the exit')
    expect(exits).toEqual([3])
    // Its holder is ended after the exit, and nothing of it is left.
    await until(() => h.ended && m.serviceState().held === 0, 'the holder\'s end')
    expect(existsSync(join(root, 'store', `${RUN_SID}.json`))).toBe(false)
    // The next report runs in a holder of its own; the app quits while it runs.
    const q = spawnRunPty(run(), CLAUDE, [], runOpts())
    await until(() => helper.holders.get(RUN_SID) !== h && !!helper.holders.get(RUN_SID)?.attached, 'the next run to attach')
    const live = helper.holders.get(RUN_SID)!
    const quitExits: number[] = []
    q.onExit((e) => quitExits.push(e.exitCode))
    const quit = m.shutdown()
    expect(quit).not.toBeNull()
    await quit
    expect(live.requests.map((r) => r.t)).toContain('term.end')
    expect(live.ended).toBe(true)
    expect(quitExits).toHaveLength(1)
    expect(existsSync(join(root, 'store', `${RUN_SID}.json`))).toBe(false)
  })

  it('with the switch off, with no manager, or for a launch the helper would refuse: node-pty\'s spawn with the same arguments, each refusal with one log line', async () => {
    // No helper this run.
    setSessionHelper(null)
    const o1 = runOpts()
    const a1: string[] = []
    spawnRunPty(run(), CLAUDE, a1, o1)
    expect(ptySpawn.mock.calls[0]).toEqual([CLAUDE, a1, o1])
    expect(ptySpawn.mock.calls[0][1]).toBe(a1)
    expect(ptySpawn.mock.calls[0][2]).toBe(o1)
    // The helper on for plain terminals only: the agent sessions' switch is
    // off, so the manager is not even asked.
    const m = await startedWith(runManager(), { atStartup: true, plain: true, agents: false })
    setSessionHelper(m)
    const asked = vi.spyOn(m, 'spawnRun')
    const o2 = runOpts()
    expect(spawnRunPty(run(), CLAUDE, [], o2)).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn.mock.calls[1]).toEqual([CLAUDE, [], o2])
    expect(ptySpawn.mock.calls[1][2]).toBe(o2)
    expect(asked).not.toHaveBeenCalled()
    // Switched off during the run, after being on.
    m.setRouting({ plain: true, agents: true })
    m.setRouting({ plain: true, agents: false })
    const o3 = runOpts()
    expect(spawnRunPty(run(), CLAUDE, [], o3)).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn.mock.calls[2][2]).toBe(o3)
    expect(asked).not.toHaveBeenCalled()
    expect(helper.holds()).toBe(0)
    expect(runLogs()).toEqual([])
    // On, but the launch is one the helper refuses: a program named by a
    // relative path, and a batch file given an exact command line.
    m.setRouting({ plain: true, agents: true })
    const o4 = runOpts()
    expect(spawnRunPty(run(), 'claude.exe', [], o4)).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn.mock.calls[3]).toEqual(['claude.exe', [], o4])
    expect(ptySpawn.mock.calls[3][2]).toBe(o4)
    const npmClaude = 'C:\\Users\\someone\\AppData\\Roaming\\npm\\claude.cmd'
    const o5 = runOpts()
    expect(spawnRunPty(run(), npmClaude, '--version', o5)).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn.mock.calls[4]).toEqual([npmClaude, '--version', o5])
    expect(ptySpawn.mock.calls[4][2]).toBe(o5)
    expect(helper.holds()).toBe(0)
    expect(runLogs()).toEqual([
      `[session-helper] ${RUN}: started the usual way, because the helper would refuse the program is not named by an absolute path`,
      `[session-helper] ${RUN}: started the usual way, because the helper would refuse a command line for a batch file, which Windows runs through cmd.exe`,
    ])
    // A run id the helper cannot carry as a holder's label (over 128 characters).
    logs.length = 0
    const o6 = runOpts()
    expect(spawnRunPty(run(`insights-${'a'.repeat(128)}`), CLAUDE, [], o6)).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn.mock.calls[5]).toEqual([CLAUDE, [], o6])
    expect(ptySpawn.mock.calls[5][2]).toBe(o6)
    expect(logs).toEqual(['[session-helper] a run started the usual way, because its id cannot be the label of a holder'])
    expect(helper.holds()).toBe(0)
  })

  it('with the helper not part of the installation: the switch on still starts node-pty\'s own way, with one log line', async () => {
    rmSync(bundled)
    const m = runManager()
    await m.start(ON_AGENTS)
    await until(() => m.serviceState().state === 'not-installed', 'the helper to read not installed')
    setSessionHelper(m)
    expect(m.routesAgents()).toBe(true)
    const o = runOpts()
    expect(spawnRunPty(run(), CLAUDE, [], o)).not.toBeInstanceOf(HelperPty)
    expect(ptySpawn.mock.calls[0]).toEqual([CLAUDE, [], o])
    expect(ptySpawn.mock.calls[0][2]).toBe(o)
    expect(helper.holds()).toBe(0)
    expect(runLogs()).toEqual([`[session-helper] ${RUN}: started the usual way, because the session helper is not-installed`])
  })

  it('the Machines page lists a running report as an Insights report with End; Re-attach is refused', async () => {
    const m = await startedWith(runManager(), ON_AGENTS)
    setSessionHelper(m)
    spawnRunPty(run(), CLAUDE, [], runOpts())
    await until(() => !!helper.holders.get(RUN_SID)?.attached, 'the run to attach')
    const s = await m.status()
    // Marked as a run (review), so the page asks about the report, not a tab.
    expect(s.sessions).toEqual([{ id: RUN_SID, kind: 'claude', label: 'Insights report', startedAt: helper.holders.get(RUN_SID)!.started, attached: true, tabOpen: true, run: true }])
    expect(await m.reattach(RUN_SID)).toEqual({ ok: false, message: HELPER_SENTENCES.agentNotReattached, messageCode: 'resumes-in-tab' })
    expect(helper.holders.get(RUN_SID)!.ended).toBe(false)
    expect(await m.endSession(RUN_SID)).toEqual({ ok: true })
    expect(helper.holders.get(RUN_SID)!.ended).toBe(true)
  })

  it('switched off while a report runs: the page\'s line says it goes when the report finishes, not when a tab closes (review)', async () => {
    const m = await startedWith(runManager(), ON_AGENTS)
    setSessionHelper(m)
    spawnRunPty(run(), CLAUDE, [], runOpts())
    await until(() => !!helper.holders.get(RUN_SID)?.attached, 'the run to attach')
    m.stopRouting()
    const s = await m.status()
    expect(s.helper.state).toBe('off')
    expect(s.helper.detail).toBe('Switched off. It still holds 1 terminal until its report finishes or you end it here.')
    expect(s.helper.detail).toBe(offStillHoldingSentence(1, 1))
    expect(s.helper.stillHolds).toEqual({ terminals: 1, runs: 1 })
    // A tab's terminal beside a report: both ways they go are named.
    expect(offStillHoldingSentence(2, 1)).toBe('Switched off. It still holds 2 terminals until their tabs close or their reports finish, or you end them here.')
    expect(offStillHoldingSentence(2, 2)).toBe('Switched off. It still holds 2 terminals until their reports finish or you end them here.')
    // With no report among them, as before.
    expect(offStillHoldingSentence(1)).toBe('Switched off. It still holds 1 terminal until its tab closes or you end it here.')
    expect(offStillHoldingSentence(2, 0)).toBe('Switched off. It still holds 2 terminals until their tabs close or you end them here.')
  })

  /** A report running through the helper when the app went without a quit. */
  async function crashedDuringRun(): Promise<FakeHolder> {
    const first = await startedWith(runManager(), ON_AGENTS)
    setSessionHelper(first)
    spawnRunPty(run(), CLAUDE, [], runOpts())
    await until(() => !!helper.holders.get(RUN_SID)?.attached, 'the run to attach')
    crash(first)
    return helper.holders.get(RUN_SID)!
  }

  it('after a crash: the next start ends the run\'s holder and never keeps or adopts it, and the next report starts a holder of its own', async () => {
    const old = await crashedDuringRun()
    let release!: () => void
    old.endGate = new Promise<void>((r) => { release = r })
    const second = runManager()
    setSessionHelper(second)
    void second.start(ON_AGENTS)
    await until(() => old.endsAsked === 1, 'the end to be asked')
    await until(() => second.serviceState().state === 'ready', 'the helper to be ready')
    // While its end is on its way, the page lists it as no tab's and not
    // attached (it reads "Being ended"), and Re-attach refuses it.
    expect((await second.status()).sessions).toEqual([{ id: RUN_SID, kind: 'claude', label: 'Insights report', startedAt: old.started, attached: false, tabOpen: false, run: true }])
    expect(await second.reattach(RUN_SID)).toEqual({ ok: false, message: HELPER_SENTENCES.agentNotReattached, messageCode: 'resumes-in-tab' })
    release()
    await until(() => old.ended, 'the end of the run\'s holder')
    // Never kept (one attach: the first run's), never waiting for a tab.
    expect(old.attaches).toBe(1)
    expect(logs).toContain(`[session-helper] ${RUN_SID}: ended the agent session's earlier holder`)
    expect((await second.status()).sessions).toEqual([])
    const p = spawnRunPty(run(), CLAUDE, [], runOpts())
    expect(heldNow(p)).toBe(false)
    await until(() => helper.holders.get(RUN_SID) !== old && !!helper.holders.get(RUN_SID)?.attached, 'a new holder')
    expect(helper.holders.get(RUN_SID)!.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('after a crash with the switch off: the run\'s holder is still ended, and a report started meanwhile waits for that end, then starts node-pty\'s own way', async () => {
    const old = await crashedDuringRun()
    let release!: () => void
    old.endGate = new Promise<void>((r) => { release = r })
    const second = runManager()
    setSessionHelper(second)
    void second.start({ atStartup: true, plain: false, agents: false })
    await until(() => old.endsAsked === 1, 'the end to be asked')
    const o = runOpts()
    const p = spawnRunPty(run(), CLAUDE, [], o)
    await tick(150)
    expect(ptySpawn).not.toHaveBeenCalled()
    release()
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect(old.ended).toBe(true)
    expect(ptySpawn.mock.calls[0]).toEqual([CLAUDE, [], o])
    expect(ptySpawn.mock.calls[0][2]).toBe(o)
    expect((p as HelperPty).throughHelper).toBe(false)
    // The log line speaks of the report, not of a tab (review).
    expect(logs).toContain(`[session-helper] ${RUN_SID}: starting it the usual way, because the helper could not hold it: agent sessions do not go through the session helper now; it waited for the end of this report's earlier holder first`)
    // Once that end is over, the next report is node-pty's own at once.
    expect(spawnRunPty(run(), CLAUDE, [], runOpts())).not.toBeInstanceOf(HelperPty)
  })

  it('on the fallback path, node-pty\'s failing output or input is logged and never ends the report: the report ends its own way, as it did on node-pty (review)', async () => {
    const old = await crashedDuringRun()
    let release!: () => void
    old.endGate = new Promise<void>((r) => { release = r })
    const g = guardableDirect()
    ptySpawn.mockImplementation(() => g.inner)
    const second = runManager()
    setSessionHelper(second)
    void second.start({ atStartup: true, plain: false, agents: false })
    await until(() => old.endsAsked === 1, 'the end to be asked')
    const p = spawnRunPty(run(), CLAUDE, [], runOpts())
    const seen: string[] = []
    p.onData((d) => seen.push(d))
    release()
    await until(() => ptySpawn.mock.calls.length === 1, 'the usual start')
    expect((p as HelperPty).throughHelper).toBe(false)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      g.failOutput()
      g.failInput()
      expect(logs.filter((l) => l.includes(RUN_SID) && l.includes('output of the usual-way terminal failed (EPIPE)'))).toHaveLength(1)
      expect(logs.filter((l) => l.includes(RUN_SID) && l.includes('input to the usual-way terminal failed (EAGAIN)'))).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(PTY_IO_FAILED_GRACE_MS * 3)
      expect(g.kill).not.toHaveBeenCalled()
      expect(seen.join('')).not.toContain(PTY_IO_FAILED_TEXT)
      expect(logs.some((l) => l.includes('did not end within'))).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('an earlier holder of the run that cannot be ended: nothing is started, and the run reads why', async () => {
    const old = await crashedDuringRun()
    old.unreachable = true
    let clock = Date.now()
    const second = runManager({ now: () => clock, sleep: async () => { clock += 30_000 } })
    setSessionHelper(second)
    void second.start(ON_AGENTS)
    const p = spawnRunPty(run(), CLAUDE, [], runOpts())
    const seen: string[] = []
    const exits: number[] = []
    p.onData((d) => seen.push(d))
    p.onExit((e) => exits.push(e.exitCode))
    await until(() => exits.length === 1, 'the run to end with nothing started')
    expect(exits).toEqual([1])
    expect(seen.join('')).toContain(HELPER_SENTENCES.runNotCleared)
    expect(seen.join('')).not.toContain(HELPER_SENTENCES.agentNotCleared)
    expect(ptySpawn).not.toHaveBeenCalled()
    // The log lines speak of the report's terminal, not of a tab (review).
    expect(logs).toContain(`[session-helper] ${RUN_SID}: the agent session's earlier holder is still running and could not be ended; nothing is started for its terminal`)
    expect(logs).toContain(`[session-helper] ${RUN_SID}: nothing is started for this terminal, because the holder this report had before is still running and could not be ended`)
    expect(logs.filter((l) => l.includes(RUN_SID) && /\btab\b/.test(l))).toEqual([])
  })
})

/**
 * The recheck: which terminals tell their tab when their
 * holder is gone by the time they attach again, so the tab starts again on
 * its own. Each path the manager builds a tab's terminal by turns this on
 * itself (restartsWhenLost): a new plain or partner terminal, one a restored
 * tab took over after a crash, and a tab's agent session (an update's
 * take-over is in session-helper-take-over.test.ts). A run of the app's own
 * (Insights' report) is never told: its output is read, and no tab starts it.
 * Here the holder process is killed while its terminal is attached, so the
 * connection drops and the attach again finds nothing at its endpoint.
 */
describe('a tab\'s terminal whose holder is gone when it attaches again tells its tab, before its exit; a run of the app\'s own never does', () => {
  /** What happened, in order: each notice with the id it named, and each exit with its code. */
  let seen: string[] = []
  beforeEach(() => {
    seen = []
  })
  afterEach(() => setHeldTerminalLostNotice(undefined))

  /** Listen from now on (not before, so a terminal of an earlier run in the
   *  same test tells nothing here), kill the holder, and wait for the exit. */
  async function lose(p: IPty, h: FakeHolder): Promise<void> {
    setHeldTerminalLostNotice((id) => { seen.push(`told ${id}`) })
    p.onExit((e) => seen.push(`exit ${e.exitCode}`))
    h.vanish()
    await until(() => seen.some((s) => s.startsWith('exit ')), 'the terminal to exit')
    await (p as HelperPty).ended
  }

  it('a new plain tab\'s terminal', async () => {
    const m = await started(makeManager())
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef71'
    const p = spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    expect(p).toBeInstanceOf(HelperPty)
    const sid = heldSessionId(id)
    await until(() => !!helper.holders.get(sid)?.attached, 'the terminal to attach')
    await lose(p, helper.holders.get(sid)!)
    expect(seen).toEqual([`told ${id}`, `exit ${LOST_EXIT_CODE}`])
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a plain tab\'s terminal its restored tab took over after a crash', async () => {
    const first = await started(makeManager())
    setSessionHelper(first)
    const id = 'abcdef0123456789abcdef72'
    const before = spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    const sid = heldSessionId(id)
    await until(() => !!helper.holders.get(sid)?.attached, 'the terminal to attach')
    crash(first)
    // The crashed run's own terminal is done with before this run listens.
    await (before as HelperPty).ended
    const second = makeManager()
    setSessionHelper(second)
    void second.start({ atStartup: true })
    await until(() => helper.holders.get(sid)!.attaches === 2, 'the keeper')
    const p = spawnPlainPty({ plain: true, sessionId: id }, SHELL, [], opts())
    expect(await (p as HelperPty).adoption).toBe(true)
    await until(() => helper.holders.get(sid)!.attaches === 3, 'the tab to replace the keeper')
    await lose(p, helper.holders.get(sid)!)
    expect(seen).toEqual([`told ${id}`, `exit ${LOST_EXIT_CODE}`])
    expect(helper.holds()).toBe(1)
  })

  it('a tab\'s agent session', async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    const id = 'abcdef0123456789abcdef73'
    const p = spawnAgentPty(claudeTab(id), SHELL, [], agentOpts())
    expect(p).toBeInstanceOf(HelperPty)
    const sid = heldAgentSessionId(id, 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'the agent session to attach')
    await lose(p, helper.holders.get(sid)!)
    expect(seen).toEqual([`told ${id}`, `exit ${LOST_EXIT_CODE}`])
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a run of the app\'s own (Insights\' report) is not told: it only ends', async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    const runId = 'insights-lost'
    const p = spawnRunPty({ runId, kind: 'claude' }, SHELL, [], agentOpts())
    expect(p).toBeInstanceOf(HelperPty)
    const sid = heldAgentSessionId(runId, 'claude')
    await until(() => !!helper.holders.get(sid)?.attached, 'the run to attach')
    await lose(p, helper.holders.get(sid)!)
    expect(seen).toEqual([`exit ${LOST_EXIT_CODE}`])
  })
})

// S2.8: a launch's route (session-directory.ts LaunchFacts) is said by the real manager where it takes a tab's terminal
// as its own (its track), and 'local' by the spawn doors for a start it leaves to the usual way.
describe("a launch's route is said where the session helper takes its terminal (S2.8)", () => {
  const routeOf = (id: string, start: () => IPty): string | undefined => {
    beginLaunch(id, { machine: 'local', configuredFolder: CWD, labelFolder: CWD, resumeUuid: undefined, configId: undefined, configLabel: undefined })
    const run = adoptRun(id, { ptyProcess: start(), window: { isDestroyed: () => false, webContents: { send() {} } } as never, agent: null, appStartedCli: false })
    dropRun(id, 'ended')
    return run.launch?.route
  }

  it('a terminal the helper holds says local-helper; one it leaves to the usual way, or one with the helper not routing, says local', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    setSessionHelper(m)
    expect(routeOf('abcdef0123456789abcdefe2', () => spawnAgentPty(claudeTab('abcdef0123456789abcdefe2'), SHELL, [], agentOpts()))).toBe('local-helper')
    expect(routeOf('abcdef0123456789abcdefe3', () => spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdefe3' }, SHELL, [], opts()))).toBe('local-helper')
    // An elevated terminal is left to the usual way by the manager itself (its password at its own console).
    expect(routeOf('abcdef0123456789abcdefe4', () => spawnPlainPty({ plain: true, elevated: true, sessionId: 'abcdef0123456789abcdefe4' }, SHELL, [], opts()))).toBe('local')
    m.stopRouting()
    expect(routeOf('abcdef0123456789abcdef5e', () => spawnAgentPty(claudeTab('abcdef0123456789abcdef5e'), SHELL, [], agentOpts()))).toBe('local')
    setSessionHelper(null)
    expect(routeOf('abcdef0123456789abcdef9e', () => spawnPlainPty({ plain: true, sessionId: 'abcdef0123456789abcdef9e' }, SHELL, [], opts()))).toBe('local')
  })
})

// 2.1.3-beta.38 (crash recovery phase 3, "Sessions outlive the app"): the
// holder of a local agent session's tab waits AGENT_AWAY_SECS (half an hour)
// for the app on Windows, so a start after a crash finds it and takes it back.
// A plain terminal's holder, a run's of the app's own and one off Windows keep
// the helper's default clock. Mutant: keep 120 s (or send no --away): the
// first case is red.
describe('the away clock of an agent session\'s holder (2.1.3-beta.38)', () => {
  const holdArgs = (label: string): string[] | undefined => helper.calls.find((c) => c.args[0] === 'hold' && c.args[c.args.indexOf('--label') + 1] === label)?.args
  const awayOf = (args: string[] | undefined): string | null => {
    const at = args?.indexOf('--away') ?? -1
    return at < 0 ? null : args![at + 1]
  }

  it('a Claude Code tab on Windows: its hold names --away 1800, the one named constant, before --detach', async () => {
    expect(AGENT_AWAY_SECS).toBe(1800)
    const m = await startedWith(makeManager(), ON_BOTH)
    setSessionHelper(m)
    const tab = 'abcdef0123456789abcdefb1'
    expect(spawnAgentPty(claudeTab(tab), SHELL, [], agentOpts())).toBeInstanceOf(HelperPty)
    await until(() => !!holdArgs(tab), 'the hold')
    const args = holdArgs(tab)!
    expect(awayOf(args)).toBe(String(AGENT_AWAY_SECS))
    expect(args.slice(-3)).toEqual(['--away', '1800', '--detach'])
  })

  it('a plain terminal\'s hold names no --away: the helper\'s default clock', async () => {
    const m = await startedWith(makeManager(), ON_BOTH)
    setSessionHelper(m)
    const tab = 'abcdef0123456789abcdefb2'
    expect(spawnPlainPty({ plain: true, sessionId: tab }, SHELL, [], opts())).toBeInstanceOf(HelperPty)
    await until(() => !!holdArgs(tab), 'the hold')
    expect(holdArgs(tab)).not.toContain('--away')
  })

  it('a run of the app\'s own names no --away', async () => {
    const m = await startedWith(makeManager(), ON_AGENTS)
    setSessionHelper(m)
    const p = spawnRunPty({ runId: 'insights-work', kind: 'claude' }, 'C:\\Users\\someone\\.local\\bin\\claude.exe', [], { name: 'xterm-256color', cols: 120, rows: 30, cwd: CWD, env: { Path: 'C:\\Windows' } })
    expect(p).toBeInstanceOf(HelperPty)
    await until(() => !!holdArgs('insights-work'), 'the hold')
    expect(holdArgs('insights-work')).not.toContain('--away')
  })

  // Fix round 1 (review MINOR, the missing guards). Mutant: drop the Windows
  // condition from the agent hold's clock: this case is red.
  for (const platform of ['darwin', 'linux'] as const) {
    it(`a Claude Code tab's hold on ${platform} names no --away: no take-over is built there, so the helper's default clock`, async () => {
      const m = await startedWith(makeManager({ platform, checkEndpointFolder: () => null }), ON_AGENTS)
      setSessionHelper(m)
      const tab = platform === 'darwin' ? 'abcdef0123456789abcdefb3' : 'abcdef0123456789abcdefb4'
      spawnAgentPty(claudeTab(tab), '/usr/local/bin/claude', [], { name: 'xterm-256color', cols: 120, rows: 30, cwd: '/home/u/project', env: { PATH: '/bin' } })
      await until(() => !!holdArgs(tab), 'the hold')
      expect(holdArgs(tab)).not.toContain('--away')
    })
  }

  // The brief's guard: a remote session's holder, its clock and its kept
  // list are not this lane's. The remote holds keep the remote clock
  // (REMOTE_AWAY_SECS, two minutes) in both script tables, and no remote
  // module reaches the local manager (where the agent hold's clock and the
  // launch records live) or the local kept folder. Mutant: a remote hold
  // passing AGENT_AWAY_SECS, or a remote module importing the manager: red.
  it('remote holders keep their own clock and kept list: no remote module reaches the local agent clock or records', async () => {
    const { REMOTE_AWAY_SECS } = await import('../../../src/main/remote-helper/scripts')
    expect(REMOTE_AWAY_SECS).toBe(120)
    const dirOf = join(__dirname, '../../../src/main/remote-helper')
    const files = readdirSync(dirOf).filter((n) => n.endsWith('.ts'))
    expect(files).toEqual(expect.arrayContaining(['scripts.ts', 'scripts-windows.ts', 'kept.ts']))
    const text = (n: string) => readFileSync(join(dirOf, n), 'utf8')
    for (const n of files) {
      expect(text(n), `${n} reaches the local manager`).not.toMatch(/session-helper\/manager['"]/)
      expect(text(n), `${n} names the local agent clock`).not.toContain('AGENT_AWAY_SECS')
      expect(text(n), `${n} names the local launch records`).not.toMatch(/writeLaunchRecord|launchRecords|keptAtStart/)
    }
    // Every remote hold line names the remote clock, never the half hour.
    const holds = [...text('scripts.ts').matchAll(/[^\n]*\bhold --store[^\n]*/g), ...text('scripts-windows.ts').matchAll(/[^\n]*'hold',[^\n]*/g)].map((m) => m[0])
    expect(holds.length).toBeGreaterThanOrEqual(4)
    for (const h of holds) {
      expect(h).not.toContain('1800')
      if (/--away|'away'/.test(h)) expect(h).toContain('REMOTE_AWAY_SECS')
    }
  })
})

// 2.1.3-beta.43 (ADR-061): only the holder of a session whose two tool events
// may go by http is started with --hook-port, and only one on this computer.
describe('the holder that may open the tool events port', () => {
  const holdArgs = (label: string): string[] | undefined => helper.calls.find((c) => c.args[0] === 'hold' && c.args[c.args.indexOf('--label') + 1] === label)?.args
  const route = { taking: () => true, useHelperHooks: () => 'switched' as const, event: () => {}, ended: () => {} }
  const hooked = (): SessionHelperManager => makeManager({ hooks: { claude: { ...route, toolPostRefusal: async () => null }, codex: { ...route, byLaunch: true } } })

  it('a Claude Code tab: its hold names --hook-port, before --detach', async () => {
    const m = await startedWith(hooked(), ON_AGENTS)
    setSessionHelper(m)
    const tab = 'abcdef0123456789abcdefc1'
    spawnAgentPty(claudeTab(tab), SHELL, [], agentOpts())
    await until(() => !!holdArgs(tab), 'the hold')
    expect(holdArgs(tab)!.slice(-4)).toEqual(['--away', '1800', '--hook-port', '--detach'])
  })

  it('a Codex tab, a plain terminal and a run of the app\'s own: no --hook-port', async () => {
    const m = await startedWith(hooked(), ON_BOTH)
    setSessionHelper(m)
    const codex = 'abcdef0123456789abcdefc2'
    const plain = 'abcdef0123456789abcdefc3'
    spawnAgentPty(codexTab(codex), SHELL, [], agentOpts())
    spawnPlainPty({ plain: true, sessionId: plain }, SHELL, [], opts())
    spawnRunPty({ runId: 'insights-work', kind: 'claude' }, 'C:\\\\Users\\\\someone\\\\.local\\\\bin\\\\claude.exe', [], { name: 'xterm-256color', cols: 120, rows: 30, cwd: CWD, env: { Path: 'C:\\\\Windows' } })
    await until(() => !!holdArgs(codex) && !!holdArgs(plain) && !!holdArgs('insights-work'), 'the holds')
    for (const label of [codex, plain, 'insights-work']) expect(holdArgs(label), label).not.toContain('--hook-port')
  })

  it('a Claude Code tab whose package declares no http form: no --hook-port', async () => {
    const m = await startedWith(makeManager({ hooks: { claude: route } }), ON_AGENTS)
    setSessionHelper(m)
    const tab = 'abcdef0123456789abcdefc4'
    spawnAgentPty(claudeTab(tab), SHELL, [], agentOpts())
    await until(() => !!holdArgs(tab), 'the hold')
    expect(holdArgs(tab)).not.toContain('--hook-port')
  })

  it('no holder on another machine is started with it', () => {
    const dirOf = join(__dirname, '../../../src/main/remote-helper')
    for (const n of readdirSync(dirOf).filter((x) => x.endsWith('.ts'))) expect(readFileSync(join(dirOf, n), 'utf8'), n).not.toContain('hook-port')
  })
})
