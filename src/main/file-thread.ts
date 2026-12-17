// The file thread: a timer on the main thread never waits for a drive (2.1.3-beta.40, lane FRZ40).
//
// Why: a synchronous file call costs the main thread almost nothing on an ordinary
// day (5,437 timed calls an hour, 597 ms an hour in all, on beta.38) and the whole
// length of the stall when the drive does not answer. A drive that does not answer
// is not this app's doing; stopping with it is. The rule is that nothing a TIMER
// starts waits for a drive on the main thread (architecture/decisions, "a timer
// never waits for a drive"). The rollout tail of a session's transcript was the worst: an open, an
// fstat and a close every 500 ms for as long as a session was open (about 4,370
// opens an hour), and four freezes of 4 to 24 s sat in them.
//
// What this is: one worker thread per drive, started at first use, unref'd, and
// ended after IDLE_MS with nothing to do. A job is sent to the thread of its file's
// drive and answered to the one that sent it, in order per drive. The jobs are in
// file-thread-worker.cjs (read its head): each is ONE synchronous call sequence on
// the thread (open, use, close), so no handle is held between turns, and on Windows
// a rename over the file is never lost to one of ours.
//
// What the main thread does and does not do:
//  - It never waits. `submit` returns at once: true when the job was sent, false
//    when it was refused (64 jobs are already waiting on that drive, the thread
//    cannot be started, or the app is quitting). A refused job is not read on the
//    main thread instead: the caller asks again at its next tick.
//  - A drive that stalls holds ITS thread, and the jobs behind it wait; the other
//    drives' threads run on. At most MAX_WAITING_JOBS wait on one drive, so a
//    stalled drive does not fill memory.
//  - A thread that fails (an error, or it ends unasked) answers its waiting jobs
//    as an error ('EWORKER'), and is started again at the next job, at most
//    MAX_RESTARTS times in RESTART_WINDOW_MS; past that jobs are refused until
//    the minute has passed, and it is said ONCE in app.log.
//  - The quit: `shutdown` ends every thread without waiting for any job and drops
//    what waits. A thread held in a file call on a drive that does not answer
//    cannot be interrupted, and the process waits for its threads at its end; that
//    is the case the freeze watchdog's quit guard (freeze-watchdog.ts quitGuard)
//    already ends the process for, with the drive named as not answering. The
//    threads are unref'd, so a quiet one never holds the process.
//
// Paths come from the main process only: nothing a window sent reaches a job.
// To add a job: write it in file-thread-worker.cjs as one synchronous call
// sequence, add its shape to FileJob and FileAnswer here, and test it in
// tests/unit/main/file-thread.test.ts with the real worker function.
import { Worker } from 'node:worker_threads'
import workerSource from './file-thread-worker.cjs?raw'
import { driveOf as pathDriveOf } from './main-thread-ops'
import { logWarn } from './debug-logger'

/** The worker's text, run as an eval worker (nothing is loaded from the app archive at run time). */
export const FILE_THREAD_WORKER_SOURCE: string = workerSource
/** A thread with nothing to do for this long is ended. */
export const FILE_THREAD_IDLE_MS = 60_000
/** At most this many jobs wait on one drive; the next is refused. */
export const MAX_WAITING_JOBS = 64
/** A thread that failed is started again at most this many times in RESTART_WINDOW_MS. */
export const MAX_RESTARTS = 3
export const RESTART_WINDOW_MS = 60_000

/** What a growing file gained since `offset`, read on the thread (file-thread-worker.cjs `gain`). */
export interface GainJob {
  kind: 'gain'
  file: string
  offset: number
  /** The device and file id claimed for the file, or null when none is known yet. */
  identity: string | null
  head: number
  tail: number
  step: number
}
/** Does this path exist, as lstat says (file-thread-worker.cjs `peek`). */
export interface PeekJob {
  kind: 'peek'
  file: string
}
export type FileJob = GainJob | PeekJob

