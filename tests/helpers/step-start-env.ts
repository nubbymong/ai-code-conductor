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
 * under it loads PowerShell 7's 7.0.0.0 Management and Utility modules and fails Get-ExecutionPolicy (probe run 50223071224). It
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
 * The most a step's shell may take to start and run a trivial command in these rows. A Windows PowerShell 5.1 with a module
 * analysis cache starts one in well under a second; one that has to analyse the machine's module folders takes 17 to 35 s a
 * start, and the row's own limit (180 s) hid it. Never raised to make a row pass.
 */
export const STEP_START_MS = 10_000

/**
 * Runs one start of a step's shell and fails when it took STEP_START_MS or more, naming the start and its time. `now` is the clock
 * (milliseconds), a parameter so the check can be read without a slow start.
 */
export function timedStart<T>(what: string, limitMs: number, run: () => T, now: () => number = () => performance.now()): T {
  const from = now()
  const value = run()
  const took = now() - from
  if (took >= limitMs) throw new Error(`${what} took ${Math.round(took)} ms to start and end, the limit is ${limitMs} ms`)
  return value
}
