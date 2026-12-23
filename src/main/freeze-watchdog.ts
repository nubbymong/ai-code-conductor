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
// 2.1.3-beta.37 (crash recovery phase 1, a hang writes its own record): the
// worker now runs on every build, stable too, and is also the hang record's
// coordinator. The shared memory is the beat and the hang label
// (main-thread-ops.ts): what main was doing, written before each sync file
// call and program run. While main is held the worker writes 'hang' lines to
// freezes.jsonl itself, probes each drive the app keeps its files on from an
// io worker of its own (hang-io-worker.cjs, its text handed on here), and
// writes a heartbeat file beside the app's run record; at start it hands
// back the heartbeat the last run left ('previous'), and noticeOf
// (hang-notice.ts) turns that into the next start's notice (lastHang, the
// diagnostics snapshot's hang). While it runs, every line of freezes.jsonl
// and freeze-counts.jsonl goes through it (appendLine): one writer per file.
//
// What stays betas only: the stack capture (a stable build never loads
// node:inspector: stackOffReason), and the sync-call counts (sync-call-counts.ts,
// flushSyncCounts). What stays off in every test run: all of it; an
// end-to-end run with CCC_E2E_WATCHDOG=1 exactly runs it, with the stack
// capture off (Playwright holds its own inspector session to main). A frame
// names a function and its script's base name and line, never a folder or a
// value; the hang label, the lines and the heartbeat hold a base name and a
// drive, never a folder.
//
// The quit: stopFreezeWatchdog sets the quitting flag (one store, no file
// call) and tells the worker, which writes the heartbeat's quit mark; the
// worker is not ended (it is unref'd), so a slow teardown is watched too. A
// worker held in a file call on a drive that does not answer cannot be
// interrupted, and the process waits for its threads at its end: so at the
// app's 'quit' event, with a drive not answering (or one that has held a job
// a quarter second or more: it may be stopping this moment), the app ends its
// own process at once (quitGuard).
import { Worker } from 'node:worker_threads'
import * as path from 'node:path'
import workerSource from './freeze-watchdog-worker.cjs?raw'
import ioSource from './hang-io-worker.cjs?raw'
import { logInfo } from './debug-logger'
import { attachHangLabel, driveOf, HANG_LABEL, HANG_LABEL_BYTES, hangLateDrives, hangLogDriveStuck, hangStuckDrives, setQuittingFlag } from './main-thread-ops'
import { FS_SYNC } from './main-thread-timing'
import { noticeOf } from './hang-notice'
import { COUNTS_FILE, setSyncCountsOn, takeSyncCountsLine, type HourlyExtras } from './sync-call-counts'
import type { HangNotice } from '../shared/service-health'
import type { PcLoad } from './freeze-record'
import { cleanLogHead } from './log-clean'

/** How often the main thread moves the beat. */
export const BEAT_MS = 250

/** The worker's text, run as an eval worker. */
export const FREEZE_WATCHDOG_WORKER_SOURCE: string = workerSource
/** One drive's io worker's text, handed to the worker to run. */
export const HANG_IO_WORKER_SOURCE: string = ioSource

/** The heartbeat's file, beside the app's run record (app-run.json). */
export const HEARTBEAT_FILE = 'hang-heartbeat.json'
/** How often the sync-call counts are written (betas). */
export const COUNTS_EVERY_MS = 3_600_000

/** A capture as the freeze record takes it. */
export interface StackCapture {
  /** When the worker captured it (Date.now()). */
  capturedAt: number
  /** How long the beat had been still then. */
  blockedMs: number
  frames?: string[]
  error?: string
}

/** What the stack capture is: 'off' (not started yet), `{ off }` (it was
 *  asked to start and did not, with the reason: a stable build, a test run,
 *  or a start that failed), 'on', or why it cannot capture. The freeze
 *  record's stack label reads it. */
export type WatchdogState = 'off' | { off: string } | 'on' | { unavailable: string }

/** The environment variables a unit test sets. */
const UNIT_MARKERS = ['VITEST', 'VITEST_WORKER_ID'] as const

/** A beta: a prerelease version ('2.1.3-beta.34', '2.1.3-rc.1'). */
export function isPrereleaseVersion(version: string): boolean {
  return /^\d+\.\d+\.\d+-/.test(String(version ?? ''))
}

/** An end-to-end or harness run: its own data folder, NODE_ENV=test or E2E_HEADLESS=1. */
function e2eRun(env: Record<string, string | undefined>): boolean {
  return !!env.CCC_E2E_DATA_DIR || env.NODE_ENV === 'test' || env.E2E_HEADLESS === '1'
}

