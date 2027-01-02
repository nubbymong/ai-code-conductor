// WP1 provider core (main): the provider package contract (design 7.1).
//
// A concrete provider package exports exactly one factory of this shape from
// its public entry point. Provider core and the composition root see
// providers only through it; nothing outside a package reaches into its
// internals (tests/wp1/dependency-boundaries.test.ts).
//
// The rule that keeps declarations honest: a capability may be declared
// `supported` or `experimental` only when the package exposes the operation
// object that backs it (CAPABILITY_OPERATION); registration fails otherwise.
// An operation that is not wired yet leaves its capability `unknown`.
import type { ProviderId } from '../../../shared/providers'
import type {
  ProviderCapabilities, CapabilityPlatform, RealmEnvPatch, AuthMethod, KnownAuthState, DiscoveryState, Compatibility,
  ManagedLaunchPreflightInput, ManagedLaunchPreflight, RealmKind, AuthRealm, ProviderUsageAllowance,
} from '../../../shared/providers'
import type { AllowanceCredits, AllowanceReading, UsageBucket } from '../../../shared/usage-types'
import type { SentinelFinding } from '../../../shared/sentinel-types'
import type { HarnessClaim, HarnessPriceBasis } from '../../../shared/providers/harness'
import type { SessionProvider } from '../types'
import type { LegacyAccountsPort } from './account-registry-store'
import type { LaunchLeaseKind } from './consumer-leases'
import type { ProviderAccountHomeOperations } from './account-home'

export interface DiscoveryResult {
  state: DiscoveryState
  /** Canonical resolved executable path, when found. Main-process only. */
  executable?: string
  version?: string
  compatibility: Compatibility
  /** Non-secret detail for the diagnostic surface ("probe failed: ..."). */
  detail?: string
  checkedAt: number
}

export interface InstallRecipe {
  id: string
  providerId: ProviderId
  /** A first install, or an update of an existing one. */
  purpose: 'install' | 'update'
  platform: CapabilityPlatform
  publisher: string
  sourceUrl: string
  /** Structured argv for a package manager, never interpolated with user
   *  data. Null for anything else: a vendor's installer script runs only as
   *  its documented line (`scriptUrl`), and a recipe the app only shows has
   *  nothing a careless caller could execute. */
  command: readonly string[] | null
  /** Exactly what the user is shown and may copy, character for character
   *  the provider's documented command. */
  displayCommand: string
  method: 'package-manager' | 'installer' | 'script'
  needsNetwork: boolean
  mayElevate: boolean
  /** Whether the app may run it, in a visible terminal after the user
   *  confirms its line, never on its own and never elevated. A package
   *  manager by its argv; a vendor's installer script (ADR-024, superseding
   *  design 8.4's show-and-copy rule for scripts) only as its documented
   *  line naming its fixed `scriptUrl`. False: shown and copied only. */
  autoRunAllowed: boolean
  /** A vendor's installer script the app may run: the one HTTPS address its
   *  documented line downloads the script from, written in code beside that
   *  line and copied from the publisher's own install docs. Main gives the
   *  recipe a line to type only when the documented line names exactly this
   *  address and no other (recipeRunLine), and the confirmation names its
   *  host. Absent on every other recipe. */
  scriptUrl?: string
  /** Its installer does not put the program's folder on PATH: after the run the app adds that folder to the person's
   *  PATH (install-folder-path.ts), and the setup says so before the line is run. */
  addsFolderToPath?: true
  /** Non-secret caveat shown beside the command. */
  note?: string
  /** Questions its installer asks in its terminal, and what the app answers when it runs the recipe itself
   *  (assistant-run.ts), each once: constants of the package. Never handed to the window. */
  answers?: readonly { readonly when: string; readonly send: string }[]
}

/** The folder below the user's home where the assistant's own installer puts its program, on each system it has
 *  one, as path segments. The lookups for the program ask it after the user's login shell, never before it
 *  (assistant-install-folder.ts). */
export interface ProviderInstallFolder {
  /** The program's plain file name. */
  readonly program: string
  readonly folders: Readonly<Partial<Record<'win32' | 'darwin' | 'linux', readonly string[]>>>
}

/** An opaque realm reference resolved inside the main process. */
export interface RealmRef { authRealmId: string }

/** Why an auth operation did not succeed, for a caller that acts on it
 *  (design 13) rather than on the message's wording. */
export type AuthFailureCode =
  | 'realm-unavailable'      // not resolvable, missing, or not at its canonical path
  | 'external-overlap'       // the external home overlaps (or cannot be shown not to overlap) the managed homes
  | 'cli-unavailable'        // not proven by setup, an unusable version, or changed since
  | 'realm-env-file'         // a managed realm holds a .env
  | 'busy'                   // another sign-in or sign-out holds this realm
  | 'browser-busy'           // another browser sign-in is running (its callback port is machine-wide)
  | 'already-signed-in'
  | 'external-realm'         // no sign-in into another client's home
  | 'external-ack-required'  // an external logout needs the user's acknowledgement
  | 'method-unsupported'
  | 'secret-unavailable'     // the handle expired or was already used: enter it again
  | 'secret-channel-unavailable' // no secret-entry channel here: choose another method
  | 'secret-invalid'
  | 'cancelled'
  | 'timed-out'
  | 'not-started'            // the CLI could not be run
  | 'provider-refused'       // the CLI ran and failed
  | 'not-confirmed'          // the realm's status afterwards does not agree
  | 'status-unrecognised'
  | 'still-signed-in'        // a logout left the realm signed in

/** How a signed-in realm is signed in, when the provider says: a provider
 *  account sign-in or an API key. Never the credential itself. */
export type AuthCredentialKind = 'account' | 'api-key' | 'unknown'

export interface AuthOperationResult {
  ok: boolean
  /** Set when `ok` is false. */
  code?: AuthFailureCode
  /** The realm's sign-in state as last observed, when the operation read it
   *  (also after a failure: a cancelled sign-in may have completed anyway). */
  state?: KnownAuthState
  /** Set with `state: 'signed-in'` when the provider says how. */
  credential?: AuthCredentialKind
  /** Redacted, user-safe message. Never contains tokens or full login URLs. */
  message?: string
  /** Provider-supplied stable subject + authority when observable (5.3). */
  providerSubject?: string
  providerAuthorityId?: string
  providerLabel?: string
  planLabel?: string
  /** A sign-out or a sign-in that did not succeed: its CLI ran (whatever
   *  followed). For a sign-out the realm may then have changed even when the
   *  result says why it could not be read back; for a sign-in it tells a
   *  failed run from a try refused before the CLI started. A cancelled sign-in
   *  does not say it ran, also when its CLI had started. */
  ran?: boolean
}

