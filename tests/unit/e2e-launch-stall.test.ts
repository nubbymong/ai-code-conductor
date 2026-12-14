/**
 * 2.1.3-beta.37, lane STALLDIAG: launchIsolatedApp
 * (tests/e2e/helpers/electron-app.ts) presses Escape three times once the
 * app's shell has drawn, and Playwright sends a key press with no limit of
 * its own. In CI run 49049037190 a held direct start stopped there, found by
 * elimination, for about 7.5 minutes until the test's 480 s limit, with
 * nothing kept to say why. Each press now goes through pressOrRead
 * (tests/e2e/helpers/launch-stall.ts, which imports no Playwright). This pins
 * it with stand-in calls: a press that never answers yields the named error
 * with its readings; a press that answers yields nothing; no reading can
 * itself hang.
 *
 * Writes no file and starts no process: every call is a stand-in, the clock
 * is vitest's, and the files read are the helpers' own sources.
 *
 * 2.1.3-beta.38, lane SD38: the readings that decide each hypothesis for the
 * Windows stall are pinned here too (where the key stopped: the page's
 * keydown listener; the page's long tasks, frames, visibility and focus; the
 * window's bounds; when the press finally answered), with the page's watch
 * and main's read run against stand-in globals.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  FRAME_WINDOW_MS, KEY_SLACK_MS, LONG_TASK_WINDOW_MS, LaunchStallError, PRESS_ANSWER_MS, READING_LIMIT_MS, SETTLE_LIMIT_MS, STALL_STEP,
  appProcessRows, bounded, countFrames, installPageWatch, keyWords, logTail, pageWatchWords, pageWords, parsePosixRows,
  parseWindowsRows, pressOrRead, processKind, processTree, readMainState, readPageState, settleStall, stallSummary, windowWords,
  type AppProcess, type KeySeen, type MainElectron, type StallCalls, type StallReadings,
} from '../e2e/helpers/launch-stall'

const never = <T>(): Promise<T> => new Promise<T>(() => {})
/** launch-stall.ts as text, for what it must not hold. */
const STALL_MODULE = readFileSync(resolve(__dirname, '../e2e/helpers/launch-stall.ts'), 'utf8')

const PROCESSES: AppProcess[] = [
  { pid: 100, ppid: 1, kind: 'main', state: 'responding', args: 'electron.exe <repo>/out/main/index.js' },
  { pid: 101, ppid: 100, kind: 'renderer', state: null, args: 'electron.exe --type=renderer' },
  { pid: 102, ppid: 100, kind: 'gpu-process', state: null, args: 'electron.exe --type=gpu-process' },
]
const LOG_LINE = '[2026-12-13T01:23:01.000Z] [INFO] [pty] Spawning PTY for session s1'
const FILE = 'test-results/x/launch-stall-ccc-e2e-AbC123.json'

/** Stand-in calls: a press that never answers, main that answers, a renderer that never does; what is kept and each step, recorded. */
function standIns(over: Partial<StallCalls> = {}): { calls: StallCalls; kept: StallReadings[]; steps: string[] } {
  const kept: StallReadings[] = []
  const steps: string[] = []
  const calls: StallCalls = {
    press: () => never(),
    main: async () => 1,
    renderer: () => never(),
    frames: async () => ({ frames: 60, ms: 1000 }),
    processes: async () => PROCESSES,
    appLog: async () => [LOG_LINE],
    keep: (r) => { kept.push(r); return FILE },
    step: (name) => { steps.push(name) },
    ...over,
  }
  return { calls, kept, steps }
}

/** pressOrRead started, its outcome caught as it settles (so a rejection before it is awaited is never unhandled). */
function started(calls: StallCalls, press = 'Escape 1 of 3'): { run: Promise<void>; state: { done: boolean; err: unknown } } {
  const state: { done: boolean; err: unknown } = { done: false, err: undefined }
  const run = pressOrRead(calls, press).then(() => { state.done = true }, (err: unknown) => { state.done = true; state.err = err })
  return { run, state }
}

/** Fake setTimeout and Date only: promises still settle on their own. */
function fakeClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date('2026-12-13T01:23:01.000Z'))
}

describe('pressOrRead: a press that answers changes nothing', () => {
  afterEach(() => { vi.useRealTimers() })

  it('a press that answers gives back its own reading (its time, for a healthy start\'s baseline) and nothing else: no step, no reading, nothing kept, no timer left', async () => {
    fakeClock()
    const read = { main: vi.fn(async () => 1), renderer: vi.fn(async () => 1), frames: vi.fn(async () => 1), processes: vi.fn(async () => PROCESSES), appLog: vi.fn(async () => null), keep: vi.fn(() => FILE) }
    const { calls, steps } = standIns({ press: async () => undefined, ...read })
    await expect(pressOrRead(calls, 'Escape 1 of 3')).resolves.toEqual({ outcome: 'answered', ms: 0, value: undefined })
    for (const [name, fn] of Object.entries(read)) expect(fn, name).not.toHaveBeenCalled()
    expect(steps).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  }, 10_000)

  it('a press that throws is answered too: the helper has always let a failed press go, and gives back what it threw', async () => {
    const keep = vi.fn(() => FILE)
    const { calls, steps } = standIns({ press: async () => { throw new Error('Target page, context or browser has been closed') }, keep })
    await expect(pressOrRead(calls, 'Escape 2 of 3')).resolves.toMatchObject({ outcome: 'threw', error: 'Target page, context or browser has been closed' })
    expect(keep).not.toHaveBeenCalled()
    expect(steps).toEqual([])
  }, 10_000)

  it('a press that answers just inside its limit yields nothing, and nothing is read after it', async () => {
    fakeClock()
    const keep = vi.fn(() => FILE)
    const { calls, steps } = standIns({ press: () => new Promise((r) => { setTimeout(r, PRESS_ANSWER_MS - 1) }), keep })
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS - 1)
    await s.run
    expect(s.state).toEqual({ done: true, err: undefined })
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    expect(keep).not.toHaveBeenCalled()
    expect(steps).toEqual([])
  }, 10_000)
})

