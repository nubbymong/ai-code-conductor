'use strict'
// The worker thread behind the start of an update's installer (2.1.3-beta.42, WAIT42 PR 5, #823;
// src/main/detached-start.ts reads this file's text and runs it as a worker thread, so nothing here
// is loaded from the app archive at run time).
//
// Why a thread: the call that holds is the creation of the process itself. The system reads the
// whole new file before it lets it run, and that held the main process for 2.1 s, and for up to
// 5 s no timer ran, in both real updates measured. Here it holds this thread alone.
//
// One request, from the main process only: `workerData`, made by detached-start.ts when it made
// this thread, with the program (`file`) and its arguments (`args`, strings). This file listens
// for no message and reads no command line, so nothing from a window, a page or another process
// can change what it starts. It starts the program detached, no shell, nothing of ours attached
// (stdin, stdout and stderr ignored), with the environment of the app (the worker is given it by
// the main process; without it Setup starts with no temp folder). It says three things, each once:
//   { at: 'taken' }                       right before the call: the start is past the point of no return
//   { at: 'started' }                     the program has started (the child's 'spawn')
//   { at: 'error', code?, message }       the start failed (the child's 'error', or the call threw)
// A request that is not a program and strings is refused with an 'error' and nothing is started.
const { workerData, parentPort } = require('node:worker_threads')
const cp = require('node:child_process')

;(function startOnce() {
  const post = (m) => {
    try { parentPort.postMessage(m) } catch { /* the main process has gone */ }
  }
  const failure = (err) => {
    const code = err && typeof err.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(err.code) ? err.code : undefined
    const message = err && typeof err.message === 'string' ? err.message.slice(0, 1000) : String(err).slice(0, 1000)
    return code ? { at: 'error', code, message } : { at: 'error', message }
  }
  const file = workerData && typeof workerData === 'object' ? workerData.file : undefined
  const args = workerData && typeof workerData === 'object' ? workerData.args : undefined
  if (typeof file !== 'string' || file.length === 0 || !Array.isArray(args) || !args.every((a) => typeof a === 'string')) {
    post({ at: 'error', message: 'no program named' })
    return
  }
  let child
  post({ at: 'taken' })
  try {
    child = cp.spawn(file, args, { detached: true, stdio: 'ignore', env: process.env })
  } catch (err) {
    post(failure(err))
    return
  }
  let told = false
  const tell = (m) => {
    if (told) return
    told = true
    try { child.unref() } catch { /* already gone */ }
    post(m)
    try { parentPort.close() } catch { /* already closed */ }
  }
  child.once('spawn', () => tell({ at: 'started' }))
  child.once('error', (err) => tell(failure(err)))
})()
