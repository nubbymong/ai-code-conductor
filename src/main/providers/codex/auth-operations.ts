// Codex sign-in, status and logout for one realm (WP2, plan A6, A7; design
// 5.4, 9.2, 11, 12, 13). Every operation runs the genuine CLI -- the
// executable setup proved, re-verified before EVERY run and never resolved a
// second time -- under the allowlisted environment with CODEX_HOME set to the
// realm, and is judged only by `codex login status` and exit codes. auth.json
// is opened by one read alone, which the realm folders own (CODEXID,
// 2.1.3-beta.37: realm-folders.ts readCodexSignInIdentity): once a status run
// says a managed realm is signed in with ChatGPT, who its ID token names is
// read, bounded, and carried in the result. Never a token.
//
// What this package does NOT own is injected: the realm RECORD behind an
// opaque reference (the composition root looks it up in the registry, so the
// package never imports the store) and the API key behind a single-use handle
// (the secret-entry channel). The package itself turns the record into a
// CODEX_HOME with codexRealmHome, so a lookup can never hand it an arbitrary
// path. Lifecycle, lease and consumer checks belong to the accounts service
// that calls these operations.
//
// Rules enforced here, whoever the caller is:
// - the realm home must exist at its canonical path (the CLI canonicalises
//   CODEX_HOME, and the lock and the .env check must see the folder it uses);
//   the realm lock is keyed on the folder's file identity, so no two
//   spellings of one folder run at once, and the identity is read again the
//   moment the lock is taken; the lock is shared with folder removal;
// - while the external home overlaps the managed homes, every realm refuses
//   with its own code;
// - a sign-in never runs over an existing one (the pinned CLI clears the
//   realm's credentials before it tries the new login), and never into an
//   external realm (another client's home);
// - an external realm is logged out only with an explicit acknowledgement;
// - a managed realm is app-created and must hold no `.env`: the CLI loads
//   CODEX_HOME/.env, which could carry OPENAI_API_KEY past the allowlist;
// - one sign-in or sign-out at a time per realm, and one browser sign-in at a
//   time overall (the CLI's local callback port is machine-wide); a hold, the
//   browser one included, lasts until whatever its runs left still being
//   ended -- a stopped run's kill, or what a run whose own process had exited
//   left behind -- has ended (CodexRunResult.killSettled);
// - sign-in and logout succeed only when a status run in the same realm
//   agrees afterwards; after a failed or cancelled sign-in the realm's state
//   is read again and reported, because the user may have finished in the
//   browser just as it was stopped;
// - the API key is taken from its handle FIRST, so a refused sign-in never
//   leaves it waiting; it must be printable ASCII with no surrounding space
//   (exactly what the CLI will store and could echo), reaches the child only
//   through its stdin pipe, and is redacted from the output -- whole, and any
//   16-character run of it;
// - results carry a machine-readable code and fixed, user-safe messages --
//   never CLI output, a key, a path or a login URL. Streamed output is
//   display-only, redacted per stream line by line, and a partial line left
//   by a failed or cut-off run is dropped rather than shown.
// - nothing throws: every odd port answer fails closed with a code.
// - a result that says a managed realm is signed in with ChatGPT names who
//   (providerSubject: the person; providerAuthorityId: the ChatGPT account;
//   providerLabel: the email), when the identity read gives both ids within
//   SIGN_IN_IDENTITY_MS; otherwise it names nobody, as before. An API key
//   sign-in and the external home (another client's) are never read. The
//   accounts service compares them as it compares any provider's
//   (decideReauth, recordAuthCheck): no decision is made here.
import path from 'node:path'
import type { AuthMethod, AuthRealm, KnownAuthState, RealmOwnership, RealmUse } from '../../../shared/providers'
import { REGISTRY_LABEL_MAX } from '../../../shared/providers'
import type {
  ProviderAuthOperations, RealmRef, AuthOperationResult, AuthLoginInput, AuthLogoutOptions, AuthStatusOptions, AuthFailureCode, AuthCredentialKind, LaunchPreparation,
  ModelCatalogueEntry,
} from '../core'
import { parseCodexModelCatalogue, CODEX_CATALOGUE_MAX_CHARS } from './model-catalogue'
import { redactSecrets } from '../../hooks/hook-payload-redactor'
import { redactTokens } from '../../github/security/token-redactor'
import { isOwnRealPath, realFolderCheckFs } from '../../utils/path-validator'
import { privateWindowSource, type PrivateWindowProgram } from '../../account-web/private-window-source'
import type { FolderCheckFs } from '../../utils/path-validator'
import { parseCodexLoginStatus, classifyCodexVersion } from './cli-contract'
import {
  createAppServerUsageClient, APP_SERVER_READ_DEADLINE_MS, APP_SERVER_INITIALIZE_TIMEOUT_MS, APP_SERVER_EXIT_GRACE_MS, APP_SERVER_MAX_LINE,
} from './app-server-client'
import type { AppServerVerdict } from './app-server-client'
import type { CodexLoginVia, CodexSignInIdentity } from './cli-contract'
import { codexCommandLine, codexShellEnv } from './cli-runner'
import type { CodexCliOperation, CodexCommand, CodexRunOptions, CodexRunResult, CodexStdinWriter } from './cli-runner'
import { codexCliEnv, codexLoginBrowserEnv, CODEX_LOGIN_BROWSER_PROVEN } from './cli-env'
import { verifyCodexExecutable, codexCompatibilityAllowsUse } from './discovery'
import type { CodexDiscovery, CodexDiscoveryDeps } from './discovery'
import { codexRealmHome } from './realm-paths'
import { createCodexRealmLocks, codexRealmLockKey } from './realm-folders'
import type { CodexRealmLocks } from './realm-folders'
import type { CodexRealmRoots } from './realm-paths'

export type CodexRealmLookup =
  | { ok: true; realm: Pick<AuthRealm, 'id' | 'providerId' | 'kind' | 'ownership' | 'pathRef'>; roots: CodexRealmRoots }
  | { ok: false }

/** A realm home as the filesystem sees it. */
export interface CodexRealmIdentity { canonical: string; dev: string; ino: string; isDirectory: boolean }

