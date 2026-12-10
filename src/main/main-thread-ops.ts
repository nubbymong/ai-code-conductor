// What the main thread was doing when it stalled (ADR-025).
//
// A synchronous program start (Node's spawn and execFile, node-pty's spawn)
// holds the main thread for as long as the start call takes; on Windows the
// first start of a newly written program can take seconds while the OS checks
// it. timedStart times such a start, logs one over SLOW_START_MS by the
// program's base name only ("[spawn] claude.exe took 1907 ms to start"; never
// its folder, arguments or environment), and records it, so the jank detector
// (jank-detector.ts) can name the operation in flight during a stall instead
// of a constant label. Only the starts wrapped here are tracked: a stall with
// none of them in flight is reported as such, which classes it as other work
// (another synchronous call, or the browser side's own work), not as nothing.
//
// 2.1.3-beta.24 (aicc_planning#473): the last IPC call the main process began
// is kept too (noteIpcCall; ipc-call-tracking.ts notes each one), by its
// channel's name only, never what it carried, so the detector's line for a
// stall over 5 s names it: a stall with no tracked operation in flight still
// says what the main process last started.
//
// 2.1.3-beta.34 (freeze tracking, the 01:27 stall of 10 Dec): every IPC
// handler's synchronous part is an operation too (ipc-call-tracking.ts), and
// so are every program start, a sync file call or a JSON parse or stringify
// over its bound (main-thread-timing.ts). An operation in flight is kept in
// a set until it ends; an ended one is kept only when it held the thread
// MIN_KEEP_MS or more, so the flood of short sends queued behind a stall
// (the owner's keystrokes) never pushes the stall's own operation out, and is
// never named as it. stallReport says which operations ran during a stall:
// those in flight (each covering at least half of it) and the slowest that
// overlapped it and began in its first half (or before it): the messages
// queued during a stall are handled once it ends, before the detector's tick,
// so an op that began late in the window is, for all the detector can tell,
// one of those, and is never named as the stall's.
import { logInfo } from './debug-logger'

/** A start that held the main thread longer than this is logged. */
export const SLOW_START_MS = 500

/** An ended operation shorter than this is not kept: it held the thread too
 *  briefly to explain any stall the detector logs (over 1 s). */
export const MIN_KEEP_MS = 5

/** An operation is "in flight" during a stall when it covered at least this
 *  share of it; one that covered less only overlapped it. */
export const IN_FLIGHT_SHARE = 0.5

/** At most this many operations are named as in flight. */
const IN_FLIGHT_MAX = 3

/** The ended ops kept for the detector's next look (each MIN_KEEP_MS or more). */
const KEEP = 64

interface Op { label: string; startedAt: number; endedAt: number | null }

let clock: () => number = () => performance.now()
const live = new Set<Op>()
const ended: Op[] = []

function keep(op: Op): void {
  if (op.endedAt === null || op.endedAt - op.startedAt < MIN_KEEP_MS) return
  ended.push(op)
  if (ended.length > KEEP) ended.splice(0, ended.length - KEEP)
}

/** The program's last path part (either slash), control characters dropped,
 *  at most 80 characters: a log line names the program, nothing else. */
export function programBaseName(program: string): string {
  const last = String(program ?? '').split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  return last.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 80) || 'a program'
}

/** Marks a main-thread operation as begun; the returned function ends it. */
export function noteMainThreadOp(label: string): () => void {
  const op: Op = { label, startedAt: clock(), endedAt: null }
  live.add(op)
  let done = false
  return () => {
    if (done) return
    done = true
    op.endedAt = clock()
    live.delete(op)
    keep(op)
  }
}

/** An operation that already ran, from `startedAt` to `endedAt` (the
 *  detector's clock): one timed after the fact, as a sync file call is. */
export function noteFinishedOp(label: string, startedAt: number, endedAt: number): void {
  keep({ label, startedAt, endedAt })
}

/** The detector's clock (performance.now(), or a test's). */
export function mainThreadClock(): number {
  return clock()
}

/** Every op kept, each with its end (now, for one still in flight). */
function opsWithEnds(): Array<{ op: Op; end: number }> {
  const now = clock()
  const out: Array<{ op: Op; end: number }> = []
  for (const op of ended) out.push({ op, end: op.endedAt ?? now })
  for (const op of live) out.push({ op, end: now })
  return out
}