/** The CLI discovery last resolved, for a package whose update commands
 *  depend on how it was installed. Main-process only: never sent to the
 *  renderer. */
export interface InstalledCli {
  /** The canonical path of the executable discovery resolved. */
  executable?: string
}

/** One model the installed CLI offers in its own model picker (P3.9, row 39),
 *  with the reasoning levels the CLI lists for it (the
 *  Codex picker's effort list). `efforts` is absent when the CLI gives none. */
export interface ModelCatalogueEntry {
  id: string
  label: string
  efforts?: string[]
}

/** Why a model catalogue read gave no list (P3.9). */
export type ModelCatalogueFailureCode =
  | 'not-proven'           // discovery has not proven a CLI this run
  | 'unsupported-version'  // the proven CLI's version may not be used
  | 'executable-changed'   // PATH now resolves another file, or the file was replaced
  | 'not-started'          // the CLI could not be run
  | 'failed'               // it ran and failed, timed out or was stopped
  | 'unreadable'           // its output was not a list this app reads

/** The models the installed CLI offers, read from the CLI itself (P3.9),
 *  with the version that answered; or why there is no list. */
export type ModelCatalogueResult =
  | { ok: true; version: string; models: ModelCatalogueEntry[] }
  | { ok: false; code: ModelCatalogueFailureCode; detail: string }

/** The folders the assistant's own program makes in an account home for one run and throws away, links among them.
 *  The move of the first run's folder neither copies them nor stops on what is in them (first-run-folder.ts). */
export interface ProviderHomeThrowaway {
  /** The folder of the resources folder that holds this assistant's account homes, one folder each. */
  readonly homesDir: string
  /** Each throwaway folder by its exact place below one account home, as path segments. */
  readonly folders: readonly (readonly string[])[]
}

/** A program of a package's, ready for a terminal the app owns. `args` as one string is a whole command line, for
 *  Windows' cmd.exe. */
export interface FirstSignInCommand {
  readonly file: string
  readonly args: readonly string[] | string
  readonly env: Readonly<Record<string, string>>
}
/** What the app hands a package for its first sign-in on this computer. */
export interface FirstSignInRun {
  /** Runs the program in a terminal of the app's own until it ends, or until the person gives up ('stopped'). */
  terminal(command: FirstSignInCommand): Promise<'ended' | 'stopped' | 'not-started'>
}
/** How a package's first sign-in ended. `account`: who the program says is signed in, read after the sign-in, or
 *  absent where it names no one. */
export type FirstSignInResult = { outcome: 'signed-in'; account?: string } | { outcome: 'given-up' } | { outcome: 'failed' }

export interface ProviderSetupOperations {
  discover(): Promise<DiscoveryResult>
  /** The checks of the program (`discover`, whoever asked): how many have begun, and, while one runs, what settles
   *  when the newest has ended. A launch asked for meanwhile finds nothing proven: the accounts service waits for
   *  this and asks again. Absent: a launch of this package proves the program again itself, so a
   *  running check never gets it refused. */
  checks?(): { begun: number; over: Promise<void> | null }
  /** 2.1.3-beta.45: the package's own way of signing in on this computer while the app holds no account of this
   *  assistant. Absent: the app makes an account of its own and signs it in as Settings does. */
  firstSignIn?(run: FirstSignInRun): Promise<FirstSignInResult>
  /** `installed`: what discovery last resolved, so an update command updates
   *  that same install (the one sessions run). */
  installRecipes(platform: CapabilityPlatform, installed?: InstalledCli): readonly InstallRecipe[]
  /** The versions the app's managed flows support (P3.9: Sentinel names the
   *  range in a version finding). Absent: the package states no range.
   *  `maximumTested` absent: the package states no newest tested version, and
   *  Sentinel's Version check goes by the highest version it has checked. */
  readonly supportedVersions?: { minimum: string; maximumTested?: string }
  /** Sentinel's deterministic backstop for the installed version (the sentinel
   *  item of the harness checklist; HDEF39 PR 2): what the version alone says,
   *  with no AI. Sentinel asks the registry for it and calls no function of its
   *  own. Absent: the package states no floor of its own, and nothing is raised
   *  from the version alone. */
  readonly versionCheck?: ProviderVersionCheck
  /** Present when the CLI can list the models its own picker offers without
   *  a sign-in or the network (P3.9; the Codex model
   *  picker's list, and Sentinel's). It runs only the executable discovery
   *  last proved, in no account's folder. */
  modelCatalogue?(opts?: { signal?: AbortSignal }): Promise<ModelCatalogueResult>
  /** 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4): the
   *  install step a restart runs on this computer while an update is
   *  waiting. Absent: the CLI installs its own update, and a restart applies
   *  it with no install step (Claude Code). */
  readonly update?: ProviderLocalUpdate
}

/** What a package's backstop says of an installed version. Pure: it reads
 *  nothing and sends nothing. */
export interface ProviderVersionCheck {
  /** The findings `installed` raises. `onMachine`: the version is another
   *  machine's (its last Check), so words about this computer are left out. */
  raised(installed: string, where?: { onMachine?: boolean }): SentinelFinding[]
  /** The ids among `stored` (findings it raised before) whose cause `installed`
   *  has put right: the caller closes the open ones. */
  retired(stored: readonly SentinelFinding[], installed: string): string[]
}

/** 2.1.3-beta.34 (Restart session v2, D4 and D7): a CLI's update on this
 *  computer. Nothing here runs a shell: the argv is run as it is. */
export interface ProviderLocalUpdate {
  /** The newest stable release its publisher has out, read from the
   *  network; null when it did not read. */
  latestRelease?(): Promise<string | null>
  /** The updater's argv for the install discovery resolved, to `version`
   *  (a plain release number, shared/program-update.ts safeUpdateVersion);
   *  refused, with its state, for an install it has no updater for, or a
   *  version that is not a release. argv[0] is a program name or an
   *  absolute path. */
  argv(platform: CapabilityPlatform, installed: InstalledCli, version: string): readonly string[] | { refused: string }
  /** True where the running program's file is locked while it runs, so its
   *  session ends before the step (and a failed step starts it again on the
   *  version that is there). */
  endsFirst(platform: CapabilityPlatform): boolean
}

