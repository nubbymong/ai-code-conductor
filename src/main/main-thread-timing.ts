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
import { promisify } from 'node:util'
import { logInfo } from './debug-logger'
import { mainThreadClock, noteFinishedOp, programBaseName, SLOW_START_MS, timedStart } from './main-thread-ops'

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

/** The synchronous file calls timed. */
const FS_SYNC = [
  'accessSync', 'appendFileSync', 'chmodSync', 'closeSync', 'copyFileSync', 'cpSync', 'existsSync',
  'fdatasyncSync', 'fstatSync', 'fsyncSync', 'ftruncateSync', 'lstatSync', 'mkdirSync', 'mkdtempSync',
  'openSync', 'opendirSync', 'readdirSync', 'readFileSync', 'readlinkSync', 'readSync', 'realpathSync',
  'renameSync', 'rmdirSync', 'rmSync', 'statSync', 'symlinkSync', 'truncateSync', 'unlinkSync',
  'utimesSync', 'writeFileSync', 'writeSync',
] as const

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

function timeChildProcess(cp: Target): void {
  for (const call of [...STARTS, ...RUNS]) {
    const how = (RUNS as readonly string[]).includes(call) ? 'run' : 'start'
    replace(cp, call, (original) => function (this: unknown, ...args: unknown[]) {
      return timedStart(programOf(call, args), () => original.apply(this, args), how)
    }, (original, wrapped) => {
      const custom = (original as unknown as Record<symbol, unknown>)[promisify.custom]
      if (typeof custom !== 'function') return
      // util.promisify(execFile) resolves {stdout, stderr} through this:
      // timed the same way, its own properties kept.
      const timedCustom = function (this: unknown, ...args: unknown[]) {
        return timedStart(programOf(call, args), () => (custom as AnyFn).apply(this, args), how)
      }
      keepProps(custom as AnyFn, timedCustom)
      Object.defineProperty(wrapped, promisify.custom, { value: timedCustom, configurable: true })
    })
  }
}

/** A file call's label: the call, and the file's base name when it names one. */
function fsLabel(call: string, first: unknown): string {
  let p: string | null = null
  if (typeof first === 'string') p = first
  else if (first instanceof URL) p = first.pathname
  else if (Buffer.isBuffer(first)) p = first.toString('utf8')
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

function timeFs(fs: Target): void {
  for (const call of FS_SYNC) {
    replace(fs, call, (original) => function (this: unknown, ...args: unknown[]) {
      const t0 = mainThreadClock()
      try {
        return original.apply(this, args)
      } finally {
        const t1 = mainThreadClock()
        if (t1 - t0 >= FS_SLOW_MS) noteSlow('fs', fsLabel(call, args[0]), t0, t1, FS_SLOW_MS)
      }
    })
  }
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
}

export function installMainThreadTiming(targets: TimingTargets): void {
  if (targets.childProcess) timeChildProcess(targets.childProcess as Target)
  if (targets.fs) timeFs(targets.fs as Target)
  if (targets.json) timeJson(targets.json)
}
