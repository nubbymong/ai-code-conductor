/**
 * The vision browser an e2e app started and did not end (2.1.3-beta.40, lane
 * SNAPD740).
 *
 * The app starts a vision browser at boot (src/main/vision-manager.ts
 * runStart). With no session helper beside out/main it is the app's own
 * detached child, and it inherits the app's output, which Playwright reads.
 * The app ends it at its quit. An app that crashed never quits: the browser
 * outlives it holding that output, and Playwright waits for it at the
 * worker's end until its 30 s teardown limit (Snap D7, CI runs 50179702830
 * and 50183557880, after 0xC0000374).
 *
 * So closeIsolatedApp, when the app's `close` did not come after the tree kill
 * (app-end.ts readAppEnd), ends the vision browser that app started, and only
 * that one:
 *   - from the process list that reading already made: one list, read once,
 *     and no list of its own here. The end has what that list left of its
 *     limit (END_LIST_LIMIT_MS), as one deadline for every end of it (two
 *     browsers of one start share it), so the close stays inside its hook's
 *     30 s (tests/unit/e2e-app-end.test.ts);
 *   - the start is read from that app's OWN output, kept from its launch: its
 *     `[vision] Launching browser:` line (the port argument, 0, and the profile
 *     folder, chrome-debug-<lane> or edge-debug-<lane>, which the app builds from the
 *     TEMP folder it was started with: the runner's own, shared by every app
 *     of the job, so the folder says nothing of which app) and the pid it then
 *     says it started the browser with (`[vision] The app spawned the vision
 *     browser (pid N)`, or the session helper's `... started the vision
 *     browser (pid N)`);
 *   - a browser is that start's when it is a main browser process (no
 *     `--type=`), its command line names that port and that profile folder,
 *     and its pid is the started pid or its parent is (Chrome can hand over
 *     to a process it starts itself). The started pid is what makes the match
 *     one app's: no other app, and no user's browser, has said that pid;
 *   - it is ended with its children by its pid (taskkill /T /F). Never by
 *     name, never a browser of another app, of another profile or another
 *     port, and never the runner's or a user's own browser.
 * Windows only. Linux and macOS have the other end, app-end.ts
 * visionBrowsersUnder, which electron-app.ts killProcessTree runs before the
 * group kill (the browser is detached there, and the group kill misses it).
 * That one never acts on Windows and this one never acts there: one end for a
 * system, never two.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-vision-leftover.test.ts).
 */
import { execFileSync } from 'child_process'
import path from 'path'
import type { Running } from './app-end'

/** The debug port argument of a command line, or NaN when it names none. The app starts its browser with 0 (the system gives the port). */
function debugPortOf(commandLine: string): number {
  const value = argValue(commandLine, '--remote-debugging-port')
  return value === null ? Number.NaN : Number(value)
}

/** A vision browser start, as the app's own output says it. */
export interface VisionStart { pid: number; port: number; profileDir: string }

/** A browser process as the OS lists it. */
export interface BrowserProcess { pid: number; ppid: number; commandLine: string }

/** What ending a leftover needs from the system. */
export interface LeftoverDeps {
  platform: NodeJS.Platform
  /** The chrome.exe and msedge.exe processes of the list the close read (browserProcesses); throws when that list could not be read. */
  browsers: () => BrowserProcess[]
  /** Ends `pid` and its children; throws when it could not. */
  endTree: (pid: number) => void
}

const LAUNCH = /\[vision\] Launching browser: (.*)$/
const STARTED = /\[vision\] (?:The app spawned the vision browser|The session helper started the vision browser) \(pid (\d+)\)/