export interface CodexAuthDeps {
  /** The realm record behind an opaque reference and the roots its home is
   *  derived from, looked up in the registry (injected by the composition
   *  root). */
  lookupRealm(realm: RealmRef, use: RealmUse): Promise<CodexRealmLookup>
  /** The canonical path and file identity of a realm home. Throws when it
   *  cannot be read (a missing folder included). */
  realmIdentity(home: string): CodexRealmIdentity
  /** The file calls the real-path test makes (each name looked at itself,
   *  never through a link) when a home's real path differs from it only in
   *  case. Absent: the file system's own. */
  folderFs?: FolderCheckFs
  /** The executable setup last proved, or null when it has not. */
  proven(): CodexDiscovery | null
  /** How to re-resolve and re-read it now (the discovery ports). The
   *  lookup made off the main thread (`lookUp`) is the one asked, and waited
   *  for, when it is given; `resolve` when it is not. */
  executablePorts: Pick<CodexDiscoveryDeps, 'resolve' | 'lookUp' | 'realpath' | 'stat' | 'platform'>
  /** The environment to allowlist from (on macOS and Linux with the login
   *  shell's PATH). */
  baseEnv(): Promise<Readonly<Record<string, string | undefined>>>
  run(cmd: CodexCommand, opts: CodexRunOptions): Promise<CodexRunResult>
  /** Is anything at <home>/.env? Anything but `false` -- a throw included --
   *  counts as yes. */
  envFilePresent(home: string): boolean
  /** Single use: the API key a main-issued handle stands for, then forgotten.
   *  Absent: API-key sign-in is unavailable. */
  takeSecret?(handle: string): string | null
  /** The realm locks, shared with folder removal so a folder is never removed
   *  under a running sign-in. Absent: this instance keeps its own. */
  locks?: CodexRealmLocks
  /** The sign-in guard: the default browser's private-window program and
   *  switch, for the browser sign-in alone (cli-env.ts codexLoginBrowserEnv
   *  decides whether it is used). Absent: the lookup main registered at
   *  start (account-web/private-window-source.ts), else none. */
  loginBrowser?(): Promise<PrivateWindowProgram | null>
  /** CODEXID (2.1.3-beta.37): who the ChatGPT sign-in in a managed realm's
   *  home names (realm-folders.ts readCodexSignInIdentity), or null. Asked
   *  under the realm's hold, right after a status run said signed in with
   *  ChatGPT, and never waited for past SIGN_IN_IDENTITY_MS. Absent: none is
   *  read (a test's folder tree reads none unless it gives its own). */
  signInIdentity?(home: string): Promise<CodexSignInIdentity | null>
}

/** How long the browser sign-in waits for the lookup before it starts without it. */
const LOGIN_BROWSER_LOOKUP_MS = 3_000
/** How long a result waits for the identity read before it names nobody. */
const SIGN_IN_IDENTITY_MS = 3_000
/** The longest label the registry keeps whole: an email longer than it
 *  would be cut, so it is no label. */
const ACCOUNT_LABEL_MAX = REGISTRY_LABEL_MAX

/** The private-window command for this browser sign-in, or null: never
 *  throws, never waits past LOGIN_BROWSER_LOOKUP_MS. */
