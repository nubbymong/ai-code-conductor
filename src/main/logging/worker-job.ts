/**
 * worker-job.ts — one long call of the transcripts worker, told before it starts and after it ends.
 *
 * The worker is one synchronous thread: while a call such as the compaction of the file runs it says nothing more. So a
 * call that can last is announced FIRST: `busy` with the job's name and the limit main may hold its count off for, and
 * `done` after, in a `finally`, so a call that throws is done as well and main's count starts again from it.
 *
 * What proves it:
 * - that `busy` LEAVES the process while the call still runs, on the pipe that ships (Electron's utility process,
 *   fork-transcripts-worker.ts): the Logs spec's busy check in the built app (tests/e2e/logs-page.spec.ts, "Transcripts:
 *   a job says busy before its long call", run by the dispatched Snap e2e job). The process holds itself for 50 s in one
 *   synchronous call behind this helper; main stamps when busy and done arrived, the process when its call began and
 *   ended; the check asks that busy arrived at least a second before the call ended, and that no ping went and no
 *   silence was named in all that time;
 * - the order of the helper's own words (busy, the call, done, also on a throw): worker-job.test.ts;
 * - that every long call of the worker goes through it: transcripts-worker-answers.test.ts.
 *
 * Self-contained on purpose: no imports but types.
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