describe('pressOrRead: a press that never answers', () => {
  beforeEach(() => { fakeClock() })
  afterEach(() => { vi.useRealTimers() })

  it('names the step at its limit, takes every reading at once, keeps them, and throws LaunchStallError with the step and a one-line summary', async () => {
    const { calls, kept, steps } = standIns()
    const s = started(calls, 'Escape 3 of 3')
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS - 1)
    expect(s.state.done).toBe(false)
    expect(steps).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(steps).toEqual([STALL_STEP])
    // The readings run side by side: the one that never answers ends them at one limit, not four.
    await vi.advanceTimersByTimeAsync(READING_LIMIT_MS)
    await s.run
    const err = s.state.err as LaunchStallError
    expect(err).toBeInstanceOf(LaunchStallError)
    expect(err).toBeInstanceOf(Error)
    expect(err.name).toBe('LaunchStallError')
    expect(err.step).toBe('escape unanswered')
    expect(err.file).toBe(FILE)
    expect(kept).toEqual([err.readings])
    expect(err.readings).toEqual({
      step: 'escape unanswered',
      press: 'Escape 3 of 3',
      pressLimitMs: 10_000,
      readingLimitMs: 5_000,
      pressedAt: '2026-12-13T01:23:01.000Z',
      at: '2026-12-13T01:23:11.000Z',
      main: { outcome: 'answered', ms: 0, value: 1 },
      renderer: { outcome: 'no answer', ms: 5_000 },
      frames: { outcome: 'answered', ms: 0, value: { frames: 60, ms: 1000 } },
      pressLate: { outcome: 'no answer', ms: 15_000 },
      processes: { outcome: 'answered', ms: 0, value: PROCESSES },
      appLog: { outcome: 'answered', ms: 0, value: [LOG_LINE] },
    })
    expect(err.summary).toBe(`main answered in 0 ms; renderer no answer in 5000 ms; frames: 60 in 1000 ms; press: still unanswered at 15000 ms; 3 processes: main responding, renderer, gpu-process; app log 1 line read; readings in ${FILE}`)
    expect(err.message).toBe(`launch step "escape unanswered" (Escape 3 of 3: no answer in 10000 ms): ${err.summary}`)
    expect(err.message).not.toMatch(/[\r\n]/)
    // The summary holds no log text: the log's lines are in the kept file only.
    expect(err.message).not.toContain('Spawning PTY')
  }, 10_000)

  it('no reading can hang: each reading and the keep that never answer come back at their own limit, and the error still comes', async () => {
    const { calls, steps } = standIns({ main: () => never(), frames: () => never(), processes: () => never(), appLog: () => never(), keep: () => never() })
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    expect(steps).toEqual([STALL_STEP])
    expect(s.state.done).toBe(false)
    await vi.advanceTimersByTimeAsync(READING_LIMIT_MS)
    await s.run
    const err = s.state.err as LaunchStallError
    expect(err).toBeInstanceOf(LaunchStallError)
    for (const k of ['main', 'renderer', 'frames', 'processes', 'appLog'] as const) expect(err.readings[k], k).toEqual({ outcome: 'no answer', ms: 5_000 })
    expect(err.file).toBeNull()
    expect(err.summary).toBe('main no answer in 5000 ms; renderer no answer in 5000 ms; frames no answer in 5000 ms; press: still unanswered at 15000 ms; process list no answer in 5000 ms; app log no answer in 5000 ms; readings not kept (no answer in 5000 ms)')
    expect(vi.getTimerCount()).toBe(0)
  }, 10_000)

  it('a reading that throws is kept as thrown, on one line, and the others are still read', async () => {
    const { calls } = standIns({
      main: async () => { throw new Error('electronApplication.evaluate: Target closed\nCall log:\n  - waiting') },
      processes: () => { throw new Error('the app has no main process id') },
      appLog: async () => null,
      keep: () => { throw new Error('EACCES: permission denied') },
    })
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    await s.run
    const err = s.state.err as LaunchStallError
    expect(err.readings.main).toEqual({ outcome: 'threw', ms: 0, error: 'electronApplication.evaluate: Target closed Call log: - waiting' })
    expect(err.readings.processes).toEqual({ outcome: 'threw', ms: 0, error: 'the app has no main process id' })
    expect(err.readings.appLog).toEqual({ outcome: 'answered', ms: 0, value: null })
    expect(err.file).toBeNull()
    expect(err.summary).toBe('main threw in 0 ms (electronApplication.evaluate: Target closed Call log: - waiting); renderer no answer in 5000 ms; frames: 60 in 1000 ms; press: still unanswered at 15000 ms; process list threw in 0 ms (the app has no main process id); no app log; readings not kept (EACCES: permission denied)')
  }, 10_000)

  it('names at most twelve processes in the summary, and says how many more', async () => {
    const many: AppProcess[] = Array.from({ length: 15 }, (_, i) => ({ pid: 200 + i, ppid: 100, kind: 'cmd.exe', state: null, args: 'cmd.exe' }))
    const { calls } = standIns({ processes: async () => many })
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    await s.run
    expect((s.state.err as LaunchStallError).summary).toContain(`15 processes: ${Array(12).fill('cmd.exe').join(', ')}, 3 more; `)
  }, 10_000)
})

describe('pressOrRead: what a reading throws is scrubbed before it is kept or said', () => {
  beforeEach(() => { fakeClock() })
  afterEach(() => { vi.useRealTimers() })

  const DIR = 'C:\\Users\\someone\\AppData\\Local\\Temp\\ccc-e2e-AbC123'
  const scrub = (s: string): string => s.split(DIR).join('<data>').split('someone').join('<user>')

  it('puts every thrown message, the keep\'s too, through the scrub the caller gives: the kept readings, the summary and the error line hold none of the folder', async () => {
    const { calls } = standIns({
      main: async () => { throw new Error(`ENOENT: no such file or directory, open '${DIR}\\debug\\app.log'`) },
      renderer: async () => { throw new Error(`page crashed at ${DIR}\\x`) },
      processes: () => { throw new Error(`spawn ${DIR}\\x.exe ENOENT`) },
      appLog: async () => { throw new Error('EPERM for someone') },
      keep: () => { throw new Error(`EACCES: permission denied, mkdir '${DIR}\\out'`) },
      scrub,
    })
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    await s.run
    const err = s.state.err as LaunchStallError
    expect(err).toBeInstanceOf(LaunchStallError)
    expect(err.readings.main).toEqual({ outcome: 'threw', ms: 0, error: "ENOENT: no such file or directory, open '<data>\\debug\\app.log'" })
    expect(err.readings.processes).toEqual({ outcome: 'threw', ms: 0, error: 'spawn <data>\\x.exe ENOENT' })
    expect(err.readings.appLog).toEqual({ outcome: 'threw', ms: 0, error: 'EPERM for <user>' })
    expect(err.summary).toContain("readings not kept (EACCES: permission denied, mkdir '<data>\\out')")
    for (const text of [JSON.stringify(err.readings), err.summary, err.message]) {
      expect(text).not.toContain('someone')
      expect(text).not.toContain('ccc-e2e-AbC123')
    }
  }, 10_000)

  it('without a scrub the messages are kept as they are', async () => {
    const { calls } = standIns({ main: async () => { throw new Error('plain failure') } })
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    await s.run
    expect((s.state.err as LaunchStallError).readings.main).toEqual({ outcome: 'threw', ms: 0, error: 'plain failure' })
  }, 10_000)
})

