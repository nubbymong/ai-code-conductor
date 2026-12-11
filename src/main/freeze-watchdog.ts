// 2.1.3-beta.34 (freeze tracking, item 2): the main thread's JS stack during
// a long stall.
//
// The jank detector can only speak once the loop runs again, and names only
// the operations the app tracks. This watchdog runs in a worker thread
// (freeze-watchdog-worker.cjs, run from its text as first-start-warmup.ts
// runs its worker): the main thread moves a beat counter in shared memory
// every BEAT_MS, and once the beat has been still for 2 s the worker
// captures the main thread's stack through an inspector session (Debugger
// pause, frames read, resume at once), once per stall, at most a few an
// hour, and never leaves the main thread paused. What it sends arrives here
// when the loop runs again; the freeze record takes the capture that fell in
// its stall (takeStackCapture).
//
// Off unless the app is a beta (a prerelease version), and never in a test:
// a unit test, an end-to-end run or a performance-harness run (each named by
// its own environment variable) starts nothing. A frame names a function and
// its script's base name and line, never a folder or a value.
import { Worker } from 'node:worker_threads'
import workerSource from './freeze-watchdog-worker.cjs?raw'
import { logInfo } from './debug-logger'

/** How often the main thread moves the beat. */
export const BEAT_MS = 250

/** The worker's text, run as an eval worker. */
export const FREEZE_WATCHDOG_WORKER_SOURCE: string = workerSource

/** A capture as the freeze record takes it. */
export interface StackCapture {
  /** When the worker captured it (Date.now()). */
  capturedAt: number
  /** How long the beat had been still then. */
  blockedMs: number
  frames?: string[]
  error?: string
}

/** What the watchdog is: 'off' (not started yet), `{ off }` (it was asked to
 *  start and did not, with the reason: a stable build, a test run, or a start
 *  that failed), 'on', or why it cannot capture. */
export type WatchdogState = 'off' | { off: string } | 'on' | { unavailable: string }

/** The environment variables that mark a run under test. */
const TEST_MARKERS = ['VITEST', 'VITEST_WORKER_ID', 'CCC_E2E_DATA_DIR'] as const

/** A beta: a prerelease version ('2.1.3-beta.34', '2.1.3-rc.1'). */
export function isPrereleaseVersion(version: string): boolean {
  return /^\d+\.\d+\.\d+-/.test(String(version ?? ''))
}

/** Why the watchdog may not run, in the words the freeze record uses; null
 *  when it may (a prerelease version, and no test marker). */
export function watchdogOffReason(version: string, env: Record<string, string | undefined>): string | null {
  if (!isPrereleaseVersion(version)) return 'a stable build'
  if (TEST_MARKERS.some((k) => !!env[k])) return 'a test run'
  if (env.NODE_ENV === 'test' || env.E2E_HEADLESS === '1') return 'a test run'
  return null
}

/** Whether the watchdog may run: a prerelease version, and no test marker. */
export function watchdogAllowed(version: string, env: Record<string, string | undefined>): boolean {
  return watchdogOffReason(version, env) === null
}

interface WorkerLike {
  on(event: 'message', fn: (m: unknown) => void): unknown
  on(event: 'error' | 'exit', fn: (e: unknown) => void): unknown
  unref(): void
  terminate(): Promise<number> | unknown
  postMessage?: (m: unknown) => void
}

let worker: WorkerLike | null = null
let beatTimer: ReturnType<typeof setInterval> | null = null
let latest: StackCapture | null = null
let state: WatchdogState = 'off'

const MAX_TEXT = 160

function readCapture(m: unknown): StackCapture | null {
  if (!m || typeof m !== 'object') return null
  const a = m as Record<string, unknown>
  if (a.kind !== 'stack' || typeof a.capturedAt !== 'number' || typeof a.blockedMs !== 'number') return null
  const out: StackCapture = { capturedAt: a.capturedAt, blockedMs: a.blockedMs }
  if (Array.isArray(a.frames)) out.frames = a.frames.filter((f): f is string => typeof f === 'string').slice(0, 24).map((f) => f.slice(0, MAX_TEXT))
  if (typeof a.error === 'string') out.error = a.error.slice(0, MAX_TEXT)
  return out
}

/** Start the watchdog when it is allowed. True when it started. */
export function startFreezeWatchdog(opts: {
  version: string
  env?: Record<string, string | undefined>
  makeWorker?: (source: string, workerData: unknown) => WorkerLike
}): boolean {
  if (worker) return true
  const why = watchdogOffReason(opts.version, opts.env ?? process.env)
  if (why) { state = { off: why }; return false }
  let beat: Int32Array
  try { beat = new Int32Array(new SharedArrayBuffer(4)) } catch { state = { off: 'no shared memory' }; return false }
  const data = { cccFreezeWatchdog: true, beat }
  try {
    worker = opts.makeWorker
      ? opts.makeWorker(FREEZE_WATCHDOG_WORKER_SOURCE, data)
      : new Worker(FREEZE_WATCHDOG_WORKER_SOURCE, { eval: true, workerData: data, env: {} })
  } catch (err) {
    logInfo(`[freeze] the stack watchdog did not start: ${(err as Error)?.message ?? err}`)
    state = { off: 'the worker did not start' }
    return false
  }
  state = 'on'
  worker.unref()
  worker.on('message', (m: unknown) => {
    const c = readCapture(m)
    if (c) { latest = c; return }
    const a = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>
    if (a.kind === 'unavailable') {
      state = { unavailable: String(a.reason ?? 'unknown').slice(0, MAX_TEXT) }
      logInfo(`[freeze] the stack watchdog cannot capture: ${state.unavailable}`)
    }
  })
  worker.on('error', () => { state = { unavailable: 'the worker failed' } })
  worker.on('exit', () => { worker = null; if (beatTimer) clearInterval(beatTimer); beatTimer = null })
  beatTimer = setInterval(() => { Atomics.add(beat, 0, 1) }, BEAT_MS)
  beatTimer.unref?.()
  return true
}

/** The capture that fell in the stall from `fromMs` to `toMs` (Date.now()
 *  times), taken once; null when none did. */
export function takeStackCapture(fromMs: number, toMs: number): StackCapture | null {
  const c = latest
  if (!c || c.capturedAt < fromMs || c.capturedAt > toMs) return null
  latest = null
  return c
}

/** What the watchdog is now. */
export function watchdogState(): WatchdogState {
  return state
}

/** Stop it (the app is quitting). */
export function stopFreezeWatchdog(): void {
  if (beatTimer) clearInterval(beatTimer)
  beatTimer = null
  const w = worker
  worker = null
  if (w) { try { void w.terminate() } catch { /* gone */ } }
}

/** Test-only: stop it and forget any capture. */
export function _stopFreezeWatchdogForTest(): void {
  stopFreezeWatchdog()
  latest = null
  state = 'off'
}
