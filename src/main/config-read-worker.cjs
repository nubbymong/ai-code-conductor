'use strict'
// The worker thread behind the outside-change check of a config file kept in
// memory (2.1.3-beta.39, lane FRZ39; src/main/config-read-offthread.ts reads this
// file's text and runs it as a worker thread, so nothing here is loaded from
// the app archive at run time).
//
// Why a thread and not fs.promises.readFile: that call opens the file, reads it
// and closes it in separate turns of the main thread's event loop, so the main
// thread's own handle on the file stays open between them. On Windows a rename
// over a file with an open handle fails (EPERM, on NTFS and ReFS alike), and the
// app's own save is a synchronous stage-then-rename that WAITS for the rename
// with the main thread blocked, so the handle could never close and the save
// was lost. Here the file is opened, read and closed inside ONE synchronous call
// in this thread, a millisecond at most, and the main thread holds no handle at
// any time: a save that meets it waits that millisecond (the rename retry) and
// goes through. A drive that does not answer holds this thread alone.
//
// One request, from the main process only (nothing from a renderer reaches
// it): `file`, the path to read. It answers exactly once, with
// { ok: true, text } or { ok: false, code?, message }. `code` is the error's
// errno name (ENOENT, EIO, ...), so the caller can tell a file that is gone from
// one that could not be read.
const { workerData, parentPort } = require('node:worker_threads')
const fs = require('node:fs')

;(function readOnce() {
  const file = workerData && typeof workerData === 'object' ? workerData.file : undefined
  if (typeof file !== 'string' || file.length === 0) {
    parentPort.postMessage({ ok: false, message: 'no file named' })
    return
  }
  try {
    parentPort.postMessage({ ok: true, text: fs.readFileSync(file, 'utf-8') })
  } catch (err) {
    const code = err && typeof err.code === 'string' ? err.code : undefined
    const message = err && typeof err.message === 'string' ? err.message : String(err)
    parentPort.postMessage({ ok: false, ...(code ? { code } : {}), message })
  }
})()