describe('stallSummary: what main\'s and the renderer\'s answers say about the input path', () => {
  const readingsOf = (main: unknown, renderer: unknown): StallReadings => ({
    step: STALL_STEP,
    press: 'Escape 1 of 3',
    pressLimitMs: 10_000,
    readingLimitMs: 5_000,
    pressedAt: '2026-12-13T01:23:01.000Z',
    at: '2026-12-13T01:23:11.000Z',
    main: { outcome: 'answered', ms: 3, value: main },
    renderer: { outcome: 'answered', ms: 2, value: renderer },
    frames: { outcome: 'answered', ms: 1000, value: { frames: 0, ms: 1000 } },
    pressLate: { outcome: 'no answer', ms: 15_000 },
    processes: { outcome: 'answered', ms: 1, value: PROCESSES },
    appLog: { outcome: 'answered', ms: 1, value: null },
  })

  it('words a window\'s state: visible or hidden, minimized, focused or not, one window to a clause', () => {
    expect(windowWords({ windows: [{ visible: true, minimized: false, focused: true }] })).toBe('1 window: visible, focused')
    expect(windowWords({ windows: [{ visible: false, minimized: true, focused: false }, { visible: true, minimized: false, focused: false }] }))
      .toBe('2 windows: hidden, minimized, not focused | visible, not focused')
    expect(windowWords({ windows: [] })).toBe('no window')
    const six = Array.from({ length: 6 }, () => ({ visible: true, minimized: false, focused: false }))
    expect(windowWords({ windows: six })).toBe(`6 windows: ${Array(4).fill('visible, not focused').join(' | ')} | 2 more`)
  })

  it('words a page\'s state by its visibility, then document.hasFocus() when it was read, and any dialog open; a `focused` field is not hasFocus and is left out', () => {
    expect(pageWords({ visibility: 'visible' })).toBe('page visible')
    expect(pageWords({ visibility: 'hidden' })).toBe('page hidden')
    // An answer that still carries a focus field is worded without it, never as `focused` or `not focused`.
    expect(pageWords({ visibility: 'visible', focused: true })).toBe('page visible')
    expect(pageWords({ visibility: 'visible', focused: false })).toBe('page visible')
    // SD38: hasFocus is read and said as read. Playwright emulates the page's focus, so true says little; false would say the emulation was off.
    expect(pageWords({ visibility: 'visible', hasFocus: true })).toBe('page visible, hasFocus true')
    expect(pageWords({ visibility: 'visible', hasFocus: false })).toBe('page visible, hasFocus false')
    expect(pageWords({ visibility: 'visible', hasFocus: true, dialogs: 0 })).toBe('page visible, hasFocus true')
    expect(pageWords({ visibility: 'visible', hasFocus: true, dialogs: 1 })).toBe('page visible, hasFocus true, 1 dialog open')
    expect(pageWords({ visibility: 'visible', hasFocus: 'x', dialogs: 2 })).toBe('page visible, 2 dialogs open')
  })

  it('words a window\'s bounds when main read them, and a page still loading or crashed (SD38)', () => {
    const bounds = { x: -10000, y: -10000, width: 1280, height: 800 }
    expect(windowWords({ windows: [{ visible: true, minimized: false, focused: false, bounds }] })).toBe('1 window: visible, not focused, at -10000,-10000 1280x800')
    expect(windowWords({ windows: [{ visible: true, minimized: false, focused: false, bounds, loading: true, crashed: true }] }))
      .toBe('1 window: visible, not focused, at -10000,-10000 1280x800, loading, crashed')
    expect(windowWords({ windows: [{ visible: true, minimized: false, focused: false, bounds: { x: 'a' }, loading: false, crashed: false }] })).toBe('1 window: visible, not focused')
  })

  it('says nothing for an answer of another shape, and never throws on one', () => {
    for (const v of [1, null, undefined, 'x', [], { windows: 'x' }, {}]) expect(windowWords(v), String(v)).toBe('')
    expect(windowWords({ windows: [null, 5] })).toBe('2 windows: ? | ?')
    for (const v of [1, null, undefined, 'x', {}, { visibility: 5 }, { visibility: 5, focused: true }, { focused: true }]) expect(pageWords(v), String(v)).toBe('')
  })

  it('puts both in the one-line summary, beside whether each answered, so an input that was not acknowledged can be told apart', () => {
    const line = stallSummary(readingsOf({ windows: [{ visible: false, minimized: true, focused: false }] }, { visibility: 'hidden' }))
    expect(line).toBe('main answered in 3 ms (1 window: hidden, minimized, not focused); renderer answered in 2 ms (page hidden); frames: 0 in 1000 ms; press: still unanswered at 15000 ms; 3 processes: main responding, renderer, gpu-process; no app log')
    // An answer with no state in it reads as before, with the frames and the press's late watch.
    expect(stallSummary(readingsOf(1, 1))).toBe('main answered in 3 ms; renderer answered in 2 ms; frames: 0 in 1000 ms; press: still unanswered at 15000 ms; 3 processes: main responding, renderer, gpu-process; no app log')
  })

  it('SD38: says where the key stopped, what the page did in the last 10 s, its frames and when the press answered, in that order, on one line', () => {
    const p = Date.parse('2026-12-13T01:23:01.000Z')
    const main = { windows: [{ visible: true, minimized: false, focused: false, bounds: { x: -10000, y: -10000, width: 1280, height: 800 } }] }
    const page = { visibility: 'visible', hasFocus: true, dialogs: 0, watch: { installedAt: p - 3000, keys: [], longTaskObserver: true, longTasks: [], visibility: [] } }
    const line = stallSummary(readingsOf(main, page))
    expect(line).toBe('main answered in 3 ms (1 window: visible, not focused, at -10000,-10000 1280x800); renderer answered in 2 ms (page visible, hasFocus true); '
      + 'keys: page none; long tasks: none in the last 10000 ms; frames: 0 in 1000 ms; press: still unanswered at 15000 ms; '
      + '3 processes: main responding, renderer, gpu-process; no app log')
    expect(line).not.toMatch(/[\r\n]/)
  })
})

