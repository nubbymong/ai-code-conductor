// The environment every Codex setup, sign-in, status and logout subprocess
// runs under (WP2, plan A6; owner decision D3; design 9.2). This allowlist IS
// the security boundary: nothing reaches the child unless it is named here,
// so a credential, endpoint or code-injection variable the app has never
// heard of is excluded by construction rather than by a denylist.
//
// Kept: what the OS, the npm launcher and the CLI need to start and reach
// the network (search path, system and profile directories, temp, locale,
// the user's own proxy and CA settings, and on Linux the desktop session
// for the browser and the keyring). Never kept: every OPENAI_*/CODEX_*
// variable (credentials, endpoints, state roots), NODE_OPTIONS (code
// injection into the npm launcher), RUST_LOG (verbose logs can print
// secrets), BROWSER (an arbitrary command), and everything else.
//
// Always SET, whatever the parent had: CODEX_HOME (the realm, last) and, on
// Windows, NoDefaultCurrentDirectoryInExePath=1, so the bare `node` npm's
// codex.cmd runs is resolved from PATH (the same setting claude-cli-version.ts
// gives the Claude shim). The runner must also start the shim from its own
// folder.
//
// Windows variable names are case-insensitive, so there matching and
// de-duplication are case-insensitive and the first spelling seen is kept;
// POSIX names are case-sensitive and matched exactly. The result has no
// prototype: Node's spawn walks inherited keys, so a polluted
// Object.prototype must have nothing to contribute.

import { windowsPathFolderIsFullyQualified } from '../windows-path-names'

const ALLOWED: ReadonlySet<string> = new Set([
  // search path and executable resolution
  'PATH', 'PATHEXT',
  // Windows system and profile directories the CLI and npm launcher read
  'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)',
  'COMMONPROGRAMFILES', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME',
  // POSIX identity and home
  'HOME', 'USER', 'LOGNAME',
  // temp and locale
  'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'LC_MESSAGES', 'TZ',
  // the user's own network configuration (POSIX tools mostly read the
  // lower-case spelling, and names are case-sensitive there)
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
  'http_proxy', 'https_proxy', 'no_proxy', 'all_proxy',
  // Linux desktop session: opening the sign-in page and the secret service keyring
  'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XDG_CURRENT_DESKTOP', 'DBUS_SESSION_BUS_ADDRESS',
])

/** Only plain variable names: no Unicode case-folding tricks (a long s or a
 *  dotless i upper-cases onto an ASCII name). */
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_()]*$/

/** Values with a meaning beyond "a string": a D-Bus address can name a
 *  transport that RUNS a program (unixexec:, autolaunch:) or a remote bus
 *  (tcp:), and the runtime directory must be an absolute path. */
function valueAllowed(key: string, value: string): boolean {
  if (key === 'DBUS_SESSION_BUS_ADDRESS') return value.split(';').every((a) => /^unix:(path|abstract)=[^,;]+(,[a-z]+=[^,;]*)*$/.test(a))
  if (key === 'XDG_RUNTIME_DIR') return value.startsWith('/')
  return true
}

/** Only absolute PATH entries: a relative or empty entry names a folder
 *  relative to wherever the process runs. Windows entries are fully
 *  qualified folders, a drive or a share (never a device path), read as the
 *  PATH walks read them -- trimmed, and without the quotes around a quoted
 *  one -- and kept in that form (windowsPathFolderIsFullyQualified, one rule
 *  for every Windows PATH filter: a Codex session's own environment,
 *  process-env.ts, uses this one). POSIX entries start with `/`. Null when
 *  none is left. */
export function absolutePathValue(value: string, win: boolean): string | null {
  if (!win) {
    const kept = value.split(':').filter((p) => p.startsWith('/'))
    return kept.length ? kept.join(':') : null
  }
  const kept: string[] = []
  for (const raw of value.split(';')) {
    let dir = raw.trim()
    if (dir.length >= 2 && dir.startsWith('"') && dir.endsWith('"')) dir = dir.slice(1, -1).trim()
    if (windowsPathFolderIsFullyQualified(dir)) kept.push(dir)
  }
  return kept.length ? kept.join(';') : null
}

