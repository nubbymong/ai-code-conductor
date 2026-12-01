// src/main/jank-detector.ts
// A self-rescheduling timer measures how late each tick is vs its scheduled
// interval. A large gap means the event loop was blocked (a freeze). Logs via
// logInfo so it is always captured. ADR-025: the line names the tracked
// main-thread operation in flight during the stall (main-thread-ops.ts), or
// says that none was, rather than a constant label.
//
// 2.1.3-beta.24 (aicc_planning#473): a stall over LONG_STALL_MS (5 s) also
// names the last IPC call the main process began and when, by its channel's
// name only (main-thread-ops.ts lastIpcCall), so a stall of minutes says what
// the app last started even when no tracked operation was in flight. Still one
// line per stall, written once the loop runs again; only names and durations.
import { logInfo } from './debug-logger'
import { lastIpcCall, mainThreadOpSince } from './main-thread-ops'

const INTERVAL_MS = 250
const STALL_FACTOR = 4   // log when actual gap > 4x expected (>1s here)
/** A stall longer than this also names the last IPC call begun (aicc_planning#473). */
export const LONG_STALL_MS = 5_000

export function reportIfStalled(actualGap: number, expected: number, log: (m: string) => void, label: string): void {
  if (actualGap > expected * STALL_FACTOR) {
    log(`[jank] main loop stalled ${Math.round(actualGap)}ms (expected ~${expected}ms) near ${label}`)
  }
}

/** What a stall that began after `since` is near: the tracked main-thread
 *  operation in flight then, else the tick itself, said to have none. A
 *  stall of `gap` over LONG_STALL_MS also names the last IPC call the main
 *  process began, and whether that was during the stall or how long before. */
export function jankLabel(since: number, gap = 0): string {
  const op = mainThreadOpSince(since) ?? 'tick (no tracked app operation in flight)'
  if (gap <= LONG_STALL_MS) return op
  const ipc = lastIpcCall()
  if (!ipc) return `${op}; no IPC call had begun`
  const when = ipc.at >= since ? 'during the stall' : `${Math.round(since - ipc.at)}ms before it`
  return `${op}; the last IPC call begun: ${ipc.channel} (${when})`
}

let timer: ReturnType<typeof setTimeout> | null = null
let last = 0
export function startJankDetector(now: () => number = () => performance.now()): void {
  if (timer) return
  last = now()
  const tick = () => {
    const t = now()
    reportIfStalled(t - last, INTERVAL_MS, (m) => logInfo(m), jankLabel(last, t - last))
    last = t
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
}