describe('SD38: keyWords and pageWatchWords, where the key stopped and what the page was doing', () => {
  const p = Date.parse('2026-12-13T01:23:01.000Z')
  const k = (type: string, at: number, extra: Partial<KeySeen> = {}): KeySeen => ({ type, key: 'Escape', at: p + at, ...extra })
  const watchOf = (keys: KeySeen[], extra: Record<string, unknown> = {}) => ({ watch: { installedAt: p - 3000, keys, longTaskObserver: true, longTasks: [], visibility: [], ...extra } })

  it('names each key the page saw, with its time from the press, by its capture listener', () => {
    const page = watchOf([k('keydown', 3, { phase: 'capture' }), k('keydown', 3, { phase: 'bubble', prevented: false }), k('keyup', 5, { phase: 'capture' }), k('keyup', 5, { phase: 'bubble', prevented: false })])
    expect(keyWords(page, p)).toBe('keys: page keydown +3 ms, keyup +5 ms')
  })

  it('says none for a watch that saw no key, no watch for one that was not there (not installed, or the page reloaded), and nothing for an answer of another shape', () => {
    expect(keyWords(watchOf([]), p)).toBe('keys: page none')
    expect(keyWords({ visibility: 'visible', watch: null }, p)).toBe('keys: page no watch')
    expect(keyWords(1, p)).toBe('')
    expect(keyWords(undefined, p)).toBe('')
  })

  it('says a keydown that never reached the window\'s bubble listener (stopped or held in a handler), and one a handler prevented', () => {
    expect(keyWords(watchOf([k('keydown', 3, { phase: 'capture' })]), p)).toBe('keys: page keydown +3 ms (did not bubble)')
    expect(keyWords(watchOf([k('keydown', 3, { phase: 'capture' }), k('keydown', 9, { phase: 'bubble', prevented: true })]), p))
      .toBe('keys: page keydown +3 ms (prevented)')
  })

  it('words the long tasks of the last 10 s, whether they could be observed, and the visibility changes since load', () => {
    expect(pageWatchWords(watchOf([]))).toBe('long tasks: none in the last 10000 ms')
    expect(pageWatchWords(watchOf([], { longTasks: [{ start: p - 4000, ms: 812 }, { start: p - 900, ms: 120 }] }))).toBe('long tasks: 2 in the last 10000 ms, longest 812 ms')
    expect(pageWatchWords(watchOf([], { longTaskObserver: false }))).toBe('long tasks: not observable')
    expect(pageWatchWords(watchOf([], { visibility: [{ state: 'hidden', at: p - 50 }, { state: 'visible', at: p - 10 }] })))
      .toBe('long tasks: none in the last 10000 ms, visibility changed 2 times since load, last visible')
    for (const v of [undefined, null, 1, {}, { watch: null }, { watch: 5 }]) expect(pageWatchWords(v), String(v)).toBe('')
    expect(LONG_TASK_WINDOW_MS).toBe(10_000)
  })
})

describe('SD38: pressOrRead, the readings that decide each hypothesis', () => {
  beforeEach(() => { fakeClock() })
  afterEach(() => { vi.useRealTimers() })
  const P = Date.parse('2026-12-13T01:23:01.000Z')

  it('gives the renderer the press\'s start and main nothing (main is no key witness), counts the page\'s frames, and races the same press on beside the readings', async () => {
    const main = vi.fn(async () => ({ windows: [] }))
    const renderer = vi.fn(async (_at: number) => ({ visibility: 'visible' }))
    const frames = vi.fn(async () => ({ frames: 0, ms: FRAME_WINDOW_MS }))
    const { calls } = standIns({ main, renderer, frames })
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    await s.run
    const err = s.state.err as LaunchStallError
    // Main reads its windows and its switch (readMainState), never keys: its before-input-event watch was dropped, so it is given no time.
    expect(main).toHaveBeenCalledTimes(1)
    expect(main).toHaveBeenCalledWith()
    expect(renderer).toHaveBeenCalledWith(P)
    expect(frames).toHaveBeenCalledTimes(1)
    expect(err.readings.pressedAt).toBe('2026-12-13T01:23:01.000Z')
    expect(err.pressedAt).toBe(P)
    expect(err.readings.frames).toEqual({ outcome: 'answered', ms: 0, value: { frames: 0, ms: 1000 } })
    expect(err.readings.pressLate).toEqual({ outcome: 'no answer', ms: 15_000 })
    expect(vi.getTimerCount()).toBe(0)
  }, 10_000)

  it('a press that answers after its limit, while the readings are taken, is kept as pressLate with its time from the press\'s start; the start still fails', async () => {
    const { calls } = standIns({ press: () => new Promise((r) => { setTimeout(r, 12_000) }) })
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    await s.run
    const err = s.state.err as LaunchStallError
    expect(err).toBeInstanceOf(LaunchStallError)
    expect(err.readings.pressLate).toEqual({ outcome: 'answered', ms: 12_000, value: undefined })
    expect(err.summary).toContain('; press: answered at 12000 ms; ')
  }, 10_000)

  it('a press that throws after its limit is kept as thrown, its message scrubbed', async () => {
    const { calls } = standIns({
      press: () => new Promise((_ok, no) => { setTimeout(() => no(new Error('closed at C:\\Users\\someone\\x')), 11_000) }),
      scrub: (t) => t.split('someone').join('<user>'),
    })
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    await s.run
    const err = s.state.err as LaunchStallError
    expect(err.readings.pressLate).toEqual({ outcome: 'threw', ms: 11_000, error: 'closed at C:\\Users\\<user>\\x' })
    expect(err.summary).toContain('; press: threw at 11000 ms (closed at C:\\Users\\<user>\\x); ')
  }, 10_000)

  it('settleStall keeps when the press finally settled (after the close it rejects), from the press\'s start, and keeps the readings again', async () => {
    let fail: (e: Error) => void = () => {}
    const { calls, kept } = standIns({ press: () => new Promise((_ok, no) => { fail = no }) })
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    await s.run
    const err = s.state.err as LaunchStallError
    expect(kept).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(15_000)
    fail(new Error('Target page, context or browser has been closed'))
    const done = settleStall(err, calls.keep, SETTLE_LIMIT_MS)
    await vi.advanceTimersByTimeAsync(0)
    await done
    expect(err.readings.pressFinally).toEqual({ outcome: 'threw', ms: 30_000, error: 'Target page, context or browser has been closed' })
    expect(kept).toHaveLength(2)
    expect(kept[1].pressFinally).toEqual(err.readings.pressFinally)
    expect(vi.getTimerCount()).toBe(0)
  }, 10_000)

  it('settleStall: a press that never settles is no answer at the settle limit, and a keep that throws or hangs never throws from it', async () => {
    const { calls } = standIns()
    const s = started(calls)
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS + READING_LIMIT_MS)
    await s.run
    const err = s.state.err as LaunchStallError
    const done = settleStall(err, () => never(), SETTLE_LIMIT_MS)
    await vi.advanceTimersByTimeAsync(2 * SETTLE_LIMIT_MS)
    await expect(done).resolves.toBe(err.readings)
    expect(err.readings.pressFinally).toEqual({ outcome: 'no answer', ms: 17_000 })
    const again = settleStall(err, () => { throw new Error('EACCES') }, SETTLE_LIMIT_MS)
    await vi.advanceTimersByTimeAsync(SETTLE_LIMIT_MS)
    await expect(again).resolves.toBe(err.readings)
    expect(vi.getTimerCount()).toBe(0)
  }, 10_000)
})

