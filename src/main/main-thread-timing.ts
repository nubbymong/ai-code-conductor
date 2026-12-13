// 2.1.3-beta.34 (freeze tracking, item 1): what held the main thread, named.
//
// The 01:27 stall of 10 Dec held the main process for 8.8 s and the log could
// not say why: only a handful of program starts were timed (timedStart), and
// no synchronous file call or JSON parse was. Here one wrapper each times,
// for the whole main process, installed once at start-up over the module
// objects every caller shares:
//  - every program start of child_process (spawn, exec, execFile, fork: the
//    start itself; spawnSync, execSync, execFileSync: the whole run), through
//    timedStart (main-thread-ops.ts), named by the program's base name only;
//  - every synchronous file call of the list below that held the thread
//    FS_SLOW_MS or more, named by the call and the file's base name;
//  - a JSON.parse or JSON.stringify that held it JSON_SLOW_MS or more, or
//    handled JSON_BIG_CHARS or more, named by its size.
// Each is a main-thread operation the jank detector's line and the freeze
// record name (main-thread-ops.ts stallReport). Nothing a call answers
// changes: the same `this` and arguments, the same answer or error, and the
// function's own properties kept (util.promisify's custom form, timed too;
// realpathSync.native). A module that took a function before the install ran
// keeps the original, untimed: index.ts installs this as its first import.
// Never installed in a unit test: a test hands its own stand-in objects.
//
// 2.1.3-beta.37 (crash recovery phase 1, a hang writes its own record): the
// same wrappers also keep the hang label (main-thread-ops.ts) the freeze
// watchdog's worker reads while main is held. Before an outermost sync file
// call runs, its name, the file's base name and its drive go in; they come
// out once it returns or throws. A call on a file descriptor (readSync,
// writeSync, fsyncSync, fdatasyncSync, fstatSync, ftruncateSync, closeSync)
// names the file its openSync opened (a map of at most FD_NAMES_MAX, dropped
// at closeSync), so a hang inside fsyncSync, the likeliest call on a stuck
// drive, still names its file and drive; the slow-call label reads the same
// names. A program start or run hands timedStart the drive of the program's
// own path when it is a full path, else of its working folder, else of its
// first full-path argument: a drive, never a folder. On a beta each outermost
// call is also counted (sync-call-counts.ts) from the two clock reads the
// timing already makes. Electron's dialog.showErrorBox is wrapped by the same
// rule (installUserWaitFlag): while it waits on the user the hang label says
// so, and that wait is no hang and no freeze.
import { promisify } from 'node:util'
import { logInfo } from './debug-logger'
import { baseNameOf, clearHangCall, driveOf, isFullPath, mainThreadClock, noteFinishedOp, noteMainThreadOp, programBaseName, setHangCall, setUserWaitFlag, SLOW_START_MS, timedStart } from './main-thread-ops'
import { noteSyncCall, syncCountsOn } from './sync-call-counts'

/** A sync file call that held the thread this long is an operation. */
export const FS_SLOW_MS = 50
/** A JSON parse or stringify that held the thread this long is an operation. */
export const JSON_SLOW_MS = 50
/** A JSON text this long (characters) is an operation however quick. */
export const JSON_BIG_CHARS = 1_000_000

/** The child_process calls that start a program and return at once. */
const STARTS = ['spawn', 'exec', 'execFile', 'fork'] as const
/** The ones that run the program to its end on the thread. */
const RUNS = ['spawnSync', 'execSync', 'execFileSync'] as const
/** The ones whose first argument is a shell command line. */
const SHELL_LINE = new Set<string>(['exec', 'execSync'])

/** The synchronous file calls timed (the hang label names a call by its
 *  place in this list; the watchdog hands the list to its worker). */
export const FS_SYNC = [
  'accessSync', 'appendFileSync', 'chmodSync', 'closeSync', 'copyFileSync', 'cpSync', 'existsSync',
  'fdatasyncSync', 'fstatSync', 'fsyncSync', 'ftruncateSync', 'lstatSync', 'mkdirSync', 'mkdtempSync',
  'openSync', 'opendirSync', 'readdirSync', 'readFileSync', 'readlinkSync', 'readSync', 'realpathSync',
  'renameSync', 'rmdirSync', 'rmSync', 'statSync', 'symlinkSync', 'truncateSync', 'unlinkSync',
  'utimesSync', 'writeFileSync', 'writeSync',
] as const

