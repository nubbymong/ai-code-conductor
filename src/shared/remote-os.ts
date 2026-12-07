/**
 * 2.1.3-beta.31 (plan step L10.1, planning #543; decision D11): the remote OS
 * of an SSH target.
 *
 * Nothing in the app sets a config's Remote OS: the New Session dialog has
 * no control for it, so a config made there carries none. Add on the
 * Machines page knows the machine is Windows (its probe finds it, and the
 * machine's record keeps it), but a config that points at that machine did
 * not, so its folder rule, its user-name rule, the usual SSH path's setup
 * and End's clean-up were the Linux and Mac ones: a drive path such as
 * `C:\Users\me\My Work` was refused, and the usual path typed its POSIX
 * setup into a Windows shell.
 *
 * One rule, asked by main (the spawn's door, after the bind to the saved
 * config, and the End target rebuilt from the saved config:
 * ipc/pty-handlers.ts) and by the New Session dialog (its folder rule): the
 * config's own value when it says Windows; else Windows when an added
 * machine with the same `user@host:port` is a Windows machine; else the
 * config's own value, as before. No new control: the machine's record
 * decides it.
 *
 * Pure: nothing here reads a file, runs anything or names a path on this
 * computer.
 */
import { remoteFolderRefusal } from './remote-names'

/** A config's Remote OS, as saved (shared/types.ts SshConfig.remoteOs). */
export type RemoteOs = 'auto' | 'unix' | 'windows'

/** One added machine, as the rule reads it. */
export interface MachineSystem {
  /** `user@host:port`, as the machine's card names it (RemoteMachineView.target). */
  target: string
  /** It is a Windows machine: its record's flavour is `windows` (main), its
   *  card's kind is `windows` (the renderer). */
  windows: boolean
}

/** An SSH target's fields as the rule reads them. In main the door asks
 *  before the schema has checked the request, so each field is read only
 *  when it has the shape a saved config gives it. */
export interface SshTargetFields {
  username?: unknown
  host?: unknown
  port?: unknown
  remoteOs?: unknown
}

/** A saved SSH config's target as a machine's card names it: `user@host:port`
 *  (the port 22 when the config names none). */
export function sshTargetText(t: { username: string; host: string; port?: number | string }): string {
  return `${t.username}@${t.host}:${t.port ?? 22}`
}

/** The target of `ssh` as sshTargetText writes it, or null when a field is
 *  not one a saved config holds (a user name and a host that are text, a
 *  port that is a whole number). */
export function sshTargetOf(ssh: SshTargetFields): string | null {
  const { username, host } = ssh
  if (typeof username !== 'string' || username === '' || typeof host !== 'string' || host === '') return null
  const port = ssh.port === undefined ? 22 : ssh.port
  if (typeof port === 'number' ? !Number.isInteger(port) : typeof port !== 'string' || !/^[0-9]{1,5}$/.test(port)) return null
  return sshTargetText({ username, host, port: Number(port) })
}

const isRemoteOs = (v: unknown): v is RemoteOs => v === 'auto' || v === 'unix' || v === 'windows'

/**
 * The remote OS of an SSH target: the config's own value when it says
 * Windows; else Windows when one of `machines` with the same
 * `user@host:port` is a Windows machine; else the config's own value. A
 * value that is not one of the three is left as it is (the spawn's door
 * refuses it, as before).
 */
export function resolveRemoteOs<O = unknown>(ssh: Omit<SshTargetFields, 'remoteOs'> & { remoteOs?: O }, machines: readonly MachineSystem[]): O | 'windows' | undefined {
  const own = ssh.remoteOs
  if ((own as unknown) === 'windows' || (own !== undefined && !isRemoteOs(own))) return own
  const target = sshTargetOf(ssh)
  if (target !== null && machines.some((m) => m.windows && m.target === target)) return 'windows'
  return own
}

/** `ssh` with its remote OS by resolveRemoteOs: the same object when that
 *  changes nothing, else a copy with `remoteOs: 'windows'`. Anything that is
 *  not an object is handed back as it is (the door's schema refuses it). */
export function withResolvedRemoteOs<T extends SshTargetFields>(ssh: T, machines: readonly MachineSystem[]): T {
  if (!ssh || typeof ssh !== 'object') return ssh
  return resolveRemoteOs(ssh, machines) === 'windows' && ssh.remoteOs !== 'windows' ? { ...ssh, remoteOs: 'windows' } as T : ssh
}

/** Whether `ssh` reaches a Windows machine, by resolveRemoteOs. */
export function remoteIsWindows(ssh: SshTargetFields, machines: readonly MachineSystem[]): boolean {
  return resolveRemoteOs(ssh, machines) === 'windows'
}

/** Decision D25 (plan step L10.4): the New Session dialog's one sentence for
 *  a drive path typed for a machine that is not added yet. Add starts from a
 *  saved config, so the config is saved first with a folder under the home
 *  folder. No new control. */
export const DRIVE_PATH_NEEDS_MACHINE = 'A drive path works once this machine is added on the Machines page: save with a folder under ~ for now, add the machine there, then change this folder.'

/**
 * The New Session dialog's folder rule (plan steps L10.3 and L10.4): why the
 * folder `folder` cannot be saved for the target typed in the form, or null.
 * The spawn's door's rule (shared/remote-names.ts remoteFolderRefusal), by
 * the remote OS of the target the form names and the added machines; a
 * drive path the Windows rule takes, typed for a target no machine is added
 * for, gets DRIVE_PATH_NEEDS_MACHINE.
 */
export function configFolderRefusal(folder: string, ssh: SshTargetFields, machines: readonly MachineSystem[]): string | null {
  const windows = remoteIsWindows(ssh, machines)
  const refused = remoteFolderRefusal(folder, windows)
  if (refused === null || windows) return refused
  const target = sshTargetOf(ssh)
  const added = target !== null && machines.some((m) => m.target === target)
  return !added && /^[A-Za-z]:/.test(folder) && remoteFolderRefusal(folder, true) === null ? DRIVE_PATH_NEEDS_MACHINE : refused
}