/** A clean environment for one Codex CLI operation in one realm. */
export function codexCliEnv(
  inherited: Readonly<Record<string, string | undefined>>,
  codexHome: string,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  if (typeof codexHome !== 'string' || !codexHome) throw new Error('a Codex CLI operation needs its realm home')
  const win = platform === 'win32'
  const out: Record<string, string> = Object.create(null) as Record<string, string>
  const seen = new Set<string>()
  for (const name of Object.keys(inherited)) {
    const value = inherited[name]
    if (typeof value !== 'string' || !NAME_RE.test(name)) continue
    const key = win ? name.toUpperCase() : name
    if (!ALLOWED.has(key) || seen.has(key) || !valueAllowed(key, value)) continue
    seen.add(key)
    if (key === 'PATH') {
      const abs = absolutePathValue(value, win)
      if (abs !== null) out[name] = abs
      continue
    }
    out[name] = value
  }
  if (win) out.NoDefaultCurrentDirectoryInExePath = '1'
  out.CODEX_HOME = codexHome
  return out
}

/** The allowlist, for diagnostics and tests. */
export function codexCliEnvAllowlist(): readonly string[] {
  return [...ALLOWED]
}

// ---------------------------------------------------------------------------
// The sign-in guard (owner, 12 Dec 2026): `codex login` in a private window.
//
// The browser sign-in on this computer (`codex login`, the login-browser
// operation) opens the browser itself. Where the CLI is proven to run
// BROWSER as a program with one argument and the sign-in link appended
// (CI's codex-conformance job, tests/integration/codex-real-cli-
// conformance.test.ts, check 9, asserts this table on every system it
// runs), that operation alone gets the APP'S OWN BROWSER: the default
// browser's own program and its private-window switch
// (account-web/private-window.ts privateWindowCommand). The inherited
// BROWSER is still never kept (above): only this fixed value, built by the
// app from a program the default https handler already names and a switch
// from a fixed list, is added, and only for that one operation. Elsewhere
// the CLI opens the normal window, and the identity check at the end of the
// sign-in is the guard.

/** The systems where `codex login` was proven to run BROWSER as a program
 *  with one argument, the link appended. */
export const CODEX_LOGIN_BROWSER_PROVEN: Readonly<Partial<Record<NodeJS.Platform, true>>> = Object.freeze({ linux: true })

/** The private-window switches the app's own BROWSER may carry. */
const LOGIN_BROWSER_SWITCHES: ReadonlySet<string> = new Set(['--incognito', '--inprivate', '-private-window'])

/** A program path the CLI's BROWSER reading keeps whole: absolute, and no
 *  space (it splits on white space), colon (it splits a list on it) or
 *  percent sign (it expands %s, %c and %%). */
const LOGIN_BROWSER_PROGRAM_RE = /^\/[A-Za-z0-9._+\/-]+$/

/**
 * The app's own BROWSER for the browser sign-in, or null: on a proven
 * system, for a program and switch of the shape above. Never anything the
 * environment brought.
 */
export function codexLoginBrowserValue(command: { program: string; flag: string } | null | undefined, platform: NodeJS.Platform = process.platform): string | null {
  if (CODEX_LOGIN_BROWSER_PROVEN[platform] !== true || !command) return null
  const { program, flag } = command
  if (typeof program !== 'string' || typeof flag !== 'string') return null
  if (!LOGIN_BROWSER_PROGRAM_RE.test(program) || program.includes('..') || !LOGIN_BROWSER_SWITCHES.has(flag)) return null
  return `${program} ${flag}`
}

/** The environment of the browser sign-in: the allowlisted one, plus the
 *  app's own BROWSER where codexLoginBrowserValue gives one. A new object;
 *  the one given is left as it is. */
export function codexLoginBrowserEnv(env: Readonly<Record<string, string>>, command: { program: string; flag: string } | null | undefined, platform: NodeJS.Platform = process.platform): Record<string, string> {
  const out: Record<string, string> = Object.create(null) as Record<string, string>
  for (const k of Object.keys(env)) if (k !== 'BROWSER' && k !== 'CODEX_HOME') out[k] = env[k]
  const value = codexLoginBrowserValue(command, platform)
  if (value !== null) out.BROWSER = value
  // The realm stays last, as codexCliEnv sets it.
  if (typeof env.CODEX_HOME === 'string') out.CODEX_HOME = env.CODEX_HOME
  return out
}