async function loginBrowserCommand(deps: CodexAuthDeps): Promise<PrivateWindowProgram | null> {
  // The deps' own lookup is called as their method; main's registered one as
  // the plain function it is, bound to nothing.
  const registered = deps.loginBrowser ? null : privateWindowSource()
  if (!deps.loginBrowser && !registered) return null
  const lookup = (): Promise<PrivateWindowProgram | null> | null => (deps.loginBrowser ? deps.loginBrowser() : registered ? registered() : null)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const bound = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), LOGIN_BROWSER_LOOKUP_MS) })
    const got = await Promise.race([Promise.resolve().then(lookup), bound])
    return got && typeof got === 'object' && typeof got.program === 'string' && typeof got.flag === 'string' ? { program: got.program, flag: got.flag } : null
  } catch {
    return null
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

const STATUS_TIMEOUT_MS = 30_000
const LOGOUT_TIMEOUT_MS = 30_000
const API_KEY_LOGIN_TIMEOUT_MS = 60_000
/** Browser and device sign-in wait on the user; the device code itself
 *  expires after 15 minutes. */
const INTERACTIVE_LOGIN_TIMEOUT_MS = 16 * 60_000
const MIN_API_KEY_LENGTH = 20
const MAX_API_KEY_LENGTH = 4096

/** The sign-in methods Codex has here, and what status must say afterwards. */
function loginSpec(method: unknown): { op: CodexCliOperation; expect: CodexLoginVia; timeoutMs: number } | null {
  switch (method) {
    case 'browser': return { op: 'login-browser', expect: 'chatgpt', timeoutMs: INTERACTIVE_LOGIN_TIMEOUT_MS }
    case 'device': return { op: 'login-device', expect: 'chatgpt', timeoutMs: INTERACTIVE_LOGIN_TIMEOUT_MS }
    case 'apiKey': return { op: 'login-api-key', expect: 'api-key', timeoutMs: API_KEY_LOGIN_TIMEOUT_MS }
    default: return null
  }
}

const MSG: Readonly<Record<AuthFailureCode, string>> = {
  'realm-unavailable': 'The Codex account folder is missing or could not be used.',
  'external-overlap': "Your own Codex folder setting (CODEX_HOME, else ~/.codex) overlaps the app's Codex account folders, or cannot be checked. Set CODEX_HOME to a full path outside the app's data folder, or unset it, then try again.",
  'cli-unavailable': 'Check the Codex CLI in setup first.',
  'realm-env-file': 'This managed Codex account folder contains a .env file, which could override its sign-in. Remove it, then try again.',
  'busy': 'A sign-in, sign-out or folder change is already running for this Codex account.',
  'browser-busy': 'Another browser sign-in is already running. Finish or cancel it first.',
  'already-signed-in': 'This Codex account is already signed in. Sign out first to sign in again.',
  'external-realm': 'Sign in with a new managed Codex account; this app does not sign in to the external Codex home.',
  'external-ack-required': 'This is the external Codex home, which other Codex tools on this computer also use. Signing out affects them too; confirm to continue.',
  'method-unsupported': 'Codex does not support this sign-in method here.',
  'secret-unavailable': 'The API key entry has expired or was already used. Enter the key again.',
  'secret-channel-unavailable': 'API-key sign-in is not available here.',
  'secret-invalid': 'That does not look like an API key: it must be at least 20 printable characters, with no spaces or line breaks.',
  'cancelled': 'Sign-in was cancelled.',
  'timed-out': 'The Codex CLI did not finish in time.',
  'not-started': 'The Codex CLI could not be run.',
  'provider-refused': 'Codex did not complete the operation. Its output says why.',
  'not-confirmed': 'Codex did not confirm the sign-in in this account folder.',
  'status-unrecognised': 'Codex did not report a sign-in state this app recognises.',
  'still-signed-in': 'Codex still reports this account as signed in.',
}
const CLI_TOO_OLD = 'This Codex CLI version cannot be used for sign-in. Update it, then check it again in setup.'
const CLI_CHANGED = 'The Codex CLI changed or moved since setup checked it. Check it again in setup.'

/** What the check made before each run answers: the path to run, or why not. */
type CheckedExecutable = { ok: true; executable: string } | Refusal
const SIGNED_IN_ANYWAY = 'Codex reports this account signed in regardless; check it before you use it.'

type Refusal = { ok: false; code: AuthFailureCode; message: string }
const refuse = (code: AuthFailureCode, message: string = MSG[code]): Refusal => ({ ok: false, code, message })
const isRefusal = (x: unknown): x is Refusal => !!x && typeof x === 'object' && (x as { ok?: unknown }).ok === false

type Env = Readonly<Record<string, string | undefined>>
/** `kills`: what this operation's runs left still being ended -- a stopped
 *  run's kill, or what a run whose own process had exited left behind
 *  (CodexRunResult.killSettled); its realm hold outlasts them. */
interface Ready { ok: true; home: string; canonical: string; ownership: RealmOwnership; lock: string; base: Env; kills: Promise<void>[]; /** The user's own home of the program, or null (realm-folders). */ userHome: string | null }
type Observed = { state: 'signed-in'; via?: CodexLoginVia } | { state: 'signed-out' } | Refusal & { state: 'error' }

const credentialOf = (via: CodexLoginVia | undefined): AuthCredentialKind => (via === 'chatgpt' ? 'account' : via === 'api-key' ? 'api-key' : 'unknown')

/** Exactly what the CLI will store: one trailing line break (how a pasted key
 *  arrives) is dropped; anything else outside printable ASCII -- a space, a
 *  control or format character -- is refused, not cleaned up, so the value
 *  sent is the value redacted. */
function normaliseApiKey(raw: string): string | null {
  const v = raw.endsWith('\r\n') ? raw.slice(0, -2) : raw.endsWith('\n') ? raw.slice(0, -1) : raw
  return v.length >= MIN_API_KEY_LENGTH && v.length <= MAX_API_KEY_LENGTH && /^[\x21-\x7e]+$/.test(v) ? v : null
}

/** A usage read's answer (usage track MP7): the helper's verdict, or why no
 *  helper was started. Every non-ok answer means: show the last-seen
 *  reading. */
export type CodexUsageRead = AppServerVerdict | { ok: false; kind: 'refused'; reason: string }

export interface CodexUsageReadOptions {
  /** Stops the read; a helper already started is ended, its whole chain. */
  signal?: AbortSignal
  /** Usage track MP8: asked right before the helper would start, after every
   *  check that awaits, with nothing awaited between it and the spawn:
   *  anything but `true` starts none (refused `may-not-start`). Required:
   *  absent, no helper starts (MP8 round 2). */
  mayStart?: () => boolean
  /** Usage track MP8: handed, once the realm is held for a helper, the
   *  promise that settles when the helper's process chain has ended and the
   *  hold is let go. Not called when nothing was held. */
  onEnded?: (ended: Promise<void>) => void
}

/** CXF38 (2.1.3-beta.38, ADR-052): the account's own model list read's answer:
 *  the models the CLI printed for the account (in its priority order, each
 *  with its levels) and the version that printed them; or why there is none.
 *  Every non-ok answer means: keep what is kept. */
export type CodexModelsRead =
  | { ok: true; version: string; models: ModelCatalogueEntry[] }
  | { ok: false; reason: string }

/** How long the account's model list read may take (the brief's 20 s). */
export const CODEX_ACCOUNT_MODELS_TIMEOUT_MS = 20_000

/** The auth operations plus the launch preparation that shares their realm
 *  and executable checks. */
export type CodexAuthOperations = ProviderAuthOperations & {
  prepareLaunch(realm: RealmRef): Promise<LaunchPreparation | Refusal>
  usageSessionsDir(realm: RealmRef): Promise<string | null>
  accountFolders(realm: RealmRef): Promise<{ logDir: string; memoriesDir: string; configFile: string } | null>
  readUsage(realm: RealmRef, opts?: CodexUsageReadOptions): Promise<CodexUsageRead>
  readModels(realm: RealmRef, opts?: CodexUsageReadOptions): Promise<CodexModelsRead>
}

export function createCodexAuthOperations(deps: CodexAuthDeps): CodexAuthOperations {
  const platform = deps.executablePorts.platform
  const pathApi = platform === 'win32' ? path.win32 : path.posix
  const folderFs = deps.folderFs ?? realFolderCheckFs
  // The account-folder checks' real-path test (isOwnRealPath): the home's
  // real path is the home itself, spelled exactly, or in another case only
  // where each folder holding a name spelled differently reads both
  // spellings as one entry. So the realm home this accepts and the folders
  // named in it are held to one rule.
  const ownRealPath = (real: string, home: string) => isOwnRealPath(real, home, platform, folderFs)
  const locks = deps.locks ?? createCodexRealmLocks()
  let browserRunning = false
  // Usage track MP7 (ADR-022, bound 4): one app-server helper at a time.
  let usageReadRunning = false

  /** The executable setup proved, re-verified now; the path to run. Never
   *  rejects.
   *
   *  The check waits for the lookup, which is made off the main thread
   *  (verifyCodexExecutable), and reads the file straight after it answers.
   *  A CLI setup has not proved, or may not use, is refused with no lookup.
   *  A caller with a last word of its own before a start (a cancel, a rule
   *  asked again) asks it once this has answered, never before.
   *
   *  A re-check in setup can clear or replace the package's proof while the
   *  lookup is pending, so the proof is read again once the lookup has
   *  answered: the answer stands only if it is still the same file and
   *  version, and still one this app may use. */
  async function currentExecutable(): Promise<CheckedExecutable> {
    let p: CodexDiscovery | null
    try { p = deps.proven() } catch { p = null }
    if (!p || p.state !== 'found' || !p.identity) return refuse('cli-unavailable')
    if (!codexCompatibilityAllowsUse(p.compatibility)) return refuse('cli-unavailable', CLI_TOO_OLD)
    try {
      const check = await verifyCodexExecutable(p.identity, deps.executablePorts)
      if (!(check && check.ok && typeof check.executable === 'string')) return refuse('cli-unavailable', CLI_CHANGED)
      let now: CodexDiscovery | null
      try { now = deps.proven() } catch { now = null }
      if (!sameExecutable(p, now) || !codexCompatibilityAllowsUse(now.compatibility)) return refuse('cli-unavailable', CLI_CHANGED)
      return { ok: true, executable: check.executable }
    } catch {
      return refuse('cli-unavailable', CLI_CHANGED)
    }
  }

  /** The realm's home and ownership, from the looked-up record. Anything odd
   *  about the reference or the record -- a throwing getter included -- is
   *  `realm-unavailable`. */
  async function locate(ref: RealmRef, use: RealmUse): Promise<{ ok: true; home: string; ownership: RealmOwnership; userHome: string | null } | Refusal> {
    try {
      const id = ref && typeof ref === 'object' ? (ref as { authRealmId?: unknown }).authRealmId : undefined
      if (typeof id !== 'string' || !id) return refuse('realm-unavailable')
      const found: CodexRealmLookup = await deps.lookupRealm({ authRealmId: id }, use)
      if (!found || found.ok !== true || !found.realm || found.realm.id !== id || !found.roots) return refuse('realm-unavailable')
      const ownership = found.realm.ownership
      if (ownership !== 'conductor-managed' && ownership !== 'external-default') return refuse('realm-unavailable')
      if (found.roots.externalConflict === true) return refuse('external-overlap')
      const where = codexRealmHome(found.realm, found.roots, pathApi)
      return where.ok ? { ok: true, home: where.home, ownership, userHome: found.roots.externalDefaultHome } : refuse('realm-unavailable')
    } catch {
      return refuse('realm-unavailable')
    }
  }

  async function prepare(ref: RealmRef, purpose: 'status' | 'login' | 'logout' | 'launch' | 'usage'): Promise<Ready | Refusal> {
    const where = await locate(ref, purpose)
    if (isRefusal(where)) return where
    const ownership = where.ownership
    let fsid: CodexRealmIdentity
    try { fsid = deps.realmIdentity(where.home) } catch { return refuse('realm-unavailable') }
    if (!fsid || fsid.isDirectory !== true || typeof fsid.canonical !== 'string' || !(await ownRealPath(fsid.canonical, where.home))) return refuse('realm-unavailable')
    const exe = await currentExecutable()
    if (!exe.ok) return exe
    // Every run in a managed folder, a sign-out included (review round 2):
    // the CLI loads a .env there whatever it was started for.
    if (ownership === 'conductor-managed') {
      let present: unknown
      try { present = deps.envFilePresent(where.home) } catch { present = true }
      if (present !== false) return refuse('realm-env-file')
    }
    let base: Env
    try { base = await deps.baseEnv() } catch { return refuse('not-started') }
    if (!base || typeof base !== 'object') return refuse('not-started')
    return { ok: true, home: where.home, canonical: fsid.canonical, ownership, lock: codexRealmLockKey(fsid.canonical, fsid.dev, fsid.ino), base, kills: [], userHome: where.userHome }
  }

  /** One run, from the executable re-verified for THIS run: `exe` is that
   *  check's answer (currentExecutable), made by the caller. The check waits
   *  for the lookup, so the caller makes it first and asks any last word of
   *  its own once it has answered; from there to the start of the CLI
   *  nothing is awaited here. A check that refused is answered as it is,
   *  and nothing starts. */
  async function run(r: Ready, exe: CheckedExecutable, op: CodexCliOperation, opts: Omit<CodexRunOptions, 'env'>, browser?: PrivateWindowProgram | null): Promise<CodexRunResult | Refusal> {
    if (!exe.ok) return exe
    try {
      const cmd = codexCommandLine(exe.executable, op, platform, codexShellEnv(r.base, platform))
      if ('refused' in cmd) return refuse('not-started')
      // The sign-in guard: the app's own BROWSER for the browser sign-in
      // alone, where codexLoginBrowserEnv allows it; every other operation
      // runs under the allowlisted environment as it is.
      const env = codexCliEnv(r.base, r.home, platform)
      const out = await deps.run(cmd, { ...opts, env: op === 'login-browser' ? codexLoginBrowserEnv(env, browser, platform) : env })
      const kill = out && typeof out === 'object' ? (out as { killSettled?: unknown }).killSettled : undefined
      if (kill instanceof Promise) r.kills.push(kill.then(() => undefined, () => undefined))
      return out && typeof out === 'object' && !isRefusal(out) ? out : refuse('not-started')
    } catch {
      return refuse('not-started')
    }
  }

  /** CODEXID (2.1.3-beta.37): who a realm's ChatGPT sign-in names, as a
   *  result carries it, or nothing: only for a managed realm signed in with
   *  ChatGPT, only both ids together (with the email as the label when the
   *  registry keeps it whole), and never waiting past SIGN_IN_IDENTITY_MS.
   *  Never throws; nothing read is logged. */
  async function whoSignedIn(r: Ready, via: CodexLoginVia | undefined): Promise<Pick<AuthOperationResult, 'providerSubject' | 'providerAuthorityId' | 'providerLabel'>> {
    if (via !== 'chatgpt' || r.ownership !== 'conductor-managed' || typeof deps.signInIdentity !== 'function') return {}
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const bound = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), SIGN_IN_IDENTITY_MS) })
      const who: unknown = await Promise.race([Promise.resolve().then(() => deps.signInIdentity!(r.home)), bound])
      if (!who || typeof who !== 'object') return {}
      const { subject, authority, email } = who as { subject?: unknown; authority?: unknown; email?: unknown }
      if (typeof subject !== 'string' || typeof authority !== 'string') return {}
      return { providerSubject: subject, providerAuthorityId: authority, ...(typeof email === 'string' && email.length <= ACCOUNT_LABEL_MAX ? { providerLabel: email } : {}) }
    } catch {
      return {}
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  /** `mayStart`, when given, is the caller's rule for starting a CLI (a
   *  sign-in's): asked once the executable check has answered, and a no
   *  starts nothing. */
  async function readStatus(r: Ready, signal?: AbortSignal, mayStart?: () => boolean): Promise<Observed> {
    if (signal?.aborted) return { ...refuse('cancelled'), state: 'error' }
    const exe = await currentExecutable()
    // Checked last, just before the run: a check stopped while its
    // environment was prepared (a login shell's look-up) or while the
    // executable was looked up starts no CLI; one stopped while it runs is
    // stopped by the runner.
    if (signal?.aborted) return { ...refuse('cancelled'), state: 'error' }
    if (mayStart && !mayStart()) return { ...refuse('not-started'), state: 'error' }
    const out = await run(r, exe, 'status', { timeoutMs: STATUS_TIMEOUT_MS, ...(signal ? { signal } : {}) })
    if (isRefusal(out)) return { ...out, state: 'error' }
    if (out.timedOut) return { ...refuse('timed-out'), state: 'error' }
    if (out.spawnError) return { ...refuse('not-started'), state: 'error' }
    const s = parseCodexLoginStatus(out.exitCode, out.stdout, out.stderr)
    if (s.state === 'signed-in') return { state: 'signed-in', via: s.via }
    if (s.state === 'signed-out') return { state: 'signed-out' }
    return { ...refuse('status-unrecognised'), state: 'error' }
  }

  /** Hold the realm for one sign-in or sign-out; null when it is taken. */
  /** Take the realm's lock, then prove it is still the folder the lock is
   *  keyed on: prepare() awaited (the environment -- a login shell) after it
   *  read the folder's identity, and a folder removed and re-made in that gap
   *  would otherwise run under a dead key, beside a removal or a second
   *  sign-in. Nothing awaits between the hold and the re-read, so the real
   *  path read now must be exactly the one prepare() proved its own. */
  function holdRealm(r: Ready, mode: 'exclusive' | 'reader' = 'exclusive'): (() => void) | Refusal {
    const release = mode === 'reader' ? locks.holdReader(r.lock) : locks.hold(r.lock)
    if (!release) return refuse('busy')
    let same = false
    try {
      const now = deps.realmIdentity(r.home)
      same = !!now && now.isDirectory === true && typeof now.canonical === 'string' && now.canonical === r.canonical
        && codexRealmLockKey(now.canonical, now.dev, now.ino) === r.lock
    } catch {
      same = false
    }
    if (!same) {
      release()
      return refuse('realm-unavailable')
    }
    return release
  }

  /** Let go of a realm hold (and anything released with it) once every
   *  kill this operation's stopped runs left under way has finished: a
   *  stopped run returns at its settle bound, but a kill still reading a slow
   *  process table carries on, and the CLI may live until it ends -- a second
   *  sign-in, a sign-out or a folder removal must not run beside it. At once
   *  when no kill is under way. The runner bounds each kill's wait
   *  (CODEX_KILL_WORST_MS). */
  function releaseAfterKills(r: Ready, release: () => void): void {
    const letGo = () => { try { release() } catch { /* a release never breaks the operation */ } }
    if (!r.kills.length) { letGo(); return }
    void Promise.all(r.kills).then(letGo, letGo)
  }

  /** `b` is still found and is the same executable as `a`: every part of its
   *  identity, and the version. */
  function sameExecutable(a: CodexDiscovery, b: CodexDiscovery | null): b is CodexDiscovery {
    if (!b || b.state !== 'found' || b.version !== a.version || !a.identity || !b.identity) return false
    const x = a.identity
    const y = b.identity
    return x.path === y.path && x.size === y.size && x.mtimeMs === y.mtimeMs && x.ctimeMs === y.ctimeMs && x.dev === y.dev && x.ino === y.ino
  }

  /** The same executable, proved the same way: identity and version, and
   *  still one this app may use (usage track MP7 round 1, C-F1). */
  function sameProven(a: CodexDiscovery, b: CodexDiscovery | null): boolean {
    return sameExecutable(a, b) && codexCompatibilityAllowsUse(b.compatibility)
  }

  /** One helper run for readUsage, in a realm prepared and held. `exe` is
   *  the executable check readUsage made before its last words. */
  async function runUsageRead(r: Ready, exe: CheckedExecutable, version: string, signal: AbortSignal | undefined): Promise<AppServerVerdict> {
    const stop = new AbortController()
    const onAbort = () => stop.abort()
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    let io: CodexStdinWriter | null = null
    let grace: ReturnType<typeof setTimeout> | null = null
    const client = createAppServerUsageClient({
      send: (line) => { if (!io || !io.write(line)) throw new Error('stdin closed') },
      // The verdict closes stdin; the helper then has the grace period to
      // exit before its chain is killed (a cancel of the run).
      finish: () => {
        io?.end()
        if (!grace) { grace = setTimeout(() => stop.abort(), APP_SERVER_EXIT_GRACE_MS); (grace as unknown as { unref?: () => void }).unref?.() }
      },
      realmHome: r.home,
      platform,
      cliVersion: version,
      now: () => Date.now(),
    })
    const initTimer = setTimeout(() => {
      if (!client.verdict && !client.initialized) { client.ended('timeout'); stop.abort() }
    }, APP_SERVER_INITIALIZE_TIMEOUT_MS)
    ;(initTimer as unknown as { unref?: () => void }).unref?.()
    try {
      if (signal?.aborted) { client.ended('cancelled'); return client.verdict as AppServerVerdict }
      const out = await run(r, exe, 'app-server', {
        timeoutMs: APP_SERVER_READ_DEADLINE_MS,
        signal: stop.signal,
        maxOutput: APP_SERVER_MAX_LINE,
        onChunk: (text, stream) => { if (stream === 'stdout') client.receive(text) },
        openStdin: (w) => { io = w; client.begin() },
      })
      if (!client.verdict) {
        client.ended(isRefusal(out) ? 'spawn'
          : out.timedOut ? 'timeout'
            : signal?.aborted || out.stopped === 'cancel' ? 'cancelled'
              : out.spawnError ? 'spawn' : 'exit')
      }
      return client.verdict as AppServerVerdict
    } finally {
      clearTimeout(initTimer)
      if (grace) clearTimeout(grace)
      if (signal) signal.removeEventListener('abort', onAbort)
    }
  }

  /** CXF38 (ADR-052): one `codex debug models` run for readModels, in a realm
   *  prepared and held. `exe` is the executable check readModels made before
   *  its last words. The list is that version's only if, once the CLI has
   *  answered, discovery still names the file it captured: a file replaced
   *  meanwhile gives no list, as in the bundled read (model-catalogue.ts). */
  async function runModelsRead(r: Ready, exe: CheckedExecutable, pinned: CodexDiscovery, version: string, signal: AbortSignal | undefined): Promise<CodexModelsRead> {
    const no = (reason: string): CodexModelsRead => ({ ok: false, reason })
    if (signal?.aborted) return no('cancelled')
    const out = await run(r, exe, 'account-models', { timeoutMs: CODEX_ACCOUNT_MODELS_TIMEOUT_MS, maxOutput: CODEX_CATALOGUE_MAX_CHARS, ...(signal ? { signal } : {}) })
    if (isRefusal(out)) return no(out.code)
    if (out.timedOut) return no('timed-out')
    if (out.stopped || signal?.aborted) return no('cancelled')
    if (out.spawnError) return no('not-started')
    if (out.exitCode !== 0) return no('exit')
    if (out.truncated) return no('unreadable')
    const after = await currentExecutable()
    let same = false
    try { same = after.ok && sameExecutable(pinned, deps.proven()) } catch { same = false }
    if (!same) return no('executable-changed')
    const models = parseCodexModelCatalogue(out.stdout)
    return models ? { ok: true, version, models } : no('unreadable')
  }

  /** Nothing escapes as a rejection: an unexpected throw is a refusal. */
  async function guard<T extends AuthOperationResult>(body: () => Promise<T>, extra: Partial<T> = {}): Promise<T | (Refusal & Partial<T>)> {
    try { return await body() } catch { return { ...extra, ...refuse('not-started') } }
  }

  return {
    /** What a session or reviewer launch in this realm needs, proven now
     *  (plan A10): the canonical home, the executable setup proved and
     *  re-verified, the base environment, and no `.env` in a managed realm.
     *  Not a CLI run, so no realm lock: the caller's account lease keeps the
     *  folder from being removed. */
    async prepareLaunch(realm: RealmRef): Promise<LaunchPreparation | Refusal> {
      try {
        const r = await prepare(realm, 'launch')
        if (isRefusal(r)) return r
        const exe = await currentExecutable()
        if (!exe.ok) return exe
        return {
          ok: true, home: r.home, executable: exe.executable, baseEnv: r.base,
          realmEnv: { set: { CODEX_HOME: r.home } },
          sessionsDir: pathApi.join(r.home, 'sessions'),
          userHome: r.userHome,
        }
      } catch {
        return refuse('not-started')
      }
    },

    /** The realm's transcript folder for the Account usage page (usage track
     *  MP3) and the usage index (plan A13; MP9 round 1, B-F1): located as a
     *  launch locates it AND held to the launch's own
     *  canonical-home check (the realm's home, resolved, must be a folder at
     *  exactly its path: no junction or link), so usage reads nothing a
     *  launch would refuse. No CLI, no executable or environment check. Null
     *  when refused. */
    async usageSessionsDir(realm: RealmRef): Promise<string | null> {
      try {
        const where = await locate(realm, 'sessions')
        if (isRefusal(where)) return null
        let fsid: CodexRealmIdentity
        try { fsid = deps.realmIdentity(where.home) } catch { return null }
        if (!fsid || fsid.isDirectory !== true || typeof fsid.canonical !== 'string' || !(await ownRealPath(fsid.canonical, where.home))) return null
        return pathApi.join(where.home, 'sessions')
      } catch {
        return null
      }
    },

    /** WP2 PR 4, P4.4 (rows 55, 56): the realm's own log folder (`log/`,
     *  where codex-login.log always lands, and codex-tui.log unless log_dir
     *  moves it), memories folder (`memories/`) and settings file
     *  (`config.toml`, whose root-level log_dir may name another log
     *  folder), for the Memory page and the log folders in Settings, Debug
     *  Logging. Located exactly as usageSessionsDir locates the sessions
     *  folder, and held to the same canonical-home check, so nothing is shown
     *  from a home a launch would refuse. Paths only: nothing inside is read,
     *  made or checked here; each reader checks what it reads (no link, no
     *  `.git`, a local folder). No CLI. Null when refused. */
    async accountFolders(realm: RealmRef): Promise<{ logDir: string; memoriesDir: string; configFile: string } | null> {
      try {
        const where = await locate(realm, 'sessions')
        if (isRefusal(where)) return null
        let fsid: CodexRealmIdentity
        try { fsid = deps.realmIdentity(where.home) } catch { return null }
        if (!fsid || fsid.isDirectory !== true || typeof fsid.canonical !== 'string' || !(await ownRealPath(fsid.canonical, where.home))) return null
        return {
          logDir: pathApi.join(where.home, 'log'),
          memoriesDir: pathApi.join(where.home, 'memories'),
          configFile: pathApi.join(where.home, 'config.toml'),
        }
      } catch {
        return null
      }
    },

    /**
     * Usage track MP7 (ADR-022; the owner's scoped WP1.41 exception): one
     * short-lived `codex app-server` read of a managed realm's allowance, and
     * nothing else. Only a CLI discovery proved at a version this app may use
     * (codexCompatibilityAllowsUse, as readModels: a Codex newer than the
     * tested range too, since 2.1.3-beta.45; never too-old or unknown), so
     * its answer is read strictly (app-server-client.ts); only a managed realm (this
     * computer's own Codex folder is never read); the realm's checks are a
     * status run's (canonical home, the executable re-verified, no `.env`),
     * CODEX_HOME is the realm, and the environment is the allowlisted one.
     * The executable discovery proved is captured once, and the helper
     * starts only if discovery still names that same executable and version
     * (still usable), asked once the run's own executable check has
     * answered (that check waits for the lookup) and in the same turn as
     * the spawn; the helper must then report that version itself.
     * The realm is held with its sign-in lock (as a sign-in or sign-out
     * holds it): a status check still runs beside the read, while a sign-in,
     * a sign-out or a folder removal meeting it is refused as busy (the
     * accounts service stops a read and waits for it before any of those,
     * MP8). A read may refresh the realm's sign-in, as Codex does when it
     * runs, so nothing that changes the sign-in may run beside it. The
     * client (app-server-client.ts) sends
     * exactly initialize, initialized and account/rateLimits/read, and
     * requires the helper to name this realm. After its verdict it closes
     * stdin; the helper then has APP_SERVER_EXIT_GRACE_MS to exit before its
     * process chain is killed, and the whole run is bounded by
     * APP_SERVER_READ_DEADLINE_MS (the `initialize` answer by
     * APP_SERVER_INITIALIZE_TIMEOUT_MS). The realm hold is let go only once
     * the chain has ended. One helper at a time. Any failure fails closed:
     * the caller shows the last-seen reading. Never rejects.
     */
    async readUsage(realm: RealmRef, opts: CodexUsageReadOptions = {}): Promise<CodexUsageRead> {
      const refused = (reason: string): CodexUsageRead => ({ ok: false, kind: 'refused', reason })
      try {
        const signal = opts?.signal
        if (signal?.aborted) return refused('cancelled')
        // Captured once: the executable this read is for.
        let p: CodexDiscovery | null
        try { p = deps.proven() } catch { p = null }
        const version = p && p.state === 'found' && typeof p.version === 'string' ? p.version : null
        if (!p || !version || !codexCompatibilityAllowsUse(p.compatibility) || !codexCompatibilityAllowsUse(classifyCodexVersion(version))) return refused('version')
        const pinned = p
        if (usageReadRunning) return refused('busy')
        usageReadRunning = true
        let freed = false
        const free = () => { if (!freed) { freed = true; usageReadRunning = false } }
        // Once the run is handed to releaseAfterKills, only that lets the
        // helper slot go: never before its kills have settled.
        let handedOff = false
        try {
          const r = await prepare(realm, 'usage')
          if (isRefusal(r)) { free(); return refused(r.code) }
          if (r.ownership !== 'conductor-managed') { free(); return refused('external-realm') }
          const release = holdRealm(r, 'exclusive')
          if (isRefusal(release)) { free(); return refused(release.code) }
          // The executable is re-checked here, for this run. The check
          // waits for the lookup, so it comes before the last words: nothing
          // may be awaited between them and the spawn. A check that refused
          // is answered by the run, which then starts nothing.
          const exe = await currentExecutable()
          // The last words, asked with nothing awaited between them and the
          // spawn in runUsageRead: discovery still names the executable
          // captured above, at the same version, still supported (C-F1);
          // then the caller's (MP8: the account still closed, the provider
          // still on, its record still allowing a read).
          let same = false
          try { same = sameProven(pinned, deps.proven()) } catch { same = false }
          if (!same) { release(); free(); return refused('version') }
          let allowed = false
          // Required (MP8 round 2): no caller's last word, no helper.
          try { allowed = typeof opts.mayStart === 'function' && opts.mayStart() === true } catch { allowed = false }
          if (!allowed) { release(); free(); return refused('may-not-start') }
          let ended: () => void = () => {}
          const settled = new Promise<void>((resolve) => { ended = resolve })
          try { opts.onEnded?.(settled) } catch { /* the caller's hook never stops the read */ }
          try {
            return await runUsageRead(r, exe, version, signal)
          } finally {
            handedOff = true
            releaseAfterKills(r, () => { release(); free(); ended() })
          }
        } catch {
          if (!handedOff) free()
          return refused('not-started')
        }
      } catch {
        return refused('not-started')
      }
    },

    /**
     * CXF38 (2.1.3-beta.38, ADR-052): one `codex debug models` run (the
     * runner's constant `account-models`: no --bundled, no -c, --enable or
     * --disable) in a managed realm, for the models the account's own list
     * offers. It widens ADR-022 by this one read kind under its bounds 2 to 4,
     * exactly as readUsage holds them: only a managed realm (this computer's
     * own Codex folder is never read); the realm's checks are a status run's
     * (canonical home, the executable re-verified, no `.env`), the realm is
     * the run's home and the environment the allowlisted one; the realm is
     * held with its sign-in lock (the CLI builds its models manager with the
     * folder's sign-in, which it may refresh, and writes its own model cache
     * there); the executable discovery proved is captured once and the CLI
     * starts only if discovery still names it at the same version, asked
     * once the run's own executable check has answered; the caller's last
     * word (`mayStart`, required) is asked with nothing awaited between it
     * and the spawn; ONE helper at a time, shared with readUsage; bounded by
     * CODEX_ACCOUNT_MODELS_TIMEOUT_MS; the realm hold is let go only once the
     * process chain has ended. It runs on the versions readUsage runs on, a
     * too-new CLI too (codexCompatibilityAllowsUse): its output is the
     * bundled read's JSON, parsed by the same strict reader, and a shape it
     * does not read is no list. The output is untrusted. Never rejects.
     */
    async readModels(realm: RealmRef, opts: CodexUsageReadOptions = {}): Promise<CodexModelsRead> {
      const refused = (reason: string): CodexModelsRead => ({ ok: false, reason })
      try {
        const signal = opts?.signal
        if (signal?.aborted) return refused('cancelled')
        let p: CodexDiscovery | null
        try { p = deps.proven() } catch { p = null }
        const version = p && p.state === 'found' && typeof p.version === 'string' ? p.version : null
        if (!p || !version || !codexCompatibilityAllowsUse(p.compatibility)) return refused('version')
        const pinned = p
        if (usageReadRunning) return refused('busy')
        usageReadRunning = true
        let freed = false
        const free = () => { if (!freed) { freed = true; usageReadRunning = false } }
        let handedOff = false
        try {
          const r = await prepare(realm, 'usage')
          if (isRefusal(r)) { free(); return refused(r.code) }
          if (r.ownership !== 'conductor-managed') { free(); return refused('external-realm') }
          const release = holdRealm(r, 'exclusive')
          if (isRefusal(release)) { free(); return refused(release.code) }
          const exe = await currentExecutable()
          // The last words, with nothing awaited between them and the spawn
          // in runModelsRead: the same executable at the same version, still
          // one this app may use; then the caller's (required).
          let same = false
          try {
            same = sameProven(pinned, deps.proven())
          } catch {
            same = false
          }
          if (!same) { release(); free(); return refused('version') }
          let allowed = false
          try { allowed = typeof opts.mayStart === 'function' && opts.mayStart() === true } catch { allowed = false }
          if (!allowed) { release(); free(); return refused('may-not-start') }
          let ended: () => void = () => {}
          const settled = new Promise<void>((resolve) => { ended = resolve })
          try { opts.onEnded?.(settled) } catch { /* the caller's hook never stops the read */ }
          try {
            return await runModelsRead(r, exe, pinned, version, signal)
          } finally {
            handedOff = true
            releaseAfterKills(r, () => { release(); free(); ended() })
          }
        } catch {
          if (!handedOff) free()
          return refused('not-started')
        }
      } catch {
        return refused('not-started')
      }
    },

    status(realm, opts?: AuthStatusOptions) {
      return guard(async () => {
        const r = await prepare(realm, 'status')
        if (isRefusal(r)) return { ...r, state: 'error' as KnownAuthState }
        // A reader: beside a sign-in, never during a folder removal.
        const release = holdRealm(r, 'reader')
        if (isRefusal(release)) return { ...release, state: 'error' as KnownAuthState }
        try {
          const s = await readStatus(r, opts?.signal)
          if (s.state === 'error') return s
          return s.state === 'signed-in' ? { ok: true, state: s.state, credential: credentialOf(s.via), ...await whoSignedIn(r, s.via) } : { ok: true, state: s.state }
        } finally {
          releaseAfterKills(r, release)
        }
      }, { state: 'error' as KnownAuthState }) as Promise<{ state: KnownAuthState } & AuthOperationResult>
    },

    logout(realm, opts?: AuthLogoutOptions) {
      return guard(async (): Promise<AuthOperationResult> => {
        const r = await prepare(realm, 'logout')
        if (isRefusal(r)) return r
        if (r.ownership !== 'conductor-managed' && opts?.acknowledgeExternalRealm !== true) return refuse('external-ack-required')
        const release = holdRealm(r)
        if (isRefusal(release)) return release
        try {
          const out = await run(r, await currentExecutable(), 'logout', { timeoutMs: LOGOUT_TIMEOUT_MS })
          if (isRefusal(out)) return out
          // A failure after the CLI ran says so (ran): whatever the read-back
          // then gave, the realm may have changed (review round 3, C3).
          if (out.timedOut) return { ...refuse('timed-out'), ran: true }
          if (out.spawnError) return refuse('not-started')
          // The verdict is the realm's state afterwards, not logout's exit code.
          const s = await readStatus(r)
          if (s.state === 'signed-out') return { ok: true, state: 'signed-out' }
          if (s.state === 'signed-in') return { ...refuse('still-signed-in'), state: 'signed-in', credential: credentialOf(s.via), ran: true }
          return { ...refuse(s.code, s.message), ran: true }
        } finally {
          releaseAfterKills(r, release)
        }
      })
    },

    login(realm, method: AuthMethod, input?: AuthLoginInput) {
      return guard(async (): Promise<AuthOperationResult> => {
        // The key first, whatever happens next -- even when the method is
        // wrong for it: a handle is single-use and a refusal must not leave it
        // parked.
        let key: string | null = null
        const handle = input ? input.secretHandle : undefined
        if (handle !== undefined && typeof handle !== 'string') return refuse('secret-unavailable')
        if (handle && deps.takeSecret) {
          try {
            const v = deps.takeSecret(handle)
            key = typeof v === 'string' ? v : null
          } catch {
            key = null
          }
        }
        const spec = loginSpec(method)
        if (!spec) return refuse('method-unsupported')
        if (method !== 'apiKey' && handle !== undefined) return refuse('method-unsupported')
        if (method === 'apiKey') {
          if (!deps.takeSecret) return refuse('secret-channel-unavailable')
          if (key === null) return refuse('secret-unavailable')
          key = normaliseApiKey(key)
          if (key === null) return refuse('secret-invalid')
        }
        const r = await prepare(realm, 'login')
        if (isRefusal(r)) return r
        // This computer's own home only with the user's acknowledgement (the
        // accounts service's in-place sign in again, design 9.2).
        if (r.ownership !== 'conductor-managed' && input?.acknowledgeExternalRealm !== true) return refuse('external-realm')
        const browser = spec.op === 'login-browser'
        if (browser && browserRunning) return refuse('browser-busy')
        const release = holdRealm(r)
        if (isRefusal(release)) return release
        if (browser) browserRunning = true
        const show = (t: string) => { try { input?.onOutput?.(t) } catch { /* the display never breaks the sign-in */ } }
        const secrets = key !== null ? [key] : []
        const display = { stdout: createCodexOutputRedactor(show, secrets), stderr: createCodexOutputRedactor(show, secrets) }
        // The caller's rule, asked again right before each CLI this sign-in
        // starts (AuthLoginInput.mayStart): a no after any wait starts nothing.
        const mayStart = () => { try { return input?.mayStart ? input.mayStart() === true : true } catch { return false } }
        try {
          if (!mayStart()) return refuse('not-started')
          const before = await readStatus(r, undefined, mayStart)
          if (before.state === 'signed-in') return { ...refuse('already-signed-in'), state: 'signed-in', credential: credentialOf(before.via), ...await whoSignedIn(r, before.via) }
          if (before.state !== 'signed-out') return refuse(before.code, before.message)
          if (!mayStart()) return refuse('not-started')
          // The sign-in guard: the private-window lookup for the browser
          // sign-in, on a system where the CLI is proven to take it, made
          // before the executable check so nothing is awaited between that
          // check and the start.
          const privateWindow = spec.op === 'login-browser' && CODEX_LOGIN_BROWSER_PROVEN[platform] === true ? await loginBrowserCommand(deps) : null
          // The executable check waits for the lookup: the rule is asked
          // once more after it, right before the CLI starts.
          const exe = await currentExecutable()
          if (!mayStart()) return refuse('not-started')
          const out = await run(r, exe, spec.op, {
            timeoutMs: spec.timeoutMs,
            signal: input?.signal,
            onOutput: (text, stream) => (stream === 'stderr' ? display.stderr : display.stdout).push(text),
            ...(key !== null ? { stdin: `${key}\n` } : {}),
          }, privateWindow)
          // A run that ended cleanly may show its last partial line; one that
          // was stopped, failed to start or was cut off may have been cut
          // mid-secret, so its partial line is dropped.
          const whole = !isRefusal(out) && !out.spawnError && !out.timedOut && !out.truncated && !out.stopped
          for (const d of [display.stdout, display.stderr]) { if (whole) d.flush(); else d.discard() }
          if (isRefusal(out)) return out
          // As for a sign-out: a failure after the CLI ran says so (ran), which
          // tells it from a try refused before the CLI started.
          const ran = out.spawnError ? {} : { ran: true }
          let failure: Refusal | null = null
          if (out.spawnError === 'cancelled') failure = refuse('cancelled')
          else if (out.timedOut) failure = refuse('timed-out')
          else if (out.spawnError) failure = refuse('not-started')
          else if (out.exitCode !== 0) failure = refuse('provider-refused')
          const after = await readStatus(r)
          if (!failure) {
            if (after.state === 'signed-in' && after.via === spec.expect) return { ok: true, state: 'signed-in', credential: credentialOf(after.via), ...await whoSignedIn(r, after.via) }
            // A check that could not run says why; one that ran and disagrees says so,
            // and when the realm is signed in, how (another kind of sign-in than
            // the one asked for is what the caller must record and compare).
            if (after.state === 'error') return { ...refuse(after.code, after.message), ...ran }
            return after.state === 'signed-in'
              ? { ...refuse('not-confirmed'), ...ran, state: 'signed-in', credential: credentialOf(after.via), ...await whoSignedIn(r, after.via) }
              : { ...refuse('not-confirmed'), ...ran, state: after.state }
          }
          if (after.state === 'signed-in') return { ...failure, ...ran, message: `${failure.message} ${SIGNED_IN_ANYWAY}`, state: 'signed-in', credential: credentialOf(after.via), ...await whoSignedIn(r, after.via) }
          return after.state === 'signed-out' ? { ...failure, ...ran, state: 'signed-out' } : { ...failure, ...ran }
        } finally {
          display.stdout.discard()
          display.stderr.discard()
          key = null
          // The browser slot too: a stopped sign-in's login server may still
          // hold the machine-wide callback port until its kill has finished.
          releaseAfterKills(r, () => { if (browser) browserRunning = false; release() })
        }
      })
    },
  }
}