/** An argument's value in a command line, quoted or not (`--name=value`). */
function argValue(commandLine: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)"?${name}=(?:"([^"]*)"|([^\\s"]+))`).exec(commandLine)
  return m ? (m[1] ?? m[2] ?? null) : null
}

const samePath = (a: string, b: string): boolean =>
  path.win32.normalize(a).replace(/[\\/]+$/, '').toLowerCase() === path.win32.normalize(b).replace(/[\\/]+$/, '').toLowerCase()

/**
 * The vision browser starts in an app's output lines, in order: each launch
 * line with the pid said after it (a launch with no pid said, as one whose
 * spawn failed, gives none).
 */
export function visionStarts(lines: readonly string[]): VisionStart[] {
  const starts: VisionStart[] = []
  let launch: { port: number; profileDir: string } | null = null
  for (const line of lines) {
    const l = LAUNCH.exec(line)
    if (l) {
      const port = debugPortOf(l[1])
      const profileDir = argValue(l[1], '--user-data-dir')
      launch = Number.isInteger(port) && port >= 0 && profileDir ? { port, profileDir } : null
      continue
    }
    const s = STARTED.exec(line)
    if (s && launch) {
      starts.push({ pid: Number(s[1]), ...launch })
      launch = null
    }
  }
  return starts
}

/** The main browser processes of `starts` (see the head of this file). */
export function leftoverBrowsers(starts: readonly VisionStart[], procs: readonly BrowserProcess[]): Array<BrowserProcess & { start: VisionStart }> {
  const found: Array<BrowserProcess & { start: VisionStart }> = []
  for (const p of procs) {
    if (/(?:^|\s)"?--type=/.test(p.commandLine)) continue
    const port = debugPortOf(p.commandLine)
    const dir = argValue(p.commandLine, '--user-data-dir')
    if (!dir) continue
    const start = starts.find((s) => s.port === port && samePath(s.profileDir, dir) && (p.pid === s.pid || p.ppid === s.pid))
    if (start) found.push({ ...p, start })
  }
  return found
}

/**
 * End the leftover vision browsers of an app's starts. Says one line for what
 * it ended or could not read, nothing when there was nothing to do. Never
 * throws. Returns the pids it ended.
 */
export function endVisionLeftovers(starts: readonly VisionStart[], say: (line: string) => void, deps: LeftoverDeps): number[] {
  if (deps.platform !== 'win32' || starts.length === 0) return []
  let procs: BrowserProcess[]
  try {
    procs = deps.browsers()
  } catch (err) {
    say(`[e2e] the app did not end its vision browser, and the browsers could not be listed: ${err instanceof Error ? err.message : String(err)}`)
    return []
  }
  const ended: number[] = []
  for (const b of leftoverBrowsers(starts, procs)) {
    const folder = path.win32.basename(b.start.profileDir)
    const tie = b.pid === b.start.pid ? 'the pid it started' : `handed over from the pid it started, ${b.start.pid}`
    try {
      deps.endTree(b.pid)
      ended.push(b.pid)
      say(`[e2e] the app did not end its vision browser: ended pid ${b.pid} (${tie}; profile ${folder}, port ${b.start.port}) with its children`)
    } catch (err) {
      say(`[e2e] the app did not end its vision browser, pid ${b.pid} (${tie}; profile ${folder}, port ${b.start.port}), and it could not be ended: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return ended
}

/** The lines of an app's output that a vision browser start is read from. */
export const VISION_START_LINE = new RegExp(`${LAUNCH.source}|${STARTED.source}`)

/** Keeps the vision start lines of a stream (an app's stdout), whole lines only. */
export const visionLineKeeper = (): ReturnType<typeof lineKeeper> => lineKeeper(VISION_START_LINE)

/** Keeps the lines of a stream that `pattern` names, whole lines only. */
export function lineKeeper(pattern: RegExp): { add: (chunk: string) => void; lines: () => string[] } {
  const kept: string[] = []
  let rest = ''
  const keep = (line: string): void => { if (pattern.test(line)) kept.push(line) }
  return {
    add: (chunk) => {
      const parts = (rest + chunk).split(/\r?\n/)
      rest = parts.pop() ?? ''
      for (const line of parts) keep(line)
    },
    lines: () => (rest && pattern.test(rest) ? [...kept, rest] : [...kept]),
  }
}

const SYSTEM_ROOT = process.env.SystemRoot ?? 'C:\\Windows'
const TASKKILL = path.win32.join(SYSTEM_ROOT, 'System32', 'taskkill.exe')

/** The browser processes (chrome.exe, msedge.exe) of a process list, as the leftover match reads them. Never another program, whatever its command line says. */
export function browserProcesses(rows: readonly Running[]): BrowserProcess[] {
  return rows.filter((r) => /^(?:chrome|msedge)(?:\.exe)?$/i.test(r.name)).map((r) => ({ pid: r.pid, ppid: r.ppid, commandLine: r.args }))
}

/** Less than this left of the list's limit is no time to end a tree: the end is said as not done, not started with a limit of nothing. */
export const END_FLOOR_MS = 500

const runTaskkill = (file: string, args: string[], timeoutMs: number): void => {
  execFileSync(file, args, { timeout: timeoutMs, windowsHide: true, stdio: 'ignore' })
}

/**
 * An end of a process and its children by its pid, in `limitMs` (what the list
 * left of its own limit). That limit is one deadline, set when this is called
 * (when the end begins): each end is given what is left of it, so two browsers
 * of one start end inside the limit, not in twice it. Throws, without starting
 * anything, when what is left is less than END_FLOOR_MS; throws when taskkill
 * could not end it. `now` is the clock, for the test.
 */
export function taskkillTree(
  limitMs: number,
  run: (file: string, args: string[], timeoutMs: number) => void = runTaskkill,
  now: () => number = Date.now,
): (pid: number) => void {
  const deadline = now() + limitMs
  return (pid) => {
    const left = Math.floor(deadline - now())
    if (!(left >= END_FLOOR_MS)) throw new Error("no time was left of the list's limit")
    run(TASKKILL, ['/PID', String(pid), '/T', '/F'], left)
  }
}
