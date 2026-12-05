/**
 * What a machine is, read from its probes (2.1.3-beta.30, plan lane L5, step
 * L5.2; plan sections 4.3 C4, C8 and C11; planning #492 and #530).
 *
 * C4, which probe. The add flow never asks the user which system a machine
 * runs. The sh probe goes first (firstProbe), unless the saved config says
 * the remote OS is Windows, which runs the Windows probe first. What the sh
 * probe's answer means is readPosixProbe's:
 *   - no marked answer (cmd.exe or a PowerShell ran `/bin/sh`, and found
 *     none): the Windows probe next;
 *   - a system that names MINGW, MSYS or CYGWIN (Git Bash or another POSIX
 *     layer on Windows as the ssh shell): the Windows probe next;
 *   - a refusal at one of its three home folder checks that read a folder's
 *     owner or access (POSIX_OWNER_REFUSALS): the Windows probe next as well.
 *     This is beyond C4's text (a decision of this lane, recorded for the
 *     plan's owner): the sh probe makes those checks (scripts.ts CHECKS)
 *     before it prints its `os` line, Git Bash reads a Windows folder's owner
 *     and access through its own mapping, and an administrator's profile
 *     folder is owned by BUILTIN\Administrators, not by the account (fact
 *     F9). So a Windows machine whose ssh shell is Git Bash can stop there,
 *     and C4's MINGW branch would never be reached. Its other home checks
 *     (not absolute, the root, not a folder) do not read an owner, and their
 *     refusal stands at once. On a POSIX machine the Windows probe finds no
 *     PowerShell and gives no answer, and the sh probe's refusal stands. The
 *     caller's rule (step L5.4): that second exec reuses the first exec's
 *     sign-in (its held key or password, askpass.ts) and never asks the user
 *     again; one that would ask is not run, and the sh refusal stands;
 *   - Linux on a Microsoft kernel (the probe's `kernel` read) with no ssh
 *     connection variable (`ssh-connection`): WSL behind a Windows ssh
 *     server (its DefaultShell is wsl.exe or the System32 bash.exe), whose
 *     kept session would end when Windows shuts the distribution down: the
 *     Add is refused (step L5.6 says it);
 *   - Linux on a Microsoft kernel with the variable: a distribution's own ssh
 *     server, added as Linux, and its card says its sessions last only while
 *     Windows keeps the distribution running;
 *   - anything else: a POSIX machine, as before.
 * readWindowsAnswer says the same of the Windows probe's: a Windows answer
 * (its `os Windows` line, or the language refusal every Windows script makes
 * before anything else, scripts-windows.ts), or the sh probe next.
 *
 * The Windows probe's reader (readWindowsProbe) decodes every host value
 * strictly, as hex of UTF-8 (C2), and takes each only in its own form: an
 * architecture answer as a short word, compared by equality alone when a row
 * is chosen (C8: `AMD64`, `ARM64`); folders as drive paths in the one strict
 * form of host-flavour.ts; required variable names only from the fixed list;
 * the outer shell only as one of the four the form table knows, WSL, or
 * unknown. A value that is not hex refuses the whole answer. Windows' own
 * name and version are os-release.ts's (readProbeRelease).
 *
 * Pure: no files, no Electron.
 */
import { hexText } from './os-release'
import { hostPathIsAbsolute, type HostFlavour, type WindowsOuterShell } from './host-flavour'
import { WINDOWS_PROBE_CLIS_RE, WINDOWS_REQUIRED_NAMES } from './scripts-windows'
import type { ScriptResult } from './ssh-exec'

// ── C4: which probe ──────────────────────────────────────────────────────────

/** The probe an Add or a Check runs first: the Windows one when the saved
 *  config says the remote OS is Windows (src/shared/types.ts remoteOs), else
 *  the sh one. */
export function firstProbe(remoteOs: unknown): HostFlavour {
  return remoteOs === 'windows' ? 'windows' : 'posix'
}

/** The sh probe's home folder checks that read a folder's owner or access
 *  (scripts.ts CHECKS), by refusal word: the ones Git Bash's mapping of a
 *  Windows folder can fail (fact F9). */
export const POSIX_OWNER_REFUSALS: readonly string[] = Object.freeze(['home-not-yours', 'home-open-to-others', 'home-folder-owner'])

/** The sh probe's other home folder checks, which read no owner: their
 *  refusal stands. */
export const POSIX_HOME_SHAPE_REFUSALS: readonly string[] = Object.freeze(['home-not-absolute', 'home-is-root', 'home-not-a-folder'])

/** The systems `uname -s` names for a POSIX layer on Windows (as
 *  src/shared/machine-kinds.ts reads them). */
const WINDOWS_POSIX_LAYER = /^(mingw|msys|cygwin)/i

/** The most of `uname -r`'s answer the sh probe reads (head -c). */
export const KERNEL_MAX = 256