/** The calls whose first argument is a file descriptor. */
const FD_CALLS = new Set<string>(['readSync', 'writeSync', 'fsyncSync', 'fdatasyncSync', 'fstatSync', 'ftruncateSync', 'closeSync'])
/** The same, by a call's place in FS_SYNC (a read of an array, not a hash, on every call). */
const IS_FD: readonly boolean[] = FS_SYNC.map((c) => FD_CALLS.has(c))
const OPEN_AT = FS_SYNC.indexOf('openSync')
const CLOSE_AT = FS_SYNC.indexOf('closeSync')
/** Descriptors named at most. */
export const FD_NAMES_MAX = 256

const WRAPPED = Symbol.for('ccc.mainThreadTiming.wrapped')

type AnyFn = (this: unknown, ...args: unknown[]) => unknown
type Target = Record<string, unknown>

/** Own properties a function carries that a wrapper must keep. */
const SKIP_PROPS = new Set<string | symbol>(['length', 'name', 'prototype', 'arguments', 'caller'])

/** Copy `from`'s own properties (string and symbol keys) onto `to`. */
function keepProps(from: AnyFn, to: AnyFn): void {
  for (const key of Reflect.ownKeys(from)) {
    if (SKIP_PROPS.has(key)) continue
    const d = Object.getOwnPropertyDescriptor(from, key)
    // Configurable on the copy, so a wrapper can put its own form in place
    // (the promisify one below); the original is never changed.
    if (d) { try { Object.defineProperty(to, key, { ...d, configurable: true }) } catch { /* a property that cannot be copied stays behind */ } }
  }
}

/** Replace `target[key]` with `wrap(original)`, once, keeping its properties;
 *  `after` then adjusts the wrapper's own copies. */
function replace(target: Target, key: string, wrap: (original: AnyFn) => AnyFn, after?: (original: AnyFn, wrapped: AnyFn) => void): void {
  const original = target[key]
  if (typeof original !== 'function' || (original as unknown as Record<symbol, unknown>)[WRAPPED]) return
  const wrapped = wrap(original as AnyFn)
  keepProps(original as AnyFn, wrapped)
  after?.(original as AnyFn, wrapped)
  Object.defineProperty(wrapped, WRAPPED, { value: true })
  try { target[key] = wrapped } catch { /* a read-only export stays as it is */ }
}

/** The program a command line starts: its first word, quoted or not. */
export function commandLineProgram(line: unknown): string {
  const s = String(line ?? '').trim()
  if (s.startsWith('"')) {
    const end = s.indexOf('"', 1)
    return end > 0 ? s.slice(1, end) : s.slice(1)
  }
  return s.split(/\s/)[0] ?? ''
}

/** The program a child_process call starts, by its arguments. */
function programOf(call: string, args: unknown[]): string {
  const first = args[0]
  if (SHELL_LINE.has(call)) return commandLineProgram(first)
  const opts = Array.isArray(args[1]) ? args[2] : args[1]
  if (opts && typeof opts === 'object' && (opts as { shell?: unknown }).shell) return commandLineProgram(first)
  return typeof first === 'string' ? first : String(first ?? '')
}

/** The platform the drive rule reads paths by (a test hands another). */
let platform: string = process.platform

/** The drive a program start or run works on: the program's own path when it
 *  is a full path, else its working folder, else its first full-path
 *  argument; '' when none says. A drive only, never a folder. */
export function runDriveOf(call: string, args: unknown[], plat: string = platform): string {
  const program = programOf(call, args)
  if (isFullPath(program, plat)) return driveOf(program, plat)
  const opts = Array.isArray(args[1]) ? args[2] : args[1]
  const cwd = opts && typeof opts === 'object' ? (opts as { cwd?: unknown }).cwd : undefined
  if (typeof cwd === 'string' && cwd) return driveOf(cwd, plat)
  if (cwd instanceof URL) return driveOf(cwd.pathname, plat)
  if (Array.isArray(args[1])) {
    for (const a of args[1] as unknown[]) if (typeof a === 'string' && isFullPath(a, plat)) return driveOf(a, plat)
  }
  return ''
}

