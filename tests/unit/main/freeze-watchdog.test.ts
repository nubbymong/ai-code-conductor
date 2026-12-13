// beta.34 freeze tracking, item 2: a worker-thread watchdog captures the main
// thread's JS stack once the main loop has been held 2 s. Its look is a pure
// step over a beat counter the main thread moves (a fake blocked loop here:
// the counter stops), at most one capture per stall and a few an hour; the
// capture talks to an inspector session (a stand-in here: nothing pauses) and
// always resumes, disables and disconnects, whatever happens. Since
// 2.1.3-beta.37 (crash recovery phase 1) the worker runs on every build, the
// stack capture only on a beta; a unit test never starts it, and an e2e run
// only with CCC_E2E_WATCHDOG=1 (the stack capture off).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { EventEmitter } from 'node:events'

const SRC = resolve(__dirname, '..', '..', '..', 'src', 'main')
const W = createRequire(join(SRC, 'x.js'))('./freeze-watchdog-worker.cjs') as {
  watchStep: (s: Look, beat: number, now: number) => { state: Look; capture: boolean; blockedMs?: number }
  freshLook: (now: number) => Look
  captureStack: (session: FakeSession, opts: { pauseWaitMs: number; setTimer: (f: () => void, ms: number) => unknown; clearTimer: (t: unknown) => void }, done: (r: Capture) => void) => void
  frameText: (f: unknown) => string
  STALL_MS: number
  MAX_PER_HOUR: number
}
type Look = Record<string, unknown>
type Capture = { frames?: string[]; error?: string }

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
const D = await import('../../../src/main/freeze-watchdog')

describe('the look: a capture once the loop has been held 2 s, once per stall', () => {
  it('a beat that keeps moving never captures; one that stops does, once', () => {
    let s = W.freshLook(0)
    let beat = 0
    for (let t = 250; t <= 10_000; t += 250) {
      beat++
      const r = W.watchStep(s, beat, t)
      expect(r.capture).toBe(false)
      s = r.state
    }
    // The loop is held: the beat stops at its last value.
    const looks: Array<{ t: number; capture: boolean }> = []
    for (let t = 10_250; t <= 20_000; t += 250) {
      const r = W.watchStep(s, beat, t)
      looks.push({ t, capture: r.capture })
      s = r.state
    }
    const captured = looks.filter((l) => l.capture)
    expect(captured).toEqual([{ t: 12_000, capture: true }])
    expect(W.STALL_MS).toBe(2_000)
  })

  it('a second stall, after the beat moved again, gets its own capture', () => {
    let s = W.freshLook(0)
    s = W.watchStep(s, 1, 0).state
    expect(W.watchStep(s, 1, 2_100).capture).toBe(true)
    s = W.watchStep(s, 1, 2_100).state
    s = W.watchStep(s, 2, 2_200).state
    const r = W.watchStep(s, 2, 4_300)
    expect(r.capture).toBe(true)
    expect(r.blockedMs).toBe(2_100)
  })

  // Fix round (review MAJOR 3): a PC that slept stopped this thread too; on
  // waking its clock has jumped and the beat is where it was. That is no
  // stall of the app: no capture (it would pause main during its first work
  // after the wake), and the look starts again from the wake.
  it('this thread\'s own clock jumped (the PC slept): no capture, and a real stall after the wake is still caught', () => {
    let s = W.freshLook(0)
    s = W.watchStep(s, 1, 0).state
    s = W.watchStep(s, 1, 250).state
    const woke = 250 + 8 * 3_600_000
    const r = W.watchStep(s, 1, woke)
    expect(r.capture).toBe(false)
    s = r.state
    const looks: number[] = []
    for (let t = woke + 250; t <= woke + 3_000; t += 250) {
      const x = W.watchStep(s, 1, t)
      s = x.state
      if (x.capture) looks.push(t - woke)
    }
    expect(looks).toEqual([2_000])
  })

  it('at most MAX_PER_HOUR captures in any hour', () => {
    let s = W.freshLook(0)
    let n = 0
    let t = 0
    for (let beat = 1; beat <= 40; beat++) {
      s = W.watchStep(s, beat, t).state
      t += 2_500
      const r = W.watchStep(s, beat, t)
      if (r.capture) n++
      s = r.state
      t += 10
    }
    expect(n).toBe(W.MAX_PER_HOUR)
  })
})

