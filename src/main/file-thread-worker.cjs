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
//   read  a whole small file: { kind: 'text', identity, size, bytes } when it is a
//         regular file no bigger than `max` (held to MAX_SPAN_BYTES), { kind:
//         'toolong', size } when it is bigger (no byte of it leaves), and an error
//         answer when it is missing or is not a file. The identity is read from the
//         OPENED file. For a branch's HEAD file, and for the text of a kept store.
//   save  a whole file written beside its name and renamed over it (2.1.3-beta.40,
//         FRZ40 pull request 2): the text staged under `<name>.<uuid>.tmp` with an
//         exclusive create and the mode given, flushed, closed, then renamed over the
//         file (waiting out a rename that a scanner holds: EBUSY everywhere, EPERM and
//         EACCES on Windows, at most 155 ms), no handle held after the job. The
//         folder is checked FIRST, by lstat: it must be a plain folder (no link) and
//         its file identity must be the one the main process proved
//         (`folder.identity`; a Windows folder with none is refused), and for
//         `folder.ownerOnly` on POSIX its mode must carry no group or other bit and it
//         must be ours. Otherwise nothing is written and the answer is
//         { kind: 'refused', why: 'folder' }, so the main thread's own path decides.
//         `sweep` removes this name's own staging files left an hour ago (a killed
//         write). Answers { kind: 'saved', size } or { kind: 'error', name, stage }
//         with the staging file removed.
//   run   one of Windows' own programs started from this thread (2.1.3-beta.40, FRZ40
//         pull request 2), so the start (the process is made on the thread that calls
//         it: 8 to 13 ms on a CI runner, 21 runs measured) is not made on the main
//         thread. By absolute path, and only whoami.exe and icacls.exe; the arguments
//         are at most 64 plain strings; the time limit is one second to two minutes;
//         the program gets the environment the job carries, none of this thread's own
//         (it has none). Run with spawnSync, no shell, no window, stdin and stderr
//         closed; stdout is kept (at most 1 MiB, as `capture` names its encoding) or
//         dropped. Answers { kind: 'ran', code, text }: `code` is the exit code of a
//         program that ended on its own, and null for one that did not (killed on the
//         limit, never started, printed past the limit); `text` is '' unless captured.
//         It runs on a thread of its own per drive (file-thread.ts), so a program held
//         by a drive that does not answer never holds a read of that drive. The job
//         carries `notAfter`, the latest time it may START: runs on one drive are in
//         order, a run can wait behind a slow one past what its caller allows, and one
//         that reaches the front after `notAfter` is answered { error, ELATE } and
//         starts nothing (its caller has given it up).
//   git   git started from this thread (2.1.3-beta.42, lane GITS42, #826), so the start is not made on the
//         main thread: the process is MADE on the thread that calls spawn, and one start of git.exe held the
//         window 14.1 s and 22.5 s on beta.41. `file` is git's working folder (its drive chooses the thread:
//         git has a thread of its own per drive, apart from the reads and from `run`). By absolute path, and
//         only git (git.exe on Windows, git elsewhere; a name only, a relative path, and the programs the `run`
//         job starts are refused). The arguments are at most 1024 plain strings; the time limit is one second
//         to two minutes and counts from the START; stdout and stderr are each bounded (1 KiB to 16 MiB) and a
//         git that writes past the bound is killed and answered ENOBUFS, never cut; the program gets the
//         environment the job carries and none of this thread's own, and on Windows the setting that keeps
//         the working folder out of the program lookup (NoDefaultCurrentDirectoryInExePath=1) whatever the job
//         carried. Run with spawnSync, no shell, no window, stdin closed. The job carries `notAfter` (the
//         latest time it may START: a git that reaches the front after it is answered { error, ELATE } and
//         starts nothing) and `endBy` (null, or the latest time it may still be running: the limit is cut to
//         what is left, and a run with less than GIT_MIN_LEFT_MS left is answered ELATE). Answers
//         { kind: 'git', code, bytes, text, error }: `code` is the exit code of a git that ended on its own
//         (null for one that did not), `bytes` its stdout whole, `text` its stderr decoded once, and `error`
//         null for a git that ended on its own, else the errno name of a start that failed (ENOENT: git or the
//         working folder is not there), ETIMEDOUT, ENOBUFS, ESIGNAL or EKILLED. The exit code and the error
//         text come TOGETHER, as the callers show or judge both.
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

