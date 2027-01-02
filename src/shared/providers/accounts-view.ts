// WP2 commit 3: the Accounts surface's contract with the main process (design
// 5.6, 10, 11, 12, 13). Everything here crosses IPC, so everything here is
// renderer-safe BY CONSTRUCTION: opaque ids, states, labels and counts. No
// token, key, file path, pathRef, executable, environment value or provider
// subject ever appears in these shapes; the main process resolves all of
// those from the opaque ids and keeps them. Two exceptions, both display
// text only, never a way to reach anything: sign-in output
// (SignInOutputEvent), the provider CLI's own display text, redacted of
// secrets, shown to the user who started it -- it carries the login URL or
// device code they need and may name the account's folder; and
// ExternalDefaultView.home, the folder of the provider's own shared sign-in
// as the user may be shown it (`~/.codex`, or the CODEX_HOME folder with the
// user's home shortened to ~ and spoofable text stripped). No other part of
// that path, and no environment value, crosses with it.
import type { ProviderId } from '../types'
import type { AllowanceCredits, UsageBucket } from '../usage-types'
import type {
  AccountLifecycle, AuthMethod, KnownAuthState, OperationalState, IdentityAssurance, RealmLifecycle, DiscoveryState, Compatibility,
} from './model'
import type { CapabilityKey } from './capabilities'
import type { ServedModels } from '../model-registry'
import type { ProviderMigrationMarker, ProviderMigrationSkipReason, RegistryErrorCode, SetupJournalState, IdentityConflict } from './registry'

/** The user's durable yes or no for a provider, or nothing durable yet. */
export type ProviderPreference = 'on' | 'off' | 'undecided'

/** Sign-in methods a user can start from the Accounts surface. */
export type SignInMethod = 'browser' | 'device' | 'apiKey'
export const SIGN_IN_METHODS: readonly SignInMethod[] = ['browser', 'device', 'apiKey']
export const SIGN_IN_CAPABILITY: Readonly<Record<SignInMethod, CapabilityKey>> = { browser: 'auth.browser', device: 'auth.device', apiKey: 'auth.apiKey' }

export interface CapabilityView {
  enabled: boolean
  /** The surface must say "experimental" beside it. */
  labelExperimental: boolean
}

/** Machine-level provider state (5.6). Never the executable's path. */
export interface ProviderInstallationView {
  providerId: ProviderId
  displayName: string
  enabled: boolean
  preference: ProviderPreference
  discoveryState: DiscoveryState
  version?: string
  compatibility: Compatibility
  lastCheckedAt?: number
  /** Whether the provider's managed accounts can be added here (Claude's
   *  come from its own flows). */
  managedAccounts: boolean
  signInMethods: Readonly<Record<SignInMethod, CapabilityView>>
  status: CapabilityView
  logout: CapabilityView
  /** How much of the provider runs now: everything holding its accounts and
   *  what runs of it without an account lease. The count a switch-off is
   *  refused with, read afresh for every snapshot; after such a refusal main
   *  publishes a new snapshot each time it moves, until it is 0. */
  inUse: number
  /** Present when this provider reviews for the other provider's sessions:
   *  whether a review could be prepared now on the account side, and on
   *  which account. The review switches and the Conductor tools switch
   *  decide the offer as well; for Claude reviews this is the account check
   *  the offer makes. */
  review?: ReviewReadinessView
}

export interface ReviewReadinessView {
  ready: boolean
  /** The account a review would use: the reviewer default, else the
   *  provider default. Absent when there is none. */
  accountId?: string
  source?: 'reviewer-default' | 'provider-default'
}

export interface IdentityView {
  id: string
  friendlyName?: string
  colourKey: string
  groupId?: string
}

export interface GroupView {
  id: string
  name: string
  order: number
}