export interface AuthLoginInput {
  /** API key: a main-issued single-use handle, never the secret itself. */
  secretHandle?: string
  /** The sign-in process's output as it arrives, redacted and display-only. */
  onOutput?: (text: string) => void
  /** Cancels this sign-in, and nothing else. */
  signal?: AbortSignal
  /** Asked immediately before each CLI the sign-in starts up to and
   *  including the login itself (the status check first, then the login):
   *  false starts nothing more, and the sign-in ends 'not-started'. The
   *  caller's rule for whether the provider may run a CLI at all, read again
   *  after every wait. Once the login has run, its result is confirmed as
   *  before: stopping then would lose what it left in the realm. */
  mayStart?: () => boolean
  /** This computer's own home is signed in again in place only with the
   *  user's acknowledgement that it reaches every app using it (design 9.2,
   *  last paragraph). Without it a login there is refused. */
  acknowledgeExternalRealm?: boolean
}

/** A status check's options. */
export interface AuthStatusOptions {
  /** Stops the check: one no longer wanted starts no CLI, and one running
   *  is stopped (its answer is then an error, never a state). */
  signal?: AbortSignal
}

export interface AuthLogoutOptions {
  /** An external realm is shared with other local clients: logging it out
   *  needs the user's explicit acknowledgement of that wider effect (5.4). */
  acknowledgeExternalRealm?: boolean
}

export interface ProviderAuthOperations {
  status(realm: RealmRef, opts?: AuthStatusOptions): Promise<{ state: KnownAuthState } & AuthOperationResult>
  logout(realm: RealmRef, opts?: AuthLogoutOptions): Promise<AuthOperationResult>
  /** Browser/device flows run the genuine CLI in a Conductor surface; the
   *  api-key flow takes a one-shot non-TTY stdin pipe (9.2). Inputs are
   *  opaque handles, never the secret itself. */
  login(realm: RealmRef, method: AuthMethod, input?: AuthLoginInput): Promise<AuthOperationResult>
}

/** Why a realm folder operation did not succeed (design 13: a realm
 *  permission or path failure, an orphaned app-managed realm). */
export type RealmFolderFailureCode =
  | 'realm-unavailable'      // not resolvable in the registry
  | 'not-managed'            // an external home: the app never creates or removes it
  | 'lifecycle'              // not in a state that allows it (only a pending setup's folder)
  | 'resources-unavailable'  // the app's data folder cannot be resolved
  | 'overlaps-external'      // the external home overlaps (or cannot be shown not to overlap) the managed folders
  | 'unsafe-path'            // a link, junction or reparse point, or not where the app put it
  | 'permissions'            // it could not be made owner-only
  | 'timed-out'              // the check that makes it owner-only ran past its time limit twice: nothing read, not a refusal (beta.35)
  | 'busy'                   // a sign-in or sign-out holds the realm
  | 'credentials-present'    // a removal found a stored sign-in: sign out through the provider first
  | 'not-empty'              // an empty-only removal found something inside
  | 'unsafe-contents'        // a removal found a link, another volume or too much: nothing removed
  | 'changed'                // the folder changed while in use, and the operation stopped
  | 'too-large'              // a history copy found more than it carries over: nothing changed
  | 'cancelled'              // a history copy stopped on request
  | 'conversation-missing'   // a conversation copy found no transcript of it in the source realm
  | 'conversation-differs'   // a conversation copy found a transcript of it in the destination that went its own way: left as it is
  | 'io-failed'

export interface RealmFolderResult {
  ok: boolean
  code?: RealmFolderFailureCode
  /** User-safe; never a path. */
  message?: string
  /** prepare: the folder was made by this call (false: an earlier attempt's, re-verified). */
  created?: boolean
  /** remove: something was removed (false: it was already gone). */
  removed?: boolean
}

/** The app-managed folder behind a realm, for providers whose managed
 *  accounts each get one (design 5.4, 9.3). Main-process only; realms are
 *  named by opaque reference, never by path. */
export interface ProviderRealmFolderOperations {
  /** Create a pending setup's folder before any sign-in, or re-verify the one
   *  an earlier attempt left. */
  prepare(realm: RealmRef): Promise<RealmFolderResult>
  /** Remove a pending (abandoned) setup's folder: `empty-only` only when
   *  nothing is inside, `all` after proving the whole tree is plain files and
   *  folders inside the managed root. `all` proves the tree's SHAPE, not who
   *  wrote it. The caller signs the realm out through the provider first (a
   *  stored sign-in is refused, never deleted; one kept in an OS keyring is
   *  invisible here), and removes the folder BEFORE it abandons the setup,
   *  keeping the journal when this fails: the folder is only ever found
   *  through its realm record. `removed: false` means nothing was there.
   *  `holdsHistory`: a sign in again's replacement, which may hold the
   *  history carried over into it (copyHistory's bound, not the removal's). */
  remove(realm: RealmRef, opts: { contents: 'empty-only' | 'all'; holdsHistory?: boolean }): Promise<RealmFolderResult>
  /** A staged sign in again (design 9.2): copy an account's conversation
   *  history (the provider's session transcripts and its prompt history) from
   *  its realm in use into the replacement being set up, before the switch,
   *  so resume and usage keep the earlier conversations. Only plain files and
   *  folders on one volume, each at its own canonical path, bounded; nothing
   *  in the source changes; a file already in the replacement is never
   *  overwritten. It never holds the main process (asynchronous, a batch at
   *  a time). A file is carried over only when every name it has is one the
   *  app gave it (`earlier`: the account's earlier realms, compared only);
   *  others are `skipped`. `copied` counts the files carried over, `linked`
   *  those that became a second name of the same file. `signal` stops it at
   *  the next batch (cancelled). Absent: the provider keeps no such history. */
  copyHistory?(from: RealmRef, to: RealmRef, opts?: { earlier?: readonly RealmRef[]; signal?: AbortSignal }): Promise<RealmFolderResult & { copied?: number; linked?: number; skipped?: number }>
  /** A running session switched to another account of the same provider
   *  (P3.6, row 22): copy one conversation's transcript from the realm of the
   *  account it ran under into the realm of the account it moves to, so the
   *  respawn resumes it there. Each is an app-managed folder in use or the
   *  provider's own shared home (as every Claude profile shares one
   *  conversations folder); the source is only read. Both realm locks are
   *  held for the copy (no sign-in, sign-out or removal meanwhile); the
   *  caller holds a lease on both accounts. The transcript is found by the
   *  provider's own lookup in the source realm only, copied whole or not at
   *  all, bounded and never through a link. A new copy replaces nothing;
   *  the same transcript already there is `present`; an earlier copy that is
   *  exactly the start of it is replaced under its own name only by the
   *  whole copy (`extended`: another name of that file keeps what it had);
   *  one that went its own way is refused (`conversation-differs`).
   *  `current`: whether the caller still wants the copy, asked once both
   *  locks are held and before each step of the file work (no: `cancelled`,
   *  nothing left behind). Absent: the provider keeps no conversation a
   *  session could carry. */
  copyConversation?(from: RealmRef, to: RealmRef, conversation: { id: string; cwd?: string }, opts?: { current?: () => boolean }): Promise<RealmFolderResult & { carried?: 'copied' | 'present' | 'extended' }>
  /** An account of this provider was removed (archived): forget whatever the
   *  provider kept about its realm besides the folder (the marks of the
   *  conversations carried into it, ADR-023). Never throws; absent: nothing
   *  is kept. */
  forget?(ref: RealmRef): void
}