/** The tracked operation that ran on the main thread at any time after
 *  `since` (still running, or ended after it), the longest if several did;
 *  null when none did. On the detector's clock (performance.now()).
 *  A TEST-ONLY SEAM since 2.1.3-beta.34: the jank detector reads stallReport,
 *  and nothing in the app calls this; kept for the tests that pin what an
 *  op covers. */
export function mainThreadOpSince(since: number): string | null {
  let best: Op | null = null
  let bestMs = -1
  for (const { op, end } of opsWithEnds()) {
    if (end <= since) continue
    const ms = end - Math.max(op.startedAt, since)
    if (ms > bestMs) { best = op; bestMs = ms }
  }
  return best ? best.label : null
}

/** One operation as a stall report names it: its own length so far, and how
 *  much of the stall it covered. */
export interface StallOp { label: string; ms: number; overlapMs: number }

/** What ran during a stall from `since` to `until`. */
export interface StallReport {
  /** The operations that covered at least IN_FLIGHT_SHARE of it, most first. */
  inFlight: StallOp[]
  /** Of the operations that overlapped it and began in its first half (or
   *  before it), the one that ran longest. */
  slowest: StallOp | null
}

/** The operations that ran during the stall from `since` to `until` (the
 *  detector's clock). */
export function stallReport(since: number, until: number = clock()): StallReport {
  const gap = Math.max(0, until - since)
  const middle = since + gap / 2
  const overlapping: Array<{ o: StallOp; early: boolean }> = []
  for (const { op, end } of opsWithEnds()) {
    const overlapMs = Math.min(end, until) - Math.max(op.startedAt, since)
    if (overlapMs <= 0) continue
    overlapping.push({ o: { label: op.label, ms: Math.round(end - op.startedAt), overlapMs: Math.round(overlapMs) }, early: op.startedAt < middle })
  }
  const inFlight = overlapping
    .map((x) => x.o)
    .filter((o) => gap > 0 && o.overlapMs >= gap * IN_FLIGHT_SHARE)
    .sort((a, b) => b.overlapMs - a.overlapMs)
    .slice(0, IN_FLIGHT_MAX)
  let slowest: StallOp | null = null
  for (const { o, early } of overlapping) if (early && (!slowest || o.ms > slowest.ms)) slowest = o
  return { inFlight, slowest }
}

/** How deep in timedStart calls the thread is: a start inside another (an
 *  app wrapper around a timed Node call) is timed once, by the outer one. */
let startDepth = 0

/** Runs `start` (a synchronous program start), timing it on the main thread.
 *  Returns what it returns; an error it throws goes on to the caller. With
 *  `how` 'run', the call ran the program to its end (spawnSync, execFileSync),
 *  and its label and log line say so. */
export function timedStart<T>(program: string, start: () => T, how: 'start' | 'run' = 'start'): T {
  if (startDepth > 0) return start()
  const name = programBaseName(program)
  const end = noteMainThreadOp(`${how} of ${name}`)
  const t0 = clock()
  startDepth++
  try {
    return start()
  } finally {
    startDepth--
    const ms = clock() - t0
    end()
    if (ms > SLOW_START_MS) {
      const line = how === 'run'
        ? `[spawn] ${name} ran ${Math.round(ms)} ms on the main thread`
        : `[spawn] ${name} took ${Math.round(ms)} ms to start`
      try { logInfo(line) } catch { /* logging never breaks a start */ }
    }
  }
}

/** The last IPC call the main process began: its channel, and when. */
let lastIpc: { channel: string; at: number } | null = null

/** A channel's name as a log line may carry it: letters, digits and `:._-`
 *  only, at most 80 characters. Channel names are the app's own constants;
 *  this keeps anything else out of the log all the same. */
export function ipcChannelName(channel: unknown): string {
  return String(channel ?? '').replace(/[^A-Za-z0-9:._-]/g, '').slice(0, 80) || 'an unnamed channel'
}

/** An IPC call began on `channel` (ipc-call-tracking.ts): noted by name only. */
export function noteIpcCall(channel: unknown): void {
  lastIpc = { channel: ipcChannelName(channel), at: clock() }
}

/** The last IPC call the main process began, and when (the detector's
 *  clock); null when none has. */
export function lastIpcCall(): { channel: string; at: number } | null {
  return lastIpc
}

/** Test-only: the clock the detector and the ops share. */
export function _setMainThreadClockForTest(now: () => number): void {
  clock = now
}

/** Test-only: forget every op and the last IPC call, and restore the real clock. */
export function _resetMainThreadOpsForTest(): void {
  live.clear()
  ended.length = 0
  lastIpc = null
  startDepth = 0
  clock = () => performance.now()
}
