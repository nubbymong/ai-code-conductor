// 2.1.3-beta.32, lane L3, plan decisions D25, D26, D27: what
// the user's Windows PowerShell profile changes in the environment.
//
// A local Claude Code tab on Windows ran inside a Windows PowerShell 5.1 host
// for its whole life: the app typed the launch line into it, and PowerShell
// stayed as Claude Code's parent (about 80 MB a tab). A native Claude Code now
// starts directly (providers/claude/direct-launch.ts), with no PowerShell under the tab.
// The one thing that PowerShell gave the session besides the line is what the
// user's profile does to the environment (a PATH entry, a proxy, a base
// address for the CLI). So the app runs Windows PowerShell once, in the
// background, with the profile, has it print the environment it ends with,
// and keeps only what differs from the environment it started it with: the
// profile's difference. Each direct start applies it (withProfileDifference),
// with the app's own variables always winning.
//
//  - No profile file: nothing is run at all, and a start applies nothing.
//  - The read at the app's start is made only where a start would use it
//    (beta.36 lane SNAPD1): main hands startClaudeProfileRead the launch's own
//    rule for the Claude Code its start found (providers/claude/direct-launch.ts
//    profileReadWantedAtStart), asked once the start's look for it is over.
//    For an npm claude.cmd, or with the switch "Start in PowerShell" on, no
//    start uses the reading, and the Windows PowerShell for it would only run
//    beside the tab's own (on a fresh computer the first Windows PowerShell is
//    slow, and each one started with it is slower still). Nothing is then
//    read at start, and a line says so; the first start that asks
//    (profileForLaunch) reads it, as a start with no reading in hand always
//    has. A read held for that answer counts as under way (profileReadPending),
//    so a tab restored at start waits for it as before.
//  - The difference is kept in memory only. No value ever reaches a log or
//    the window: the log says how many variables the profile changes, and
//    why a reading failed, in fixed sentences.
//  - It is read again when a profile file's date or size changes, and in the
//    background after a start that finds it older than ten minutes (D26). A
//    start uses the reading in hand; the new one serves the next start.
//  - A reading that does not come in ten seconds (D27), or any start while
//    none is in hand, goes through PowerShell as before: that PowerShell runs
//    the profile itself, so the session gets the same environment. The
//    reason goes to the log, not to the screen. A caller that can wait waits
//    for the first reading first (profileReadPending, awaitProfileRead), so a
//    tab restored at the app's start is not left on PowerShell for its life.
//
// Windows PowerShell starts by its full path in the system folder
// (login-shell.ts WINDOWS_POWERSHELL, systemTool), with no shell, off the event
// loop, as the CLI probe's profile question does (windows-programs.ts
// findWithPowerShellProfile). Its command uses no cmdlet: only .NET calls and
// the language, so nothing a profile defines can stand in for a step of it.
// Each name and value goes out as Base64 of its UTF-8 bytes, between two
// markers that carry a number made for this run, so no console code page can
// change a character and no profile banner can be mistaken for the block.
import { spawn, execFile, type ChildProcess } from 'child_process'
import { randomBytes } from 'crypto'
import { promises as fsPromises } from 'fs'
import { homedir } from 'os'
import * as path from 'path'
import { logInfo } from './debug-logger'
import { WINDOWS_POWERSHELL } from './login-shell'
import { systemTool, windowsEnvValue, windowsStartCommand, withFullyQualifiedProgramLookup } from './windows-programs'

/** How long Windows PowerShell has to run the profile and print (D27). */
export const PROFILE_READ_TIMEOUT_MS = 10_000
/** A reading older than this is read again, in the background, after a start (D26). */
export const PROFILE_READING_MAX_AGE_MS = 10 * 60_000
/** After a reading failed, the next try waits at least this long, so a
 *  profile that never answers does not cost a PowerShell start per tab. */
export const PROFILE_RETRY_AFTER_FAILURE_MS = 60_000
/** How long the output is still read after PowerShell exited, when something
 *  the profile started holds it open (windows-programs.ts does the same). */
