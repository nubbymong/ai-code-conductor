// Finding and proving the Codex CLI (WP2, plan A8; design 5.6, 8.4). The
// executable is resolved the way sessions resolve it, canonicalised, and its
// version proven by running it -- under the allowlisted environment the setup
// and sign-in operations use, with the PATH the resolving login shell had --
// and classified against the tested range. Its identity (canonical path,
// device and inode, size, and modification and change times) is recorded, and
// re-read after the run, so a later sign-in or launch can refuse an executable
// that was replaced or is now shadowed on PATH (design 8.4: "reject PATH
// shadowing, canonical-path drift or a changed executable identity until the
// user re-runs setup").
//
// A busy computer can take far longer than usual to answer `--version` (2.1.3-beta.45).
// Where the very same file has answered before, that answer stands when the new
// read runs out of its time; where it has not, the read is given longer, at
// every check while no answer is kept, so a person who presses again on a busy
// computer is let in rather than refused sooner. A file that has changed, and an
// answer with an error of its own, are read as ever. The kept answer is the
// file's that was run: a Windows launcher (codex.cmd) an update leaves as it
// was, over a program it did update, could be answered with the old version
// while reads run out of time (verifyCodexExecutable proves no more than the
// same file).
//
// `codex --version` is NOT side-effect free: the CLI prepares its home (loads
// CODEX_HOME/.env, creates helper directories) before it parses arguments. So
// it runs against a fresh, empty, throwaway home -- never the user's own
// ~/.codex, which a first-time user may not even have yet.
//
// Every side effect is a port, so the logic is tested without a filesystem or
// a process; the real ports live in index.ts's package factory.
import path from 'node:path'
import type { DiscoveryResult } from '../core'
import type { Compatibility } from '../../../shared/providers'
import { parseCodexVersion, classifyCodexVersion, CODEX_MXC_MIN_VERSION, codexVersionAtLeast } from './cli-contract'
import type { CodexElevatedState, CodexMxcReading, CodexWindowsSandboxFacts } from './session-flags'
import { codexCommandLine, codexShellEnv } from './cli-runner'
import type { CodexCommand, CodexRunResult } from './cli-runner'
import { codexCliEnv } from './cli-env'
import { windowsPathHasTrailingDotOrSpace } from '../windows-path-names'
import { readTomlStatements, singleLineString } from '../../toml-statements'

export interface CodexExecutableIdentity {
  /** Canonical absolute path. */
  path: string
  size: number
  /** Whole milliseconds (NTFS reports fractions; a stored value must compare equal). */
  mtimeMs: number
  ctimeMs: number
  /** Device and file id as decimal strings: NTFS file ids exceed 2^53. */
  dev: string
  ino: string
}

export interface CodexFileStat { size: number; mtimeMs: number; ctimeMs: number; dev: string; ino: string; isFile: boolean }

export interface CodexDiscoveryDeps {
  /** The executable a session would run (PATH / login-shell resolution). */
  resolve(): string | null
  /** The same lookup made off the main thread. The check (discoverCodex, at
   *  start-up and at each later check) and the pre-use check
   *  (verifyCodexExecutable, before a sign-in, a launch, a usage read or a
   *  model list read) both ask this one when it is given and wait for it,
   *  so a PATH folder that does not answer, or a slow login shell, does not
   *  hold the main process. Absent: `resolve` is asked. */
  lookUp?(): Promise<string | null>
  /** Canonical path; throws when it does not exist. */
  realpath(p: string): string
  /** Throws when it cannot be read. */
  stat(p: string): CodexFileStat
  /** `timeoutMs`: how long this read is given (CODEX_VERSION_READ_MS or the longer first one). */
  run(cmd: CodexCommand, env: Record<string, string>, timeoutMs?: number): Promise<CodexRunResult>
  /** The answers `--version` gave before, by the file that gave them. Absent: none is kept. */
  versions?: CodexKeptVersions
  /** One log line of this check's own. Absent: none is written. */
  note?: (line: string) => void
  /** The environment to allowlist from -- on macOS and Linux with the login
   *  shell's PATH, which is the one that found the CLI. */
  env: Readonly<Record<string, string | undefined>>
  platform: NodeJS.Platform
  /** A fresh, empty CODEX_HOME for `--version`, removed by `dispose`. */
  versionHome(): { home: string; dispose(): void }
  now(): number
  /** ADR-025: the first start of the canonical executable this app run, off
   *  the main thread, with exactly the environment the `--version` run is
   *  about to get. Awaited before that run; never a gate (its outcome, or a
   *  throw, changes nothing). Absent: nothing is warmed. */
  warm?(executable: string, env: Readonly<Record<string, string>>): Promise<unknown>
}

export type CodexDiscovery = DiscoveryResult & { identity?: CodexExecutableIdentity }