/** The largest text a save job writes (a usage file is kilobytes). */
const MAX_SAVE_BYTES = 32 * 1024 * 1024
const RENAME_RETRY_DELAYS_MS = [5, 10, 20, 40, 80]
const STAGING_RE = /\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/
const STALE_STAGING_MS = 60 * 60 * 1000

function read(fs, job) {
  const max = num(job.max, 0)
  let fd = null
  try {
    fd = fs.openSync(job.file, 'r')
    const opened = fs.fstatSync(fd, { bigint: true })
    if (!opened.isFile()) return { kind: 'error', name: 'EISDIR' }
    const size = Number(opened.size)
    if (size > max) return { kind: 'toolong', size }
    const bytes = readSpan(fs, fd, 0, size)
    return { kind: 'text', identity: `${opened.dev}:${opened.ino}`, size: bytes.length, bytes }
  } catch (err) {
    return { kind: 'error', name: nameOf(err) }
  } finally {
    if (fd !== null) { try { fs.closeSync(fd) } catch { /* already closed */ } }
  }
}

/** Is `dir` the plain folder the main process proved? lstat, never a followed link. */
function folderIsProven(fs, dir, folder) {
  try {
    const st = fs.lstatSync(dir, { bigint: true })
    if (st.isSymbolicLink() || !st.isDirectory()) return false
    const identity = folder && typeof folder.identity === 'string' ? folder.identity : null
    if (identity === null) {
      // No identity was recorded: a Windows folder is never written to on that footing.
      if (process.platform === 'win32') return false
    } else if (`${st.dev}:${st.ino}` !== identity) {
      return false
    }
    if (folder && folder.ownerOnly === true && process.platform !== 'win32') {
      if ((Number(st.mode) & 0o077) !== 0) return false
      if (typeof process.getuid === 'function' && Number(st.uid) !== process.getuid()) return false
    }
    return true
  } catch {
    return false
  }
}

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

const transient = (code) => code === 'EBUSY' || (process.platform === 'win32' && (code === 'EPERM' || code === 'EACCES'))

/** This name's own staging files left an hour ago by a write that was killed (never a link, never another name's). */
function sweepStaging(fs, path, dir, name) {
  try {
    const cutoff = Date.now() - STALE_STAGING_MS
    for (const entry of fs.readdirSync(dir)) {
      const suffix = STAGING_RE.exec(entry)
      if (!suffix || entry.slice(0, entry.length - suffix[0].length) !== name) continue
      const full = path.join(dir, entry)
      try {
        const st = fs.lstatSync(full)
        if (st.isSymbolicLink()) continue
        if (st.mtimeMs < cutoff) fs.unlinkSync(full)
      } catch { /* best effort */ }
    }
  } catch { /* the folder is not listable: nothing to sweep */ }
}

function save(fs, path, job) {
  if (typeof job.text !== 'string' || job.text.length > MAX_SAVE_BYTES) return { kind: 'error', name: 'EINVAL' }
  const file = job.file
  const dir = path.dirname(file)
  const name = path.basename(file)
  const mode = Number.isInteger(job.mode) && job.mode >= 0 && job.mode <= 0o777 ? job.mode : null
  if (!folderIsProven(fs, dir, job.folder)) return { kind: 'refused', why: 'folder' }
  if (job.sweep === true) sweepStaging(fs, path, dir, name)
  let tmp = ''
  let staged = false
  for (let attempt = 0; attempt < 3 && !staged; attempt++) {
    tmp = `${file}.${require('node:crypto').randomUUID()}.tmp`
    let fd = null
    try {
      fd = mode !== null ? fs.openSync(tmp, 'wx', mode) : fs.openSync(tmp, 'wx')
      fs.writeFileSync(fd, job.text, { encoding: 'utf8' })
      fs.fsyncSync(fd)
      const closing = fd
      fd = null
      fs.closeSync(closing)
      staged = true
    } catch (err) {
      if (fd !== null) { try { fs.closeSync(fd) } catch { /* the write's error is the one answered */ } }
      const code = err && err.code
      if (code === 'EEXIST' && attempt < 2) continue
      if (code !== 'EEXIST') { try { fs.unlinkSync(tmp) } catch { /* best effort */ } }
      return { kind: 'error', name: nameOf(err), stage: 'write' }
    }
  }
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, file)
      return { kind: 'saved', size: Buffer.byteLength(job.text, 'utf8') }
    } catch (err) {
      const code = err && err.code
      if (!transient(code) || attempt >= RENAME_RETRY_DELAYS_MS.length) {
        try { fs.unlinkSync(tmp) } catch { /* best effort */ }
        return { kind: 'error', name: nameOf(err), stage: 'rename' }
      }
      sleepMs(RENAME_RETRY_DELAYS_MS[attempt])
    }
  }
}


