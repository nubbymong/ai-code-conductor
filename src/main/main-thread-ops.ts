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
import { logInfo } from './debug-logger'

/** A start that held the main thread longer than this is logged. */
export const SLOW_START_MS = 500

/** The ops kept for the detector's next look: enough for one stall window. */
const KEEP = 16

interface Op { label: string; startedAt: number; endedAt: number | null }

let clock: () => number = () => performance.now()
const ops: Op[] = []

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
  ops.push(op)
  if (ops.length > KEEP) ops.splice(0, ops.length - KEEP)
  let ended = false
  return () => {
    if (ended) return
    ended = true
    op.endedAt = clock()
  }
}

/** The tracked operation that ran on the main thread at any time after
 *  `since` (still running, or ended after it), the longest if several did;
 *  null when none did. On the detector's clock (performance.now()). */
export function mainThreadOpSince(since: number): string | null {
  let best: Op | null = null
  let bestMs = -1
  const now = clock()
  for (const op of ops) {
    const end = op.endedAt ?? now
    if (end <= since) continue
    const ms = end - Math.max(op.startedAt, since)
    if (ms > bestMs) { best = op; bestMs = ms }
  }
  return best ? best.label : null
}

/** Runs `start` (a synchronous program start), timing it on the main thread.
 *  Returns what it returns; an error it throws goes on to the caller. */
export function timedStart<T>(program: string, start: () => T): T {
  const name = programBaseName(program)
  const end = noteMainThreadOp(`start of ${name}`)
  const t0 = clock()
  try {
    return start()
  } finally {
    const ms = clock() - t0
    end()
    if (ms > SLOW_START_MS) {
      try { logInfo(`[spawn] ${name} took ${Math.round(ms)} ms to start`) } catch { /* logging never breaks a start */ }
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
  ops.length = 0
  lastIpc = null
  clock = () => performance.now()
}
