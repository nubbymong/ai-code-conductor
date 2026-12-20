// git started from the file thread, so its start is never made on the main thread (2.1.3-beta.42, lane GITS42,
// #826).
//
// Why: execFile and spawn return at once, but the process is MADE on the thread that calls them. On beta.41 one
// start of git.exe held the whole window 14.1 s and, five minutes later, 22.5 s (and 37.3 s on 13 Dec), on a PC
// 80 to 97 % busy while the app's own processor time in them was 141 and 31 ms: it was waiting for Windows, not
// working. What asks for git is a change of tab (the project's GitHub address), the Local Git section (every
// 15 s while it is open, five runs each), the branch of a session when its HEAD file cannot say, and the resume
// picker's list of worktrees before a session starts. ADR-058 says a timer never waits for a drive on the main
// thread; a press and a change of tab do the same harm.
//
// What this does: the file thread's job `git` (file-thread-worker.cjs) starts git on a thread of its own per
// drive of the working folder, waits for it with a time limit and an output bound, and answers its exit code
// together with its output and its error text. This is the main side of it: it sends the job, and tells the answer.
//
// What the caller gets (never a rejection):
//  - { code, stdout, stderr, error: null }: a git that ended on its own. `code` is its exit code, 0 or not.
//  - { code: null, error }: it did not. `error` is the errno name of a start that failed ('ENOENT': git or the
//    working folder is not there; the caller looks git up once more), 'ETIMEDOUT' (killed at its limit),
//    'ENOBUFS' (it wrote past the bound), or the file thread's own: 'EREFUSED' (the thread did not take the run:
//    64 are waiting, it cannot start, or the app is quitting), 'EWORKER' (the thread failed with the run out),
//    'ELATE' (the run reached the front of the lane after the time it was allowed to start), 'EGIVENUP' (no
//    answer in time: a git that never ends, a drive that does not answer), 'EINVAL' (a path that is no absolute
//    path, or arguments the thread does not accept).
//
// WHEN THE THREAD REFUSES OR DOES NOT ANSWER, GIT IS NOT STARTED ON THE MAIN THREAD INSTEAD. That is the opposite of
// what run-on-file-thread.ts does for icacls (which falls back), and it is on purpose: every caller of git has an
// answer for "git said nothing" (no GitHub address, the empty local state or the one it had, the branch it
// had, no picker candidates). A start made here would be the freeze this file exists to remove.
//
// A question asked again while the first is out JOINS the first: the same working folder, program, arguments,
// environment and limits start no second git. This is the join of ONE run, released at the answer, whatever it
// is, with a copy of it for each caller. The Local Git section's look of five runs every 15 s is joined WHOLE, one
// look per working folder, in github/session/local-git-look.ts: the join of single runs alone holds only while a
// look is in its first run, and the slow one is normally its third.
import { isAbsolute, win32 } from 'node:path'
import { defaultFileThreads, type FileAnswer, type FileThreads } from './file-thread'

/** A git that has run this long since its START is killed (defaultGitRun had no limit at all). */
export const GIT_RUN_LIMIT_MS = 30_000
/** How long a git may wait behind the gits ahead of it on its drive before it is not started at all. */
export const GIT_QUEUE_WAIT_MS = 30_000
/** How long past the run's limit an answer is waited for before the wait is given up. */
export const GIT_ANSWER_MARGIN_MS = 10_000
/** The most stdout, and the most stderr, a run may write (the worker holds it to 16 MiB). */
export const GIT_OUTPUT_MAX_BYTES = 16 * 1024 * 1024

export interface GitRunRequest {
  /** git, by absolute path (the one found in PATH's absolute folders; never a name). */
  program: string
  args: readonly string[]
  /** git's working folder: its drive chooses the lane, and the thread checks it is an absolute path. */
  cwd: string
  /** The limit of the run, counted from its START (1 to 120 s). */
  timeoutMs: number
  /** The most stdout and stderr may each write (1 KiB to 16 MiB). */
  maxBytes: number
  /** The environment git gets: the caller's, whole (the thread has none of its own). */
  env: Readonly<Record<string, string>>
  /**
   * The whole wait of this caller from now, the queue behind other gits included: the run is not started after
   * it, is not left running past it, and the caller has its answer then. Omitted: the queue may take
   * GIT_QUEUE_WAIT_MS, then the run its own limit and a margin.
   */
  within?: number
  /** The file threads to ask (the app's own when not given): a test's stand-in. */
  threads?: () => FileThreads
}

export interface GitRunAnswer {
  /** The exit code of a git that ended on its own; null for one that did not. */
  code: number | null
  /** What it wrote to stdout, whole and raw (decode it once, as UTF-8). */
  stdout: Buffer
  /** What it wrote to stderr. */
  stderr: string
  /** null for a git that ended on its own; else why it did not (see the head of this file). */
  error: string | null
}