/** Why the watchdog's worker may not run, in the words the freeze record
 *  uses; null when it may. Every build runs it (stable too); a unit test
 *  never does; an end-to-end or harness run does only with
 *  CCC_E2E_WATCHDOG exactly '1'. */
export function watchdogOffReason(_version: string, env: Record<string, string | undefined>): string | null {
  if (UNIT_MARKERS.some((k) => !!env[k])) return 'a test run'
  if (e2eRun(env) && env.CCC_E2E_WATCHDOG !== '1') return 'a test run'
  return null
}

/** Whether the watchdog's worker may run. */
export function watchdogAllowed(version: string, env: Record<string, string | undefined>): boolean {
  return watchdogOffReason(version, env) === null
}

/** Why the stack capture may not run: 'a stable build', 'a test run' (also
 *  under CCC_E2E_WATCHDOG=1: Playwright holds its own inspector session to
 *  the main process), or null on a beta outside a test. */
export function stackOffReason(version: string, env: Record<string, string | undefined>): string | null {
  if (!isPrereleaseVersion(version)) return 'a stable build'
  if (UNIT_MARKERS.some((k) => !!env[k]) || e2eRun(env)) return 'a test run'
  return null
}

interface WorkerLike {
  on(event: 'message', fn: (m: unknown) => void): unknown
  on(event: 'error' | 'exit', fn: (e: unknown) => void): unknown
  unref(): void
  terminate(): Promise<number> | unknown
  postMessage?: (m: unknown) => void
  performance?: { eventLoopUtilization(): { active: number; idle: number } }
}

let worker: WorkerLike | null = null
let beatTimer: ReturnType<typeof setInterval> | null = null
let countsTimer: ReturnType<typeof setInterval> | null = null
let latest: StackCapture | null = null
let state: WatchdogState = 'off'
let shared: Int32Array | null = null
let hang: HangNotice | null = null
let appVersion = ''
let log: (m: string) => void = (m) => logInfo(m)
let stateAsks = 0
const stateWaits = new Map<number, (v: unknown) => void>()
let loadAsks = 0
const loadWaits = new Map<number, (v: PcLoad | null) => void>()
/** How long the worker's word on a span is waited for. */
export const LOAD_WAIT_MS = 1_000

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

/** A folder the drive probes watch, and its drive. */
export interface WatchedFolder { drive: string; folder: string }

/** One probe per distinct drive among `folders` (the first folder named on
 *  each drive is the one probed). */
export function watchedDrives(folders: Array<string | null | undefined>, platform: string = process.platform): WatchedFolder[] {
  const out: WatchedFolder[] = []
  for (const f of folders) {
    if (typeof f !== 'string' || !f) continue
    const drive = driveOf(f, platform)
    if (drive && !out.some((w) => w.drive === drive)) out.push({ drive, folder: f })
  }
  return out
}

export interface FreezeWatchdogOptions {
  version: string
  env?: Record<string, string | undefined>
  makeWorker?: (source: string, workerData: unknown) => WorkerLike
  /** The folder app.log and freezes.jsonl are in. */
  logDir?: string
  /** The heartbeat's place (instanceRecordPath); null: no heartbeat, no notice. */
  heartbeatPath?: string | null
  /** The folders whose drives are probed (the log folder, the resources
   *  folder, the per-user folder, the home folder). */
  watched?: Array<string | null | undefined>
  /** The last run left a hang: the snapshot has it now (push it). */
  onPrevious?: (notice: HangNotice) => void
  /** Hands the quit guard to the app's 'quit' event (index.ts: app.once).
   *  Measured in the built app (tests/e2e/hang-record.spec.ts, the Snap e2e
   *  dispatch): with an io worker held in a read, a quit had not ended the
   *  process 60 s on; with every drive answering it ended in 0.2 s. */
  onQuit?: (fn: () => void) => void
  /** The quit guard's one line, written at once (by then app.log's stream
   *  is closed, and the process ends right after it). */
  quitLog?: (m: string) => void
  /** Where the worker's own lines go (app.log). */
  log?: (m: string) => void
  /** The test hooks of the e2e gate (index.ts sets it only under it). */
  testHooks?: boolean
  platform?: string
  pid?: number
  now?: () => number
}

