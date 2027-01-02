// 2.1.3-beta.34 (freeze tracking, item 4): one record per freeze.
//
// app.log says a stall happened in one line among thousands. This writes one
// JSON line per freeze to freezes.jsonl beside app.log (the same 10 MB bound
// and the same .1/.2/.3 rotation), so a freeze can be found, counted (the
// perf probes do: scripts/perf/lib/freezes.cjs) and sent whole. A freeze is
//   - a main-process stall of FREEZE_RECORD_MIN_MS or more (the jank
//     detector's onStall), with what was in flight and the slowest overlap
//     (main-thread-ops), the last IPC call begun before it, the main thread's
//     stack when the watchdog caught it (betas), whether the window was
//     answering, the window's long tasks in its minutes, and PoolWatch's
//     samples and findings for its minutes when PoolWatch is installed;
//   - a span the window did not answer (window-watch.ts), with the window's
//     long tasks and PoolWatch's samples.
// It collects COLLECT_WAIT_MS after the stall ends (the watchdog's capture
// arrives as a message once the loop runs again), then appends off the main
// thread (fs.promises), one write at a time. A freeze still being collected
// when the quit stops the record is written then, without the window's long
// tasks and PoolWatch (the quit does not wait for those reads).
//
// A sleep of the PC is no freeze. On Windows the detector's clock (and the
// wall clock) run on while the PC sleeps, so a wake looks like a stall as
// long as the sleep. A stall or a window span with the PC's own suspend or
// resume (powerMonitor, noteSystemSleep) within SLEEP_SLACK_MS of it is not
// recorded: nothing listed, nothing said, nothing for the perf count. A record is bounded at
// MAX_RECORD_CHARS. It holds no more than app.log already does: operation
// labels (a channel name, a program's or a file's base name), frame names
// with their script's base name, figures, and the app's version.
//
// Every build writes the record, and every build lists today's freezes
// (2.1.3-beta.40; they were betas only): they are kept in memory (the file's
// tail is read back at start) for the Services panel and for Slow
// (DiagnosticsSnapshot.freezes; the title bar's Services part says Slow for a
// freeze of 20 s, or three of 5 s in 10 min; renderer/lib/services-slow.ts).
// There is no toast of a freeze any more.
//
// 2.1.3-beta.37 (crash recovery phase 1): this record is written once the
// loop runs again, so a hang ended from Task Manager leaves none of it; the
// freeze watchdog's worker now writes its own 'hang' lines (v 2) while main
// is held, and this line (kind 'main', as before) closes the stall. While
// that worker runs, every line here goes to it (deps.appendLine), so one
// thread writes and rotates freezes.jsonl; without it (a test run, a worker
// that did not start) this writes as before. A stall that spanned a wait on
// the user (an error box: main-thread-ops.ts userWaitedDuring) is the
// user's, not a freeze: not recorded, as a sleep of the PC is not. Lines
// whose v is not 1 (the worker's) are skipped when read back.
//
// A CHANGE OF SCREEN (issue #848, window-home.ts): the app is busy then in ways
// no 2 s freeze shows. From the start of a change to DISPLAY_TAIL_MS after it
// settles, main's stalls of DISPLAY_STALL_MIN_MS or more and the window's long
// tasks of its minutes go into ONE line of this file, kind 'display' and v 2,
// so no reader of freezes counts it (today's list, the week's causes, the perf
// runs). The line also says how long after the first input the display came
// back, which is what the window's wait for it is set from.
//
// 2.1.3-beta.40 (FRZ40 PR 4): a main-thread record carries cpu { mainMs,
// lateMs, pcPct }: the main thread's own CPU time inside the stall (the jank
// detector), the watchdog thread's worst late look in it and the PC's load in
// it (the watchdog's worker). A freeze with nothing in flight now says whose
// it was: the app's own work (mainMs most of the length), a starved PC (mainMs
// low, the watchdog thread late or the PC loaded) or a wait inside Windows
// (all low: Not tracked). The version stays 1; a line without cpu still reads.
import * as path from 'node:path'
import { APP_NAME } from '../shared/app-name'
import { promises as fsp } from 'node:fs'
import type { FreezeEntry } from '../shared/service-health'
import { onStall, onStallFrom, type StallSeen } from './jank-detector'
import { userWaitedDuring, type StallOp } from './main-thread-ops'
import type { StackCapture, WatchdogState } from './freeze-watchdog'
import { onWindowAnsweredAgain, type RendererLongTasks } from './window-watch'
import type { PoolWatchReading } from './poolwatch-read'