/** How long `--version` is given where the same file has answered before: past
 *  it that answer stands. */
export const CODEX_VERSION_READ_MS = 10_000
/** How long it is given where no answer of the file is known. */
export const CODEX_VERSION_FIRST_READ_MS = 60_000

/** The versions `--version` has answered, by the file that answered. */
export interface CodexKeptVersions {
  /** The version this very file (its path, size, times, device and id) last answered, or null. */
  read(identity: CodexExecutableIdentity): Promise<string | null>
  /** Keep what this file answered; null: it answered no version, so nothing is kept for its path. */
  keep(identity: CodexExecutableIdentity, version: string | null): Promise<void>
}

/** Where the answers are kept between runs of the app. */
export interface CodexVersionStore {
  load(): Promise<unknown>
  save(data: unknown): Promise<void>
}

/** A machine has a few installations of the CLI at most. */
const KEPT_VERSIONS_MAX = 8

interface KeptVersion { identity: CodexExecutableIdentity; version: string }

/** What a stored document holds, each entry checked whole; anything else is nothing. */
function keptVersionsIn(data: unknown): KeptVersion[] {
  const doc = data as { schemaVersion?: unknown; answers?: unknown } | null
  if (!doc || typeof doc !== 'object' || doc.schemaVersion !== 1 || !Array.isArray(doc.answers)) return []
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
  const fileId = (s: unknown): s is string => typeof s === 'string' && /^\d{1,40}$/.test(s)
  return doc.answers.slice(-KEPT_VERSIONS_MAX).filter((a: unknown): a is KeptVersion => {
    const { identity: i, version } = (a ?? {}) as Partial<KeptVersion>
    return !!i && typeof i === 'object' && typeof i.path === 'string' && i.path.length > 0 && i.path.length <= 4096
      && count(i.size) && count(i.mtimeMs) && count(i.ctimeMs) && fileId(i.dev) && fileId(i.ino)
      && typeof version === 'string' && parseCodexVersion(`codex-cli ${version}`) === version
  })
}

/** The kept answers, read once from `store` and written back as they change.
 *  A store that cannot be read holds none, and one that cannot be written keeps
 *  them for this run only. */
export function createCodexKeptVersions(store?: CodexVersionStore): CodexKeptVersions {
  let kept: Map<string, KeptVersion> | null = null
  const all = async (): Promise<Map<string, KeptVersion>> => {
    if (kept) return kept
    let data: unknown = null
    try { data = (await store?.load()) ?? null } catch { data = null }
    kept ??= new Map(keptVersionsIn(data).map((a) => [a.identity.path, a]))
    return kept
  }
  return {
    read: async (identity) => {
      const a = (await all()).get(identity.path)
      return a && sameIdentity(a.identity, identity) ? a.version : null
    },
    keep: async (identity, version) => {
      const map = await all()
      const was = map.get(identity.path)
      if (version === null ? !was : was?.version === version && sameIdentity(was.identity, identity)) return
      map.delete(identity.path)
      if (version !== null) map.set(identity.path, { identity, version })
      while (map.size > KEPT_VERSIONS_MAX) map.delete(map.keys().next().value as string)
      try { await store?.save({ schemaVersion: 1, answers: [...map.values()] }) } catch { /* read again next run */ }
    },
  }
}

/** A Windows path with a folder or file name that ends in a dot or a space
 *  (`C:\tools.\codex.exe`), or a `.` or `..` step. Node reads such a name as
 *  it is spelled, while Windows' own path handling, which starts the program,
 *  can drop that dot or space (a folder name's last dot; a file name's
 *  trailing dots and spaces) and reach another file, so a proof of one would
 *  not be a proof of the other. A resolved path with any such name is never
 *  proved or run (review L3; the resources folder follows the same rule,
 *  realm-folders.ts). */
export { windowsPathHasTrailingDotOrSpace }

const DOT_SPACE_DETAIL = 'the Codex CLI on PATH is at a path with a name ending in a dot or a space, which this app does not run'

/** Only a proven, not-too-old CLI may be used for sign-in or a managed
 *  launch: `unknown` is unproven and blocks exactly like `too-old`. */
export function codexCompatibilityAllowsUse(c: Compatibility): boolean {
  return c === 'supported' || c === 'too-new'
}

function identityOf(path: string, st: CodexFileStat): CodexExecutableIdentity {
  return { path, size: st.size, mtimeMs: Math.floor(st.mtimeMs), ctimeMs: Math.floor(st.ctimeMs), dev: st.dev, ino: st.ino }
}

/** The same file with the same content: path-independent parts only. */
const sameFile = (a: CodexExecutableIdentity, b: CodexExecutableIdentity) =>
  a.size === b.size && a.mtimeMs === b.mtimeMs && a.dev === b.dev && a.ino === b.ino
