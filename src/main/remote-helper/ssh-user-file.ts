/**
 * A user name ssh refuses on its command line (ssh.c valid_ruser) goes in a
 * file of the app's own, given with -F in place of -l: quoted for this host
 * only, then the user's and the system's configuration, which -F leaves out.
 * For one ssh, readable by the user alone, then removed. Every release but
 * 10.0 takes a name from a file (ssh.c, tags V_9_9_P2 to V_10_2_P1).
 */
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'

/** Refused on the command line by every ssh, the 9.5p2 Windows ships included (the name rule already refuses `" ; < > |`). */
const REFUSED_ON_COMMAND_LINE = /['`&(){}]/

/** What the file's `User` line may hold: letters of any script with their marks, digits, a space, and these characters. Never a `%` or a `${` (ssh expands them), a quote, or a control character. */
const FILE_USER_RE = /^[\p{L}\p{M}\p{N} ._@\\'`\u2019&(){}$!#~^-]+$/u

const atLeast = (v: [number, number] | null, major: number, minor: number): boolean =>
  !!v && (v[0] > major || (v[0] === major && v[1] >= minor))

/** Whether the ssh of this version (null: `ssh -V` gave none) refuses `user` on its command line. */
export function userNeedsFile(user: string, version: [number, number] | null): boolean {
  return REFUSED_ON_COMMAND_LINE.test(user) || (atLeast(version, 10, 6) && /[\\$]/.test(user))
}

/** Whether `user` may be written in the file. */
export function userFileTakes(user: string): boolean {
  return FILE_USER_RE.test(user) && !user.includes('${')
}

/** Inside double quotes ssh reads `\\`, `\'` and `\"` as one character, and keeps any other backslash. */
const quoted = (s: string): string => `"${s.replace(/\\(?=[\\'"]|$)/g, '\\\\')}"`

function systemConfig(env: NodeJS.ProcessEnv = process.env): string {
  if (process.platform !== 'win32') return '/etc/ssh/ssh_config'
  return `${(env.ProgramData ?? env.PROGRAMDATA ?? 'C:\\ProgramData').replace(/\\/g, '/')}/ssh/ssh_config`
}

/** The file's text: the name for `host` alone (a jump host, given the same file, keeps its own), then the two configurations ssh would have read. An Include of a file that is not there is passed over. */
export function sshUserFileText(target: { host: string; user: string }, system: string = systemConfig()): string {
  return [
    `Host ${target.host}`,
    `  User ${quoted(target.user)}`,
    'Host *',
    '  Include "~/.ssh/config"',
    `  Include ${quoted(system)}`,
    '',
  ].join('\n')
}

export interface SshUserFile {
  readonly path: string
  /** Removes the file and its folder; safe to call again. */
  remove(): Promise<void>
}

/** The name of each folder writeSshUserFile makes in the temp folder: the start's sweep removes one left behind (leftover-sweep.ts). */
export const SSH_USER_DIR_RE = /^aicc-ssh-[A-Za-z0-9]{6}$/

/** The file for `target`, in a folder of its own that only the user can read. */
export async function writeSshUserFile(target: { host: string; user: string }): Promise<SshUserFile> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicc-ssh-'))
  const file = path.join(dir, 'config')
  let gone: Promise<void> | null = null
  const remove = (): Promise<void> => (gone ??= fs.unlink(file).catch(() => undefined).then(() => fs.rmdir(dir)).catch(() => undefined))
  try {
    await fs.writeFile(file, sshUserFileText(target), { mode: 0o600, flag: 'wx' })
  } catch (err) {
    await remove()
    throw err
  }
  return { path: file, remove }
}

export async function sshUserFileFor(target: { host: string; user: string }, version: [number, number] | null): Promise<SshUserFile | null> {
  return userNeedsFile(target.user, version) ? writeSshUserFile(target) : null
}