/** What a launch in a bound realm needs, proven at launch time (plan A10):
 *  main-process only, never sent to a renderer. */
export interface LaunchPreparation {
  ok: true
  /** The realm's home, canonical. */
  home: string
  /** The executable setup proved, re-verified now: the only path a launch
   *  may run -- never a second resolution. */
  executable: string
  /** The environment the launch starts from (the provider's operation base).
   *  The caller applies `realmEnv` through the package's own policy, which
   *  removes the ambient authority variables first. */
  baseEnv: Readonly<Record<string, string | undefined>>
  /** The realm selector, set last. */
  realmEnv: RealmEnvPatch
  /** Where the provider writes this realm's session transcripts. */
  sessionsDir: string
  /** The user's own home of the program, as this preparation found it: an account the app added takes the user's
   *  settings from it (ADR-068). Null where there is none, or where the launch's settings are not taken from it. */
  userHome: string | null
}

/** Launching sessions and reviewer invocations in a bound realm. The account
 *  lease the caller holds keeps the realm from being removed meanwhile, so
 *  this takes no realm lock and runs no CLI. */
export interface ProviderLaunchOperations {
  /** The kinds of launch this package prepares here. Data, so no provider
   *  name decides it: Claude prepares reviewer invocations only, because its
   *  sessions keep their own launch path (A12). The accounts service refuses
   *  any other kind before anything is chosen or leased. */
  readonly kinds: readonly LaunchLeaseKind[]
  prepare(realm: RealmRef): Promise<LaunchPreparation | { ok: false; code: AuthFailureCode; message?: string }>
  /** Why a reviewer invocation can never run in this realm on this platform
   *  (e.g. Claude on macOS: only the normal sign-in reviews), or null when
   *  nothing about the platform stops it. From the registry's own record:
   *  synchronous, no CLI. The accounts service asks it before a review tool
   *  is offered and before an account is made the reviewer, and shows the
   *  reason; `prepare` still refuses on its own. THROWS when it cannot tell:
   *  the service then offers nothing on that account, but clears nothing. */
  reviewRefusal?(realm: AuthRealm): string | null
  /** Where a realm writes its session transcripts (plan A13: what the usage
   *  index reads), or null when the realm cannot be located now or its home
   *  is not a folder at exactly its own path (usage track MP9 round 1: a
   *  home linked into another realm's is never read as its own). A path
   *  only: no CLI, no executable check. */
  sessionsDir(realm: RealmRef): Promise<string | null>
  /** WP2 PR 4, P4.4 (rows 55, 56): the realm's own folders the app shows the
   *  user (ProviderAccountFolders), or null exactly when sessionsDir would
   *  be: located the same way and held to the same canonical-home check.
   *  Paths only: no CLI, nothing read or made. Absent: the provider shows
   *  none (Claude keeps one memory store for every account, and its own log
   *  folder is the app's). */
  accountFolders?(realm: RealmRef): Promise<ProviderAccountFolders | null>
  /** ADR-025: before a launch that runs on THIS computer, the first start of
   *  the executable `prepare` returned, off the main thread, when this app
   *  run has not started that file yet (on Windows a new program's first
   *  start holds the start call while the OS checks it). The accounts service
   *  awaits it for a local launch only, never for an SSH one; it is a
   *  pre-start, never a gate: its outcome, or a throw, changes nothing.
   *  Absent: nothing is warmed. */
  warmFirstStart?(executable: string): Promise<unknown>
}

/** A realm's folders the Memory page and Settings, App log show (P4.4):
 *  main only, never sent to a renderer. What is read inside them is checked
 *  by the reader itself (no link, no `.git`, a local folder). */
export interface ProviderAccountFolders {
  /** Where the provider writes its own logs by default (Codex: `log/`, where
   *  the sign-in log always lands). */
  logDir: string
  /** Where the provider keeps the account's memories (Codex: `memories/`). */
  memoriesDir: string
  /** The settings file that may name another log folder (Codex:
   *  `config.toml`'s root-level `log_dir`). */
  configFile: string
}

/** One reviewer invocation (plan: provider review through MCP): a fresh,
 *  non-interactive process of the reviewing provider, run from a launch the
 *  accounts service prepared (kind `review`), in the reviewed project. */
export interface ReviewRunInput {
  /** From the prepared launch: the executable setup proved. */
  executable: string
  /** From the prepared launch: the realm's environment. */
  env: Readonly<Record<string, string>>
  /** The project under review: the process's working directory. */
  cwd: string
  /** The review request, handed to the process on stdin, never as argv. */
  prompt: string
  timeoutMs: number
  signal?: AbortSignal
  /** From the prepared launch: the reviewer account's realm, for a provider
   *  that also holds the account's own credentials while it runs (Claude). */
  realm?: RealmRef
  /** P3.9 round 1: `analysis` is a text-only run of a prompt that carries
   *  all its material (Sentinel's check of an update's notes): no tools, no
   *  project or user instructions, nothing the working folder holds. A
   *  package that cannot run one that way refuses it. Absent: a review. */
  purpose?: 'review' | 'analysis'
  /** The model the review runs on, one main
   *  took from its allow-list for the reviewing provider when the review was
   *  asked for (codex-review-mcp-tool.ts). The package checks it again before
   *  it is one argv element (Codex `-m <id>`, Claude Code `--model <id>`).
   *  Absent: the CLI's own default. A review on the session's machine
   *  carries it to the helper unchanged. */
  model?: string
  /** The reasoning effort, from main's
   *  allow-list as `model` is (Codex `-c model_reasoning_effort=<level>`,
   *  Claude Code `--effort <level>`). Absent: Codex's medium, Claude Code's
   *  own default. */
  effort?: string
}

export interface ReviewUsage {
  inputTokens: number
  cachedInputTokens: number
  outputTokens: number
}