/** ...and not touched since (a copy with preserved size and mtime still
 *  changes the change time). */
const sameIdentity = (a: CodexExecutableIdentity, b: CodexExecutableIdentity) => sameFile(a, b) && a.ctimeMs === b.ctimeMs

export async function discoverCodex(deps: CodexDiscoveryDeps): Promise<CodexDiscovery> {
  const checkedAt = deps.now()
  const base = { checkedAt, compatibility: 'unknown' as Compatibility }
  let resolved: string | null
  try {
    const found = deps.lookUp ? await deps.lookUp() : deps.resolve()
    resolved = typeof found === 'string' ? found : null
  } catch {
    resolved = null
  }
  if (!resolved) return { ...base, state: 'missing', detail: 'the Codex CLI was not found on PATH' }
  let canonical: string
  let st: CodexFileStat
  try {
    canonical = deps.realpath(resolved)
    st = deps.stat(canonical)
  } catch {
    return { ...base, state: 'invalid', detail: 'the Codex CLI on PATH could not be read' }
  }
  if (deps.platform === 'win32' && windowsPathHasTrailingDotOrSpace(canonical)) return { ...base, state: 'invalid', detail: DOT_SPACE_DETAIL }
  if (!st.isFile) return { ...base, state: 'invalid', detail: 'the Codex CLI on PATH is not a file' }
  const identity = identityOf(canonical, st)
  const cmd = codexCommandLine(canonical, 'version', deps.platform, codexShellEnv(deps.env, deps.platform))
  if ('refused' in cmd) return { ...base, state: 'invalid', executable: canonical, identity, detail: cmd.refused }
  let known: string | null = null
  try { known = (await deps.versions?.read(identity)) ?? null } catch { known = null }
  let run: CodexRunResult
  let scratch: { home: string; dispose(): void } | null = null
  // A run whose processes have not all ended (a stop still under way, a root
  // not yet exited, or a leftovers step still running) may still be using the
  // home: it is removed once they have (CodexRunResult.killSettled).
  let kill: Promise<void> | undefined
  try {
    scratch = deps.versionHome()
    const env = codexCliEnv(deps.env, scratch.home, deps.platform)
    // Often the first start of a Codex just installed or updated: that start
    // runs off the main thread first, with this same environment (ADR-025).
    if (deps.warm) { try { await deps.warm(canonical, env) } catch { /* the run goes ahead */ } }
    run = await deps.run(cmd, env, known === null ? CODEX_VERSION_FIRST_READ_MS : CODEX_VERSION_READ_MS)
    if (run && run.killSettled instanceof Promise) kill = run.killSettled
  } catch {
    return { ...base, state: 'error', executable: canonical, identity, detail: 'the Codex CLI could not be started' }
  } finally {
    const home = scratch
    const dispose = () => { try { home?.dispose() } catch { /* a leftover temp directory is harmless */ } }
    if (kill) void kill.then(dispose, dispose)
    else dispose()
  }
  // Only time ran out, and this very file has answered before: that answer stands.
  const late = run.timedOut && !run.spawnError && known !== null
  if (run.spawnError || (run.timedOut && !late)) {
    return { ...base, state: 'error', executable: canonical, identity, detail: run.timedOut ? 'the Codex CLI did not answer --version in time' : 'the Codex CLI could not be started' }
  }
  // The file that answered must still be the file that was checked. Its
  // change time alone may move on a first run (macOS Gatekeeper clears the
  // quarantine attribute), so the identity kept is the one read AFTER the run.
  let after: CodexExecutableIdentity
  try {
    after = identityOf(canonical, deps.stat(canonical))
  } catch {
    return { ...base, state: 'invalid', executable: canonical, identity, detail: 'the Codex CLI disappeared while it was being checked' }
  }
  if (!sameFile(after, identity)) return { ...base, state: 'invalid', executable: canonical, identity, detail: 'the Codex CLI changed while it was being checked' }
  // The file's name only: a folder can name the account that holds it.
  if (late) deps.note?.(`[codex] --version of ${canonical.split(/[\\/]/).pop()} ran out of its time; the ${known} it answered before stands`)
  const version = late ? known : run.exitCode === 0 ? parseCodexVersion(run.stdout) : null
  if (!late) { try { await deps.versions?.keep(after, version) } catch { /* read again next time */ } }
  if (!version) return { ...base, state: 'invalid', executable: canonical, identity: after, detail: 'the Codex CLI did not report a version this app recognises' }
  return { state: 'found', executable: canonical, identity: after, version, compatibility: classifyCodexVersion(version), checkedAt }
}

export type CodexExecutableCheck =
  | { ok: true; executable: string }
  | { ok: false; reason: 'missing' | 'moved' | 'replaced'; detail: string }

