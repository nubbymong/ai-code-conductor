// A config file's text, read on a worker thread (2.1.3-beta.39, lane FRZ39).
//
// The outside-change check of a config file kept in memory (config-kept.ts) reads
// the file here, never with fs.promises.readFile: see config-read-worker.cjs for
// why (a handle the main thread holds between loop turns loses the app's own
// save on Windows). One thread per read; a read happens only when a stat says the
// file moved, so it is rare. A worker that does not answer within
// CONFIG_READ_TIMEOUT_MS is ended and the read fails (the caller keeps what it
// had); it can only be late because the drive is not answering, which holds that
// worker alone.
//
// Rejects with an Error whose `code` is the errno name when the worker named one
// (ENOENT, EIO, ...), or 'EWORKER' when the worker itself failed, was ended, or
// answered in a shape this module does not know.
import { Worker } from 'node:worker_threads'
import workerSource from './config-read-worker.cjs?raw'

/** The worker's text, run as an eval worker. */
export const CONFIG_READ_WORKER_SOURCE: string = workerSource
/** The longest a read may take before it is ended and fails. */
export const CONFIG_READ_TIMEOUT_MS = 30_000

function failure(message: string, code: string): Error {
  return Object.assign(new Error(message), { code })
}

/** The text of `filePath` (utf-8), read on its own worker thread. */
export function readTextOffThread(filePath: string, timeoutMs: number = CONFIG_READ_TIMEOUT_MS): Promise<string> {
  return new Promise((resolve, reject) => {
    let done = false
    let worker: Worker | undefined
    const settle = (fn: () => void) => {
      if (done) return
      done = true
      clearTimeout(timer)
      fn()
    }
    const timer = setTimeout(() => {
      settle(() => reject(failure(`reading ${filePath} took longer than ${timeoutMs} ms`, 'ETIMEDOUT')))
      void worker?.terminate().catch(() => {})
    }, timeoutMs)
    try {
      worker = new Worker(CONFIG_READ_WORKER_SOURCE, { eval: true, workerData: { file: filePath }, env: {} })
    } catch (err) {
      settle(() => reject(failure(`could not start a reader: ${(err as Error)?.message ?? err}`, 'EWORKER')))
      return
    }
    worker.unref()
    worker.once('message', (m: unknown) => {
      const a = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>
      if (a.ok === true && typeof a.text === 'string') {
        const text = a.text
        settle(() => resolve(text))
      } else if (a.ok === false) {
        const code = typeof a.code === 'string' && /^[A-Z0-9_]{2,32}$/.test(a.code) ? a.code : 'EWORKER'
        const message = typeof a.message === 'string' ? a.message.slice(0, 500) : 'read failed'
        settle(() => reject(failure(message, code)))
      } else {
        settle(() => reject(failure('the reader answered in a shape not known', 'EWORKER')))
      }
    })
    worker.once('error', (err) => settle(() => reject(failure(`the reader failed: ${(err as Error)?.message ?? err}`, 'EWORKER'))))
    worker.once('exit', () => settle(() => reject(failure('the reader ended without an answer', 'EWORKER'))))
  })
}