export interface AccountView {
  id: string
  providerId: ProviderId
  identityId: string
  lifecycle: AccountLifecycle
  isProviderDefault: boolean
  /** Reviewer invocations of this provider use it when a request names none. */
  isReviewerDefault: boolean
  /** The groups of the user's own program settings this account may leave out (ADR-068), in the program's own words,
   *  and whether each is on. Absent: none is offered for it. */
  settingsChoices?: Array<{ id: string; label: string; help: string; on: boolean }>
  authMethod: AuthMethod
  providerLabel?: string
  planLabel?: string
  lastKnownAuthState: KnownAuthState
  operationalState: OperationalState
  identityAssurance: IdentityAssurance
  lastAuthenticatedAt?: number
  lastValidatedAt?: number
  realmLifecycle: RealmLifecycle | 'missing'
  /** The provider's own default home, shared with other local clients. */
  external: boolean
  /** Nobody has vouched for who is signed in (realm-only): shown as
   *  unverified, never linked, and every launch needs an acknowledgement.
   *  Derived from the registry, never from the identity's name or colour. */
  unverified: boolean
  /** The provider's own id of who signs in is on record, so another person's sign-in can be told apart; the id itself
   *  is never sent. Absent: nobody is on record. */
  personOnRecord?: true
  /** Mirrored from the provider's own account list (Claude's profiles). */
  legacyLinked: boolean
  /** The provider's own id for this account when it is mirrored (Claude:
   *  the profile id), so a surface that lists the provider's own accounts
   *  can show each one's registry state. */
  legacyId?: string
  /** 2.1.3-beta.44: the models it is served, as far as the app knows (registryForAccount). Absent: not known. */
  servedModels?: ServedModels
  /** When it was archived; present only on an archived account. */
  archivedAt?: number
  /** A sign in again moved it to a new sign-in and the old one is still
   *  there (design 9.2), and why: `kept` -- the app does not remove it yet
   *  (not proven safe for the new one; archiving removes it); `unavailable`
   *  -- the provider cannot sign it out now; `failed` -- a removal did not
   *  finish, and a check of the sign-in tries again. Absent otherwise. */
  oldSignInLeft?: 'kept' | 'unavailable' | 'failed'
  /** A sign-in of this account runs now (its Sign in again). Absent otherwise. */
  signingIn?: true
  /** Its latest sign in again that ran did not sign it in, in this run of the
   *  app (until one does, or it is signed out). One refused before it started,
   *  or cancelled, does not count. Sign out is offered for it,
   *  though it reads signed out: a failed sign-in can leave a sign-in file
   *  that only the tool's own sign-out clears. */
  signInFailed?: true
  /** Sessions running on this account now. */
  runningSessions: number
  /** Reviewer invocations running on this account now. */
  runningReviews: number
  /** Everything holding the account: sessions, sign-ins, operations. */
  consumers: number
  /** Why this account cannot run this provider's reviews here. `platform`:
   *  it never can on this platform (Claude on macOS: only the normal
   *  sign-in). `unknown`: the app could not tell, so nothing is offered on
   *  it for now. Either way it cannot be made the reviewer. Absent when
   *  nothing about the platform stops it. */
  reviewRefusal?: ReviewRefusalView
}

const SENTINEL_CODEX: ProviderId = 'codex'

/** Whether Settings offers a Codex account for Sentinel's analysis (P3.9):
 *  one a review could run on unattended (active, not blocked, vouched for,
 *  nothing stopping reviews on this platform). One rule for the Settings
 *  select and for the main process: a saved choice that is not offered shows
 *  as the default in Settings, so the analysis treats it as no choice. */
export function sentinelCodexAccountOffered(a: AccountView): boolean {
  return a.providerId === SENTINEL_CODEX && a.lifecycle === 'active' && a.operationalState !== 'blocked' && !a.unverified && !a.external && !a.reviewRefusal
}

export interface ReviewRefusalView {
  reason: 'platform' | 'unknown'
  message: string
}

/** A reviewer choice the app cleared because that account can never run
 *  reviews on this platform. `message` is the platform rule; the surface
 *  says the earlier choice was cleared. Shown beside the reviewer line
 *  until a reviewer is chosen for the provider. */
export interface ReviewerNoticeView {
  providerId: ProviderId
  message: string
}

/** An account being set up, or one an interrupted setup left behind (9.3). */
export interface PendingSetupView {
  accountId: string
  providerId: ProviderId
  method: AuthMethod
  state: SetupJournalState
  external: boolean
  createdAt: number
  /** A sign-in for it is running now. */
  signingIn: boolean
  /** Its Discard runs now (signing it out, removing its folder). Absent otherwise. */
  discardRunning?: true
  /** A sign in again of this account, not a new one: it is finished by that
   *  sign in again, or discarded; never named as a new account. */
  replacesAccountId?: string
}