const RUN_PROGRAMS = new Set(['icacls.exe', 'whoami.exe'])
const RUN_MAX_ARGS = 64
const RUN_MAX_ARG_BYTES = 4096
const RUN_MAX_ENV_ENTRIES = 512
const RUN_MAX_OUTPUT_BYTES = 1024 * 1024

/** One of Windows' own programs, started here and waited for (see the head of this file). */
function run(path, job) {
  const program = job.program
  if (typeof program !== 'string' || program.length === 0 || program.length > 4096 || program.includes('\0') || !path.isAbsolute(program)) return { kind: 'error', name: 'EINVAL' }
  if (!RUN_PROGRAMS.has(path.basename(program).toLowerCase())) return { kind: 'error', name: 'EINVAL' }
  const args = job.args
  if (!Array.isArray(args) || args.length > RUN_MAX_ARGS) return { kind: 'error', name: 'EINVAL' }
  for (const a of args) {
    if (typeof a !== 'string' || a.length > RUN_MAX_ARG_BYTES || a.includes('\0')) return { kind: 'error', name: 'EINVAL' }
  }
  const timeoutMs = job.timeoutMs
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) return { kind: 'error', name: 'EINVAL' }
  const capture = job.capture === undefined ? null : job.capture
  if (capture !== null && capture !== 'utf8' && capture !== 'latin1') return { kind: 'error', name: 'EINVAL' }
  const notAfter = job.notAfter
  if (typeof notAfter !== 'number' || !Number.isFinite(notAfter) || notAfter <= 0) return { kind: 'error', name: 'EINVAL' }
  const env = job.env
  if (!env || typeof env !== 'object' || Array.isArray(env)) return { kind: 'error', name: 'EINVAL' }
  const keys = Object.keys(env)
  if (keys.length > RUN_MAX_ENV_ENTRIES) return { kind: 'error', name: 'EINVAL' }
  for (const k of keys) {
    if (typeof env[k] !== 'string' || k.includes('\0') || env[k].includes('\0')) return { kind: 'error', name: 'EINVAL' }
  }
  // The caller counts its wait from the send, and the runs ahead of this one may have taken longer than it
  // allowed: a run whose time has passed is not started (its caller has answered for it already).
  if (Date.now() > notAfter) return { kind: 'error', name: 'ELATE' }
  let result
  try {
    result = require('node:child_process').spawnSync(program, args, {
      env,
      windowsHide: true,
      timeout: timeoutMs,
      stdio: ['ignore', capture === null ? 'ignore' : 'pipe', 'ignore'],
      maxBuffer: RUN_MAX_OUTPUT_BYTES,
      encoding: capture === null ? undefined : capture,
    })
  } catch {
    return { kind: 'ran', code: null, text: '' }
  }
  // `error` is set for a start that failed, a kill on the limit, and output past the limit; a signal for a
  // program that was killed: none of those is an exit code.
  if (!result || result.error || (result.signal ?? null) !== null || typeof result.status !== 'number') return { kind: 'ran', code: null, text: '' }
  return { kind: 'ran', code: result.status, text: capture !== null && typeof result.stdout === 'string' ? result.stdout : '' }
}

const GIT_MAX_ARGS = 1024
const GIT_MAX_ARG_CHARS = 8192
const GIT_MIN_OUTPUT_BYTES = 1024
const GIT_MAX_OUTPUT_BYTES = 16 * 1024 * 1024
/** A git with less time left than this before its end time is not started. */
const GIT_MIN_LEFT_MS = 100
/** A path to git on Windows: a drive and a folder, or a share (no rooted path with no drive, no device path). */
const WINDOWS_FULL_PATH = /^(?:[A-Za-z]:[\\/]|\\\\[^\\?.])/

const NO_BYTES = () => Buffer.alloc(0)

