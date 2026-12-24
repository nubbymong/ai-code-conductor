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
 * Before all that, the close itself is two quits (quitApp, 2.1.3-beta.40, lane
 * QUITTIME40): Playwright's app.close() sends ONE app.quit(), which the app holds
 * behind its "Close the app" dialog whenever a tab is open (window-close-coordinator.ts),
 * and no test answers the dialog, so every close of such an app sat out its whole
 * 5 s and was ended by the tree kill ('App quitting...' was never written; CI run
 * 50221260618: held at 2.5 s in 9 of 9 closes with tabs open, a second quit ended the
 * app 232-538 ms after it). A second quit is the user overriding their own dialog,
 * which the coordinator lets through.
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
/**
 * The first quit's wait. A first quit the app answers ended the app in 145-790 ms (CI run 50221260618, 7 closes with no tab open; 179-304 ms and one of
 * 1489 ms in the next two runs), so 2.5 s is the room for a slow runner; one still held then is the close dialog, which a second quit goes through. The
 * probe sent that second quit at 2.5 s and it ended all 9 closes with tabs 232-538 ms later (window-motion, 8 tabs: 538 ms; cloud-agents, 4 tabs: 354 ms).
 * At 1.5 s the same two specs were the ones nothing ended in 5 s (CI runs 50226136044 and 50231240331: the app log of the second shows the teardown
 * reached the PTYs and the process then did not end in the 3.5 s left), so the second quit goes where it was shown to end the app.
 */
export const QUIT_FIRST_WAIT_MS = 2_500
/**
 * The second quit's wait. The two waits together are the 5 s the close always had (the close race of closeIsolatedApp), so the hook's sum is the same
 * (tests/unit/e2e-app-end.test.ts reads both). The probe's slowest end after a second quit was 790 ms and the slowest here 3148 - 1514 = 1634 ms, so
 * 2.5 s is the room.
 */
export const QUIT_SECOND_WAIT_MS = 2_500
/** The app's own part of a quit, from its `App quitting...` line to its last log line (quit-reading.ts quitOwnPart), may take this long at most where a
 *  close judges it: the close's 5 s. Chromium's own shutdown after that part is not in it (issue 808). */
export const QUIT_OWN_PART_MAX_MS = QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS
/** How long the second quit's own return is waited for once the app has closed (Playwright finishes its own close after the process ends). */
const QUIT_RETURN_WAIT_MS = 500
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

/**
 * Watch for the child's `close` from now on; a child that closed before this reads as closed (it exited, and each of its streams has ended). A wait that
 * ran out lets go of the child, so no wait leaves a listener; the next wait reads the child's state again, and listens again, so a close that came in
 * between is not lost (quitApp waits twice before readAppEnd waits a third time, and the tree kill between them holds the event loop).
 */
export function watchClose(child: EndedChild): { wait(limitMs: number): Promise<boolean> } {
  const ended = (): boolean => hasExited(child) && (child.stdio ?? []).every((s) => !s || s.destroyed === true)
  let closed = ended()
  let tell: (() => void) | null = null
  let listening = false
  const onClose = (): void => { closed = true; listening = false; tell?.() }
  const listen = (): void => { if (!closed && !listening) { listening = true; child.once('close', onClose) } }
  listen()
  return {
    wait(limitMs) {
      if (!closed && ended()) closed = true
      if (closed) return Promise.resolve(true)
      listen()
      return new Promise((resolve) => {
        const timer = setTimeout(() => { tell = null; listening = false; child.removeListener('close', onClose); resolve(closed) }, limitMs)
        tell = () => { clearTimeout(timer); resolve(true) }
      })
    },
  }
}

/** Which quit ended the app, and how many ms after the first was sent. */
export interface QuitReading {
  how: 'first quit' | 'second quit' | 'no end' | 'already ended'
  ms: number
}