function timeChildProcess(cp: Target): void {
  for (const call of [...STARTS, ...RUNS]) {
    const how = (RUNS as readonly string[]).includes(call) ? 'run' : 'start'
    replace(cp, call, (original) => function (this: unknown, ...args: unknown[]) {
      return timedStart(programOf(call, args), () => original.apply(this, args), how, runDriveOf(call, args))
    }, (original, wrapped) => {
      const custom = (original as unknown as Record<symbol, unknown>)[promisify.custom]
      if (typeof custom !== 'function') return
      // util.promisify(execFile) resolves {stdout, stderr} through this:
      // timed the same way, its own properties kept.
      const timedCustom = function (this: unknown, ...args: unknown[]) {
        return timedStart(programOf(call, args), () => (custom as AnyFn).apply(this, args), how, runDriveOf(call, args))
      }
      keepProps(custom as AnyFn, timedCustom)
      Object.defineProperty(wrapped, promisify.custom, { value: timedCustom, configurable: true })
    })
  }
}

/** A path argument as text: a string, a file URL's path, a Buffer's text;
 *  null for anything else. */
function pathText(first: unknown): string | null {
  if (typeof first === 'string') return first
  if (first instanceof URL) return first.pathname
  if (Buffer.isBuffer(first)) return first.toString('utf8')
  return null
}

/** Each open descriptor's file (base name) and drive, from its openSync.
 *  Dropped at closeSync. A descriptor closed by an async fs.close and its
 *  number reused by an async fs.open keeps the old names until its next
 *  openSync or closeSync here: only a label (what a hang names) can be wrong
 *  by that, never what a call answers. */
const fdNames = new Map<number, { file: string; drive: string }>()

function rememberFd(fd: number, file: string, drive: string): void {
  fdNames.delete(fd)
  if (fdNames.size >= FD_NAMES_MAX) {
    const oldest = fdNames.keys().next()
    if (!oldest.done) fdNames.delete(oldest.value)
  }
  fdNames.set(fd, { file, drive })
}

/** A file call's label: the call, and the file's base name when it names one
 *  (for a call on a descriptor, the file its openSync opened). */
function fsLabel(call: string, first: unknown): string {
  if (FD_CALLS.has(call)) {
    const n = typeof first === 'number' ? fdNames.get(first) : undefined
    return n && n.file ? `${call} of ${programBaseName(n.file)}` : call
  }
  const p = pathText(first)
  return p ? `${call} of ${programBaseName(p)}` : call
}

/** Logging a slow call makes calls of its own: never logged again from inside. */
let logging = false

function noteSlow(kind: string, label: string, t0: number, t1: number, bound: number): void {
  const ms = t1 - t0
  if (ms < bound) return
  noteFinishedOp(`${kind}.${label}`, t0, t1)
  if (ms <= SLOW_START_MS || logging) return
  logging = true
  try { logInfo(`[${kind}] ${label} held the main thread ${Math.round(ms)} ms`) } catch { /* logging never breaks a call */ } finally { logging = false }
}

/** How deep in timed file calls the thread is: a call a call makes (Node's
 *  readFileSync opens, reads and closes through the module object) keeps the
 *  outer one's label and is not counted again. */
let fsDepth = 0

/** One timed sync file call: `original` applied to `self` and `args`. The
 *  label is written before it and cleared after it, the call counted (betas),
 *  the descriptor map kept, and a slow call noted, as ever. On the hot path
 *  of every build: no object, closure or key string is made per call; the
 *  names are two locals, a drive letter is a table read. */
function runTimedFs(index: number, call: string, original: AnyFn, self: unknown, args: unknown[]): unknown {
  const outer = fsDepth === 0
  const isOpen = index === OPEN_AT
  let file = ''
  let drive = ''
  if (outer || isOpen) {
    const first = args[0]
    if (IS_FD[index]) {
      const n = typeof first === 'number' ? fdNames.get(first) : undefined
      if (n) { file = n.file; drive = n.drive }
    } else {
      const p = pathText(first)
      if (p !== null) { file = baseNameOf(p); drive = driveOf(p, platform) }
    }
    if (outer) setHangCall(index, file, drive)
  }
  fsDepth++
  const t0 = mainThreadClock()
  let answer: unknown
  try {
    answer = original.apply(self, args)
    return answer
  } finally {
    fsDepth--
    const t1 = mainThreadClock()
    if (outer) {
      clearHangCall()
      if (syncCountsOn()) noteSyncCall(call, file, drive, t1 - t0)
    }
    if (isOpen && typeof answer === 'number') rememberFd(answer, file, drive)
    else if (index === CLOSE_AT && typeof args[0] === 'number') fdNames.delete(args[0])
    if (t1 - t0 >= FS_SLOW_MS) noteSlow('fs', fsLabel(call, args[0]), t0, t1, FS_SLOW_MS)
  }
}

