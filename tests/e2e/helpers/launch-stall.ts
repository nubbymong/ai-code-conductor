/**
 * A launch step that does not answer, named and read (2.1.3-beta.37, lane
 * STALLDIAG).
 *
 * launchIsolatedApp (electron-app.ts) presses Escape three times once the
 * app's shell has drawn, and Playwright sends a key press with no limit of
 * its own. In CI run 49049037190 (Remote helper e2e, windows-x64, the direct
 * start held by the session helper) a start stopped there, found by
 * elimination: about 7.5 minutes with no answer, then the test's own 480 s
 * limit, and nothing kept to say why. Its cause is not known.
 *
 * pressOrRead races one press against PRESS_ANSWER_MS. A press that answers,
 * or throws (the helper has always let a failed press go), returns as before,
 * so a start that finishes is the same. One that does not answer names the
 * step (STALL_STEP), takes four readings side by side, each bounded by
 * READING_LIMIT_MS so that no reading can itself hang (does main answer, does
 * the renderer answer, the app's processes with their state where the
 * platform gives one, the tail of the app's own log), keeps them (bounded
 * too) and throws LaunchStallError: the step and a one-line summary of the
 * readings, in place of a test that runs out its whole limit.
 *
 * Bounded means raced: a call that blocks this process's own thread (a
 * synchronous read or write) is not cut short by it. Every call given here is
 * asynchronous, the keep's file write too (fs.promises, in electron-app.ts);
 * the process list's child is also stopped at the limit.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-launch-stall.test.ts): every call it makes is given to it.
 * What it keeps goes into a CI artifact that anyone can download (the repo
 * is public), so command lines and log lines go through the scrub the caller
 * gives (launch-evidence.ts), and the summary holds no log text.
 */
import { execFile } from 'child_process'
import fs from 'fs'
import path from 'path'

/** The step a press that does not answer is recorded as (the launch probe's step). */
export const STALL_STEP = 'escape unanswered'
/** How long one press may take before the start is read and named. Three presses and their pauses take well under a second when the app answers. */
export const PRESS_ANSWER_MS = 10_000
/** The most any one reading, or keeping them, may take. */
export const READING_LIMIT_MS = 5_000

export interface StallLimits { pressMs: number; readingMs: number }
export const STALL_LIMITS: StallLimits = { pressMs: PRESS_ANSWER_MS, readingMs: READING_LIMIT_MS }

/** A bounded call's outcome, with the time it took. */
export type Reading<T> =
  | { outcome: 'answered'; ms: number; value: T }
  | { outcome: 'threw'; ms: number; error: string }
  | { outcome: 'no answer'; ms: number }

/** One of the app's processes: main, or one under it. */
export interface AppProcess {
  pid: number
  ppid: number
  /** `main`, an Electron child by its --type (`renderer`, `gpu-process`, `utility <sub-type>`), any other (a tab's shell) by its program. */
  kind: string
  /** Its state where the platform gives one: on Linux and macOS ps's STAT; on Windows `suspended` when every thread is, else `responding` or `not responding` for a process with a window; null for none. */
  state: string | null
  /** Windows: its threads by state, the most first (`Wait:UserRequest=20 Running=1`). */
  threads?: string
  /** Its command line, scrubbed, its first COMMAND_MAX characters. */
  args: string
}

/** What a start whose press did not answer is read as. */
export interface StallReadings {
  step: string
  /** Which press (`Escape 2 of 3`). */
  press: string
  pressLimitMs: number
  readingLimitMs: number
  /** When the press was found not to answer. */
  at: string
  /** Does main answer (Playwright's evaluate in the main process), and what it says of its windows: `{ windows: [{ visible, minimized, focused }] }` (windowWords). */
  main: Reading<unknown>
  /** Does the renderer answer (Playwright's evaluate in the page), and what the page says of itself: `{ visibility }` (pageWords). */
  renderer: Reading<unknown>
  processes: Reading<AppProcess[]>
  /** The last lines of the app's own log, scrubbed; null when it has none. */
  appLog: Reading<string[] | null>
}

