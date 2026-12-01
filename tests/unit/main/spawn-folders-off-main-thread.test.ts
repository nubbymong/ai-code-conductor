// [host] aicc_planning#451: the first local Claude Code start of a run made
// its folders owner-only on the main thread. Each writer of the spawn
// (the settings file, the MCP config, the status-URL file, the canvas
// plugin's tree) hardens its folder and then writes, in one synchronous
// call, and on Windows hardening is icacls started with execFileSync: fifteen
// runs back to back, a 1.15-1.36 s stall under load on CI.
//
// The start now does that work ahead of the spawn with every icacls run
// started by execFile and awaited (spawn-folders-ahead.ts,
// hardenCredentialDirOffThread, ensureCanvasPluginOffThread), and the
// spawn's writers find their folders done. What these cases hold it to:
//   - measured: the start runs every icacls run it used to (none is dropped),
//     none of them on the main thread, and the event loop turns while each
//     one runs; the spawn's own writers then start none;
//   - the order: nothing is made inside a folder before that folder's
//     hardening has answered, and nothing is written ahead into ~/.claude;
//   - the off-thread hardening asks icacls exactly what the main-thread one
//     asks, in the same order, for every folder shape the main-thread cases
//     cover, and answers the same; the one read it adds (to prove a folder
//     it wrote) is the read the next main-thread call would have made;
//   - what it could not prove is left to the writer's own step on the main
//     thread, as before, and the start does not wait for that folder again
//     for ten minutes;
//   - a second call for a folder already being hardened joins the first; a
//     folder forgotten, or swapped, while its read ran is not remembered;
//   - nothing is held before main has started (armSpawnFoldersAhead).
//
// Host-safe: icacls is a fake in memory (`node:child_process` is mocked:
// execFileSync and execFile answer from the fake, every other program start
// throws). The folders are plain temp folders of the test's own, so the
// steps can read their file identity; no access list on this machine is read
// or written. The steps only run their Windows half on Windows, so these
// cases run there (this machine and the Windows legs of CI).
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface Folder {
  entries: string[]
  reads: number
  writes: number
  /** Writes end with "access denied". */
  refuseWrites?: boolean
  /** Reads end with "access denied". */
  unreadable?: boolean
  /** A write naming a principal to remove fails as a name that does not
   *  resolve; every other write succeeds and changes nothing. */
  unprovable?: boolean
}

const h = vi.hoisted(() => ({
  /** By folder key and file identity, so a folder made again is a new one. */
  folders: new Map<string, Folder>(),
  /** What a folder icacls meets for the first time holds. */
  shapeFor: null as null | ((target: string) => Partial<Folder> & { entries: string[] }),
  /** Every icacls run, in order, and how it was started. */
  calls: [] as Array<{ how: 'main thread' | 'off thread'; argv: string[] }>,
  /** Off-thread runs not answered yet; the test answers them (drive). */
  pending: [] as Array<() => void>,
  /** Runs as each icacls run starts. */
  onStart: null as null | ((argv: string[]) => void),
  resources: '',
  conductorOn: true,
}))