/** Before a sign-in or a launch: is the executable PATH resolves NOW the one
 *  setup proved? A different canonical path (shadowing, a reinstall
 *  elsewhere) or a changed file identity (replaced in place, even with its
 *  size and modification time preserved) blocks until the user re-checks. On
 *  success it returns the canonical path, and the caller runs exactly that
 *  path -- it never resolves a second time.
 *
 *  The lookup is the one made off the main thread when it is given
 *  (`lookUp`), and it is waited for here; `resolve` is asked when it is not.
 *  The file is read (its real path and its identity) straight after the
 *  lookup has answered, with nothing waited for in between, and the check
 *  answers in that turn. A caller with a last word of its own before a
 *  start (a cancel, a rule asked again) asks it after this check has
 *  answered, never before: the lookup can take seconds. */
export async function verifyCodexExecutable(recorded: CodexExecutableIdentity, deps: Pick<CodexDiscoveryDeps, 'resolve' | 'lookUp' | 'realpath' | 'stat' | 'platform'>): Promise<CodexExecutableCheck> {
  let resolved: string | null
  try {
    const found = deps.lookUp ? await deps.lookUp() : deps.resolve()
    resolved = typeof found === 'string' ? found : null
  } catch {
    resolved = null
  }
  if (!resolved) return { ok: false, reason: 'missing', detail: 'the Codex CLI is no longer on PATH' }
  let canonical: string
  let st: CodexFileStat
  try {
    canonical = deps.realpath(resolved)
    st = deps.stat(canonical)
  } catch {
    return { ok: false, reason: 'missing', detail: 'the Codex CLI on PATH can no longer be read' }
  }
  if (deps.platform === 'win32' && windowsPathHasTrailingDotOrSpace(canonical)) return { ok: false, reason: 'moved', detail: DOT_SPACE_DETAIL }
  const same = deps.platform === 'win32' ? canonical.toLowerCase() === recorded.path.toLowerCase() : canonical === recorded.path
  if (!same) return { ok: false, reason: 'moved', detail: 'PATH now resolves a different Codex CLI than the one setup checked' }
  if (!st.isFile || !sameIdentity(identityOf(canonical, st), recorded)) return { ok: false, reason: 'replaced', detail: 'the Codex CLI was replaced since setup checked it' }
  return { ok: true, executable: canonical }
}

// ---------------------------------------------------------------------------
// CXSB (2.1.3-beta.35): what the Windows sandbox choice of a launch is made
// from (session-flags.ts codexWindowsSandboxChoice), read by main before a
// launch, never by the launch: the version of the program this package last
// proved, this machine's MXC check of that program, and the account folder's
// own administrator sandbox files and saved choice. Each read is a small file
// read; none of them starts a process. The MXC check (checkCodexMxc) runs in
// the background where discovery reads the version (index.ts), never at a
// tab's start. The file reads and the store of the check's answers are ports
// (useCodexSandboxPorts), whose real ones index.ts installs.
// ---------------------------------------------------------------------------

/** Codex's setup marker in an account folder, and the version a complete
 *  setup writes (windows-sandbox-rs/src/setup.rs SETUP_VERSION: 5 at
 *  rust-v0.153.4 and rust-v0.177.1; identity.rs reads both files below). */
export const CODEX_ELEVATED_MARKER = ['.sandbox', 'setup_marker.json'] as const
export const CODEX_ELEVATED_SETUP_VERSION = 5
/** The file that holds the sandbox users' passwords, encrypted. Only its
 *  presence is ever read: never its contents. */
export const CODEX_ELEVATED_USERS_FILE = ['.sandbox-secrets', 'sandbox_users.json'] as const
/** The most of a marker or a config.toml read. */
export const SANDBOX_SMALL_FILE_MAX = 1024 * 1024

/** The file reads these take, a port so a test needs no disk. */
export interface CodexSandboxFs {
  /** The file's text, or null when it is not a plain file or cannot be read. */
  readSmall(p: string, max: number): string | null
  /** A plain file's size and modification time, or null. */
  fileStamp(p: string): { size: number; mtimeMs: number } | null
}

/** One kept answer of this machine's MXC check, as the store holds it:
 *  the program (its canonical path and its file identity), its version and
 *  the Windows build it was read on, and where the answer came from
 *  (`check`, the check itself; `session`, a session whose commands Codex
 *  refused in MXC). */
export interface CodexMxcStoredReading {
  executable: string
  size: number | null
  mtimeMs: number | null
  ino: string | null
  version: string
  build: string | null
  available: boolean
  denyRead: boolean
  source: 'check' | 'session'
  detail?: string
  at: number
}

/** Where the check's answers are kept between runs of the app (index.ts: a
 *  small file in the app's CONFIG folder). `load` answers what was saved
 *  (anything: it is read, never trusted); `save` replaces it. */
export interface CodexMxcStore {
  load(): Promise<unknown>
  save(data: { format: 1; readings: CodexMxcStoredReading[] }): Promise<void>
}