/** A provider's own default sign-in on this computer (6.3; Codex's
 *  ~/.codex). 2.1.1-beta.2 took it in on the user's explicit choice; since
 *  O5 (2.1.1-beta.3, owner decision 2026-10-11) it is never taken in, and
 *  this view only names its folder for an account beta.2 registered.
 *  `marker`: the answer recorded when it was, and any answer a development
 *  build's start-up check recorded. Whether the user
 *  must first say they use the provider is the provider's own preference
 *  ("not answered yet"), not this view's. */
export interface ExternalDefaultView {
  providerId: ProviderId
  marker?: { outcome: ProviderMigrationMarker['outcome']; reason?: ProviderMigrationSkipReason; at: number }
  /** The folder that sign-in lives in, as the user may be shown it: the
   *  user's home shortened to ~ (`~/.codex` when no CODEX_HOME is set, else
   *  the folder CODEX_HOME named when the app started). A display string
   *  only, never a way to reach it. Absent when main names none (a
   *  CODEX_HOME set but unusable, or no home folder): the surface then names
   *  no folder rather than guess one. */
  home?: string
}

export type RegistryModeView =
  | { mode: 'ready' }
  | { mode: 'recovery'; reason: 'unloaded' | 'unreadable' | 'invalid' | 'newer-schema' }
  | { mode: 'unavailable' }

/** A name or colour edited both here and in the provider's own account list
 *  since they last agreed (design 6.2). The registry value is kept until the
 *  user chooses. Values are display labels and palette keys only. */
export type IdentityConflictView = Pick<IdentityConflict, 'identityId' | 'field' | 'providerId' | 'legacyId' | 'legacyValue' | 'registryValue' | 'detectedAt'>

export interface AccountsSnapshot {
  /** Increases with every change the main process publishes. */
  revision: number
  registry: RegistryModeView
  providers: ProviderInstallationView[]
  identities: IdentityView[]
  groups: GroupView[]
  accounts: AccountView[]
  pendingSetups: PendingSetupView[]
  externalDefaults: ExternalDefaultView[]
  conflicts: IdentityConflictView[]
  reviewerNotices: ReviewerNoticeView[]
  /** 2.1.3-beta.43: accounts saved here for an assistant this version does not have: the name each was given and the assistant's id, both
   *  cleaned. Absent when there are none. */
  unavailable?: Array<{ name: string; assistant: string }>
}

/** Why an Accounts operation did not succeed. The surface acts on the code
 *  (design 13); the message is user-safe and never names a path. */
export type AccountsFailureCode =
  | RegistryErrorCode
  | 'invalid-request'          // the request did not validate at the IPC boundary
  | 'untrusted-sender'         // not the app's own window
  | 'registry-unavailable'     // no registry, or recovery mode
  | 'persist-failed'
  | 'unsupported'              // the provider does not offer this here
  | 'capability-disabled'      // unknown, or experimental and not enabled
  | 'provider-disabled'
  | 'provider-not-set-up'      // the user has not said they use the provider: nothing of it starts
  | 'provider-state-unknown'   // the saved on/off could not be read: nothing that starts a process runs
  | 'last-provider'            // at least one provider stays enabled
  | 'consumers'                // sessions or operations hold it: `consumers` says how many
  | 'in-use'                   // a live session the provider runs without a lease holds its own record (a Claude profile)
  | 'busy'                     // a sign-in or another change holds it
  | 'acknowledgement-required' // an external home's wider effect needs the user's yes
  | 'not-signed-in'
  | 'secret-unavailable'
  | 'sign-in-changed'          // the realm now holds another sign-in: reconcile it first (design 5.5)
  | 'review-unavailable'       // this account cannot run reviews here, or the app could not tell: the message says which
  | 'internal'                 // unexpected; the app log has the detail
  | 'conversation-uncertain'   // P3.6: the session's conversation could have been another session's, so a switch did not carry it
  | AuthOperationCode
  | RealmFolderCode

/** The provider auth codes the surface can see (mirrors the core contract). */
export type AuthOperationCode =
  | 'realm-unavailable' | 'external-overlap' | 'cli-unavailable' | 'realm-env-file' | 'browser-busy' | 'already-signed-in'
  | 'external-realm' | 'external-ack-required' | 'method-unsupported' | 'secret-channel-unavailable' | 'secret-invalid'
  | 'cancelled' | 'timed-out' | 'not-started' | 'provider-refused' | 'not-confirmed' | 'status-unrecognised' | 'still-signed-in'