/** What the sh probe's answer means (C4). */
export type PosixProbeReading =
  | { readonly next: 'posix'; readonly wsl: 'no' | 'own-server' }
  | { readonly next: 'windows'; readonly why: 'no-answer' | 'posix-layer' | 'home-refused' }
  | { readonly next: 'refuse'; readonly why: 'wsl-fronted' }

/** What the sh probe's answer (ssh-exec.ts readScriptResult) means (C4). */
export function readPosixProbe(r: ScriptResult | null): PosixProbeReading {
  if (r === null) return { next: 'windows', why: 'no-answer' }
  if (!r.ok) return r.refused !== null && POSIX_OWNER_REFUSALS.includes(r.refused) ? { next: 'windows', why: 'home-refused' } : { next: 'posix', wsl: 'no' }
  const os = r.values.get('os') ?? ''
  if (WINDOWS_POSIX_LAYER.test(os)) return { next: 'windows', why: 'posix-layer' }
  const kernel = hexText(r.values.get('kernel'), KERNEL_MAX)
  if (os !== 'Linux' || kernel === null || !/microsoft/i.test(kernel)) return { next: 'posix', wsl: 'no' }
  return r.values.get('ssh-connection') === 'yes' ? { next: 'posix', wsl: 'own-server' } : { next: 'refuse', why: 'wsl-fronted' }
}

/** What the Windows probe's answer means (C4): a Windows answer, or the sh
 *  probe next. */
export function readWindowsAnswer(r: ScriptResult | null): { readonly next: 'windows' | 'posix' } {
  const windows = r !== null && (r.values.get('os') === 'Windows' || r.refused === 'language-mode')
  return { next: windows ? 'windows' : 'posix' }
}

// ── the Windows probe's reader ───────────────────────────────────────────────

/** PowerShell's language modes, as the runtime names them. */
export type WindowsLanguageMode = 'FullLanguage' | 'ConstrainedLanguage' | 'RestrictedLanguage' | 'NoLanguage'
const LANGUAGE_MODES: readonly string[] = ['FullLanguage', 'ConstrainedLanguage', 'RestrictedLanguage', 'NoLanguage']

/** The mode a Windows script's language refusal named (its `language` line,
 *  scripts-windows.ts), or null when there is none or it is not one of the
 *  four: the refusal's sentence may name it (step L5.6). */
export function windowsLanguageOf(values: ReadonlyMap<string, string>): WindowsLanguageMode | null {
  const v = values.get('language')
  return v !== undefined && LANGUAGE_MODES.includes(v) ? (v as WindowsLanguageMode) : null
}

/** The ssh shell, as the probe's DefaultShell reading says: one of the four
 *  the form table knows, WSL (refused at Add), or a program the app does not
 *  know (refused at Add, by its path). */
export type WindowsShellReading =
  | { readonly kind: 'shell'; readonly shell: WindowsOuterShell }
  | { readonly kind: 'wsl'; readonly path: string }
  | { readonly kind: 'unknown'; readonly path: string }

/** What the Windows probe read of a machine. */
export interface WindowsProbe {
  /** The architecture the process answered (`AMD64`, `ARM64`), as given:
   *  it selects a row by equality (C8). */
  readonly arch: string
  /** The machine's own architecture answer, '' when not read. */
  readonly archMachine: string
  /** The account, as Windows names it (`MACHINE\name`, `DOMAIN\name`). */
  readonly account: string
  /** Its profile folder and its local application data folder. */
  readonly home: string
  readonly local: string
  /** SystemRoot (C11): the one host value a launch keeps. */
  readonly systemRoot: string
  /** The required variable names the logon lacks (C11), in the list's order. */
  readonly missing: readonly string[]
  readonly shell: WindowsShellReading
  /** Lane L6's second fix round (review MAJOR F5(b)): the DefaultShell
   *  value `shell` was read from, as given ('' for none set), so a record
   *  keeps the program of an ssh shell that is not under SystemRoot
   *  (PowerShell 7, Git Bash: machines.ts outerShellPath). */
  readonly shellPath: string
  /** The inner PowerShell's version, '' when not read. */
  readonly powershell: string
  /** Each CLI asked for and found, by name: its absolute path. */
  readonly clis: ReadonlyMap<string, string>
}

/** Why a Windows probe's answer was not read: a line missing, not hex, or
 *  not in its own form. */
export interface WindowsProbeProblem {
  readonly key: string
  readonly why: 'missing' | 'not-hex' | 'off'
}

const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
const ARCH_RE = /^[A-Za-z0-9_]{1,16}$/
const POWERSHELL_RE = /^[0-9]{1,5}(\.[0-9]{1,9}){1,3}$/
/** The most bytes a host path read here may hold, as machines.ts hostPath. */
const PATH_MAX = 1024
/** The most characters an account name may hold (a domain's included). */
const ACCOUNT_MAX = 256

