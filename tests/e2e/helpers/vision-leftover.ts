/**
 * The vision browser an e2e app started and did not end (2.1.3-beta.40, lane
 * SNAPD740).
 *
 * The app starts a vision browser at boot (src/main/vision-manager.ts
 * launchBrowser). With no session helper beside out/main it is the app's own
 * detached child, and it inherits the app's output, which Playwright reads.
 * The app ends it at its quit. An app that crashed never quits: the browser
 * outlives it holding that output, and Playwright waits for it at the
 * worker's end until its 30 s teardown limit (Snap D7, CI runs 50179702830
 * and 50183557880, after 0xC0000374).
 *
 * So closeIsolatedApp, for an app that ended by itself or did not close in
 * its race, ends the vision browser that app started, and only that one:
 *   - the start is read from that app's OWN output, kept from its launch:
 *     its `[vision] Launching browser:` line (the port and the profile folder,
 *     chrome-debug-<port> or edge-debug-<port> under the TEMP the app was
 *     given) and the pid it then says it started the browser with (`[vision]
 *     The vision browser was started directly (pid N)`, or the session
 *     helper's `... started the vision browser (pid N)`);
 *   - a browser is that start's when it is a main browser process (no
 *     `--type=`), its command line names that port and that profile folder,
 *     and its pid is the started pid or its parent is (Chrome can hand over
 *     to a process it starts itself);
 *   - it is ended with its children by its pid (taskkill /T /F). Never by
 *     name, never a browser of another app, of another profile or another
 *     port, and never the runner's or a user's own browser.
 * Windows only: elsewhere Playwright starts the app as a process group of its
 * own, and nothing here runs.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-vision-leftover.test.ts).
 */
import { execFileSync } from 'child_process'
import path from 'path'

/** A vision browser start, as the app's own output says it. */
export interface VisionStart { pid: number; port: number; profileDir: string }

/** A browser process as the OS lists it. */
export interface BrowserProcess { pid: number; ppid: number; commandLine: string }

/** What ending a leftover needs from the system (the real one by default). */
export interface LeftoverDeps {
  platform: NodeJS.Platform
  /** The chrome.exe and msedge.exe processes; throws when the list cannot be read. */
  browsers: () => BrowserProcess[]
  /** Ends `pid` and its children; throws when it could not. */
  endTree: (pid: number) => void
}

const LAUNCH = /\[vision\] Launching browser: (.*)$/
const STARTED = /\[vision\] (?:The vision browser was started directly|The session helper started the vision browser) \(pid (\d+)\)/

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
      const port = Number(argValue(l[1], '--remote-debugging-port'))
      const profileDir = argValue(l[1], '--user-data-dir')
      launch = Number.isInteger(port) && port > 0 && profileDir ? { port, profileDir } : null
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
    const port = Number(argValue(p.commandLine, '--remote-debugging-port'))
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
export function endVisionLeftovers(starts: readonly VisionStart[], say: (line: string) => void, deps: LeftoverDeps = realDeps): number[] {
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
export function visionLineKeeper(): { add: (chunk: string) => void; lines: () => string[] } {
  const kept: string[] = []
  let rest = ''
  const keep = (line: string): void => { if (VISION_START_LINE.test(line)) kept.push(line) }
  return {
    add: (chunk) => {
      const parts = (rest + chunk).split(/\r?\n/)
      rest = parts.pop() ?? ''
      for (const line of parts) keep(line)
    },
    lines: () => (rest && VISION_START_LINE.test(rest) ? [...kept, rest] : [...kept]),
  }
}

const SYSTEM_ROOT = process.env.SystemRoot ?? 'C:\\Windows'
const POWERSHELL = path.win32.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const TASKKILL = path.win32.join(SYSTEM_ROOT, 'System32', 'taskkill.exe')

/** The browsers' pids, parents and command lines, as base64 of UTF-8 JSON (no console code page in the way). */
const LIST_SCRIPT = [
  "$l = @(CimCmdlets\\Get-CimInstance -ClassName Win32_Process -Filter 'Name=''chrome.exe'' OR Name=''msedge.exe''' | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; commandLine = [string]$_.CommandLine } })",
  '[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $l -Compress)))',
].join('; ')

const realDeps: LeftoverDeps = {
  platform: process.platform,
  browsers: () => {
    const out = execFileSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', LIST_SCRIPT], { encoding: 'utf8', timeout: 20_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const parsed = JSON.parse(Buffer.from(out.trim(), 'base64').toString('utf8')) as unknown
    const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
    return list.map((p) => ({ pid: Number(p.pid), ppid: Number(p.ppid), commandLine: String(p.commandLine ?? '') }))
  },
  endTree: (pid) => {
    execFileSync(TASKKILL, ['/PID', String(pid), '/T', '/F'], { timeout: 10_000, windowsHide: true, stdio: 'ignore' })
  },
}