/** `killSettled`: a run whose processes were still being ended when it
 *  settled (a stop whose kill was still under way, or a run that had exited
 *  while what it left was still being ended) says when that has finished,
 *  whatever its outcome; it never rejects. The caller holding the account's
 *  lease lets go only then. `reportedModels`:
 *  the models the CLI's own result names as having answered (Claude Code:
 *  its result's model usage), each a plain model name; absent when it names
 *  none, and then the review's footer says the model is not confirmed. */
export type ReviewRunResult =
  | { ok: true; text: string; usage?: ReviewUsage; killSettled?: Promise<void>; reportedModels?: readonly string[] }
  | { ok: false; code: 'timed-out' | 'cancelled' | 'failed' | 'no-output' | 'not-started'; message: string; usage?: ReviewUsage; killSettled?: Promise<void>; reportedModels?: readonly string[] }

export interface ProviderReviewOperations {
  run(input: ReviewRunInput): Promise<ReviewRunResult>
  /** 2.1.3-beta.21: a review on another machine, the one
   *  a remote session runs on. Absent: this provider's CLI does not review
   *  on another machine. */
  remote?: ProviderRemoteReview
}

/**
 * 2.1.3-beta.21: what a review on another machine takes
 * from the reviewing provider's package. Pure: nothing here starts a process
 * or reads a file. Core runs the CLI on the machine through the session
 * helper's one-shot run mode (src/main/remote-helper/review.ts), with the
 * machine's own sign-in, and names no flag or word of it; the package says
 * what its argv is and how its output and version read.
 */
export interface ProviderRemoteReview {
  /** The CLI's program word, as the machine's login shell finds it on PATH. */
  readonly program: string
  /** The oldest CLI version the app runs. */
  readonly minVersion: string
  /** The version a `<program> --version` line names, or null. */
  parseVersion(line: string): string | null
  /** 2.1.3-beta.30 (lane L8 part 1's fix round): the words after the program
   *  that print that line, for a machine whose probe reads no version (a
   *  Windows machine: its Check asks the CLI itself, through the session
   *  helper's run mode, in the model list read's fresh config folder).
   *  Absent: the version is not read there, and a review there is refused
   *  until a Check reads it. */
  readonly versionWords?: readonly string[]
  /** 2.1.3-beta.30 (lane L8 part 2, part 1's open point 4): the variable
   *  that names the fresh config folder that version read runs in, for a CLI
   *  with no model list read (whose own variable it uses otherwise): Claude
   *  Code's. Absent with no model list read: the version is not read there. */
  readonly versionConfigVariable?: string
  /** True for a version older than `minVersion`. */
  tooOld(version: string): boolean
  /** The review's argv after the program, for the model and effort main
   *  took from its allow-lists (ADR-031): the review constant and those two
   *  values, each one whole element, in the words the CLI of the machine's
   *  `version` takes, and what the machine's flavour adds (`machine`: a
   *  Windows machine, 2.1.3-beta.35). Refused for a value the package would
   *  not pass to its CLI. */
  args(choice: { model?: string; effort?: string }, machine?: { flavour?: 'posix' | 'windows'; version?: string | null }): readonly string[] | { refused: string }
  /** What the CLI printed on its standard output, read to the review; with
   *  `models`, the models its output names as having answered (2.1.3-beta.25
   *  plan phase 4: Claude Code's result does). */
  readOutput(stdout: string): { text: string | null; usage?: ReviewUsage; error?: string; dropped?: boolean; models?: readonly string[] }
  /** The read of the models the CLI's own picker lists, run on the machine
   *  in a fresh, empty config folder (the remote helper's `cliread` script):
   *  its words, and the variable that names its config folder. 2.1.3-beta.25
   *  plan phase 4: absent for a CLI with no such list (Claude Code), whose
   *  review on a machine takes this app's own model list. */
  readonly modelListRead?: { readonly words: readonly string[]; readonly configVariable: string }
  /** That read's output to its model list, or null when it is not one. */
  parseModelList?(stdout: string): ReadonlyArray<{ id: string; label: string; efforts?: readonly string[] }> | null
}

/** WP2 PR 4, P4.5 (row 57): one headless background run (a Cloud Agent): a
 *  fresh, non-interactive process of the provider, run from a launch the
 *  accounts service prepared (kind `background`), in the project. */
export interface BackgroundRunInput {
  /** From the prepared launch: the executable setup proved. */
  executable: string
  /** From the prepared launch: the realm's environment. */
  env: Readonly<Record<string, string>>
  /** The project: the process's working directory, never an argument. */
  cwd: string
  /** The task, handed to the process on stdin, never as argv. */
  prompt: string
  /** The New agent dialog's per-run "skip permission prompts" choice; the
   *  package maps it onto its own permission setting, and refuses a run it
   *  cannot map. Never kept. */
  skipPermissions: boolean
  /** The config's model and reasoning effort, as an interactive launch of it
   *  passes them; absent, the provider's own default. The package refuses a
   *  value it would not pass to a launch. */
  model?: string
  effort?: string
  signal?: AbortSignal
  /** Each reply the run makes, as it completes. Never throws into the run. */
  onText?: (text: string) => void
  /** The process's diagnostic output as it arrives, kept with the reply (a
   *  refused edit may show only there). Never throws into the run. */
  onDiagnostic?: (text: string) => void
}

/** `killSettled`: as ReviewRunResult's, whatever the outcome; the caller
 *  holding the account's lease lets go only then. `costUsd`: only when the
 *  model run is known and priced. */
export type BackgroundRunResult =
  | { ok: true; usage?: ReviewUsage; costUsd?: number; killSettled?: Promise<void> }
  | { ok: false; code: 'cancelled' | 'failed' | 'not-started'; message: string; usage?: ReviewUsage; costUsd?: number; killSettled?: Promise<void> }

export interface ProviderBackgroundOperations {
  run(input: BackgroundRunInput): Promise<BackgroundRunResult>
}

/** WP2 PR 4, P4.7 (row 68): the one text-only model run of an Insights
 *  report the app makes from an account's own sessions, from a launch the
 *  accounts service prepared (kind `background`). */
export interface InsightsRunInput {
  /** From the prepared launch: the executable setup proved. */
  executable: string
  /** From the prepared launch: the realm's environment. */
  env: Readonly<Record<string, string>>
  /** The empty folder the caller made for this run, never a project. */
  cwd: string
  /** The instructions and the material, handed over on stdin, never argv. */
  prompt: string
  signal?: AbortSignal
}

/** `killSettled`: as ReviewRunResult's, whatever the outcome; the caller
 *  holding the account's lease lets go only once it has settled. */