const DOMAIN = 'TESTDOM'
const SYSTEM = 'NT AUTHORITY\\SYSTEM'
const USERS = 'BUILTIN\\Users'
const AUTH_USERS = 'NT AUTHORITY\\Authenticated Users'
const EVERYONE = 'Everyone'

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const nodePath = await import('node:path')
  const nodeFs = await import('node:fs')
  const nodeOs = await import('node:os')
  const no = (file: unknown) => { throw new Error(`no process in this test: ${String(file)}`) }
  const isIcacls = (file: unknown, args: unknown): args is string[] =>
    typeof file === 'string' && nodePath.win32.basename(file).toLowerCase() === 'icacls.exe' && Array.isArray(args)
  const own = () => [`${DOMAIN}\\${(() => { try { return nodeOs.userInfo().username } catch { return '' } })()}:(OI)(CI)(F)`, `${SYSTEM}:(OI)(CI)(F)`]
  /** The fake: what icacls does to the folder and prints. */
  const answer = (argv: string[]): { status: number; out: string } => {
    const target = String(argv[0])
    const ops = argv.slice(1)
    let id: string
    try {
      const st = nodeFs.lstatSync(target, { bigint: true })
      if (!st.isDirectory()) return { status: 2, out: '' }
      id = `${nodePath.win32.resolve(target).toLowerCase()}|${st.ino}`
    } catch { return { status: 2, out: '' } }
    let f = h.folders.get(id)
    if (!f) {
      const shape = h.shapeFor?.(target) ?? { entries: [`${USERS}:(I)(OI)(CI)(RX)`, `${AUTH_USERS}:(I)(OI)(CI)(M)`] }
      f = { reads: 0, writes: 0, ...shape }
      h.folders.set(id, f)
    }
    if (ops.length === 0) {
      f.reads++
      if (f.unreadable) return { status: 5, out: '' }
      const out = [`${target} ${f.entries[0] ?? ''}`, ...f.entries.slice(1).map((e) => `${' '.repeat(target.length + 1)}${e}`), '', 'Successfully processed 1 files; Failed processing 0 files'].join('\r\n')
      return { status: 0, out }
    }
    if (f.refuseWrites) return { status: 5, out: '' }
    if (f.unprovable) {
      if (ops.includes('/remove')) return { status: 1332, out: '' }
      f.writes++
      return { status: 0, out: '' }
    }
    f.writes++
    f.entries = own()
    return { status: 0, out: '' }
  }
  const execFileSync = vi.fn((file: unknown, args: unknown) => {
    if (!isIcacls(file, args)) return no(file)
    h.calls.push({ how: 'main thread', argv: [...args] })
    h.onStart?.([...args])
    const r = answer(args)
    if (r.status !== 0) throw Object.assign(new Error(`icacls exit ${r.status}`), { status: r.status })
    return r.out
  })
  const execFile = vi.fn((file: unknown, args: unknown, _opts: unknown, cb: unknown) => {
    if (!isIcacls(file, args) || typeof cb !== 'function') return no(file)
    h.calls.push({ how: 'off thread', argv: [...args] })
    h.onStart?.([...args])
    // It "runs" until the test answers it; what it does to the folder happens then.
    h.pending.push(() => {
      const r = answer(args)
      ;(cb as (e: unknown, out: string, err: string) => void)(r.status === 0 ? null : Object.assign(new Error(`icacls exit ${r.status}`), { code: r.status }), r.out, '')
    })
    return {}
  })
  const stubs = { execFileSync, execFile, spawn: vi.fn(no), spawnSync: vi.fn(no), execSync: vi.fn(no), exec: vi.fn(no), fork: vi.fn(no) }
  return { ...real, ...stubs, default: { ...real, ...stubs } }
})

vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  return { ...real, logWarn: () => {}, logInfo: () => {}, logError: () => {} }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => h.resources,
  registerSetupHandlers: () => {},
}))
vi.mock('../../../src/main/conductor-tools-switch', () => ({ conductorToolsMasterOn: () => h.conductorOn }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, issueMcpSessionToken: () => 'tok' }))
vi.mock('../../../src/main/providers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers')>()),
  getProvider: () => ({ statusPostUrl: () => '', statuslineSetting: () => undefined }),
}))

import {
  hardenDirAclWindows, hardenCredentialDirOffThread, credentialDirHardeningStartsIcacls, forgetHardenedDir,
  _resetAclStateForTest,
} from '../../../src/main/account-profiles'
import { ensureCanvasPlugin, ensureCanvasPluginOffThread, canvasPluginMaterialized, _resetCanvasPluginForTest } from '../../../src/main/canvas/canvas-plugin'
import { writeLocalSessionSettings, writeLocalSessionMcpConfig, writeLocalSessionStatusUrl } from '../../../src/main/hooks/per-session-settings'
import { armSpawnFoldersAhead, spawnFoldersWantHardeningAhead, hardenSpawnFoldersAhead, _resetSpawnFoldersAheadForTest } from '../../../src/main/spawn-folders-ahead'

const USER = (() => { try { return os.userInfo().username } catch { return '' } })()
const ME = `${DOMAIN}\\${USER}`
const TEN_MINUTES = 10 * 60 * 1000
const ownerOnly = (): string[] => [`${ME}:(OI)(CI)(F)`, `${SYSTEM}:(OI)(CI)(F)`]