/** What the worker is handed (workerData), over the shared memory `sab`
 *  (HANG_LABEL_BYTES): the beat and the label, the timed calls' names, the
 *  stack switch, the log folder and its drive, the heartbeat's place and its
 *  drive, the watched drives, the app's version, the pid, the io worker's
 *  text. Folders go to the worker only, never into a line. */
export function watchdogWorkerData(opts: FreezeWatchdogOptions, sab: SharedArrayBuffer): Record<string, unknown> & { beat: Int32Array } {
  const env = opts.env ?? process.env
  const stackOff = stackOffReason(opts.version, env)
  const platform = opts.platform ?? process.platform
  const logDir = String(opts.logDir ?? '')
  const heartbeatPath = opts.heartbeatPath ?? null
  const now = opts.now ?? Date.now
  return {
    cccFreezeWatchdog: true,
    beat: new Int32Array(sab, 0, HANG_LABEL.ints),
    calls: [...FS_SYNC],
    stack: stackOff === null,
    stackOff,
    logDir,
    logDrive: logDir ? driveOf(logDir, platform) : '',
    heartbeatPath,
    heartbeatDrive: heartbeatPath ? driveOf(heartbeatPath, platform) : null,
    watched: watchedDrives([logDir, ...(opts.watched ?? []), heartbeatPath ? path.dirname(heartbeatPath) : null], platform),
    app: String(opts.version ?? ''),
    pid: opts.pid ?? process.pid,
    startedAt: now(),
    platform,
    io: HANG_IO_WORKER_SOURCE,
    testHooks: opts.testHooks === true,
  }
}

/** Start the watchdog when it is allowed. True when its worker started. */
export function startFreezeWatchdog(opts: FreezeWatchdogOptions): boolean {
  if (worker) return true
  const env = opts.env ?? process.env
  if (opts.log) log = opts.log
  appVersion = String(opts.version ?? '')
  const stackOff = stackOffReason(opts.version, env)
  const why = watchdogOffReason(opts.version, env)
  if (why) { state = { off: stackOff ?? why }; return false }
  let sab: SharedArrayBuffer
  try { sab = new SharedArrayBuffer(HANG_LABEL_BYTES) } catch { state = { off: 'no shared memory' }; return false }
  const data = watchdogWorkerData(opts, sab)
  const beat = data.beat
  const now = opts.now ?? Date.now
  try {
    worker = opts.makeWorker
      ? opts.makeWorker(FREEZE_WATCHDOG_WORKER_SOURCE, data)
      : new Worker(FREEZE_WATCHDOG_WORKER_SOURCE, { eval: true, workerData: data, env: {} })
  } catch (err) {
    log(`[freeze] the watchdog did not start: ${(err as Error)?.message ?? err}`)
    state = { off: 'the worker did not start' }
    return false
  }
  shared = beat
  attachHangLabel(sab)
  state = stackOff ? { off: stackOff } : 'on'
  setSyncCountsOn(isPrereleaseVersion(opts.version))
  worker.unref()
  worker.on('message', (m: unknown) => {
    const c = readCapture(m)
    if (c) { latest = c; return }
    const a = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>
    if (a.kind === 'unavailable') {
      state = { unavailable: String(a.reason ?? 'unknown').slice(0, MAX_TEXT) }
      log(`[freeze] the stack watchdog cannot capture: ${state.unavailable}`)
    } else if (a.kind === 'said' && typeof a.text === 'string') {
      log(cleanLogHead(a.text, 300))
    } else if (a.kind === 'previous') {
      const n = noticeOf(a.heartbeat, now())
      if (!n) return
      hang = { fromMs: n.fromMs, ms: n.ms, drives: n.drives, text: n.text, report: n.report }
      appendLine('freezes.jsonl', n.line)
      log(`[freeze] the last run: ${n.text}`)
      try { opts.onPrevious?.(hang) } catch { /* the next push carries it */ }
    } else if (a.kind === 'state' && typeof a.id === 'number') {
      const w = stateWaits.get(a.id)
      stateWaits.delete(a.id)
      w?.(a)
    } else if (a.kind === 'load' && typeof a.id === 'number') {
      const w = loadWaits.get(a.id)
      loadWaits.delete(a.id)
      const ok = typeof a.lateMs === 'number' && Number.isFinite(a.lateMs) && a.lateMs >= 0
        && (a.pcPct === null || (typeof a.pcPct === 'number' && Number.isFinite(a.pcPct) && a.pcPct >= 0 && a.pcPct <= 100))
      w?.(ok ? { lateMs: a.lateMs as number, pcPct: a.pcPct as number | null } : null)
    }
  })
  worker.on('error', (e: unknown) => {
    state = { unavailable: 'the worker failed' }
    log(`[freeze] the watchdog's worker failed: ${cleanLogHead(String((e as Error)?.message ?? e), MAX_TEXT)}`)
  })
  worker.on('exit', () => {
    worker = null
    shared = null
    attachHangLabel(null)
    if (beatTimer) clearInterval(beatTimer)
    beatTimer = null
  })
  beatTimer = setInterval(() => { Atomics.add(beat, HANG_LABEL.beat, 1) }, BEAT_MS)
  beatTimer.unref?.()
  if (isPrereleaseVersion(opts.version)) {
    countsTimer = setInterval(() => { flushSyncCounts(true) }, COUNTS_EVERY_MS)
    countsTimer.unref?.()
  }
  if (opts.onQuit) {
    const quitLog = opts.quitLog
    try { opts.onQuit(() => { quitGuard(quitLog ? { log: quitLog } : {}) }) } catch { /* no quit event to hang it on */ }
  }
  return true
}