/** The ports of this section. */
export interface CodexSandboxPorts {
  fs: CodexSandboxFs
  /** Absent: answers are kept for this run of the app only. */
  store?: CodexMxcStore | null
  /** This Windows build as the answers' key (codexWindowsBuildKey), or null. */
  build?: () => string | null
}

/** Review round 2: this Windows build as the key a kept MXC answer is
 *  stored under. The system's version ("10.0.26100") carries no update
 *  number, and MXC comes with cumulative updates, so the key adds the size
 *  and change time of System32's processmodel.dll, the system file that
 *  hosts MXC, which an update that changes MXC replaces. Read with no
 *  process started (index.ts readWindowsBuildNow); the file not readable:
 *  the version alone. Null off Windows or with no version. */
export function codexWindowsBuildKey(platform: NodeJS.Platform, release: string | null | undefined, host: { size: number; mtimeMs: number } | null): string | null {
  if (platform !== 'win32' || typeof release !== 'string' || release === '') return null
  return host ? `${release}+pm:${host.size}:${Math.floor(host.mtimeMs)}` : release
}

const NO_SANDBOX_FS: CodexSandboxFs = { readSmall: () => null, fileStamp: () => null }
let sandboxPorts: CodexSandboxPorts = { fs: NO_SANDBOX_FS }

/** index.ts installs the real ports (a test its own; `null`: none again). */
export function useCodexSandboxPorts(ports: CodexSandboxPorts | null): void {
  sandboxPorts = ports ?? { fs: NO_SANDBOX_FS }
  storeLoad = null
  storeWrites = Promise.resolve()
}

const currentBuild = (): string | null => {
  try { return sandboxPorts.build?.() ?? null } catch { return null }
}

/** The account folder's administrator sandbox (Part 1, rule 2): complete
 *  when the folder's setup marker reads at the setup version and its users
 *  file is there; `stamp`, the marker's size and time, by which a failure
 *  note is kept until the marker changes. Only the marker's `version` is
 *  read; the users file only by its presence. */
export function readCodexElevatedSandbox(home: string | undefined, sfs: CodexSandboxFs = sandboxPorts.fs): { state: CodexElevatedState; stamp: string | null } {
  if (typeof home !== 'string' || !path.isAbsolute(home)) return { state: 'incomplete', stamp: null }
  const markerPath = path.join(home, ...CODEX_ELEVATED_MARKER)
  const stamp = sfs.fileStamp(markerPath)
  if (!stamp) return { state: 'incomplete', stamp: null }
  const text = sfs.readSmall(markerPath, SANDBOX_SMALL_FILE_MAX)
  if (text === null) return { state: 'unreadable', stamp: `${stamp.size}:${stamp.mtimeMs}` }
  let version: unknown
  try { version = (JSON.parse(text) as { version?: unknown })?.version } catch { return { state: 'unreadable', stamp: `${stamp.size}:${stamp.mtimeMs}` } }
  const users = sfs.fileStamp(path.join(home, ...CODEX_ELEVATED_USERS_FILE))
  return { state: version === CODEX_ELEVATED_SETUP_VERSION && users ? 'complete' : 'incomplete', stamp: `${stamp.size}:${stamp.mtimeMs}` }
}

/** Codex's own saved Windows sandbox in a config.toml's text (`[windows]`
 *  `sandbox = "..."`, the dotted `windows.sandbox`, or an inline `windows`
 *  table), as written there; null when none is. Read by the app's one TOML
 *  reader: null too for a file it cannot read, one that sets the key twice
 *  among them (a TOML duplicate Codex refuses to load), so no value of such a
 *  file is taken as the account's choice. Read only: the app writes no Codex
 *  config file. */
export function codexSavedWindowsSandbox(toml: string | null): string | null {
  if (typeof toml !== 'string') return null
  const read = readTomlStatements(toml)
  if (!read.ok) return null
  for (const s of read.statements) {
    if (s.kind !== 'key') continue
    for (const kv of [s, ...s.inner]) {
      if (kv.inArray || kv.path.length !== 2 || kv.path[0] !== 'windows' || kv.path[1] !== 'sandbox') continue
      const saved = singleLineString(kv)
      return saved !== null && /^[A-Za-z-]+$/.test(saved) ? saved : null
    }
  }
  return null
}

/** The saved choice in an account folder's config.toml (null: none). */
export function readCodexSavedWindowsSandbox(home: string | undefined, sfs: CodexSandboxFs = sandboxPorts.fs): string | null {
  if (typeof home !== 'string' || !path.isAbsolute(home)) return null
  return codexSavedWindowsSandbox(sfs.readSmall(path.join(home, 'config.toml'), SANDBOX_SMALL_FILE_MAX))
}

