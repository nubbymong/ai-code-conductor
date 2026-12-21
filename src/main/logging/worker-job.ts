/**
 * worker-job.ts — one long call of the transcripts worker, told before it starts and after it ends.
 *
 * The worker is one synchronous thread: while a call such as the compaction of the file runs it says nothing, and
 * nothing it posts can leave until the call returns. So a call that can last is announced FIRST: `busy` with the job's
 * name and the limit main may hold its count off for, and `done` after, in a `finally`, so a call that throws is done
 * as well and main's count starts again from it.
 *
 * Self-contained on purpose: no imports but types, so a test can compile this one file and run it in a real thread to
 * prove `busy` leaves before the block it announces (transcripts-worker-busy-order.test.ts).
 *
 * No default export (project convention).
 */

type JobWord = { type: 'busy'; job: string; limitMs: number } | { type: 'done'; job: string }

/** The runner a worker builds once from its own `post`. `job(name, limitMs, fn)` runs `fn` and returns what it returns. */
export function createJobRunner(post: (word: JobWord) => void): <T>(name: string, limitMs: number, fn: () => T) => T {
  return function job<T>(name: string, limitMs: number, fn: () => T): T {
    post({ type: 'busy', job: name, limitMs })
    try {
      return fn()
    } finally {
      post({ type: 'done', job: name })
    }
  }
}