/** Hand one line to the watchdog's writer, for `file` in the log folder
 *  ('freezes.jsonl' or 'freeze-counts.jsonl'): true when it took it (one
 *  thread writes and rotates each file); false when the watchdog does not
 *  run, and the caller writes it as before. */
export function appendLine(file: 'freezes.jsonl' | 'freeze-counts.jsonl', line: string): boolean {
  const w = worker
  if (!w?.postMessage) return false
  try { w.postMessage({ kind: 'append', file, line }); return true } catch { return false }
}

/** What the hourly line adds from outside (2.1.3-beta.40: the app's
 *  processes and the window's minutes, hourly-processes.ts), asked on the
 *  hourly flush only. */
let hourlyExtras: (() => HourlyExtras | null) | null = null
export function setHourlyExtras(fn: (() => HourlyExtras | null) | null): void {
  hourlyExtras = fn
}

/** The sync-call counts since the last write, as one line of
 *  freeze-counts.jsonl (betas; once an hour, at the quit, after a recorded
 *  stall). `hourly`: the hour's own flush, which also reads the app's
 *  processes and the window's minutes (once an hour, never at a stall or the
 *  quit); a source that throws leaves them out and the line is written. */
export function flushSyncCounts(hourly = false): void {
  let extras: HourlyExtras | undefined
  if (hourly && hourlyExtras) {
    try { extras = hourlyExtras() ?? undefined } catch { extras = undefined }
  }
  const line = takeSyncCountsLine(appVersion, Date.now(), extras)
  if (line) appendLine(COUNTS_FILE as 'freeze-counts.jsonl', line)
}

/** What the watchdog's worker says of the span from `fromMs` to `toMs`
 *  (Date.now() times): its own worst late look in it, and the PC's load in
 *  it. Null when it does not run, does not answer in LOAD_WAIT_MS, or answers
 *  with nothing usable. The worker is its own thread, so it answers once the
 *  loop runs again whatever the main thread was doing. */
export function readPcLoad(fromMs: number, toMs: number): Promise<PcLoad | null> {
  const w = worker
  if (!w?.postMessage) return Promise.resolve(null)
  const id = ++loadAsks
  return new Promise((resolve) => {
    const t = setTimeout(() => { loadWaits.delete(id); resolve(null) }, LOAD_WAIT_MS)
    t.unref?.()
    loadWaits.set(id, (v) => { clearTimeout(t); resolve(v) })
    try { w.postMessage?.({ kind: 'load', id, fromMs, toMs }) } catch { clearTimeout(t); loadWaits.delete(id); resolve(null) }
  })
}

/** The window stopped answering at `sinceMs`, or answers again (null): the
 *  heartbeat carries the span (window-watch.ts tells it). */
export function noteWindowSpan(sinceMs: number | null): void {
  try { worker?.postMessage?.({ kind: 'window', sinceMs }) } catch { /* gone */ }
}

/** The last run's hang, as the next start says it; null when it left none. */
export function lastHang(): HangNotice | null {
  return hang
}

/** How many drives do not answer now (the worker counts them in shared memory). */
export function stuckDrives(): number {
  return shared ? hangStuckDrives() : 0
}

/** How many drives answer but have held a job a quarter second or more now
 *  (a drive that may be stopping at this moment). */
export function lateDrives(): number {
  return shared ? hangLateDrives() : 0
}