export interface AppQuit {
  child: Pick<EndedChild, 'exitCode' | 'signalCode'>
  watch: { wait(limitMs: number): Promise<boolean> }
  /** The first quit: must be an evaluate in the app's main (Playwright closes its inspector right after its own quit, so nothing can follow app.close()). */
  firstQuit: () => Promise<unknown>
  /** The second quit: Playwright's app.close(), which the app lets through while the first is held. */
  secondQuit: () => Promise<unknown>
  /** How long the app's end is waited for after the second quit: QUIT_SECOND_WAIT_MS unless given. Only a close whose app's own part is judged by
   *  its log gives more. */
  endWaitMs?: number
  say: (line: string) => void
}

/**
 * Whether the tree kill may end the app's root pid. Not once the app has exited (a graceful quit does it in 15 of 17 closes in CI run 50226136044):
 * Windows may give the pid to another process once Node has closed the handle, and taskkill /pid /T /F on it would end that process's tree. What an exited
 * app leaves is named by the reading after (readAppEnd, from the process list) and not ended here, except the vision browser the group kill's sweep reads
 * by its own profile and start time. No child held: the pid that was read is all there is, and it is ended as before.
 */
export function treeKillMayEndRoot(child: Pick<EndedChild, 'exitCode' | 'signalCode'> | undefined): boolean {
  return !(child && hasExited(child))
}

/** A promise's end, of either kind, or the limit: whichever comes first. Leaves no timer. */
function settled(p: Promise<unknown>, limitMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, limitMs)
    const done = (): void => { clearTimeout(timer); resolve() }
    p.then(done, done)
  })
}

/**
 * End the app by its own quit, inside QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS (5 s; longer only where `endWaitMs` says so): one quit; when the app
 * has not ended QUIT_FIRST_WAIT_MS after it (a quit held behind the close dialog), a second. Says one line (which quit ended it, and when) and answers
 * it. Sends no quit to an app that already ended, or whose first quit threw because it ended meanwhile. Never throws; a quit nothing ends is left to
 * the tree kill that follows.
 */
export async function quitApp(q: AppQuit): Promise<QuitReading> {
  const { child } = q
  const began = Date.now()
  const since = (): number => Date.now() - began
  const gone = (): QuitReading => {
    q.say(`[app-end] quit: the app had already ended (${child.exitCode !== null ? `code ${child.exitCode}` : `signal ${child.signalCode}`})`)
    return { how: 'already ended', ms: since() }
  }
  if (hasExited(child)) return gone()
  const sent: { threw?: boolean } = {}
  await settled(new Promise((res) => res(q.firstQuit())).then(() => { sent.threw = false }, () => { sent.threw = true }), QUIT_FIRST_WAIT_MS)
  if (sent.threw === true && hasExited(child)) return gone()
  // The first quit's wait is for the app's close (its process ended and its output closed); one whose process ended with its output still held is
  // ended too, and the reading after the tree kill (readAppEnd) says what holds it. A first quit that threw (the inspector is gone, the app alive)
  // is not waited on: the second goes at once.
  if (sent.threw !== true) {
    const left = QUIT_FIRST_WAIT_MS - since()
    if ((left > 0 && await q.watch.wait(left)) || hasExited(child)) {
      const ms = since()
      q.say(`[app-end] quit: first quit, ended in ${ms} ms`)
      return { how: 'first quit', ms }
    }
  }
  const held = since()
  const second = new Promise((res) => res(q.secondQuit())).then(() => undefined, () => undefined)
  const ended = await q.watch.wait(q.endWaitMs ?? QUIT_SECOND_WAIT_MS) || hasExited(child)
  const ms = since()
  if (!ended) {
    const first = sent.threw === undefined ? `was not answered in ${QUIT_FIRST_WAIT_MS} ms` : sent.threw ? 'threw' : 'was sent'
    q.say(`[app-end] quit: no end in ${ms} ms (the first quit ${first}): the tree kill ends it`)
    return { how: 'no end', ms }
  }
  // The quit's own return comes a moment after the app's close; not waited for longer than that.
  await settled(second, QUIT_RETURN_WAIT_MS)
  q.say(`[app-end] quit: the first quit ${sent.threw === true ? 'did not go through' : `was held for ${held} ms`}; second quit, ended in ${ms} ms`)
  return { how: 'second quit', ms }
}

