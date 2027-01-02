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
// What this is: one worker thread per drive (and one more per drive for the program starts of the `run`
// job, and one more for git, the `git` job: 2.1.3-beta.42, lane GITS42), started at first use, unref'd, and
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
//    the minute has passed. It is said ONCE in app.log, and said again only after
//    a thread has answered a job (a thread that starts and dies every time is one
//    line, not one a minute). A thread that answers a job is a working one: what
//    ended before it no longer makes the next start, planned or not, a restart.
//  - The quit: `shutdown` ends every thread without waiting for any job and drops
//    what waits. A thread held in a file call on a drive that does not answer
//    cannot be interrupted, and the process waits for its threads at its end. The
//    freeze watchdog's quit guard knows only the drives it probes (the log folder,
//    the resources folder, the home folder, the heartbeat's folder), and a rollout
//    can be on another, so
//    `heldAtQuit` says how many threads still had a job out for HELD_AT_QUIT_MS or
//    more at the teardown, and index.ts hands that to the same guard
//    (quitGuard's `late`) at the app's 'quit' event. That listener ends the
//    threads itself first: an update install and SIGTERM leave through app.exit,
//    which skips the quit teardown, and a second shutdown is harmless (it finds
//    nothing waiting and keeps the larger figure). The threads are unref'd, so
//    a quiet one never holds the process. Every lane counts alike: a git (lane
//    `git:<drive>`) or a program run out for HELD_AT_QUIT_MS at the quit makes the
//    same figure, so the guard's line ("a drive is slow to answer at the quit") can
//    then mean a git that is running on a drive that is fine. The end after it is
//    safe, as it comes after the teardown.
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
/** A thread whose job has been out this long at the quit may be held in a file call: the
 *  freeze watchdog's own reading of a drive that is slow to answer (a quarter second). */
export const HELD_AT_QUIT_MS = 250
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
/** A whole small file, read on the thread (file-thread-worker.cjs `read`): at most `max` bytes. */
export interface ReadJob {
  kind: 'read'
  file: string
  max: number
}
/**
 * A whole file written beside its name and renamed over it (file-thread-worker.cjs `save`),
 * after the folder has been checked there against what the main process proved: see the
 * worker's head for the rules. `mode` is the staged file's POSIX mode (null: the default).
 */
export interface SaveJob {
  kind: 'save'
  file: string
  text: string
  mode: number | null
  folder: { identity: string | null; ownerOnly: boolean }
  /** The first save of this name in the run: its own old staging files are swept. */
  sweep: boolean
}
/**
 * One of Windows' own programs started on the thread (file-thread-worker.cjs `run`), so the start is not
 * made on the main thread. `file` is the path the job concerns (its drive chooses the thread; the program's own
 * folder when it concerns none). `env` is the environment the program gets. Runs on a thread of its own per
 * drive, apart from the reads and saves of that drive.
 */
export interface RunJob {
  kind: 'run'
  file: string
  program: string
  args: readonly string[]
  timeoutMs: number
  capture: 'utf8' | 'latin1' | null
  env: Readonly<Record<string, string>>
  /**
   * The latest time (Date.now() milliseconds) the program may be STARTED. Runs on one drive go one after
   * another on one thread, and the caller counts its wait from the send, so a run that waited behind a slow
   * one may be given up by its caller before it reaches the front: the thread then answers { error ELATE }
   * and starts nothing. Else a program the caller no longer waits for would run after its sequence ended.
   */
  notAfter: number
}
/**
 * git started on the thread (file-thread-worker.cjs `git`; 2.1.3-beta.42, lane GITS42, #826), so the start is
 * not made on the main thread: a process is MADE on the thread that calls spawn, and one start of git.exe held
 * the window 14.1 s and 22.5 s on beta.41. `file` is git's WORKING FOLDER (its drive chooses the thread: the
 * lane is `git:<drive>`, apart from the reads of the drive and from the `run` job's, so a git that is held never
 * holds an access-list run or a file read, and none of those holds git). `program` is git by an absolute path;
 * `env` is the environment it gets (the thread has none of its own). `timeoutMs` counts from its START;
 * `maxBytes` bounds stdout and stderr each (past it the run is killed and answered ENOBUFS, never cut);
 * `notAfter` is the latest time it may START (as for `run`); `endBy`, when not null, is the latest time it may
 * still be RUNNING: the limit is cut to what is left of it, and a run with next to nothing left is not started.
 */
