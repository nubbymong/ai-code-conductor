// 2.1.3-beta.37 (crash recovery phase 1, part 2): while the main thread is
// held, the watchdog's worker writes the hang record itself. The worker's own
// run(), started as a stable build would start it (env {}, version 2.1.3), its
// log folder and heartbeat under the test's own temp folder; time is fake, and
// main is held while time moves and the beat does not (startRun below says
// why the worker runs in this thread here). Then the pure hang step: no
// record for a sleep of the PC, none while main waits on the user, none for a
// slow quit under 30 s; the watchdog's start and stop; and the quit guard.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { EventEmitter } from 'node:events'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const D = await import('../../../src/main/freeze-watchdog')
const ops = await import('../../../src/main/main-thread-ops')
const T = await import('../../../src/main/main-thread-timing')

const SRC = resolve(__dirname, '..', '..', '..', 'src', 'main')
type Step = { state: Record<string, unknown>; line: { n: number; atMs: number; ms: number } | null; stalled: boolean; began: boolean; ended: boolean }
const W = createRequire(join(SRC, 'x.js'))('./freeze-watchdog-worker.cjs') as {
  hangStep: (s: Record<string, unknown>, beat: number, flags: number, now: number) => Step
  freshHang: (now: number) => Record<string, unknown>
  HANG_LABEL: Record<string, number>
  STALL_MS: number
  JUMP_MS: number
  RELINE_MS: number
  QUIT_HANG_MS: number
  run: (data: unknown, port: unknown) => void
}