const PROFILE_EXIT_DRAIN_MS = 300
/** About how much of the END of the output is kept: the block is printed last. */
const PROFILE_MAX_OUTPUT = 4 * 1024 * 1024

/** Why a start went through PowerShell, as the log says it (never a value). */
export const PROFILE_NOT_READ_YET = 'the PowerShell profile has not been read yet'
export const PROFILE_READ_TIMED_OUT = 'the PowerShell profile could not be read in 10 seconds'
export const PROFILE_READ_FAILED = 'the PowerShell profile could not be read'
export const POWERSHELL_PATH_UNKNOWN = 'the system folder, which holds Windows PowerShell, is not known'
/** What the log says when the read at the app's start is left for the first start that asks (a fixed sentence: never a path or a value). */
export const PROFILE_NOT_READ_AT_START = '[login-env] the PowerShell profile is not read at start: no start of the Claude Code found here would use it (it is not a native claude.exe, or Start in PowerShell is on); the first start that asks reads it'

/** Names Windows PowerShell has for itself at its start, whatever the
 *  profile does: its module path, and the processor architecture Windows
 *  gives the process (on an Arm computer it differs from an emulated app's,
 *  fact F8). Never part of the profile's difference. */
const POWERSHELL_OWN_NAMES: ReadonlySet<string> = new Set(['PSMODULEPATH', 'PROCESSOR_ARCHITECTURE'])

/** Names a direct start never takes from the profile, whatever the launch did
 *  with them: Claude Code's own folder (an account's start removes it, and a
 *  removal is only seen when this process had one, so a profile adding it
 *  anew is refused here), and the program lookup rule the launch sets. Every
 *  CCC_ name is the app's too, and so is any name the launch set or removed:
 *  an account's home among them (withProfileHome sets it), so it is not
 *  named here (appOwnsName). */
const APP_OWNED_NAMES: ReadonlySet<string> = new Set(['CLAUDE_CONFIG_DIR', 'NODEFAULTCURRENTDIRECTORYINEXEPATH'])

/** One variable the profile changed: set to `value`, or removed (null). */
export interface ProfileChange {
  /** The name in upper case (Windows names are case-insensitive). */
  upper: string
  /** The name as the profile's PowerShell spelled it. */
  name: string
  value: string | null
}

/** A reading of the profile: what it changes, and what it was read against. */
export interface ProfileReading {
  changes: readonly ProfileChange[]
  /** PATH as PowerShell was started with it: a profile that put folders in
   *  front of it or after it has those put around the start's own PATH. */
  startedPath: string
  /** The profile files' dates and sizes when it was read. */
  fingerprint: string
  /** When it was read (deps.now). */
  at: number
}

/** What a start may use now: a reading (null with no profile file), or why not. */
export type ProfileForLaunch = { ok: true; reading: ProfileReading | null } | { ok: false; why: string }

// ---------------------------------------------------------------------------
// The command, and reading its output
// ---------------------------------------------------------------------------

const markers = (nonce: string): { begin: string; end: string } => ({ begin: `__CCC_ENV_BEGIN_${nonce}__`, end: `__CCC_ENV_END_${nonce}__` })

/** A number for one reading: hex, so it sits in the command as written. */
export function newProfileNonce(): string {
  return randomBytes(16).toString('hex')
}

/**
 * The fixed command Windows PowerShell runs after the user's profile: every
 * variable of its own environment, as `<name> <value>;`, each Base64 of its
 * UTF-8 bytes, between the two markers. No cmdlet (a .NET call or the
 * language for every step), no double quote (Windows PowerShell's command
 * line would split it), and modules load only for a command named with its
 * module, so no look through the module path is made. THROWS for a nonce
 * that is not plain hex.
 */