let home = ''
let root = ''
let realHomedir: typeof os.homedir
h.resources = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-spawn-ahead-res-'))
const inTemp = (p: string) => !!p && path.resolve(p).startsWith(path.resolve(os.tmpdir()) + path.sep)
const claudeDir = () => path.join(home, '.claude')
const pluginDir = () => path.join(h.resources, 'canvas-plugin')
const underPlugin = (p: string) => path.resolve(p).toLowerCase().startsWith(pluginDir().toLowerCase())

/** How many icacls runs `run` started on the main thread (each one held it). */
function mainThreadRuns(run: () => void): number {
  const seen = h.calls.length
  run()
  return h.calls.slice(seen).filter((c) => c.how === 'main thread').length
}

/**
 * Await `p` as the app would: each off-thread icacls run is answered only
 * after a whole turn of the event loop with it still running, the turn in
 * which a timer, an IPC message or PTY data would have run. Returns the value
 * and how many runs were answered that way.
 */
async function drive<T>(p: Promise<T>): Promise<{ value: T; answered: number }> {
  let settled = false
  let value: T | undefined
  void p.then((v) => { settled = true; value = v })
  let answered = 0
  for (let i = 0; i < 2000 && !settled; i++) {
    await new Promise<void>((r) => setImmediate(r))
    const next = h.pending.shift()
    if (next) { answered++; next() }
  }
  expect(settled, 'the off-thread work settled').toBe(true)
  return { value: value as T, answered }
}

/** What the spawn does on the main thread (pty-manager.ts spawnPtyResolved):
 *  the status-URL file and the settings file, the MCP config, then the canvas
 *  plugin. */
function spawnWriters(sid: string): void {
  writeLocalSessionStatusUrl(sid, 'http://127.0.0.1:1/status?token=t')
  writeLocalSessionSettings(sid, { allowCanvasTools: true })
  writeLocalSessionMcpConfig(sid, true)
  expect(ensureCanvasPlugin()).toBe(pluginDir())
}

/** A folder hardened on the main thread earlier in the run, as the config
 *  folder is at start: it teaches the module this machine's pair. */
function learnPairAtStart(): void {
  const dir = path.join(root, 'config')
  fs.mkdirSync(dir)
  expect(hardenDirAclWindows(dir)).toBe(true)
}

const savedDomain = process.env.USERDOMAIN
beforeEach(() => {
  process.env.USERDOMAIN = DOMAIN
  h.folders.clear()
  h.calls.length = 0
  h.pending.length = 0
  h.onStart = null
  h.shapeFor = null
  h.conductorOn = true
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-spawn-ahead-'))
  home = path.join(root, 'home')
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
  realHomedir = os.homedir
  ;(os as { homedir: () => string }).homedir = () => home
  fs.rmSync(pluginDir(), { recursive: true, force: true })
  vi.useFakeTimers({ toFake: ['performance'] })
  _resetAclStateForTest()
  _resetCanvasPluginForTest()
  _resetSpawnFoldersAheadForTest()
})
afterEach(() => {
  ;(os as { homedir: () => string }).homedir = realHomedir
  if (savedDomain === undefined) delete process.env.USERDOMAIN
  else process.env.USERDOMAIN = savedDomain
  vi.useRealTimers()
  if (inTemp(root)) fs.rmSync(root, { recursive: true, force: true })
  root = ''
})
afterAll(() => {
  if (inTemp(h.resources)) fs.rmSync(h.resources, { recursive: true, force: true })
})