/**
 * The app's log from its quit, as lines to print for a close nothing ended (the lines are scrubbed by the caller): whether the teardown began
 * ('App quitting...') and how far it got. Printed for those closes only, so a run's log is not buried in a line for each close.
 */
export function noEndLines(log: { fromQuit: boolean; lines: readonly string[] }): string[] {
  const rows = log.lines.map((l) => `[app-end]   ${l}`)
  if (log.fromQuit) return [`[app-end] app.log from App quitting... (${log.lines.length} lines):`, ...rows]
  if (log.lines.length === 0) return ['[app-end] app.log has no App quitting... line and none was read']
  return [`[app-end] app.log has no App quitting... line: the quit never reached its teardown; the log's last line (${log.lines.length} lines):`, ...rows]
}

/** The lines the app writes of its will-quit hold (src/main/sessions/process-gone.ts, killedEndsWait): that it holds, and how it ended. */
export const QUIT_LINE = /^\[quit\] /

/**
 * What one close's will-quit hold did, as lines to print for EVERY close (2.1.3-beta.40, lane QSTALL40, issue 808): how many terminals it waited for, how
 * long, and whether it ran to its bound. `said` is the app's '[quit]' lines from its own output (its last is written as the process ends), `log` its log from
 * the quit on. A hold that ran to its bound is followed by that log, the teardown's steps with their times: it names no terminal, the spec's own tabs say which.
 * `said` is null when the app's output could not be read (no keeper was made for it): that says so, and never that the hold was none.
 */