describe('SD38: the page\'s watch and main\'s read (run in the page and in main; here against stand-in globals)', () => {
  type Listener = { target: string; type: string; capture: boolean; fn: (e: Record<string, unknown>) => void }
  let listeners: Listener[]
  let observed: unknown
  let observerCallback: ((list: { getEntries(): Array<{ startTime: number; duration: number }> }) => void) | undefined
  const doc = { visibilityState: 'visible', hasFocus: () => true, activeElement: { tagName: 'BODY' } as { tagName: string } | null, dialogs: 0 }
  const pageState = (): Record<string, unknown> => (window as unknown as { __cccStallWatch: Record<string, unknown> }).__cccStallWatch

  beforeEach(() => {
    fakeClock()
    listeners = []
    observed = undefined
    observerCallback = undefined
    doc.visibilityState = 'visible'
    doc.dialogs = 0
    vi.stubGlobal('window', { addEventListener: (type: string, fn: Listener['fn'], capture?: boolean) => { listeners.push({ target: 'window', type, capture: capture === true, fn }) } })
    vi.stubGlobal('document', {
      get visibilityState() { return doc.visibilityState },
      hasFocus: () => doc.hasFocus(),
      get activeElement() { return doc.activeElement },
      querySelectorAll: (sel: string) => ({ length: /dialog/.test(sel) ? doc.dialogs : 0 }),
      addEventListener: (type: string, fn: Listener['fn']) => { listeners.push({ target: 'document', type, capture: false, fn }) },
    })
    vi.stubGlobal('PerformanceObserver', class {
      constructor(cb: typeof observerCallback) { observerCallback = cb }
      observe(o: unknown): void { observed = o }
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    delete (globalThis as { __cccStallWatch?: unknown }).__cccStallWatch
  })

  const fire = (type: string, capture: boolean, e: Record<string, unknown>) => {
    for (const l of listeners.filter((x) => x.target === 'window' && x.type === type && x.capture === capture)) l.fn({ type, ...e })
  }

  it('installs once, at load: keydown and keyup listeners on the window in the capture phase and in the bubble phase, a visibility listener, a buffered long-task observer', () => {
    expect(installPageWatch()).toBe('installed')
    expect(installPageWatch()).toBe('already')
    expect(listeners.filter((l) => l.target === 'window').map((l) => `${l.type}:${l.capture ? 'capture' : 'bubble'}`).sort()).toEqual(['keydown:bubble', 'keydown:capture', 'keyup:bubble', 'keyup:capture'])
    expect(listeners.filter((l) => l.target === 'document').map((l) => l.type)).toEqual(['visibilitychange'])
    expect(observed).toEqual({ type: 'longtask', buffered: true })
    expect(pageState().longTaskObserver).toBe(true)
  })

  it('keeps each key\'s type, phase and time, a named key by its name and any printable key as `char`: a typed character is never kept', () => {
    installPageWatch()
    const at = Date.now()
    fire('keydown', true, { key: 'Escape' })
    fire('keydown', false, { key: 'Escape', defaultPrevented: true })
    for (const key of ['Q', 'é', 'ArrowUp', '😀', '']) fire('keyup', true, { key })
    const keys = pageState().keys as KeySeen[]
    expect(keys).toEqual([
      { type: 'keydown', key: 'Escape', at, phase: 'capture' },
      { type: 'keydown', key: 'Escape', at, phase: 'bubble', prevented: true },
      { type: 'keyup', key: 'char', at, phase: 'capture' },
      { type: 'keyup', key: 'char', at, phase: 'capture' },
      { type: 'keyup', key: 'ArrowUp', at, phase: 'capture' },
      { type: 'keyup', key: 'char', at, phase: 'capture' },
      { type: 'keyup', key: 'char', at, phase: 'capture' },
    ])
    expect(JSON.stringify(keys)).not.toMatch(/"Q"|é|😀/)
  })

  it('keeps each long task by its start (epoch ms) and length, and each visibility change; a browser with no long-task observer is said, not thrown', () => {
    installPageWatch()
    observerCallback!({ getEntries: () => [{ startTime: 1000.4, duration: 812.6 }] })
    expect(pageState().longTasks).toEqual([{ start: Math.round(performance.timeOrigin + 1000.4), ms: 813 }])
    doc.visibilityState = 'hidden'
    for (const l of listeners.filter((x) => x.type === 'visibilitychange')) l.fn({})
    expect(pageState().visibility).toEqual([{ state: 'hidden', at: Date.now() }])
    delete (window as unknown as { __cccStallWatch?: unknown }).__cccStallWatch
    vi.stubGlobal('PerformanceObserver', class { observe(): void { throw new Error('not supported') } })
    expect(installPageWatch()).toBe('installed')
    expect(pageState().longTaskObserver).toBe(false)
  })

  it('readPageState: the page\'s visibility, hasFocus, active element and dialogs, its keys since the press and its long tasks of the last 10 s', () => {
    expect(readPageState({ pressedAt: 0, windowMs: LONG_TASK_WINDOW_MS, slackMs: KEY_SLACK_MS })).toEqual({ visibility: 'visible', hasFocus: true, active: 'body', dialogs: 0, watch: null })
    installPageWatch()
    const now = Date.now()
    const w = pageState() as { keys: KeySeen[]; longTasks: Array<{ start: number; ms: number }> }
    w.keys.push({ type: 'keydown', key: 'Escape', at: now - 5000, phase: 'capture' }, { type: 'keydown', key: 'Escape', at: now - 1010, phase: 'capture' }, { type: 'keyup', key: 'Escape', at: now - 900, phase: 'capture' })
    w.longTasks.push({ start: now - 30_000, ms: 100 }, { start: now - 10_500, ms: 600 }, { start: now - 2_000, ms: 70 })
    doc.dialogs = 1
    doc.activeElement = null
    const got = readPageState({ pressedAt: now - 1000, windowMs: LONG_TASK_WINDOW_MS, slackMs: KEY_SLACK_MS }) as { watch: { keys: KeySeen[]; longTasks: unknown[] }; active: unknown; dialogs: number }
    expect(got.watch.keys.map((x) => x.at)).toEqual([now - 1010, now - 900])
    expect(got.watch.longTasks).toEqual([{ start: now - 10_500, ms: 600 }, { start: now - 2_000, ms: 70 }])
    expect(got.active).toBeNull()
    expect(got.dialogs).toBe(1)
    doc.activeElement = { tagName: 'BODY' }
  })

  it('countFrames counts animation frames for its window: none when no frame comes', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 16))
    const r = countFrames(FRAME_WINDOW_MS)
    await vi.advanceTimersByTimeAsync(FRAME_WINDOW_MS)
    await expect(r).resolves.toEqual({ frames: 62, ms: 1000 })
    vi.stubGlobal('requestAnimationFrame', () => 0)
    const none = countFrames(FRAME_WINDOW_MS)
    await vi.advanceTimersByTimeAsync(FRAME_WINDOW_MS)
    await expect(none).resolves.toEqual({ frames: 0, ms: 1000 })
  })

  it('readMainState reads the windows, their bounds, whether each page is loading or crashed, the contents and the disable-features switch; main keeps no key watch', () => {
    // Main is no witness of the press: Electron's before-input-event never fired for Playwright's keys in 479 healthy starts of the SD38 stress
    // run (Playwright sends them through DevTools, past it), so a main-process key watch would only ever say none.
    const win = (bounds: { x: number; y: number; width: number; height: number }) => ({
      isVisible: () => true, isMinimized: () => false, isFocused: () => false, getBounds: () => bounds,
      webContents: { isLoading: () => false, isCrashed: () => false },
    })
    const electron: MainElectron = {
      app: { commandLine: { getSwitchValue: (name: string) => (name === 'disable-features' ? 'PaintHolding,Translate' : '') } },
      BrowserWindow: { getAllWindows: () => [win({ x: -10000, y: -10000, width: 1280, height: 800 })] },
      webContents: { getAllWebContents: () => [{ getType: () => 'window' }] },
    }
    expect(readMainState(electron)).toEqual({
      windows: [{ visible: true, minimized: false, focused: false, bounds: { x: -10000, y: -10000, width: 1280, height: 800 }, loading: false, crashed: false }],
      contents: ['window'],
      disableFeatures: 'PaintHolding,Translate',
    })
    expect(STALL_MODULE).not.toMatch(/\.on\(\s*'before-input-event'/)
    expect(STALL_MODULE).not.toContain('installMainWatch')
  })
})