/** The program this package last proved, by its canonical path, with its
 *  file identity (the key its kept MXC answers are stored under). */
let lastProven: { executable: string; version: string; identity: CodexExecutableIdentity | null } | null = null

/** index.ts's discover() hands each result here: a proven program is kept,
 *  anything else forgets the last. */
export function noteCodexProven(d: CodexDiscovery): void {
  lastProven = d.state === 'found' && typeof d.executable === 'string' && typeof d.version === 'string' ? { executable: d.executable, version: d.version, identity: d.identity ?? null } : null
}

const sameProgram = (a: string, b: string, platform: NodeJS.Platform = process.platform): boolean => (platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)

/** The version of `executable` when it is the program this package last
 *  proved; null otherwise. */
export function codexProvenVersionOf(executable: string, platform: NodeJS.Platform = process.platform): string | null {
  if (!lastProven) return null
  return sameProgram(lastProven.executable, executable, platform) ? lastProven.version : null
}

/** This machine's MXC readings for this run of the app, by program and
 *  version (the Windows build cannot change within a run: an update applies
 *  at a restart). Kept between runs by the store (restoreCodexMxcReading). */
const mxcReadings = new Map<string, CodexMxcReading & { build: string | null; detail?: string; source: 'check' | 'session'; at: number }>()
const mxcKey = (executable: string, version: string): string => `${executable.toLowerCase()}|${version}`

/** A reading of `executable` at `version`: from the check (`source`
 *  absent or `check`) or from a session whose commands Codex refused in MXC
 *  (`session`, always not available). Kept for this run, and saved for the
 *  next when `executable` is the program this package last proved. */
export function noteCodexMxcReading(executable: string, version: string, reading: CodexMxcReading & { build: string | null; detail?: string; source?: 'check' | 'session' }, now: number = Date.now()): void {
  const detail = typeof reading.detail === 'string' ? reading.detail.replace(/\s+/g, ' ').trim().slice(0, 300) : undefined
  const source: 'check' | 'session' = reading.source === 'session' ? 'session' : 'check'
  const available = source === 'check' && reading.available === true
  const kept = { available, denyRead: available && reading.denyRead === true, build: reading.build ?? currentBuild(), ...(detail !== undefined ? { detail } : {}), source, at: now }
  mxcReadings.set(mxcKey(executable, version), kept)
  if (lastProven && sameProgram(lastProven.executable, executable) && lastProven.version === version) {
    const id = lastProven.identity
    saveStoredReading({ executable, size: id?.size ?? null, mtimeMs: id?.mtimeMs ?? null, ino: id?.ino ?? null, version, ...kept })
  }
}

/** The reading for `executable` at `version`; null: none yet. */
export function codexMxcReadingFor(executable: string, version: string | null): (CodexMxcReading & { build: string | null; detail?: string; source: 'check' | 'session' }) | null {
  if (!version) return null
  const r = mxcReadings.get(mxcKey(executable, version))
  return r ? { available: r.available, denyRead: r.denyRead, build: r.build, source: r.source, ...(r.detail !== undefined ? { detail: r.detail } : {}) } : null
}

/** Every reading of this run goes (a test seam; the store is untouched).
 *  Returns whether any went. */
export function forgetCodexMxcReadings(): boolean {
  const had = mxcReadings.size > 0
  mxcReadings.clear()
  return had
}

/** The most answers the store keeps, the newest first. */
export const CODEX_MXC_STORED_MAX = 16

let storeLoad: Promise<CodexMxcStoredReading[]> | null = null
let storeWrites: Promise<void> = Promise.resolve()

/** One stored reading as read back, or null for anything that is not one. */
function storedReadingOf(v: unknown): CodexMxcStoredReading | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const str = (x: unknown, max: number): string | null => (typeof x === 'string' && x.length > 0 && x.length <= max ? x : null)
  const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
  const executable = str(r.executable, 4096)
  const version = str(r.version, 64)
  if (!executable || !version || typeof r.available !== 'boolean' || (r.source !== 'check' && r.source !== 'session')) return null
  const available = r.source === 'check' && r.available === true
  return {
    executable, version, size: num(r.size), mtimeMs: num(r.mtimeMs), ino: str(r.ino, 64), build: str(r.build, 64),
    available, denyRead: available && r.denyRead === true, source: r.source, at: num(r.at) ?? 0,
    ...(str(r.detail, 300) ? { detail: str(r.detail, 300)! } : {}),
  }
}

function loadStore(): Promise<CodexMxcStoredReading[]> {
  const store = sandboxPorts.store
  if (!store) return Promise.resolve([])
  if (!storeLoad) {
    storeLoad = store.load().then((data) => {
      const list = (data && typeof data === 'object' && (data as { format?: unknown }).format === 1 && Array.isArray((data as { readings?: unknown }).readings)) ? (data as { readings: unknown[] }).readings : []
      return list.map(storedReadingOf).filter((r): r is CodexMxcStoredReading => r !== null).slice(0, CODEX_MXC_STORED_MAX)
    }, () => [])
  }
  return storeLoad
}

