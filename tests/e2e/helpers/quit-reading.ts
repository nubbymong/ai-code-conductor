/**
 * What a hang record quit keeps and what it judges (2.1.3-beta.39, lane SNAP39;
 * tests/e2e/hang-record.spec.ts). No Playwright import, so the unit suite reads
 * this directly (tests/unit/e2e-snap-steady.test.ts).
 *
 * The app's promise is that a quit with a drive that does not answer ENDS within
 * 5 s. The quit's own time, from the request to the process's end, is more than
 * the app: a hundred ci.yml runs (the beta.39 investigation) had 180 control quits with a
 * median of 205 ms, eleven above 1 s and three above 5 s (run 49590286151: 471,
 * 6617 and 6081 ms, in a window where the whole test ran 30.8 s against 13.6 to
 * 13.9 s and each launch and close cycle 5.9 s against 3.4 s: a slow runner). The
 * quit with a stuck drive, which runs the same teardown and ends the process at
 * the app's `quit` event, was above 1 s in none of 58 runs (the longest 640 ms),
 * in jobs with slow controls too. The slow tail is therefore the process's exit
 * after `quit`, Electron's and Node's own shutdown, not the renderer's close or
 * the teardown the app runs.
 *
 * So each quit is read in three times, and judged at two bounds:
 *   - msToQuitEvent: the request to the app's `quit` event (the part the app
 *     controls): under QUIT_EVENT_BOUND_MS (5 s), as before;
 *   - msQuitToExit: the `quit` event to the process's end;
 *   - quitMs: the request to the process's end: under QUIT_EXIT_CEILING_MS (15 s),
 *     a runner-slowness ceiling that is printed with the reading each time. The
 *     quit with a drive that does not answer is the exception: the quit guard
 *     ends the process itself, at the `quit` event, so no shutdown of Electron's
 *     is left to be slow, and its whole quit stays under the app's own 5 s
 *     (QUIT_STUCK_BOUND_MS), as it was before this lane.
 * A quit whose `quit` event time was not read is a problem, never a pass: the
 * bound cannot be judged, and none is loosened without its reading.
 */

/** The bound on the request to the app's `quit` event: what the app controls. */
export const QUIT_EVENT_BOUND_MS = 5_000
/** The ceiling on the request to the process's end: a slow runner's, not the app's promise. */
export const QUIT_EXIT_CEILING_MS = 15_000
/** The bound on the whole quit with a drive that does not answer: the app's promise (it ends within 5 s), as the process is ended by the app itself. */
export const QUIT_STUCK_BOUND_MS = 5_000

/** One os.cpus() reading, every core summed: the idle ticks and all of them. */
export interface CpuTimes { idle: number; total: number }

/** os.cpus()'s entries in, their times summed over every core. */
export function cpuTimesOf(cpus: ReadonlyArray<{ times: { user: number; nice: number; sys: number; idle: number; irq: number } }>): CpuTimes {
  let idle = 0
  let total = 0
  for (const c of cpus) {
    idle += c.times.idle
    total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq
  }
  return { idle, total }
}

/** The share of the machine that was not idle between two readings, in percent to one decimal; null when no time passed between them. */
export function cpuBusyPct(before: CpuTimes, after: CpuTimes): number | null {
  const total = after.total - before.total
  if (!(total > 0)) return null
  return Math.round(((total - (after.idle - before.idle)) / total) * 1000) / 10
}

/** The line the app's quit hook writes to its output; the time follows. armQuitStamp has the same text inline (it must be self-contained, as
 *  Playwright sends it as source text); the unit test pins that what it writes starts with this. */
export const QUIT_STAMP_LINE = '[ccc-e2e] quit-event '
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** What armQuitStamp uses of the process it runs in. */
export interface QuitHost {
  getBuiltinModule?: (id: string) => unknown
  mainModule?: { require?: (id: string) => unknown } | null
  stdout: { write(text: string): unknown }
}

