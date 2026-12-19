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
// ms then count, the rest summed as one 'other' row; and fewer rows still when
// the line would pass MAX_LINE_CHARS (the writer takes no longer a line whole:
// a line it cut would be broken JSON and the hour's data lost). Names that differ only
// by a run of six or more hex digits or digits are folded into one there,
// never on the hot path. A file's base name and a drive only: never a
// folder. Betas only (the planner's question 4): off, nothing is counted.
//
// 2.1.3-beta.40 (FRZ40 PR 4): the hour's line gains three groups beside the
// file-call rows. `starts`: each program the main thread started or ran, by its
// base name: count, total ms, longest (only file calls were counted: a program
// start held the main thread 37 s once, and nothing counted how often it
// started). `procs` and `window`: handed in by the caller on the hourly flush
// only (hourly-processes.ts): each of the app's processes by its kind or
// service name with its CPU seconds in the hour and its working set, and the
// minutes the window was hidden, unfocused and focused. The week reads these
// (freeze-week.ts) for a background process that stays busy. Whole or not at
// all: the file-call rows shrink first, then the starts and processes, never
// the window's three figures.

/** Entries kept at most. */
export const MAX_KEYS = 4_000
/** Rows a line carries before the rest is summed. */
export const TOP_ROWS = 200
/** A line's characters at most (the watchdog's writer takes no more: see
 *  MAX_APPEND_CHARS in freeze-watchdog-worker.cjs, which this equals). */
export const MAX_LINE_CHARS = 16_384
export const COUNTS_FILE = 'freeze-counts.jsonl'

interface Entry { call: string; file: string; drive: string; count: number; totalMs: number; longestMs: number }

/** One row of a line: [call, file, drive, count, totalMs, longestMs]. */
export type CountRow = [string, string, string, number, number, number]
/** One program's row: [program (base name), count, totalMs, longestMs]. */
export type StartRow = [string, number, number, number]
/** One process's row: [kind or service name, CPU seconds in the span, working set in MB]. */
export type ProcessRow = [string, number, number]
/** What the hourly flush adds from outside this module (hourly-processes.ts). */
export interface HourlyExtras {
  procs?: { fromMs: number; rows: ProcessRow[] }
  window?: { hiddenMin: number; unfocusedMin: number; focusedMin: number }
}
/** Program rows a line carries before the rest is summed. */
export const START_ROWS = 40
/** Process rows a line carries before the rest is summed. */
export const PROC_ROWS = 24

let on = false
let since = Date.now()
/** call -> file base name -> drive -> its entry. Nested, so a call adds no
 *  key string of its own to the hot path. */
const entries = new Map<string, Map<string, Map<string, Entry>>>()
let keys = 0
/** Program starts and runs: base name -> its figures. Bounded: past MAX_START_KEYS a new name is counted under 'other'. */
const starts = new Map<string, { count: number; totalMs: number; longestMs: number }>()
const MAX_START_KEYS = 500

/** Count from now (betas), or stop (and forget). */
export function setSyncCountsOn(v: boolean, nowMs: number = Date.now()): void {
  on = v
  entries.clear()
  starts.clear()
  keys = 0
  since = nowMs
}

export function syncCountsOn(): boolean {
  return on
}

/** The entry for (call, file, drive), made when it is new; past MAX_KEYS a
 *  new one is counted under (call, 'other', drive). */
function entryFor(call: string, file: string, drive: string): Entry {
  let byFile = entries.get(call)
  if (!byFile) { byFile = new Map(); entries.set(call, byFile) }
  let byDrive = byFile.get(file)
  const known = byDrive?.get(drive)
  if (known) return known
  // New key. Past the cap it is counted under (call, 'other', drive) instead,
  // and nothing is made for it: every call has its 'other' row (one per call
  // and drive), which is the one new key allowed past the cap.
  if (keys >= MAX_KEYS && file !== 'other') return entryFor(call, 'other', drive)
  if (!byDrive) { byDrive = new Map(); byFile.set(file, byDrive) }
  const e: Entry = { call, file, drive, count: 0, totalMs: 0, longestMs: 0 }
  byDrive.set(drive, e)
  keys++
  return e
}

/** One outermost sync file call: `call` ran on `file` (base name) on `drive`
 *  for `ms`. The one function the wrapper calls. */
export function noteSyncCall(call: string, file: string, drive: string, ms: number): void {
  if (!on) return
  const e = entryFor(call, file, drive)
  e.count++
  e.totalMs += ms
  if (ms > e.longestMs) e.longestMs = ms
}

/** One program the main thread started or ran (main-thread-ops.ts timedStart):
 *  `program` is its base name, `ms` the time it held the thread. */