function timeFs(fs: Target): void {
  FS_SYNC.forEach((call, index) => {
    replace(fs, call, (original) => function (this: unknown, ...args: unknown[]) {
      return runTimedFs(index, call, original, this, args)
    })
  })
}

/** Test-only (the e2e hold, index.ts, under CCC_E2E_WATCHDOG=1 only): hold
 *  the main thread `ms` inside the file wrapper's own label path, as a
 *  readFileSync of `file` that does not return would, inside one operation. */
export function holdMainThreadForTest(ms: number, file: string): void {
  const wait = Math.max(0, Math.min(Number(ms) || 0, 600_000))
  const end = noteMainThreadOp('test hold')
  try {
    runTimedFs(FS_SYNC.indexOf('readFileSync'), 'readFileSync', (() => {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait)
    }) as AnyFn, null, [String(file ?? '')])
  } finally {
    end()
  }
}

/** Whether the last installUserWaitFlag took (reportUserWaitFlag says it). */
let userWaitWrapped = false

/** Wrap Electron's dialog.showErrorBox (index.ts's error paths, the
 *  updater's refusals) by the same rule as every call here: same arguments,
 *  same answer, it blocks exactly as before, and while it waits on the user
 *  the hang label says so. True when the wrap is in place. */
export function installUserWaitFlag(dialog: object | null | undefined): boolean {
  userWaitWrapped = false
  if (!dialog) return false
  replace(dialog as Target, 'showErrorBox', (original) => function (this: unknown, ...args: unknown[]) {
    setUserWaitFlag(true)
    try {
      return original.apply(this, args)
    } finally {
      setUserWaitFlag(false)
    }
  })
  const now = (dialog as Target).showErrorBox
  userWaitWrapped = typeof now === 'function' && (now as unknown as Record<symbol, unknown>)[WRAPPED] === true
  return userWaitWrapped
}

/** One line to `log` when the error box was not wrapped (a read-only or
 *  accessor export): then an error box left open is still recorded as a
 *  freeze, and the hang record and the next start's notice would call it a
 *  hang. Called once the log is ready (index.ts's start block), never at the
 *  install itself, which runs before the data folder is known. True when the
 *  wrap is in place. */
export function reportUserWaitFlag(log: (message: string) => void): boolean {
  if (!userWaitWrapped) {
    try { log('[freeze] the error box could not be wrapped: a wait on the user is recorded as a freeze') } catch { /* the line never stops the start */ }
  }
  return userWaitWrapped
}

const kb = (chars: number) => `${Math.round(chars / 1024)} KB`

function timeJson(json: JSON): void {
  const target = json as unknown as Target
  replace(target, 'parse', (original) => function (this: unknown, ...args: unknown[]) {
    const t0 = mainThreadClock()
    try {
      return original.apply(this, args)
    } finally {
      const t1 = mainThreadClock()
      const chars = typeof args[0] === 'string' ? args[0].length : 0
      if (t1 - t0 >= JSON_SLOW_MS || chars >= JSON_BIG_CHARS) noteSlow('JSON', `parse of ${kb(chars)}`, t0, t1, 0)
    }
  })
  replace(target, 'stringify', (original) => function (this: unknown, ...args: unknown[]) {
    const t0 = mainThreadClock()
    let out: unknown
    try {
      out = original.apply(this, args)
      return out
    } finally {
      const t1 = mainThreadClock()
      const chars = typeof out === 'string' ? out.length : 0
      if (t1 - t0 >= JSON_SLOW_MS || chars >= JSON_BIG_CHARS) noteSlow('JSON', `stringify of ${kb(chars)}`, t0, t1, 0)
    }
  })
}

/** What to time: the module objects (index.ts hands the real ones; a test,
 *  stand-ins). Each is wrapped once however often this is called. */
export interface TimingTargets {
  childProcess?: object
  fs?: object
  json?: JSON
  /** The platform the drive rule reads paths by (a test's; else this one). */
  platform?: string
}

export function installMainThreadTiming(targets: TimingTargets): void {
  if (targets.platform) platform = targets.platform
  if (targets.childProcess) timeChildProcess(targets.childProcess as Target)
  if (targets.fs) timeFs(targets.fs as Target)
  if (targets.json) timeJson(targets.json)
}

/** Test-only: forget the descriptors and the platform a test handed in. */
export function _resetMainThreadTimingForTest(): void {
  userWaitWrapped = false
  fdNames.clear()
  fsDepth = 0
  platform = process.platform
}