/** The realm folder codes the surface can see (mirrors the core contract). */
export type RealmFolderCode =
  | 'not-managed' | 'resources-unavailable' | 'overlaps-external' | 'unsafe-path' | 'permissions' | 'credentials-present'
  | 'not-empty' | 'unsafe-contents' | 'changed' | 'too-large' | 'cancelled' | 'io-failed'
  | 'conversation-missing' | 'conversation-differs' | 'timed-out'

export type AccountsFailure = {
  ok: false
  code: AccountsFailureCode
  message: string
  /** With `consumers`: how many hold it. */
  consumers?: number
  /** With `consumers` from a lifecycle change: the app sessions whose
   *  sessions or reviews hold it (ids only), so the refusal can name them. */
  sessions?: string[]
  /** With `consumers` from a lifecycle change: how many holders belong to no
   *  named session (sign-ins, operations), for "and N more". */
  unnamed?: number
  /** The sign-in state the operation observed, when it read one. */
  state?: KnownAuthState
}

/**
 * P3.6 (row 22): a respawn of a session under another account whose
 * conversation did not come along whole (main's carry, pty:spawn): main's
 * reason in its own words, and what the launch actually did -- resumed the
 * conversation from a copy already in that account, or started a new one.
 * Absent when the conversation was carried and resumed, or there was none.
 */
export interface ConversationCarryNotice {
  code: AccountsFailureCode
  message: string
  resumed: boolean
}

export type AccountsResult<T extends object = object> = ({ ok: true } & T) | AccountsFailure

/** An install or update recipe as the surface shows it: the documented
 *  command to show and copy, never an argv. A recipe main allows to run also
 *  carries the one shell line to type for it (`runLine`). */
export interface InstallRecipeView {
  id: string
  providerId: ProviderId
  purpose: 'install' | 'update'
  publisher: string
  sourceUrl: string
  displayCommand: string
  method: 'package-manager' | 'installer' | 'script'
  needsNetwork: boolean
  mayElevate: boolean
  autoRunAllowed: boolean
  /** The installer leaves PATH alone, so after the run the app adds the program's folder to it; present only with a
   *  `runLine`. */
  addsFolderToPath?: true
  note?: string
  /** The exact line a Conductor terminal tab types to run this recipe, built
   *  by main for this computer's terminal shell: from a package manager's
   *  argv (on Windows it names npm.cmd, which PowerShell's execution policy
   *  does not block), or a vendor's installer command as documented (ADR-024);
   *  either way it ends the shell when the command ends. Present only for a
   *  recipe main allows to run; absent means show and copy only. Not what the
   *  user is shown: that is `displayCommand`, verbatim (the documented
   *  command, with npm named npm.cmd on Windows too). */
  runLine?: string
  /** For a vendor's installer script that has a `runLine`: the host it
   *  downloads the script from (`claude.ai`), which the confirmation names
   *  before anything runs. A script without it is not run. */
  downloadsFrom?: string
  /** Node.js was looked for and not found on this computer, and this is an
   *  npm command: it is offered to copy, not to run, until Node.js is found. */
  needsNode?: true
}

/** What a check that did not find a provider's CLI adds (main's
 *  install-folder-path.ts). Display text only, never a path the renderer
 *  could use: the folder as `%USERPROFILE%\.local\bin`, `%APPDATA%\npm` or
 *  `~/.local/bin`, a shell file with the home folder as `~`.
 *  - `add-to-path` (Windows): the publisher's installer (or npm, for Codex)
 *    put the tool in `folder`, which is not on PATH; the app can add it
 *    (addToPath).
 *  - `shell-profile` (macOS, Linux): the tool is in `folder`, which the login
 *    shell's PATH lacks; `line` is a command to run once that adds it to
 *    `file`. The app never edits that file.
 *  - `restart` (Windows): the tool is in a folder Windows' PATH names that
 *    this process could not take in; a restart of the app is what helps.
 *    `unresolved` when the tool was not seen, but an entry of Windows' PATH
 *    that this process did not start with names a %VARIABLE% it does not
 *    have, so its folder can be looked in only after a restart: a note a
 *    surface shows beside its own not-found words, never in their place.
 *    The only cases where a restart is advised. */
