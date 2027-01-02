/**
 * 2.1.3-beta.34 (freeze tracking, item 3): the window's own long tasks,
 * summarised.
 *
 * A PerformanceObserver hears each long task of this page (a task that held
 * the renderer's main thread 50 ms or more, the browser's own measure) and
 * adds it to the minute it began in: how many, their total and the longest.
 * Nothing per task is kept, logged or sent. The last KEEP_MINUTES minutes are
 * kept in memory, so a freeze record can say whether the window was busy
 * too. Main reads the minutes a freeze touched when it writes the record
 * (window-watch.ts readRendererLongTasks), through the function installed on
 * the page as LONG_TASKS_GLOBAL; it answers figures only. No IPC channel: the
 * record is the only reader.
 */

/** The page global main calls: (fromMs, toMs) => LongTaskSummary. */
export const LONG_TASKS_GLOBAL = '__cccLongTasks'

/** Minutes kept. */
export const KEEP_MINUTES = 15

const MINUTE_MS = 60_000

/** The long tasks of the minutes a span touched. */
export interface LongTaskSummary {
  /** The first minute summed (its start, Date.now() time), and the last. */
  fromMinute: number
  toMinute: number
  count: number
  totalMs: number
  longestMs: number
}

interface Bucket { count: number; totalMs: number; longestMs: number }

/** A long task as the observer hands it (the parts read). */
export interface LongTaskEntry { startTime: number; duration: number }

/** The minute buckets: one per minute that had a long task. */
export function createLongTaskBuckets(origin: number) {
  const buckets = new Map<number, Bucket>()
  const add = (e: LongTaskEntry): void => {
    if (!Number.isFinite(e.startTime) || !Number.isFinite(e.duration) || e.duration < 0) return
    const at = origin + e.startTime
    const minute = Math.floor(at / MINUTE_MS) * MINUTE_MS
    const b = buckets.get(minute) ?? { count: 0, totalMs: 0, longestMs: 0 }
    b.count += 1
    b.totalMs += e.duration
    b.longestMs = Math.max(b.longestMs, e.duration)
    buckets.set(minute, b)
    // Only the last KEEP_MINUTES minutes stay.
    const oldest = minute - KEEP_MINUTES * MINUTE_MS
    for (const k of buckets.keys()) if (k < oldest) buckets.delete(k)
  }
  /** The minutes from `fromMs` to `toMs` (Date.now() times), summed. */
  const summary = (fromMs: number, toMs: number): LongTaskSummary => {
    const fromMinute = Math.floor(fromMs / MINUTE_MS) * MINUTE_MS
    const toMinute = Math.floor(toMs / MINUTE_MS) * MINUTE_MS
    const out: LongTaskSummary = { fromMinute, toMinute, count: 0, totalMs: 0, longestMs: 0 }
    for (const [minute, b] of buckets) {
      if (minute < fromMinute || minute > toMinute) continue
      out.count += b.count
      out.totalMs += b.totalMs
      out.longestMs = Math.max(out.longestMs, b.longestMs)
    }
    out.totalMs = Math.round(out.totalMs)
    out.longestMs = Math.round(out.longestMs)
    return out
  }
  return { add, summary, size: () => buckets.size }
}

interface ObserverLike { observe(opts: { type: string; buffered?: boolean }): void }
type ObserverCtor = new (cb: (list: { getEntries(): LongTaskEntry[] }) => void) => ObserverLike

/** The page as this reads it (window, or a test's stand-in). */
export interface LongTaskHost {
  PerformanceObserver?: unknown
  performance?: { timeOrigin: number }
  [key: string]: unknown
}

/** Start summing this page's long tasks, and put the reader on the page.
 *  Nothing happens where the browser has no long-task observer. */
export function installLongTaskSummary(win: LongTaskHost = window as unknown as LongTaskHost): boolean {
  const Ctor = win.PerformanceObserver as ObserverCtor | undefined
  const origin = win.performance?.timeOrigin
  if (typeof Ctor !== 'function' || typeof origin !== 'number') return false
  const buckets = createLongTaskBuckets(origin)
  try {
    const obs = new Ctor((list) => { for (const e of list.getEntries()) buckets.add(e) })
    obs.observe({ type: 'longtask', buffered: true })
  } catch {
    return false
  }
  win[LONG_TASKS_GLOBAL] = (fromMs: unknown, toMs: unknown) =>
    (typeof fromMs === 'number' && typeof toMs === 'number' ? buckets.summary(fromMs, toMs) : null)
  return true
}
