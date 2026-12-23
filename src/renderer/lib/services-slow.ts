/**
 * 2.1.3-beta.40 (lane STAT40, PR 1): Slow, the one word the Services part of the
 * title bar says for a slow app. It replaces the beta "Froze N s" toast and is
 * said on every build.
 *
 * One word, two reasons, said by one pure function (slowReason):
 *  - slow NOW, read from today's freezes (DiagnosticsSnapshot.freezes; main lists
 *    them on every build): a freeze of SLOW_ALONE_MS or more, or SLOW_BURST_COUNT
 *    of SLOW_BURST_MS or more that ended within SLOW_WINDOW_MS of each other. It
 *    holds until SLOW_WINDOW_MS after the last freeze that made it so, and the part
 *    sets one timeout for that moment, none while nothing is slow. A press opens
 *    Services in Advanced at the week's line, whose Copy carries the freezes.
 *  - a cause the week raised (lib/week-raise.ts; betas only; only the running
 *    version's freezes raise), said until the week's line has been on show
 *    (inside the box of Services in Advanced; #827). A press opens Services at that line.
 * Slow now wins when both hold. A freeze counts from the moment it ended
 * (at + ms), which is when main lists it.
 */
import type { DiagnosticsSnapshot, FreezeEntry } from '../../shared/service-health'
import { unseenRaise } from './week-raise'

/** A freeze this long is slow on its own. */
export const SLOW_ALONE_MS = 20_000
/** A freeze this long counts toward three. */
export const SLOW_BURST_MS = 5_000
export const SLOW_BURST_COUNT = 3
/** Three within this long of each other are slow, and it holds this long after the last. */
export const SLOW_WINDOW_MS = 600_000

export interface SlowNow {
  /** When it stops being slow (Date.now() time): the last qualifying freeze's end, plus SLOW_WINDOW_MS. */
  until: number
}

/** Slow now, from today's freezes: when it ends, or null when nothing is slow at `now`. */
export function slowOf(freezes: readonly FreezeEntry[] | null | undefined, now: number): SlowNow | null {
  if (!Array.isArray(freezes)) return null
  const ends: Array<{ end: number; ms: number }> = []
  for (const f of freezes) {
    if (!f || !Number.isFinite(f.at) || !Number.isFinite(f.ms) || f.ms < 0) continue
    ends.push({ end: f.at + f.ms, ms: f.ms })
  }
  ends.sort((a, b) => a.end - b.end)
  const burst = ends.filter((f) => f.ms >= SLOW_BURST_MS)
  let last = -Infinity
  // A freeze qualifies when it is long on its own, or is the third of a burst: it and the two
  // burst freezes before it ended within the window.
  for (const f of ends) if (f.ms >= SLOW_ALONE_MS && f.end > last) last = f.end
  for (let i = SLOW_BURST_COUNT - 1; i < burst.length; i++) {
    if (burst[i].end - burst[i - (SLOW_BURST_COUNT - 1)].end <= SLOW_WINDOW_MS && burst[i].end > last) last = burst[i].end
  }
  if (last === -Infinity) return null
  const until = last + SLOW_WINDOW_MS
  return now < until ? { until } : null
}

/** Why the part says Slow now, or null: slow now (with its end), or a raised cause not shown yet.
 *  Slow now needs nothing of the settings; a raised cause is not said before they are loaded. */
export type SlowReason = { why: 'now'; until: number } | { why: 'raise' }

export function slowReason(snap: DiagnosticsSnapshot | null | undefined, seen: ReadonlySet<string> | null, now: number): SlowReason | null {
  if (!snap) return null
  const slow = slowOf(snap.freezes, now)
  if (slow) return { why: 'now', until: slow.until }
  // `seen` null: the settings that hold what was shown are not loaded yet, and a raised cause is not said.
  return seen !== null && unseenRaise(snap, seen).length > 0 ? { why: 'raise' } : null
}