export type FileAnswer =
  | { kind: 'same'; identity: string; size: number }
  | { kind: 'whole'; identity: string; size: number; bytes: Buffer; read: number }
  | { kind: 'ends'; identity: string; size: number; head: Buffer; tail: Buffer; tailStart: number; tailFirst: number; read: number }
  | { kind: 'grew'; identity: string; size: number; bytes: Buffer; read: number }
  | { kind: 'changed'; identity: string }
  | { kind: 'peek'; exists: boolean }
  | { kind: 'error'; name: string }

/** What the main thread asks of the file thread. */
export interface FileThreads {
  /** Send `job`; `done` is told its answer, once, later (an in-process reader tells it before this returns).
   *  False: refused, nothing was sent and `done` will never be called. */
  submit(job: FileJob, done: (answer: FileAnswer) => void): boolean
  /** The quit: end every thread without waiting for a job, drop what waits, refuse what comes. */
  shutdown(): void
}

/** The part of a worker thread this module uses (a stand-in in tests). */
export interface WorkerLike {
  postMessage(message: unknown): void
  on(event: 'message' | 'error' | 'exit', fn: (value: unknown) => void): unknown
  unref(): void
  terminate(): Promise<number> | unknown
}

export interface FileThreadDeps {
  startWorker?: (drive: string) => WorkerLike
  driveOf?: (file: string) => string
  log?: (message: string) => void
  idleMs?: number
  maxWaiting?: number
}

interface Lane {
  worker: WorkerLike | null
  waiting: Map<number, (answer: FileAnswer) => void>
  /** When a thread was started again after it failed, within the last RESTART_WINDOW_MS. */
  restarts: number[]
  /** The last thread ended by itself, so the next start is a restart (counted). */
  failed: boolean
  idle: ReturnType<typeof setTimeout> | null
  /** The 'not started for now' line was said for this stretch. */
  said: boolean
}

const EWORKER: FileAnswer = { kind: 'error', name: 'EWORKER' }
const BYTE_FIELDS = ['bytes', 'head', 'tail'] as const

function defaultStart(): WorkerLike {
  const worker = new Worker(workerSource, { eval: true, env: {} })
  worker.unref()
  return worker as unknown as WorkerLike
}

/** The answer as the caller reads it: bytes as a Buffer (a thread's message carries a Uint8Array); null when it is not an answer. */
function readAnswer(value: unknown): FileAnswer | null {
  if (!value || typeof value !== 'object') return null
  const a = value as Record<string, unknown>
  if (typeof a.kind !== 'string') return null
  for (const field of BYTE_FIELDS) {
    const v = a[field]
    if (v instanceof Uint8Array && !Buffer.isBuffer(v)) a[field] = Buffer.from(v.buffer, v.byteOffset, v.byteLength)
  }
  return a as unknown as FileAnswer
}

