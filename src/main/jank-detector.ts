// src/main/jank-detector.ts
// A self-rescheduling timer measures how late each tick is vs its scheduled
// interval. A large gap means the event loop was blocked (a freeze). Logs via
// logInfo so it is always captured. ADR-025: the line names the tracked
// main-thread operation in flight during the stall (main-thread-ops.ts), or
// says that none was, rather than a constant label.
//
// 2.1.3-beta.24: a stall over LONG_STALL_MS (5 s) also
// names the last IPC call the main process began and when, by its channel's
// name only (main-thread-ops.ts lastIpcCall), so a stall of minutes says what
// the app last started even when no tracked operation was in flight. Still one
// line per stall, written once the loop runs again; only names and durations.
//
// 2.1.3-beta.34 (freeze tracking): the line names what ran DURING the stall,
// never the first message handled after it. The 01:27 stall of 10 Dec said
// "the last IPC call begun: pty:write (during the stall)": that was the
// owner's own keystroke, queued while the loop was held and handled first
// once it ran again. Now: the operations in flight (each covering at least
// half of the stall; every IPC handler's synchronous part is one), else the
// slowest that overlapped it, and for a long stall the last IPC call begun
// BEFORE it (the one noted at the tick before). Each stall is also handed to
// the listeners onStall registers (the freeze record, freeze-record.ts).
//
// 2.1.3-beta.40 (FRZ40 PR 4): each tick also reads the main thread's own CPU
// time (process.threadCpuUsage()), and a stall hands the listeners the CPU the
// thread used between the tick before it and the tick that saw it. A freeze
// with nothing in flight could not say whether the app was working, the PC was
// starved or the thread was waiting inside Windows; the CPU time of the stall
// settles the first from the other two (freeze-record.ts cpu, shortWhat). One
// read is a few microseconds (the fragment has the figure). A runtime that
// cannot say leaves the figure out and the stall is handled as before.
import { logInfo } from './debug-logger'
import { lastIpcCall, stallReport, type StallReport } from './main-thread-ops'

const INTERVAL_MS = 250
const STALL_FACTOR = 4   // log when actual gap > 4x expected (>1s here)
/** A stall longer than this also names the last IPC call begun. */
export const LONG_STALL_MS = 5_000

export function reportIfStalled(actualGap: number, expected: number, log: (m: string) => void, label: string): void {
  if (actualGap > expected * STALL_FACTOR) {
    log(`[jank] main loop stalled ${Math.round(actualGap)}ms (expected ~${expected}ms) near ${label}`)
  }
}

/** An IPC call as the detector keeps it: its channel's name, and when. */
export type IpcBegun = { channel: string; at: number } | null

/** What the line says ran during a stall: the operations in flight, else the
 *  tick itself, with the slowest that overlapped when one did. A stall of
 *  `gap` over LONG_STALL_MS also names the last IPC call begun before it
 *  (`before`, noted at the tick before the stall), and how long before. */
export function jankLabel(since: number, gap: number, report: StallReport, before: IpcBegun): string {
  let label: string
  if (report.inFlight.length > 0) label = report.inFlight.map((o) => o.label).join(', ')
  else if (report.slowest) label = `tick (no tracked app operation held it); the slowest overlapping: ${report.slowest.label} (${report.slowest.ms}ms)`
  else label = 'tick (no tracked app operation in flight)'
  if (gap <= LONG_STALL_MS) return label
  if (!before) return `${label}; no IPC call had begun before it`
  return `${label}; the last IPC call begun before it: ${before.channel} (${Math.round(since - before.at)}ms before it)`
}

/** The calling thread's own CPU time so far, in ms (user and system), or null
 *  when this runtime cannot say (process.threadCpuUsage is Node 23.9 and later). */
export function threadCpuMs(): number | null {
  try {
    const read = (process as unknown as { threadCpuUsage?: () => { user: number; system: number } }).threadCpuUsage
    if (typeof read !== 'function') return null
    const u = read.call(process)
    const ms = (u.user + u.system) / 1000
    return Number.isFinite(ms) && ms >= 0 ? ms : null
  } catch { return null }
}

/** One stall the detector saw, as its listeners get it. */
export interface StallSeen {
  /** The tick before the stall, and the tick that saw it (the detector's clock). */
  since: number
  until: number
  gapMs: number
  report: StallReport
  /** The last IPC call begun before the stall. */
  before: IpcBegun
  /** The [jank] line's label. */
  label: string
  /** The main thread's own CPU time between the tick before the stall and the
   *  tick that saw it, in ms; absent when this runtime cannot say. */
  mainCpuMs?: number
}

const listeners = new Set<(s: StallSeen) => void>()
/** Listeners with a floor of their own, under the [jank] line's. */
const lower = new Set<{ floorMs: number; fn: (s: StallSeen) => void }>()

/** `fn` hears every stall the detector logs; the returned function stops it. */
export function onStall(fn: (s: StallSeen) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** `fn` hears every stall of `floorMs` or more, those too short for the [jank]
 *  line included (the freeze record, while it marks a change of screen); the
 *  returned function stops it. */
export function onStallFrom(floorMs: number, fn: (s: StallSeen) => void): () => void {
  const entry = { floorMs, fn }
  lower.add(entry)
  return () => { lower.delete(entry) }
}

let timer: ReturnType<typeof setTimeout> | null = null
let last = 0
export function startJankDetector(now: () => number = () => performance.now(), cpu: () => number | null = threadCpuMs): void {
  if (timer) return
  last = now()
  let lastCpu = cpu()
  // The last IPC call begun as of the tick before: a call begun during a
  // stall is handled after it, never the stall's own.
  let before: IpcBegun = lastIpcCall()
  const tick = () => {
    const t = now()
    const gap = t - last
    const cpuNow = cpu()
    const logged = gap > INTERVAL_MS * STALL_FACTOR
    const under = [...lower].filter((l) => gap >= l.floorMs)
    if (logged || under.length > 0) {
      const report = stallReport(last, t)
      const label = jankLabel(last, gap, report, before)
      reportIfStalled(gap, INTERVAL_MS, (m) => logInfo(m), label)
      const seen: StallSeen = { since: last, until: t, gapMs: Math.round(gap), report, before, label }
      if (cpuNow !== null && lastCpu !== null) seen.mainCpuMs = Math.max(0, Math.round(cpuNow - lastCpu))
      for (const fn of [...(logged ? listeners : []), ...under.map((l) => l.fn)]) {
        try { fn(seen) } catch { /* a listener never stops the detector */ }
      }
    }
    before = lastIpcCall()
    last = t
    lastCpu = cpuNow
    timer = setTimeout(tick, INTERVAL_MS)
    timer.unref?.()
  }
  timer = setTimeout(tick, INTERVAL_MS)
  timer.unref?.()
}

/** Test-only: stop the detector so a suite can start it again. */
export function _stopJankDetectorForTest(): void {
  if (timer) clearTimeout(timer)
  timer = null
  listeners.clear()
  lower.clear()
}