export type InsightsRunResult =
  | { ok: true; text: string; usage?: ReviewUsage; killSettled?: Promise<void> }
  | { ok: false; code: 'not-started' | 'failed' | 'timed-out' | 'cancelled' | 'no-output'; message: string; usage?: ReviewUsage; killSettled?: Promise<void> }

/** The package's report run, under its own deadline. Never rejects. */
export interface ProviderInsightsOperations {
  run(input: InsightsRunInput): Promise<InsightsRunResult>
  /** The sandbox one turn of the harness's own session record ran in, from
   *  that turn's settings; 'read-only' for one that could change nothing;
   *  null where the record does not say. */
  turnSandbox(turnContext: Record<string, unknown>): string | null
}

/** An account's allowance as a package reports it: provider-neutral buckets
 *  (the package keys and labels them), when they were reported, the plan's
 *  display name, and, when the provider reports them, the account's credits
 *  (a count, not money; ADR-023). No path or file name. A reading is windows
 *  (no kind: every reading today) or, for a harness whose allowance is a money
 *  budget or a monthly allowance, a budget with its `budget` (the weeklyUsage
 *  item of the harness checklist; ProviderUsageAllowance). A harness with no
 *  allowance gives a reading with no window, and a key paid per use is the
 *  accounts view's per-token status, not a reading. The accounts service
 *  carries the kind to the view; a view draws only the kinds it knows. */
export type UsageReading = {
  buckets: UsageBucket[]
  /** Epoch ms of the report; null when unknown. */
  readingAt: number | null
  planLabel: string | null
  /** Omitted (no key) when the reading carries none. */
  credits?: AllowanceCredits
} & ProviderUsageAllowance

/** A usage port's answer: `ok: false` when the realm is refused before
 *  anything is read (it cannot be located, or it fails the launch's own
 *  canonical-home check), else the reading, or null when there is none. */
export type UsageLookup = { ok: true; reading: UsageReading | null } | { ok: false }

/** A fresh read's answer (usage track MP8; ADR-022). `unsupported`: the
 *  provider's tool cannot answer it (kept until that tool changes);
 *  `transient`: it could not answer now (offline, a sign-in or backend
 *  error, a timeout, a cancel; `rateLimited` where the service said it is
 *  asked too often); `refused`: nothing was started (a rule
 *  said no). Every failure means: show the last-seen reading. */
export type UsageReadOutcome =
  | { ok: true; reading: UsageReading | null }
  | { ok: false; failure: 'unsupported' | 'transient' | 'refused'; rateLimited?: true }

/** A fresh read and the end of what it started: `ended` settles once every
 *  process the read started has ended and its hold on the realm is let go
 *  (at once when none started). Never rejects. */
export interface UsageReadResult {
  outcome: UsageReadOutcome
  ended: Promise<void>
}

export interface UsageReadOptions {
  /** Stops the read: a process already started is ended, its whole chain. */
  signal?: AbortSignal
  /** Asked right before a process would start, after every check that may
   *  wait: anything but `true` starts none (`refused`). */
  mayStart?: () => boolean
}

/** A package's per-account usage (usage track MP3; plan section 3). `live`
 *  and `lastSeen` only read: neither starts a process. The accounts service
 *  decides WHEN each may run (never for a provider that is off or not set up,
 *  never for an inactive or API-key account); these decide only where the
 *  figure comes from. All hold the realm to the same check a launch makes
 *  before reading anything. Never reject: anything unexpected is no reading. */
export interface ProviderUsageOperations {
  /** The newest allowance an open session in this realm reported, from
   *  memory only: no file and no process. */
  live(realm: RealmRef): Promise<UsageLookup>
  /** The last allowance in the realm's own session history: a bounded read of
   *  its transcripts only, nothing else in the realm. */
  lastSeen(realm: RealmRef): Promise<UsageLookup>
  /** `lastSeen` answers from memory the app holds: no file is read and no
   *  process started, so a caller that may read nothing can ask it too. */
  lastSeenHeld?: true
  /** A fresh reading of a closed account (usage track MP8; ADR-022): it
   *  starts the provider's own tool in the realm, so the accounts service
   *  asks for it only for an enabled, signed-in, managed account nothing
   *  uses, under an operation lease on it. Absent: the provider has none. */
  read?(realm: RealmRef, opts?: UsageReadOptions): Promise<UsageReadResult>
  /** CXF38 (2.1.3-beta.38, ADR-052): the models the ACCOUNT's own list
   *  offers, read by the provider's own tool in the realm of a closed
   *  account. It starts a process in the realm as `read` does, so the
   *  accounts service asks for it only under the same rule, lease, turn and
   *  last word (`mayStart`), after a usage read of that account. Absent: the
   *  provider has none. Never rejects. */
  readModels?(realm: RealmRef, opts?: UsageReadOptions): Promise<ModelListReadResult>
  /** 2.1.3-beta.42 (PARI42 PR 5, D36): a session that runs on this account somewhere else (a tab on a machine, in the account's own
   *  folder there) reports its allowance into the same in-memory figure an open session here does, so the account in use reads it
   *  back through `live`. `record` merges the report into the figure held (a limit by model another session reported stays) and
   *  `close` lets the session go (once), the figure with it when it was the last. Memory only: no file, no process. Null when the
   *  realm is refused by the same check `live` makes. Never rejects. Absent: the provider keeps no such figure. */
  tabSession?(realm: RealmRef): Promise<TabUsageSession | null>
}

/** One session's report of an account's allowance, from elsewhere (ProviderUsageOperations.tabSession). */
export interface TabUsageSession {
  record(reading: AllowanceReading): void
  close(): void
}

/** A fresh model list read and the end of what it started (CXF38): `ended`
 *  settles once every process it started has ended and its hold on the realm
 *  is let go (at once when none started). A refusal before any start is
 *  `not-started`. Never rejects. */
export interface ModelListReadResult {
  outcome: ModelCatalogueResult
  ended: Promise<void>
}

export interface ProviderRealmOperations {
  /** The exact environment patch for a bound realm (D1): Claude = the existing
   *  profile-home mechanism; Codex = CODEX_HOME. */
  realmEnvPatch(realm: RealmRef): RealmEnvPatch
}

/** One model's price, per million tokens. `cachedInputPer1M`: null when the
 *  model has no cached tier. */
export interface ModelPrice {
  inputPer1M: number
  cachedInputPer1M: number | null
  outputPer1M: number
  /** What a cache write costs, when the harness bills one (Claude Code's);
   *  absent: none, and Tokenomics counts none. */
  cacheWritePer1M?: number
}

