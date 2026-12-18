/**
 * What still runs once the app was ended (2.1.3-beta.40, lane SNAPEND40).
 *
 * closeIsolatedApp (electron-app.ts) ends the app's whole tree. Playwright then
 * waits, at the worker's end, for the app process's `close` event, which comes
 * only when the process has exited AND nobody holds its output any more. A
 * program of the app's that outlives it and was given its output keeps that
 * event back, and the run ends red with 'Worker teardown timeout of 30000ms
 * exceeded' and no word on which program it was (CI run 50143351204, Windows;
 * earlier on Linux and macOS, crash-keepers.spec.ts and paste-unix.spec.ts).
 *
 * So after the tree kill the helper waits CLOSE_WAIT_MS for that event, and
 * when it does not come it prints whether the app's own process has exited and
 * every process still running that can be the one: those under the app (their
 * parent chain reaches the app or a process the tree kill named), and those
 * started since the app was whose parent is gone. The rest started since are
 * named in one line. A reading only: it ends nothing, raises no limit, and the
 * run is as red as it was. A close that comes costs nothing but the wait for it.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-app-end.test.ts). What it prints goes into a public CI log,
 * so each command line goes through the scrub the caller gives (launch-evidence.ts).
 */
import { execFile, execFileSync } from 'child_process'
import path from 'path'

/**
 * How long after the tree kill the app's `close` event is waited for. A close that is going to come came in 80 ms or less
 * (the healthy ends of the lane's runs), so 2 s is a wide margin, and the room goes to the list below.
 */
export const CLOSE_WAIT_MS = 2_000
/**
 * The process list's own limit. With it, and the others of closeIsolatedApp each at its limit (the close's 5 s race, the tree kill's 10 s, the wait above,
 * the data dir's 10 retries of 500 ms), the end stays under the hook's 30 s: 29 s (tests/unit/e2e-app-end.test.ts reads each from its code).
 * The list is read only at an end that is already losing, and it ran past 4 s there under a full test part (CI run 50190705036, windows-2025; 2 s idle),
 * so it takes the room from the terms with the most slack: the wait above (5 s against closes of 80 ms) and not the tree kill's limit.
 */
export const END_LIST_LIMIT_MS = 7_000
/** How much of a command line is kept, and how many of the other processes are named. */
const COMMAND_MAX = 300
const OTHERS_MAX = 30

/** What the wait needs of the app's ChildProcess. */
export interface EndedChild {
  pid?: number
  exitCode: number | null
  signalCode: NodeJS.Signals | null
  stdio?: ReadonlyArray<{ destroyed?: boolean } | null | undefined>
  once(event: 'close', fn: () => void): unknown
  removeListener(event: 'close', fn: () => void): unknown
}

/** The app's own process has exited (its output may still be held). */
export const hasExited = (c: Pick<EndedChild, 'exitCode' | 'signalCode'>): boolean => c.exitCode !== null || c.signalCode !== null

/** Watch for the child's `close` from now on; a child that closed before this reads as closed (it exited, and each of its streams has ended). */
export function watchClose(child: EndedChild): { wait(limitMs: number): Promise<boolean> } {
  let closed = hasExited(child) && (child.stdio ?? []).every((s) => !s || s.destroyed === true)
  let tell: (() => void) | null = null
  const onClose = (): void => { closed = true; tell?.() }
  if (!closed) child.once('close', onClose)
  return {
    wait(limitMs) {
      if (closed) return Promise.resolve(true)
      return new Promise((resolve) => {
        const timer = setTimeout(() => { tell = null; child.removeListener('close', onClose); resolve(closed) }, limitMs)
        tell = () => { clearTimeout(timer); resolve(true) }
      })
    },
  }
}

/** The processes `taskkill /T` named, ended or not: each line's process and its parent. Read by the numbers alone, as the words are the system's language. */
export function taskkillPids(text: string): number[] {
  const pids = new Set<number>()
  for (const line of text.split(/\r?\n/)) for (const m of line.matchAll(/\bPID\s+(\d+)/g)) pids.add(Number(m[1]))
  return [...pids]
}

/** A running process: its parent, its program's name, when it started (ms since 1970, 0 when not known) and its command line. */
export interface Running { pid: number; ppid: number; name: string; at: number; args: string }