/** A main stall this long or longer is recorded. */
export const FREEZE_RECORD_MIN_MS = 2_000
export const FREEZES_FILE = 'freezes.jsonl'
/** As app.log (debug-logger.ts MAX_LOG_SIZE): past this the file rotates. */
export const FREEZES_MAX_BYTES = 10 * 1024 * 1024
/** As app.log: .1, .2 and .3 are kept. */
export const FREEZES_ROTATIONS = 3
/** One record's line at most. */
export const MAX_RECORD_CHARS = 8_192
/** How long after a stall its record is collected. */
export const COLLECT_WAIT_MS = 1_500
/** Today's freezes kept for the panel. */
const TODAY_MAX = 20
/** A report's text at most. */
const MAX_REPORT_CHARS = 3_000
/** Bytes of the file read back at start. */
const LOAD_TAIL_BYTES = 512 * 1024
/** A suspend or resume of the PC this close to a stall: the stall was the sleep. */
export const SLEEP_SLACK_MS = 5_000
/** Sleep marks kept. */
const SLEEP_MARKS_MAX = 16
/** Records written at the quit, at most. */
const QUIT_MAX = 4
/** A main stall this long or longer goes into the line of a change of screen. */
export const DISPLAY_STALL_MIN_MS = 500
/** Stalls after the change settled that still belong to it. */
export const DISPLAY_TAIL_MS = 10_000
/** A line is closed this long after its change began, at the latest. */
export const DISPLAY_MARK_MAX_MS = 300_000
/** Stalls one line names at most. */
const DISPLAY_STALLS_MAX = 10

export type LongTasksReading = RendererLongTasks | null | 'no answer'

/** Whose a stall was: the main thread's CPU in it, the watchdog thread's worst
 *  late look in it and the PC's load in it (the last two when the watchdog ran). */
export interface FreezeCpu {
  mainMs: number
  lateMs?: number
  pcPct?: number
}

/** What the watchdog's worker says of a span: its worst late look, and the PC's load (null: none sampled). */
export interface PcLoad {
  lateMs: number
  pcPct: number | null
}

/** A stall whose main thread used this share of its length in CPU was the app's own work. */
export const APP_SHARE = 0.6
/** The PC's load, in percent, at which a stall that was not the app's is the PC's. */
export const PC_BUSY_PCT = 90
/** The watchdog thread this late (or half the stall, if less) in a stall: the PC was starved. */
export const PC_LATE_MS = 1_000

const finiteAtLeast0 = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

/** The cpu field as it may be trusted: null for anything that is not one. */
export function cpuOf(raw: unknown): FreezeCpu | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const a = raw as Record<string, unknown>
  if (!finiteAtLeast0(a.mainMs)) return null
  const out: FreezeCpu = { mainMs: a.mainMs }
  if (finiteAtLeast0(a.lateMs)) out.lateMs = a.lateMs
  if (finiteAtLeast0(a.pcPct) && a.pcPct <= 100) out.pcPct = a.pcPct
  return out
}

/** One line of freezes.jsonl. */
export interface FreezeRecord {
  v: 1
  /** When it began: ISO time, and Date.now() time. */
  at: string
  atMs: number
  kind: 'main' | 'window'
  ms: number
  /** What was in flight, as the [jank] line names it. */
  what: string
  inFlight?: StallOp[]
  slowest?: StallOp | null
  /** The last IPC call begun before it, and how long before. */
  lastIpc?: { channel: string; msBefore: number } | null
  /** Whose the stall was (2.1.3-beta.40); absent on a line from an older build,
   *  on a window freeze, and where this runtime cannot read the thread's CPU. */
  cpu?: FreezeCpu
  /** The main thread's stack when the watchdog caught it; else why not. */
  stack?: { frames?: string[]; error?: string; blockedMs?: number } | string
  window: { unresponsive: boolean; unresponsiveMs: number; longTasks: LongTasksReading }
  /** PoolWatch's samples for its minutes; null when PoolWatch is not
   *  installed, or not read (a freeze written at the quit). */
  poolwatch: PoolWatchReading | null
  app: string
}

