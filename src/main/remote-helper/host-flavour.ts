/**
 * The kind of host a machine is, and its paths (2.1.3-beta.30, plan lane L1;
 * planning #492, ADR-030 D10).
 *
 * A machine is POSIX (Linux, a Mac: every machine added before this beta) or
 * Windows. Its record says which (machines.ts RemoteMachineRecord.flavour;
 * absent: POSIX), and what reads a host path, joins one, or speaks the
 * session helper's protocol to the machine asks this module which rules
 * hold there.
 *
 * Host paths are text a machine reported about itself (its home, where a CLI
 * is, its Windows folder). Each flavour keeps them in one strict form, so no
 * path the app keeps or joins can name another file than it reads as:
 *   - POSIX: starting with `/`, exactly as every record before this beta.
 *   - Windows: a drive path, `X:\` and then names joined by `\`, with no `\`
 *     at the end but the drive's own (`C:\`). A name holds none of
 *     `< > : " / \ | ? *` and no control or format character; it does not
 *     end with a dot or a space (Windows drops those when it opens a name,
 *     so `tool.exe.` opens `tool.exe`; `.` and `..` are refused with them);
 *     and it is no device name (CON, PRN, AUX, NUL, COM0 to COM9 and LPT0 to
 *     LPT9 with the superscript digits 1 to 3 as well, CONIN$, CONOUT$),
 *     with an extension or without one. A UNC path (`\\server\share`), a
 *     device path (`\\.\`, `\\?\`), a path from the current drive's root
 *     (`\x`), a path relative to a drive's current folder (`C:x`) and a path
 *     written with `/` are refused: no host path the app keeps names a
 *     share or a device.
 *
 * Every Windows path this module takes also passes the protocol's own
 * absolute test (session-helper/protocol.ts isAbsoluteFor), so a launch
 * built from one is never refused for its form.
 *
 * Pure: no files, no Electron, no host data beyond the text it is given.
 */
import type { HelperOs } from '../session-helper/protocol'

/** A machine's kind: a POSIX host or a Windows one. */
export type HostFlavour = 'posix' | 'windows'

/** Whether `v` names a flavour. */
export function isHostFlavour(v: unknown): v is HostFlavour {
  return v === 'posix' || v === 'windows'
}

/** What a flavour's reader needs of a record: its flavour field, if any. */
export interface Flavoured {
  readonly flavour?: HostFlavour
}

/** A machine's flavour: its record's, else POSIX (every record before
 *  2.1.3-beta.30 has none). */
export function hostFlavour(m: Flavoured): HostFlavour {
  return m.flavour === 'windows' ? 'windows' : 'posix'
}

/** The protocol's rules for the session helper on a machine
 *  (session-helper/protocol.ts HelperOs): a holder on a Windows machine
 *  answers on a named pipe and launches as a Windows program, one on a POSIX
 *  machine on a socket. `unix` for every record before 2.1.3-beta.30. */
export function hostHelperOs(m: Flavoured): HelperOs {
  return hostFlavour(m) === 'windows' ? 'windows' : 'unix'
}

/* ---------------------------------------------------------------------------
 * A Windows machine's readings a record keeps (plan C1, C4, C11; step L4.4).
 * ------------------------------------------------------------------------- */

/** The ssh shell an exec on a Windows machine runs in: its OpenSSH server's
 *  DefaultShell, by the program it names (none set: cmd.exe). `cmd`:
 *  cmd.exe; `powershell`: Windows PowerShell 5.1 (powershell.exe); `pwsh`:
 *  PowerShell 7 (pwsh.exe); `git-bash`: Git for Windows' bash. Any other (WSL
 *  as the ssh shell, a shell the app does not know) is refused at Add, so no
 *  record keeps one. */
export type WindowsOuterShell = 'cmd' | 'powershell' | 'pwsh' | 'git-bash'

/** Every outer shell a record may keep, in a fixed order. */
export const WINDOWS_OUTER_SHELLS: readonly WindowsOuterShell[] = Object.freeze(['cmd', 'powershell', 'pwsh', 'git-bash'])