export type PathHintView =
  | { kind: 'add-to-path'; folder: string }
  | { kind: 'shell-profile'; folder: string; file: string; line: string }
  | { kind: 'restart'; unresolved?: true }

/** An account's allowance as the Account usage page shows it (usage track
 *  MP3; plan section 3). Views only: percentages, reset times, window labels,
 *  the time of the reading, the plan's name and, for an account that has
 *  them, its credits count (three validated fields; ADR-023). Never a path, a
 *  file name, a process detail or a credential.
 *  - `ok`: a reading is shown; `source` says where it came from.
 *  - `no-session-yet`: nothing has reported an allowance for this account.
 *  - `per-token`: an API-key account, billed per token: nothing is read.
 *  - `inactive`: parked: nothing is read.
 *  - `not-signed-in`: the registry says it is signed out; the last-seen
 *    reading, if any, comes with it.
 *  - `off`: the provider is off, not set up, or its setting could not be
 *    read: nothing is read (D5).
 *  - `error`: the account's realm cannot be used now. */
export type ProviderAccountUsageStatus = 'ok' | 'no-session-yet' | 'per-token' | 'inactive' | 'not-signed-in' | 'off' | 'error'
/** `live`: an open session's latest figure (memory only). `read`: a fresh
 *  read of a closed account (ADR-022; not built yet). `last-seen`: the last
 *  figure in the account's own session history, as of `readingAt`. */
export type ProviderAccountUsageSource = 'live' | 'read' | 'last-seen'

/** The kinds of allowance a usage reading can be (the weeklyUsage item of the
 *  harness checklist, src/shared/providers/harness.ts):
 *  - `windows`: a share used of windows that reset (the 5-hour and weekly
 *    windows), as every reading is today. A reading with no kind is this one.
 *  - `budget`: a money budget or a monthly allowance, an amount used of an
 *    amount allowed (`budget`).
 *  No allowance at all is not a third kind, because the two ways a view says it
 *  exist already: an account whose key is paid per use has the `per-token`
 *  status (nothing is read), and a harness that has no allowance (a local
 *  model) gives a reading with no window, which the view words as no limits.
 *  A view draws only the kinds it knows and never shows a kind it does not know
 *  as zero (ADR-042, an unknown window is never zero). The accounts service
 *  carries a reading's kind to the view, and the Usage cell draws `windows`
 *  (or none) and nothing for any other kind: drawing `budget` is not built (it
 *  waits for a mockup), and no harness gives one yet. */
export const PROVIDER_USAGE_KINDS = ['windows', 'budget'] as const
export type ProviderUsageKind = (typeof PROVIDER_USAGE_KINDS)[number]

declare const UNKNOWN_USAGE_KIND: unique symbol
/** A kind of allowance this build does not know (a later build's, or a package
 *  newer than the window): carried to the view by its name alone, so the view
 *  draws nothing for it. Only `unknownUsageKind` makes one, so the allowance
 *  type below holds it as a member of its own and no cast puts one in. */
export type ProviderUnknownUsageKind = string & { readonly [UNKNOWN_USAGE_KIND]: true }

/** `kind` as a kind this build does not know: a plain lower-case word that is
 *  not one of the kinds it knows; else null. */
export function unknownUsageKind(kind: unknown): ProviderUnknownUsageKind | null {
  if (typeof kind !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(kind)) return null
  return (PROVIDER_USAGE_KINDS as readonly string[]).includes(kind) ? null : (kind as ProviderUnknownUsageKind)
}

/** A money budget or monthly allowance: an amount used of an amount allowed. */
export interface ProviderUsageBudget {
  /** ISO-4217 currency (e.g. "USD"), or the allowance's own unit word. */
  currency: string
  /** Used so far, in major units. */
  used: number
  /** The amount allowed, or null when the program reports none. */
  limit: number | null
  /** When the budget resets, epoch ms, when the program says. */
  resetsAt?: number
}

/** What kind of allowance a reading is, and the budget only with the kind that
 *  has one: a reading is windows (no kind, or `windows`) or a budget (`budget`,
 *  with its `budget`), or a kind this build does not know (named alone), and
 *  never a budget beside another kind. A package gives it on its usage reading
 *  (UsageReading, src/main/providers/core/package.ts); the accounts service
 *  carries it to the view (allowanceOfReading), and no reading gives one yet. */