export interface GitJob {
  kind: 'git'
  file: string
  program: string
  args: readonly string[]
  timeoutMs: number
  maxBytes: number
  env: Readonly<Record<string, string>>
  notAfter: number
  endBy: number | null
}
export type FileJob = GainJob | PeekJob | ReadJob | SaveJob | RunJob | GitJob

export type FileAnswer =
  | { kind: 'same'; identity: string; size: number }
  | { kind: 'whole'; identity: string; size: number; bytes: Buffer; read: number }
  | { kind: 'ends'; identity: string; size: number; head: Buffer; tail: Buffer; tailStart: number; tailFirst: number; read: number }
  | { kind: 'grew'; identity: string; size: number; bytes: Buffer; read: number }
  | { kind: 'changed'; identity: string }
  | { kind: 'peek'; exists: boolean }
  | { kind: 'text'; identity: string; size: number; bytes: Buffer }
  | { kind: 'toolong'; size: number }
  | { kind: 'saved'; size: number }
  | { kind: 'ran'; code: number | null; text: string }
  /**
   * A git that was started (file-thread-worker.cjs `git`): `code` is the exit code of one that ended on its own
   * (null for one that did not), `bytes` is what it wrote to stdout, whole and raw, and `text` what it wrote to
   * stderr; `error` is null for a git that ended on its own, else why it did not: an errno name of a start that
   * failed ('ENOENT': git or the working folder is not there), 'ETIMEDOUT' (killed at its limit), 'ENOBUFS'
   * (wrote past its bound), 'ESIGNAL' or 'EKILLED'. A run that was not started at all is the plain error answer.
   */
  | { kind: 'git'; code: number | null; bytes: Buffer; text: string; error: string | null }
  | { kind: 'refused'; why: 'folder' }
  | { kind: 'error'; name: string; stage?: 'write' | 'rename' }

/**
 * The errno names of a job's error answer that say the DRIVE ANSWERED and the file is none this app can
 * read: not there, not a file, not ours to read, a name that is no name, too long. Anything else (the
 * thread's own EWORKER, a job it did not take, no answer in time, an I/O error of the drive, a name the
 * platform does not know) says nothing about the file: the drive or the thread did not answer. A timer's
 * caller never answers THAT by doing the work itself on the main thread (reading the file, or starting a
 * program that works in the same folder): it keeps what it knew and asks again later.
 */
const FILE_CANNOT_SAY = new Set(['ENOENT', 'ENOTDIR', 'EISDIR', 'EACCES', 'EPERM', 'ELOOP', 'EINVAL', 'ENAMETOOLONG', 'EFBIG'])

/** True when an error answer's name is no statement about the file (see FILE_CANNOT_SAY): the drive or the thread did not answer. */
export function driveDidNotAnswer(errorName: string): boolean {
  return !FILE_CANNOT_SAY.has(errorName)
}

/** What the main thread asks of the file thread. */
export interface FileThreads {
  /** Send `job`; `done` is told its answer, once, later (an in-process reader tells it before this returns).
   *  False: refused, nothing was sent and `done` will never be called. */
  submit(job: FileJob, done: (answer: FileAnswer) => void): boolean
  /** The quit: end every thread without waiting for a job, drop what waits, refuse what comes. */
  shutdown(): void
}

