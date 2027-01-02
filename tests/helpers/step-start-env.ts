/**
 * What the machine step's real-shell rows give a Windows shell (tests/unit/remote-helper/machine-step-real-shell.test.ts), kept
 * here as plain functions so a run that starts no process can read it.
 *
 * The step runs on its machine's own logon environment (the holder's `envBase: 'own'`), with the launch's own variables over it.
 * A test worker's environment is not that: it carries the worker's own folders and, under the test home isolation, an empty
 * LOCALAPPDATA. So the rows hand the shell a short list of the logon's names and the launch's own, and this file says which.
 */
import * as path from 'path'

/**
 * The names of a Windows logon's variables the step's shells need, taken from the worker's environment when it has them.
 *
 * PSModuleAnalysisCachePath is the machine's place for Windows PowerShell's module analysis cache (the GitHub Windows runner image
 * sets it, to a cache it ships). Without it, and with the empty LOCALAPPDATA of an isolated worker, every Windows PowerShell 5.1
 * start analyses the machine's module folders at its first cmdlet (17 to 35 s on windows-2025 and windows-11-arm) and exits before
 * it saves the cache, which it does about 10 s after the cache changes: the real-shell row's warm-up start stays 12 s for that.
 *
 * PSModulePath is the module folders. It is NOT kept as the worker has it: that value is the one the worker's parent shell,
 * PowerShell 7, made, and it starts with PowerShell 7's own folders. No Windows logon has that value, and Windows PowerShell 5.1
 * under it loads PowerShell 7's 7.0.0.0 Management and Utility modules and fails Get-ExecutionPolicy (probe run 50223071224 for the failure; the 7.0.0.0 load seen in the check's own start). It
 * goes through windowsLogonModulePath, which takes those folders out.
 */
export const STEP_ENV_KEEP: readonly string[] = [
  'SystemRoot', 'windir', 'SystemDrive', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramData', 'PATHEXT', 'ComSpec',
  'PSModuleAnalysisCachePath', 'PSModulePath',
]

/**
 * Whether one folder of a PSModulePath is one PowerShell 7 puts there for itself: its current user's `Documents\PowerShell\Modules`,
 * the all users' `<Program Files>\PowerShell\Modules`, and its own `<Program Files>\PowerShell\<version>\Modules` (7, 7-preview).
 * Judged by the last parts of the folder, case and slash aside, so another product's `...\PowerShell\Modules` (SQL Server's) and
 * Windows PowerShell's own `WindowsPowerShell\Modules` are not taken.
 */
function isPowerShell7Folder(folder: string): boolean {
  const parts = folder.split(/[\\/]+/).filter((p) => p !== '').map((p) => p.toLowerCase())
  const n = parts.length
  if (n < 3 || parts[n - 1] !== 'modules') return false
  if (parts[n - 3] === 'powershell' && /^\d+(-preview)?$/.test(parts[n - 2])) return true
  return parts[n - 2] === 'powershell' && (parts[n - 3] === 'documents' || parts[n - 3].startsWith('program files'))
}

/**
 * The module path as a Windows logon has it: the worker's value without PowerShell 7's own folders, the other folders as written,
 * or undefined when none is left (the shell then uses its own default).
 */
export function windowsLogonModulePath(workerValue: string): string | undefined {
  const rest = workerValue.split(';').filter((folder) => !isPowerShell7Folder(folder))
  return rest.every((folder) => folder.trim() === '') ? undefined : rest.join(';')
}

/**
 * The environment of a step's shell: the kept names `source` has (the module path as a logon has it), a Path of System32 and the
 * folder of the node program, then the launch's own variables over them.
 */
export function stepStartEnv(source: NodeJS.ProcessEnv, own: Record<string, string>, systemRoot: string, nodeFolder: string): Record<string, string> {
  const keep: Record<string, string> = {}
  for (const k of STEP_ENV_KEEP) {
    const v = source[k]
    if (v === undefined) continue
    if (k === 'PSModulePath') {
      const modules = windowsLogonModulePath(v)
      if (modules !== undefined) keep[k] = modules
    } else {
      keep[k] = v
    }
  }
  return { ...keep, Path: `${path.win32.join(systemRoot, 'System32')};${nodeFolder}`, ...own }
}

/**
 * How long the warm-up start of Windows PowerShell stays (seconds). Windows PowerShell saves its module analysis cache about 10 s
 * after the cache changes, and a step ends before that, so a machine's cache is only written by a PowerShell that lives that long.
 * The warm-up stands for a machine where one has: one start of the step that runs a cmdlet, then stays this long.
 */
export const WARM_UP_STAY_S = 12

/** The command of the warm-up start: a cmdlet, so the cache changes, then the stay. */
export const WARM_UP_COMMAND = `Get-Date | Out-Null; Start-Sleep -Seconds ${WARM_UP_STAY_S}`

/**
 * The line the warm-up prints: its own time, and the cost of a first start on a cold cache, which is that time without the stay.
 * This is the number a user's machine pays at each step until PowerShell has lived about 10 s there (#802).
 */
export function warmUpLine(tookMs: number): string {
  const took = Math.round(tookMs)
  return `WINPS40 warm-up: the Windows PowerShell start that stays ${WARM_UP_STAY_S} s took ${took} ms; the cold-cache cost of a first start on this runner is ${Math.max(0, took - WARM_UP_STAY_S * 1000)} ms`
}

/**
 * The most a step's shell may take to start and run a trivial command in these rows. A Windows PowerShell 5.1 with a module
 * analysis cache starts one in well under a second; one that has to analyse the machine's module folders takes 17 to 35 s a
 * start, and the row's own limit (180 s) hid it. Never raised to make a row pass.
 */
export const STEP_START_MS = 10_000

/** The middle of the times: of an even number of them, the mean of the two middle ones. */
function median(times: readonly number[]): number {
  const sorted = [...times].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * Times the starts of one row and judges them together, by their median against `limitMs`. The fault the limit guards is a cost
 * at EVERY start (Windows PowerShell analysing the machine's module folders), which the median shows; one start that stalls on a
 * busy runner says nothing of it. Each start runs once, none is started again, and each prints its time as it ends. `now` is the
 * clock (milliseconds) and `say` the printer, parameters so the check can be read without a slow start.
 */
export function rowStarts(limitMs: number, now: () => number = () => performance.now(), say: (line: string) => void = (line) => console.log(line)) {
  const timed: Array<{ what: string; ms: number }> = []
  return {
    start<T>(what: string, run: () => T): T {
      const from = now()
      const value = run()
      const ms = now() - from
      timed.push({ what, ms })
      say(`${what} took ${Math.round(ms)} ms to start and end`)
      return value
    },
    /** Fails the row when its median start took the limit or more, naming each start and its time. */
    judge(): void {
      if (timed.length === 0) throw new Error('no start was timed')
      const middle = median(timed.map((t) => t.ms))
      say(`the median start took ${Math.round(middle)} ms, the limit is ${limitMs} ms`)
      if (middle >= limitMs) {
        throw new Error(`the median start took ${Math.round(middle)} ms to start and end, the limit is ${limitMs} ms (${timed.map((t) => `${t.what} ${Math.round(t.ms)} ms`).join(', ')})`)
      }
    },
  }
}
