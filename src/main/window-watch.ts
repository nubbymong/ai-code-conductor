// 2.1.3-beta.34 (freeze tracking, item 3): the window's side of a freeze.
//
// A freeze of the main process is one half; the window can hang on its own
// (its renderer busy) while main runs on. Electron says so on the window:
// 'unresponsive' once the renderer has not answered for a while, then
// 'responsive' when it does again. watchWindowResponsiveness keeps each such
// span (Date.now() times; the start is when Electron said it, after its own
// wait), logs one line when the window comes back, and hands the span to the
// freeze record (freeze-record.ts), which writes it as a freeze of the window.
// windowStateDuring says whether the window was unresponsive during a main
// stall, for the same record. readRendererLongTasks asks the page for its
// long tasks in a span's minutes (lib/long-task-summary.ts on the page):
// figures only, read back bounded, every value checked.
//
// 2.1.3-beta.37 (crash recovery phase 1, the planner's question 7): a span
// is only written once the window answers again or closes, so a window ended
// from Task Manager while it did not answer left nothing. The span's start
// and end now also go to one listener handed in at start
// (setWindowSpanListener; index.ts hands the freeze watchdog's
// noteWindowSpan, no import of the watchdog here), so the watchdog's
// heartbeat carries it and the next start can say it.
import { logInfo } from './debug-logger'

/** A span the window did not answer, Date.now() times. */
export interface UnresponsiveSpan { fromMs: number; toMs: number | null }

/** The page's long tasks in a span's minutes, as the record keeps them. */
export interface RendererLongTasks { count: number; totalMs: number; longestMs: number }

/** Spans kept (newest last). */
const KEEP = 32

let spans: UnresponsiveSpan[] = []
let clock: () => number = () => Date.now()
/** Told when a span begins (its start) and when it ends (null). */
let spanListener: ((sinceMs: number | null) => void) | null = null

/** The one listener told each span's start and end, as they happen. */
export function setWindowSpanListener(fn: ((sinceMs: number | null) => void) | null): void {
  spanListener = fn
}

function tellSpan(sinceMs: number | null): void {
  try { spanListener?.(sinceMs) } catch { /* a listener never stops the watch */ }
}
const listeners = new Set<(span: { fromMs: number; toMs: number; ms: number }) => void>()

interface WindowLike {
  on(event: 'unresponsive' | 'responsive' | 'closed', fn: () => void): unknown
}

/** Keep the window's unresponsive spans. */
export function watchWindowResponsiveness(win: WindowLike): void {
  let open: UnresponsiveSpan | null = null
  win.on('unresponsive', () => {
    if (open) return
    open = { fromMs: clock(), toMs: null }
    spans.push(open)
    if (spans.length > KEEP) spans = spans.slice(-KEEP)
    try { logInfo('[freeze] the window is not answering') } catch { /* logging never breaks the watch */ }
    tellSpan(open.fromMs)
  })
  const close = () => {
    if (!open) return
    open.toMs = clock()
    const span = { fromMs: open.fromMs, toMs: open.toMs, ms: Math.round(open.toMs - open.fromMs) }
    open = null
    tellSpan(null)
    try { logInfo(`[freeze] the window answered again after ${span.ms} ms (counted from when Electron said it was not answering)`) } catch { /* logging never breaks the watch */ }
    for (const fn of listeners) { try { fn(span) } catch { /* a listener never stops the watch */ } }
  }
  win.on('responsive', close)
  win.on('closed', close)
}

/** `fn` hears each span once the window answers again. */
export function onWindowAnsweredAgain(fn: (span: { fromMs: number; toMs: number; ms: number }) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Whether the window was unresponsive at any time from `fromMs` to `toMs`,
 *  and for how long of it. */
export function windowStateDuring(fromMs: number, toMs: number): { unresponsive: boolean; unresponsiveMs: number } {
  const now = clock()
  let ms = 0
  for (const s of spans) {
    const end = s.toMs ?? now
    const overlap = Math.min(end, toMs) - Math.max(s.fromMs, fromMs)
    if (overlap > 0) ms += overlap
  }
  return { unresponsive: ms > 0, unresponsiveMs: Math.round(ms) }
}

/** The global the page answers on (lib/long-task-summary.ts LONG_TASKS_GLOBAL). */
const LONG_TASKS_GLOBAL = '__cccLongTasks'

const count = (v: unknown, max: number): number | null =>
  (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), max) : null)

/** The page's long tasks in the minutes from `fromMs` to `toMs`; null when
 *  the page has none to say (no reader, a bad answer), 'no answer' when it
 *  did not answer within `timeoutMs` (the window itself busy). */
export async function readRendererLongTasks(
  contents: { executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>; isDestroyed?(): boolean } | null | undefined,
  fromMs: number,
  toMs: number,
  timeoutMs = 1_500,
): Promise<RendererLongTasks | null | 'no answer'> {
  if (!contents || contents.isDestroyed?.()) return null
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return null
  const code = `(typeof globalThis.${LONG_TASKS_GLOBAL} === 'function' ? globalThis.${LONG_TASKS_GLOBAL}(${Math.round(fromMs)}, ${Math.round(toMs)}) : null)`
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<'no answer'>((resolve) => { timer = setTimeout(() => resolve('no answer'), timeoutMs); (timer as { unref?: () => void }).unref?.() })
  try {
    const got = await Promise.race([Promise.resolve().then(() => contents.executeJavaScript(code, false)), late])
    if (got === 'no answer') return got
    if (!got || typeof got !== 'object') return null
    const a = got as Record<string, unknown>
    const c = count(a.count, 1_000_000)
    const total = count(a.totalMs, 86_400_000)
    const longest = count(a.longestMs, 86_400_000)
    if (c === null || total === null || longest === null) return null
    return { count: c, totalMs: total, longestMs: longest }
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Test-only: forget the spans and listeners; the clock a test hands in. */
export function _resetWindowWatchForTest(now?: () => number): void {
  spans = []
  listeners.clear()
  spanListener = null
  clock = now ?? (() => Date.now())
}