interface FreezeFs {
  mkdir(p: string, o: { recursive: true }): Promise<unknown>
  stat(p: string): Promise<{ size: number }>
  appendFile(p: string, data: string, enc: 'utf8'): Promise<void>
  rename(a: string, b: string): Promise<void>
  unlink(p: string): Promise<void>
  open(p: string, flags: 'r'): Promise<{ read(buf: Buffer, off: number, len: number, pos: number): Promise<{ bytesRead: number }>; close(): Promise<void> }>
}

export interface FreezeRecordDeps {
  version: string
  /** The folder app.log is in. */
  logDir: () => string
  takeStack: (fromMs: number, toMs: number) => StackCapture | null
  watchdogState: () => WatchdogState
  windowState: (fromMs: number, toMs: number) => { unresponsive: boolean; unresponsiveMs: number }
  readLongTasks: (fromMs: number, toMs: number) => Promise<LongTasksReading>
  readPoolWatch: (fromMs: number, toMs: number) => Promise<PoolWatchReading | null>
  /** The watchdog's worker's word on a span: its worst late look and the PC's load (freeze-watchdog.ts readPcLoad). */
  readPcLoad?: (fromMs: number, toMs: number) => Promise<PcLoad | null>
  /** A new freeze (its entry is in freezesToday() now). */
  onRecord?: (entry: FreezeEntry, record: FreezeRecord) => void
  log?: (m: string) => void
  /** The freeze watchdog's writer (freeze-watchdog.ts appendLine): true when
   *  it took the line; false (or absent) and this writes it itself. */
  appendLine?: (file: 'freezes.jsonl', line: string) => boolean
  wallNow?: () => number
  collectWaitMs?: number
  maxBytes?: number
  fs?: FreezeFs
}

let deps: FreezeRecordDeps | null = null
let today: FreezeEntry[] = []
let unsubs: Array<() => void> = []
let chain: Promise<void> = Promise.resolve()
const inflight = new Set<Promise<unknown>>()
/** The records still being collected: each one's timer, and the record
 *  written at once, without the slower reads (for the quit). */
const pending = new Map<ReturnType<typeof setTimeout>, () => Promise<void>>()
/** The PC's own suspends and resumes (Date.now() times). */
let sleepMarks: number[] = []

const wall = () => (deps?.wallNow ?? Date.now)()
const fsOf = (): FreezeFs => deps?.fs ?? (fsp as unknown as FreezeFs)

function track<T>(p: Promise<T>): Promise<T> {
  inflight.add(p)
  p.finally(() => inflight.delete(p)).catch(() => { /* tracked only */ })
  return p
}

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn() } catch { return fallback }
}

/** Shrink a record, step by step, until its line fits MAX_RECORD_CHARS. */
export function boundRecord(rec: FreezeRecord): FreezeRecord {
  const fits = (r: FreezeRecord) => JSON.stringify(r).length <= MAX_RECORD_CHARS
  if (fits(rec)) return rec
  const r: FreezeRecord = JSON.parse(JSON.stringify(rec)) as FreezeRecord
  const steps: Array<() => void> = [
    () => { if (r.poolwatch) { r.poolwatch.lag = r.poolwatch.lag.slice(-3); r.poolwatch.load = r.poolwatch.load.slice(-3); r.poolwatch.findings = r.poolwatch.findings.slice(-3) } },
    () => { if (r.stack && typeof r.stack === 'object' && r.stack.frames) r.stack.frames = r.stack.frames.slice(0, 8) },
    () => { r.what = r.what.slice(0, 600); r.inFlight = r.inFlight?.map((o) => ({ ...o, label: o.label.slice(0, 200) })); if (r.slowest) r.slowest = { ...r.slowest, label: r.slowest.label.slice(0, 200) } },
    () => { if (r.poolwatch) r.poolwatch = { detailed: r.poolwatch.detailed, lag: [], load: [], findings: [], pcLagged: r.poolwatch.pcLagged } },
    () => { if (r.stack && typeof r.stack === 'object') r.stack = { ...r.stack, frames: r.stack.frames?.slice(0, 2) } },
    () => { r.what = r.what.slice(0, 200); delete r.inFlight; delete r.slowest },
  ]
  for (const step of steps) {
    step()
    if (fits(r)) return r
  }
  return { v: 1, at: r.at, atMs: r.atMs, kind: r.kind, ms: r.ms, what: r.what.slice(0, 200), ...(r.cpu ? { cpu: r.cpu } : {}), window: { unresponsive: r.window.unresponsive, unresponsiveMs: r.window.unresponsiveMs, longTasks: null }, poolwatch: null, app: r.app.slice(0, 40) }
}