export function profileCaptureCommand(nonce: string): string {
  if (!/^[0-9a-f]{8,64}$/.test(nonce)) throw new Error('profileCaptureCommand: the nonce is not plain hex')
  const { begin, end } = markers(nonce)
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "$PSModuleAutoLoadingPreference = 'ModuleQualified'",
    '$cccUtf8 = [Text.Encoding]::UTF8',
    '$cccOut = [Text.StringBuilder]::new()',
    'foreach ($cccE in [Environment]::GetEnvironmentVariables([EnvironmentVariableTarget]::Process).GetEnumerator()) { [void]$cccOut.Append([Convert]::ToBase64String($cccUtf8.GetBytes([string]$cccE.Key))); [void]$cccOut.Append(\' \'); [void]$cccOut.Append([Convert]::ToBase64String($cccUtf8.GetBytes([string]$cccE.Value))); [void]$cccOut.Append(\';\') }',
    `[Console]::Out.Write('${begin}' + $cccOut.ToString() + '${end}')`,
    '[Console]::Out.Flush()',
  ].join('; ')
}

/** Base64 that decodes to whole UTF-8 and encodes back to the same text, or null. */
function strictBase64Utf8(text: string): string | null {
  if (text === '') return ''
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null
  const decoded = Buffer.from(text, 'base64').toString('utf8')
  return Buffer.from(decoded, 'utf8').toString('base64') === text ? decoded : null
}

/**
 * The environment in the command's output: the block between the LAST opening
 * marker with this nonce and the first closing marker after it (a profile may
 * print before it, or after it). Keyed by the name in upper case; the first of
 * two spellings of one name is kept. Null when there is no such block, or when
 * any entry in it is not two strict Base64 words, a name that is empty, holds
 * `=` past its first character (`=C:`, a drive's folder, is Windows' own) or
 * NUL, or a value that holds NUL: a reading that cannot be read whole is not
 * used at all.
 */
export function parseProfileEnvironment(out: string, nonce: string): Map<string, { name: string; value: string }> | null {
  const { begin, end } = markers(nonce)
  const open = out.lastIndexOf(begin)
  if (open < 0) return null
  const start = open + begin.length
  const close = out.indexOf(end, start)
  if (close < 0) return null
  const found = new Map<string, { name: string; value: string }>()
  for (const entry of out.slice(start, close).split(';')) {
    if (entry === '') continue
    const parts = entry.split(' ')
    if (parts.length !== 2) return null
    const name = strictBase64Utf8(parts[0])
    const value = strictBase64Utf8(parts[1])
    if (name === null || value === null) return null
    if (name === '' || name.indexOf('=', 1) >= 0 || name.includes('\0') || value.includes('\0')) return null
    const upper = name.toUpperCase()
    if (!found.has(upper)) found.set(upper, { name, value })
  }
  return found
}

/** Every variable of `env` by its name in upper case (the first spelling kept). */
function byUpperName(env: Readonly<Record<string, string | undefined>>): Map<string, { name: string; value: string }> {
  const out = new Map<string, { name: string; value: string }>()
  for (const [name, value] of Object.entries(env)) {
    if (typeof value !== 'string') continue
    const upper = name.toUpperCase()
    if (!out.has(upper)) out.set(upper, { name, value })
  }
  return out
}

/**
 * What the profile changed: each variable whose value after it differs from
 * the one PowerShell was started with (`before`), or that it added, and each
 * it removed. Names starting with `=` (a drive's folder) and the ones Windows
 * PowerShell sets for itself are left out.
 */
export function profileChanges(before: Readonly<Record<string, string | undefined>>, after: ReadonlyMap<string, { name: string; value: string }>): ProfileChange[] {
  const was = byUpperName(before)
  const changes: ProfileChange[] = []
  const skip = (upper: string): boolean => upper.startsWith('=') || POWERSHELL_OWN_NAMES.has(upper)
  for (const [upper, now] of after) {
    if (skip(upper)) continue
    const old = was.get(upper)
    if (!old || old.value !== now.value) changes.push({ upper, name: now.name, value: now.value })
  }
  for (const [upper, old] of was) {
    if (skip(upper) || after.has(upper)) continue
    changes.push({ upper, name: old.name, value: null })
  }
  return changes
}