/** A package's model prices, for Tokenomics (WP2 PR 4: reached through the
 *  registry, never by deep import). The live list is the part of the shared
 *  LiteLLM price list the package prices, held by the package; the static
 *  table ships with it. Pure apart from `setLive`. */
export interface ProviderPricingOperations {
  /** The file the package's live prices are saved in, in the app's config
   *  folder (a plain name): where Tokenomics keeps the day's copy. */
  savedAs: string
  /** Every priced model once: the live list's and the table's. */
  keys(): string[]
  /** A model's price: the live list's, else the table's, else null. */
  price(model: string): ModelPrice | null
  /** The rate cached input costs: the cached tier, else the full input rate. */
  cachedInputPer1M(p: ModelPrice): number
  /** The package's part of a fetched LiteLLM price list, checked. */
  parseList(all: unknown): ReadonlyMap<string, ModelPrice>
  /** A saved copy of that part, checked. */
  parseSaved(saved: unknown): ReadonlyMap<string, ModelPrice>
  /** That part as it is saved. */
  serialize(map: ReadonlyMap<string, ModelPrice>): unknown
  /** Replace the live list (null clears it). */
  setLive(map: ReadonlyMap<string, ModelPrice> | null): void
  /** A fetched list that holds none of the package's models is still taken
   *  and saved, so the day's window holds and the list is not fetched again
   *  on every call. Absent: such a list changes nothing (the live prices and
   *  the saved copy stay as they were). */
  takesEmptyList?: boolean
  /** What a model's price is, when it is not per token: a plan's allowance, or
   *  none at all (a local model), which are declared, so Tokenomics shows the
   *  token counts with no price and never a price of zero (the tokenomics item
   *  of the harness checklist; HarnessPriceBasis). Absent, or `perToken`: a
   *  price per million tokens, and a model with none known is unknown. The app
   *  does not read it yet: both shipped harnesses price every model per token. */
  basis?(model: string): HarnessPriceBasis
}

/** What one composition of the user's own settings gives (ADR-068). A log line may name the keys, never a value. */
export interface ComposedSettings {
  /** What the account's file shall hold; null: no file. */
  readonly text: string | null
  /** The keys left out, by name only. */
  readonly leftOut: readonly string[]
  /** The keys the account sets itself, by name only. */
  readonly own: readonly string[]
  /** Why nothing was taken: one sentence, with the line number where there is one; no path, no content. */
  readonly refused?: string
  /** With `refused`: which file it was about, and the line where there is one. `result`: both files read, and what
   *  the composition made of them did not, so nothing in either is the user's to mend. */
  readonly refusedAt?: { readonly file: 'user' | 'account' | 'result'; readonly line?: number }
  /** The keys this composition put in the account's file or changed there, by name only. */
  readonly brought?: readonly string[]
  /** Entries of the user's file that the program can not load a file with, by name only: left out, and the user is told. */
  readonly unloadable?: readonly string[]
  /** Entries taken out of the account's file together with settings the account had made on them, by name only. */
  readonly tookOwn?: readonly string[]
}

/** A group of the user's settings that the user may leave out of one account: the id the app keeps, and the words. */
export interface SettingsChoice {
  readonly id: string
  readonly label: string
  readonly help: string
}

/** The user's own instructions file of the program, as an account the app added on this computer holds it (#866). The
 *  account's copy is `file`; `readFirst` are the names of the user's own folder the program reads in its place, in that
 *  order, the first that is a file with text. */
export interface ProviderInstructionsFile {
  readonly file: string
  readonly readFirst?: readonly string[]
}

/** The user's own settings of the program, as an account the app added takes them (ADR-068). One object is the
 *  package's `settings` and its remote launch's accounts' `settings`, so what an account takes is one rule, here and
 *  on another machine. Nothing in it reads a disk, knows a machine or names an assistant: each package says the
 *  six members of its own program. */
export interface ProviderSettingsPart {
  /** The file's name, in the user's own folder of the program and in the account's. */
  readonly file: string
  /** The folder of the account's home on this computer that holds the account's file; '' for the home itself. Not
   *  used on another machine, where the account's folder is the home. */
  readonly accountFolder: string
  /** True: the account's file is the app's copy, written whole from the user's file. False: it is the program's own
   *  file, and the app keeps in it only the keys it brought. */
  readonly whole: boolean
  /** The user's instructions file of the program, which an added account takes on this computer (account-settings.ts);
   *  null: the program has none, or the app brings it another way. Every package answers. */
  readonly instructions: ProviderInstructionsFile | null
  /** The groups the user may leave out of one account; none: the account shows no switch. */
  readonly choices: readonly SettingsChoice[]
  /** What the account's file shall hold, given the user's file and what the account's file holds (null: none).
   *  Pure. The account's text is not used when `whole`. `leftOut`: the ids of the choices the user turned off for
   *  this account. */
  compose(user: string | null, account: string | null, leftOut?: readonly string[]): ComposedSettings
}

/** Managed-launch hardening a provider supplies for launches the APP owns.
 *
 *  Separate from `realms` on purpose. `realmEnvPatch` answers "which identity
 *  does this process use"; this answers "what does the host do so that nothing
 *  else can change that answer after the fact". */
export interface ProviderManagedLaunchOperations {
  /** The oldest CLI version on which this provider's host controls have been
   *  PROVEN. Not a guess at the oldest that might work: a floor of evidence. */
  readonly minimumCliVersion: string
  /** The authority-bearing keys a settings payload CONTAINS, canonically named
   *  and with no copy produced. For a file the app does NOT own -- a project's
   *  or a repository's -- where the only question is what the host control is
   *  suppressing. Separate from the settings part's compose because producing the
   *  sanitised TEXT is the expensive half and this caller discards it. */
  authoritySettingsKeys(raw: string): readonly string[]
  /** Report on one composed launch. A diagnostic, never the boundary. */
  preflight(input: ManagedLaunchPreflightInput): ManagedLaunchPreflight
  /** P3.9 round 3: the network settings (proxies, certificates) a settings
   *  file's `env` block sets, for a headless run that loads no settings file
   *  yet must still reach the provider: only the names the provider
   *  classifies as transport and keeps, canonically named, with plain string
   *  values. Pure: takes text, returns the variables. */
  transportSettingsEnv?(raw: string): Readonly<Record<string, string>>
}

