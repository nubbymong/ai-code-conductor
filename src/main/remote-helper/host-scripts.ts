/**
 * Which table a machine's fixed scripts come from (2.1.3-beta.30, plan lane
 * L5, step L5.1; planning #492): the sh table (scripts.ts) for a POSIX
 * machine, every machine added before this beta included, and the Windows
 * table (scripts-windows.ts) for a Windows one, by the machine's flavour
 * (host-flavour.ts). It says, with the command, how the exec's end status is
 * read: ssh's own exit status for a POSIX script, as before; for a Windows
 * one, what the form table's row for the machine's outer shell names
 * (scripts-windows.ts WINDOWS_FORMS), with the exec's nonce. ssh-exec.ts reads
 * it (runScript, openScriptStream). From 2.1.3-beta.31 (lane L19, planning
 * #546) it says too what a POSIX script whose text goes on standard input
 * (the probe) is given there (scripts.ts scriptInput).
 *
 * Pure: no files, no Electron.
 */
import { scriptCommand, scriptInput, type ScriptName } from './scripts'
import { hasWindowsScript, windowsForm, windowsScriptCommand, WINDOWS_LATER, type StatusCarrier } from './scripts-windows'
import { hostFlavour, type HostFlavour, type WindowsOuterShell } from './host-flavour'

/** What the table pick needs of a machine: its flavour (absent: POSIX) and,
 *  on Windows, its outer shell (absent: not read yet). */
export interface ScriptHost {
  readonly flavour?: HostFlavour
  readonly outerShell?: WindowsOuterShell
}

/** How an exec's end status is read: ssh's, as it is (POSIX); or, on a
 *  Windows machine, by the carrier its outer shell's row names, with the
 *  exec's own nonce for the closing step's line. */
export type ScriptStatusReading =
  | { readonly kind: 'posix' }
  | { readonly kind: 'windows'; readonly nonce: string; readonly carrier: StatusCarrier }

/**
 * The command ssh runs for `name` on `host`, and how its end status is read.
 * `values` are the nonce, the device id and the install id, then the
 * script's own, for either table. Throws, before ssh starts, when a value
 * breaks its pattern, and when a Windows machine is asked for a script its
 * table does not have yet (WINDOWS_LATER names the step that adds it).
 *
 * 2.1.3-beta.31 (lane L19, planning #546): `stdinText`, for a POSIX script
 * whose text goes on standard input (the probe, the first command a machine
 * not met yet gets, whose ssh shell may be cmd.exe): what its exec is given
 * there, and nothing else. Absent for every other script, and on Windows.
 */
export function hostScriptCommand(name: ScriptName, values: readonly string[], host?: ScriptHost): { command: string; status: ScriptStatusReading; stdinText?: Buffer } {
  if (hostFlavour(host ?? {}) === 'posix') {
    const command = scriptCommand(name, values)
    const stdinText = scriptInput(name)
    return { command, status: { kind: 'posix' }, ...(stdinText ? { stdinText } : {}) }
  }
  if (!hasWindowsScript(name)) throw new Error(`remote-helper script ${name} has no Windows script in this build (${(WINDOWS_LATER as Record<string, string>)[name] ?? 'unknown'})`)
  // The row for the machine's outer shell names the status's carrier and the helper start's form (C1).
  const row = windowsForm(host?.outerShell)
  const command = windowsScriptCommand(name, values, row.form)
  return { command, status: { kind: 'windows', nonce: values[0], carrier: row.carrier } }
}