export function quitHoldLines(said: readonly string[] | null, log: { fromQuit: boolean; lines: readonly string[] }): string[] {
  if (said === null) return ['[app-end] quit hold: not read, the app\'s output could not be read']
  const killed = log.lines.map((l) => /Killing all PTYs \((\d+) active/.exec(l)?.[1]).find((n) => n !== undefined)
  const mark = `[app-end] quit hold${killed === undefined ? '' : ` (${killed} terminals killed at the teardown)`}: `
  if (said.length === 0) return [log.fromQuit ? `${mark}none, no terminal was still to end` : '[app-end] quit hold: not read, the app wrote no App quitting... line']
  const [first, ...rest] = said.map((l) => l.replace(QUIT_LINE, ''))
  const out = [mark + first, ...(rest.length > 0 ? rest : ['how it ended was not said']).map((l) => `[app-end] quit hold: ${l}`)]
  return rest.some((l) => l.includes('had not reported their ends')) ? [...out, ...log.lines.map((l) => `[app-end]   ${l}`)] : out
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

/** How much earlier than it was a list may say a process started: ps on Linux adds the time since the boot to a boot time cut to whole seconds, and cuts the
 *  sum to one too, so it is short by anything under 2 s (a program started 60 ms after `since` was left out with 1 s: CI run 50502786357). */
export const START_READ_SLACK_MS = 2_000

/**
 * The processes still running that the app may have left, from the platform's list. `since` is when the app started (START_READ_SLACK_MS is let for the list's own clock); `ended`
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
    if (r.pid === of.self || (r.at > 0 && r.at < of.since - START_READ_SLACK_MS)) continue
    let place: keyof Survivors | null = null
    const seen = new Set<number>()
    for (let at: Running = r; place === null;) {
      seen.add(at.pid)
      if (apps.has(at.pid) || apps.has(at.ppid)) { place = 'under'; break }
      const parent = parentOf(at)
      if (parent?.pid === of.self) break
      if (!parent || seen.has(parent.pid)) place = at.at === 0 || at.at >= of.since - START_READ_SLACK_MS ? 'parentGone' : 'others'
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

/** One process still running, as a line of a reading. */
const survivorRow = (how: string, scrub: (text: string) => string) => (r: Running): string =>
  `[app-end]   ${how}: ${scrub(r.name) || '?'} pid ${r.pid}, parent ${r.ppid}, started ${when(r.at)}: ${scrub(r.args).slice(0, COMMAND_MAX) || '(no command line)'}`

/** The lines a held output is printed as. */
export function survivorLines(s: Survivors, exited: string, waitedMs: number, scrub: (text: string) => string): string[] {
  const named = s.others.slice(0, OTHERS_MAX).map((r) => `${scrub(r.name) || '?'} ${r.pid}`)
  if (s.others.length > OTHERS_MAX) named.push(`and ${s.others.length - OTHERS_MAX} more`)
  return [
    `[app-end] the app's output is still held ${(waitedMs / 1000).toFixed(1)} s after its processes were ended; its own process ${exited}`,
    ...(s.under.length + s.parentGone.length === 0 ? ['[app-end]   no process under the app, and none whose parent is gone, is still running'] : []),
    ...s.under.map(survivorRow('under the app', scrub)),
    ...s.parentGone.map(survivorRow('its parent is gone', scrub)),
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

/**
 * How long an app that was ended hard (its tree killed, no quit) may take to be gone (2.1.3-beta.43, SWEP43). The kill returns before the
 * processes are gone and their files released (Snap e2e, CI run 51605363158: the restore spec's next write of the saved sessions answered EBUSY).
 */
export const GONE_WAIT_MS = 10_000
const GONE_POLL_MS = 100

export interface HardEnd {
  child: EndedChild
  /** watchClose(child), made before the kill. */
  watch: { wait(limitMs: number): Promise<boolean> }
  /** What the kill reached and is waited for: each process the tree kill named (Windows), the app's process group as a negated id (Linux and macOS). */
  reached: readonly number[]
  /** Whether that process, or any of that group, is still there. */
  alive: (id: number) => boolean
  /** When the app started, or a moment before. */
  since: number
  scrub: (text: string) => string
  /** This test process, which taskkill names as the app's parent. */
  self?: number
  list?: (limitMs: number) => Promise<Running[]>
}

/**
 * Wait until an app that was ended hard is gone: its `close` has come (it has exited and nothing holds its output) and nothing the kill reached
 * is still there, so a spec can write the app's own files next. Throws, naming what still runs, when that is not so within GONE_WAIT_MS. It
 * ends nothing.
 */
export async function waitAppGone(end: HardEnd): Promise<void> {
  const self = end.self ?? process.pid
  const began = Date.now()
  const there = (): number[] => end.reached.filter((id) => id !== self && end.alive(id))
  const closed = await end.watch.wait(GONE_WAIT_MS)
  let still = there()
  while (still.length > 0 && Date.now() - began < GONE_WAIT_MS) {
    await new Promise((done) => setTimeout(done, GONE_POLL_MS))
    still = there()
  }
  if (closed && still.length === 0) return
  const { child } = end
  const exited = hasExited(child) ? `has exited (code ${child.exitCode ?? 'none'}, signal ${child.signalCode ?? 'none'})` : 'has NOT exited'
  const lines = [`[app-end] the app is not gone ${GONE_WAIT_MS / 1000} s after it was ended: its own process ${exited}${closed ? '' : ', its output is still held'}; still there of what the end reached: ${still.join(', ') || 'nothing'}`]
  try {
    const rows = await (end.list ?? listRunning)(END_LIST_LIMIT_MS)
    const s = survivors(rows, { appPid: child.pid ?? 0, ended: still.filter((id) => id > 0), since: end.since, self, orphans: process.platform === 'win32' ? undefined : 1 })
    lines.push(...s.under.map(survivorRow('under the app', end.scrub)), ...s.parentGone.map(survivorRow('its parent is gone', end.scrub)))
  } catch (e) {
    lines.push(`[app-end]   the process list could not be read: ${end.scrub(e instanceof Error ? e.message : String(e)).slice(0, COMMAND_MAX)}`)
  }
  throw new Error(lines.join('\n'))
}