/** Seconds as the report says them: tenths under 10 s, rounded first, so
 *  9.96 s reads "10" as 10 s does. */
const seconds = (ms: number) => {
  const tenths = Math.round(Math.max(0, ms) / 100) / 10
  return tenths < 10 ? tenths.toFixed(1) : String(Math.round(ms / 1000))
}

/** The text "Copy report" puts on the clipboard: the record, read aloud. */
export function reportText(rec: FreezeRecord): string {
  const lines: string[] = []
  lines.push(`${APP_NAME} ${rec.app}: froze ${seconds(rec.ms)} s from ${rec.at} (${rec.kind === 'main' ? 'the main process was held' : 'the window did not answer'})`)
  lines.push(`In flight: ${rec.what}`)
  if (rec.lastIpc) lines.push(`Last IPC call before it: ${rec.lastIpc.channel} (${rec.lastIpc.msBefore} ms before)`)
  if (rec.kind === 'main') {
    const st = rec.stack
    if (st && typeof st === 'object') lines.push(st.frames && st.frames.length > 0 ? `Stack: ${st.frames.join(' < ')}` : `Stack: not taken (${st.error ?? 'unknown'})`)
    else lines.push(`Stack: ${st ?? 'none'}`)
  }
  const cpu = rec.kind === 'main' ? cpuOf(rec.cpu) : null
  if (cpu) {
    const late = cpu.lateMs !== undefined ? `; the watchdog thread was late up to ${Math.round(cpu.lateMs)} ms` : ''
    const pc = cpu.pcPct !== undefined ? `; the PC was ${Math.round(cpu.pcPct)} % busy` : ''
    lines.push(`CPU: the main thread used ${Math.round(cpu.mainMs)} ms of its ${rec.ms} ms${late}${pc}`)
  }
  const w = rec.window
  const lt = w.longTasks === 'no answer' ? 'the window did not answer the read'
    : w.longTasks ? `${w.longTasks.count} long tasks in its minutes, ${w.longTasks.totalMs} ms in all, the longest ${w.longTasks.longestMs} ms`
      : 'no long-task figures'
  lines.push(`Window: ${w.unresponsive ? `not answering ${w.unresponsiveMs} ms of it` : 'answering'}; ${lt}`)
  const pw = rec.poolwatch
  if (pw) {
    const pc = !pw.detailed ? 'no samples (Detailed recording is off)'
      : pw.pcLagged === null ? 'no lag samples for its minutes'
        : pw.pcLagged ? 'the PC itself was slow (a probe ran a second or more late)' : 'the PC was not slow'
    const kinds = pw.findings.map((f) => `${f.kind} (${f.severity})`).join(', ')
    lines.push(`PoolWatch: ${pc}${kinds ? `; findings: ${kinds}` : ''}`)
  }
  return lines.join('\n').slice(0, MAX_REPORT_CHARS)
}

/** Characters of the short form at most. */
const SHORT_MAX = 120

/** A freeze's cause in a few words, for the week's causes (freeze-week.ts)
 *  where it names no operation of its own: the operations in flight, else the
 *  slowest that overlapped with its time; a window freeze reads Window. With
 *  nothing tracked, the CPU says whose it was (2.1.3-beta.40): App when the
 *  main thread used most of the stall's length itself, PC busy when it did not
 *  and the watchdog thread was late or the PC loaded, else Not tracked (a wait
 *  inside Windows, or no figure). The [jank] line's wording (its "no IPC call
 *  had begun" and the like) stays in `what` and the report. */
export function shortWhat(rec: FreezeRecord): string {
  if (rec.kind === 'window') return 'Window'
  const inFlight = (rec.inFlight ?? []).map((o) => o.label).filter((l) => !!l)
  if (inFlight.length > 0) return inFlight.join(', ').slice(0, SHORT_MAX)
  if (rec.slowest?.label) return `${rec.slowest.label} ${rec.slowest.ms}ms`.slice(0, SHORT_MAX)
  const cpu = cpuOf(rec.cpu)
  if (cpu && rec.ms > 0) {
    if (cpu.mainMs >= rec.ms * APP_SHARE) return 'App'
    if ((cpu.pcPct ?? 0) >= PC_BUSY_PCT || (cpu.lateMs ?? 0) >= Math.min(PC_LATE_MS, rec.ms / 2)) return 'PC busy'
  }
  return 'Not tracked'
}