/** A set of file threads. The app has one (defaultFileThreads); a test makes its own with stand-in workers. */
export function createFileThreads(deps: FileThreadDeps = {}): FileThreads {
  const startWorker = deps.startWorker ?? defaultStart
  const driveOf = deps.driveOf ?? ((file: string) => pathDriveOf(file))
  const log = deps.log ?? ((m: string) => logWarn(m))
  const idleMs = deps.idleMs ?? FILE_THREAD_IDLE_MS
  const maxWaiting = deps.maxWaiting ?? MAX_WAITING_JOBS
  const lanes = new Map<string, Lane>()
  let down = false
  let nextId = 0

  const end = (worker: WorkerLike): void => {
    // Never awaited: a thread held in a file call on a drive that does not answer cannot be ended.
    try {
      const p = worker.terminate() as { catch?: (fn: () => void) => unknown } | undefined
      if (p && typeof p.catch === 'function') p.catch(() => {})
    } catch { /* gone already */ }
  }
  const clearIdle = (lane: Lane): void => {
    if (lane.idle) clearTimeout(lane.idle)
    lane.idle = null
  }
  const armIdle = (lane: Lane): void => {
    clearIdle(lane)
    if (!lane.worker || lane.waiting.size > 0) return
    lane.idle = setTimeout(() => {
      lane.idle = null
      if (lane.waiting.size > 0 || !lane.worker) return
      const worker = lane.worker
      lane.worker = null // planned: not a failure, and its 'exit' is ignored
      end(worker)
    }, idleMs)
    lane.idle.unref?.()
  }
  const tell = (done: (answer: FileAnswer) => void, answer: FileAnswer): void => {
    try { done(answer) } catch { /* a listener never stops the thread's other answers */ }
  }
  /** The thread ended by itself, or a post to it failed: what waits is answered as an error. */
  const lose = (lane: Lane, worker: WorkerLike): void => {
    if (lane.worker !== worker) return
    lane.worker = null
    lane.failed = true
    clearIdle(lane)
    end(worker)
    const waiting = [...lane.waiting.values()]
    lane.waiting.clear()
    for (const done of waiting) tell(done, EWORKER)
  }
  const startLane = (drive: string, lane: Lane): boolean => {
    const now = Date.now()
    if (lane.failed) {
      lane.restarts = lane.restarts.filter((t) => now - t < RESTART_WINDOW_MS)
      if (lane.restarts.length >= MAX_RESTARTS) {
        if (!lane.said) {
          lane.said = true
          try { log(`[file-thread] a file thread failed ${MAX_RESTARTS} times in a minute; it is not started again for now, and the reads that need it wait`) } catch { /* the line never stops the app */ }
        }
        return false
      }
      lane.restarts.push(now)
    }
    let worker: WorkerLike
    try {
      worker = startWorker(drive)
    } catch {
      lane.failed = true
      return false
    }
    lane.worker = worker
    lane.said = false
    worker.on('message', (m) => {
      if (lane.worker !== worker) return // a thread that is gone, or ended at the quit
      const msg = m && typeof m === 'object' ? (m as { id?: unknown; answer?: unknown }) : null
      if (!msg || typeof msg.id !== 'number') return
      const done = lane.waiting.get(msg.id)
      if (!done) return
      lane.waiting.delete(msg.id)
      tell(done, readAnswer(msg.answer) ?? EWORKER)
      armIdle(lane)
    })
    worker.on('error', () => lose(lane, worker))
    worker.on('exit', () => lose(lane, worker))
    return true
  }

  return {
    submit(job, done) {
      if (down) return false
      if (!job || typeof job.file !== 'string' || job.file.length === 0) return false
      let drive: string
      try { drive = driveOf(job.file) } catch { return false }
      let lane = lanes.get(drive)
      if (!lane) {
        lane = { worker: null, waiting: new Map(), restarts: [], failed: false, idle: null, said: false }
        lanes.set(drive, lane)
      }
      if (lane.waiting.size >= maxWaiting) return false
      if (!lane.worker && !startLane(drive, lane)) return false
      const worker = lane.worker as WorkerLike
      const id = ++nextId
      lane.waiting.set(id, done)
      clearIdle(lane)
      try {
        worker.postMessage({ id, job })
      } catch {
        // This job is not waiting any more: the ones that were are answered as an error.
        lane.waiting.delete(id)
        lose(lane, worker)
        return false
      }
      return true
    },
    shutdown() {
      down = true
      for (const lane of lanes.values()) {
        clearIdle(lane)
        const worker = lane.worker
        lane.worker = null
        lane.waiting.clear()
        if (worker) end(worker)
      }
    },
  }
}

/** A test's own file threads, set on globalThis by tests/unit/setup.ts (an in-process
 *  reader that runs the worker's job function directly and answers in the same turn).
 *  Never set in the app. */
const TEST_THREADS_KEY = '__cccFileThreads'

let app: FileThreads | null = null

/** The app's file threads: one per drive, started at first use. */
export function defaultFileThreads(): FileThreads {
  const forTests = (globalThis as Record<string, unknown>)[TEST_THREADS_KEY] as FileThreads | undefined
  if (forTests) return forTests
  if (!app) app = createFileThreads()
  return app
}

/** At the app's quit: end every thread without waiting for a job (see the head of this file). */
export function shutdownFileThreads(): void {
  app?.shutdown()
}
