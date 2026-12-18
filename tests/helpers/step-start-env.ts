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
 * sets it, to a cache it ships), and PSModulePath is the module folders that cache is read for. Without them, and with the empty
 * LOCALAPPDATA of an isolated worker, every Windows PowerShell 5.1 start analyses the machine's module folders at its first
 * cmdlet (17 to 35 s on windows-2025 and windows-11-arm) and exits before it saves the cache. Both only say where PowerShell
 * looks; a Windows logon has both in the environment the step starts on. The cache place alone was enough on windows-2025 and
 * not on windows-11-arm (run 50225726606: 25 s for the first start); the pair is the start the probe measured on both runners
 * (run 50223071224: 247 and 372 ms). The worker's PSModulePath begins with PowerShell 7's own folders, as its parent shell
 * puts them; Windows PowerShell 5.1 takes the folders it knows and the rest cost it nothing.
 */
export const STEP_ENV_KEEP: readonly string[] = [
  'SystemRoot', 'windir', 'SystemDrive', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramData', 'PATHEXT', 'ComSpec',
  'PSModuleAnalysisCachePath', 'PSModulePath',
]

/**
 * The environment of a step's shell: the kept names `source` has, a Path of System32 and the folder of the node program, then the
 * launch's own variables over them.
 */
export function stepStartEnv(source: NodeJS.ProcessEnv, own: Record<string, string>, systemRoot: string, nodeFolder: string): Record<string, string> {
  const keep: Record<string, string> = {}
  for (const k of STEP_ENV_KEEP) {
    const v = source[k]
    if (v !== undefined) keep[k] = v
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
