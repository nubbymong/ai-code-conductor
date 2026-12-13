// 2.1.3-beta.37 (crash recovery phase 1, part 5): how often each sync file
// call runs on the main thread, per file and drive, and how long it holds it.
//
// Phase 4 turns the main process's sync file calls into calls off the main
// thread, and these counts set its order: which call, on which file and
// drive, holds the thread most. The fs wrapper (main-thread-timing.ts)
// already reads the clock before and after each call, so each outermost
// call adds to one Map entry: count, total ms, longest. At most MAX_KEYS
// entries; past that a call is counted under (call, 'other', drive). Once an
// hour, at the quit and after each recorded stall, the watchdog's writer
// appends the hour's rows as one line to freeze-counts.jsonl in the log
// folder (freeze-watchdog.ts flushSyncCounts): the TOP_ROWS heaviest by total
// ms then count, the rest summed as one 'other' row. Names that differ only
// by a run of six or more hex digits or digits are folded into one there,
// never on the hot path. A file's base name and a drive only: never a
// folder. Betas only (the planner's question 4): off, nothing is counted.

/** Entries kept at most. */
export const MAX_KEYS = 4_000
/** Rows a line carries before the rest is summed. */
export const TOP_ROWS = 200
export const COUNTS_FILE = 'freeze-counts.jsonl'

interface Entry { call: string; file: string; drive: string; count: number; totalMs: number; longestMs: number }

/** One row of a line: [call, file, drive, count, totalMs, longestMs]. */
export type CountRow = [string, string, string, number, number, number]

let on = false
let since = Date.now()
const entries = new Map<string, Entry>()

/** Count from now (betas), or stop (and forget). */
export function setSyncCountsOn(v: boolean, nowMs: number = Date.now()): void {
  on = v
  entries.clear()
  since = nowMs
}

export function syncCountsOn(): boolean {
  return on
}

/** One outermost sync file call: `call` ran on `file` (base name) on `drive`
 *  for `ms`. The one function the wrapper calls. */
export function noteSyncCall(call: string, file: string, drive: string, ms: number): void {
  if (!on) return
  let key = `${call}\u0000${file}\u0000${drive}`
  let e = entries.get(key)
  if (!e) {
    if (entries.size >= MAX_KEYS) {
      key = `${call}\u0000other\u0000${drive}`
      e = entries.get(key)
      if (!e) {
        // Past the cap every call has its 'other' row (one per call and drive).
        e = { call, file: 'other', drive, count: 0, totalMs: 0, longestMs: 0 }
        entries.set(key, e)
      }
    } else {
      e = { call, file, drive, count: 0, totalMs: 0, longestMs: 0 }
      entries.set(key, e)
    }
  }
  e.count++
  e.totalMs += ms
  if (ms > e.longestMs) e.longestMs = ms
}

/** Control characters out, at most 80 units: a name as a line keeps it. */
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 80)
/** A run of six or more hex digits or digits, folded. */
const fold = (s: string) => s.replace(/[0-9a-fA-F]{6,}/g, '#')
const tenth = (ms: number) => Math.round(ms * 10) / 10

/** The rows counted since the last take (the hour's), heaviest first, at
 *  most TOP_ROWS and the rest summed as one 'other' row; the map is emptied.
 *  `from` is when the span began. */
export function takeSyncCounts(nowMs: number = Date.now()): { from: number; rows: CountRow[] } {
  const from = since
  since = nowMs
  const merged = new Map<string, Entry>()
  for (const e of entries.values()) {
    const call = clean(e.call)
    const file = fold(clean(e.file))
    const drive = clean(e.drive).slice(0, 40)
    const key = `${call}\u0000${file}\u0000${drive}`
    const m = merged.get(key)
    if (m) {
      m.count += e.count
      m.totalMs += e.totalMs
      if (e.longestMs > m.longestMs) m.longestMs = e.longestMs
    } else {
      merged.set(key, { call, file, drive, count: e.count, totalMs: e.totalMs, longestMs: e.longestMs })
    }
  }
  entries.clear()
  const all = [...merged.values()].sort((a, b) => b.totalMs - a.totalMs || b.count - a.count)
  const rows: CountRow[] = all.slice(0, TOP_ROWS).map((e) => [e.call, e.file, e.drive, e.count, tenth(e.totalMs), tenth(e.longestMs)])
  const rest = all.slice(TOP_ROWS)
  if (rest.length > 0) {
    let count = 0
    let total = 0
    let longest = 0
    for (const e of rest) { count += e.count; total += e.totalMs; if (e.longestMs > longest) longest = e.longestMs }
    rows.push(['other', 'other', 'other', count, tenth(total), tenth(longest)])
  }
  return { from, rows }
}

/** The line freeze-counts.jsonl takes for the rows since the last take;
 *  null when off or nothing was counted. */
export function takeSyncCountsLine(app: string, nowMs: number = Date.now()): string | null {
  if (!on) return null
  const { from, rows } = takeSyncCounts(nowMs)
  if (rows.length === 0) return null
  return JSON.stringify({ v: 1, at: new Date(nowMs).toISOString(), hourMs: from, app: String(app).slice(0, 40), rows })
}

/** Test-only: off, and forget every count. */
export function _resetSyncCountsForTest(): void {
  on = false
  entries.clear()
  since = Date.now()
}