/** Every call pressOrRead makes, given to it. */
export interface StallCalls {
  press: () => Promise<unknown>
  main: () => Promise<unknown>
  renderer: () => Promise<unknown>
  processes: () => Promise<AppProcess[]>
  appLog: () => Promise<string[] | null>
  /** Keeps the readings; answers the file they are in. */
  keep: (readings: StallReadings) => Promise<string> | string
  /** The step reached (the launch probe's). */
  step?: (name: string) => void
  /** Put through every message a reading or the keep threw, before it is cut and kept (what a call answers is the call's to scrub): an error
   *  carries a path, or a command line, and what is kept goes into a public artifact. None: kept as thrown. */
  scrub?: (text: string) => string
}

/** A start whose press did not answer: the step, a one-line summary of the readings, the readings and the file they are kept in. */
export class LaunchStallError extends Error {
  readonly step: string
  readonly summary: string
  readonly readings: StallReadings
  readonly file: string | null
  constructor(readings: StallReadings, summary: string, file: string | null) {
    super(`launch step "${readings.step}" (${readings.press}: no answer in ${readings.pressLimitMs} ms): ${summary}`)
    this.name = 'LaunchStallError'
    this.step = readings.step
    this.summary = summary
    this.readings = readings
    this.file = file
  }
}

/** An error's message on one line, scrubbed (when a scrub is given) and then cut to its first `max` characters: a cut made first could leave a part
 *  of what the scrub would have taken. A scrub that throws leaves nothing of the message. */
const oneLine = (err: unknown, max = 300, scrub?: (text: string) => string): string => {
  const text = String((err as Error)?.message ?? err).replace(/\s+/g, ' ').trim()
  if (!scrub) return text.slice(0, max)
  try {
    return scrub(text).slice(0, max)
  } catch {
    return '[scrub failed]'
  }
}