function entryOf(rec: FreezeRecord): FreezeEntry {
  return { at: rec.atMs, ms: rec.ms, kind: rec.kind, report: reportText(rec) }
}

const sameDay = (a: number, b: number) => {
  const x = new Date(a)
  const y = new Date(b)
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate()
}

/** How long past midnight a freeze that ended before it stays listed (2.1.3-beta.40): the Services part
 *  says Slow for 10 minutes after the last slow freeze (renderer/lib/services-slow.ts SLOW_WINDOW_MS, the
 *  same figure), and a freeze at 23:58 must not end that at 00:00. */
export const FREEZE_CARRY_MS = 600_000

/** A freeze is listed on the day it began, and for FREEZE_CARRY_MS after it ended. */
const listed = (at: number, ms: number, now: number) => sameDay(at, now) || now - (at + ms) < FREEZE_CARRY_MS

/** Today's freezes, oldest first (every build). */
export function freezesToday(now: number = wall()): FreezeEntry[] {
  if (!deps) return []
  return today.filter((e) => listed(e.at, e.ms, now))
}

function keep(entry: FreezeEntry): void {
  if (today.some((e) => e.at === entry.at && e.kind === entry.kind)) return
  today.push(entry)
  today.sort((a, b) => a.at - b.at)
  const now = wall()
  today = today.filter((e) => listed(e.at, e.ms, now)).slice(-TODAY_MAX)
}

async function rotate(file: string): Promise<void> {
  const fs = fsOf()
  const name = (n: number) => `${file}.${n}`
  await fs.unlink(name(FREEZES_ROTATIONS)).catch(() => {})
  for (let n = FREEZES_ROTATIONS - 1; n >= 1; n--) await fs.rename(name(n), name(n + 1)).catch(() => {})
  await fs.rename(file, name(1)).catch(() => {})
}

/** Append one line, rotating first when it would pass the bound: one write
 *  at a time, all off the main thread. */
function append(line: string): Promise<void> {
  const d = deps
  if (!d) return Promise.resolve()
  // While the watchdog runs, its worker writes the line: one writer per file.
  if (d.appendLine && safe(() => d.appendLine!(FREEZES_FILE, line), false)) return Promise.resolve()
  const run = async () => {
    const fs = fsOf()
    const dir = d.logDir()
    const file = path.join(dir, FREEZES_FILE)
    await fs.mkdir(dir, { recursive: true })
    let size = 0
    try { size = (await fs.stat(file)).size } catch { /* not there yet */ }
    if (size > 0 && size + Buffer.byteLength(line) + 1 > (d.maxBytes ?? FREEZES_MAX_BYTES)) await rotate(file)
    await fs.appendFile(file, `${line}\n`, 'utf8')
  }
  const next = chain.then(run, run)
  chain = next.catch((err) => { d.log?.(`[freeze] the record was not written: ${(err as Error)?.message ?? err}`) })
  return track(chain)
}

async function finish(rec: FreezeRecord): Promise<void> {
  const d = deps
  if (!d) return
  const bounded = boundRecord(rec)
  await append(JSON.stringify(bounded))
  const entry = entryOf(bounded)
  keep(entry)
  try { d.onRecord?.(entry, bounded) } catch { /* a listener never stops the record */ }
}

/** Collect a record COLLECT_WAIT_MS from now; `quick` true: now, at the
 *  quit, without the slower reads. */
function later(fn: (quick: boolean) => Promise<void>): void {
  const d = deps
  const run = (quick: boolean) => track(fn(quick).catch((err) => d?.log?.(`[freeze] a record failed: ${(err as Error)?.message ?? err}`)))
  const t = setTimeout(() => { pending.delete(t); void run(false) }, d?.collectWaitMs ?? COLLECT_WAIT_MS)
  ;(t as { unref?: () => void }).unref?.()
  pending.set(t, () => run(true))
}

/** The PC is about to sleep, or has woken (powerMonitor 'suspend' and
 *  'resume'). */