/**
 * Whether variable `upper` is the app's for this start, so the profile's
 * value is not applied: every CCC_ name, Claude Code's own folder and the
 * lookup rule (APP_OWNED_NAMES), and any variable the launch set to another
 * value than `source` gives it, or removed (an account's home and its realm
 * names, which the account's start sets). A name the app left as this process
 * has it is the user's, and the profile's value applies, as through
 * PowerShell. PATH is never asked here (withProfileDifference treats it on
 * its own).
 */
function appOwnsName(upper: string, launch: Map<string, { value: string }>, source: Map<string, { value: string }>): boolean {
  if (upper.startsWith('CCC_') || APP_OWNED_NAMES.has(upper)) return true
  return launch.get(upper)?.value !== source.get(upper)?.value
}

/** Where `inner` (a PATH value) sits in `outer` as whole folders: at the
 *  start or after a `;`, and ending at the end or before a `;`. The first such
 *  place, or -1 (and -1 for an empty `inner`). */
function wholeFoldersAt(outer: string, inner: string): number {
  if (inner === '') return -1
  for (let at = outer.indexOf(inner); at >= 0; at = outer.indexOf(inner, at + 1)) {
    const end = at + inner.length
    if ((at === 0 || outer[at - 1] === ';') && (end === outer.length || outer[end] === ';')) return at
  }
  return -1
}

/**
 * The environment a direct start gets: `launch` (the one the app built for
 * this start from `source`, normally this process's) with the profile's
 * difference applied, the app's own variables winning (appOwnsName). A
 * profile that put folders in front of PATH or after it has them put around
 * the start's own PATH; one that wrote PATH anew has its PATH. Then the
 * program lookup rule is applied again (withFullyQualifiedProgramLookup), so
 * PATH keeps only fully qualified folders and the current folder stays out
 * of program lookup, whatever the profile did. Each name in one spelling.
 * With no reading, `launch` with the lookup rule applied. `leftOut`: names the
 * profile is never taken from, set or removed, in any spelling (a session on an
 * added account leaves out what its assistant says decides who signs in). Neither
 * argument is changed.
 */
export function withProfileDifference(launch: Readonly<Record<string, string>>, source: Readonly<Record<string, string | undefined>>, reading: ProfileReading | null, leftOut: readonly string[] = []): Record<string, string> {
  const out: Record<string, string> = { ...launch }
  const dropName = (upper: string): void => {
    for (const k of Object.keys(out)) if (k.toUpperCase() === upper) delete out[k]
  }
  if (reading) {
    const launchByName = byUpperName(launch)
    const sourceByName = byUpperName(source)
    const skipped = new Set(leftOut.map((n) => n.toUpperCase()))
    for (const change of reading.changes) {
      if (change.upper === 'PATH' || skipped.has(change.upper) || appOwnsName(change.upper, launchByName, sourceByName)) continue
      dropName(change.upper)
      if (change.value !== null) out[change.name] = change.value
    }
    const pathChange = reading.changes.find((c) => c.upper === 'PATH')
    if (pathChange) {
      const own = windowsEnvValue(out, 'PATH') ?? ''
      const key = Object.keys(out).find((k) => k.toUpperCase() === 'PATH') ?? pathChange.name
      const at = pathChange.value === null ? -1 : wholeFoldersAt(pathChange.value, reading.startedPath)
      const next = pathChange.value === null ? null
        : at >= 0 ? `${pathChange.value.slice(0, at)}${own}${pathChange.value.slice(at + reading.startedPath.length)}`
        : pathChange.value
      dropName('PATH')
      if (next !== null) out[key] = next
    }
  }
  return withFullyQualifiedProgramLookup(out) as Record<string, string>
}

// ---------------------------------------------------------------------------
// Running Windows PowerShell with the profile
// ---------------------------------------------------------------------------

/** What one run of the command gave. */
export type ProfileCapture =
  | { ok: true; after: Map<string, { name: string; value: string }>; startedWith: Record<string, string> }
  | { ok: false; why: string }

/** Stop a run that did not answer in time: `taskkill /T` by its full path,
 *  while PowerShell is still alive and the root of what its profile started.
 *  Best-effort, never throws. */