describe.runIf(process.platform === 'win32')('a local Claude Code start makes its folders owner-only off the main thread', () => {
  it('before (the fake checked): the spawn\'s writers alone hold the main thread for fifteen icacls runs, the shape measured on CI', () => {
    expect(USER, 'this test needs the account name').not.toBe('')
    learnPairAtStart()
    expect(mainThreadRuns(() => spawnWriters('s1'))).toBe(15)
  })

  it('measured: the start runs every icacls run it used to, none on the main thread, the event loop turning while each runs; the spawn\'s writers then start none', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    expect(spawnFoldersWantHardeningAhead()).toBe(true)

    const seen = h.calls.length
    const otherWork: number[] = []
    const ahead = hardenSpawnFoldersAhead()
    // Work the main thread is asked for meanwhile (an IPC message, PTY data).
    setImmediate(() => otherWork.push(h.pending.length))
    const { answered } = await drive(ahead)
    const calls = h.calls.slice(seen)

    expect(calls.filter((c) => c.how === 'main thread'), 'no icacls run on the main thread').toEqual([])
    expect(answered, 'each run answered only after the event loop turned with it running').toBe(calls.length)
    expect(otherWork, 'other work ran while the first icacls run was still running').toEqual([1])
    // The same work as before, plus one proving read per folder written:
    // ~/.claude read and written, then each of the plugin's six folders.
    const reads = calls.filter((c) => c.argv.length === 1).length
    const writes = calls.length - reads
    expect(writes, 'every folder written owner-only, as the spawn wrote them').toBe(7)
    expect(reads, 'each folder read, then proven by one more read').toBe(14)

    expect(spawnFoldersWantHardeningAhead(), 'nothing left to do ahead').toBe(false)
    // The spawn itself: every writer still hardens its folder first, and finds it done.
    expect(mainThreadRuns(() => spawnWriters('s1')), 'the spawn\'s writers start no icacls').toBe(0)
    expect(fs.existsSync(path.join(claudeDir(), 'settings-s1.json'))).toBe(true)
    expect(fs.existsSync(path.join(claudeDir(), 'mcp-s1.json'))).toBe(true)
    expect(fs.existsSync(path.join(claudeDir(), 'ccc-status-s1.url'))).toBe(true)
    // And the next start waits for nothing.
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
    expect(mainThreadRuns(() => spawnWriters('s2'))).toBe(0)
  })

  it('the first start of a run, before any folder taught the module its pair: still nothing on the main thread, at the start or in the spawn', async () => {
    armSpawnFoldersAhead()
    const seen = h.calls.length
    await drive(hardenSpawnFoldersAhead())
    expect(h.calls.slice(seen).filter((c) => c.how === 'main thread')).toEqual([])
    expect(mainThreadRuns(() => spawnWriters('s1'))).toBe(0)
  })

  it('the order: nothing is made inside a plugin folder until its hardening has answered, and nothing is written ahead into ~/.claude', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    const madeTooSoon: string[] = []
    h.onStart = (argv) => {
      if (underPlugin(argv[0]) && fs.readdirSync(argv[0]).length > 0) madeTooSoon.push(`${path.relative(pluginDir(), argv[0]) || '<root>'} held ${fs.readdirSync(argv[0]).join(', ')}`)
    }
    await drive(hardenSpawnFoldersAhead())
    expect(madeTooSoon).toEqual([])
    expect(fs.readdirSync(claudeDir()), 'no token file is written ahead of the spawn').toEqual([])
    // The plugin's files are there, and its tree is what the spawn checks.
    expect(canvasPluginMaterialized()).toBe(true)
  })

  it('with the built-in tools off, only ~/.claude is done ahead and the plugin is left alone', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(fs.existsSync(pluginDir())).toBe(false)
    expect(credentialDirHardeningStartsIcacls(claudeDir())).toBe(false)
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
  })

  it('before main has started nothing is wanted and nothing runs', async () => {
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
    const seen = h.calls.length
    await hardenSpawnFoldersAhead()
    expect(h.calls.length).toBe(seen)
  })

  it('ten minutes on, the start reads each folder again off the main thread, and writes nothing that is still owner-only', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    vi.advanceTimersByTime(TEN_MINUTES)
    expect(spawnFoldersWantHardeningAhead()).toBe(true)
    const seen = h.calls.length
    await drive(hardenSpawnFoldersAhead())
    const calls = h.calls.slice(seen)
    expect(calls.every((c) => c.how === 'off thread' && c.argv.length === 1), 'reads only, off the thread').toBe(true)
    expect(calls.map((c) => c.argv[0])).toEqual([claudeDir()])
    expect(mainThreadRuns(() => spawnWriters('s3'))).toBe(0)
  })

  it('a folder the start could not make owner-only is left to the writer\'s own step on the main thread, as before, and the start does not wait for it again for ten minutes', async () => {
    learnPairAtStart()
    h.shapeFor = (t) => (path.resolve(t) === path.resolve(claudeDir()) ? { entries: [`${EVERYONE}:(OI)(CI)(F)`], refuseWrites: true } : { entries: [`${USERS}:(I)(OI)(CI)(RX)`] })
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(credentialDirHardeningStartsIcacls(claudeDir())).toBe(true)
    // The plugin was done; ~/.claude was tried and is not waited for again.
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
    // The writer hardens it itself, on the main thread, exactly as it did before.
    expect(mainThreadRuns(() => writeLocalSessionMcpConfig('s1', true))).toBeGreaterThan(0)
    vi.advanceTimersByTime(TEN_MINUTES)
    expect(spawnFoldersWantHardeningAhead(), 'tried again ten minutes on').toBe(true)
  })

  it('a first start with no ~/.claude yet: the start makes it as its writers do, then hardens it, and still writes nothing into it', async () => {
    fs.rmSync(claudeDir(), { recursive: true, force: true })
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(fs.readdirSync(claudeDir())).toEqual([])
    expect(credentialDirHardeningStartsIcacls(claudeDir())).toBe(false)
    expect(mainThreadRuns(() => spawnWriters('s1'))).toBe(0)
  })
})

