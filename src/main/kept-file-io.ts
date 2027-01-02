// What a small store kept in memory asks of the file system (2.1.3-beta.40, lane FRZ40).
//
// config-kept.ts keeps the text of a file after its last good read or write and notices a
// change made outside this process by an ASYNCHRONOUS stat, then a read. config-manager.ts
// gives it a KeptIo of its own (the CONFIG folder's). The stores that are not in CONFIG
// (the account web sessions in the channel folder, the remote machines in this install's
// data folder) use this one: the stat is fs/promises, and the read is a `read` job of the
// FILE THREAD (file-thread.ts), the same thread the rollout tail and the saves use, so no
// second kind of thread is made and a drive that does not answer holds its own thread
// alone. The read never leaves a handle of the main thread open between loop turns, so a
// save that renames over the file is never lost to it (config-kept.ts (d)).
//
// A read that gets no answer in READ_TIMEOUT_MS is given up (the check settles, what is
// kept stays and the next check asks again), so one drive that does not answer cannot
// leave a check pending for ever.
import { stat as statAsync } from 'fs/promises'
import { parse } from 'path'
import type { KeptIo } from './config-kept'
import { defaultFileThreads, type FileThreads } from './file-thread'
import { logInfo, logWarn } from './debug-logger'

/** The most a kept store's text may be: a store is kilobytes; a bigger file is not read. */
export const KEPT_READ_MAX_BYTES = 8 * 1024 * 1024
/** A check's read that has had no answer for this long is given up. */
export const KEPT_READ_TIMEOUT_MS = 30_000

function coded(message: string, code: string): Error {
  return Object.assign(new Error(message), { code })
}

/**
 * A KeptIo for a store outside CONFIG. `tag` names the store in the log lines
 * config-kept.ts writes (a store's name, never a path). `threads` is the file
 * thread to read on (a test passes its own).
 */
export function keptFileIo(tag: string, threads: () => FileThreads = defaultFileThreads): KeptIo {
  return {
    stat: (filePath) => statAsync(filePath),
    readFile: (filePath) => new Promise<string>((resolve, reject) => {
      let settled = false
      const settle = (fn: () => void): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        fn()
      }
      const timer = setTimeout(() => settle(() => reject(coded(`reading ${tag} took longer than ${KEPT_READ_TIMEOUT_MS} ms`, 'ETIMEDOUT'))), KEPT_READ_TIMEOUT_MS)
      ;(timer as { unref?: () => void }).unref?.()
      let sent = false
      try {
        sent = threads().submit({ kind: 'read', file: filePath, max: KEPT_READ_MAX_BYTES }, (a) => {
          if (a.kind === 'text') settle(() => resolve(a.bytes.toString('utf8')))
          else if (a.kind === 'toolong') settle(() => reject(coded(`${tag} is over ${KEPT_READ_MAX_BYTES} bytes`, 'EFBIG')))
          else if (a.kind === 'error') settle(() => reject(coded(`reading ${tag} failed`, /^[A-Z0-9_]{2,32}$/.test(a.name) ? a.name : 'EWORKER')))
          else settle(() => reject(coded('the reader answered in a shape not known', 'EWORKER')))
        })
      } catch {
        sent = false
      }
      if (!sent) settle(() => reject(coded('the file thread did not take the read', 'EBUSY')))
    }),
    volumeThere: (filePath) => statAsync(parse(filePath).root).then(() => true, () => false),
    note: (message, level) => (level === 'warn' ? logWarn : logInfo)(`[${tag}] ${message}`),
  }
}