export type ProviderUsageAllowance =
  | { kind?: 'windows'; budget?: never }
  | { kind: 'budget'; budget: ProviderUsageBudget }
  | { kind: ProviderUnknownUsageKind; budget?: never }

export type ProviderAccountUsageView = {
  accountId: string
  providerId: ProviderId
  status: ProviderAccountUsageStatus
  source?: ProviderAccountUsageSource
  buckets: UsageBucket[]
  /** When the shown figure was reported, epoch ms. */
  readingAt?: number
  /** The plan's display name ("Plus", "Pro"), when known. */
  planLabel?: string
  /** The account's Codex credits, a count and not money, when the shown
   *  reading carries them; the key is omitted when it does not. */
  credits?: AllowanceCredits
  /** False for an account with no session open that main does not read afresh
   *  (accounts-service.ts usageReadable), so no Refresh is offered; the key is
   *  omitted otherwise. */
  readable?: false
} & ProviderUsageAllowance

/** A usage stream's answer: `off` streams nothing (D5); `accounts` is how
 *  many views were sent. */
export type ProviderUsageStreamResult = AccountsResult<{ provider: 'on' | 'off'; accounts: number }>

/** The private reply channel a usage stream sends its views on: this prefix
 *  and 24 lowercase hex characters (the preload's randomId), exactly. */
export const PROVIDER_USAGE_RESULT_PREFIX = 'providerAccounts:usageResult:'
export const PROVIDER_USAGE_RESULT_RE = /^providerAccounts:usageResult:[0-9a-f]{24}$/

/** Sign-in output, main -> the renderer that started it: the CLI's display
 *  text, redacted of secrets, display only. It carries the login URL or
 *  device code the user needs and may name the account's folder. */
export interface SignInOutputEvent {
  accountId: string
  text: string
  /** Set when the run moved on to a step with no output of its own (text
   *  is then empty): a sign in again carrying the account's earlier
   *  conversations over to the new sign-in. */
  phase?: SignInPhase
}

/** A step of a sign-in the dialog says in its status line. */
export type SignInPhase = 'carrying-history'

/** A sign in again's answer. `notCarriedOver`: earlier conversation files
 *  left in the old folder (each has another name the app did not give it). */
export type SignInAgainResult = { state: KnownAuthState; separateAccountId?: string; notCarriedOver?: number }

// --- Requests (validated again in the main process; these are only types) ---

export interface BeginSetupRequest { providerId: ProviderId; method: SignInMethod }
export interface SignInRequest { accountId: string; method: SignInMethod; secretHandle?: string }
/** Sign in again: `sameAccount` is the user's answer (design 9.2), required.
 *  `acknowledgeExternal` is no longer sent: this computer's own sign-in is
 *  retired and never signed in again here, and main refuses it before
 *  reading this field (O5, #196). Kept so an older caller still validates. */
export interface SignInAgainRequest extends SignInRequest { sameAccount: true; acknowledgeExternal?: true }
export type SetupIdentityChoice =
  | { mode: 'new'; friendlyName?: string; colourKey: string; groupId?: string }
  | { mode: 'link'; identityId: string }
export interface CompleteSetupRequest { accountId: string; identity: SetupIdentityChoice }
export interface LogoutRequest { accountId: string; acknowledgeExternal?: boolean }
export interface SetLifecycleRequest { accountId: string; lifecycle: AccountLifecycle; acknowledgeExternal?: boolean }
export interface UpdateIdentityRequest { identityId: string; friendlyName?: string | null; colourKey?: string; groupId?: string | null }
export interface SecretDeposit { handle: string; secret: string }
export interface ResolveConflictRequest { identityId: string; field: IdentityConflict['field']; providerId: ProviderId; legacyId: string; keep: 'registry' | 'legacy' }
/** `accountId: null` clears the choice: reviews then use the provider default. */
export interface SetReviewerDefaultRequest { providerId: ProviderId; accountId: string | null }
/** One group of the user's own settings, on or off for one account (ADR-068). */
export interface SetSettingsChoiceRequest { accountId: string; choice: string; on: boolean }

/** A secret handle: main-issued, single use, bound to one pending sign-in. */
export const SECRET_HANDLE_RE = /^sec-[0-9a-f]{32}$/
/** Longest secret the one-way channel accepts. */
export const SECRET_MAX = 4096