describe.runIf(process.platform === 'win32')('the off-thread hardening runs the main-thread sequence, not another one', () => {
  /** What one way of hardening asks icacls, with the folder named <dir>. */
  async function sequenceOf(how: 'main thread' | 'off thread', shape: Partial<Folder> & { entries: string[] }, learnFirst: boolean): Promise<{ answer: boolean; argv: string[][]; dir: string }> {
    _resetAclStateForTest()
    h.shapeFor = null
    if (learnFirst) learnPairAtStart()
    const dir = fs.mkdtempSync(path.join(root, 'shape-'))
    h.shapeFor = () => ({ ...shape, entries: [...shape.entries] })
    const seen = h.calls.length
    const answer = how === 'main thread' ? hardenDirAclWindows(dir) : (await drive(hardenCredentialDirOffThread(dir))).value
    h.shapeFor = null
    if (learnFirst) fs.rmSync(path.join(root, 'config'), { recursive: true, force: true })
    const argv = h.calls.slice(seen).map((c) => {
      expect(c.how).toBe(how)
      return c.argv.map((a) => (a === dir ? '<dir>' : a))
    })
    return { answer, argv, dir }
  }

  const shapes: Array<{ name: string; shape: Partial<Folder> & { entries: string[] }; proves: boolean }> = [
    { name: 'a folder on its parent\'s list', shape: { entries: [`${USERS}:(I)(OI)(CI)(RX)`, `${AUTH_USERS}:(I)(OI)(CI)(M)`] }, proves: true },
    { name: 'an explicit broad grant', shape: { entries: [`${EVERYONE}:(OI)(CI)(F)`, `${USERS}:(I)(OI)(CI)(RX)`] }, proves: true },
    { name: 'a deny entry of another', shape: { entries: [`${AUTH_USERS}:(OI)(CI)(DENY)(W)`, `${USERS}:(I)(OI)(CI)(RX)`] }, proves: true },
    { name: 'a name that does not resolve back (the fallback\'s "not proven")', shape: { entries: [`${AUTH_USERS}:(OI)(CI)(M)`], unprovable: true }, proves: false },
    { name: 'writes refused', shape: { entries: [`${USERS}:(I)(OI)(CI)(RX)`], refuseWrites: true }, proves: false },
    { name: 'an unreadable list', shape: { entries: [`${USERS}:(I)(OI)(CI)(RX)`], unreadable: true }, proves: false },
  ]

  for (const learnFirst of [false, true]) {
    for (const { name, shape, proves } of shapes) {
      it(`${name}, ${learnFirst ? 'the pair already learned' : 'the first folder of a run'}: the same runs in the same order, the same answer, and one proving read where the answer was a write`, async () => {
        const here = await sequenceOf('main thread', shape, learnFirst)
        const there = await sequenceOf('off thread', shape, learnFirst)
        expect(there.answer).toBe(here.answer)
        const writeAnswered = here.answer && here.argv.some((a) => a.length > 1)
        expect(there.argv).toEqual(writeAnswered ? [...here.argv, ['<dir>']] : here.argv)
        // Remembered only where a read showed the owner-only list: the read
        // the main thread's next call would have made.
        expect(!credentialDirHardeningStartsIcacls(there.dir), 'remembered').toBe(proves)
      })
    }
  }

  it('a folder already owner-only, the pair learned: one read, off the thread, and it is remembered', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'already')
    fs.mkdirSync(dir)
    h.shapeFor = () => ({ entries: ownerOnly() })
    const seen = h.calls.length
    expect((await drive(hardenCredentialDirOffThread(dir))).value).toBe(true)
    expect(h.calls.slice(seen).map((c) => [c.how, c.argv.length])).toEqual([['off thread', 1]])
    expect(mainThreadRuns(() => expect(hardenDirAclWindows(dir)).toBe(true))).toBe(0)
  })

  it('a second call for a folder being hardened joins the first: one sequence', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'twice')
    fs.mkdirSync(dir)
    const seen = h.calls.length
    const a = hardenCredentialDirOffThread(dir)
    const b = hardenCredentialDirOffThread(dir)
    expect(b).toBe(a)
    expect((await drive(Promise.all([a, b]))).value).toEqual([true, true])
    // Read, write, proving read: once.
    expect(h.calls.slice(seen).length).toBe(3)
  })

  it('a read during which a folder was forgotten (a write into it failed meanwhile) proves nothing: the folder is read again, and only that later read is remembered', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'forgotten')
    fs.mkdirSync(dir)
    h.shapeFor = () => ({ entries: ownerOnly() })
    const seen = h.calls.length
    const p = hardenCredentialDirOffThread(dir)
    forgetHardenedDir(dir)
    expect((await drive(p)).value).toBe(true)
    expect(h.calls.slice(seen).map((c) => c.argv), 'read twice, written never').toEqual([[dir], [dir]])
    expect(credentialDirHardeningStartsIcacls(dir)).toBe(false)
  })

  it('a folder swapped for another while its read ran is not remembered by that read: the new folder is read again', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'swapped')
    fs.mkdirSync(dir)
    h.shapeFor = () => ({ entries: ownerOnly() })
    const seen = h.calls.length
    const p = hardenCredentialDirOffThread(dir)
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir)
    await drive(p)
    expect(h.calls.slice(seen).map((c) => c.argv), 'read twice, written never').toEqual([[dir], [dir]])
  })

  it('never rejects: icacls that cannot be started answers as the main-thread step does', async () => {
    const cp = await import('node:child_process')
    const execFile = vi.mocked(cp.execFile)
    execFile.mockImplementationOnce((() => { throw new Error('cannot start') }) as never)
    const dir = path.join(root, 'nostart')
    fs.mkdirSync(dir)
    await expect(drive(hardenCredentialDirOffThread(dir)).then((r) => typeof r.value)).resolves.toBe('boolean')
  })

  it('the plugin\'s off-thread rebuild leaves the tree the synchronous one checks: the spawn rebuilds nothing', async () => {
    learnPairAtStart()
    expect((await drive(ensureCanvasPluginOffThread())).value).toBe(pluginDir())
    const before = fs.lstatSync(pluginDir(), { bigint: true }).ino
    expect(mainThreadRuns(() => expect(ensureCanvasPlugin()).toBe(pluginDir()))).toBe(0)
    expect(fs.lstatSync(pluginDir(), { bigint: true }).ino, 'not wiped and made again').toBe(before)
  })
})

describe.runIf(process.platform !== 'win32')('off Windows nothing is done ahead', () => {
  it('nothing is wanted, even once armed, and the off-thread step is the same chmod as the main-thread one', async () => {
    armSpawnFoldersAhead()
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
    expect(credentialDirHardeningStartsIcacls(claudeDir())).toBe(false)
    expect(await hardenCredentialDirOffThread(claudeDir())).toBe(true)
    expect(h.calls).toEqual([])
  })
})
