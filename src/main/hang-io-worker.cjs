'use strict'
// One drive's io worker for the freeze watchdog (2.1.3-beta.37, crash
// recovery phase 1, a hang writes its own record). freeze-watchdog.ts reads
// this file's text and hands it to its worker (freeze-watchdog-worker.cjs),
// which runs one per drive from that text: nothing is loaded from the app
// archive at run time.
//
// Every file call here is synchronous, in this thread's own thread: never
// the main thread, never the shared pool (fs.promises), so a drive that does
// not answer holds this thread alone, and the worker that owns it sees that
// as a job not answered in time. Jobs come one at a time; each is answered
// with one message, { id, ok, ... }:
//   stat    a name that does not exist inside the watched folder, a new one
//           each time; any answer (ENOENT, another error, a stat) is an
//           answer: the drive answers.
//   append  one line to a file in the log folder, rotating past its bound to
//           .1, .2 and .3 first (as freeze-record.ts and app.log do).
//   put     the heartbeat: written beside its place, then renamed over it,
//           so a reader never sees half of it.
//   take    the heartbeat the last run left, read once at start (at most
//           MAX_TAKE_BYTES; anything else answers null).
//   hold    test-only (workerData.testHooks, set only under the e2e gate):
//           read a file that never ends (a named pipe nobody writes to), so
//           a test can make this drive stop answering.
//
// Not a worker (a test requires this file): nothing runs, and runJob is
// exported.

const MAX_TAKE_BYTES = 64 * 1024
const ROTATIONS = 3

function rotate(fs, file) {
  const name = (n) => `${file}.${n}`
  try { fs.unlinkSync(name(ROTATIONS)) } catch { /* not there */ }
  for (let n = ROTATIONS - 1; n >= 1; n--) { try { fs.renameSync(name(n), name(n + 1)) } catch { /* not there */ } }
  try { fs.renameSync(file, name(1)) } catch { /* not there */ }
}

/** Run one job with `fs` and `path`; the answer to post (without its id). */
function runJob(job, fs, path, testHooks) {
  try {
    switch (job && job.op) {
      case 'stat': {
        try { fs.statSync(path.join(String(job.folder), String(job.name)), { throwIfNoEntry: false }) } catch { /* an error is an answer too */ }
        return { ok: true }
      }
      case 'append': {
        const file = String(job.file)
        const line = `${String(job.line)}\n`
        fs.mkdirSync(path.dirname(file), { recursive: true })
        let size = 0
        try { size = fs.statSync(file).size } catch { /* not there yet */ }
        if (size > 0 && size + Buffer.byteLength(line) > Number(job.max)) rotate(fs, file)
        fs.appendFileSync(file, line, 'utf8')
        return { ok: true }
      }
      case 'put': {
        const file = String(job.file)
        const beside = `${file}.new`
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(beside, String(job.text), 'utf8')
        try {
          fs.renameSync(beside, file)
        } catch {
          // Another program may hold the file a moment (a scanner): once more.
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
          fs.renameSync(beside, file)
        }
        return { ok: true }
      }
      case 'take': {
        const file = String(job.file)
        let st = null
        try { st = fs.statSync(file, { throwIfNoEntry: false }) } catch { st = null }
        if (!st || st.size > MAX_TAKE_BYTES) return { ok: true, value: null }
        let value = null
        try { value = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { value = null }
        return { ok: true, value }
      }
      case 'hold': {
        if (!testHooks) return { ok: false, error: 'no test hooks' }
        // One read of one byte, no stat first: on a named pipe nobody
        // writes to, the read waits (a stat of a pipe may answer an error).
        let fd = -1
        try {
          fd = fs.openSync(String(job.path), 'r')
          fs.readSync(fd, Buffer.alloc(1), 0, 1, null)
        } catch { /* it answered at last */ } finally {
          if (fd >= 0) { try { fs.closeSync(fd) } catch { /* closed */ } }
        }
        return { ok: true }
      }
      default:
        return { ok: false, error: 'unknown job' }
    }
  } catch (err) {
    return { ok: false, error: String((err && err.code) || 'failed').slice(0, 40) }
  }
}

const wt = require('node:worker_threads')
if (!wt.isMainThread && wt.workerData && wt.workerData.cccHangIo === true) {
  const fs = require('node:fs')
  const path = require('node:path')
  const testHooks = wt.workerData.testHooks === true
  wt.parentPort.on('message', (job) => {
    const answer = runJob(job, fs, path, testHooks)
    try { wt.parentPort.postMessage(Object.assign({ id: job && job.id }, answer)) } catch { /* the owner has gone */ }
  })
}

module.exports = { runJob, MAX_TAKE_BYTES }