// ---------------------------------------------------------------------------
// The display redactor for sign-in output.
// ---------------------------------------------------------------------------

/** A partial line that grows past this is withheld whole, because a secret
 *  could straddle wherever it were cut. A complete line of any length is
 *  shown, redacted. */
const MAX_LINE = 4096
/** Any run of this many characters of a known secret is redacted, so a secret
 *  split, cut or spliced by the output is still caught. */
const SECRET_FRAGMENT = 16

// CSI with its parameters; OSC, DCS, SOS, PM and APC up to their terminator;
// other two-byte escapes -- each in its 7-bit and 8-bit form, as whole units,
// so no escape leaves its payload behind inside a secret.
// eslint-disable-next-line no-control-regex
const ESCAPES = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[@-Z\\-_]|\x1b|\x9b[0-?]*[ -/]*[@-~]?|[\x90\x98\x9d\x9e\x9f][^\x07\x1b\x9c]*(?:\x07|\x9c|\x1b\\)?/g
// Then any control character left but tab (C1 included: U+009B is a CSI to a
// terminal), and every Unicode format character: the bidirectional controls
// that make displayed text read in another order, and the zero-width ones
// that can split a secret invisibly.
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g
const FORMAT = /\p{Cf}/gu

/** The distinct SECRET_FRAGMENT-character runs of a secret. */
function fragmentsOf(secret: string): ReadonlySet<string> {
  const out = new Set<string>()
  for (let i = 0; i + SECRET_FRAGMENT <= secret.length; i++) out.add(secret.slice(i, i + SECRET_FRAGMENT))
  return out
}