let dir = ''
afterEach(() => {
  D._stopFreezeWatchdogForTest()
  ops._resetMainThreadOpsForTest()
  T._resetMainThreadTimingForTest()
  vi.useRealTimers()
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

const req = createRequire(join(SRC, 'x.js'))
const IO = req('./hang-io-worker.cjs') as { runJob: (job: unknown, fs: unknown, path: unknown, hooks: boolean) => Record<string, unknown> }
const realFs = req('node:fs')
const realPath = req('node:path')
const wt = req('node:worker_threads') as { Worker: unknown }

/**
 * The worker's own run() (the text main hands to new Worker is this file's:
 * pinned below), in this thread, as the app starts it. The test isolation
 * guard refuses a real eval worker thread in a unit test
 * (tests/helpers/home-guard-core.mjs patchWorkers), so its io workers are
 * stand-ins that run the io worker's own job code (hang-io-worker.cjs
 * runJob) on the real file system, in a temp folder; time is the fake
 * timers' (its looks, Date.now). "Main is held" while time moves and the
 * beat does not. That the worker writes while main is truly held, in its own
 * thread, is R6's (tests/e2e/hang-record.spec.ts, the built app).
 */
function startRun(version = '2.1.3', testHooks = false): { logDir: string; data: ReturnType<typeof D.watchdogWorkerData>; posted: Array<Record<string, unknown>>; port: EventEmitter; stop: () => void } {
  vi.useFakeTimers({ now: new Date(2026, 11, 12, 1, 54, 0).getTime() })
  dir = mkdtempSync(join(tmpdir(), 'frz-hang-'))
  const logDir = join(dir, 'debug')
  const sab = new SharedArrayBuffer(ops.HANG_LABEL_BYTES)
  const data = D.watchdogWorkerData({ version, env: {}, logDir, heartbeatPath: join(dir, 'hang-heartbeat.json'), watched: [], testHooks }, sab)
  ops.attachHangLabel(sab)
  const posted: Array<Record<string, unknown>> = []
  const saved = wt.Worker
  class InThreadIo extends EventEmitter {
    constructor(src: string, o: { workerData?: { cccHangIo?: boolean } }) {
      super()
      expect(src).toBe(D.HANG_IO_WORKER_SOURCE)
      expect(o.workerData?.cccHangIo).toBe(true)
    }
    private up = false
    postMessage(job: { id: number }) {
      // A real worker is online before it answers its first job.
      if (!this.up) { this.up = true; this.emit('online') }
      this.emit('message', { id: job.id, ...IO.runJob(job, realFs, realPath, false) })
    }
    unref() {}
    terminate() { return Promise.resolve(0) }
  }
  wt.Worker = InThreadIo
  const port = Object.assign(new EventEmitter(), { postMessage: (m: Record<string, unknown>) => { posted.push(m) }, close: () => {} })
  try {
    W.run(data, port)
  } finally {
    wt.Worker = saved
  }
  return { logDir, data, posted, port, stop: () => port.emit('message', 'stop') }
}

/** Main is free: the beat moves each 250 ms for `ms`. */
function free(data: { beat: Int32Array }, ms: number) {
  for (let t = 0; t < ms; t += 250) { Atomics.add(data.beat, ops.HANG_LABEL.beat, 1); vi.advanceTimersByTime(250) }
}

const hangLines = (logDir: string) => {
  const file = join(logDir, 'freezes.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)).filter((r) => r.kind === 'hang')
}

describe('R1: main held, the worker writes the record while main is still held', () => {
  it('the text main runs is this worker\'s and this io worker\'s', () => {
    expect(D.FREEZE_WATCHDOG_WORKER_SOURCE.replace(/\r\n/g, '\n')).toBe(readFileSync(join(SRC, 'freeze-watchdog-worker.cjs'), 'utf8').replace(/\r\n/g, '\n'))
    expect(D.HANG_IO_WORKER_SOURCE.replace(/\r\n/g, '\n')).toBe(readFileSync(join(SRC, 'hang-io-worker.cjs'), 'utf8').replace(/\r\n/g, '\n'))
  })

  it('a stable build: one hang line within 3 s of the hold, said while it lasts', () => {
    const r = startRun('2.1.3')
    expect(r.data).toMatchObject({ stack: false, stackOff: 'a stable build' })
    free(r.data, 1_000)
    // The first heartbeat is written at the start (the io worker answered).
    expect(existsSync(join(dir, 'hang-heartbeat.json'))).toBe(true)
    expect(r.posted.some((m) => m.kind === 'ready')).toBe(false)
    const t0 = Date.now()
    vi.advanceTimersByTime(3_000)
    const t1 = Date.now()
    const got = hangLines(r.logDir)
    expect(got).toHaveLength(1)
    expect(got[0]).toMatchObject({ v: 2, kind: 'hang', n: 1, app: '2.1.3', stack: 'off (a stable build)' })
    expect(got[0].saidAtMs).toBeLessThanOrEqual(t1)
    expect(got[0].saidAtMs - t0).toBeLessThanOrEqual(3_000)
    expect(got[0].saidAtMs).toBeGreaterThanOrEqual(t0)
    expect(got[0].ms).toBeGreaterThanOrEqual(2_000)
    // The heartbeat beside the run record says the stall too.
    const hb = JSON.parse(readFileSync(join(dir, 'hang-heartbeat.json'), 'utf8'))
    expect(hb).toMatchObject({ v: 1, app: '2.1.3', quit: false, stall: { sinceMs: got[0].atMs } })
    r.stop()
  })
})

describe('R2: the record names the label set before the held call, with its drive', () => {
  it('readFileSync of settings.json on F:, inside ipc config:save', () => {
    const r = startRun('2.1.3')
    free(r.data, 1_000)
    const fs = { readFileSync: (_p: string) => { vi.advanceTimersByTime(3_000); return '{}' } }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    const end = ops.noteMainThreadOp('ipc config:save')
    fs.readFileSync('F:\\data\\resources\\CONFIG\\settings.json')
    end()
    const got = hangLines(r.logDir)
    expect(got).toHaveLength(1)
    expect(got[0]).toMatchObject({ call: 'readFileSync', file: 'settings.json', drive: 'F:', ops: ['ipc config:save'] })
    expect(JSON.stringify(got[0])).not.toContain('CONFIG')
    r.stop()
  })
})

describe('the hang step', () => {
  const run = (from: Record<string, unknown>, beats: (t: number) => number, flags: (t: number) => number, t0: number, t1: number) => {
    let s = from
    const lines: Array<{ t: number; n: number; ms: number }> = []
    for (let t = t0; t <= t1; t += 250) {
      const r = W.hangStep(s, beats(t), flags(t), t)
      s = r.state
      if (r.line) lines.push({ t, n: r.line.n, ms: r.line.ms })
    }
    return { s, lines }
  }

  it('the first line once the beat has been still 2 s, then one each 30 s while it lasts', () => {
    const { lines } = run(W.freshHang(0), (t) => (t < 1_000 ? t : 1_000), () => 0, 0, 70_000)
    expect(lines.map((l) => [l.t, l.n])).toEqual([[3_000, 1], [33_000, 2], [63_000, 3]])
    expect(lines[0].ms).toBe(W.STALL_MS)
    expect(W.RELINE_MS).toBe(30_000)
  })

  it('a look JUMP_MS after the one before (the PC slept) writes nothing and starts again', () => {
    let s = W.freshHang(0)
    s = W.hangStep(s, 1, 0, 0).state
    s = W.hangStep(s, 1, 0, 250).state
    const woke = W.hangStep(s, 1, 0, 250 + W.JUMP_MS)
    expect(woke.line).toBeNull()
    expect(woke.stalled).toBe(false)
    // A real stall after the wake is still said, 2 s after it.
    const { lines } = run(woke.state, () => 1, () => 0, 250 + W.JUMP_MS + 250, 250 + W.JUMP_MS + 3_000)
    expect(lines.map((l) => l.n)).toEqual([1])
  })

  it('G2: nothing while main waits on the user; a stall after the box closes counts from then', () => {
    const box = W.HANG_LABEL.userWait
    const { lines } = run(W.freshHang(0), () => 1, (t) => (t < 20_000 ? box : 0), 0, 21_500)
    expect(lines).toEqual([])
    const after = run(W.freshHang(0), () => 1, (t) => (t < 20_000 ? box : 0), 0, 22_250)
    expect(after.lines.map((l) => l.t)).toEqual([21_750])
  })

  it('G3: while the app quits, a hold of 5 s writes nothing; a hold of 30 s does', () => {
    const quit = W.HANG_LABEL.quitting
    expect(run(W.freshHang(0), (t) => (t < 1_000 ? t : 1_000), () => quit, 0, 6_000).lines).toEqual([])
    const long = run(W.freshHang(0), (t) => (t < 1_000 ? t : 1_000), () => quit, 0, 32_000)
    expect(long.lines.map((l) => [l.t, l.n])).toEqual([[31_000, 1]])
    expect(W.QUIT_HANG_MS).toBe(30_000)
  })
})

describe('the watchdog in main, as the app starts it', () => {
  it('a stable build starts the worker and hands it stack off; a beta hands it stack on', () => {
    let data: Record<string, unknown> = {}
    const worker = () => Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0), postMessage: vi.fn() })
    expect(D.startFreezeWatchdog({ version: '2.1.3', env: {}, logDir: dir || 'L', makeWorker: (_s, d) => { data = d as Record<string, unknown>; return worker() } })).toBe(true)
    expect(data).toMatchObject({ stack: false, stackOff: 'a stable build', app: '2.1.3' })
    expect(D.watchdogState()).toEqual({ off: 'a stable build' })
    D._stopFreezeWatchdogForTest()
    expect(D.startFreezeWatchdog({ version: '2.1.3-beta.37', env: {}, logDir: 'L', makeWorker: (_s, d) => { data = d as Record<string, unknown>; return worker() } })).toBe(true)
    expect(data).toMatchObject({ stack: true, stackOff: null })
    expect(D.watchdogState()).toBe('on')
  })

  it('stop marks the quit in shared memory and tells the worker; it does not end it', () => {
    const w = Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0), postMessage: vi.fn() })
    let beat: Int32Array | null = null
    D.startFreezeWatchdog({ version: '2.1.3', env: {}, logDir: 'L', makeWorker: (_s, d) => { beat = (d as { beat: Int32Array }).beat; return w } })
    D.stopFreezeWatchdog()
    expect(Atomics.load(beat!, ops.HANG_LABEL.flags) & ops.HANG_LABEL.quitting).toBe(ops.HANG_LABEL.quitting)
    expect(w.postMessage).toHaveBeenCalledWith('quit')
    expect(w.terminate).not.toHaveBeenCalled()
  })
})