/**
 * The errors that say the thread, the lane or the git itself did not answer in time (so nothing is known), as
 * against a git that answered, however badly (an exit code, ENOENT, output past its bound). The Local Git
 * section keeps what it showed for the first, and shows what git said for the second.
 */
const NOT_ANSWERED = new Set(['EREFUSED', 'EWORKER', 'ELATE', 'EGIVENUP', 'ETIMEDOUT'])
export function gitNotAnswered(error: string | null): boolean {
  return error !== null && NOT_ANSWERED.has(error)
}

const failedAnswer = (error: string): GitRunAnswer => ({ code: null, stdout: Buffer.alloc(0), stderr: '', error })
/** A caller's own copy of an answer: what it does with the bytes changes nothing for another caller. */
const copyOf = (a: GitRunAnswer): GitRunAnswer => ({ code: a.code, stdout: Buffer.from(a.stdout), stderr: a.stderr, error: a.error })

/** What makes two questions one: everything that changes the answer. */
function keyOf(r: GitRunRequest): string {
  const env = Object.entries(r.env).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return JSON.stringify([r.program, r.cwd, [...r.args], r.timeoutMs, r.maxBytes, r.within ?? null, env])
}

/** The runs that are out, per set of threads: a run's key, and its answer to come. */
const inFlight = new WeakMap<object, Map<string, Promise<GitRunAnswer>>>()

function send(request: GitRunRequest, threads: FileThreads, onEnd: () => void): Promise<GitRunAnswer> {
  let settled = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let resolveRun: (a: GitRunAnswer) => void = () => {}
  const promise = new Promise<GitRunAnswer>((resolve) => { resolveRun = resolve })
  const finish = (a: GitRunAnswer): void => {
    if (settled) return
    settled = true
    if (timer) clearTimeout(timer)
    onEnd()
    resolveRun(a)
  }
  const sentAt = Date.now()
  const wait = request.within !== undefined ? request.within : GIT_QUEUE_WAIT_MS
  let taken = false
  try {
    taken = threads.submit({
      kind: 'git',
      file: request.cwd,
      program: request.program,
      args: [...request.args],
      timeoutMs: request.timeoutMs,
      maxBytes: request.maxBytes,
      env: { ...request.env },
      notAfter: sentAt + wait,
      endBy: request.within !== undefined ? sentAt + wait : null,
    }, (answer: FileAnswer) => {
      if (answer.kind === 'git') {
        finish({
          code: answer.code,
          stdout: Buffer.isBuffer(answer.bytes) ? answer.bytes : Buffer.alloc(0),
          stderr: typeof answer.text === 'string' ? answer.text : '',
          error: answer.error,
        })
      } else if (answer.kind === 'error') finish(failedAnswer(answer.name))
      else finish(failedAnswer('EANSWER'))
    })
  } catch {
    taken = false
  }
  if (!taken) { finish(failedAnswer('EREFUSED')); return promise }
  if (!settled) {
    // The wait counts from the send: what the gits ahead of this one may take, its own limit, and a margin. With a
    // whole wait named, that wait is all there is.
    const giveUpIn = request.within !== undefined ? request.within : GIT_QUEUE_WAIT_MS + request.timeoutMs + GIT_ANSWER_MARGIN_MS
    timer = setTimeout(() => finish(failedAnswer('EGIVENUP')), giveUpIn)
    ;(timer as { unref?: () => void }).unref?.()
  }
  return promise
}

const absolute = (p: string): boolean => isAbsolute(p) || win32.isAbsolute(p)

/**
 * One git run on the file thread. Never rejects, and never starts git on the main thread (see the head of this
 * file). A question that is out already is joined, not asked again; each caller gets its own copy of the answer.
 */
export function runGitOnFileThread(request: GitRunRequest): Promise<GitRunAnswer> {
  // The thread takes absolute paths only (the working folder chooses the lane; git is run by a full path). This turns
  // away what is plainly relative, in either flavour of path (a lookup by Windows rules is a test's seam on another
  // system); the worker is the check that counts, on its own platform (a program must be a full path named git there).
  if (typeof request.cwd !== 'string' || typeof request.program !== 'string' || !absolute(request.cwd) || !absolute(request.program)) {
    return Promise.resolve(failedAnswer('EINVAL'))
  }
  let threads: FileThreads
  try { threads = (request.threads ?? defaultFileThreads)() } catch { return Promise.resolve(failedAnswer('EREFUSED')) }
  const key = keyOf(request)
  let mine = inFlight.get(threads)
  if (!mine) { mine = new Map(); inFlight.set(threads, mine) }
  const outs = mine
  let shared = outs.get(key)
  if (!shared) {
    let ended = false
    let started: Promise<GitRunAnswer> | null = null
    started = send(request, threads, () => {
      ended = true
      if (started && outs.get(key) === started) outs.delete(key)
    })
    // An answer in the turn of the send (an in-process reader) has ended it already: nothing is left to join.
    if (!ended) outs.set(key, started)
    shared = started
  }
  return shared.then(copyOf)
}