const sameStoredProgram = (a: Pick<CodexMxcStoredReading, 'executable' | 'size' | 'mtimeMs' | 'ino' | 'version' | 'build'>, b: Pick<CodexMxcStoredReading, 'executable' | 'size' | 'mtimeMs' | 'ino' | 'version' | 'build'>): boolean =>
  a.executable.toLowerCase() === b.executable.toLowerCase() && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ino === b.ino && a.version === b.version && a.build === b.build

/** Keeps `reading` in the store, in place of any of the same program,
 *  version and build: written in turn, never two at once. */
function saveStoredReading(reading: CodexMxcStoredReading): void {
  const store = sandboxPorts.store
  if (!store) return
  storeWrites = storeWrites.then(async () => {
    const kept = await loadStore()
    const next = [reading, ...kept.filter((r) => !sameStoredProgram(r, reading))].slice(0, CODEX_MXC_STORED_MAX)
    storeLoad = Promise.resolve(next)
    await store.save({ format: 1, readings: next })
  }).catch(() => { /* a reading not kept is asked again at the next start */ })
}

/** After a discovery: the stored answer for the proven program (its path,
 *  file identity and version) on this Windows build, taken in for this run.
 *  Answers where it came from, or null for none. */
export async function restoreCodexMxcReading(d: CodexDiscovery): Promise<'check' | 'session' | null> {
  if (d.state !== 'found' || typeof d.executable !== 'string' || typeof d.version !== 'string') return null
  const want = { executable: d.executable, size: d.identity?.size ?? null, mtimeMs: d.identity?.mtimeMs ?? null, ino: d.identity?.ino ?? null, version: d.version, build: currentBuild() }
  let stored: CodexMxcStoredReading | undefined
  try { stored = (await loadStore()).find((r) => sameStoredProgram(r, want)) } catch { stored = undefined }
  if (!stored) return null
  mxcReadings.set(mxcKey(d.executable, d.version), { available: stored.available, denyRead: stored.denyRead, build: stored.build, source: stored.source, ...(stored.detail !== undefined ? { detail: stored.detail } : {}), at: stored.at })
  return stored.source
}

/** Whether the check is asked for the proven program after a discovery,
 *  given where its kept answer came from: none, or a check that did not
 *  pass (a Windows update may since have brought MXC; it answers in well
 *  under a second then), asks; a check that passed is kept; a session's
 *  refusal is kept, never overturned by a check that passes while sessions
 *  fail, until the program, its version or the Windows build changes. */
export function codexMxcCheckWanted(kept: 'check' | 'session' | null, reading: CodexMxcReading | null): boolean {
  if (kept === 'session') return false
  return !(reading && reading.available === true)
}

/** Accounts whose administrator sandbox failed (Codex's failure screen on a
 *  launch the app gave `elevated`), by folder, with the marker's stamp then:
 *  rule 3 holds for the folder until its marker changes. For this run of the
 *  app. */
const elevatedFailures = new Map<string, string | null>()
const homeKey = (home: string): string => (process.platform === 'win32' ? home.toLowerCase() : home)

export function noteCodexElevatedFailed(home: string, sfs: CodexSandboxFs = sandboxPorts.fs): void {
  if (typeof home !== 'string' || !path.isAbsolute(home)) return
  elevatedFailures.set(homeKey(home), readCodexElevatedSandbox(home, sfs).stamp)
}

export function codexElevatedFailedHolds(home: string | undefined, stamp: string | null): boolean {
  if (typeof home !== 'string' || !elevatedFailures.has(homeKey(home))) return false
  if (elevatedFailures.get(homeKey(home)) === stamp) return true
  elevatedFailures.delete(homeKey(home))
  return false
}

/** Everything the choice of a launch of `executable` in account folder
 *  `home` on this Windows computer is made from (session-flags.ts
 *  codexWindowsSandboxChoice). Reads two small files; starts nothing. */
export function codexWindowsSandboxFactsFor(executable: string, home: string | undefined, sfs: CodexSandboxFs = sandboxPorts.fs, platform: NodeJS.Platform = process.platform): CodexWindowsSandboxFacts {
  const version = codexProvenVersionOf(executable, platform)
  const elevated = readCodexElevatedSandbox(home, sfs)
  const mxc = codexMxcReadingFor(executable, version)
  return {
    windows: platform === 'win32',
    version,
    mxc: mxc ? { available: mxc.available, denyRead: mxc.denyRead } : null,
    elevated: elevated.state,
    savedChoice: readCodexSavedWindowsSandbox(home, sfs),
    elevatedFailed: codexElevatedFailedHolds(home, elevated.stamp),
  }
}