export function noteSystemSleep(atMs: number = wall()): void {
  sleepMarks.push(atMs)
  if (sleepMarks.length > SLEEP_MARKS_MAX) sleepMarks = sleepMarks.slice(-SLEEP_MARKS_MAX)
}

/** Whether the PC slept during the span: a suspend or resume within it, or
 *  within SLEEP_SLACK_MS of either end. */
export function sleptDuring(fromMs: number, toMs: number): boolean {
  return sleepMarks.some((t) => t >= fromMs - SLEEP_SLACK_MS && t <= toMs + SLEEP_SLACK_MS)
}

const secondsText = (ms: number) => `${Math.round(ms / 1000)} s`

function stackOf(d: FreezeRecordDeps, fromMs: number, toMs: number): FreezeRecord['stack'] {
  const cap = safe(() => d.takeStack(fromMs, toMs), null)
  if (cap) {
    const out: { frames?: string[]; error?: string; blockedMs?: number } = { blockedMs: cap.blockedMs }
    if (cap.frames) out.frames = cap.frames
    if (cap.error) out.error = cap.error
    return out
  }
  const st = safe(() => d.watchdogState(), 'off' as WatchdogState)
  // Which reason applied, so a test or staging run does not read as a stable
  // build (the beta.34 VM check, finding 3).
  if (st === 'off') return 'off (not started)'
  if (typeof st === 'object' && 'off' in st) return `off (${st.off})`
  if (typeof st === 'object') return `the watchdog cannot capture: ${st.unavailable}`
  return 'none captured'
}

/** The stall's cpu: the main thread's own (the detector's), with the watchdog's
 *  worker's late looks and the PC's load when it answers (not at the quit: the
 *  slower reads are not waited for). Absent when the runtime cannot read the
 *  thread's CPU. */
async function cpuOfStall(d: FreezeRecordDeps, s: StallSeen, fromMs: number, toMs: number, quick: boolean): Promise<FreezeCpu | null> {
  if (typeof s.mainCpuMs !== 'number' || !Number.isFinite(s.mainCpuMs)) return null
  const cpu: FreezeCpu = { mainMs: Math.max(0, Math.round(s.mainCpuMs)) }
  if (quick || !d.readPcLoad) return cpu
  const read = d.readPcLoad
  const load = await Promise.resolve().then(() => read(fromMs, toMs)).catch(() => null)
  if (load && finiteAtLeast0(load.lateMs)) {
    cpu.lateMs = Math.round(load.lateMs)
    if (finiteAtLeast0(load.pcPct) && load.pcPct <= 100) cpu.pcPct = Math.round(load.pcPct)
  }
  return cpu
}

/** A stall the detector saw: recorded when it is FREEZE_RECORD_MIN_MS or more. */
export function recordStall(s: StallSeen): void {
  const d = deps
  if (!d || s.gapMs < FREEZE_RECORD_MIN_MS) return
  const toMs = wall()
  const fromMs = toMs - s.gapMs
  const lastIpc = s.before ? { channel: s.before.channel, msBefore: Math.max(0, Math.round(s.since - s.before.at)) } : null
  later(async (quick) => {
    if (sleptDuring(fromMs, toMs)) {
      d.log?.(`[freeze] a stall of ${secondsText(s.gapMs)} spanned a sleep of the PC: not a freeze, not recorded`)
      return
    }
    if (safe(() => userWaitedDuring(fromMs, toMs), false)) {
      d.log?.(`[freeze] a stall of ${secondsText(s.gapMs)} was a wait on the user (an error box): not a freeze, not recorded`)
      return
    }
    const windowNow = safe(() => d.windowState(fromMs, toMs), { unresponsive: false, unresponsiveMs: 0 })
    const [longTasks, poolwatch] = quick ? [null, null] : await Promise.all([
      d.readLongTasks(fromMs, toMs).catch(() => null),
      d.readPoolWatch(fromMs, toMs).catch(() => null),
    ])
    const cpu = await cpuOfStall(d, s, fromMs, toMs, quick)
    await finish({
      v: 1,
      at: new Date(fromMs).toISOString(),
      atMs: fromMs,
      kind: 'main',
      ms: s.gapMs,
      what: s.label,
      inFlight: s.report.inFlight,
      slowest: s.report.slowest,
      lastIpc,
      ...(cpu ? { cpu } : {}),
      // The capture arrives once the loop runs again: allow for its trip.
      stack: stackOf(d, fromMs, toMs + 1_000),
      window: { ...windowNow, longTasks },
      poolwatch,
      app: d.version,
    })
  })
}