/** `call`, raced against `limitMs`: what it answered, what it threw (its message through `scrub` when given), or that it did not answer in time; its time either way. A late answer is dropped, never unhandled; no timer is left once it settles. */
export async function bounded<T>(call: () => Promise<T> | T, limitMs: number, scrub?: (text: string) => string): Promise<Reading<T>> {
  const t0 = Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  const answer = Promise.resolve().then(call).then(
    (value): Reading<T> => ({ outcome: 'answered', ms: Date.now() - t0, value }),
    (err: unknown): Reading<T> => ({ outcome: 'threw', ms: Date.now() - t0, error: oneLine(err, 300, scrub) }),
  )
  const late = new Promise<Reading<T>>((resolve) => { timer = setTimeout(() => resolve({ outcome: 'no answer', ms: Date.now() - t0 }), limitMs) })
  try {
    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

/** One reading in the summary's words; an answer's state (windowWords, pageWords), when it has one, in brackets. */
const said = (name: string, r: Reading<unknown>, state = ''): string =>
  r.outcome === 'answered' ? `${name} answered in ${r.ms} ms${state ? ` (${state})` : ''}` : r.outcome === 'threw' ? `${name} threw in ${r.ms} ms (${r.error.slice(0, 120)})` : `${name} no answer in ${r.ms} ms`

/** How many windows windowWords names; the rest are counted. */
const WINDOWS_NAMED = 4

/** What main says of its windows (`{ windows: [{ visible, minimized, focused }] }`) in words: `1 window: visible, not focused`; '' for an answer of another shape.
 *  A key press is answered through the window's browser side, once the page has acknowledged the event; a window that is hidden or minimized is
 *  one place it could be held while main and the renderer both still answer. A window not focused is no candidate on its own: Playwright
 *  emulates the page's focus, and on a runner a window not focused may be the state of every healthy start (no baseline is recorded). That
 *  any state is the cause is not known; the reading only says which state the window was in. */
export function windowWords(value: unknown): string {
  const windows = (value as { windows?: unknown } | null | undefined)?.windows
  if (!Array.isArray(windows)) return ''
  if (windows.length === 0) return 'no window'
  const one = (w: unknown): string => {
    if (typeof w !== 'object' || w === null) return '?'
    const s = w as { visible?: unknown; minimized?: unknown; focused?: unknown }
    return [s.visible === true ? 'visible' : 'hidden', s.minimized === true ? 'minimized' : null, s.focused === true ? 'focused' : 'not focused'].filter(Boolean).join(', ')
  }
  const named = windows.slice(0, WINDOWS_NAMED).map(one).join(' | ')
  const more = windows.length > WINDOWS_NAMED ? ` | ${windows.length - WINDOWS_NAMED} more` : ''
  return `${windows.length} window${windows.length === 1 ? '' : 's'}: ${named}${more}`
}

/** What the page says of itself (`{ visibility }`: document.visibilityState) in words: `page visible`; '' for an answer of another shape. Its focus is not
 *  worded: Playwright turns focus emulation on for every page it drives (Emulation.setFocusEmulationEnabled), so document.hasFocus() reads true
 *  whatever the window's focus is and says nothing. A page that is not `visible` (hidden, or occluded) can name a candidate. */
export function pageWords(value: unknown): string {
  const page = value as { visibility?: unknown } | null | undefined
  if (typeof page?.visibility !== 'string') return ''
  return `page ${page.visibility}`
}

/** How many processes the summary names; the rest are counted. */
const SUMMARY_PROCESSES = 12

/** The readings on one line: whether main and the renderer answered, with the state of main's windows and of the page, the app's processes by kind and state, how much of its log was read. No log text. */
export function stallSummary(r: StallReadings): string {
  const parts = [
    said('main', r.main, r.main.outcome === 'answered' ? windowWords(r.main.value) : ''),
    said('renderer', r.renderer, r.renderer.outcome === 'answered' ? pageWords(r.renderer.value) : ''),
  ]
  if (r.processes.outcome === 'answered') {
    const list = r.processes.value
    const named = list.slice(0, SUMMARY_PROCESSES).map((p) => (p.state ? `${p.kind} ${p.state}` : p.kind))
    const more = list.length > SUMMARY_PROCESSES ? `, ${list.length - SUMMARY_PROCESSES} more` : ''
    parts.push(`${list.length} process${list.length === 1 ? '' : 'es'}${named.length > 0 ? `: ${named.join(', ')}` : ''}${more}`)
  } else parts.push(said('process list', r.processes))
  if (r.appLog.outcome === 'answered') parts.push(r.appLog.value === null ? 'no app log' : `app log ${r.appLog.value.length} line${r.appLog.value.length === 1 ? '' : 's'} read`)
  else parts.push(said('app log', r.appLog))
  return parts.join('; ').replace(/[\r\n]+/g, ' ')
}

/**
 * One press, raced against `limits.pressMs`. Answered or thrown: nothing more
 * (as before). Not answered: the step is named, the readings are taken side by
 * side and kept, each bounded by `limits.readingMs`, and LaunchStallError is
 * thrown.
 */
export async function pressOrRead(calls: StallCalls, press: string, limits: StallLimits = STALL_LIMITS): Promise<void> {
  const pressed = await bounded(calls.press, limits.pressMs)
  if (pressed.outcome !== 'no answer') return
  const at = new Date().toISOString()
  calls.step?.(STALL_STEP)
  const [main, renderer, processes, appLog] = await Promise.all([
    bounded(calls.main, limits.readingMs, calls.scrub),
    bounded(calls.renderer, limits.readingMs, calls.scrub),
    bounded(calls.processes, limits.readingMs, calls.scrub),
    bounded(calls.appLog, limits.readingMs, calls.scrub),
  ])
  const readings: StallReadings = { step: STALL_STEP, press, pressLimitMs: limits.pressMs, readingLimitMs: limits.readingMs, at, main, renderer, processes, appLog }
  const kept = await bounded(() => calls.keep(readings), limits.readingMs, calls.scrub)
  const where = kept.outcome === 'answered' ? `readings in ${kept.value}`
    : kept.outcome === 'threw' ? `readings not kept (${kept.error.slice(0, 120)})` : `readings not kept (no answer in ${kept.ms} ms)`
  throw new LaunchStallError(readings, `${stallSummary(readings)}; ${where}`, kept.outcome === 'answered' ? kept.value : null)
}

/** A command line's program, by its file name ('' for none). */
function programOf(args: string): string {
  const t = args.trimStart()
  const first = t.startsWith('"') ? t.slice(1, t.indexOf('"', 1) > 0 ? t.indexOf('"', 1) : undefined) : t.split(/\s/)[0]
  return path.win32.basename(first)
}

/** What a process is: main by its id, an Electron child by its --type (with a utility's sub-type), any other by its program; `?` for an empty command line. */
export function processKind(args: string, pid: number, mainPid: number): string {
  if (pid === mainPid) return 'main'
  const type = /(?:^|\s)--type=([\w-]+)/.exec(args)?.[1]
  if (type) {
    const sub = /(?:^|\s)--utility-sub-type=([\w.-]+)/.exec(args)?.[1]
    return sub ? `${type} ${sub}` : type
  }
  return programOf(args) || '?'
}

/** The process `rootPid` and every process under it, in the order given; none when it is not there. */
export function processTree<T extends { pid: number; ppid: number }>(rows: T[], rootPid: number): T[] {
  if (!rows.some((r) => r.pid === rootPid)) return []
  const ids = new Set([rootPid])
  for (let grew = true; grew;) {
    grew = false
    for (const r of rows) if (!ids.has(r.pid) && ids.has(r.ppid)) { ids.add(r.pid); grew = true }
  }
  return rows.filter((r) => ids.has(r.pid))
}

/** A process as the platform lists it: ps's STAT on Linux and macOS; on Windows whether its window answers and its threads by state. */
export type ProcessRow = { pid: number; ppid: number; args: string; stat?: string; responding?: boolean | null; threads?: string | null }

/** Windows: suspended when every thread is; else whether its window answers; null for a process with no window. */
function windowsState(responding: boolean | null | undefined, threads: string | null | undefined): string | null {
  const states = (threads ?? '').split(' ').filter(Boolean).map((g) => g.slice(0, g.lastIndexOf('=')))
  if (states.length > 0 && states.every((s) => s === 'Wait:Suspended')) return 'suspended'
  return responding === true ? 'responding' : responding === false ? 'not responding' : null
}

/** Windows: the JSON the process list's script writes (a list, or the object itself for a list of one; nothing for none). */
export function parseWindowsRows(json: string): ProcessRow[] {
  if (json.trim() === '') return []
  const got = JSON.parse(json) as unknown
  return (Array.isArray(got) ? got : [got]).map((p) => {
    const o = p as Record<string, unknown>
    return {
      pid: Number(o.pid), ppid: Number(o.ppid), args: String(o.args ?? ''),
      responding: typeof o.responding === 'boolean' ? o.responding : null,
      threads: typeof o.threads === 'string' && o.threads !== '' ? o.threads : null,
    }
  })
}

/** Linux and macOS: ps's `pid ppid stat args` lines. */
export function parsePosixRows(text: string): ProcessRow[] {
  return text.split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/.exec(l)).filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), stat: m[3], args: m[4].trimEnd() }))
}