describe('G8: the quit guard', () => {
  it('a drive not answering at the quit: one line, then the injected exit, once', () => {
    const exit = vi.fn()
    const log = vi.fn()
    expect(D.quitGuard({ exit, log, stuck: () => 1, logStuck: () => false })).toBe(true)
    expect(exit).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith('[freeze] a drive does not answer at the quit: the app ends its own process')
    expect(log.mock.invocationCallOrder[0]).toBeLessThan(exit.mock.invocationCallOrder[0])
  })

  it('the log folder\'s own drive stuck: no line (it would hold the end too), the exit all the same', () => {
    const exit = vi.fn()
    const log = vi.fn()
    expect(D.quitGuard({ exit, log, stuck: () => 2, logStuck: () => true })).toBe(true)
    expect(exit).toHaveBeenCalledTimes(1)
    expect(log).not.toHaveBeenCalled()
  })

  it('is handed to the quit event at start, with its own line writer; with every drive answering it does nothing', () => {
    const w = Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0), postMessage: vi.fn() })
    const handed: Array<() => void> = []
    const quitLog = vi.fn()
    D.startFreezeWatchdog({ version: '2.1.3', env: {}, logDir: 'L', makeWorker: () => w, onQuit: (fn) => { handed.push(fn) }, quitLog })
    expect(handed).toHaveLength(1)
    expect(D.stuckDrives()).toBe(0)
    handed[0]()
    expect(quitLog).not.toHaveBeenCalled()
  })

  it('index.ts hands it to app.once(\'quit\'), and its line is appended to app.log at once', () => {
    const src = readFileSync(join(SRC, 'index.ts'), 'utf8')
    expect(src).toContain("onQuit: (fn) => { app.once('quit', fn) },")
    // FRZ40: the writer is one constant, handed to the watchdog and to the file threads' own guard.
    expect(src).toMatch(/const quitLog = \(m: string\): void => \{ try \{ appendFileSync\(join\(getLogDir\(\), 'app\.log'\)/)
    expect(src).toMatch(/\n\s+quitLog,\r?\n/) // a Windows checkout has CRLF line ends
  })

  it('none stuck: never', () => {
    const exit = vi.fn()
    expect(D.quitGuard({ exit, log: vi.fn(), stuck: () => 0, late: () => 0, logStuck: () => false })).toBe(false)
    expect(exit).not.toHaveBeenCalled()
  })

  it('a drive that answers but has held a job a quarter second (it may be stopping now) counts too, with its own words', () => {
    const exit = vi.fn()
    const log = vi.fn()
    expect(D.quitGuard({ exit, log, stuck: () => 0, late: () => 1, logStuck: () => false })).toBe(true)
    expect(exit).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith('[freeze] a drive is slow to answer at the quit: the app ends its own process')
    // Two of them, or one stuck and one late: the count says so.
    const log2 = vi.fn()
    D.quitGuard({ exit: vi.fn(), log: log2, stuck: () => 1, late: () => 1, logStuck: () => false })
    expect(log2).toHaveBeenCalledWith('[freeze] 2 drives do not answer at the quit: the app ends its own process')
  })

  it('reads the worker\'s late count from shared memory, as it reads the stuck one', () => {
    const w = Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0), postMessage: vi.fn() })
    let beat: Int32Array | null = null
    D.startFreezeWatchdog({ version: '2.1.3', env: {}, logDir: 'L', makeWorker: (_s, d) => { beat = (d as { beat: Int32Array }).beat; return w } })
    expect(D.lateDrives()).toBe(0)
    expect(D.quitGuard({ exit: vi.fn(), log: vi.fn() })).toBe(false)
    Atomics.store(beat!, ops.HANG_LABEL.late, 1)
    expect(D.lateDrives()).toBe(1)
    const exit = vi.fn()
    expect(D.quitGuard({ exit, log: vi.fn() })).toBe(true)
    expect(exit).toHaveBeenCalledTimes(1)
  })
})