/** A span the window did not answer. */
export function recordWindowFreeze(span: { fromMs: number; toMs: number; ms: number }): void {
  const d = deps
  if (!d) return
  later(async (quick) => {
    if (sleptDuring(span.fromMs, span.toMs)) {
      d.log?.(`[freeze] the window's ${secondsText(span.ms)} without an answer spanned a sleep of the PC: not a freeze, not recorded`)
      return
    }
    const [longTasks, poolwatch] = quick ? [null, null] : await Promise.all([
      d.readLongTasks(span.fromMs, span.toMs).catch(() => null),
      d.readPoolWatch(span.fromMs, span.toMs).catch(() => null),
    ])
    await finish({
      v: 1,
      at: new Date(span.fromMs).toISOString(),
      atMs: span.fromMs,
      kind: 'window',
      ms: span.ms,
      what: 'the window (its page did not answer)',
      window: { unresponsive: true, unresponsiveMs: span.ms, longTasks },
      poolwatch,
      app: d.version,
    })
  })
}

/** The line of one change of screen. */
export interface DisplayChangeRecord {
  v: 2
  kind: 'display'
  at: string
  atMs: number
  /** From its start to when it settled. */
  ms: number
  /** Main's stalls in it and just after it. */
  stalls: Array<{ atMs: number; ms: number; what: string }>
  /** Stalls past the ones named. */
  moreStalls: number
  /** The window's long tasks in its minutes; kept only when one was DISPLAY_STALL_MIN_MS or more. */
  longTasks: LongTasksReading
  /** How long after the first input while the screen was gone it came back. */
  inputToDisplayMs?: number
  app: string
}

interface DisplayMark {
  fromMs: number
  settledMs: number | null
  stalls: DisplayChangeRecord['stalls']
  moreStalls: number
  inputToDisplayMs?: number
  unsub: () => void
  tail: ReturnType<typeof setTimeout> | null
  max: ReturnType<typeof setTimeout>
}

let mark: DisplayMark | null = null

function displayStall(s: StallSeen): void {
  const m = mark
  if (!m) return
  const toMs = wall()
  const fromMs = toMs - s.gapMs
  // As for a freeze: a long gap with the PC's sleep in it was the sleep.
  if (s.gapMs >= FREEZE_RECORD_MIN_MS && sleptDuring(fromMs, toMs)) return
  if (m.stalls.length >= DISPLAY_STALLS_MAX) { m.moreStalls += 1; return }
  m.stalls.push({ atMs: fromMs, ms: s.gapMs, what: s.label.slice(0, 200) })
}

function dropDisplayMark(): DisplayMark | null {
  const m = mark
  if (!m) return null
  mark = null
  m.unsub()
  if (m.tail) clearTimeout(m.tail)
  clearTimeout(m.max)
  return m
}

/** Write the change's one line (at its end, or at the quit). */
function closeDisplayMark(): void {
  const d = deps
  const m = dropDisplayMark()
  if (!d || !m) return
  const toMs = m.settledMs ?? wall()
  const until = wall()
  later(async (quick) => {
    const read = quick ? null : await d.readLongTasks(m.fromMs, until).catch(() => null)
    const longTasks = read === 'no answer' || (read && read.longestMs >= DISPLAY_STALL_MIN_MS) ? read : null
    const rec: DisplayChangeRecord = {
      v: 2,
      kind: 'display',
      at: new Date(m.fromMs).toISOString(),
      atMs: m.fromMs,
      ms: toMs - m.fromMs,
      stalls: m.stalls,
      moreStalls: m.moreStalls,
      longTasks,
      ...(m.inputToDisplayMs !== undefined ? { inputToDisplayMs: Math.round(m.inputToDisplayMs) } : {}),
      app: d.version,
    }
    while (JSON.stringify(rec).length > MAX_RECORD_CHARS && rec.stalls.length > 0) { rec.stalls.pop(); rec.moreStalls += 1 }
    await append(JSON.stringify(rec))
  })
}

/** A change of screen began, or settled (window-home.ts). A change that comes
 *  while the one before is still being listened to joins its line. */