/** How much of a command line is kept. */
const COMMAND_MAX = 300

/** The app's processes from the platform's list: main and every process under it, each with its kind and state, its command line scrubbed and cut. */
export function appProcessRows(rows: ProcessRow[], mainPid: number, scrub: (s: string) => string): AppProcess[] {
  return processTree(rows, mainPid).map((r) => ({
    pid: r.pid,
    ppid: r.ppid,
    kind: processKind(r.args, r.pid, mainPid),
    state: r.stat !== undefined ? r.stat : windowsState(r.responding, r.threads),
    ...(r.threads ? { threads: r.threads } : {}),
    args: scrub(r.args).slice(0, COMMAND_MAX),
  }))
}

/** Windows: the process list's script. WMI for each process's parent and command line, the tree under main found there, then each of those
 *  processes' threads by state, and whether its window answers for one that has a window. */
function windowsScript(mainPid: number): string {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    '$all = @(Get-CimInstance -ClassName Win32_Process | Select-Object ProcessId, ParentProcessId, CommandLine)',
    `$ids = @{}; $ids[[int]${Math.trunc(mainPid)}] = $true`,
    'do { $grew = $false; foreach ($p in $all) { $i = [int]$p.ProcessId; if (-not $ids.ContainsKey($i) -and $ids.ContainsKey([int]$p.ParentProcessId)) { $ids[$i] = $true; $grew = $true } } } while ($grew)',
    "$rows = @(foreach ($p in $all) { $i = [int]$p.ProcessId; if ($ids.ContainsKey($i)) { $g = Get-Process -Id $i; $threads = $null; $responding = $null; if ($g) { $threads = (@($g.Threads | ForEach-Object { if ([string]$_.ThreadState -eq 'Wait') { 'Wait:' + [string]$_.WaitReason } else { [string]$_.ThreadState } }) | Group-Object | Sort-Object -Property Count -Descending | ForEach-Object { $_.Name + '=' + $_.Count }) -join ' '; if ($g.MainWindowHandle -ne [IntPtr]::Zero) { $responding = [bool]$g.Responding } }; [pscustomobject]@{ pid = $i; ppid = [int]$p.ParentProcessId; args = [string]$p.CommandLine; responding = $responding; threads = $threads } } })",
    'ConvertTo-Json -Compress -Depth 2 -InputObject $rows',
  ].join('; ')
}