/** Windows: the JSON the list's script writes (a list, or the object itself for a list of one; nothing for none). */
export function parseWindowsRunning(json: string): Running[] {
  if (json.trim() === '') return []
  const got = JSON.parse(json) as unknown
  return (Array.isArray(got) ? got : [got]).map((p) => {
    const o = p as Record<string, unknown>
    return { pid: Number(o.pid), ppid: Number(o.ppid), name: String(o.name ?? ''), at: Number(o.at) || 0, args: String(o.args ?? '') }
  })
}

/** Linux and macOS: ps's `pid ppid lstart args` lines (lstart in the C locale: `Thu Dec 17 20:00:41 2026`). */
export function parsePosixRunning(text: string): Running[] {
  return text.split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d{4})\s*(.*)$/.exec(l)).filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), name: path.posix.basename(m[4].split(/\s/)[0] ?? ''), at: Date.parse(m[3]) || 0, args: m[4].trimEnd() }))
}

export interface Survivors {
  /** Under the app: the parent chain reaches the app, or a process the tree kill named. */
  under: Running[]
  /** Started since the app was, its parent (or that of the process above it, started since too) no longer running. */
  parentGone: Running[]
  /** Started since the app was, under a parent that runs and is not the app's. */
  others: Running[]
}

/**
 * The processes still running that the app may have left, from the platform's list. `since` is when the app started (a second is let for the two clocks); `ended`
 * the ids the tree kill named (this test process among them: its line for the app names it as the app's parent); `self` this test process, whose
 * own other children (the list's reader, a second app) are left out, and are never read as the app's. A listed parent that started after its child is another
 * process with the parent's old id, so that parent is gone. `orphans` (1 on Linux and macOS) is the process an orphan is handed to, so a parent of that id is gone too.
 */
export function survivors(rows: readonly Running[], of: { appPid: number; ended: readonly number[]; since: number; self: number; orphans?: number }): Survivors {
  const byPid = new Map(rows.map((r) => [r.pid, r]))
  const apps = new Set([of.appPid, ...of.ended])
  // taskkill's line for the app names the app's parent, the test worker, which is this process: its other children are not the app's.
  apps.delete(of.self)
  const parentOf = (r: Running): Running | null => {
    const p = byPid.get(r.ppid)
    return p && p.pid !== r.pid && p.pid !== of.orphans && !(p.at > 0 && r.at > 0 && p.at > r.at) ? p : null
  }
  const out: Survivors = { under: [], parentGone: [], others: [] }
  for (const r of rows) {
    if (r.pid === of.self || (r.at > 0 && r.at < of.since - 1_000)) continue
    let place: keyof Survivors | null = null
    const seen = new Set<number>()
    for (let at: Running = r; place === null;) {
      seen.add(at.pid)
      if (apps.has(at.pid) || apps.has(at.ppid)) { place = 'under'; break }
      const parent = parentOf(at)
      if (parent?.pid === of.self) break
      if (!parent || seen.has(parent.pid)) place = at.at === 0 || at.at >= of.since - 1_000 ? 'parentGone' : 'others'
      else at = parent
    }
    if (place) out[place].push(r)
  }
  return out
}

/**
 * The app's vision browser, by its main process: the app starts it (vision-manager.ts buildBrowserLaunchArgs) with a debug port and a profile
 * folder of its own, `<chrome|edge>-debug-<port>`, and its other processes carry no debug port. The user's own browser names neither.
 */
export function isVisionBrowserMain(r: Running): boolean {
  return /--remote-debugging-port=\d+/.test(r.args) && /--user-data-dir=.*?(chrome|edge)-debug-\d+/.test(r.args)
}

/**
 * The vision browsers under the app (Linux and macOS): the app starts one `detached: true`, which there is a session and process group of its own,
 * so the group kill of the end (electron-app.ts killProcessTree) misses it, and once the app is gone it is handed to init. So it is found by its
 * parent chain from a list read BEFORE the kill. `of` is as for `survivors`, with no ids ended.
 */
export function visionBrowsersUnder(rows: readonly Running[], of: { appPid: number; since: number; self: number; orphans?: number }): Running[] {
  return survivors(rows, { ...of, ended: [] }).under.filter(isVisionBrowserMain)
}

/** The longest the synchronous read of the process list on Linux and macOS may take (killProcessTree has no taskkill there, whose own limit is longer). */
export const PROCESS_READ_LIMIT_MS = 5_000

/** Linux and macOS: every process now, read at once, as the kill that follows cannot wait. A list that cannot be read is none. */
export function listRunningNow(limitMs: number = PROCESS_READ_LIMIT_MS): Running[] {
  try {
    return parsePosixRunning(execFileSync('ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'lstart=', '-o', 'args='], { encoding: 'utf8', timeout: limitMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'] }))
  } catch {
    return []
  }
}