describe('G9: node:inspector is never loaded on a stable build', () => {
  const Module = req('node:module') as { _load: (request: string, ...rest: unknown[]) => unknown }
  const requested = (version: string): string[] => {
    const asked: string[] = []
    const real = Module._load
    Module._load = function (this: unknown, request: string, ...rest: unknown[]) { asked.push(String(request)); return real.call(this, request, ...rest) }
    try {
      const r = startRun(version)
      r.stop()
    } finally {
      Module._load = real
    }
    return asked
  }

  it('a stable build\'s worker asks for worker_threads and never for the inspector; a beta\'s asks for it', () => {
    const stable = requested('2.1.3')
    expect(stable).toContain('node:worker_threads')
    expect(stable.filter((r) => /inspector/.test(r))).toEqual([])
    afterEachCleanup()
    const beta = requested('2.1.3-beta.37')
    expect(beta.filter((r) => /inspector/.test(r))).toEqual(['node:inspector'])
  })

  /** startRun makes a temp folder and fake timers: clean between the two runs. */
  function afterEachCleanup() {
    D._stopFreezeWatchdogForTest()
    ops._resetMainThreadOpsForTest()
    vi.useRealTimers()
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = ''
  }
})

describe('G11: the e2e state read is one moment', () => {
  it('the worker answers with its drives and the stuck count read in the same turn', () => {
    const r = startRun('2.1.3', true)
    free(r.data, 500)
    // The count says 3 now, whatever a look has stored since: the answer carries what was read with the drives.
    Atomics.store(r.data.beat, ops.HANG_LABEL.stuck, 3)
    r.port.emit('message', { kind: 'state', id: 9 })
    const state = r.posted.find((m) => m.kind === 'state' && m.id === 9)
    expect(state).toBeDefined()
    expect(state!.stuck).toBe(3)
    expect(Array.isArray(state!.drives)).toBe(true)
    r.stop()
  })

  it('without the test hooks the worker does not answer a state read', () => {
    const r = startRun('2.1.3', false)
    free(r.data, 500)
    r.port.emit('message', { kind: 'state', id: 9 })
    expect(r.posted.some((m) => m.kind === 'state')).toBe(false)
    r.stop()
  })

  it('hangStateForTest hands on the worker\'s own stuck count, and main\'s later read beside it', async () => {
    const w = Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0), postMessage: vi.fn() })
    w.postMessage.mockImplementation((m: { kind?: string; id?: number }) => {
      if (m && m.kind === 'state') queueMicrotask(() => w.emit('message', { kind: 'state', id: m.id, drives: [], threads: 1, stuck: 0 }))
    })
    let beat: Int32Array | null = null
    D.startFreezeWatchdog({ version: '2.1.3', env: {}, logDir: 'L', makeWorker: (_s, d) => { beat = (d as { beat: Int32Array }).beat; return w } })
    // A drive went down after the worker's reading: main's read says 1, the worker's moment says 0.
    Atomics.store(beat!, ops.HANG_LABEL.stuck, 1)
    const state = await D.hangStateForTest() as { stuck: number; stuckInMain: number }
    expect(state.stuck).toBe(0)
    expect(state.stuckInMain).toBe(1)
  })
})