class FakeSession extends EventEmitter {
  posts: string[] = []
  disconnected = false
  failOn = new Set<string>()
  throwOn = new Set<string>()
  /** Methods whose answer is held, as a main thread held in a native call
   *  holds every answer until the call returns; answerHeld() lets them go. */
  holdAnswers = new Set<string>()
  held: Array<() => void> = []
  post(method: string, params?: unknown, cb?: (err: Error | null, r?: unknown) => void): void {
    const done = typeof params === 'function' ? params as (err: Error | null) => void : cb
    if (this.throwOn.has(method)) throw new Error(`${method} threw`)
    this.posts.push(method)
    const answer = () => done?.(this.failOn.has(method) ? new Error(`${method} failed`) : null, {})
    if (this.holdAnswers.has(method)) { this.held.push(answer); return }
    queueMicrotask(answer)
  }
  answerHeld(): void {
    const list = this.held
    this.held = []
    for (const a of list) a()
  }
  disconnect(): void { this.disconnected = true }
}

const timers = () => {
  const list: Array<() => void> = []
  return { list, setTimer: (f: () => void) => { list.push(f); return list.length }, clearTimer: () => {} }
}

const PAUSED = {
  callFrames: [
    { functionName: 'fsyncSync', url: 'node:fs', location: { lineNumber: 1499, columnNumber: 2 } },
    { functionName: 'writeStaged', url: 'file:///C:/Users/A/AppData/Local/Programs/app/resources/app.asar/out/main/index.js', location: { lineNumber: 41_000, columnNumber: 9 } },
    { functionName: '', url: '', location: { lineNumber: 0, columnNumber: 0 } },
  ],
}

describe('the capture: never leaves the main thread paused', () => {
  it('enable, pause; on the pause: frames by base name only, then resume, disable, disconnect', async () => {
    const s = new FakeSession()
    const t = timers()
    const got = await new Promise<Capture>((res) => {
      W.captureStack(s, { pauseWaitMs: 20_000, ...t }, res)
      setTimeout(() => s.emit('Debugger.paused', { params: PAUSED }), 0)
    })
    expect(got.frames).toEqual(['fsyncSync (fs:1500)', 'writeStaged (index.js:41001)', '(anonymous)'])
    expect(JSON.stringify(got)).not.toContain('Users')
    expect(s.posts).toEqual(['Debugger.enable', 'Debugger.pause', 'Debugger.resume', 'Debugger.disable'])
    expect(s.disconnected).toBe(true)
  })

  it('a frame with no url of its own is named by the script its id was parsed as', async () => {
    const s = new FakeSession()
    const got = await new Promise<Capture>((res) => {
      W.captureStack(s, { pauseWaitMs: 20_000, ...timers() }, res)
      setTimeout(() => {
        s.emit('Debugger.scriptParsed', { params: { scriptId: '77', url: 'file:///C:/Users/A/app/out/main/index.js' } })
        s.emit('Debugger.paused', { params: { callFrames: [{ functionName: 'saveSessionState', url: '', location: { scriptId: '77', lineNumber: 99 } }] } })
      }, 0)
    })
    expect(got.frames).toEqual(['saveSessionState (index.js:100)'])
  })

  it('no pause in time: resume, disable and disconnect all the same, and a late pause is resumed at once', async () => {
    const s = new FakeSession()
    const t = timers()
    const got = await new Promise<Capture>((res) => {
      W.captureStack(s, { pauseWaitMs: 20_000, ...t }, res)
      setTimeout(() => t.list[0](), 0)
    })
    expect(got).toEqual({ error: 'no pause in time' })
    expect(s.posts).toEqual(['Debugger.enable', 'Debugger.pause', 'Debugger.resume', 'Debugger.disable'])
    expect(s.disconnected).toBe(true)
    s.posts.length = 0
    s.disconnected = false
    s.emit('Debugger.paused', { params: PAUSED })
    expect(s.posts).toEqual(['Debugger.resume'])
  })

  // Fix round (review MAJOR 1): a main thread held in a native call (a program
  // start, a file flush: the 01:27 class) answers nothing until the call
  // returns. A pause posted only from enable's answer then reaches main after
  // it has moved on, and the stack names later work. Posted with enable, both
  // are handled in the same turn once the call returns, and the pause lands
  // at the first statement after it, in the function that made it.
  it('a main thread held in a native call: the pause is posted with enable, never after its answer', async () => {
    const s = new FakeSession()
    s.holdAnswers.add('Debugger.enable')
    const t = timers()
    const got = new Promise<Capture>((res) => W.captureStack(s, { pauseWaitMs: 20_000, ...t }, res))
    await new Promise((r) => setTimeout(r, 0))
    // enable is still unanswered: the pause has been posted all the same.
    expect(s.posts).toEqual(['Debugger.enable', 'Debugger.pause'])
    s.answerHeld()
    s.emit('Debugger.paused', { params: PAUSED })
    expect((await got).frames?.[0]).toBe('fsyncSync (fs:1500)')
    expect(s.posts).toEqual(['Debugger.enable', 'Debugger.pause', 'Debugger.resume', 'Debugger.disable'])
  })

  it('given up while enable was unanswered: its late answer posts nothing more', async () => {
    const s = new FakeSession()
    s.holdAnswers.add('Debugger.enable')
    const t = timers()
    const got = await new Promise<Capture>((res) => {
      W.captureStack(s, { pauseWaitMs: 20_000, ...t }, res)
      setTimeout(() => t.list[0](), 0)
    })
    expect(got).toEqual({ error: 'no pause in time' })
    expect(s.disconnected).toBe(true)
    const atEnd = [...s.posts]
    // Main runs again: enable's answer arrives after the capture ended.
    s.answerHeld()
    await new Promise((r) => setTimeout(r, 0))
    expect(s.posts).toEqual(atEnd)
  })

  it('a refused enable or a throwing post still ends with resume and disconnect', async () => {
    const s = new FakeSession()
    s.failOn.add('Debugger.enable')
    const got = await new Promise<Capture>((res) => W.captureStack(s, { pauseWaitMs: 20_000, ...timers() }, res))
    expect(got.error).toBe('the debugger did not start')
    expect(s.posts).toContain('Debugger.resume')
    expect(s.disconnected).toBe(true)

    const s2 = new FakeSession()
    s2.throwOn.add('Debugger.pause')
    const got2 = await new Promise<Capture>((res) => W.captureStack(s2, { pauseWaitMs: 20_000, ...timers() }, res))
    expect(got2.error).toBe('the pause was refused')
    expect(s2.posts).toContain('Debugger.resume')
    expect(s2.disconnected).toBe(true)
  })

  it('a frame is its function and the base name of its script, nothing else', () => {
    expect(W.frameText({ functionName: 'x', url: 'file:///C:/a/b/c.js?v=1', location: { lineNumber: 9 } })).toBe('x (c.js:10)')
    expect(W.frameText({ functionName: 'y'.repeat(300), url: 'z.js', location: { lineNumber: 0 } }).length).toBeLessThanOrEqual(160)
    expect(W.frameText(null)).toBe('(anonymous)')
  })
})