export interface ProviderPackage {
  readonly id: ProviderId
  readonly displayName: string
  /** The existing runtime surface (spawn, telemetry, resume). Unchanged in WP1. */
  readonly session: SessionProvider
  readonly capabilities: ProviderCapabilities
  /** S2.7.3, the harness contract: the level this harness claims against the
   *  one checklist (src/shared/providers/harness.ts) and, for every item at or
   *  below it, how it is done (its own members, or a known gap
   *  by name). Judged by core/harness.ts harnessProblems; the conformance test
   *  holds every registered package to it. Not read at registration. */
  readonly harness: HarnessClaim
  /** Ambient authentication variables that could override the bound realm
   *  (D3). Removed from every managed launch before the realm patch is applied. */
  readonly ambientAuthVariables: readonly string[]
  /** Variables the provider's realm patch may set or unset (the realm
   *  selector plus what the existing mechanism already touches). */
  readonly ownedLaunchVariables: readonly string[]
  /** Present when the provider has managed-launch hardening to offer.
   *  Absent means the app applies no settings sanitiser, runs no project gate
   *  and enforces no CLI floor for it -- which is only honest while that
   *  provider has no app-owned settings file. */
  readonly managedLaunch?: ProviderManagedLaunchOperations
  /** Present when the user's own settings of the program reach an account the app added. The harness claim says so
   *  at each place (the checklist's settings item), or names the gap. */
  readonly settings?: ProviderSettingsPart
  /** The names of the files its program leaves at the top of a home folder it ran in when a write of its own did not
   *  finish or failed: normally a part-written file, but a program can keep the new content there after a failed write.
   *  Each the whole name, anchored, with no flags. The app does not bring one into an account home, and removes one there
   *  once it is thirty days old (leftover-sweep.ts). */
  readonly homeLeftovers?: readonly RegExp[]
  /** Where its own installer puts its program, when that folder is not always on the PATH a login shell builds. */
  readonly installFolder?: ProviderInstallFolder
  /** What its program makes in an account home for one run and throws away. */
  readonly homeThrowaway?: ProviderHomeThrowaway
  readonly setup?: ProviderSetupOperations
  readonly auth?: ProviderAuthOperations
  /** Present when the provider's accounts launch through the accounts
   *  service, for the kinds it lists: Codex sessions and reviews; Claude
   *  reviews only (its sessions keep their own launch path, A12). */
  readonly launch?: ProviderLaunchOperations
  /** Present when the provider can review a change for another provider's
   *  session (plan: provider review through MCP). */
  readonly review?: ProviderReviewOperations
  /** Present when the provider runs Cloud Agents through the accounts
   *  service (WP2 PR 4, P4.5): its launch kinds list `background`. Absent for
   *  a provider whose agents keep their own path (Claude Code's `claude -p`,
   *  cloud-agent-manager.ts). */
  readonly background?: ProviderBackgroundOperations
  /** Present when the app writes the provider's Insights report itself, from
   *  an account's own sessions (WP2 PR 4, P4.7): the report's model run.
   *  Absent for a provider whose own CLI writes its report (Claude Code's
   *  /insights, insights-runner.ts). */
  readonly insights?: ProviderInsightsOperations
  readonly realms?: ProviderRealmOperations
  /** Present when the package reports its accounts' allowances (the
   *  `account.usage` capability's backing): Codex, once the registry's realms
   *  are wired, and Claude Code, once the composition root hands it the
   *  usage figures (HDEF39 PR 2: `live` and `lastSeen` only, no fresh read of
   *  its own). Absent where the ports are not handed over. */
  readonly usage?: ProviderUsageOperations
  /** Present when the package prices its models for Tokenomics: its part of
   *  the shared price list and its table (Claude Code's registry table, the
   *  second harness's static one). Tokenomics reads every package's prices
   *  through it and holds none. */
  readonly pricing?: ProviderPricingOperations
  /** Who manages this package's accounts: the app's registry (which signs them in through `auth` and makes their
   *  folders through `realmFolders`), or the package itself (which keeps their homes, `accountHome`). The accounts
   *  service manages only accounts stated as the registry's. Registration refuses `realmFolders` without 'registry',
   *  `accountHome` without 'package', and 'package' without `accountHome`. Absent for a package with neither. */
  readonly accountsManagedBy?: 'registry' | 'package'
  /** Present when the provider's managed accounts each get an app-managed
   *  folder (Codex); absent for providers that keep their own (Claude). */
  readonly realmFolders?: ProviderRealmFolderOperations
  /** Present when the package keeps its accounts' homes itself (Claude Code's profile homes): which folders are its,
   *  and the environment of a start in one (account-home.ts). */
  readonly accountHome?: ProviderAccountHomeOperations
  /** Present when the provider keeps its own account store the registry must
   *  mirror (Claude's profiles.json during 2.1.1). Creating it does no I/O;
   *  only the registry store calls it. */
  readonly legacyAccounts?: LegacyAccountsPort
  /** Present when the provider has a default sign-in location of its own that
   *  other local clients share (Codex's ~/.codex). 2.1.1-beta.2 registered
   *  it, on the user's explicit choice, as a realm-only external account
   *  (design 6.3). Since O5 (2.1.1-beta.3, owner decision 2026-10-11) it is
   *  never registered: the spec stays so an account beta.2 registered keeps
   *  working. Absent: no such sign-in (Claude's accounts come from its
   *  legacy store). */
  readonly externalDefaultRealm?: ExternalDefaultRealmSpec
  /** Where the user's on/off for this provider is saved, and what no saved
   *  value means (A4): data, so no provider-name condition decides it. */
  readonly enablement?: ProviderEnablementSpec
}

export interface ProviderEnablementSpec {
  /** A boolean settings key: true is on, false is off. */
  readonly settingsKey: string
  /** What an absent value means: on, or not answered yet. */
  readonly absent: 'on' | 'undecided'
  /** A boolean settings key saved `true` when the user answers whether they
   *  use the provider. When declared, `settingsKey` counts only once it is
   *  saved: until then the preference is `absent`, whatever an earlier build
   *  saved (Codex: every user who updates chooses again, owner decision
   *  2026-09-26). Absent: `settingsKey` alone decides. */
  readonly answeredKey?: string
}

export interface ExternalDefaultRealmSpec {
  readonly kind: RealmKind
  /** The private identity's name: says the account is unverified. */
  readonly identityLabel: string
  /** The home's folder as the user may be shown it (the user's home
   *  shortened to ~), or null when there is none. Display only: never a way
   *  to reach the folder. */
  readonly displayHome?: () => string | null
}

/** Packages are created by the composition root, never at module load, so
 *  importing an entry point has no side effects and no import cycle can
 *  instantiate a provider early. */
export type ProviderPackageFactory = () => ProviderPackage
