/**
 * A set of file threads for a test of what asks for git (GITS42, 2.1.3-beta.42): it records each git job the
 * code under test sends, and answers it the way the test says, in a later turn as a real thread would. No
 * process is started: the worker's own git job is held by tests/unit/main/file-thread.test.ts.
 *
 * It imports nothing from the app at run time (the types are erased).
 */
import type { FileAnswer, FileJob, FileThreads } from '../../src/main/file-thread'

export type GitJobSent = Extract<FileJob, { kind: 'git' }>

/** A git that ended on its own with `code`. */
export const gitExit = (code: number, out = '', err = ''): FileAnswer => ({ kind: 'git', code, bytes: Buffer.from(out), text: err, error: null })
/** A git that ended 0 and wrote `out`. */
export const gitOk = (out = ''): FileAnswer => gitExit(0, out)
/** A git that did not end on its own: the errno name of a start that failed, or the limit it hit. */
export const gitFailed = (error: string): FileAnswer => ({ kind: 'git', code: null, bytes: Buffer.alloc(0), text: '', error })

/** What the stand-in does with the n-th git job (0-based): answer, refuse it at the door, or never answer. */
export type GitReply = FileAnswer | 'refuse' | 'hold'

export interface GitThreads extends FileThreads {
  /** Every git job sent, in order (a refused one included). */
  jobs: GitJobSent[]
  /** Every job of any other kind that came here (a test that expects none says so). */
  others: FileJob[]
  /** The answers of the jobs that are held, to give later: [n, done]. */
  held: Array<{ n: number; job: GitJobSent; done: (a: FileAnswer) => void }>
}

export function gitThreads(reply: (job: GitJobSent, n: number) => GitReply = () => gitOk('main\n')): GitThreads {
  const t: GitThreads = {
    jobs: [],
    others: [],
    held: [],
    submit(job, done) {
      if (job.kind !== 'git') { t.others.push(job); return false }
      const n = t.jobs.length
      t.jobs.push(job)
      const what = reply(job, n)
      if (what === 'refuse') return false
      if (what === 'hold') { t.held.push({ n, job, done }); return true }
      queueMicrotask(() => done(what))
      return true
    },
    shutdown() { /* nothing is running */ },
  }
  return t
}

/**
 * Answers every git job the app's own file threads get from `reply`, for a test of code that reaches git by itself
 * (a managed launch's picker list): the app's default threads (globalThis.__cccFileThreads, set by
 * tests/unit/setup.ts) are replaced by one that sends git jobs here and everything else to what was there.
 * Returns what to call to put the old ones back (afterEach).
 */
export function installGitStandIn(reply: (job: GitJobSent, n: number) => GitReply): { threads: GitThreads; restore(): void } {
  const g = globalThis as Record<string, unknown>
  const KEY = '__cccFileThreads'
  const before = g[KEY] as FileThreads | undefined
  const stand = gitThreads(reply)
  const composite: FileThreads = {
    submit(job, done) { return job.kind === 'git' || !before ? stand.submit(job, done) : before.submit(job, done) },
    shutdown() { before?.shutdown() },
  }
  g[KEY] = composite
  return { threads: stand, restore() { if (before) g[KEY] = before; else delete g[KEY] } }
}