describe('G10: the e2e test hooks need all three conditions', () => {
  const on = { CCC_E2E_WATCHDOG: '1', CCC_E2E_DATA_DIR: 'X:\\data' }

  it('only CCC_E2E_WATCHDOG exactly 1, an e2e data folder and an app that is not packaged', () => {
    expect(D.e2eHooksOn(on, false)).toBe(true)
    expect(D.e2eHooksOn(on, true)).toBe(false)
    expect(D.e2eHooksOn({ ...on, CCC_E2E_WATCHDOG: undefined }, false)).toBe(false)
    expect(D.e2eHooksOn({ ...on, CCC_E2E_WATCHDOG: 'true' }, false)).toBe(false)
    expect(D.e2eHooksOn({ ...on, CCC_E2E_WATCHDOG: '0' }, false)).toBe(false)
    expect(D.e2eHooksOn({ ...on, CCC_E2E_DATA_DIR: '' }, false)).toBe(false)
    expect(D.e2eHooksOn({ ...on, CCC_E2E_DATA_DIR: undefined }, false)).toBe(false)
    expect(D.e2eHooksOn({}, false)).toBe(false)
    expect(D.e2eHooksOn({}, true)).toBe(false)
  })

  it('index.ts asks only that, sets the four globals only inside if (e2eHooks), and hands the worker the same value', () => {
    const src = readFileSync(join(SRC, 'index.ts'), 'utf8')
    expect(src).toContain('const e2eHooks = e2eHooksOn(process.env, app.isPackaged)')
    expect(src).toContain('testHooks: e2eHooks,')
    // No second, inline reading of the variable, and the extra watched folder only under the gate.
    expect(src).not.toMatch(/process\.env\.CCC_E2E_WATCHDOG\b/)
    expect(src).toContain('e2eHooks ? process.env.CCC_E2E_WATCH_ALSO ?? null : null')
    const at = src.indexOf('if (e2eHooks) {')
    expect(at).toBeGreaterThan(0)
    let depth = 0
    let end = -1
    for (let i = src.indexOf('{', at); i < src.length; i++) {
      if (src[i] === '{') depth++
      else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break } }
    }
    const block = src.slice(at, end + 1)
    // WAIT42 PR 4: the Logs spec's hold of the Transcripts process is under the same gate.
    for (const g of ['__cccHoldMainForTest', '__cccHangStateForTest', '__cccStickDriveForTest', '__cccTranscriptsHoldForTest']) {
      expect(src.split(g).length - 1, `${g} is set once`).toBe(1)
      expect(block, `${g} is inside the gate`).toContain(g)
    }
  })

  it('index.ts says once, when the log is ready, that the error box could not be wrapped', () => {
    const src = readFileSync(join(SRC, 'index.ts'), 'utf8')
    expect(src).toContain('reportUserWaitFlag((m) => logInfo(m))')
    expect(src.indexOf('reportUserWaitFlag((m) => logInfo(m))')).toBeLessThan(src.indexOf('startFreezeWatchdog({'))
  })
})