describe('bounded: a call with a limit of its own', () => {
  beforeEach(() => { fakeClock() })
  afterEach(() => { vi.useRealTimers() })

  it('answers what the call answers, with its time, and leaves no timer', async () => {
    const r = bounded(() => new Promise<string>((ok) => { setTimeout(() => ok('yes'), 1_200) }), 5_000)
    await vi.advanceTimersByTimeAsync(1_200)
    await expect(r).resolves.toEqual({ outcome: 'answered', ms: 1_200, value: 'yes' })
    expect(vi.getTimerCount()).toBe(0)
  }, 10_000)

  it('reads a call that throws, before or after it gives a promise, as thrown', async () => {
    await expect(bounded(() => { throw new Error('at once') }, 5_000)).resolves.toEqual({ outcome: 'threw', ms: 0, error: 'at once' })
    await expect(bounded(async () => { throw new Error('later') }, 5_000)).resolves.toEqual({ outcome: 'threw', ms: 0, error: 'later' })
  }, 10_000)

  it('a call that never answers comes back as no answer at its limit, and its late answer changes nothing', async () => {
    let late = false
    const r = bounded(() => new Promise<string>((ok) => { setTimeout(() => { late = true; ok('late') }, 6_000) }), 5_000)
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(r).resolves.toEqual({ outcome: 'no answer', ms: 5_000 })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(late).toBe(true)
    await expect(r).resolves.toEqual({ outcome: 'no answer', ms: 5_000 })
  }, 10_000)

  it('puts a thrown message through the scrub it is given before it is cut to its length, so a cut cannot leave a part of what the scrub would take', async () => {
    await expect(bounded(() => { throw new Error('open C:\\Users\\someone\\x') }, 5_000, (s) => s.replace('someone', '<user>')))
      .resolves.toEqual({ outcome: 'threw', ms: 0, error: 'open C:\\Users\\<user>\\x' })
    const long = `${'a'.repeat(290)}LONGLONGLONGtail`
    await expect(bounded(async () => { throw new Error(long) }, 5_000, (s) => s.replace('LONGLONGLONG', '#')))
      .resolves.toEqual({ outcome: 'threw', ms: 0, error: `${'a'.repeat(290)}#tail` })
  }, 10_000)

  it('a scrub that throws leaves nothing of the message: the reading says the scrub failed, never the path it could not clean', async () => {
    const r = await bounded(() => { throw new Error('open C:\\Users\\someone\\x') }, 5_000, () => { throw new Error('the scrub broke') })
    expect(r).toEqual({ outcome: 'threw', ms: 0, error: '[scrub failed]' })
    expect(JSON.stringify(r)).not.toContain('someone')
    // The same for a call that throws after it gave a promise.
    const later = await bounded(async () => { throw new Error('open C:\\Users\\someone\\y') }, 5_000, () => { throw new Error('the scrub broke') })
    expect(later).toEqual({ outcome: 'threw', ms: 0, error: '[scrub failed]' })
    expect(JSON.stringify(later)).not.toContain('someone')
  }, 10_000)
})