/**
 * Runs in main (Playwright's app.evaluate, with Electron's module first): at the
 * app's `quit` event the time (Date.now()) is written to `file` and to the
 * output, before anything else is done at the event. prependOnceListener puts
 * it ahead of the app's own `quit` listener: the quit guard (freeze-watchdog.ts
 * quitGuard) ends the process at that event, so a listener added after it would
 * never run in the stuck-drive quit. Each stamp is tried alone, so a file that
 * cannot be written leaves the output's, and the reverse; neither can stop the
 * quit. Answers `file+stdout`, or `stdout` when no module for the file could be
 * had (process.getBuiltinModule, else process.mainModule.require). Self-contained
 * (Playwright sends it as its source text): no name from this module is in it.
 * `host` is the process; it is given only by the unit test.
 */
export function armQuitStamp(electron: { app: { prependOnceListener(event: 'quit', fn: () => void): unknown } }, file: string, host: QuitHost = process as unknown as QuitHost): string {
  let fs: { writeFileSync(path: string, text: string): void } | undefined
  try { fs = host.getBuiltinModule?.('node:fs') as typeof fs } catch { fs = undefined }
  if (!fs) {
    try { fs = host.mainModule?.require?.('fs') as typeof fs } catch { fs = undefined }
  }
  electron.app.prependOnceListener('quit', () => {
    const at = Date.now()
    try { host.stdout.write('[ccc-e2e] quit-event ' + String(at) + '\n') } catch { /* the output may be closed: the file's stamp stands */ }
    try { fs?.writeFileSync(file, String(at)) } catch { /* the output's stamp stands */ }
  })
  return fs ? 'file+stdout' : 'stdout'
}

/** The time the hook stamped: the file's (a bare number), else the last quit-event line of the app's output; null for neither. */
export function parseQuitStamp(fileText: string | null, stdoutText: string): { at: number; from: 'file' | 'stdout' } | null {
  const fromFile = /^\s*(\d{10,})\s*$/.exec(fileText ?? '')
  if (fromFile) return { at: Number(fromFile[1]), from: 'file' }
  let last: RegExpExecArray | null = null
  for (const m of stdoutText.matchAll(new RegExp(`${escapeRegExp(QUIT_STAMP_LINE)}(\\d{10,})`, 'g'))) last = m
  return last ? { at: Number(last[1]), from: 'stdout' } : null
}

/** One quit as read. */
export interface QuitReading {
  /** The request to the process's end, in ms; null when it had not ended by itself within the wait (its tree was killed then). */
  quitMs: number | null
  /** The request to the app's `quit` event; null when the hook's time was not read. */
  msToQuitEvent: number | null
  /** The `quit` event to the process's end. */
  msQuitToExit: number | null
  /** The machine's busy share (percent) from the request to the process's end. */
  cpuBusyPct: number | null
  /** Where the `quit` event's time was read from. */
  stampFrom: 'file' | 'stdout' | null
  /** What armed the hook (armQuitStamp's answer, or why it was not armed). */
  armed: string
}

/** The times of one quit (Date.now(), the test's and main's own clock on one machine) as a reading. `exitAt` null: the process had not ended. */
export function quitReading(i: { t0: number; exitAt: number | null; stamp: { at: number; from: 'file' | 'stdout' } | null; cpu0: CpuTimes; cpu1: CpuTimes; armed: string }): QuitReading {
  return {
    quitMs: i.exitAt === null ? null : i.exitAt - i.t0,
    msToQuitEvent: i.stamp ? i.stamp.at - i.t0 : null,
    msQuitToExit: i.stamp && i.exitAt !== null ? i.exitAt - i.stamp.at : null,
    cpuBusyPct: cpuBusyPct(i.cpu0, i.cpu1),
    stampFrom: i.stamp ? i.stamp.from : null,
    armed: i.armed,
  }
}

/** Why a quit is not a pass, each as a sentence; none: it is. `endsItself`: the quit with a drive that does not answer, where the app ends its own
 *  process at the quit event, so the whole quit is held to the app's 5 s and not to the runner-slowness ceiling. */
