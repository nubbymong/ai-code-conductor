/**
 * A file thread that is not one (FRZ40): the job function the worker runs
 * (src/main/file-thread-worker.cjs), called directly, answering in the same turn.
 *
 * Why: the telemetry tests run with fake timers and expect a claim's first figures,
 * and a tail's gain, in the turn that asked for them. A real worker thread answers
 * on its own clock, and the test isolation guard refuses one made in a unit test.
 * tests/unit/setup.ts hands this to the app's default (globalThis.__cccFileThreads,
 * read by src/main/file-thread.ts defaultFileThreads); a test that wants a reader
 * that is late, or never answers, passes its own to the watch through its options.
 *
 * It imports nothing from the app at run time (the types are erased), so loading it
 * in the setup file loads no `fs` ahead of a test file's own mocks: Node's own fs is
 * required here, which a test's vi.mock of the app's `fs` import does not reach.
 */
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type { FileAnswer, FileJob, FileThreads } from '../../src/main/file-thread'

const req = createRequire(resolve(__dirname, '..', '..', 'src', 'main', 'x.js'))
let runJob: ((job: unknown, fs: unknown, path: unknown) => FileAnswer) | null = null

/** One job, run now, with Node's own fs. */
export function runFileJob(job: FileJob): FileAnswer {
  if (!runJob) runJob = (req('./file-thread-worker.cjs') as { runJob: typeof runJob }).runJob
  return runJob!(job, req('node:fs'), req('node:path'))
}

export function inProcessFileThreads(): FileThreads {
  return {
    submit(job, done) {
      // A program start is never made by a unit test: refused, so the caller starts the program the way it did
      // before the file thread had the job (and the test's own stand-in for child_process answers).
      if (job.kind === 'run') return false
      // Nor a git start (GITS42): refused, and the caller answers as for a git that said nothing, never by starting git itself.
      if (job.kind === 'git') return false
      done(runFileJob(job))
      return true
    },
    shutdown() { /* nothing is running */ },
  }
}