/** Whether `v` is an outer shell a record may keep. */
export function isWindowsOuterShell(v: unknown): v is WindowsOuterShell {
  return typeof v === 'string' && (WINDOWS_OUTER_SHELLS as readonly string[]).includes(v)
}

/** Whether a holder started from an exec on a Windows machine left the ssh
 *  logon's job (plan step L4.4, fact F6): `left`, so it outlives the
 *  connection that started it; `stayed`, so it ends when that job does, with
 *  the connection. A record with no reading has not read it. These two words
 *  are the contract with the helper (step L4.4): its one machine-readable
 *  word is exactly `left` or `stayed`; any other word is left out of a
 *  record (machines.ts readWindowsFields), so lane L5 maps a different word
 *  before it reaches a record. */
export type WindowsJobReading = 'left' | 'stayed'

/** Whether `v` is a job reading a record may keep. */
export function isWindowsJobReading(v: unknown): v is WindowsJobReading {
  return v === 'left' || v === 'stayed'
}

/* ---------------------------------------------------------------------------
 * Paths.
 * ------------------------------------------------------------------------- */

/** A control or format character, or a line or paragraph separator: never in
 *  a name (machines.ts refuses them in any host text the same way). */
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
/** A character no Windows name may hold (with the control characters). */
const WINDOWS_NAME_CHAR_REFUSED = /[<>:"/\\|?*]/
/** A Windows device name, read from a name's part before its first dot with
 *  the spaces after it dropped, in any case. */
const WINDOWS_DEVICE = /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[0-9\u00b9\u00b2\u00b3]|LPT[0-9\u00b9\u00b2\u00b3])$/i
/** The longest Windows name, in UTF-16 units, as NTFS counts it. */
const WINDOWS_NAME_MAX = 255
/** A drive path's start: a letter, a colon and a backslash. */
const WINDOWS_DRIVE = /^[A-Za-z]:\\/

/** Whether `name` is one name of a host path of the flavour: not empty, no
 *  separator, no control or format character, and not `.` or `..`; on
 *  Windows also none of `< > : " | ? *`, no dot or space at its end, no
 *  device name, and at most 255 UTF-16 units. */
export function hostNameFits(name: string, flavour: HostFlavour): boolean {
  if (typeof name !== 'string' || name.length === 0 || CONTROL.test(name)) return false
  if (flavour === 'posix') return !name.includes('/') && name !== '.' && name !== '..'
  if (name.length > WINDOWS_NAME_MAX || WINDOWS_NAME_CHAR_REFUSED.test(name)) return false
  if (name.endsWith('.') || name.endsWith(' ')) return false
  return !WINDOWS_DEVICE.test(name.split('.')[0].replace(/ +$/, ''))
}

/** Whether `p` is an absolute host path of the flavour, in its one strict
 *  form (this file's header): on POSIX, starting with `/`; on Windows, a
 *  drive path whose every name fits (hostNameFits). */
export function hostPathIsAbsolute(p: string, flavour: HostFlavour): boolean {
  if (typeof p !== 'string') return false
  if (flavour === 'posix') return p.startsWith('/')
  if (!WINDOWS_DRIVE.test(p)) return false
  const rest = p.slice(3)
  return rest === '' || rest.split('\\').every((name) => hostNameFits(name, 'windows'))
}

/** `names` under `base`, a host path of the flavour, joined with the
 *  flavour's separator; null when `base` is not absolute in that form or a
 *  name does not fit (hostNameFits). No name is read as a path of its own:
 *  `..` and a separator inside a name are refused, never resolved. */
export function joinHostPath(base: string, names: readonly string[], flavour: HostFlavour): string | null {
  if (!hostPathIsAbsolute(base, flavour)) return null
  if (!Array.isArray(names) || !names.every((n) => hostNameFits(n, flavour))) return null
  if (names.length === 0) return base
  const sep = flavour === 'windows' ? '\\' : '/'
  return base.endsWith(sep) ? `${base}${names.join(sep)}` : `${base}${sep}${names.join(sep)}`
}