/** The ports of one MXC check. */
export interface CodexMxcCheckDeps {
  platform: NodeJS.Platform
  /** The proven program and its version. */
  executable: string
  version: string
  /** The operation environment to allowlist from (as discovery's). */
  env: Readonly<Record<string, string | undefined>>
  /** A fresh, empty Codex home and an empty run folder that holds the two
   *  probe files (CODEX_MXC_PROBES), both removed by `dispose`. */
  scratch(): { home: string; cwd: string; dispose(): void }
  /** One run, with its own deadline (CODEX_MXC_CHECK_MS). Never in place:
   *  the runner starts the program and is waited for. */
  run(cmd: CodexCommand, env: Record<string, string>): Promise<CodexRunResult>
  /** This Windows build as the answers' key (codexWindowsBuildKey), or
   *  null: the system's version and the MXC host file's size and change
   *  time, read without starting a process. */
  windowsBuild(): Promise<string | null>
  log?(line: string): void
}

/** How long each MXC run may take. */
export const CODEX_MXC_CHECK_MS = 20_000
/** The run folder's two probe files and the text each holds: the deny run's
 *  command types both, and a deny honoured shows the open one's text only
 *  (its text shows the command ran at all). */
export const CODEX_MXC_PROBES = {
  denied: { name: 'aicc-deny-probe', text: 'AICC_DENY_PROBE' },
  open: { name: 'aicc-open-probe', text: 'AICC_OPEN_PROBE' },
} as const

/** Codex's own words, short, for the log line of a check that did not pass. */
const wordsOf = (r: CodexRunResult): string => `${r.stderr || r.stdout || ''}`.replace(/\s+/g, ' ').trim().slice(0, 300) || (r.timedOut ? 'no answer in time' : r.spawnError ? 'not started' : `exit ${r.exitCode}`)

/**
 * CXSB Part 1.4: this machine's MXC check of one Codex program: Codex's own
 * documented command (`codex -c windows.sandbox=mxc sandbox
 * --include-managed-config --permission-profile :workspace -- cmd.exe /d /c
 * echo MXC_OK`), passed when it prints MXC_OK and exits 0; then, when it
 * passed, a second run with one deny entry on a file the check made, which
 * answers whether deny entries may ride with MXC here. Each run in a fresh
 * empty Codex home and an empty run folder, removed after. Windows and Codex
 * CODEX_MXC_MIN_VERSION or later only; anything else is not available.
 */
export async function checkCodexMxc(deps: CodexMxcCheckDeps): Promise<CodexMxcReading & { build: string | null; detail: string }> {
  let build: string | null = null
  try { build = await deps.windowsBuild() } catch { build = null }
  const none = (detail: string) => ({ available: false, denyRead: false, build, detail })
  if (deps.platform !== 'win32') return none('not Windows')
  if (!codexVersionAtLeast(deps.version, CODEX_MXC_MIN_VERSION)) return none(`Codex ${deps.version} is older than ${CODEX_MXC_MIN_VERSION}`)
  const shell = codexShellEnv(deps.env, deps.platform)
  const first = codexCommandLine(deps.executable, 'sandbox-mxc', deps.platform, shell)
  const second = codexCommandLine(deps.executable, 'sandbox-mxc-deny', deps.platform, shell)
  if ('refused' in first) return none(first.refused)
  if ('refused' in second) return none(second.refused)
  let scratch: { home: string; cwd: string; dispose(): void } | null = null
  const kills: Promise<void>[] = []
  try {
    scratch = deps.scratch()
    const env = codexCliEnv(deps.env, scratch.home, deps.platform)
    const r1 = await deps.run({ ...first, cwd: scratch.cwd }, env)
    if (r1.killSettled instanceof Promise) kills.push(r1.killSettled)
    if (!(r1.exitCode === 0 && /^MXC_OK\s*$/m.test(r1.stdout))) return none(`not available: ${wordsOf(r1)}`)
    const r2 = await deps.run({ ...second, cwd: scratch.cwd }, env)
    if (r2.killSettled instanceof Promise) kills.push(r2.killSettled)
    const ran = r2.stdout.includes(CODEX_MXC_PROBES.open.text)
    const denied = ran && !r2.stdout.includes(CODEX_MXC_PROBES.denied.text)
    return { available: true, denyRead: denied, build, detail: denied ? 'available; a deny entry held' : `available; a deny entry did not hold (${ran ? 'the denied file was read' : wordsOf(r2)})` }
  } catch {
    return none('the check could not be run')
  } finally {
    const s = scratch
    const dispose = () => { try { s?.dispose() } catch { /* a leftover temp folder is harmless */ } }
    if (kills.length > 0) void Promise.allSettled(kills).then(dispose)
    else dispose()
  }
}