function stopCapture(child: ChildProcess | undefined, env: NodeJS.ProcessEnv): void {
  if (!child) return
  const kill = (): void => { try { child.kill() } catch { /* best-effort */ } }
  try {
    if (child.exitCode == null && child.signalCode == null) {
      let taskkill: string | null = null
      try { taskkill = systemTool('taskkill.exe', env) } catch { taskkill = null }
      if (taskkill && child.pid) execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5_000, cwd: path.win32.dirname(taskkill) }, () => kill())
      else kill()
    }
    child.stdout?.destroy()
  } catch { /* best-effort */ }
}

/**
 * Windows PowerShell, by its full path in the system folder, WITH the user's
 * profile, `-NonInteractive`, running profileCaptureCommand, in the home
 * folder (the system's PowerShell folder when home is not a drive folder), no
 * shell, off the event loop. `env` is what it starts with, the program lookup
 * rule applied (windowsStartCommand); that environment is returned beside the
 * reading as `startedWith`. No answer within `timeoutMs`: PROFILE_READ_TIMED_OUT,
 * and PowerShell, with what its profile started, is stopped. A start that
 * failed or an output with no whole block: PROFILE_READ_FAILED. Windows only.
 */
export function captureProfileEnvironment(env: NodeJS.ProcessEnv = process.env, timeoutMs = PROFILE_READ_TIMEOUT_MS, nonce = newProfileNonce()): Promise<ProfileCapture> {
  const failed: ProfileCapture = { ok: false, why: PROFILE_READ_FAILED }
  let powershell: string
  let start: { file: string; args: string[]; env: Record<string, string | undefined> }
  try {
    powershell = systemTool(WINDOWS_POWERSHELL, env)
    const how = windowsStartCommand(powershell, ['-NoLogo', '-NonInteractive', '-Command', profileCaptureCommand(nonce)], { ...env })
    if ('refused' in how) return Promise.resolve(failed)
    start = how
  } catch {
    return Promise.resolve(failed)
  }
  const home = homedir()
  const cwd = /^[A-Za-z]:[\\/]/.test(home) ? home : path.win32.dirname(powershell)
  const startedWith: Record<string, string> = {}
  for (const [k, v] of Object.entries(start.env)) if (typeof v === 'string') startedWith[k] = v
  return new Promise<ProfileCapture>((resolve) => {
    let settled = false
    let reading = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let drain: ReturnType<typeof setTimeout> | undefined
    let child: ChildProcess | undefined
    const chunks: Buffer[] = []
    let size = 0
    const finish = (answer: ProfileCapture): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (drain) clearTimeout(drain)
      resolve(answer)
    }
    const read = (): void => {
      if (settled || reading) return
      reading = true
      try { child?.stdout?.destroy() } catch { /* best-effort */ }
      const after = parseProfileEnvironment(Buffer.concat(chunks).toString('utf8'), nonce)
      finish(after ? { ok: true, after, startedWith } : failed)
    }
    try {
      child = spawn(start.file, start.args, { cwd, env: start.env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      child.stdout?.on('data', (d: Buffer) => {
        chunks.push(d)
        size += d.length
        while (chunks.length > 1 && size - chunks[0].length >= PROFILE_MAX_OUTPUT) size -= (chunks.shift() as Buffer).length
      })
      child.on('error', () => finish(failed))
      child.on('exit', () => {
        if (settled || drain) return
        drain = setTimeout(read, PROFILE_EXIT_DRAIN_MS)
        drain.unref?.()
      })
      child.on('close', () => read())
    } catch {
      finish(failed)
      return
    }
    timer = setTimeout(() => {
      if (settled) return
      finish({ ok: false, why: PROFILE_READ_TIMED_OUT })
      stopCapture(child, env)
    }, timeoutMs)
    timer.unref?.()
  })
}

// ---------------------------------------------------------------------------
// The profile files, and when to read
// ---------------------------------------------------------------------------

/** The four profile files Windows PowerShell's console host runs, in its
 *  order: the system's two (in its own folder, `$PSHOME`) and the user's two
 *  (in the Documents folder, which may be redirected; null when it is not
 *  known, and then only the system's two). */
export function powerShellProfileFiles(powershell: string, documents: string | null): string[] {
  const own = path.win32.dirname(powershell)
  const files = [path.win32.join(own, 'profile.ps1'), path.win32.join(own, 'Microsoft.PowerShell_profile.ps1')]
  if (documents) files.push(path.win32.join(documents, 'WindowsPowerShell', 'profile.ps1'), path.win32.join(documents, 'WindowsPowerShell', 'Microsoft.PowerShell_profile.ps1'))
  return files
}

/** One profile file as a fingerprint reads it: missing, there with its size
 *  and date, or not known (a look that failed other than by its absence). */
export type ProfileFileLook = { kind: 'missing' } | { kind: 'file'; size: number; mtimeMs: number } | { kind: 'unknown' }

async function lookAtFile(file: string): Promise<ProfileFileLook> {
  try {
    const s = await fsPromises.stat(file)
    return s.isFile() ? { kind: 'file', size: s.size, mtimeMs: s.mtimeMs } : { kind: 'missing' }
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code
    return code === 'ENOENT' || code === 'ENOTDIR' ? { kind: 'missing' } : { kind: 'unknown' }
  }
}

/** What this module is handed (startClaudeProfileRead), and its test seam. */
export interface LoginEnvDeps {
  platform: NodeJS.Platform
  /** The environment PowerShell starts with: this process's. */
  env: () => NodeJS.ProcessEnv
  /** The Documents folder (Electron's own answer), or null when not known. */
  documents: () => string | null
  /** Whether a reading may run now (Claude Code switched on). */
  allowed: () => boolean
  look: (file: string) => Promise<ProfileFileLook>
  capture: (env: NodeJS.ProcessEnv) => Promise<ProfileCapture>
  now: () => number
  log: (line: string) => void
}

type ProfileState =
  | { kind: 'unknown' }
  | { kind: 'no-profile'; fingerprint: string }
  | { kind: 'read'; reading: ProfileReading }
  | { kind: 'failed'; why: string; fingerprint: string | null; at: number }

let deps: LoginEnvDeps | null = null
let state: ProfileState = { kind: 'unknown' }
let running: Promise<void> | null = null
/** A start has asked for the reading (profileForLaunch) since the app's start
 *  read began: a read the start-up rule held back then goes ahead. */
let startAsked = false

/** Whether the read at the app's start is wanted: asked once, after the
 *  start's look for Claude Code. True (or anything it cannot answer) reads,
 *  false leaves the read for the first start that asks. */
export type ProfileReadWantedAtStart = () => boolean | Promise<boolean>

/** The profile files' fingerprint now, and whether the profile must be read:
 *  a file there, one whose look failed, or no Documents folder to look in.
 *  Null when Windows PowerShell's own path is not known. */
async function fingerprintNow(d: LoginEnvDeps): Promise<{ fingerprint: string; anyFile: boolean } | null> {
  let powershell: string
  try { powershell = systemTool(WINDOWS_POWERSHELL, d.env()) } catch { return null }
  // No Documents folder from Electron (it gives none when the folder is not
  // there, or its answer is not a full path): the user's two files cannot be
  // looked at, and only PowerShell knows which profile it runs then, so the
  // profile is read rather than every start going through PowerShell.
  const given = d.documents()
  const documents = given && /^(?:[A-Za-z]:[\\/]|\\\\[^\\?.])/.test(given) ? given : null
  const files = powerShellProfileFiles(powershell, documents)
  const looks = await Promise.all(files.map((f) => d.look(f)))
  return {
    fingerprint: [documents === null ? 'no-documents' : 'documents', ...looks.map((l) => (l.kind === 'file' ? `${l.size}:${l.mtimeMs}` : l.kind))].join('|'),
    anyFile: documents === null || looks.some((l) => l.kind !== 'missing'),
  }
}

/** The fingerprint the state was taken at, or null. */
function stateFingerprint(s: ProfileState): string | null {
  if (s.kind === 'no-profile') return s.fingerprint
  if (s.kind === 'read') return s.reading.fingerprint
  if (s.kind === 'failed') return s.fingerprint
  return null
}

/**
 * Look at the profile files, and read the profile when it needs it: none
 * read yet, a file's date or size changed, the reading is older than ten
 * minutes (`force`), or a failure is a minute old. One at a time; a call
 * while one runs gets that one. Never rejects.
 */
function refresh(force = false, wantedAtStart: ProfileReadWantedAtStart | null = null): Promise<void> {
  const d = deps
  if (!d || d.platform !== 'win32' || !d.allowed()) return Promise.resolve()
  if (running) return running
  const run = (async (): Promise<void> => {
    // The read at the app's start (only): is any start going to use it? The
    // wait is part of the run, so the read counts as under way meanwhile.
    if (wantedAtStart !== null) {
      let wanted = true
      try { wanted = (await wantedAtStart()) !== false } catch { /* not known: read, as before the rule */ }
      if (!wanted && !startAsked) {
        d.log(PROFILE_NOT_READ_AT_START)
        return
      }
    }
    const look = await fingerprintNow(d)
    if (look === null) {
      if (state.kind !== 'failed' || state.why !== POWERSHELL_PATH_UNKNOWN) d.log(`[login-env] ${POWERSHELL_PATH_UNKNOWN}; a Claude Code tab starts through PowerShell until it is`)
      state = { kind: 'failed', why: POWERSHELL_PATH_UNKNOWN, fingerprint: null, at: d.now() }
      return
    }
    if (!look.anyFile) {
      if (state.kind !== 'no-profile') d.log('[login-env] no PowerShell profile file: a Claude Code tab starts with no profile difference')
      state = { kind: 'no-profile', fingerprint: look.fingerprint }
      return
    }
    const same = stateFingerprint(state) === look.fingerprint
    if (same && state.kind === 'read' && !force) return
    if (same && state.kind === 'failed' && d.now() - state.at < PROFILE_RETRY_AFTER_FAILURE_MS) return
    const captured = await d.capture(d.env())
    if (!captured.ok) {
      state = { kind: 'failed', why: captured.why, fingerprint: look.fingerprint, at: d.now() }
      d.log(`[login-env] ${captured.why}; a Claude Code tab starts through PowerShell until it is`)
      return
    }
    const changes = profileChanges(captured.startedWith, captured.after)
    state = { kind: 'read', reading: { changes, startedPath: windowsEnvValue(captured.startedWith, 'PATH') ?? '', fingerprint: look.fingerprint, at: d.now() } }
    // Fact F7: the count only, never a name or a value.
    d.log(`[login-env] the PowerShell profile changes ${changes.length} variable${changes.length === 1 ? '' : 's'}`)
  })().catch(() => { /* a look that threw keeps the state it had */ }).finally(() => {
    if (running === run) running = null
  })
  running = run
  return run
}

/**
 * For a local Claude Code start on Windows, which cannot wait: the reading in
 * hand (null with no profile file), or why there is none, and so why this
 * start goes through PowerShell. Then, in the background, the files are
 * looked at again, and the profile is read again when a file changed, when
 * the reading is older than ten minutes, or when there is none (a failure
 * waits a minute first): the next start uses that.
 */
export function profileForLaunch(): ProfileForLaunch {
  startAsked = true
  const d = deps
  const s = state
  const old = s.kind === 'read' && d !== null && d.now() - s.reading.at > PROFILE_READING_MAX_AGE_MS
  void refresh(old)
  if (s.kind === 'read') return { ok: true, reading: s.reading }
  if (s.kind === 'no-profile') return { ok: true, reading: null }
  if (s.kind === 'failed') return { ok: false, why: s.why }
  return { ok: false, why: PROFILE_NOT_READ_YET }
}

/** The longest a caller waits for the first reading (awaitProfileRead): the
 *  reading's own bound (PROFILE_READ_TIMEOUT_MS) and the files' look before it.
 *  Past it the start goes through PowerShell, as D27 says of a reading that
 *  cannot be made in ten seconds. */
export const PROFILE_FIRST_READ_WAIT_MS = PROFILE_READ_TIMEOUT_MS + 2_000

/**
 * Whether the FIRST reading is under way: nothing is known yet (no reading, no
 * answer that there is no profile file, no failure) and one runs. A start
 * asked for now would go through PowerShell for the tab's whole life
 * (PROFILE_NOT_READ_YET), where a start that waits for this reading, at most
 * PROFILE_FIRST_READ_WAIT_MS, starts directly: a tab restored at the app's
 * start asks within a second or two of it. A reading again in the background
 * (a changed file, a reading older than ten minutes) is not this: a start
 * uses the reading in hand meanwhile. False off Windows, with nothing set up,
 * and while Claude Code is switched off (nothing runs then).
 */
export function profileReadPending(): boolean {
  return deps !== null && deps.platform === 'win32' && state.kind === 'unknown' && running !== null
}

/**
 * Resolves when the first reading has ended (profileReadPending is false), or
 * after `waitMs`, whichever comes first; at once when none is under way. Never
 * rejects. What it waits for is the answer a start reads (profileForLaunch).
 */
export function awaitProfileRead(waitMs: number = PROFILE_FIRST_READ_WAIT_MS): Promise<void> {
  const reading = running
  if (!profileReadPending() || reading === null) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => resolve(), waitMs)
    ;(timer as { unref?: () => void }).unref?.()
    void reading.then(() => { clearTimeout(timer); resolve() })
  })
}