/** Replace every run of a secret of at least SECRET_FRAGMENT characters: one
 *  pass over the line, each window looked up in the secret's set -- linear in
 *  the line, whatever the secret looks like. */
function redactFragments(s: string, fragments: ReadonlySet<string>): string {
  if (!fragments.size || s.length < SECRET_FRAGMENT) return s
  const mask = new Uint8Array(s.length)
  let any = false
  for (let at = 0; at + SECRET_FRAGMENT <= s.length; at++) {
    if (fragments.has(s.slice(at, at + SECRET_FRAGMENT))) {
      mask.fill(1, at, at + SECRET_FRAGMENT)
      any = true
    }
  }
  if (!any) return s
  let out = ''
  for (let i = 0; i < s.length; i++) {
    if (!mask[i]) out += s[i]
    else if (i === 0 || !mask[i - 1]) out += '[REDACTED]'
  }
  return out
}

export interface CodexOutputRedactor {
  push(text: string): void
  /** Show a final partial line. Idempotent. */
  flush(): void
  /** Drop a final partial line unseen. Idempotent. */
  discard(): void
}

/** One stream's display redactor. Line-buffered: a line is shown only once it
 *  is whole, so a secret split across chunks is redacted like any other.
 *  Terminal escapes and control characters are removed (the output is
 *  untrusted display data), then the exact `secrets` given and any long run
 *  of them, then the app's secret and token patterns. `emit` receives whole
 *  lines ending in a newline. Give each stream its own: two streams through
 *  one buffer can splice a line of one into the middle of the other. */
