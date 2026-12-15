/**
 * Which table a machine's fixed scripts come from (2.1.3-beta.30, plan lane
 * L5, step L5.1): the sh table (scripts.ts) for a POSIX
 * machine, every machine added before this beta included, and the Windows
 * table (scripts-windows.ts) for a Windows one, by the machine's flavour
 * (host-flavour.ts). It says, with the command, how the exec's end status is
 * read: ssh's own exit status for a POSIX script, as before; for a Windows
 * one, what the form table's row for the machine's outer shell names
 * (scripts-windows.ts WINDOWS_FORMS), with the exec's nonce. ssh-exec.ts reads
 * it (runScript, openScriptStream).
 *
 * Pure: no files, no Electron.
 */
import { scriptCommand, type ScriptName } from './scripts'
import { hasWindowsScript, windowsForm, windowsScriptCommand, WINDOWS_LATER, type StatusCarrier } from './scripts-windows'
import { hostFlavour, type HostFlavour, type WindowsOuterShell } from './host-flavour'

/**
 * 2.1.3-beta.39 (containers under machines): an exec that runs INSIDE a container of the machine, through
 * the container engine's own exec: `[sudo ]<engine> exec -i <id> /bin/sh -c '<script>' aicc <values>`. The
 * fixed scripts are the same ones, unchanged: only the way in differs. `id` is the container's id, 64
 * lower-case hex, which the machine's own engine gave at this start (container.ts); never a name, so no
 * text of a config or an entry is ever part of the command. `sudo` is how the machine runs its engine:
 * `plain` (the user may), `n` (`sudo -n`: no password asked), or `stdin` (the config's saved sudo password is
 * the FIRST line on the exec's standard input: the machine's own shell reads that line before anything else
 * runs, gives it to `sudo -S -v`, an authentication that starts no engine, and runs the exec itself under
 * `sudo -n`, which finds the ticket that step made; the line is gone from the stream whatever sudo asks, and
 * the container reads only what follows it. See SUDO_STDIN_HEAD). The password is the config's saved sudo
 * password: held by a closure (`sudoLine`) on the tab's derived in-memory record, never saved, serialised or
 * sent over IPC, and never part of a command or a log line.
 */
export interface ScriptContainer {
  readonly engine: 'docker' | 'podman'
  readonly id: string
  readonly sudo: 'plain' | 'n' | 'stdin'
  /** The password line for `stdin`: the password and a line end. Asked at each exec; never logged. */
  readonly sudoLine?: () => Buffer
}

/** A container's id as the engines print it. */
export const CONTAINER_ID_RE = /^[0-9a-f]{64}$/

/** What the table pick needs of a machine: its flavour (absent: POSIX) and,
 *  on Windows, its outer shell (absent: not read yet); and, for a tab in a
 *  container, the container its execs run in (POSIX only). */
export interface ScriptHost {
  readonly flavour?: HostFlavour
  readonly outerShell?: WindowsOuterShell
  readonly container?: ScriptContainer
}

/**
 * The words before a container exec under the `stdin` way: a `/bin/sh -c` whose script reads the password's line
 * (`IFS= read -r`: blanks at either end are the password's), hands it to `sudo -S -v` (the auth-only step, no
 * engine) and runs the rest of its arguments (the engine's own words) under `sudo -n`. The ticket `sudo -S -v`
 * makes is keyed on the process that asked: with no terminal (ssh runs `-T`) that is its parent, which is this
 * shell, so `sudo -n` finds it only while it is also this shell's child. A script whose last command is the
 * `sudo -n` is run in place of the shell by dash and by bash 5.1 and later, under another parent; the script
 * therefore ends `; exit $?`, which keeps the shell as the parent of both and carries the engine's own status.
 * The variable that held the line is unset before the engine runs, and the line is never an argument of any
 * command (printf is the shell's own). No backslash and no single quote inside the script, as the fixed scripts
 * have none. Run on each real shell: tests/unit/remote-helper/container-exec-head-sh.test.ts.
 */
export const SUDO_STDIN_HEAD = `/bin/sh -c 'IFS= read -r p; { printf "%s" "$p"; echo; } | sudo -S -v -p "" || exit 1; unset p; sudo -n "$@"; exit $?' aicc `

/** The words before a container exec by how the machine runs its engine. */
const SUDO_WORDS: Readonly<Record<ScriptContainer['sudo'], string>> = { plain: '', n: 'sudo -n ', stdin: SUDO_STDIN_HEAD }

/** The command that runs `inner` (a fixed script's command) inside container `c`. Throws for a container the engine words do not take. */
export function containerExecCommand(c: ScriptContainer, inner: string): string {
  if ((c.engine !== 'docker' && c.engine !== 'podman') || !CONTAINER_ID_RE.test(c.id) || !(c.sudo in SUDO_WORDS)) throw new Error('remote-helper container exec: the container is not one the session helper takes')
  return `${SUDO_WORDS[c.sudo]}${c.engine} exec -i ${c.id} ${inner}`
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
 */
export function hostScriptCommand(name: ScriptName, values: readonly string[], host?: ScriptHost): { command: string; status: ScriptStatusReading } {
  if (hostFlavour(host ?? {}) === 'posix') {
    const command = scriptCommand(name, values)
    return { command: host?.container ? containerExecCommand(host.container, command) : command, status: { kind: 'posix' } }
  }
  if (host?.container) throw new Error('remote-helper container exec: a container is entered only from a POSIX machine in this build')
  if (!hasWindowsScript(name)) throw new Error(`remote-helper script ${name} has no Windows script in this build (${(WINDOWS_LATER as Record<string, string>)[name] ?? 'unknown'})`)
  // The row for the machine's outer shell names the status's carrier and the helper start's form (C1).
  const row = windowsForm(host?.outerShell)
  const command = windowsScriptCommand(name, values, row.form)
  return { command, status: { kind: 'windows', nonce: values[0], carrier: row.carrier } }
}