describe('the app\'s processes: what each is, its state, and only the app\'s', () => {
  const same = (s: string): string => s

  it('names main by its id, an Electron child by its --type, any other by its program', () => {
    expect(processKind('"C:\\a\\electron.exe" D:\\r\\out\\main\\index.js', 100, 100)).toBe('main')
    expect(processKind('"C:\\a\\electron.exe" --type=renderer --user-data-dir=x', 101, 100)).toBe('renderer')
    expect(processKind('/a/Electron Helper (GPU) --type=gpu-process --x', 102, 100)).toBe('gpu-process')
    expect(processKind('"C:\\a\\electron.exe" --type=utility --utility-sub-type=network.mojom.NetworkService --lang=en', 103, 100)).toBe('utility network.mojom.NetworkService')
    expect(processKind('"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo', 104, 100)).toBe('pwsh.exe')
    expect(processKind('C:\\Windows\\System32\\conhost.exe 0x4', 105, 100)).toBe('conhost.exe')
    expect(processKind('/bin/zsh -l', 106, 100)).toBe('zsh')
    expect(processKind('', 107, 100)).toBe('?')
  })

  it('keeps main and every process under it, never its parent or a sibling, and stops on a loop', () => {
    const rows = [
      { pid: 1, ppid: 0 }, { pid: 100, ppid: 1 }, { pid: 101, ppid: 100 }, { pid: 110, ppid: 101 }, { pid: 120, ppid: 1 },
      { pid: 7, ppid: 8 }, { pid: 8, ppid: 7 },
    ]
    expect(processTree(rows, 100).map((r) => r.pid)).toEqual([100, 101, 110])
    expect(processTree(rows, 7).map((r) => r.pid)).toEqual([7, 8])
    expect(processTree(rows, 999)).toEqual([])
  })

  it('reads the Windows list: a window that answers or not, suspended when every thread is, the command line scrubbed and cut', () => {
    const json = JSON.stringify([
      { pid: 100, ppid: 1, args: '"C:\\a\\electron.exe" C:\\Users\\someone\\r\\out\\main\\index.js', responding: true, threads: 'Wait:UserRequest=20 Running=1' },
      { pid: 101, ppid: 100, args: '"C:\\a\\electron.exe" --type=renderer', responding: null, threads: 'Wait:Suspended=14' },
      { pid: 102, ppid: 100, args: '"C:\\a\\electron.exe" --type=gpu-process', responding: null, threads: 'Wait:UserRequest=9' },
      { pid: 103, ppid: 100, args: `"C:\\a\\conhost.exe" ${'x'.repeat(500)}`, responding: false, threads: null },
      { pid: 120, ppid: 1, args: 'other.exe', responding: true, threads: 'Running=1' },
    ])
    const rows = appProcessRows(parseWindowsRows(json), 100, (s) => s.replace('C:\\Users\\someone', '<home>'))
    expect(rows.map((r) => [r.pid, r.kind, r.state])).toEqual([[100, 'main', 'responding'], [101, 'renderer', 'suspended'], [102, 'gpu-process', null], [103, 'conhost.exe', 'not responding']])
    expect(rows[0].args).toBe('"C:\\a\\electron.exe" <home>\\r\\out\\main\\index.js')
    expect(rows[0].threads).toBe('Wait:UserRequest=20 Running=1')
    expect(rows[3].args).toHaveLength(300)
    expect(rows[3].threads).toBeUndefined()
    // PowerShell writes a list of one as the object itself.
    expect(parseWindowsRows(JSON.stringify({ pid: 100, ppid: 1, args: 'electron.exe', responding: true, threads: 'Running=1' }))).toHaveLength(1)
    expect(parseWindowsRows('')).toEqual([])
  })

  it('reads ps\'s list on Linux and macOS, its STAT as the state', () => {
    const text = [
      '    1     0 Ss   /sbin/init',
      '  100     1 Sl   /r/node_modules/electron/dist/electron /r/out/main/index.js',
      '  101   100 S    /r/node_modules/electron/dist/electron --type=renderer',
      '  102   100 D    /r/node_modules/electron/dist/electron --type=gpu-process',
      '  103   100 Z    ',
      '',
    ].join('\n')
    expect(appProcessRows(parsePosixRows(text), 100, same).map((r) => [r.pid, r.kind, r.state])).toEqual([[100, 'main', 'Sl'], [101, 'renderer', 'S'], [102, 'gpu-process', 'D'], [103, '?', 'Z']])
  })
})

describe('the app log\'s tail', () => {
  it('drops the first line of a cut read, and empty lines, keeps the last lines asked for, each scrubbed', () => {
    const text = 'rtial line\n[a] one\n\n[b] two\r\n[c] three\n'
    expect(logTail(text, true, 10, (s) => s.toUpperCase())).toEqual(['[A] ONE', '[B] TWO', '[C] THREE'])
    expect(logTail(text, true, 2, (s) => s)).toEqual(['[b] two', '[c] three'])
    expect(logTail(text, false, 10, (s) => s)).toEqual(['rtial line', '[a] one', '[b] two', '[c] three'])
  })
})