export function quitProblems(r: QuitReading, opts: { endsItself?: boolean } = {}): string[] {
  const out: string[] = []
  if (r.quitMs === null) out.push('the process did not end by itself within the wait')
  if (r.msToQuitEvent === null) out.push(`the quit event's time was not read (${r.armed}), so the app's 5 s promise cannot be judged`)
  else if (r.msToQuitEvent >= QUIT_EVENT_BOUND_MS) out.push(`the quit event came ${r.msToQuitEvent} ms after the request, over the app's own bound of ${QUIT_EVENT_BOUND_MS} ms`)
  if (r.quitMs !== null) {
    const seen = `the process ended ${r.quitMs} ms after the request (the quit event at ${r.msToQuitEvent ?? 'an unread time'} ms)`
    if (opts.endsItself && r.quitMs >= QUIT_STUCK_BOUND_MS) out.push(`${seen}, over the ${QUIT_STUCK_BOUND_MS} ms the app promises for a quit with a drive that does not answer (the app ends its own process at the quit event)`)
    else if (!opts.endsItself && r.quitMs >= QUIT_EXIT_CEILING_MS) out.push(`${seen}, over the runner-slowness ceiling of ${QUIT_EXIT_CEILING_MS} ms`)
  }
  return out
}

/** The app's own part of its quit, as its log times it (Date ms): from the last `App quitting...` line to the latest line from there on (the
 *  teardown's lines, the ends of the terminals it killed and the will-quit hold's; they are not always written in the order of their times).
 *  Null when no quit line with a time is there. */
export function quitOwnPart(text: string): { from: number; to: number } | null {
  const lines = text.split(/\r?\n/)
  const timeOf = (line: string): number => Date.parse(/^\[([^\]]+)\] /.exec(line)?.[1] ?? '')
  let at = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].includes('App quitting...')) { at = i; break }
  }
  const from = at < 0 ? NaN : timeOf(lines[at])
  if (Number.isNaN(from)) return null
  let to = from
  for (const line of lines.slice(at + 1)) {
    const t = timeOf(line)
    if (t > to) to = t
  }
  return { from, to }
}

/** The line a close that judges the app's own part prints: that part, and when the app's process ended after it (Chromium's own shutdown is in that
 *  time, printed and not judged by it). No path, no name. */
export function quitOwnPartLine(
  part: { from: number; to: number } | null,
  of: { firstQuitAt: number; exitAt: number | null; how: 'first quit' | 'second quit' | 'no end' | 'already ended' },
): string {
  if (!part) return '[app-end] quit: the app\'s own part was not read: app.log has no App quitting... line with a time'
  const end = of.how === 'no end' ? 'its process did not end by itself: the tree kill ended it'
    : of.exitAt === null ? 'when its process ended was not read'
      : `its process ended ${of.exitAt - part.to} ms after that line`
  return `[app-end] quit: the app's own part took ${part.to - part.from} ms, from App quitting... (${part.from - of.firstQuitAt} ms after the first quit) to its last log line; ${end}`
}

/** How many of the app's log lines from its quit are kept, and how many of its end when no quit line is there. */
const LOG_FROM_QUIT_MAX = 40
const LOG_END_LINES = 15

/** The app's log from its last `App quitting...` line on, with its own timestamps, each line scrubbed (the log goes into a public artifact);
 *  the log's last lines, and `fromQuit` false, when that line is not there. Empty lines are left out. */
export function appLogFromQuit(text: string, scrub: (line: string) => string, max = LOG_FROM_QUIT_MAX): { fromQuit: boolean; lines: string[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '')
  let at = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].includes('App quitting...')) { at = i; break }
  }
  if (at < 0) return { fromQuit: false, lines: lines.slice(-LOG_END_LINES).map(scrub) }
  return { fromQuit: true, lines: lines.slice(at, at + max).map(scrub) }
}
