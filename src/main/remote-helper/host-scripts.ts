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
import { CONTAINER_ID_RE, ENGINE_PATH_HEAD, ENGINE_PATH_WORDS, scriptCommand, scriptOnInput, scriptText, type ScriptName } from './scripts'
import { hasWindowsScript, windowsContainerExecCommand, windowsContainerExecValues, windowsForm, windowsScriptCommand, WINDOWS_LATER, type StatusCarrier } from './scripts-windows'
import { hostFlavour, type HostFlavour, type WindowsOuterShell } from './host-flavour'

/**
 * 2.1.3-beta.39 (containers under machines): an exec that runs INSIDE a container of the machine, through
 * the container engine's own exec: `[sudo ]<engine> exec -i <id> /bin/sh -c '<script>' aicc <values>` (the
 * first contact's: `/bin/sh -s <values>`, its text on the input, execInputHead). The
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
  /**
   * 2.1.3-beta.39 (PR 4): the engine runs on a WINDOWS machine (Docker Desktop, or podman). The exec is the Windows table's
   * (scripts-windows.ts windowsContainerExecText): a PowerShell command that starts the engine's `exec -i <id> /bin/sh -c` with a
   * frame, and the fixed script's text as the FIRST LINE of the exec's standard input (`stdinHead`), where a POSIX machine's
   * sudo password line goes. `outerShell` is the machine's ssh shell (the form table's row for the status carrier). There is no
   * sudo on a Windows machine: only `plain`.
   */
  readonly via?: { readonly outerShell?: WindowsOuterShell }
  /** 2.1.3-beta.39 (PR 4): a Mac, whose non-login `/bin/sh -c` PATH does not hold the engine's usual folders: the exec says them (ENGINE_PATH_HEAD). */
  readonly engineFolders?: true
}

export { CONTAINER_ID_RE, ENGINE_PATH_HEAD, ENGINE_PATH_WORDS }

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

/** The command that runs `inner` (a fixed script's command) inside container `c`, from a POSIX machine. Throws for a container the engine words do not take. */
export function containerExecCommand(c: ScriptContainer, inner: string): string {
  if ((c.engine !== 'docker' && c.engine !== 'podman') || !CONTAINER_ID_RE.test(c.id) || !(c.sudo in SUDO_WORDS)) throw new Error('remote-helper container exec: the container is not one the session helper takes')
  // A Mac's non-login sh does not hold the engine's usual folders (ENGINE_FOLDERS): the head before the engine's words puts them at the end
  // of PATH. It is a single-quoted /bin/sh script, so the account's login shell passes it through unchanged: the sh family, csh, tcsh and fish (protocol section 4).
  return `${c.engineFolders ? ENGINE_PATH_HEAD : ''}${SUDO_WORDS[c.sudo]}${c.engine} exec -i ${c.id} ${inner}`
}

/** How an exec's end status is read: ssh's, as it is (POSIX); or, on a
 *  Windows machine, by the carrier its outer shell's row names, with the
 *  exec's own nonce for the closing step's line. */
export type ScriptStatusReading =
  | { readonly kind: 'posix' }
  | { readonly kind: 'windows'; readonly nonce: string; readonly carrier: StatusCarrier }

/**
 * What an exec writes on its input before anything else: the saved sudo password's line, for a container run under the engine's
 * `stdin` way (the machine's own shell takes it, SUDO_STDIN_HEAD), and then the script's text where the script goes on the input
 * (`stdinHead`: the first contact's, or a container run from a Windows machine). In that order only: the script's line first would
 * leave the password's line for the container's shell. Never logged.
 */
export function execInputHead(stdinHead: Buffer | undefined, host?: ScriptHost): Buffer | undefined {
  const line = host?.container?.sudo === 'stdin' ? host.container.sudoLine?.() : undefined
  if (line && stdinHead) return Buffer.concat([line, stdinHead])
  return line ?? stdinHead
}

/**
 * The command ssh runs for `name` on `host`, and how its end status is read.
 * `values` are the nonce, the device id and the install id, then the
 * script's own, for either table. Throws, before ssh starts, when a value
 * breaks its pattern, and when a Windows machine is asked for a script its
 * table does not have yet (WINDOWS_LATER names the step that adds it).
 */
export function hostScriptCommand(name: ScriptName, values: readonly string[], host?: ScriptHost): { command: string; status: ScriptStatusReading; stdinHead?: Buffer } {
  if (hostFlavour(host ?? {}) === 'posix') {
    const via = host?.container?.via
    if (host?.container && via) {
      // 2.1.3-beta.39 (PR 4): the container is run from a Windows machine. The fixed script's values are checked as the sh table checks
      // them (scriptCommand throws); its text is NOT in the command, which has a budget of its own: it is the first line of the exec's
      // standard input (stdinHead), run by the container shell's frame. The facts script (`container`) is the machine's, never run in one.
      const c = host.container
      if (name === 'container') throw new Error('remote-helper container exec: the machine-side container script is not run in a container')
      if (c.sudo !== 'plain' || c.sudoLine) throw new Error('remote-helper container exec: a container on a Windows machine takes no sudo')
      if ((c.engine !== 'docker' && c.engine !== 'podman') || !CONTAINER_ID_RE.test(c.id)) throw new Error('remote-helper container exec: the container is not one the session helper takes')
      scriptCommand(name, values)
      const row = windowsForm(via.outerShell)
      return {
        command: windowsContainerExecCommand(windowsContainerExecValues(c.engine, c.id, name, values)),
        status: { kind: 'windows', nonce: values[0], carrier: row.carrier },
        stdinHead: Buffer.from(`${scriptText(name)}\n`, 'ascii'),
      }
    }
    const command = scriptCommand(name, values)
    return {
      command: host?.container ? containerExecCommand(host.container, command) : command,
      status: { kind: 'posix' },
      ...(scriptOnInput(name) ? { stdinHead: Buffer.from(`${scriptText(name)}\n`, 'ascii') } : {}),
    }
  }
  if (host?.container) throw new Error('remote-helper container exec: a container\'s own record is a POSIX one, which carries the Windows machine in via; the Windows table has no container of its own')
  if (!hasWindowsScript(name)) throw new Error(`remote-helper script ${name} has no Windows script in this build (${(WINDOWS_LATER as Record<string, string>)[name] ?? 'unknown'})`)
  // The row for the machine's outer shell names the status's carrier and the helper start's form (C1).
  const row = windowsForm(host?.outerShell)
  const command = windowsScriptCommand(name, values, row.form)
  return { command, status: { kind: 'windows', nonce: values[0], carrier: row.carrier } }
}