describe('tests/e2e/helpers/electron-app.ts: every Escape press of a start goes through pressOrRead', () => {
  const helper = readFileSync(resolve(__dirname, '../e2e/helpers/electron-app.ts'), 'utf8')
  const fn = helper.slice(helper.indexOf('export async function launchIsolatedApp'), helper.indexOf('export async function closeIsolatedApp'))

  it('presses through pressOrRead once the shell has drawn and before the start is ready, never Playwright\'s press alone', () => {
    expect(fn).toMatch(/await pressOrRead\(/)
    expect(fn).not.toMatch(/keyboard\.press\(/)
    expect(fn.indexOf("reach('shell')")).toBeGreaterThan(0)
    expect(fn.indexOf("reach('shell')")).toBeLessThan(fn.indexOf('pressOrRead('))
    expect(fn.indexOf('pressOrRead(')).toBeLessThan(fn.indexOf("reach('ready')"))
  })

  it('gives it the press, main\'s and the renderer\'s answer with their state, the app\'s processes and log, the scrub, and the probe\'s step', () => {
    expect(helper).toContain("press: () => page.keyboard.press('Escape'),")
    // Main's window state (readMainState: visible, minimized, focused, bounds, the disable-features switch) and the page's (readPageState:
    // visibility, hasFocus, the keys it saw since the press, its long tasks): not a bare 1.
    expect(helper).toContain('main: () => app.evaluate(readMainState),')
    expect(helper).toContain('renderer: (pressedAt) => page.evaluate(readPageState, { pressedAt, windowMs: LONG_TASK_WINDOW_MS, slackMs: KEY_SLACK_MS }),')
    expect(helper).toContain('frames: () => page.evaluate(countFrames, FRAME_WINDOW_MS),')
    expect(helper).not.toContain('app.evaluate(() => 1)')
    expect(helper).not.toContain('page.evaluate(() => 1)')
    expect(helper).toContain('processes: () => appProcesses(app.process().pid, READING_LIMIT_MS, clean),')
    expect(helper).toContain("appLog: () => appLogTail(path.join(dataDir, 'debug', 'app.log'), clean),")
    expect(helper).toContain('scrub: clean,')
    expect(helper).toContain('step: reach,')
  })

  it('SD38: installs the page\'s watch at load (after the page loaded, before the shell is waited for), bounded, so a start that finishes is the same; nothing is installed in main', () => {
    const loaded = fn.indexOf("reach('loaded')")
    const shell = fn.indexOf("page.waitForSelector('[data-tour=\"new-config\"]'")
    const call = 'await bounded(() => page.evaluate(installPageWatch), READING_LIMIT_MS)'
    expect(fn.indexOf(call), call).toBeGreaterThan(loaded)
    expect(fn.indexOf(call), call).toBeLessThan(shell)
    expect(loaded).toBeGreaterThan(0)
    expect(helper).not.toContain('installMainWatch')
  })

  it('SD38: after the close of a stalled start, keeps when its press finally settled, before the error is rethrown; each press\'s time goes to the probe', () => {
    const caught = fn.slice(fn.indexOf('} catch (err) {'))
    expect(caught).toMatch(/if \(err instanceof LaunchStallError\) await settleStall\(err, \(r\) => keepStallReadings\(dataDir, r\), SETTLE_LIMIT_MS\)/)
    expect(caught.indexOf('closeIsolatedApp(')).toBeLessThan(caught.indexOf('settleStall('))
    expect(caught.indexOf('settleStall(')).toBeLessThan(caught.indexOf('throw err'))
    expect(fn).toMatch(/const pressed = await pressOrRead\(calls, label\)\s+probe\?\.press\?\.\(label, pressed\)/)
  })

  it('SD38: an experiment\'s Electron arguments go before the app\'s path (Electron reads a -r module only there), and none by default', () => {
    expect(fn).toContain('args: [...(opts?.electronArgs ?? []), APP_PATH, `--user-data-dir=${path.join(dataDir, \'electron-userdata\')}`],')
  })

  it('keeps the readings without a synchronous call: the folder and the file by fs.promises, the path from the test\'s output folder', () => {
    const keep = helper.slice(helper.indexOf('async function keepStallReadings'), helper.indexOf('function stallCalls'))
    expect(keep.length).toBeGreaterThan(0)
    expect(keep).toContain('test.info().outputDir')
    expect(keep).toContain('fs.promises.mkdir(')
    expect(keep).toContain('fs.promises.writeFile(')
    expect(keep).not.toMatch(/Sync\(/)
    // Playwright's outputPath makes the folder with a synchronous mkdir of its own.
    expect(keep).not.toContain('outputPath(')
  })
})

describe('SD38: no doc says main reads keys (its before-input-event watch was dropped: Playwright\'s keys never pass it)', () => {
  const helper = readFileSync(resolve(__dirname, '../e2e/helpers/electron-app.ts'), 'utf8')
  /** A source's comments as prose: each line's comment marker out and its whitespace joined, so a phrase split over two lines still reads. */
  const prose = (src: string): string => src.replace(/\n\s*(?:\/\/|\*)[ \t]?/g, ' ').replace(/\s+/g, ' ')

  it('describes main\'s reading as readMainState reads it (windows, bounds, loading, crashed, contents, the disable-features switch), and gives main no press time', () => {
    for (const [file, text] of [['launch-stall.ts', prose(STALL_MODULE)], ['electron-app.ts', prose(helper)]] as const) {
      expect(text, file).not.toContain('before-input-event gave it')
      expect(text, file).not.toContain('the keys it saw (readMainState')
      expect(text, file).not.toContain('contents, keys, disableFeatures')
      expect(text, file).not.toContain('main and the renderer are given the press')
      expect(text, file).not.toContain('main, the page and this process read the clock apart')
    }
    expect(STALL_MODULE).toMatch(/\n {2}main: \(\) => Promise<unknown>\r?\n/)
  })
})

describe('tests/e2e/remote-app-machine.spec.ts: launchWatch keeps nothing unscrubbed', () => {
  const spec = readFileSync(resolve(__dirname, '../e2e/remote-app-machine.spec.ts'), 'utf8')
  const fn = spec.slice(spec.indexOf('function launchWatch('), spec.indexOf('type Rc1Record'))

  it('writes its record through scrubValue, with a scrub made from the data dir as soon as its first step names it (a failed start\'s dir is removed)', () => {
    expect(fn.length).toBeGreaterThan(0)
    expect(spec).toMatch(/import \{[^}]*\blocalEvidenceScrub\b[^}]*\} from '\.\/helpers\/launch-evidence'/)
    expect(spec).toMatch(/import \{[^}]*\bscrubValue\b[^}]*\} from '\.\/helpers\/launch-evidence'/)
    expect(fn).toMatch(/scrub = localEvidenceScrub\(dir, /)
    expect(fn).toMatch(/Object\.defineProperty\(start, 'toJSON'/)
    expect(fn).toContain('scrubValue(start, scrub)')
  })

  it('is hidden from the record\'s own keys, and a scrub that throws still leaves the readings file written', () => {
    expect(fn).toMatch(/enumerable: false/)
    expect(fn).toMatch(/try \{\s*return scrubValue\(start, scrub\)\s*\} catch/)
  })
})
