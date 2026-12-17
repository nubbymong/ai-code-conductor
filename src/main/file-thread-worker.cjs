'use strict'
// The worker thread behind the file thread (2.1.3-beta.40, lane FRZ40;
// src/main/file-thread.ts reads this file's text and runs one of these per
// drive as a worker thread, so nothing here is loaded from the app archive at
// run time).
//
// Why a thread: a timer on the main thread that opens, stats or reads a file
// waits for the drive, and a drive that does not answer holds the whole app. A
// quiet rollout tail was an open, an fstat and a close every 500 ms (about 4,370
// opens an hour while a session was open); four freezes of 4 to 24 s sat in
// them. Here the same calls run in this thread, and a drive that stalls holds
// this thread alone.
//
// Every job is ONE synchronous call sequence: open, use, close. No handle is
// held between two jobs and none between two turns of any loop, because on
// Windows a rename over a file with a handle open fails (EPERM), and the app's
// own saves are rename-over saves. A job that fails still closes what it opened.
//
// The jobs, each answered once, with { kind, ... } (an answer never throws):
//   gain  what a file that grows at its end gained since `offset`. The file is
//         opened and its identity (device and file id) is read from the OPENED
//         file before a byte is read; another file at the path is answered
//         'changed' and no byte of it leaves. Then, by the file's size:
//           same   no growth (offset > 0 and the size is the offset)
//           grew   the bytes from offset to the end (a gain of at most `step`)
//           whole  a file that is no bigger than head + tail, all of it, read
//                  from its start (a first read, a smaller file than before
//                  that it was replaced by, or a gain past `step`)
//           ends   a bigger one: its first `head` bytes and its last `tail`
//                  bytes, and where the tail starts and its first complete
//                  line (tailFirst: the offset in the tail just past its
//                  first newline, 0 when it has none: the line before it is cut)
//         `read` is the bytes this job read.
//   peek  does this path exist, as lstat says (a link counts as there).
// An error (the file is missing, the drive reports one) is answered
// { kind: 'error', name } with the errno name, and nothing else.
//
// What it is given: `file` (an absolute path the main process built; nothing a
// window sent reaches here), and numbers that are held to MAX_SPAN_BYTES.
//
// Not a worker (a test, or the in-process reader requires this file): nothing
// runs, and runJob is exported.

/** The most one span of a job may read: the numbers a job names are held to this. */
const MAX_SPAN_BYTES = 8 * 1024 * 1024

const num = (v, fallback) => {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) return fallback
  return Math.min(Math.floor(n), MAX_SPAN_BYTES)
}

const nameOf = (err) => {
  if (err && typeof err.code === 'string' && err.code) return err.code
  if (err && typeof err.name === 'string' && err.name) return err.name
  return 'ERROR'
}

/** Bytes [start, end) of an open file. */
function readSpan(fs, fd, start, end) {
  const len = Math.max(0, end - start)
  const buf = Buffer.alloc(len)
  let got = 0
  while (got < len) {
    const n = fs.readSync(fd, buf, got, len - got, start + got)
    if (n <= 0) break
    got += n
  }
  return got === len ? buf : buf.subarray(0, got)
}

function gain(fs, job) {
  const offset = Number.isFinite(Number(job.offset)) && Number(job.offset) >= 0 ? Math.floor(Number(job.offset)) : 0
  const head = num(job.head, 0)
  const tail = num(job.tail, 0)
  const step = num(job.step, 0)
  const claimed = typeof job.identity === 'string' ? job.identity : null
  let fd = null
  try {
    fd = fs.openSync(job.file, 'r')
    const opened = fs.fstatSync(fd, { bigint: true })
    const identity = `${opened.dev}:${opened.ino}`
    // The identity first: no byte of another file at the path is read.
    if (claimed !== null && identity !== claimed) return { kind: 'changed', identity }
    const size = Number(opened.size)
    if (offset > 0 && size === offset) return { kind: 'same', identity, size }
    if (offset === 0 || size < offset || size - offset > step) {
      if (size <= head + tail) {
        const bytes = readSpan(fs, fd, 0, size)
        return { kind: 'whole', identity, size, bytes, read: bytes.length }
      }
      const first = readSpan(fs, fd, 0, head)
      const tailStart = size - tail
      const last = readSpan(fs, fd, tailStart, size)
      return { kind: 'ends', identity, size, head: first, tail: last, tailStart, tailFirst: last.indexOf(0x0a) + 1, read: first.length + last.length }
    }
    const bytes = readSpan(fs, fd, offset, size)
    return { kind: 'grew', identity, size, bytes, read: bytes.length }
  } catch (err) {
    return { kind: 'error', name: nameOf(err) }
  } finally {
    if (fd !== null) { try { fs.closeSync(fd) } catch { /* already closed */ } }
  }
}

function peek(fs, job) {
  try {
    return { kind: 'peek', exists: !!fs.lstatSync(job.file, { throwIfNoEntry: false }) }
  } catch (err) {
    return { kind: 'error', name: nameOf(err) }
  }
}

/** Run one job with `fs` and `path`; the answer to post (without its id). Never throws. */
function runJob(job, fs, path) {
  try {
    if (!job || typeof job !== 'object') return { kind: 'error', name: 'EINVAL' }
    if (typeof job.file !== 'string' || job.file.length === 0 || job.file.length > 4096 || job.file.includes('\0') || !path.isAbsolute(job.file)) {
      return { kind: 'error', name: 'EINVAL' }
    }
    switch (job.kind) {
      case 'gain': return gain(fs, job)
      case 'peek': return peek(fs, job)
      default: return { kind: 'error', name: 'EINVAL' }
    }
  } catch (err) {
    return { kind: 'error', name: nameOf(err) }
  }
}

;(function start() {
  let wt = null
  try { wt = require('node:worker_threads') } catch { /* not in a place that has it */ }
  const port = wt && wt.parentPort
  if (!port) return // a test, or the in-process reader: nothing to run
  const fs = require('node:fs')
  const path = require('node:path')
  port.on('message', (m) => {
    const id = m && typeof m === 'object' ? m.id : undefined
    port.postMessage({ id, answer: runJob(m && typeof m === 'object' ? m.job : undefined, fs, path) })
  })
})()

module.exports = { runJob, MAX_SPAN_BYTES }