/** git started here and waited for (see the head of this file). `cp` is the test's stand-in for child_process. */
function git(path, job, cp) {
  const program = job.program
  if (typeof program !== 'string' || program.length === 0 || program.length > 4096 || program.includes('\0') || !path.isAbsolute(program)) return { kind: 'error', name: 'EINVAL' }
  const win = process.platform === 'win32'
  if (win && !WINDOWS_FULL_PATH.test(program)) return { kind: 'error', name: 'EINVAL' }
  const base = path.basename(program)
  if (win ? base.toLowerCase() !== 'git.exe' : base !== 'git') return { kind: 'error', name: 'EINVAL' }
  const args = job.args
  if (!Array.isArray(args) || args.length > GIT_MAX_ARGS) return { kind: 'error', name: 'EINVAL' }
  for (const a of args) {
    if (typeof a !== 'string' || a.length > GIT_MAX_ARG_CHARS || a.includes('\0')) return { kind: 'error', name: 'EINVAL' }
  }
  const timeoutMs = job.timeoutMs
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) return { kind: 'error', name: 'EINVAL' }
  const maxBytes = job.maxBytes
  if (typeof maxBytes !== 'number' || !Number.isInteger(maxBytes) || maxBytes < GIT_MIN_OUTPUT_BYTES || maxBytes > GIT_MAX_OUTPUT_BYTES) return { kind: 'error', name: 'EINVAL' }
  const notAfter = job.notAfter
  if (typeof notAfter !== 'number' || !Number.isFinite(notAfter) || notAfter <= 0) return { kind: 'error', name: 'EINVAL' }
  const endBy = job.endBy === undefined ? null : job.endBy
  if (endBy !== null && (typeof endBy !== 'number' || !Number.isFinite(endBy) || endBy <= 0)) return { kind: 'error', name: 'EINVAL' }
  const given = job.env
  if (!given || typeof given !== 'object' || Array.isArray(given)) return { kind: 'error', name: 'EINVAL' }
  const keys = Object.keys(given)
  if (keys.length > RUN_MAX_ENV_ENTRIES) return { kind: 'error', name: 'EINVAL' }
  for (const k of keys) {
    if (typeof given[k] !== 'string' || k.includes('\0') || given[k].includes('\0')) return { kind: 'error', name: 'EINVAL' }
  }
  const now = Date.now()
  // The caller counts its wait from the send, and the gits ahead of this one may have taken longer than it allowed.
  if (now > notAfter) return { kind: 'error', name: 'ELATE' }
  let timeout = timeoutMs
  if (endBy !== null) {
    const left = endBy - now
    if (left < GIT_MIN_LEFT_MS) return { kind: 'error', name: 'ELATE' }
    timeout = Math.min(timeoutMs, left)
  }
  // The environment is the job's, a copy; on Windows git (which starts the programs it names by name) never looks
  // for them in the working folder, whatever the caller built (every spelling of the name is replaced).
  const env = {}
  for (const k of keys) {
    if (win && k.toUpperCase() === 'NODEFAULTCURRENTDIRECTORYINEXEPATH') continue
    env[k] = given[k]
  }
  if (win) env.NoDefaultCurrentDirectoryInExePath = '1'
  const failed = (error, stderr) => ({ kind: 'git', code: null, bytes: NO_BYTES(), text: stderr || '', error })
  let result
  try {
    const childProcess = cp || require('node:child_process')
    result = childProcess.spawnSync(program, args, {
      cwd: job.file,
      env,
      windowsHide: true,
      timeout,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: maxBytes,
      encoding: 'buffer',
    })
  } catch (err) {
    return failed(nameOf(err))
  }
  if (!result) return failed('EKILLED')
  const stderr = Buffer.isBuffer(result.stderr) ? result.stderr.toString('utf8') : ''
  // `error` is set for a start that failed (ENOENT: git or the working folder), a kill on the limit (ETIMEDOUT) and
  // output past the bound (ENOBUFS): none of those is an exit code, and what a git wrote past its bound is not sent.
  if (result.error) return failed(nameOf(result.error), stderr)
  if ((result.signal ?? null) !== null) return failed('ESIGNAL', stderr)
  if (typeof result.status !== 'number') return failed('EKILLED', stderr)
  return { kind: 'git', code: result.status, bytes: Buffer.isBuffer(result.stdout) ? result.stdout : NO_BYTES(), text: stderr, error: null }
}

/** Run one job with `fs` and `path`; the answer to post (without its id). Never throws. `cp` is for a test. */
function runJob(job, fs, path, cp) {
  try {
    if (!job || typeof job !== 'object') return { kind: 'error', name: 'EINVAL' }
    if (typeof job.file !== 'string' || job.file.length === 0 || job.file.length > 4096 || job.file.includes('\0') || !path.isAbsolute(job.file)) {
      return { kind: 'error', name: 'EINVAL' }
    }
    switch (job.kind) {
      case 'gain': return gain(fs, job)
      case 'peek': return peek(fs, job)
      case 'read': return read(fs, job)
      case 'save': return save(fs, path, job)
      case 'run': return run(path, job)
      case 'git': return git(path, job, cp)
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
