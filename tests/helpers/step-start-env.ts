/**
 * What the machine step's real-shell rows give a Windows shell (tests/unit/remote-helper/machine-step-real-shell.test.ts), kept
 * here as plain functions so a run that starts no process can read it.
 *
 * The step runs on its machine's own logon environment (the holder's `envBase: 'own'`), with the launch's own variables over it.
 * A test worker's environment is not that: it carries the worker's own folders and, under the test home isolation, an empty
 * LOCALAPPDATA. So the rows hand the shell a short list of the logon's names and the launch's own, and this file says which.
 */
import * as path from 'path'

/** The names of a Windows logon's variables the step's shells need, taken from the worker's environment when it has them. */
export const STEP_ENV_KEEP: readonly string[] = [
  'SystemRoot', 'windir', 'SystemDrive', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramData', 'PATHEXT', 'ComSpec',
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