export function noteProgramStart(program: string, ms: number): void {
  if (!on) return
  let e = starts.get(program)
  if (!e) {
    if (starts.size >= MAX_START_KEYS && program !== 'other') { noteProgramStart('other', ms); return }
    e = { count: 0, totalMs: 0, longestMs: 0 }
    starts.set(program, e)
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

/** Every entry counted since the last take, names folded and merged, the
 *  heaviest first; the map is emptied. `from` is when the span began. */
function drain(nowMs: number): { from: number; all: Entry[] } {
  const from = since
  since = nowMs
  const merged = new Map<string, Entry>()
  for (const byFile of entries.values()) {
    for (const byDrive of byFile.values()) {
      for (const e of byDrive.values()) {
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
    }
  }
  entries.clear()
  keys = 0
  return { from, all: [...merged.values()].sort((a, b) => b.totalMs - a.totalMs || b.count - a.count) }
}

/** Every program counted since the last take, names folded and merged, the
 *  heaviest first, at most `keep` rows and the rest summed as one 'other' row. */
function startRowsOf(keep: number): StartRow[] {
  const merged = new Map<string, { count: number; totalMs: number; longestMs: number }>()
  for (const [name, e] of starts) {
    const key = fold(clean(name))
    const m = merged.get(key)
    if (m) { m.count += e.count; m.totalMs += e.totalMs; if (e.longestMs > m.longestMs) m.longestMs = e.longestMs }
    else merged.set(key, { ...e })
  }
  const all = [...merged.entries()].sort((a, b) => b[1].totalMs - a[1].totalMs || b[1].count - a[1].count)
  const rows: StartRow[] = all.slice(0, keep).map(([name, e]) => [name, e.count, tenth(e.totalMs), tenth(e.longestMs)])
  const rest = all.slice(keep)
  if (rest.length > 0) {
    let count = 0
    let total = 0
    let longest = 0
    for (const [, e] of rest) { count += e.count; total += e.totalMs; if (e.longestMs > longest) longest = e.longestMs }
    rows.push(['other', count, tenth(total), tenth(longest)])
  }
  return rows
}

/** The process rows as a line keeps them: the first `keep`, the rest summed as one 'other' row. */
function procRowsOf(rows: ProcessRow[], keep: number): ProcessRow[] {
  const out = rows.slice(0, keep)
  const rest = rows.slice(keep)
  if (rest.length > 0) {
    let cpu = 0
    let mem = 0
    for (const r of rest) { cpu += r[1]; mem += r[2] }
    out.push(['other', tenth(cpu), Math.round(mem)])
  }
  return out
}

/** The `keep` heaviest rows, the rest summed as one 'other' row. */
function rowsOf(all: Entry[], keep: number): CountRow[] {
  const rows: CountRow[] = all.slice(0, keep).map((e) => [e.call, e.file, e.drive, e.count, tenth(e.totalMs), tenth(e.longestMs)])
  const rest = all.slice(keep)
  if (rest.length > 0) {
    let count = 0
    let total = 0
    let longest = 0
    for (const e of rest) { count += e.count; total += e.totalMs; if (e.longestMs > longest) longest = e.longestMs }
    rows.push(['other', 'other', 'other', count, tenth(total), tenth(longest)])
  }
  return rows
}

/** The rows counted since the last take (the hour's), heaviest first, at
 *  most TOP_ROWS and the rest summed as one 'other' row; the map is emptied.
 *  `from` is when the span began. */
export function takeSyncCounts(nowMs: number = Date.now()): { from: number; rows: CountRow[] } {
  const { from, all } = drain(nowMs)
  return { from, rows: rowsOf(all, TOP_ROWS) }
}

/** The line freeze-counts.jsonl takes for the rows since the last take;
 *  null when off or nothing was counted. At most MAX_LINE_CHARS: the lightest
 *  rows are summed into the 'other' row until it fits (long names make 200
 *  rows pass it), so no hour's data is cut into broken JSON. */
export function takeSyncCountsLine(app: string, nowMs: number = Date.now(), extras: HourlyExtras = {}): string | null {
  if (!on) return null
  const { from, all } = drain(nowMs)
  const procs = extras.procs && Array.isArray(extras.procs.rows) && extras.procs.rows.length > 0 ? extras.procs : null
  const startsAll = startRowsOf(START_ROWS)
  starts.clear()
  if (all.length === 0 && startsAll.length === 0 && !procs && !extras.window) return null
  const head = { v: 1, at: new Date(nowMs).toISOString(), hourMs: from, app: String(app).slice(0, 40) }
  let keep = Math.min(all.length, TOP_ROWS)
  let startsKeep = startsAll.length
  let procsKeep = procs ? Math.min(procs.rows.length, PROC_ROWS) : 0
  for (;;) {
    const line = JSON.stringify({
      ...head,
      rows: rowsOf(all, keep),
      ...(startsAll.length > 0 ? { starts: startsKeep >= startsAll.length ? startsAll : startsAll.slice(0, startsKeep) } : {}),
      ...(procs ? { procs: { fromMs: procs.fromMs, rows: procRowsOf(procs.rows, procsKeep) } } : {}),
      ...(extras.window ? { window: extras.window } : {}),
    })
    if (line.length <= MAX_LINE_CHARS) return line
    // The file-call rows shrink first; then the program and process rows; the window's figures never.
    if (keep > 0) keep = Math.floor(keep * 0.75)
    else if (startsKeep > 0 || procsKeep > 0) { startsKeep = Math.floor(startsKeep / 2); procsKeep = Math.floor(procsKeep / 2) }
    else return line
  }
}

/** Test-only: off, and forget every count. */
export function _resetSyncCountsForTest(): void {
  on = false
  entries.clear()
  starts.clear()
  keys = 0
  since = Date.now()
}