/** What the app's own file threads add: the quit's reading (a test's stand-in has none). */
export interface AppFileThreads extends FileThreads {
  /** How many threads still had a job out for HELD_AT_QUIT_MS or more when `shutdown` ran (0 before it). */
  heldAtQuit(): number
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
  /** The jobs out, by id: who asked, and when it was sent. */
  waiting: Map<number, { done: (answer: FileAnswer) => void; at: number }>
  /** When a thread was started again after it failed, within the last RESTART_WINDOW_MS. */
  restarts: number[]
  /** The last thread failed and none has answered a job since, so the next start is a restart (counted). */
  failed: boolean
  idle: ReturnType<typeof setTimeout> | null
  /** The 'not started for now' line was said, and no thread has answered a job since. */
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
export function createFileThreads(deps: FileThreadDeps = {}): AppFileThreads {
  const startWorker = deps.startWorker ?? defaultStart
  const driveOf = deps.driveOf ?? ((file: string) => pathDriveOf(file))
  const log = deps.log ?? ((m: string) => logWarn(m))
  const idleMs = deps.idleMs ?? FILE_THREAD_IDLE_MS
  const maxWaiting = deps.maxWaiting ?? MAX_WAITING_JOBS
  const lanes = new Map<string, Lane>()
  let down = false
  let nextId = 0
  let held = 0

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
    for (const w of waiting) tell(w.done, EWORKER)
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
    worker.on('message', (m) => {
      if (lane.worker !== worker) return // a thread that is gone, or ended at the quit
      const msg = m && typeof m === 'object' ? (m as { id?: unknown; answer?: unknown }) : null
      if (!msg || typeof msg.id !== 'number') return
      const w = lane.waiting.get(msg.id)
      if (!w) return
      lane.waiting.delete(msg.id)
      // A thread that answered a job works: what failed before it is behind, and a line
      // about it may be said again if it fails again.
      lane.failed = false
      lane.said = false
      tell(w.done, readAnswer(msg.answer) ?? EWORKER)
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
      // A program start has a thread of its own on the drive: a read of the drive is never held behind
      // a program that waits on it, nor a program behind a read.
      if (job.kind === 'run') drive = `run:${drive}`
      // And so has git, apart from the program starts of the `run` job and from the reads: a git held by a slow
      // start, a credential prompt or a drive never holds an icacls run or a file read, nor the other way round.
      if (job.kind === 'git') drive = `git:${drive}`
      let lane = lanes.get(drive)
      if (!lane) {
        lane = { worker: null, waiting: new Map(), restarts: [], failed: false, idle: null, said: false }
        lanes.set(drive, lane)
      }
      if (lane.waiting.size >= maxWaiting) return false
      if (!lane.worker && !startLane(drive, lane)) return false
      const worker = lane.worker as WorkerLike
      const id = ++nextId
      lane.waiting.set(id, { done, at: Date.now() })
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
      const now = Date.now()
      let out = 0
      for (const lane of lanes.values()) {
        clearIdle(lane)
        const worker = lane.worker
        // The oldest job still out: a thread that has had one that long may be held in a file call.
        if (worker) {
          for (const w of lane.waiting.values()) {
            if (now - w.at >= HELD_AT_QUIT_MS) { out++; break }
          }
        }
        lane.worker = null
        lane.waiting.clear()
        if (worker) end(worker)
      }
      held = Math.max(held, out)
    },
    heldAtQuit() {
      return held
    },
  }
}

/** A test's own file threads, set on globalThis by tests/unit/setup.ts (an in-process
 *  reader that runs the worker's job function directly and answers in the same turn).
 *  Never set in the app. */
const TEST_THREADS_KEY = '__cccFileThreads'

/**
 * An environment as a program-starting job carries it (the `run` and `git` jobs; the thread has none of its own): the
 * variables with a text value, and none with a NUL in its name or its value (the worker refuses a job that has one).
 * A variable with no value is not passed on, as in a child's environment. The one place a process environment
 * becomes a job's.
 */
export function textEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === 'string' && !k.includes('\0') && !v.includes('\0')) out[k] = v
  }
  return out
}

let app: AppFileThreads | null = null

/** The app's file threads: one per drive, started at first use. */
export function defaultFileThreads(): FileThreads {
  const forTests = (globalThis as Record<string, unknown>)[TEST_THREADS_KEY] as FileThreads | undefined
  if (forTests) return forTests
  if (!app) app = createFileThreads()
  return app
}

/** At the app's quit: end every thread without waiting for a job (see the head of this file).
 *  Called by the quit teardown and again by the 'quit' listener, so an exit that skips the
 *  teardown (an update install, SIGTERM) ends them too; the second call changes nothing. */
export function shutdownFileThreads(): void {
  app?.shutdown()
}

/** How many of the app's file threads still had a job out for HELD_AT_QUIT_MS or more at the
 *  teardown (0 before it, and when no thread was ever started): the quit guard's `late`. */
export function fileThreadsHeldAtQuit(): number {
  return app?.heldAtQuit() ?? 0
}