/** Main, once at start (src/main/index.ts): on Windows, look at the profile
 *  files and read the profile in the background, once `wantedAtStart` says a
 *  start would use it (none handed: at once). Elsewhere nothing. */
export function startClaudeProfileRead(documents: () => string, allowed: () => boolean, wantedAtStart?: ProfileReadWantedAtStart): void {
  if (process.platform !== 'win32') return
  deps = {
    platform: process.platform,
    env: () => process.env,
    documents: () => { try { return documents() || null } catch { return null } },
    allowed: () => { try { return allowed() } catch { return false } },
    look: lookAtFile,
    capture: (env) => captureProfileEnvironment(env),
    now: () => Date.now(),
    log: logInfo,
  }
  beginStartUpRead(wantedAtStart)
}

/** The read at the app's start, with this module's world as it is. */
function beginStartUpRead(wantedAtStart?: ProfileReadWantedAtStart): void {
  startAsked = false
  void refresh(false, wantedAtStart ?? null)
}

/** Test seam: the read at the app's start (startClaudeProfileRead's), in the world _configureLoginEnvForTest set. */
export function _beginStartUpReadForTest(wantedAtStart?: ProfileReadWantedAtStart): void {
  beginStartUpRead(wantedAtStart)
}

/** Test seam: this module with `d` as its world, and nothing read yet. */
export function _configureLoginEnvForTest(d: Partial<LoginEnvDeps> | null): void {
  state = { kind: 'unknown' }
  running = null
  startAsked = false
  deps = d === null ? null : {
    platform: 'win32', env: () => ({}), documents: () => 'C:\\Users\\someone\\Documents', allowed: () => true,
    look: async () => ({ kind: 'missing' }), capture: async () => ({ ok: false, why: PROFILE_READ_FAILED }), now: () => Date.now(), log: () => {},
    ...d,
  }
}

/** Test seam: wait for the reading in flight, if any. */
export function _profileReadSettledForTest(): Promise<void> {
  return running ?? Promise.resolve()
}

/** Test seam: a start's answer from this reading (null: no profile file). */
export function _setProfileReadingForTest(reading: ProfileReading | null | { failed: string }): void {
  state = reading === null ? { kind: 'no-profile', fingerprint: 'missing|missing|missing|missing' }
    : 'failed' in reading ? { kind: 'failed', why: reading.failed, fingerprint: null, at: 0 }
    : { kind: 'read', reading }
}