describe('the watchdog in main', () => {
  beforeEach(() => { D._stopFreezeWatchdogForTest() })
  afterEach(() => { D._stopFreezeWatchdogForTest(); vi.useRealTimers() })

  it('runs on a stable build and a beta alike; never in a unit test; in an e2e run only with CCC_E2E_WATCHDOG=1', () => {
    expect(D.watchdogAllowed('2.1.3', {})).toBe(true)
    expect(D.watchdogAllowed('2.1.3-beta.34', {})).toBe(true)
    for (const v of ['2.1.3', '2.1.3-beta.34']) {
      expect(D.watchdogAllowed(v, { VITEST: 'true' })).toBe(false)
      expect(D.watchdogAllowed(v, { VITEST_WORKER_ID: '1' })).toBe(false)
      expect(D.watchdogAllowed(v, { VITEST: 'true', CCC_E2E_WATCHDOG: '1' })).toBe(false)
      expect(D.watchdogAllowed(v, { VITEST_WORKER_ID: '1', CCC_E2E_WATCHDOG: '1' })).toBe(false)
      for (const env of [{ NODE_ENV: 'test' }, { CCC_E2E_DATA_DIR: 'x' }, { E2E_HEADLESS: '1' }]) {
        expect(D.watchdogAllowed(v, env), JSON.stringify(env)).toBe(false)
        expect(D.watchdogAllowed(v, { ...env, CCC_E2E_WATCHDOG: '1' }), JSON.stringify(env)).toBe(true)
        expect(D.watchdogAllowed(v, { ...env, CCC_E2E_WATCHDOG: 'true' }), JSON.stringify(env)).toBe(false)
        expect(D.watchdogAllowed(v, { ...env, CCC_E2E_WATCHDOG: '0' }), JSON.stringify(env)).toBe(false)
      }
    }
  })

  it('the stack capture: a beta outside a test only; never under CCC_E2E_WATCHDOG=1', () => {
    expect(D.stackOffReason('2.1.3', {})).toBe('a stable build')
    expect(D.stackOffReason('2.1.3-beta.34', {})).toBeNull()
    expect(D.stackOffReason('2.1.3-beta.34', { CCC_E2E_DATA_DIR: 'x', CCC_E2E_WATCHDOG: '1' })).toBe('a test run')
    expect(D.stackOffReason('2.1.3-beta.34', { VITEST: 'true' })).toBe('a test run')
  })

  it('under this test runner it starts nothing, whatever the version', () => {
    const make = vi.fn()
    expect(D.startFreezeWatchdog({ version: '2.1.3-beta.34', makeWorker: make })).toBe(false)
    expect(make).not.toHaveBeenCalled()
  })

  // The beta.34 VM check (finding 3): "off" named only a stable build. The
  // state keeps which reason applied, for the freeze record's label.
  it('names why the stack is off: a stable build, or a test run (never the one for the other)', () => {
    expect(D.watchdogOffReason('2.1.3', {})).toBeNull()
    for (const env of [{ VITEST: 'true' }, { VITEST_WORKER_ID: '1' }, { CCC_E2E_DATA_DIR: 'x' }, { NODE_ENV: 'test' }, { E2E_HEADLESS: '1' }]) {
      expect(D.watchdogOffReason('2.1.3-beta.34', env), JSON.stringify(env)).toBe('a test run')
    }
    expect(D.watchdogOffReason('2.1.3-beta.34', {})).toBeNull()
    expect(D.watchdogState()).toBe('off')
    // A stable build starts the worker; the stack's state still reads off (a stable build).
    const w = () => Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0), postMessage: vi.fn() })
    expect(D.startFreezeWatchdog({ version: '2.1.3', env: {}, makeWorker: w })).toBe(true)
    expect(D.watchdogState()).toEqual({ off: 'a stable build' })
    D._stopFreezeWatchdogForTest()
    const make = vi.fn(w)
    expect(D.startFreezeWatchdog({ version: '2.1.3-beta.34', env: { CCC_E2E_DATA_DIR: 'x' }, makeWorker: make })).toBe(false)
    expect(make).not.toHaveBeenCalled()
    expect(D.watchdogState()).toEqual({ off: 'a test run' })
    // Under CCC_E2E_WATCHDOG=1 the worker starts, the stack capture off.
    let data: Record<string, unknown> = {}
    expect(D.startFreezeWatchdog({ version: '2.1.3-beta.34', env: { CCC_E2E_DATA_DIR: 'x', CCC_E2E_WATCHDOG: '1' }, makeWorker: (_s, d) => { data = d as Record<string, unknown>; return w() } })).toBe(true)
    expect(data).toMatchObject({ stack: false, stackOff: 'a test run' })
    expect(D.watchdogState()).toEqual({ off: 'a test run' })
  })

  it('a worker that will not start says so', () => {
    const make = vi.fn(() => { throw new Error('no worker') })
    expect(D.startFreezeWatchdog({ version: '2.1.3-beta.34', env: {}, makeWorker: make })).toBe(false)
    expect(D.watchdogState()).toEqual({ off: 'the worker did not start' })
  })

  it('allowed: it moves the beat, and a capture it is sent is taken once, for the stall it fell in', () => {
    vi.useFakeTimers()
    const worker = Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0) })
    let data: { beat?: Int32Array } = {}
    const started = D.startFreezeWatchdog({ version: '2.1.3-beta.34', env: {}, makeWorker: (_src, d) => { data = d as typeof data; return worker } })
    expect(started).toBe(true)
    expect(worker.unref).toHaveBeenCalled()
    const b0 = Atomics.load(data.beat!, 0)
    vi.advanceTimersByTime(1_000)
    expect(Atomics.load(data.beat!, 0)).toBeGreaterThan(b0)
    worker.emit('message', { kind: 'stack', capturedAt: 5_000, blockedMs: 2_050, frames: ['f (a.js:1)'] })
    expect(D.takeStackCapture(9_000, 9_500)).toBeNull()
    expect(D.takeStackCapture(3_000, 8_000)).toEqual({ capturedAt: 5_000, blockedMs: 2_050, frames: ['f (a.js:1)'] })
    expect(D.takeStackCapture(3_000, 8_000)).toBeNull()
    D._stopFreezeWatchdogForTest()
    expect(worker.terminate).toHaveBeenCalled()
  })
})