export function noteDisplayChange(phase: 'started' | 'settled'): void {
  if (!deps) return
  if (phase === 'settled') {
    if (!mark) return
    mark.settledMs = wall()
    if (mark.tail) clearTimeout(mark.tail)
    mark.tail = setTimeout(closeDisplayMark, DISPLAY_TAIL_MS)
    ;(mark.tail as { unref?: () => void }).unref?.()
    return
  }
  if (mark) {
    if (mark.tail) clearTimeout(mark.tail)
    mark.tail = null
    mark.settledMs = null
    return
  }
  const max = setTimeout(closeDisplayMark, DISPLAY_MARK_MAX_MS)
  ;(max as { unref?: () => void }).unref?.()
  mark = { fromMs: wall(), settledMs: null, stalls: [], moreStalls: 0, unsub: onStallFrom(DISPLAY_STALL_MIN_MS, displayStall), tail: null, max }
}

/** The display came back this long after the first input (window-home.ts). */
export function noteDisplayAfterInput(ms: number): void {
  if (mark && Number.isFinite(ms) && ms >= 0) mark.inputToDisplayMs = ms
}

/** A record line read back, checked: null when it is not one. */
export function readRecordLine(line: string): FreezeRecord | null {
  let r: unknown
  try { r = JSON.parse(line) } catch { return null }
  if (!r || typeof r !== 'object') return null
  const a = r as Record<string, unknown>
  if (a.v !== 1 || typeof a.atMs !== 'number' || typeof a.ms !== 'number' || (a.kind !== 'main' && a.kind !== 'window') || typeof a.what !== 'string' || typeof a.at !== 'string' || !a.window || typeof a.window !== 'object') return null
  // A cpu field is kept only as figures it can be trusted for; a line from an older build has none.
  if ('cpu' in a) {
    const cpu = cpuOf(a.cpu)
    if (cpu) a.cpu = cpu
    else delete a.cpu
  }
  return r as FreezeRecord
}

/** Read back today's freezes from the file's tail (at start). */
async function loadToday(): Promise<void> {
  const d = deps
  if (!d) return
  const fs = fsOf()
  const file = path.join(d.logDir(), FREEZES_FILE)
  let size: number
  try { size = (await fs.stat(file)).size } catch { return }
  const len = Math.min(size, LOAD_TAIL_BYTES)
  if (len <= 0) return
  const fh = await fs.open(file, 'r')
  let text: string
  try {
    const buf = Buffer.alloc(len)
    const { bytesRead } = await fh.read(buf, 0, len, size - len)
    text = buf.subarray(0, bytesRead).toString('utf8')
  } finally {
    await fh.close()
  }
  if (size > len) text = text.slice(text.indexOf('\n') + 1)
  const now = wall()
  for (const line of text.split('\n')) {
    const rec = line.trim() ? readRecordLine(line) : null
    if (rec && listed(rec.atMs, rec.ms, now)) keep(entryOf(rec))
  }
}

/** Start recording freezes. Returns a promise that settles once today's
 *  freezes have been read back. */
export function startFreezeRecord(d: FreezeRecordDeps): Promise<void> {
  stopFreezeRecord()
  deps = d
  unsubs = [onStall((s) => recordStall(s)), onWindowAnsweredAgain((span) => recordWindowFreeze(span))]
  return track(loadToday().catch((err) => { d.log?.(`[freeze] today's freezes were not read back: ${(err as Error)?.message ?? err}`) }))
}

/** Stop recording (the quit). A freeze still being collected is written now,
 *  without the slower reads, at most QUIT_MAX of them. */
export function stopFreezeRecord(): void {
  stopListening()
  closeDisplayMark()
  const quick = [...pending.values()]
  for (const t of pending.keys()) clearTimeout(t)
  pending.clear()
  for (const q of quick.slice(-QUIT_MAX)) void q()
}

function stopListening(): void {
  for (const u of unsubs) { try { u() } catch { /* gone */ } }
  unsubs = []
}

/** Test-only: every pending collection and write, settled. */
export async function _freezeRecordIdleForTest(): Promise<void> {
  while (inflight.size > 0) await Promise.allSettled([...inflight])
}

/** Test-only: stop, and forget today's freezes. */
export function _resetFreezeRecordForTest(): void {
  stopListening()
  dropDisplayMark()
  for (const t of pending.keys()) clearTimeout(t)
  pending.clear()
  sleepMarks = []
  deps = null
  today = []
  chain = Promise.resolve()
  inflight.clear()
}