/** The test hooks of the e2e gate (a hold of the main thread, the worker's
 *  state, a stuck drive) exist only with all three: CCC_E2E_WATCHDOG exactly
 *  '1', an e2e data folder (CCC_E2E_DATA_DIR), and an app that is not
 *  packaged. index.ts asks this and nothing else; a packaged app never has
 *  them whatever its environment says. */
export function e2eHooksOn(env: Record<string, string | undefined>, isPackaged: boolean): boolean {
  return env.CCC_E2E_WATCHDOG === '1' && !!env.CCC_E2E_DATA_DIR && !isPackaged
}

/** At the app's 'quit' event: with a drive not answering, or one that has
 *  held a job a quarter second or more (it may be stopping this moment), a
 *  worker held in a file call on it would hold the process's end, so the app
 *  ends its own process at once, after one line (when the log folder's drive
 *  answers at once). True when it did. */
export function quitGuard(deps: { exit?: () => void; log?: (m: string) => void; stuck?: () => number; late?: () => number; logStuck?: () => boolean } = {}): boolean {
  const stuck = (deps.stuck ?? stuckDrives)()
  const late = (deps.late ?? lateDrives)()
  if (stuck + late <= 0) return false
  const logStuck = (deps.logStuck ?? (() => hangLogDriveStuck()))()
  if (!logStuck) {
    const n = stuck + late
    const what = stuck > 0 ? `${n === 1 ? 'a drive does' : `${n} drives do`} not answer` : `${n === 1 ? 'a drive is' : `${n} drives are`} slow to answer`
    try { (deps.log ?? log)(`[freeze] ${what} at the quit: the app ends its own process`) } catch { /* the line never stops the end */ }
  }
  const exit = deps.exit ?? (() => { process.kill(process.pid, process.platform === 'win32' ? undefined : 'SIGKILL') })
  exit()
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

/** What the stack capture is now. */
export function watchdogState(): WatchdogState {
  return state
}

/** Stop it (the app is quitting): the quitting flag, the counts written, and
 *  the worker told (it writes the heartbeat's quit mark). The worker and the
 *  beat go on to the process's end, so a quit that itself holds is seen. */
export function stopFreezeWatchdog(): void {
  setQuittingFlag()
  if (countsTimer) clearInterval(countsTimer)
  countsTimer = null
  try { flushSyncCounts() } catch { /* never stops the quit */ }
  try { worker?.postMessage?.('quit') } catch { /* gone */ }
}

/** Test-only (the e2e state read, under the e2e gate): the worker's drives,
 *  its threads and their busy time. */
export function hangStateForTest(): Promise<unknown> {
  const w = worker
  if (!w?.postMessage) return Promise.resolve(null)
  const id = ++stateAsks
  const self = (() => { try { const e = w.performance?.eventLoopUtilization(); return e ? { activeMs: Math.round(e.active), idleMs: Math.round(e.idle) } : null } catch { return null } })()
  return new Promise((resolve) => {
    const t = setTimeout(() => { stateWaits.delete(id); resolve(null) }, 5_000)
    // `stuck` is the worker's own, read with its drives in one turn of its loop;
    // main's own later read is `stuckInMain` (the two can differ across a
    // drive going down between them, which a test that waits on both must not take).
    stateWaits.set(id, (v) => { clearTimeout(t); resolve({ stuckInMain: stuckDrives(), ...(v as object), fromMain: self }) })
    try { w.postMessage?.({ kind: 'state', id }) } catch { clearTimeout(t); stateWaits.delete(id); resolve(null) }
  })
}

/** Test-only (the e2e quit check, under the e2e gate): make one drive stop
 *  answering, an io worker held reading `file` (a pipe nobody writes to). */
export function stickDriveForTest(file: string): void {
  try { worker?.postMessage?.({ kind: 'test-stick', path: String(file) }) } catch { /* gone */ }
}

/** Test-only: stop it, end its worker and forget any capture and notice. */
export function _stopFreezeWatchdogForTest(): void {
  if (beatTimer) clearInterval(beatTimer)
  beatTimer = null
  if (countsTimer) clearInterval(countsTimer)
  countsTimer = null
  const w = worker
  worker = null
  if (w) {
    try { w.postMessage?.('stop') } catch { /* gone */ }
    try { void w.terminate() } catch { /* gone */ }
  }
  attachHangLabel(null)
  shared = null
  latest = null
  hang = null
  hourlyExtras = null
  state = 'off'
  log = (m) => logInfo(m)
  stateWaits.clear()
  loadWaits.clear()
}