/** The ssh shell a DefaultShell value names (C1, C4): none set is cmd.exe;
 *  a program is known by its file name, case ignored; Git Bash's bash.exe by
 *  a `Git` folder on its path; the System32 bash.exe and wsl.exe are WSL. */
export function windowsShellOf(path: string, systemRoot: string): WindowsShellReading {
  if (path === '') return { kind: 'shell', shell: 'cmd' }
  if (!hostPathIsAbsolute(path, 'windows')) return { kind: 'unknown', path }
  const names = path.toLowerCase().split('\\')
  const file = names[names.length - 1]
  const folder = names.slice(0, -1).join('\\')
  if (file === 'cmd.exe') return { kind: 'shell', shell: 'cmd' }
  if (file === 'powershell.exe') return { kind: 'shell', shell: 'powershell' }
  if (file === 'pwsh.exe') return { kind: 'shell', shell: 'pwsh' }
  if (file === 'wsl.exe') return { kind: 'wsl', path }
  if (file === 'bash.exe') {
    const system = systemRoot.toLowerCase()
    if (['system32', 'sysnative', 'syswow64'].some((s) => folder === `${system}\\${s}`)) return { kind: 'wsl', path }
    if (names.slice(1, -1).includes('git')) return { kind: 'shell', shell: 'git-bash' }
  }
  return { kind: 'unknown', path }
}

/**
 * The Windows probe's answer (its `key value` lines, ssh-exec.ts
 * readScriptResult), read strictly, for the CLI names it was given (`clis`,
 * the probe's `L` value). A problem when a line is missing, not hex, or not
 * in its own form; a CLI path that is off reads as not found.
 */
export function readWindowsProbe(values: ReadonlyMap<string, string>, clis: string): { ok: true; probe: WindowsProbe } | ({ ok: false } & WindowsProbeProblem) {
  const no = (key: string, why: WindowsProbeProblem['why']): { ok: false } & WindowsProbeProblem => ({ ok: false, key, why })
  if (values.get('os') !== 'Windows') return no('os', values.has('os') ? 'off' : 'missing')
  if (!WINDOWS_PROBE_CLIS_RE.test(clis)) return no('clis', 'off')
  // Every hex line first: one that is not hex refuses the whole answer.
  const hexKeys = ['arch', 'arch-machine', 'account', 'home', 'local', 'systemroot', 'shell', 'powershell', ...clis.split(',').map((c) => `cli-${c}`)]
  const text = new Map<string, string>()
  for (const key of hexKeys) {
    const v = values.get(key)
    if (v === undefined) return no(key, 'missing')
    const t = hexText(v, 4 * PATH_MAX)
    if (t === null) return no(key, 'not-hex')
    text.set(key, t)
  }
  const get = (key: string): string => text.get(key) ?? ''
  const path = (key: string): string | null => {
    const p = get(key)
    return p && !CONTROL.test(p) && Buffer.byteLength(p, 'utf8') <= PATH_MAX && hostPathIsAbsolute(p, 'windows') ? p : null
  }
  const arch = get('arch')
  if (!ARCH_RE.test(arch)) return no('arch', 'off')
  const archMachine = get('arch-machine')
  if (archMachine !== '' && !ARCH_RE.test(archMachine)) return no('arch-machine', 'off')
  const account = get('account')
  if (account === '' || [...account].length > ACCOUNT_MAX || CONTROL.test(account)) return no('account', 'off')
  const home = path('home')
  if (!home) return no('home', 'off')
  const local = path('local')
  if (!local) return no('local', 'off')
  const systemRoot = path('systemroot')
  if (!systemRoot) return no('systemroot', 'off')
  const missingText = values.get('missing')
  if (missingText === undefined) return no('missing', 'missing')
  const missing = missingText === '' ? [] : missingText.split(',')
  if (!missing.every((n) => WINDOWS_REQUIRED_NAMES.includes(n)) || new Set(missing).size !== missing.length) return no('missing', 'off')
  const shellText = get('shell')
  if (CONTROL.test(shellText) || Buffer.byteLength(shellText, 'utf8') > PATH_MAX) return no('shell', 'off')
  const powershell = POWERSHELL_RE.test(get('powershell')) ? get('powershell') : ''
  const found = new Map<string, string>()
  for (const c of clis.split(',')) {
    const p = path(`cli-${c}`)
    const file = p?.slice(p.lastIndexOf('\\') + 1).toLowerCase()
    if (p && (file === `${c}.exe` || file === `${c}.cmd`)) found.set(c, p)
  }
  return {
    ok: true,
    probe: {
      arch, archMachine, account, home, local, systemRoot,
      missing: WINDOWS_REQUIRED_NAMES.filter((n) => missing.includes(n)),
      shell: windowsShellOf(shellText, systemRoot),
      shellPath: shellText,
      powershell,
      clis: found,
    },
  }
}