/** The app's processes as the platform lists them now (appProcessRows), its list's own child stopped at `limitMs`. */
export function appProcesses(mainPid: number | undefined, limitMs: number, scrub: (s: string) => string): Promise<AppProcess[]> {
  return new Promise((resolve, reject) => {
    if (!mainPid) { reject(new Error('the app has no main process id')); return }
    const done = (parse: (out: string) => ProcessRow[]) => (err: Error | null, stdout: string): void => {
      if (err) { reject(err); return }
      try { resolve(appProcessRows(parse(stdout), mainPid, scrub)) } catch (e) { reject(e) }
    }
    const opts = { encoding: 'utf8' as const, timeout: limitMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }
    if (process.platform === 'win32') {
      const root = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
      execFile(path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', windowsScript(mainPid)], opts, done(parseWindowsRows))
      return
    }
    execFile('ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'stat=', '-o', 'args='], opts, done(parsePosixRows))
  })
}

/** The last `max` lines of a log's text, empty ones left out, each scrubbed; when the text was read from a cut, its first line (likely a part of one) is dropped. */
export function logTail(text: string, cut: boolean, max: number, scrub: (s: string) => string): string[] {
  const lines = text.split(/\r?\n/)
  if (cut) lines.shift()
  return lines.filter((l) => l.trim() !== '').slice(-max).map(scrub)
}

/** How much of the app's log is read, from its end, and how many of its lines are kept. */
const LOG_TAIL_BYTES = 32 * 1024
const LOG_TAIL_LINES = 200

/** The tail of the app's own log (logTail), or null when it has none; read without blocking. */
export async function appLogTail(file: string, scrub: (s: string) => string): Promise<string[] | null> {
  let fh: Awaited<ReturnType<typeof fs.promises.open>>
  try {
    fh = await fs.promises.open(file, 'r')
  } catch {
    return null
  }
  try {
    const { size } = await fh.stat()
    const from = Math.max(0, size - LOG_TAIL_BYTES)
    const buf = Buffer.alloc(size - from)
    const { bytesRead } = await fh.read(buf, 0, buf.length, from)
    return logTail(buf.subarray(0, bytesRead).toString('utf8'), from > 0, LOG_TAIL_LINES, scrub)
  } finally {
    await fh.close().catch(() => {})
  }
}