const when = (at: number): string => (at > 0 ? new Date(at).toISOString() : 'at a time not known')

/** The lines a held output is printed as. */
export function survivorLines(s: Survivors, exited: string, waitedMs: number, scrub: (text: string) => string): string[] {
  const row = (how: string) => (r: Running): string =>
    `[app-end]   ${how}: ${scrub(r.name) || '?'} pid ${r.pid}, parent ${r.ppid}, started ${when(r.at)}: ${scrub(r.args).slice(0, COMMAND_MAX) || '(no command line)'}`
  const named = s.others.slice(0, OTHERS_MAX).map((r) => `${scrub(r.name) || '?'} ${r.pid}`)
  if (s.others.length > OTHERS_MAX) named.push(`and ${s.others.length - OTHERS_MAX} more`)
  return [
    `[app-end] the app's output is still held ${(waitedMs / 1000).toFixed(1)} s after its processes were ended; its own process ${exited}`,
    ...(s.under.length + s.parentGone.length === 0 ? ['[app-end]   no process under the app, and none whose parent is gone, is still running'] : []),
    ...s.under.map(row('under the app')),
    ...s.parentGone.map(row('its parent is gone')),
    ...(named.length > 0 ? [`[app-end]   others started since the app was: ${named.join(', ')}`] : []),
  ]
}

const WINDOWS_LIST = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  "$rows = @(Get-CimInstance -ClassName Win32_Process | ForEach-Object { $at = 0; if ($_.CreationDate) { $at = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }; [pscustomobject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; name = [string]$_.Name; at = $at; args = [string]$_.CommandLine } })",
  'ConvertTo-Json -Compress -Depth 2 -InputObject $rows',
].join('; ')

/** Every process running now, the list's own child stopped at `limitMs`. */
export function listRunning(limitMs: number): Promise<Running[]> {
  return new Promise((resolve, reject) => {
    const done = (parse: (out: string) => Running[]) => (err: Error | null, stdout: string): void => {
      if (err) { reject(err); return }
      try { resolve(parse(stdout)) } catch (e) { reject(e) }
    }
    const opts = { encoding: 'utf8' as const, timeout: limitMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }
    if (process.platform === 'win32') {
      const root = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
      execFile(path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_LIST], opts, done(parseWindowsRunning))
      return
    }
    execFile('ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'lstart=', '-o', 'args='], { ...opts, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } }, done(parsePosixRunning))
  })
}

export interface AppEnd {
  child: EndedChild
  watch: { wait(limitMs: number): Promise<boolean> }
  /** When the app started, or a moment before. */
  since: number
  /** The ids the tree kill named. */
  ended: readonly number[]
  scrub: (text: string) => string
  say: (line: string) => void
  waitMs?: number
  list?: (limitMs: number) => Promise<Running[]>
}

/** Wait for the app's `close`; when it does not come, print what still runs. Answers whether it came. Never throws. */
export async function readAppEnd(end: AppEnd): Promise<boolean> {
  const { child } = end
  const waitMs = end.waitMs ?? CLOSE_WAIT_MS
  if (child.pid === undefined || await end.watch.wait(waitMs)) return true
  const exited = hasExited(child) ? `has exited (code ${child.exitCode ?? 'none'}, signal ${child.signalCode ?? 'none'})` : 'has NOT exited'
  const began = Date.now()
  try {
    const rows = await (end.list ?? listRunning)(END_LIST_LIMIT_MS)
    for (const line of survivorLines(survivors(rows, { appPid: child.pid, ended: end.ended, since: end.since, self: process.pid, orphans: process.platform === 'win32' ? undefined : 1 }), exited, waitMs, end.scrub)) end.say(line)
  } catch (e) {
    const held = `[app-end] the app's output is still held ${(waitMs / 1000).toFixed(1)} s after its processes were ended; its own process ${exited}`
    const took = Date.now() - began
    // A list its own limit ended: execFile says so (killed), and its message is the failed command line, which says nothing of why.
    if ((e as { killed?: unknown } | null)?.killed === true) end.say(`${held}; the process list gave no answer in ${END_LIST_LIMIT_MS / 1000} s (ended after ${took} ms)`)
    else end.say(`${held}; the process list could not be read (after ${took} ms): ${end.scrub(e instanceof Error ? e.message : String(e)).slice(0, COMMAND_MAX)}`)
  }
  return false
}