export function createCodexOutputRedactor(emit: (line: string) => void, secrets: readonly string[] = []): CodexOutputRedactor {
  const exact = secrets.filter((s) => typeof s === 'string' && s.length >= 4)
  const fragments = exact.map(fragmentsOf)
  let buf = ''
  let dropping = false
  const send = (line: string) => { try { emit(line) } catch { /* the display never breaks the sign-in */ } }
  const clean = (line: string) => {
    let s = line.replace(ESCAPES, '').replace(CONTROLS, '').replace(FORMAT, '')
    exact.forEach((secret, i) => { s = redactFragments(s.split(secret).join('[REDACTED]'), fragments[i]) })
    return redactTokens(redactSecrets(s))
  }
  const line = (raw: string) => {
    if (dropping) { dropping = false; return }
    send(`${clean(raw)}\n`)
  }
  return {
    push(text) {
      if (typeof text !== 'string' || !text) return
      buf += text.replace(/\r/g, '')
      let nl = buf.indexOf('\n')
      while (nl >= 0) {
        line(buf.slice(0, nl))
        buf = buf.slice(nl + 1)
        nl = buf.indexOf('\n')
      }
      if (buf.length > MAX_LINE) {
        if (!dropping) send('[a very long output line was withheld]\n')
        dropping = true
        buf = ''
      }
    },
    flush() {
      const rest = buf
      buf = ''
      if (rest) line(rest)
      dropping = false
    },
    discard() {
      buf = ''
      dropping = false
    },
  }
}
