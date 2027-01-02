// WP2 commit 3: the accounts service (design 5.6, 9.2, 9.3, 10, 11, 13; plan
// A4, A6, A11). The one place the Accounts surface's requests become registry
// changes and provider operations. Provider-neutral: it sees providers only
// through the package contract (setup, auth, realmFolders,
// externalDefaultRealm, capabilities), and a provider that does not offer an
// operation gets "unsupported" -- Claude keeps its own sign-in and account
// flows unchanged (A12).
//
// Rules it keeps:
// - Everything the renderer receives is a view: opaque ids, states, labels,
//   counts. No path, pathRef, executable, environment value, token, key or
//   provider subject leaves this module (the snapshot builder is the only
//   producer of renderer data, and it copies named fields only). One display
//   string is the exception: ExternalDefaultView.home, the provider package's
//   displayHome() (the external default's folder as the user may be shown
//   it, home shortened to ~, spoofable text stripped), never a way to reach
//   it; nothing else of that path or the environment goes with it.
// - Every change that could pull an account out from under a consumer reads
//   the consumer count under the registry lock that applies it; sign-out and
//   archive take the account exclusively for their whole run, so nothing can
//   start on it meanwhile.
// - Every lease this service takes is released in a finally: a failure, a
//   cancellation and a destroyed renderer all end the same way.
// - A failed provider operation changes only its own provider's records.
// - Capabilities gate every sign-in method, status and sign-out, on every
//   path that runs one (setup, completion, abandon, archive, reactivation,
//   adoption, reconcile): unknown is off; experimental is off until the
//   owner enables it for that provider. A provider switched off runs no CLI.
// - An archived account, or one whose realm is no longer active, runs
//   nothing: its record may name a home a live account now uses.
import {
  beginAccountSetup, abandonAccountSetup, commitAccountSetup, markSetupCredentialsWritten, markSetupDiscarding, createIdentity, updateIdentity,
  createGroup, renameGroup, deleteGroup, linkAccountIdentity, unlinkAccountIdentity, setAccountLifecycle, restoreArchivedAccount, setProviderDefault,
  recordAuthCheck, readingHeldByAnotherAccount, recordAccountPlan, reconcileAccountSignIn, resolveIdentityConflict, setReviewerDefault, setAccountSettingsChoice, chooseReviewerAccount, chooseSessionAccount,
  recordProviderMigration, resolveLaunchBinding, findAccount, findRealm, findIdentity, isLegacyLinked,
  beginAccountReauth, rebindAccountRealm, releaseReauthAsSetup, settleSupersededRealm, decideReauth, unsettledSupersededRealms, reauthJournalOf,
  earlierManagedRealms,
  resolveCapability, makeOpaqueId, providerRealmKind, isIdentityColourKey, asideAccountsOf,
  MANAGED_PATH_REF_PREFIX, CLAUDE_PROFILE_PATH_REF_PREFIX, EXTERNAL_DEFAULT_PATH_REF, SIGN_IN_METHODS, SIGN_IN_CAPABILITY, providerOffMessage, providerStateUnknownMessage,
  providerNotSetUpMessage, unknownUsageKind,
} from '../../../shared/providers'
import { IDENTITY_COLOR_KEYS } from '../../../shared/identity-colors'
import { stripSpoofableText } from '../../../shared/safe-text'
import type { FirstSignInAnswer, SignedInAs } from '../../../shared/first-setup'
import type { ServedModels } from '../../../shared/model-registry'
import type {
  ProviderId, ProviderRegistryDoc, RegistryResult, AuthMethod, KnownAuthState, AccountLifecycle, SessionBinding,
  CapabilityKey, CapabilityPlatform, ScopedCapabilityKey, ProviderPreference, SignInMethod, AccountsSnapshot, AccountsFailure,
  AccountsFailureCode, AccountsResult, AccountView, ProviderInstallationView, CapabilityView, PendingSetupView, ExternalDefaultView,
  SetupIdentityChoice, IdentityPatch, RegistryModeView, InstallRecipeView, CredentialClass, PathHintView,
  ResolveConflictRequest, SetReviewerDefaultRequest, SetSettingsChoiceRequest, ReviewerChoice, ReviewRefusalView, ReviewReadinessView, ProviderLaunchRefusal,
  ProviderAccountUsageView, ProviderUsageStreamResult, AuthRealm, SignInAgainResult, SignInPhase, ProviderAccount, ProviderUsageAllowance,
} from '../../../shared/providers'
import type { ProviderPackage, DiscoveryResult, AuthCredentialKind, AuthOperationResult, AuthLoginInput, InstallRecipe, InstalledCli, ExternalDefaultRealmSpec, RealmRef, TabUsageSession, UsageReading, UsageReadOutcome, ModelCatalogueResult, ProviderAccountFolders, ProviderSettingsPart, SettingsChoice, FirstSignInCommand, FirstSignInResult, FirstSignInRun } from './package'
import type { AccountRegistryStore, StoreResult } from './account-registry-store'
import type { ConsumerLeaseRegistry, AccountLease, LaunchLeaseKind } from './consumer-leases'
import { LAUNCH_LEASE_KINDS } from './consumer-leases'
import type { SecretHandleStore } from './secret-handles'
import { realmEnvForProvider } from './registry'
import { installRecipeView, recipeRunsNpm } from './recipe-run-line'
import { lowerAsciiLetters } from '../../../shared/profile-id'
// P4.6 (row 58): what an account holds outside its sign-in is cleared before it
// is archived, through a provider-neutral seam inside core (index.ts registers
// the owners at start through core's entry point).
import { prepareAccountArchive } from './archive-hooks'

export interface AccountsServiceDeps {
  /** The registry of the app's CURRENT resources directory, asked afresh
   *  for every operation (the runtime re-creates it when the directory
   *  changes). Null when there is none (nothing to manage). */
  store: () => AccountRegistryStore | null
  leases: ConsumerLeaseRegistry
  secrets: SecretHandleStore
  packages: () => readonly ProviderPackage[]
  /** The durable preference as the user last saved it. A throw means the
   *  saved setting could not be read: no answer, never a yes -- the last
   *  value read stands. */
  preference: (providerId: ProviderId) => ProviderPreference
  /** Owner-enabled experimental capabilities, provider-scoped. */
  experimentalEnabled?: () => readonly ScopedCapabilityKey[]
  platform: CapabilityPlatform
  /** 32 lowercase hex characters of fresh randomness. */
  randomHex: () => string
  /** Push an identity edit to the legacy store that mirrors it (Claude's
   *  profiles.json) now, rather than at the next start. */
  reconcileLegacy?: (providerId: ProviderId) => Promise<void>
  /** 2.1.3-beta.45: runs an assistant's own sign-in program in a terminal main owns, for its first sign-in on this
   *  computer (ProviderSetupOperations.firstSignIn), until it ends or `signal` aborts ('stopped'). Its lines go to
   *  `onLine` alone. Absent: the package is told its program did not start. */
  signInTerminal?: (providerId: ProviderId, command: FirstSignInCommand, opts: { signal: AbortSignal; onLine: (line: string) => void }) => Promise<'ended' | 'stopped' | 'not-started'>
  /** How much of a provider runs holding no account lease -- Claude's
   *  sessions, until its launch path takes one, and whatever else runs its
   *  CLI without one (the composition root decides what counts): a
   *  switch-off refuses while any runs. A throw counts as running (fail
   *  closed). */
  unleasedSessions?: (providerId: ProviderId) => number
  /** Whether a live session the provider runs without a lease holds the
   *  provider's own record of an account (Claude: a profile a session runs
   *  on). A mirrored account is then not made inactive or archived here,
   *  as the provider's own surface refuses it (design 5.3, WP1.16). A
   *  throw counts as in use (fail closed). */
  legacyRecordInUse?: (providerId: ProviderId, legacyId: string) => boolean
  /** A review or background run on an account ended, however it ended: it
   *  used the account's allowance with no session open (#904). The program's
   *  own id goes with it for an account its own list mirrors. */
  runEnded?: (account: { accountId: string; profileId?: string }) => void
  log?: (message: string) => void
  /** Brings the user's own settings of the program into an account before a program starts in it here (ADR-068):
   *  main's one reader and writer of that file. `leftOut`: the choices the user turned off for the account. Absent:
   *  nothing is brought. */
  bringSettings?(o: { part: ProviderSettingsPart; userHome: string; home: string; providerAccountId: string; displayName: string; leftOut: readonly string[]
    /** Whether the settings file goes too; the instructions file always does. */
    settings: boolean }): void
  /** Usage track MP8: the fresh reads' clock and pacing. Absent: the
   *  shipped values (tests shorten them). */
  usageReads?: { now?: () => number; gapMs?: number; reuseMs?: number; retryFloorMs?: number; settleMaxMs?: number; accountFolderRetryMs?: readonly number[] }
  /** Whether the registry's load has run, whatever came of it. Until it
   *  has, no registry (or one not loaded) means "not read yet"; after, it
   *  means none can be read. Absent: never settled. */
  registrySettled?: () => boolean
  /** Whether Node.js and npm are where an install tab's npm line would find
   *  them (owner decision D3). Asked for a recipe list that has an npm
   *  recipe; a throw counts as no answer, which marks nothing. Absent: never
   *  asked. */
  nodeToolsFound?: () => Promise<boolean>
  /** Brings this process's PATH up to date before a check the user asked for
   *  (owner decision D4): on Windows it appends the folders the registry's
   *  PATH holds now and the process does not, never dropping one, so a tool
   *  installed since the app started is found without a restart. A throw is
   *  ignored. Absent: nothing to bring up to date. */
  refreshPath?: () => Promise<unknown>
  /** Whether this computer is still in its first setup, whose page of assistants asks about every one of them: only
   *  then may a look (discover's version check, nothing else) run for one not answered for yet. Absent: never. */
  firstSetupAsks?: () => boolean
  /** What a check the user asked for adds when it did not find the CLI: the
   *  publisher's own install folder holds it but PATH does not name it, or a
   *  restart would help (main's install-folder-path.ts). Display text only.
   *  A throw counts as nothing to add. Absent: nothing is added. */
  pathHint?: (providerId: ProviderId) => Promise<PathHintView | undefined>
  /** "Add it to PATH for me": appends the publisher's install folder for the
   *  provider, which main computes itself, to the user PATH and to this
   *  process's PATH (Windows). Absent: the provider offers no such change. */
  addToPath?: (providerId: ProviderId) => Promise<{ outcome: 'added' | 'already'; unannounced?: true } | { outcome: 'refused' | 'failed'; message: string }>
  /** TEST SEAM ONLY. Since 2.1.1-beta.3 (owner decision 2026-10-11) the app
   *  never takes in a provider's own default sign-in (Codex's own folder):
   *  adoptExternalDefault and probeExternalDefault refuse ('unsupported')
   *  before anything is reserved, written or run. 2.1.1-beta.2 could register
   *  one, and those records keep working. True lets a test write such a
   *  record through the code beta.2 wrote it with. The composition root
   *  (src/main/provider-accounts.ts) never sets it, and
   *  provider-startup-no-adoption.test.ts proves its service refuses. It
   *  re-enables nothing else: Restore of such an archived account is
   *  refused with it on or off (changeLifecycle). */
  beta2ExternalAdoptionForTests?: boolean
}

/** Usage track MP8 (ADR-022, bound 7): the least time between two fresh
 *  reads, app-wide (one account after another). */
export const USAGE_READ_GAP_MS = 300
/** A fresh reading is shown again for this long without a read; a card's
 *  Retry reads again. */
export const USAGE_READ_REUSE_MS = 60_000
/** MP8 round 2 (C-M1): a card's Retry shows a fresh reading this young again
 *  rather than reading once more. */
export const USAGE_READ_RETRY_FLOOR_MS = 10_000
/** Transient failures in one stream after which the rest of it shows the
 *  last-seen readings without trying (offline). */
export const USAGE_READ_TRANSIENT_LIMIT = 3
/** The longest anything waits for a stopped read's process chain to end.
 *  The package bounds it itself (the Codex runner: CODEX_KILL_WORST_MS);
 *  past this, a package that never says goes on without it. */
export const USAGE_READ_SETTLE_MAX_MS = 60_000
/** CXF38 (2.1.3-beta.38, ADR-052): the least time between two reads of one
 *  account's own model list, which ride its usage reads. */
export const ACCOUNT_MODEL_LIST_SPACING_MS = 6 * 60 * 60_000
/** The longest Sentinel's Re-run waits for an account's model list read it
 *  asked for (its turn, the gap, the read itself); past it the check goes on
 *  with what is kept, and the read ends on its own. */
export const ACCOUNT_MODEL_LIST_WAIT_MS = 45_000

/** The usage index's list of account folders (sessionsRoots): a live
 *  realm whose folder cannot be found at that moment (its lookup throws or
 *  answers none) holds the list back, asked again after each of these
 *  pauses; after the last, the list goes without it and says so once. Never
 *  longer: the index must not wait for ever. */
export const ACCOUNT_FOLDER_RETRY_MS: readonly number[] = [250, 750, 2_000]
/** How long a launch waits for the check of its CLI before its caller is told it waits (a busy computer). */
export const LAUNCH_CHECK_SAID_AFTER_MS = 3_000
/** How often a launch asks again after a check of the CLI that was in its way (afterChecks). */
export const LAUNCH_CHECK_WAITS_MAX = 3

/** One fresh read of one account (MP8): joined by a second asker, stopped
 *  by a launch, sign-in, sign-out, archive or inactivate on it. `done`
 *  settles once its process chain has ended and its lease is let go. */
interface UsageReadRun {
  stop: AbortController
  outcome: Promise<UsageReadOutcome>
  done: Promise<void>
  /** The account's settle count when it began (settleUsageRead). */
  epoch: number
}

/** How a usage view may read (MP8): only the page's own asks read at all.
 *  `reuse`: a fresh reading under USAGE_READ_REUSE_MS old is shown again
 *  (a stream); a card's Retry reads again. `pass`: one stream's transient
 *  failures. `signal`: the stream stopped (the page closed, a newer stream). */
interface UsageReadMode {
  reuse: boolean
  /** MP8 round 2 (S1, ADR-022 bound 7): a fresh read may start only for the
   *  page's own asks (opening it, Refresh, a card's Retry). A window-focus
   *  reload or a registry change shows the live, kept or last-seen reading. */
  read: boolean
  pass?: { transient: number }
  signal?: AbortSignal
}

/** `p`, or nothing more to wait for once `ms` have passed. */
function boundedWait(p: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    ;(timer as { unref?: () => void }).unref?.()
    p.then(() => { clearTimeout(timer); resolve() }, () => { clearTimeout(timer); resolve() })
  })
}

/** `p`, or at once when `signal` aborts first. */
function untilAborted(p: Promise<unknown>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const onAbort = () => resolve()
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(() => { signal.removeEventListener('abort', onAbort); resolve() }, () => { signal.removeEventListener('abort', onAbort); resolve() })
  })
}

/** `ms`, or less when `signal` aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return untilAborted(new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    ;(timer as { unref?: () => void }).unref?.()
  }), signal)
}

/** A launch's hold on its account: an interactive session (commit 4) or a
 *  reviewer invocation (commit 5), bound the same way. */
export type LaunchLeaseResult =
  | { ok: true; lease: AccountLease; binding: SessionBinding; realmOnly: boolean; reviewer?: ReviewerChoice }
  | AccountsFailure

/** Everything a launch runs with, bound and held (plan A10): the lease the
 *  launch's end releases, the binding, and the provider's preparation. The
 *  environment already has the ambient authority variables removed and the
 *  realm selector set last; a caller adds only its own session variables. */
export type PreparedLaunchResult =
  | {
    ok: true
    lease: AccountLease
    binding: SessionBinding
    realmOnly: boolean
    reviewer?: ReviewerChoice
    home: string
    executable: string
    env: Record<string, string>
    sessionsDir: string
  }
  | AccountsFailure

/** One turn of the event loop: a stream lets the events that could stop it
 *  (a closed page, a newer stream, a switch-off) arrive between accounts. */
const yieldTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

/** The kind of credential a status reported, as the registry compares it. */
function observedCredential(credential: AuthCredentialKind | undefined): CredentialClass | undefined {
  return credential === 'account' || credential === 'api-key' ? credential : undefined
}

/** The subject and authority a provider's status reported, as given: the
 *  registry judges whether they are reliable (design 5.3). Neither when it
 *  reported none (Claude's today; Codex's for an API key sign-in, or one whose
 *  ID token did not read). CODEXID (2.1.3-beta.37): and the label it
 *  reported with them (Codex: the sign-in's email), which the registry
 *  records only where it blocks nothing. */
function subjectOf(r: AuthOperationResult): { providerSubject?: string; providerAuthorityId?: string; providerLabel?: string } {
  return {
    ...(typeof r.providerSubject === 'string' ? { providerSubject: r.providerSubject } : {}),
    ...(typeof r.providerAuthorityId === 'string' ? { providerAuthorityId: r.providerAuthorityId } : {}),
    ...(typeof r.providerLabel === 'string' ? { providerLabel: r.providerLabel } : {}),
  }
}

const FAIL_MESSAGES: Partial<Record<AccountsFailureCode, string>> = {
  'registry-unavailable': 'The account list is not available right now.',
  'unsupported': 'This provider does not offer that here.',
  'capability-disabled': 'That is not available for this provider yet.',
  'provider-disabled': 'This provider is turned off.',
  'provider-not-set-up': 'This provider is not set up yet. Set it up in Settings, Accounts.',
  'provider-state-unknown': 'This app could not read whether this provider is on, so nothing was started.',
  'last-provider': 'At least one provider must stay on.',
  'consumers': 'Sessions or operations are using this account.',
  'in-use': 'This account is in use by an open session. Close its sessions and try again.',
  'busy': 'Something else is using this account right now; try again when it finishes.',
  'acknowledgement-required': 'This sign-in is shared with other apps on this computer; confirm to continue.',
  'not-signed-in': 'This account is not signed in.',
  'secret-unavailable': 'The key was not received; enter it again.',
  'sign-in-changed': 'This account now holds a different sign-in than before. Review it in Accounts and confirm it before continuing.',
  'review-unavailable': 'This account cannot run reviews on this computer.',
  'realm-only': 'An unverified sign-in needs your confirmation each time, so it cannot be used unattended.',
  'not-found': 'That account or setup no longer exists.',
  'invalid-request': 'That request was not valid.',
}

/** A package's platform review rule for one realm (see reviewRefusalOf). */
type PlatformReviewRule = { kind: 'allowed' } | { kind: 'refused'; message: string } | { kind: 'unknown' }

/** A first sign-in under way: `own` when the package signs in its own way, `accountId` for the account the app made
 *  for one without. */
interface FirstSignInRunning {
  controller: AbortController
  senderId: number
  own: boolean
  accountId?: string
}

/** The account a first sign-in names, or that none was read. */
function signedInAs(name: string | undefined): SignedInAs {
  const clean = typeof name === 'string' ? stripSpoofableText(name, 200).trim() : ''
  return clean ? { checked: true, name: clean } : { checked: false }
}

function failure(code: AccountsFailureCode, message?: string, extra: { consumers?: number; sessions?: string[]; unnamed?: number; state?: KnownAuthState } = {}): AccountsFailure {
  return { ok: false, code, message: message ?? FAIL_MESSAGES[code] ?? 'That did not work.', ...extra }
}

/** A realm folder's failure code as the log says it (O6): a code is a short
 *  lower-case word or words joined by hyphens; anything else is not echoed. */
function folderFailureCode(code: unknown): string {
  if (code === undefined) return 'io-failed'
  return typeof code === 'string' && /^[a-z][a-z-]{0,39}$/.test(code) ? code : 'an unknown code'
}

/** Each launch kind in a refusal's words (WP2 PR 4, P4.5: a background run,
 *  a Cloud Agent, is named as one, never as a review). */
const LAUNCH_KIND_WORDS: Readonly<Record<LaunchLeaseKind, string>> = Object.freeze({
  session: 'a session',
  review: 'a review',
  background: 'a background run',
})

/** The launch kinds a package prepares, as it declares them; a declaration
 *  that is not a list of known kinds prepares nothing (fail closed). */
function launchKindsOf(p: ProviderPackage): readonly LaunchLeaseKind[] {
  const kinds: unknown = p.launch?.kinds
  return Array.isArray(kinds) ? kinds.filter((k): k is LaunchLeaseKind => (LAUNCH_LEASE_KINDS as readonly unknown[]).includes(k)) : []
}

/** Chain transitions; the first refusal is the result. */
function chain(doc: ProviderRegistryDoc, steps: ReadonlyArray<(d: ProviderRegistryDoc) => RegistryResult>): RegistryResult {
  let cur = doc
  for (const step of steps) {
    const r = step(cur)
    if (!r.ok) return r
    cur = r.doc
  }
  return { ok: true, doc: cur }
}

function methodFromCredential(credential: AuthCredentialKind | undefined, signedInWith: SignInMethod | undefined): AuthMethod {
  if (credential === 'api-key') return 'apiKey'
  // A provider-account sign-in: the flow this app ran, else the browser flow
  // (the CLI names the kind, not the flow) -- never "unknown", which would
  // leave the next check nothing to compare.
  if (credential === 'account') return signedInWith === 'device' ? 'device' : 'browser'
  return signedInWith ?? 'unknown'
}

const EXTERNAL_IDENTITY_COLOUR = 'slate-blue'

/** Refusals a sign-out gives before its CLI could run: they say nothing
 *  about the realm, which is as it was. */
const SIGN_OUT_NOT_RUN: ReadonlySet<string> = new Set(['realm-unavailable', 'external-overlap', 'cli-unavailable', 'realm-env-file', 'busy', 'external-ack-required', 'not-started'])

/** A legacy record, live or archived: linked to its provider's own store now,
 *  or on a home only a legacy record can own (a Claude profile's). The
 *  registry's own rule (isLegacyRecord, shared/providers/registry.ts), which
 *  it keeps module-private; restated here from the same two facts. Nothing
 *  signs such an account out or checks it on the service's own initiative. */
function legacyRecordOf(doc: ProviderRegistryDoc, account: ProviderAccount): boolean {
  if (isLegacyLinked(doc, account.id)) return true
  const ref = findRealm(doc, account.authRealmId)?.pathRef
  return typeof ref === 'string' && ref.startsWith(CLAUDE_PROFILE_PATH_REF_PREFIX)
}

/** What a sign-out left, to record: the state it read back; else, once it
 *  may have run, unknown (the account needs a check before it is trusted
 *  again: review round 2, L2-1); nothing when it never ran. A sign-out whose
 *  CLI ran (`ran`) may have changed the realm, whatever code its read-back
 *  then gave (review round 3, C3). */
function signOutLeft(out: AuthOperationResult): KnownAuthState | null {
  if (out.state === 'signed-out' || out.state === 'signed-in') return out.state
  if (out.ran === true) return 'unknown'
  return out.code !== undefined && SIGN_OUT_NOT_RUN.has(out.code) ? null : 'unknown'
}

/** A sign in again cancelled before its switch. */
const REAUTH_CANCELLED = 'The sign-in was cancelled. This account keeps its earlier sign-in.'

/** Why an old sign-in is still there (AccountView.oldSignInLeft). */
type OldSignInRule = 'removable' | 'kept' | 'unavailable'

interface SignInRun {
  controller: AbortController
  senderId: number
  /** The API-key handle this run will hand the package, if any. */
  handle?: string
}

/** A provider on/off the user chose here, held until the saved setting
 *  catches up -- or until the saved setting changes some other way. */
interface EnabledOverride {
  enabled: boolean
  /** The saved preference when the override was set. */
  savedAtSet: ProviderPreference
}

/** How often main looks again at a provider's in-use count after it refused
 *  to switch the provider off, until nothing holds it (watchInUse). */
export const IN_USE_WATCH_MS = 1000

/** What a reading says of the kind of allowance it is, as an account's usage
 *  view carries it (HDEF39 PR 2: the weeklyUsage item). No kind: none (every
 *  reading today). `windows`: kept, with no budget. `budget`: with its budget
 *  copied whole, when it is a plain used-of-allowed (a currency word and
 *  finite amounts), else neither (a malformed budget is no budget, and no
 *  kind that needs one). A kind a later build adds is carried by its name
 *  alone, so the window that does not know it draws nothing for it; never
 *  read as windows, and never as zero (ADR-042). */
function allowanceOfReading(r: UsageReading): ProviderUsageAllowance {
  const kind: unknown = r.kind
  if (kind === undefined) return {}
  if (kind === 'windows') return { kind: 'windows' }
  if (kind === 'budget') {
    const b: unknown = r.budget
    if (typeof b !== 'object' || b === null) return {}
    const { currency, used, limit, resetsAt } = b as Record<string, unknown>
    if (typeof currency !== 'string' || currency.length === 0 || currency.length > 32) return {}
    if (typeof used !== 'number' || !Number.isFinite(used)) return {}
    if (limit !== null && (typeof limit !== 'number' || !Number.isFinite(limit))) return {}
    if (resetsAt !== undefined && (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt))) return {}
    return { kind: 'budget', budget: { currency, used, limit, ...(resetsAt !== undefined ? { resetsAt } : {}) } }
  }
  const unknown = unknownUsageKind(kind)
  return unknown ? { kind: unknown } : {}
}

export class AccountsService {
  private revision = 0
  private readonly listeners = new Set<() => void>()
  /** Providers whose switch-off was refused while in use, with the count
   *  last published for each; one timer follows them all (watchInUse). */
  private readonly inUseWatched = new Map<ProviderId, number>()
  /** Providers whose count reached 0 at a tick, until the next tick or a
   *  snapshot carrying them above 0 (a run that started before it was
   *  built), which watches the provider again (snapshot, inUseTick). */
  private readonly inUseEnding = new Set<ProviderId>()
  private inUseTimer: ReturnType<typeof setInterval> | null = null
  private readonly enabledOverride = new Map<ProviderId, EnabledOverride>()
  /** The last preference each provider's saved setting read as. */
  private readonly lastSaved = new Map<ProviderId, ProviderPreference>()
  private readonly installations = new Map<ProviderId, DiscoveryResult>()
  private readonly signIns = new Map<string, SignInRun>()
  private readonly firstSignIns = new Map<ProviderId, FirstSignInRunning>()
  /** Accounts whose latest sign in again ran and did not sign them in
   *  (AccountView.signInFailed). In memory only. */
  private readonly failedSignIns = new Set<string>()
  /** Setups whose Discard is running now: listed as running, never offered
   *  Discard again meanwhile (VM round, V1). */
  private readonly discardsRunning = new Set<string>()
  private readonly signedInWith = new Map<string, SignInMethod>()
  /** Reviewer choices cleared at start-up because they can never run here
   *  (clearUnusableReviewerDefaults); shown once, removed by a new choice. */
  private readonly reviewerNotices = new Map<ProviderId, { message: string; store: AccountRegistryStore }>()
  /** Accounts signed in again whose new sign-in could not be recorded: they
   *  are refused for launches until a later check records (signInAgain,
   *  refreshStatus, reconcileSignIn). In memory only: a restart forgets it,
   *  and the record is then what it was before (a rare write failure). */
  private readonly unrecordedSignIns = new Map<string, CredentialClass | undefined>()
  /** Discoveries running now, by provider (discoverOnce joins one). */
  private readonly discoveries = new Map<ProviderId, Promise<DiscoveryResult>>()
  /** Each provider's saved on/off as the last settings save read it
   *  (discoverSwitchedOn): an off-to-on save is looked for once. */
  private readonly savedAtLastChange = new Map<ProviderId, ProviderPreference>()
  /** Status checks running now, by account (refreshStatus joins one). */
  private readonly statusChecks = new Map<string, Promise<AccountsResult<{ state: KnownAuthState }>>>()
  /** Reservations of a provider's own default home this service holds now
   *  (externalDefaultStatus), until committed or dropped: the sweep of the
   *  ones an earlier run left (dropLeftoverExternalReservations) never takes
   *  one that is running. */
  private readonly externalReservations = new Set<string>()
  /** Read-only checks of a provider's own home running now, by provider: a
   *  switch-off, or an answer lost, stops them (stopChecks). */
  private readonly checkRuns = new Map<AbortController, ProviderId>()
  private opSeq = 0
  /** Usage track MP8: fresh reads in flight, by account (the one a new ask
   *  may join). */
  private readonly usageReads = new Map<string, UsageReadRun>()
  /** Every fresh read of an account whose process chain has not ended yet:
   *  the current one and any stopped one still ending (MP8 round 3, C-F1).
   *  A settle and the quit stop and wait for all of them. */
  private readonly usageRunsLive = new Map<string, Set<UsageReadRun>>()
  /** When each account's last fresh read failed (MP8 round 3): a Retry
   *  within the floor after it shows what is there instead of reading
   *  again. */
  private readonly usageFailedAt = new Map<string, number>()
  /** Accounts a sign-out, archive or inactivate is settling: no fresh read
   *  starts on them (counted: two may overlap). */
  private readonly usageBarred = new Map<string, number>()
  /** The last fresh reading of each account. Shown by the page, whatever its
   *  age, until a newer one (the background
   *  check makes them, hours apart). */
  private readonly usageFresh = new Map<string, { at: number; reading: UsageReading }>()
  /** #509: the time of the newest reading of each account the page was
   *  shown from its sessions (live or last seen), or the background check
   *  found in its session history: an account read that recently is not
   *  read again. */
  private readonly usageSeenAt = new Map<string, number>()
  /** That reading itself (heldUsage). */
  private readonly usageSeen = new Map<string, UsageReading>()
  /** How often each account has been settled: a reading from a read that
   *  began before the last settle is never kept. */
  private readonly usageEpoch = new Map<string, number>()
  /** Fresh reads run one at a time app-wide, each after the last one's
   *  process chain ended and USAGE_READ_GAP_MS after it. */
  private usageReadQueue: Promise<void> = Promise.resolve()
  private usageReadEndedAt = Number.NEGATIVE_INFINITY
  private usageReadSeq = 0
  /** The fresh reads' own operation leases held now, by account: a read's
   *  lease does not make its account "in use" to the next ask, which queues
   *  behind it instead (MP8 round 2, Q1). */
  private readonly usageReadLeases = new Map<string, number>()
  /** 2.1.3-beta.42 (PARI42 PR 5, D36): the sessions on another machine that run on each account (openTabUsage), in memory. They hold
   *  no lease (nothing here is running in the account's folder, so a sign-out or an archive here is not stopped by them), but they
   *  make the account "in use" for its figure: what they reported is read back through the provider's `live`. */
  private readonly tabUsage = new Map<string, number>()
  /** CXF38 (ADR-052): when each account's own model list was last asked for,
   *  in memory only (nothing about an account is kept with a list). */
  private readonly modelListAskedAt = new Map<string, number>()
  /** 2.1.3-beta.44: what each account is served, as far as the app knows (registryForAccount). Memory only: an
   *  account's own list is read again, and a sign-in, a sign-out or a lifecycle change drops what was held. */
  private readonly served = new Map<string, ServedModels>()
  /** Who keeps each provider's account model lists (onAccountModelList). A
   *  provider with none has no list read at all. */
  private readonly modelListSinks = new Map<ProviderId, (list: ModelCatalogueResult & { ok: true }) => void>()
  /** The app is quitting: no fresh read starts again (stopUsageReads). */
  private usageStopped = false
  /** Per provider, the live realms a list of its account folders already
   *  went without (after its bounded wait), until each is found again: a
   *  later list does not wait for them again, nor say so again. A list for
   *  one provider never changes another's. */
  private readonly accountFolderGaps = new Map<ProviderId, Set<string>>()
  private subscribedStore: AccountRegistryStore | null = null
  private unsubscribeStore: (() => void) | null = null

  constructor(private readonly deps: AccountsServiceDeps) {
    this.currentStore()
    deps.leases.subscribe((_id, released) => {
      this.changed()
      if (released?.kind === 'review' || released?.kind === 'background') this.tellRunEnded(released.accountId)
    })
  }

  /** A review or background run ended: its account's usage is due for a read (#904). */
  private tellRunEnded(accountId: string): void {
    const profileId = this.currentStore()?.current()?.legacyLinks.find((l) => l.accountId === accountId)?.legacyId
    this.deps.runEnded?.({ accountId, ...(profileId !== undefined ? { profileId } : {}) })
  }

  /** The registry for the current resources directory, subscribed once per
   *  store object: a re-created store is followed, and the one it replaced
   *  is no longer listened to. */
  private currentStore(): AccountRegistryStore | null {
    let s: AccountRegistryStore | null
    try { s = this.deps.store() } catch { s = null }
    if (s !== this.subscribedStore) {
      try { this.unsubscribeStore?.() } catch { /* never breaks the service */ }
      this.unsubscribeStore = s ? s.subscribe(() => this.changed()) : null
      const replaced = this.subscribedStore !== null
      this.subscribedStore = s
      if (replaced) this.changed()
    }
    return s
  }

  /** Notified after anything the snapshot shows has changed. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  // -------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------

  /** The preference in force. A switch made here is held until the saved
   *  setting reads back the same, and it fails closed: a switch-OFF made
   *  here stands until then, whatever else is saved meanwhile; a switch-ON
   *  made here gives way to any saved "off" and to any other change since,
   *  and never stands for a package whose on/off counts only once answered
   *  (Codex) while the saved setting still reads "not answered yet": the
   *  user's yes is the saved answer, which the renderer writes right after
   *  the switch (owner decision 2026-09-26). A read that fails says nothing:
   *  it neither clears a switch nor turns a provider back on (the last value
   *  read stands). */
  preferenceOf(providerId: ProviderId): ProviderPreference {
    return this.preferenceFrom(providerId, this.savedPreference(providerId))
  }

  /** preferenceOf, from a saved preference already read. */
  private preferenceFrom(providerId: ProviderId, saved: { pref: ProviderPreference; fresh: boolean }): ProviderPreference {
    const o = this.enabledOverride.get(providerId)
    if (o === undefined) return saved.pref
    const mine: ProviderPreference = o.enabled ? 'on' : 'off'
    // A switch-on made here is held, but it is not an answer: for a package
    // whose on/off counts only once answered, while the last value read is
    // "not answered yet" (read now, or the last read before one failed), it
    // stays that until the saved yes reads back.
    const unanswered = o.enabled && saved.pref === 'undecided' && this.pkg(providerId)?.enablement?.answeredKey !== undefined
    if (!saved.fresh) return unanswered ? 'undecided' : mine
    if (saved.pref === mine) {
      this.enabledOverride.delete(providerId)
      return saved.pref
    }
    if (!o.enabled) return mine
    if (saved.pref === 'off' || saved.pref !== o.savedAtSet) {
      this.enabledOverride.delete(providerId)
      return saved.pref
    }
    if (unanswered) return 'undecided'
    return mine
  }

  private savedPreference(providerId: ProviderId): { pref: ProviderPreference; fresh: boolean } {
    try {
      const p = this.deps.preference(providerId)
      const pref: ProviderPreference = p === 'on' || p === 'off' ? p : 'undecided'
      this.lastSaved.set(providerId, pref)
      return { pref, fresh: true }
    } catch {
      return { pref: this.lastSaved.get(providerId) ?? 'undecided', fresh: false }
    }
  }

  /** Not switched off: the Accounts surface can manage the provider's
   *  accounts, and adding one is how an unanswered user can say yes (the
   *  renderer saves that yes first). Starting the provider's CLI for the
   *  user is launchRefusal's rule, which refuses "not answered yet" too. */
  isEnabled(providerId: ProviderId): boolean {
    return this.preferenceOf(providerId) !== 'off'
  }

  /** Why the provider's CLI may not run for an account now, or null when it
   *  may. Not switched off (isEnabled) is enough to manage its accounts;
   *  running its CLI (a sign-in, a status check, a sign-out), or reserving a
   *  new account for one, starts the provider, so the launch rule decides
   *  (launchRefusal): off refuses; a saved setting that cannot be read now
   *  refuses as unknown, never as "not set up" (no answer is never a yes);
   *  and a provider the user has not said they use refuses as not set up
   *  (owner decision 2026-09-26: nothing of it starts), which only a package
   *  whose absent value is "not answered yet" can be on a fresh read. The
   *  add-account dialog records the yes before it begins a setup, runs a
   *  sign-in (a resumed setup's too) or finishes one, and so does an
   *  assistant's row in setup and in the pages after an update; anything else
   *  (an account row's Check sign-in, Sign out, Sign in again or Discard) is
   *  refused until the user answers, as off refuses it. */
  private cliRefusal(providerId: ProviderId): AccountsFailure | null {
    const refused = this.launchRefusal(providerId)
    if (!refused) return null
    if (refused.code === 'provider-off') return failure('provider-disabled')
    if (refused.code === 'provider-not-set-up') return failure('provider-not-set-up', refused.message)
    return failure('provider-state-unknown', refused.message)
  }

  /** Why a launch of this provider may not start now, or null when it may:
   *  the one rule every path that starts a provider's CLI for the user asks
   *  (through src/main/provider-launch-gate.ts), before any process starts.
   *  The preference in force decides: off refuses, and so does not answered
   *  yet (owner decision 2026-09-26: a provider the user has not said they
   *  use is not set up, so nothing of it starts). Only a package whose
   *  absent value is "not answered yet" can be unanswered on a fresh
   *  read; Claude Code's absent value is on, and it is unaffected. A saved
   *  setting that cannot be read NOW refuses too. The last value read stands
   *  for the Accounts surface; for starting a process, no answer is never a
   *  yes. A provider this app does not know refuses too. */
  launchRefusal(providerId: ProviderId): ProviderLaunchRefusal | null {
    const p = this.pkg(providerId)
    if (!p) return { code: 'provider-state-unknown', providerId, message: providerStateUnknownMessage(String(providerId)) }
    const saved = this.savedPreference(providerId)
    const pref = this.preferenceFrom(providerId, saved)
    if (pref === 'off') return { code: 'provider-off', providerId, message: providerOffMessage(p.displayName) }
    if (!saved.fresh) return { code: 'provider-state-unknown', providerId, message: providerStateUnknownMessage(p.displayName) }
    if (pref === 'undecided') return { code: 'provider-not-set-up', providerId, message: providerNotSetUpMessage(p.displayName) }
    return null
  }

  snapshot(): AccountsSnapshot {
    const store = this.currentStore()
    const status = store?.status()
    const registry: RegistryModeView = !store || !status ? { mode: 'unavailable' } : status.mode === 'ready' ? { mode: 'ready' } : { mode: 'recovery', reason: status.reason }
    const doc = store && status?.mode === 'ready' ? store.current() : null
    const packages = this.deps.packages()
    // One read of each realm's platform rule for the whole snapshot.
    const memo = new Map<string, PlatformReviewRule>()
    const accounts: AccountView[] = (doc?.accounts ?? []).map((a) => {
      const realm = doc ? findRealm(doc, a.authRealmId) : undefined
      const external = realm?.ownership === 'external-default'
      const view: AccountView = {
        id: a.id,
        providerId: a.providerId,
        identityId: a.identityId,
        lifecycle: a.lifecycle,
        isProviderDefault: a.isProviderDefault,
        isReviewerDefault: a.isReviewerDefault === true,
        authMethod: a.authMethod,
        lastKnownAuthState: a.lastKnownAuthState,
        operationalState: a.operationalState,
        identityAssurance: a.identityAssurance,
        realmLifecycle: realm ? realm.lifecycle : 'missing',
        external,
        unverified: a.identityAssurance === 'realm-only' || external,
        legacyLinked: doc ? isLegacyLinked(doc, a.id) : false,
        runningSessions: this.deps.leases.runningSessions(a.id),
        runningReviews: this.deps.leases.countKind(a.id, 'review'),
        consumers: this.deps.leases.count(a.id),
      }
      if (a.providerSubject !== undefined && a.providerAuthorityId !== undefined) view.personOnRecord = true
      if (a.providerLabel !== undefined) view.providerLabel = a.providerLabel
      if (a.planLabel !== undefined) view.planLabel = a.planLabel
      if (a.lastAuthenticatedAt !== undefined) view.lastAuthenticatedAt = a.lastAuthenticatedAt
      if (a.lastValidatedAt !== undefined) view.lastValidatedAt = a.lastValidatedAt
      if (a.lifecycle === 'archived' && a.archivedAt !== undefined) view.archivedAt = a.archivedAt
      // An old sign-in a sign in again has not removed yet (design 9.2), and why.
      const old = doc ? unsettledSupersededRealms(doc, a.id) : []
      if (old.length > 0) view.oldSignInLeft = this.oldSignInView(this.pkg(a.providerId), old)
      if (this.signIns.has(a.id)) view.signingIn = true
      if (this.failedSignIns.has(a.id)) view.signInFailed = true
      const legacyId = doc?.legacyLinks.find((l) => l.accountId === a.id)?.legacyId
      if (legacyId !== undefined) view.legacyId = legacyId
      const refusal = doc ? this.reviewRefusalOf(doc, a, memo) : undefined
      if (refusal) view.reviewRefusal = refusal
      const served = this.served.get(a.id)
      if (served) view.servedModels = served
      const offered = this.settingsChoicesOf(a, external)
      if (offered.length > 0) view.settingsChoices = offered.map((c) => ({ id: c.id, label: c.label, help: c.help, on: !(a.settingsLeftOut ?? []).includes(c.id) }))
      return view
    })
    const pendingSetups: PendingSetupView[] = (doc?.journals ?? []).map((j) => ({
      accountId: j.accountId,
      providerId: j.providerId,
      method: j.method,
      state: j.state,
      external: doc ? findRealm(doc, j.realmId)?.ownership === 'external-default' : false,
      createdAt: j.createdAt,
      signingIn: this.signIns.has(j.accountId),
      ...(this.discardsRunning.has(j.accountId) ? { discardRunning: true as const } : {}),
      ...(j.replacesAccountId !== undefined ? { replacesAccountId: j.replacesAccountId } : {}),
    }))
    const externalDefaults: ExternalDefaultView[] = packages.filter((p) => p.externalDefaultRealm).map((p) => {
      const m = doc?.migrations.find((x) => x.providerId === p.id && x.step === 'external-default')
      const view: ExternalDefaultView = { providerId: p.id }
      if (m) view.marker = { outcome: m.outcome, at: m.at, ...(m.reason ? { reason: m.reason } : {}) }
      // The folder the check and the adoption use, for display only.
      let home: string | null = null
      try { home = p.externalDefaultRealm?.displayHome?.() ?? null } catch { home = null }
      if (typeof home === 'string' && home) view.home = home
      return view
    })
    const providers = packages.map((p) => {
      const view = this.installationView(p)
      const review = this.reviewReadiness(p, doc, memo)
      return review ? { ...view, review } : view
    })
    // A provider whose in-use count reached 0 at a tick is watched again when
    // this snapshot carries it above 0 (a run started before this snapshot
    // was built). A snapshot carrying 0 leaves it to the next tick, which
    // lets it go or watches it again (inUseTick), so whichever snapshot is
    // built first, the line never stays at a count nothing holds.
    for (const p of providers) {
      if (p.inUse > 0 && this.inUseEnding.has(p.providerId)) this.watchInUse(p.providerId, p.inUse)
    }
    const unavailable = doc ? asideAccountsOf(doc) : []
    return {
      ...(unavailable.length > 0 ? { unavailable } : {}),
      revision: this.revision,
      registry,
      providers,
      identities: (doc?.identities ?? []).map((i) => ({ id: i.id, colourKey: i.colourKey, ...(i.friendlyName !== undefined ? { friendlyName: i.friendlyName } : {}), ...(i.groupId !== undefined ? { groupId: i.groupId } : {}) })),
      groups: (doc?.groups ?? []).map((g) => ({ id: g.id, name: g.name, order: g.order })),
      accounts,
      pendingSetups,
      externalDefaults,
      // Named fields only: display labels, palette keys and ids.
      conflicts: (doc?.conflicts ?? []).map((c) => ({
        identityId: c.identityId, field: c.field, providerId: c.providerId, legacyId: c.legacyId,
        legacyValue: c.legacyValue, registryValue: c.registryValue, detectedAt: c.detectedAt,
      })),
      // Only the notices this registry produced: a resources directory chosen
      // later is another registry, with its own reviewer choices.
      reviewerNotices: [...this.reviewerNotices].filter(([, n]) => n.store === store).map(([providerId, n]) => ({ providerId, message: n.message })),
    }
  }

  private installationView(p: ProviderPackage): ProviderInstallationView {
    const d = this.installations.get(p.id)
    const cap = (key: CapabilityKey): CapabilityView => {
      const r = this.capability(p, key)
      return { enabled: r.enabled, labelExperimental: r.labelExperimental }
    }
    const view: ProviderInstallationView = {
      providerId: p.id,
      displayName: p.displayName,
      enabled: this.isEnabled(p.id),
      preference: this.preferenceOf(p.id),
      discoveryState: d?.state ?? 'unchecked',
      compatibility: d?.compatibility ?? 'unknown',
      managedAccounts: this.managesAccounts(p),
      signInMethods: { browser: cap('auth.browser'), device: cap('auth.device'), apiKey: cap('auth.apiKey') },
      status: cap('auth.status'),
      logout: cap('auth.logout'),
      inUse: this.providerInUse(p.id),
    }
    if (d?.version !== undefined) view.version = d.version
    if (d?.checkedAt !== undefined) view.lastCheckedAt = d.checkedAt
    return view
  }

  private capability(p: ProviderPackage, key: CapabilityKey) {
    let experimental: readonly ScopedCapabilityKey[] = []
    try { experimental = this.deps.experimentalEnabled?.() ?? [] } catch { experimental = [] }
    return resolveCapability(p.capabilities, key, { providerId: p.id, platform: this.deps.platform, experimentalEnabled: experimental })
  }

  /** Whether this service manages the package's accounts: the package states they are the registry's, and it has what
   *  the registry needs to manage them. A member alone makes no package managed. */
  private managesAccounts(p: ProviderPackage): boolean {
    return p.accountsManagedBy === 'registry' && !!p.auth && !!p.realmFolders && providerRealmKind(p.id) !== null
  }

  private pkg(providerId: ProviderId): ProviderPackage | null {
    return this.deps.packages().find((p) => p.id === providerId) ?? null
  }

  private changed(): void {
    this.revision++
    for (const l of this.listeners) {
      try { l() } catch { /* a listener never breaks the service */ }
    }
  }

  /** The saved settings changed (the app's own settings save): a provider's
   *  saved on/off may have, and it wins over an in-memory switch, so the
   *  snapshot is published again with what the service now answers. */
  settingsChanged(): void {
    this.discoverSwitchedOn()
    this.stopChecks()
    this.changed()
  }

  /** Stops every read-only check of a provider's own home (of this provider,
   *  or of any) whose CLI may not run now: switched off, not answered, or a
   *  setting that cannot be read. One still being prepared starts no CLI,
   *  one running is stopped, and its answer is no answer. */
  private stopChecks(providerId?: ProviderId): void {
    for (const [stop, id] of this.checkRuns) if ((providerId === undefined || id === providerId) && this.cliRefusal(id)) stop.abort()
  }

  /** A provider whose SAVED on/off has just become on is looked for once,
   *  here: the saved setting is what main reads, so a switch-on that is
   *  never saved (or whose save fails) starts nothing. Only when the save
   *  turned it on from off, or it was never looked for: a provider already
   *  on keeps the proof its sessions and reviews run on (a new discovery
   *  clears it while it runs). A saved value that cannot be read now is no
   *  answer (the launch rule). */
  private discoverSwitchedOn(): void {
    let packages: readonly ProviderPackage[]
    try { packages = this.deps.packages() } catch { return }
    for (const p of packages) {
      try {
        const before = this.savedAtLastChange.get(p.id)
        const saved = this.savedPreference(p.id)
        if (!saved.fresh) continue
        this.savedAtLastChange.set(p.id, saved.pref)
        if (!p.setup || saved.pref !== 'on' || this.preferenceFrom(p.id, saved) !== 'on') continue
        if (this.installations.has(p.id) && before !== 'off') continue
        void this.discoverOnce(p)
      } catch { /* one provider never stops another */ }
    }
  }

  private log(m: string): void {
    try { this.deps.log?.(`[accounts] ${m}`) } catch { /* never breaks the service */ }
  }

  /** The store, ready, or why not. */
  private ready(): { store: AccountRegistryStore; doc: ProviderRegistryDoc } | AccountsFailure {
    const store = this.currentStore()
    const doc = store?.current()
    if (!store || store.status().mode !== 'ready' || !doc) return failure('registry-unavailable')
    return { store, doc }
  }

  private fromStore(r: StoreResult, consumers?: number, sessions?: string[], unnamed?: number): AccountsFailure | null {
    if (r.ok) return null
    if (r.code === 'recovery') return failure('registry-unavailable')
    if (r.code === 'persist-failed') return failure('persist-failed', 'The change could not be saved.')
    if (r.code === 'blocked-by-consumers') return failure('consumers', undefined, { consumers: consumers ?? 1, ...(sessions?.length ? { sessions } : {}), ...(unnamed ? { unnamed } : {}) })
    return failure(r.code, r.message)
  }

  private fromAuth(r: AuthOperationResult): AccountsFailure {
    const code = (r.code ?? 'provider-refused') as AccountsFailureCode
    return failure(code, typeof r.message === 'string' && r.message ? r.message : undefined, r.state ? { state: r.state } : {})
  }

  /** Ensure the provider's CLI has been proven this run: its auth operations
   *  run only the executable discovery last proved. A discovery in flight is
   *  waited for first: the package clears its proof while one runs, so an
   *  operation started meanwhile would otherwise be refused on a record that
   *  still says found. */
  private async ensureDiscovered(p: ProviderPackage): Promise<void> {
    if (!p.setup) return
    const running = this.discoveries.get(p.id)
    if (running) {
      await running
      return
    }
    if (this.installations.get(p.id)?.state === 'found') return
    await this.discoverOnce(p)
  }

  /** A launch's step that needs the proven CLI. While a check of the CLI runs
   *  the package holds no proof, so the step is refused as `cli-unavailable`:
   *  where a check was under way at any moment of the step, that is no answer
   *  yet. The newest check is waited for, with nothing of the package's held
   *  (a launch that has its account keeps it), and the step is asked again. A
   *  refusal with no check beside it stands. */
  private async afterChecks<T extends { ok?: boolean; code?: string } | null>(p: ProviderPackage, step: () => Promise<T>): Promise<T> {
    for (let waits = 0; ; waits++) {
      const before = p.setup?.checks?.()
      const answer = await step()
      const now = p.setup?.checks?.()
      if (!answer || answer.ok === true || answer.code !== 'cli-unavailable' || waits >= LAUNCH_CHECK_WAITS_MAX) return answer
      if (!before || !now || (!before.over && now.begun === before.begun)) return answer
      if (now.over) await now.over
    }
  }

  /** One discovery per provider at a time: a caller while one runs joins it,
   *  so what this service records (`installations`) and what the package
   *  proved come from the same run, whoever asked (Check again, the start-up
   *  look, an operation). */
  private discoverOnce(p: ProviderPackage): Promise<DiscoveryResult> {
    const running = this.discoveries.get(p.id)
    if (running) return running
    const setup = p.setup
    const run = (async (): Promise<DiscoveryResult> => {
      let d: DiscoveryResult
      try {
        if (!setup) throw new Error('no discovery step')
        d = await setup.discover()
      } catch {
        d = { state: 'error', compatibility: 'unknown', checkedAt: Date.now() }
      }
      this.installations.set(p.id, d)
      this.changed()
      return d
    })()
    const tracked: Promise<DiscoveryResult> = run.finally(() => {
      if (this.discoveries.get(p.id) === tracked) this.discoveries.delete(p.id)
    })
    this.discoveries.set(p.id, tracked)
    return tracked
  }

  // -------------------------------------------------------------------------
  // Installation and enablement (5.6)
  // -------------------------------------------------------------------------

  async discover(providerId: ProviderId): Promise<AccountsResult<{ installation: ProviderInstallationView }>> {
    const p = this.pkg(providerId)
    if (!p?.setup) return failure('unsupported')
    // Discovery runs the provider's CLI, so the launch rule decides, as for
    // every process a provider starts: off refuses, and so does a saved on/off
    // that cannot be read now (no answer is never a yes).
    const refused = this.launchRefusal(p.id)
    // The one exception: the first setup's page shows each assistant as not installed or with its version before
    // anything is pressed, whatever was chosen before (one switched off too). A setting that cannot be read is
    // refused there as well.
    const setupLooks = (refused?.code === 'provider-not-set-up' || (refused?.code === 'provider-off' && this.savedPreference(p.id).fresh)) && this.deps.firstSetupAsks?.() === true
    // Check again is on Settings, Accounts itself: say what happened, not where to look.
    if (refused && !setupLooks) {
      if (refused.code === 'provider-off') return failure('provider-disabled')
      if (refused.code === 'provider-not-set-up') return failure('provider-not-set-up', `${p.displayName} is not set up yet, so it was not checked. Turn it on first.`)
      return failure('provider-state-unknown', `This app could not read its settings file, so it did not check ${p.displayName}. Try again, or restart the app.`)
    }
    await this.discoverOnce(p)
    return { ok: true, installation: this.installationView(p) }
  }

  /** A check the user asked for (Check again, a setup page's check, the
   *  check after an install or update tab ends): this process's PATH is
   *  brought up to date first (deps.refreshPath), so a CLI installed since
   *  the app started is found without a restart, and then discover. A
   *  refresh that fails still checks. */
  async checkAgain(providerId: ProviderId): Promise<AccountsResult<{ installation: ProviderInstallationView; pathHint?: PathHintView }>> {
    if (this.pkg(providerId)?.setup && this.deps.refreshPath) {
      try { await this.deps.refreshPath() } catch { /* the check runs on the PATH there is */ }
    }
    const r = await this.discover(providerId)
    // CXF38 (ADR-052): every check that finds the CLI, whoever asked for it
    // (Check again, a setup page, an install or update's end, the app's own
    // update), reads an idle account's own model list too, in the background
    // (nothing waits for it). PRIVACY.md names each such check.
    if (r.ok && r.installation.discoveryState === 'found') void this.readAccountModelList(providerId)
    if (!r.ok || r.installation.discoveryState !== 'missing' || !this.deps.pathHint) return r
    let pathHint: PathHintView | undefined
    try { pathHint = await this.deps.pathHint(providerId) } catch { pathHint = undefined }
    return pathHint ? { ...r, pathHint } : r
  }

  /** "Add it to PATH for me" for a provider whose check found its CLI in its
   *  publisher's install folder, off PATH (pathHint `add-to-path`): main
   *  appends that folder, which it computes itself, to the user PATH and to
   *  its own (deps.addToPath), then checks again. The renderer names only
   *  the provider. */
  async addToPath(providerId: ProviderId): Promise<AccountsResult<{ added: 'added' | 'already'; installation: ProviderInstallationView; pathHint?: PathHintView }>> {
    const p = this.pkg(providerId)
    if (!p?.setup || !this.deps.addToPath) return failure('unsupported')
    const done = await this.deps.addToPath(p.id)
    if (done.outcome === 'refused') return failure('unsupported', done.message)
    if (done.outcome === 'failed') return failure('internal', done.message)
    // Windows did not announce the change: the surface says to open the app
    // again, and no check takes that sentence's place.
    if ('unannounced' in done) return { ok: true, added: done.outcome, installation: this.installationView(p), pathHint: { kind: 'restart' } }
    const checked = await this.checkAgain(p.id)
    if (!checked.ok) return checked
    return { ...checked, added: done.outcome }
  }

  /** The models the provider's installed CLI offers in its own picker, read
   *  from the CLI (P3.9, row 39; the Codex model picker's
   *  list, installed-codex-models.ts, and Sentinel's live check). Like every
   *  CLI a provider runs, the launch rule decides first, and again after the
   *  wait for its proof (a discovery in flight is joined); the package runs
   *  only the executable discovery proved, in no account's folder. A package
   *  without the read answers `unsupported`. Never throws. */
  async readModelCatalogue(providerId: ProviderId, opts: { signal?: AbortSignal } = {}): Promise<AccountsResult<{ catalogue: ModelCatalogueResult }>> {
    const p = this.pkg(providerId)
    const setup = p?.setup
    if (!p || !setup || typeof setup.modelCatalogue !== 'function') return failure('unsupported')
    const refused = this.cliRefusal(p.id)
    if (refused) return refused
    try { await this.ensureDiscovered(p) } catch { /* the read below says there is no proof */ }
    const notNow = this.cliRefusal(p.id)
    if (notNow) return notNow
    let catalogue: ModelCatalogueResult
    try {
      catalogue = await setup.modelCatalogue(opts)
    } catch {
      catalogue = { ok: false, code: 'failed', detail: 'the model list could not be read' }
    }
    if (!catalogue || typeof catalogue !== 'object') catalogue = { ok: false, code: 'failed', detail: 'the model list could not be read' }
    return { ok: true, catalogue }
  }

  /** Once at start, after the service is up: look for the CLI of every
   *  provider that is switched on and has a discovery step, so Settings,
   *  Accounts and the session dialog say whether it is installed without
   *  a click. Fire and forget: nothing waits for it, a failure lands in the
   *  snapshot as it does for Check again, and a provider that is off, has
   *  not been decided, or whose saved on/off cannot be read now is not
   *  looked for (nor one already looked for). */
  discoverAtStart(): void {
    let packages: readonly ProviderPackage[]
    try { packages = this.deps.packages() } catch { return }
    for (const p of packages) {
      try {
        if (!p.setup || this.installations.has(p.id)) continue
        // A fresh read only: the last value read is no answer for starting a CLI.
        const saved = this.savedPreference(p.id)
        if (!saved.fresh || this.preferenceFrom(p.id, saved) !== 'on') continue
        void this.discover(p.id).catch(() => { /* discover records its own failures */ })
      } catch { /* one provider never stops another */ }
    }
  }

  /** Main's side of turning a provider on or off (A4): checked here, under
   *  the registry lock that lease acquisition takes, then held in memory as
   *  the authority for new leases until the renderer's saved setting is read
   *  back. A switch-on of a provider the user has not answered for counts
   *  only once that saved answer reads back (preferenceFrom). Disabling is
   *  refused while anything of the provider runs (a read-only check of its
   *  own home holds nothing, and never blocks it), or when it is the last
   *  provider on. */
  async setProviderEnabled(providerId: ProviderId, enabled: boolean): Promise<AccountsResult> {
    const p = this.pkg(providerId)
    if (!p) return failure('not-found')
    const apply = (): AccountsResult => {
      if (enabled) {
        this.enabledOverride.set(providerId, { enabled: true, savedAtSet: this.savedPreference(providerId).pref })
        return { ok: true }
      }
      const running = this.providerInUse(providerId)
      if (running > 0) {
        this.watchInUse(providerId, running)
        return failure('consumers', undefined, { consumers: running })
      }
      // Another provider that can launch: on, not merely "not off". One the
      // user has not answered for launches nothing (launchRefusal), so it
      // never lets the last provider that can be switched off.
      const others = this.deps.packages().some((q) => q.id !== providerId && this.preferenceOf(q.id) === 'on')
      if (!others) return failure('last-provider')
      this.enabledOverride.set(providerId, { enabled: false, savedAtSet: this.savedPreference(providerId).pref })
      return { ok: true }
    }
    const store = this.currentStore()
    const r = store ? await store.exclusive(apply) : apply()
    // A switch-on starts no CLI here: the save that records it looks for the
    // CLI (settingsChanged), so a switch-on never saved starts nothing. A
    // switch-off stops a read-only check of the provider's home at once.
    if (r.ok && !enabled) this.stopChecks(providerId)
    if (r.ok) this.changed()
    return r
  }

  /** How much of a provider runs now: everything holding its accounts and
   *  what runs of it without an account lease (a count that cannot be read
   *  counts as one). The one count a switch-off is refused with and the
   *  snapshot shows, so Settings never shows another. */
  private providerInUse(providerId: ProviderId): number {
    let unleased = 0
    try { unleased = this.deps.unleasedSessions?.(providerId) ?? 0 } catch { unleased = 1 }
    // A first sign-in holds no lease while it runs the package's own way, or between the steps of the app's.
    const first = this.firstSignIns.get(providerId)
    const signingIn = first && !(first.accountId !== undefined && this.signIns.has(first.accountId)) ? 1 : 0
    return this.deps.leases.countForProvider(providerId) + (Number.isSafeInteger(unleased) && unleased > 0 ? unleased : 0) + signingIn
  }

  /** After a switch-off refused because the provider is in use: what runs
   *  of it without an account lease publishes no change of its own when it
   *  starts or ends, so its count is looked at again every IN_USE_WATCH_MS,
   *  and each time it has moved (up or down) a new snapshot is published,
   *  which Settings' in-use line follows. Once nothing holds a provider it
   *  is looked at once more, at the next tick: let go if nothing holds it
   *  then, watched again (and published) if something does; a snapshot that
   *  carries it above 0 before that watches it again at once. The one timer
   *  stops with the last provider let go. */
  private watchInUse(providerId: ProviderId, count: number): void {
    this.inUseEnding.delete(providerId)
    this.inUseWatched.set(providerId, count)
    if (this.inUseTimer) return
    this.inUseTimer = setInterval(() => this.inUseTick(), IN_USE_WATCH_MS)
    this.inUseTimer.unref?.()
  }

  private inUseTick(): void {
    let moved = false
    // Reached 0 at the last tick and carried above 0 by no snapshot since.
    for (const providerId of [...this.inUseEnding]) {
      this.inUseEnding.delete(providerId)
      const now = this.providerInUse(providerId)
      if (now > 0) {
        this.inUseWatched.set(providerId, now)
        moved = true
      }
    }
    for (const [providerId, seen] of [...this.inUseWatched]) {
      const now = this.providerInUse(providerId)
      if (now === seen) continue
      moved = true
      if (now > 0) {
        this.inUseWatched.set(providerId, now)
      } else {
        this.inUseWatched.delete(providerId)
        this.inUseEnding.add(providerId)
      }
    }
    if (this.inUseWatched.size === 0 && this.inUseEnding.size === 0 && this.inUseTimer) {
      clearInterval(this.inUseTimer)
      this.inUseTimer = null
    }
    if (moved) this.changed()
  }

  /** 2.1.3-beta.34 (Restart session v2, D4): the install discovery last
   *  resolved (the one sessions run), for a restart's install step on this
   *  computer. Main only: its path is never sent to the renderer. */
  installedCli(providerId: ProviderId): InstalledCli {
    const executable = this.installations.get(providerId)?.executable
    return executable ? { executable } : {}
  }

  /** The provider's recipes for this platform, for the install discovery
   *  last resolved (the one sessions run), not merely any install: its path
   *  stays in main. None when it has no setup or its recipes throw. */
  private recipesOf(providerId: ProviderId): readonly InstallRecipe[] {
    const p = this.pkg(providerId)
    if (!p?.setup) return []
    const executable = this.installations.get(p.id)?.executable
    try { return p.setup.installRecipes(this.deps.platform, executable ? { executable } : {}) } catch { return [] }
  }

  /** What to show and copy, and, only for a recipe main allows to run, the
   *  one shell line a terminal tab may type for it (`runLine`, decided and
   *  built here for this platform's terminal shell; installRecipeView).
   *  Never the argv or a script's address itself: the renderer neither
   *  decides what runs nor builds the line. `nodeFound: false` marks the npm
   *  recipes as needing Node.js first. */
  installRecipes(providerId: ProviderId, opts: { nodeFound?: boolean } = {}): InstallRecipeView[] {
    return this.recipesOf(providerId).map((r) => installRecipeView(r, this.deps.platform, opts))
  }

  /** installRecipes, with Node.js looked for first when a recipe runs npm
   *  (deps.nodeToolsFound): the list the setup pages and Settings show. No
   *  answer (no check, or one that threw) marks nothing. */
  async installRecipesChecked(providerId: ProviderId): Promise<InstallRecipeView[]> {
    const recipes = this.recipesOf(providerId)
    let nodeFound: boolean | undefined
    if (this.deps.nodeToolsFound && recipes.some((r) => recipeRunsNpm(r))) {
      try { nodeFound = (await this.deps.nodeToolsFound()) === true } catch { nodeFound = undefined }
    }
    return recipes.map((r) => installRecipeView(r, this.deps.platform, { nodeFound }))
  }

  // -------------------------------------------------------------------------
  // Account setup (9.3)
  // -------------------------------------------------------------------------

  private methodAllowed(p: ProviderPackage, method: SignInMethod): AccountsFailure | null {
    if (!SIGN_IN_METHODS.includes(method)) return failure('invalid-request')
    return this.capability(p, SIGN_IN_CAPABILITY[method]).enabled ? null : failure('capability-disabled')
  }

  /** Reserve a managed account and create its folder before any sign-in. */
  async beginSetup(input: { providerId: ProviderId; method: SignInMethod }): Promise<AccountsResult<{ accountId: string }>> {
    const p = this.pkg(input.providerId)
    if (!p || !this.managesAccounts(p)) return failure('unsupported')
    const notNow = this.cliRefusal(p.id)
    if (notNow) return notNow
    const refused = this.methodAllowed(p, input.method)
    if (refused) return refused
    const ready = this.ready()
    if ('ok' in ready) return ready
    const kind = providerRealmKind(p.id)!
    const accountId = makeOpaqueId('account', this.deps.randomHex())
    const realmId = makeOpaqueId('realm', this.deps.randomHex())
    const begun = await ready.store.mutate((d, t) => beginAccountSetup(d, {
      accountId, realmId, providerId: p.id, method: input.method, realmKind: kind, ownership: 'conductor-managed', pathRef: `${MANAGED_PATH_REF_PREFIX}${realmId}`,
    }, t))
    const bad = this.fromStore(begun)
    if (bad) return bad
    const prepared = await p.realmFolders!.prepare({ authRealmId: realmId }).catch(() => ({ ok: false as const, code: 'io-failed' as const }))
    if (!prepared.ok) {
      // Said in the log (O6): the dialog keeps its general words, and the
      // folder rule logs its own reason.
      this.log(`a new ${p.id} account was not set up: its folder could not be prepared (${folderFailureCode(prepared.code)})`)
      // Only an empty folder goes; anything else keeps the journal so the
      // surface can show it and the user can retry or remove it.
      const removed = await p.realmFolders!.remove({ authRealmId: realmId }, { contents: 'empty-only' }).catch(() => ({ ok: false }))
      if (removed.ok) await ready.store.mutate((d) => abandonAccountSetup(d, accountId))
      return failure((prepared.code ?? 'io-failed') as AccountsFailureCode, 'The account folder could not be prepared.')
    }
    return { ok: true, accountId }
  }

  /** A handle for the one API key this sign-in will take. */
  issueSecretHandle(input: { accountId: string }, senderId: number): AccountsResult<{ handle: string }> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    // A pending setup's account, or (for "sign in again") an existing
    // managed account that is not archived.
    const j = ready.doc.journals.find((x) => x.accountId === input.accountId)
    const existing = j ? undefined : findAccount(ready.doc, input.accountId)
    if (!j && !existing) return failure('not-found')
    const p = this.pkg(j ? j.providerId : existing!.providerId)
    if (!p || !this.managesAccounts(p)) return failure('unsupported')
    if (existing && (existing.lifecycle === 'archived' || findRealm(ready.doc, existing.authRealmId)?.ownership !== 'conductor-managed')) return failure('unsupported')
    if (j && findRealm(ready.doc, j.realmId)?.ownership !== 'conductor-managed') return failure('unsupported')
    // A staged sign in again takes its key through the account it replaces.
    if (j?.replacesAccountId !== undefined) return failure('unsupported')
    // The key is for a sign-in, which runs the provider's CLI: taken only
    // when that sign-in could run (the add-account dialog records the yes
    // before the key is handed over).
    const notNow = this.cliRefusal(p.id)
    if (notNow) return notNow
    const refused = this.methodAllowed(p, 'apiKey')
    if (refused) return refused
    const handle = this.deps.secrets.issue({ accountId: input.accountId, senderId })
    return handle ? { ok: true, handle } : failure('busy')
  }

  /** The one-way deposit. Never answers, never logs. */
  depositSecret(handle: unknown, senderId: number, secret: unknown): void {
    this.deps.secrets.deposit(handle, senderId, secret)
  }

  /** A sign-in's login, with the provider's CLI rule (cliRefusal) read
   *  again after every wait and immediately before each CLI the sign-in
   *  starts up to the login itself: discovery, the provider's status check,
   *  and the login (AuthLoginInput.mayStart). The lock's check only held when
   *  it was made; an answer lost since (the saved setting edited outside the
   *  app, a resources-folder swap) starts nothing more, and the sign-in is
   *  refused with that answer's own refusal. The caller releases its lease
   *  and record as on any refusal. */
  private async loginUnderCliRule(
    p: ProviderPackage,
    realm: RealmRef,
    method: SignInMethod,
    input: AuthLoginInput,
  ): Promise<{ refused: AccountsFailure } | { result: AuthOperationResult }> {
    let lost = this.cliRefusal(p.id)
    if (lost) return { refused: lost }
    await this.ensureDiscovered(p)
    lost = this.cliRefusal(p.id)
    if (lost) return { refused: lost }
    const result = await p.auth!.login(realm, method, {
      ...input,
      mayStart: () => {
        lost = this.cliRefusal(p.id)
        return lost === null
      },
    })
    return lost ? { refused: lost } : { result }
  }

  /** Run the provider's own sign-in in a pending setup's realm. */
  async signIn(
    input: { accountId: string; method: SignInMethod; secretHandle?: string },
    senderId: number,
    onOutput?: (text: string) => void,
  ): Promise<AccountsResult<{ state: KnownAuthState }>> {
    const handle = input.secretHandle
    // A handle is single-use: whatever this call decides, it does not stay
    // parked -- unless it is the handle a run already in flight will use (a
    // double-click must not throw away the key the first click is using).
    const burn = () => { if (handle !== undefined) this.deps.secrets.discard(handle) }
    const refuse = (r: AccountsFailure) => { burn(); return r }
    const ready = this.ready()
    if ('ok' in ready) return refuse(ready)
    const j = ready.doc.journals.find((x) => x.accountId === input.accountId)
    if (!j) return refuse(failure('not-found'))
    // A staged sign in again runs only inside its own sign in again: never
    // as a plain setup's sign-in (it would sign in a replacement nobody
    // decides about).
    if (j.replacesAccountId !== undefined || j.state === 'discarding') return refuse(failure('unsupported'))
    const p = this.pkg(j.providerId)
    const realm = findRealm(ready.doc, j.realmId)
    if (!p || !this.managesAccounts(p) || realm?.ownership !== 'conductor-managed') return refuse(failure('unsupported'))
    const notNow = this.cliRefusal(p.id)
    if (notNow) return refuse(notNow)
    const refused = this.methodAllowed(p, input.method)
    if (refused) return refuse(refused)
    const inFlight = this.signIns.get(j.accountId)
    if (inFlight) {
      if (handle === undefined || handle !== inFlight.handle) burn()
      return failure('busy')
    }
    if (input.method === 'apiKey') {
      if (!this.deps.secrets.isBoundTo(handle, j.accountId, senderId)) return refuse(failure('secret-unavailable'))
    } else if (handle !== undefined) {
      return refuse(failure('invalid-request'))
    }
    // Claimed before any await: a second call is refused above, and a
    // renderer that goes away while this waits for the lock aborts it.
    const run: SignInRun = { controller: new AbortController(), senderId, ...(handle !== undefined ? { handle } : {}) }
    this.signIns.set(j.accountId, run)
    this.changed()
    let lease: AccountLease | null = null
    let refusal: AccountsFailure | null = null
    let result: AuthOperationResult = { ok: false, code: 'not-started' }
    try {
      const leased = await ready.store.exclusive(() => {
        if (this.cliRefusal(p.id)) return null
        // A completion (or any operation) running on this setup excludes it.
        if (this.deps.leases.countKind(j.accountId, 'operation') > 0) return { ok: false as const, code: 'held' as const }
        return this.deps.leases.add(j.accountId, j.providerId, { kind: 'sign-in', ownerId: j.accountId, webContentsId: senderId })
      })
      if (leased === null) refusal = this.cliRefusal(p.id) ?? failure('provider-disabled')
      // Never release a lease this call did not create (`existing` is another run's).
      else if (!leased.ok || leased.existing) refusal = failure('busy')
      else {
        lease = leased.lease
        if (run.controller.signal.aborted) result = { ok: false, code: 'cancelled' }
        else {
          const ran = await this.loginUnderCliRule(p, { authRealmId: j.realmId }, input.method, {
            ...(handle !== undefined ? { secretHandle: handle } : {}),
            onOutput: (text) => { try { onOutput?.(text) } catch { /* display only */ } },
            signal: run.controller.signal,
          })
          if ('refused' in ran) refusal = ran.refused
          else result = ran.result
        }
      }
    } catch {
      result = { ok: false, code: 'not-started' }
    } finally {
      burn()
      if (this.signIns.get(j.accountId) === run) this.signIns.delete(j.accountId)
      lease?.release()
      this.changed()
    }
    if (refusal) return refusal
    // Signed in -- also after a "failure": a cancelled sign-in may have
    // finished anyway. The journal now says credentials may exist, so an
    // interrupted setup is recovered, never silently dropped.
    if (result.state === 'signed-in') {
      // Only a login this run started signs in with its method; a realm
      // that was already signed in says nothing about how.
      if (result.code !== 'already-signed-in') this.signedInWith.set(j.accountId, input.method)
      const marked = await ready.store.mutate((d, t) => markSetupCredentialsWritten(d, j.accountId, t))
      if (!marked.ok) this.log(`could not mark a setup's credentials as written (${marked.code})`)
    }
    if (result.ok) return { ok: true, state: result.state ?? 'unknown' }
    return this.fromAuth(result)
  }

  /** Sign an existing managed account in again. Calling it is the user's
   *  answer that this is the same account as before (the dialog asks first;
   *  "different or unsure" adds a new account instead).
   *
   *  Recorded as signed in: STAGED (design 9.2, WP1.52). The provider's
   *  login clears a realm's sign-in before it tries the new one, so the new
   *  sign-in runs in a new, journalled replacement realm, verified there
   *  while the account's own realm is untouched. Then who signed in is
   *  decided (decideReauth): the same account switches to the replacement
   *  atomically, and its old realm's sign-in is removed and the replacement
   *  checked again (retired, or kept in recovery, visible); a reliable
   *  mismatch becomes a separate account for the user to name
   *  (`separateAccountId`); a subject another account holds is refused.
   *  Anything that stops it before the switch removes the replacement and
   *  leaves the account as it was.
   *
   *  Not signed in (expired, signed out, not checked): in its own realm, as
   *  before -- there is nothing there to lose. The realm is then checked and
   *  recorded exactly as a status check records it, so a different kind of
   *  sign-in blocks the account (design 5.5).
   *
   *  Either way refused while anything uses the account, and on a blocked
   *  account (the user reconciles it first). An earlier staged sign-in of
   *  the account that did not finish is discarded first.
   *
   *  Never on the provider's own sign-in on this computer (an account
   *  2.1.1-beta.2 registered for it): that sign-in is retired (O5, owner
   *  decision 2026-10-11), so this refuses it first, before anything is
   *  checked or run, acknowledgement or not. Until 2.1.1-beta.3 it was
   *  signed in again in place, which signed every app using it out first. */
  async signInAgain(
    input: { accountId: string; method: SignInMethod; secretHandle?: string; sameAccount?: boolean; acknowledgeExternal?: boolean },
    senderId: number,
    onOutput?: (text: string) => void,
    onPhase?: (phase: SignInPhase) => void,
  ): Promise<AccountsResult<SignInAgainResult>> {
    const handle = input.secretHandle
    // Single-use, as for signIn: whatever this call decides, the handle does
    // not stay parked, unless a run already in flight is using it.
    const burn = () => { if (handle !== undefined) this.deps.secrets.discard(handle) }
    const refuse = (r: AccountsFailure) => { burn(); return r }
    // The user's own answer, "the same account as before" (design 9.2),
    // required here as at the IPC boundary: nothing is signed in again on a
    // call that does not carry it ("different or unsure" adds a new account).
    if (input.sameAccount !== true) return refuse(failure('not-confirmed', 'Say whether this is the same account as before.'))
    const ctx = this.accountContext(input.accountId)
    if ('ok' in ctx) return refuse(ctx)
    const a = findAccount(ctx.doc, input.accountId)!
    // O5: the retired sign-in on this computer, refused before any check,
    // sign-out or login can run (the home is left exactly as it is).
    if (ctx.external) return refuse(this.externalSignInRetired(a.providerId, 'sign-in-again'))
    const notRunnable = this.runnable(ctx, a, ['auth.status'])
    if (notRunnable) return refuse(notRunnable)
    const p = ctx.p!
    if (!this.managesAccounts(p)) return refuse(failure('unsupported'))
    if (findRealm(ctx.doc, a.authRealmId)?.ownership !== 'conductor-managed') return refuse(failure('unsupported'))
    if (a.operationalState === 'blocked') return refuse(failure('sign-in-changed'))
    const refusedMethod = this.methodAllowed(p, input.method)
    if (refusedMethod) return refuse(refusedMethod)
    const inFlight = this.signIns.get(a.id)
    if (inFlight) {
      if (handle === undefined || handle !== inFlight.handle) burn()
      return failure('busy')
    }
    if (input.method === 'apiKey') {
      if (!this.deps.secrets.isBoundTo(handle, a.id, senderId)) return refuse(failure('secret-unavailable'))
    } else if (handle !== undefined) {
      return refuse(failure('invalid-request'))
    }
    const run: SignInRun = { controller: new AbortController(), senderId, ...(handle !== undefined ? { handle } : {}) }
    this.signIns.set(a.id, run)
    this.dropServed(a.id)
    this.changed()
    let lease: AccountLease | null = null
    let refusal: AccountsFailure | null = null
    let result: AuthOperationResult = { ok: false, code: 'not-started' }
    let recorded: StoreResult | null = null
    let observedClass: CredentialClass | undefined
    let staged: AccountsResult<SignInAgainResult> | null = null
    try {
      // A staged sign-in of this account an earlier run left (the app
      // closed during it): it is stale now, and is signed out and removed
      // first, exactly as its Discard would. Nothing of the account's own
      // realm is touched. Claimed above, so no second run starts meanwhile.
      const leftover = reauthJournalOf(ctx.store.current() ?? ctx.doc, a.id)
      if (leftover) {
        const cleared = await this.abandonSetup({ accountId: leftover.accountId })
        if (!cleared.ok) refusal = cleared
      }
      // Usage track MP8 (#49): claimed above, so no fresh read starts on
      // the account; one under way is stopped and has ended first.
      if (!refusal) (await this.settleUsageRead(a.id))()
      const leased = refusal ? { refused: refusal } : await ctx.store.exclusive((): { refused: AccountsFailure } | { added: ReturnType<ConsumerLeaseRegistry['add']> } => {
        const notNow = this.cliRefusal(p.id)
        if (notNow) return { refused: notNow }
        // Nothing may be using the account while its sign-in is replaced.
        const using = this.deps.leases.count(a.id)
        if (using > 0) return { refused: failure('consumers', undefined, { consumers: using }) }
        return { added: this.deps.leases.add(a.id, a.providerId, { kind: 'sign-in', ownerId: a.id, webContentsId: senderId }) }
      })
      if ('refused' in leased) refusal = leased.refused
      // Never release a lease this call did not create.
      else if (!leased.added.ok || leased.added.existing) refusal = failure('busy')
      else {
        lease = leased.added.lease
        // Who the account is, read first when nothing says so yet (CODEXID
        // review round, F1): a reading that holds it refuses here.
        const held = run.controller.signal.aborted ? null : await this.recordFirstSignInReading(ctx.store, p, a.id)
        if (run.controller.signal.aborted) result = { ok: false, code: 'cancelled' }
        else if (held) refusal = held
        else if (findAccount(ctx.store.current() ?? ctx.doc, a.id)?.lastKnownAuthState === 'signed-in') {
          // Signed in now: staged, so a sign-in that fails or is someone
          // else never costs the account the one it has.
          staged = await this.stagedSignInAgain(ctx.store, p, a.id, input.method, handle, run, onOutput, onPhase)
        } else {
          const ran = await this.loginUnderCliRule(p, { authRealmId: a.authRealmId }, input.method, {
            ...(handle !== undefined ? { secretHandle: handle } : {}),
            onOutput: (text) => { try { onOutput?.(text) } catch { /* display only */ } },
            signal: run.controller.signal,
          })
          if ('refused' in ran) refusal = ran.refused
          else {
            result = ran.result
            // Marked only when the sign-in ran and did not sign the account
            // in: not after a refusal given before it started, nor a cancel.
            if (result.state === 'signed-in') this.failedSignIns.delete(a.id)
            else if (result.ran === true && !run.controller.signal.aborted) this.failedSignIns.add(a.id)
          }
          // Signed in, also after a "failure" (a cancelled login may have
          // finished anyway): recorded from what the login itself observed,
          // while this lease still holds the account, so nothing launches on
          // it before the record says what its realm now holds (design 5.5).
          if (result.state === 'signed-in') {
            let observed: AuthOperationResult & { state: KnownAuthState } = { ...result, state: 'signed-in' }
            // A login that did not say which kind of sign-in it left is
            // checked again, still under this lease: the comparison must not
            // depend on the login reporting it.
            if (result.credential !== 'account' && result.credential !== 'api-key') {
              const again = await p.auth!.status({ authRealmId: a.authRealmId }).catch(() => null)
              if (again?.ok) observed = again
            }
            // Still unreadable, after a login this call ran: compare the kind
            // of sign-in that login was for, so a change of kind still blocks.
            if (observed.credential !== 'account' && observed.credential !== 'api-key' && result.code !== 'already-signed-in') {
              observed = { ...observed, credential: input.method === 'apiKey' ? 'api-key' : 'account' }
            }
            const check = observed
            observedClass = this.checkInput(check).observedCredential
            recorded = await ctx.store.mutate((d, t) => recordAuthCheck(d, a.id, this.checkInput(check), t))
          }
        }
      }
    } catch {
      result = { ok: false, code: 'not-started' }
    } finally {
      burn()
      if (this.signIns.get(a.id) === run) this.signIns.delete(a.id)
      // A reading the page noted while this ran is of the sign-in it replaces.
      this.dropUsageReadings(a.id)
      lease?.release()
      this.changed()
    }
    if (refusal) return refusal
    if (staged) return staged
    if (recorded) {
      const bad = this.fromStore(recorded)
      if (bad) {
        // The realm changed but the record could not say so: nothing launches
        // on the account until a later check is recorded.
        this.unrecordedSignIns.set(a.id, observedClass)
        this.changed()
        return bad
      }
      this.unrecordedSignIns.delete(a.id)
      // A different kind of sign-in than the record's: the account is now
      // blocked until the user confirms it in Accounts.
      if (recorded.ok && findAccount(recorded.doc, a.id)?.operationalState === 'blocked') return failure('sign-in-changed', undefined, { state: 'signed-in' })
      return { ok: true, state: 'signed-in' }
    }
    return this.fromAuth(result)
  }

  /** CODEXID review round, F1: an account signed in with no subject on
   *  record (one an earlier build set up and nothing has checked since) has
   *  its own sign-in read before a sign in again decides anything, and that
   *  reading recorded exactly as a status check records it (recordAuthCheck:
   *  a first reliable reading is adopted, never a mismatch). The decision
   *  (decideReauth) then compares the new sign-in with who the account is,
   *  not only with the user's answer. Only a reading that names someone is
   *  recorded here: one that cannot run, or that names nobody (an API key, a
   *  sign-in this app cannot read), changes nothing and the user's answer
   *  decides, as before. A reading that is already another live account's
   *  records nothing (round 3): it says only that this account's old sign-in
   *  is a duplicate, and the sign-in the user is about to run decides: as the
   *  right ChatGPT account it moves the account there, as the taken one it
   *  is refused at the decision. A reading of another kind than the record's
   *  holds the account and refuses the sign in again before any sign-in
   *  runs: it reads Needs attention, exactly as after Check sign-in. The
   *  account's realm is only checked. Run under the caller's sign-in lease. */
  private async recordFirstSignInReading(store: AccountRegistryStore, p: ProviderPackage, accountId: string): Promise<AccountsFailure | null> {
    const doc = store.current()
    const a = doc ? findAccount(doc, accountId) : undefined
    if (!a || !p.auth || a.lastKnownAuthState !== 'signed-in') return null
    if (a.providerSubject !== undefined && a.providerAuthorityId !== undefined) return null
    if (this.cliRefusal(p.id)) return null
    await this.ensureDiscovered(p)
    if (this.cliRefusal(p.id)) return null
    const status = await p.auth.status({ authRealmId: a.authRealmId }).catch(() => null)
    if (!status?.ok || status.state !== 'signed-in' || status.providerSubject === undefined || status.providerAuthorityId === undefined) return null
    // Decided inside the one transition that would record it, so another
    // account taking the reading meanwhile cannot slip between the two.
    const recorded = await store.mutate((d, t) => (readingHeldByAnotherAccount(d, accountId, status)
      ? { ok: true as const, doc: d }
      : recordAuthCheck(d, accountId, this.checkInput(status), t)))
    // Not saved: nothing is decided on a reading the record does not hold.
    const bad = this.fromStore(recorded)
    if (bad) return bad
    return recorded.ok && findAccount(recorded.doc, accountId)?.operationalState === 'blocked' ? failure('sign-in-changed', undefined, { state: 'signed-in' }) : null
  }

  /** The staged half of signInAgain (design 9.2), run while the caller holds
   *  the account's sign-in lease (nothing launches on it meanwhile) and its
   *  sign-in claim. The replacement realm is journalled and its folder made
   *  before the provider's login runs there; its sign-in is verified in it;
   *  who signed in is decided; only then does the account switch, in one
   *  registry transition. Anything that stops it before the switch signs
   *  the replacement out and removes it (abandonSetup), leaving the account
   *  exactly as it was; if that cannot finish, the replacement stays listed
   *  under the unfinished setups, where Discard finishes it. */
  private async stagedSignInAgain(
    store: AccountRegistryStore, p: ProviderPackage, accountId: string, method: SignInMethod,
    secretHandle: string | undefined, run: SignInRun, onOutput?: (text: string) => void, onPhase?: (phase: SignInPhase) => void,
  ): Promise<AccountsResult<SignInAgainResult>> {
    if (!p.auth || !p.realmFolders) return failure('unsupported')
    const stagedId = makeOpaqueId('account', this.deps.randomHex())
    const realmId = makeOpaqueId('realm', this.deps.randomHex())
    const begun = await store.mutate((d, t) => beginAccountReauth(d, { accountId: stagedId, realmId, replacesAccountId: accountId, method }, t))
    const notBegun = this.fromStore(begun)
    if (notBegun) return notBegun
    // The run holds the replacement too: a Discard of it, or its
    // completion as a setup, waits for this run to end.
    this.signIns.set(stagedId, run)
    this.dropServed(accountId)
    let keep = false
    // Only a folder this run made is signed out and removed; one it found
    // there is never touched (only the reservation goes).
    let made = false
    const drop = async () => {
      if (this.signIns.get(stagedId) === run) this.signIns.delete(stagedId)
      if (!made) {
        const dropped = await store.mutate((d) => (d.journals.some((j) => j.accountId === stagedId) ? abandonAccountSetup(d, stagedId) : { ok: true, doc: d }))
        if (!dropped.ok) this.log(`a staged sign-in's reservation was not dropped (${dropped.code}); it stays listed`)
        return
      }
      const dropped = await this.abandonSetup({ accountId: stagedId }).catch((): AccountsResult => failure('internal'))
      if (!dropped.ok) this.log(`a staged sign-in's replacement was not removed (${dropped.code}); it stays listed`)
    }
    try {
      const prepared = await p.realmFolders.prepare({ authRealmId: realmId }).catch(() => ({ ok: false as const, code: 'io-failed' as const, created: undefined }))
      if (prepared.ok && prepared.created === true) made = true
      if (!prepared.ok) {
        this.log(`a sign in again for a ${p.id} account stopped: the new sign-in's folder could not be prepared (${folderFailureCode(prepared.code)})`)
        await drop()
        return failure((prepared.code ?? 'io-failed') as AccountsFailureCode, 'The account folder could not be prepared.')
      }
      // A folder that was already there is not this run's: never signed in
      // to, adopted or removed here.
      if (!made) {
        await drop()
        return failure('changed', 'The folder for the new sign-in already existed, so nothing was changed. Try again.')
      }
      const ran = await this.loginUnderCliRule(p, { authRealmId: realmId }, method, {
        ...(secretHandle !== undefined ? { secretHandle } : {}),
        onOutput: (text) => { try { onOutput?.(text) } catch { /* display only */ } },
        signal: run.controller.signal,
      })
      if ('refused' in ran) { await drop(); return ran.refused }
      const result = ran.result
      // A sign-in this run did not perform (the folder was signed in before
      // its login ran) is never adopted.
      if (result.code === 'already-signed-in') {
        await drop()
        return failure('changed', 'The folder for the new sign-in was already signed in, so nothing was changed. Try again.')
      }
      // Signed in, also after a "failure" (a cancelled login may have
      // finished in the browser anyway): verified in the replacement.
      if (result.state !== 'signed-in') {
        await drop()
        return result.ok ? failure('not-signed-in', undefined, { state: result.state ?? 'unknown' }) : this.fromAuth(result)
      }
      // Credentials may exist from here: an interrupted run leaves a
      // journal that says so, and Discard signs it out.
      const marked = await store.mutate((d, t) => markSetupCredentialsWritten(d, stagedId, t))
      if (!marked.ok) this.log(`could not mark a staged sign-in's credentials as written (${marked.code})`)
      let observed: AuthOperationResult & { state: KnownAuthState } = { ...result, state: 'signed-in' }
      // The kind of sign-in (and any subject) as the replacement's own status
      // says, when the login did not say.
      if (observed.credential !== 'account' && observed.credential !== 'api-key') {
        const again = await p.auth.status({ authRealmId: realmId }).catch(() => null)
        if (again?.ok && again.state === 'signed-in') observed = again
      }
      if (observed.credential !== 'account' && observed.credential !== 'api-key') observed = { ...observed, credential: method === 'apiKey' ? 'api-key' : 'account' }
      const check = this.checkInput(observed)
      // The provider's rule again, right before anything is decided or
      // switched: switched off (or unanswered) meanwhile, nothing moves. The
      // replacement is signed out and removed once the provider is back
      // (it stays listed until then).
      const lost = this.cliRefusal(p.id)
      if (lost) { await drop(); return lost }
      const doc = store.current()
      const decided = doc ? decideReauth(doc, stagedId, check, true) : null
      if (!decided || !decided.ok) { await drop(); return failure('registry-unavailable') }
      if (decided.decision === 'conflict') {
        await drop()
        return failure('subject-conflict', 'That sign-in is already another account here. Nothing was changed.')
      }
      // Cancelled: nothing moves (final review round, F1). Asked again after
      // the copy and inside the switch's lock.
      const cancelled = (): AccountsFailure | null => (run.controller.signal.aborted ? failure('cancelled', REAUTH_CANCELLED) : null)
      if (decided.decision === 'separate') {
        const stop = cancelled()
        if (stop) { await drop(); return stop }
        // Someone else: never this account. The sign-in stays as a new
        // account's, for the user to name; this account keeps its own.
        let late: AccountsFailure | null = null
        const released = await store.mutate((d, t) => {
          late = cancelled()
          return late ? { ok: false, code: 'lifecycle', message: late.message } : releaseReauthAsSetup(d, stagedId, t)
        })
        const bad = late ?? this.fromStore(released)
        if (bad) { await drop(); return bad }
        keep = true
        this.signedInWith.set(stagedId, method)
        return { ok: true, state: 'signed-in', separateAccountId: stagedId }
      }
      // The earlier conversations go with the account (parity with an
      // in-place sign-in, which keeps them): its session transcripts and
      // prompt history are carried into the replacement BEFORE the switch,
      // while its own realm is still the one in use. A copy that cannot
      // finish changes nothing: the replacement is removed and the account
      // keeps its sign-in. A file with a name the app did not give it is
      // left behind (logged), never carried over.
      const account = store.current() ? findAccount(store.current()!, accountId) : undefined
      if (!account) { await drop(); return failure('not-found') }
      let notCarriedOver = 0
      if (p.realmFolders.copyHistory) {
        // The dialog says what the run is doing now: a long history takes a while.
        try { onPhase?.('carrying-history') } catch { /* display only */ }
        // The account's earlier realms: a file an earlier sign in again
        // carried over has its name there too, and only there.
        const earlier = earlierManagedRealms(store.current()!, accountId).map((r) => ({ authRealmId: r.id }))
        const copied = await p.realmFolders.copyHistory({ authRealmId: account.authRealmId }, { authRealmId: realmId }, { earlier, signal: run.controller.signal })
          .catch((): { ok: false; code: 'io-failed'; message?: string } => ({ ok: false, code: 'io-failed' }))
        if (!copied.ok) {
          await drop()
          if (copied.code === 'cancelled') return failure('cancelled', REAUTH_CANCELLED)
          // Too much to carry over: the bound, and the way that keeps them
          // (signed out, a sign in again runs in the account's own folder).
          const message = copied.code === 'too-large' && typeof copied.message === 'string'
            ? `${copied.message} To keep them, sign out of this account first, then sign in again: it then signs in within the account's own folder, where they stay.`
            : 'The earlier conversations could not be carried over to the new sign-in, so nothing was changed.'
          return failure((copied.code ?? 'io-failed') as AccountsFailureCode, message)
        }
        if ('skipped' in copied && typeof copied.skipped === 'number' && copied.skipped > 0) {
          notCarriedOver = copied.skipped
          this.log(`a sign in again left ${copied.skipped} earlier conversation file(s) behind: each has another name the app did not give it`)
        }
      }
      const stop = cancelled()
      if (stop) { await drop(); return stop }
      // The switch, under the registry lock, while this run's lease still
      // holds the account: nothing uses it, and nothing can start. The
      // provider's rule once more, inside that lock (review round 3, C2): a
      // provider switched off while the history was carried over switches
      // nothing; the replacement is removed once the provider is back.
      const atSwitch: { refused: AccountsFailure | null } = { refused: null }
      let switched = await store.mutate((d, t) => {
        atSwitch.refused = this.cliRefusal(p.id) ?? cancelled()
        return atSwitch.refused ? { ok: false, code: 'lifecycle', message: atSwitch.refused.message } : rebindAccountRealm(d, stagedId, check, t)
      })
      if (atSwitch.refused) { await drop(); return atSwitch.refused }
      if (!switched.ok && switched.code === 'persist-failed') {
        // The write may have reached the disk though it was reported as
        // failed: what the disk says is what the next start reads, so the
        // file is read again and decides (review round 2, L1-1).
        const onDisk = await store.reread()
        if (onDisk.ok && findAccount(onDisk.doc, accountId)?.authRealmId === realmId) {
          switched = onDisk
        } else if (onDisk.ok) {
          // Not switched on disk either: the replacement is nobody's yet.
          await drop()
          return failure('persist-failed', 'The new sign-in could not be saved, so it was removed. This account keeps its earlier sign-in.')
        } else {
          // The disk cannot be read: the new sign-in is kept and listed,
          // never signed out on a guess.
          keep = true
          return failure('persist-failed', 'The new sign-in could not be saved. It is kept under Unfinished setups; this account keeps its earlier sign-in for now.')
        }
      }
      const notSwitched = this.fromStore(switched)
      if (notSwitched) { await drop(); return notSwitched }
      keep = true
      this.unrecordedSignIns.delete(accountId)
      this.changed()
      // The old realm's sign-in removed, the replacement checked again.
      await this.settleOldSignIns(store, p, accountId, { revalidate: true })
      const now = store.current() ? findAccount(store.current()!, accountId) : undefined
      if (now?.operationalState === 'blocked') return failure('sign-in-changed', undefined, { state: 'signed-in' })
      // Files left behind are said, never only logged (final review round, F2).
      return { ok: true, state: now?.lastKnownAuthState ?? 'signed-in', ...(notCarriedOver > 0 ? { notCarriedOver } : {}) }
    } catch {
      if (!keep) await drop()
      return failure('internal')
    } finally {
      if (this.signIns.get(stagedId) === run) this.signIns.delete(stagedId)
      this.deps.secrets.discardForAccount(stagedId)
    }
  }

  /** Settle each realm an account moved off (a staged sign in again's old
   *  realm, or one kept in recovery). Design 9.2: its sign-in is removed
   *  only when that is proven never to invalidate the replacement, else it
   *  stays in a visible recovery state (oldSignInRule says which). Removed
   *  through the provider in that realm only; the realm is then retired and,
   *  when asked, the account's own realm checked again and recorded (the
   *  replacement revalidated after the cleanup). Not removed (kept, the
   *  provider unable to run, or a status or sign-out that did not answer):
   *  recovery, and the account keeps needing attention. At archive both
   *  sign-ins go, so the proof is not needed there. The caller holds the
   *  account (a lease or an exclusive hold). */
  private async settleOldSignIns(store: AccountRegistryStore, p: ProviderPackage, accountId: string, opts: { revalidate: boolean; archiving?: boolean }): Promise<void> {
    if (!p.auth) return
    const doc = store.current()
    // A legacy record signs in where it was created: nothing of it is
    // settled automatically (WP2 PR 4 review, U2.1).
    const self = doc ? findAccount(doc, accountId) : undefined
    if (!doc || !self || legacyRecordOf(doc, self)) return
    const old = unsettledSupersededRealms(doc, accountId)
    if (old.length === 0) return
    const rules = old.map((r) => this.oldSignInRule(p, r, opts.archiving === true))
    if (rules.includes('removable')) await this.ensureDiscovered(p)
    let anyCleaned = false
    for (const [i, r] of old.entries()) {
      let cleaned = false
      if (rules[i] === 'removable' && this.oldSignInRule(p, r, opts.archiving === true) === 'removable') {
        const status = await p.auth.status({ authRealmId: r.id }).catch(() => null)
        if (status?.ok && status.state === 'signed-out') cleaned = true
        else if (status?.ok) {
          const out = await p.auth.logout({ authRealmId: r.id }).catch(() => null)
          cleaned = out?.ok === true
        }
      }
      anyCleaned = anyCleaned || cleaned
      const settled = await store.mutate((d, t) => settleSupersededRealm(d, r.id, cleaned ? 'retired' : 'recovery', t))
      if (!settled.ok) this.log(`an old sign-in's state was not saved (${settled.code})`)
    }
    if (!opts.revalidate || !anyCleaned) return
    const account = store.current() ? findAccount(store.current()!, accountId) : undefined
    if (!account) return
    const again = await p.auth.status({ authRealmId: account.authRealmId }).catch(() => null)
    if (!again?.ok) return
    const recorded = await store.mutate((d, t) => recordAuthCheck(d, accountId, this.checkInput(again), t))
    if (!recorded.ok) this.log(`a sign-in check after removing an old sign-in was not saved (${recorded.code})`)
  }

  /** Whether an old sign-in may be removed now: `kept` -- not proven safe
   *  for the new one (the provider's `auth.retireReplaced` stays off until
   *  evidence shows its sign-out there never signs the replacement out), or
   *  its folder's credentials are not known to be its own file (a keyring or
   *  automatic store could be shared); `unavailable` -- the provider cannot
   *  run a status check and a sign-out now. At archive the proof is not
   *  needed: both sign-ins go. */
  private oldSignInRule(p: ProviderPackage, realm: AuthRealm, archiving: boolean): OldSignInRule {
    if (!archiving && !(this.capability(p, 'auth.retireReplaced').enabled && realm.credentialStoreMode === 'file')) return 'kept'
    if (this.cliRefusal(p.id) || !this.capability(p, 'auth.status').enabled || !this.capability(p, 'auth.logout').enabled) return 'unavailable'
    return 'removable'
  }

  /** What the account's row says about its old sign-in: kept (the app does
   *  not remove it yet), unavailable (it cannot now), or failed (a removal
   *  did not finish; a check tries again). */
  private oldSignInView(p: ProviderPackage | null, old: readonly AuthRealm[]): NonNullable<AccountView['oldSignInLeft']> {
    if (!p?.auth) return 'unavailable'
    const rules = old.map((r) => this.oldSignInRule(p, r, false))
    if (rules.includes('kept')) return 'kept'
    if (rules.includes('unavailable')) return 'unavailable'
    return 'failed'
  }

  /** At start (review round 1, Q2): an old sign-in a sign in again left when
   *  the app closed before it was settled is settled now, by the same rule
   *  as after the switch, under an operation lease on its account. Refused
   *  (the provider off, the account in use) it waits for the account's next
   *  check. Never throws. */
  async settleLeftoverSignIns(): Promise<void> {
    const ready = this.ready()
    if ('ok' in ready) return
    for (const a of ready.doc.accounts) {
      if (!ready.doc.realms.some((r) => r.ownerProviderAccountId === a.id && r.id !== a.authRealmId && r.lifecycle === 'retiring')) continue
      const p = this.pkg(a.providerId)
      if (!p?.auth) continue
      const lease = await this.operationLease(ready.store, a.id, a.providerId).catch((): AccountsFailure => failure('internal'))
      if ('ok' in lease) continue
      try {
        await this.settleOldSignIns(ready.store, p, a.id, { revalidate: true })
      } catch (e) {
        this.log(`an old sign-in was not settled at start (${e instanceof Error ? e.message : String(e)})`)
      } finally {
        lease.release()
      }
    }
  }

  /** Cancel a sign-in this renderer started; nothing else. */
  cancelSignIn(input: { accountId: string }, senderId: number): AccountsResult {
    const run = this.signIns.get(input.accountId)
    if (!run || run.senderId !== senderId) return failure('not-found')
    run.controller.abort()
    return { ok: true }
  }

  /** Verify the realm is signed in, name it, and make it a selectable account. */
  async completeSetup(input: { accountId: string; identity: SetupIdentityChoice }): Promise<AccountsResult<{ accountId: string }>> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const j = ready.doc.journals.find((x) => x.accountId === input.accountId)
    if (!j) return failure('not-found')
    const p = this.pkg(j.providerId)
    if (!p?.auth) return failure('unsupported')
    // Only a setup of an account this app manages is finished here. The
    // provider's own default home was taken in by adoptExternalDefault alone
    // (2.1.1-beta.2's "Use this sign-in", refused since): its reservation, a
    // check's or an adoption's, left by an earlier run, is never committed.
    if (findRealm(ready.doc, j.realmId)?.ownership !== 'conductor-managed' || this.externalReservations.has(j.accountId)) return failure('unsupported')
    // A staged sign in again of an existing account is not a new account:
    // it ends in its switch, or is discarded (a separate account is released
    // as a plain setup first).
    if (j.replacesAccountId !== undefined) return failure('unsupported', 'This sign-in belongs to a sign in again that did not finish: discard it, then sign in again.')
    if (j.state === 'discarding') return failure('unsupported', 'This setup is being discarded: discard it again to finish.')
    const notNow = this.cliRefusal(p.id)
    if (notNow) return notNow
    if (!this.capability(p, 'auth.status').enabled) return failure('capability-disabled')
    if (this.signIns.has(j.accountId)) return failure('busy')
    if (input.identity.mode === 'new' && !isIdentityColourKey(input.identity.colourKey)) return failure('invalid-value', 'That colour is not available.')
    // Held for the check and the commit: an abandon or a sign-in cannot run
    // meanwhile, and one already running refuses this.
    const lease = await this.operationLease(ready.store, j.accountId, j.providerId)
    if ('ok' in lease) return lease
    try {
      await this.ensureDiscovered(p)
      const status = await p.auth.status({ authRealmId: j.realmId }).catch((): AuthOperationResult & { state: KnownAuthState } => ({ ok: false, code: 'not-started', state: 'error' }))
      if (!status.ok) return this.fromAuth(status)
      if (status.state !== 'signed-in') return failure('not-signed-in', undefined, { state: status.state })
      const identityId = input.identity.mode === 'link' ? input.identity.identityId : makeOpaqueId('identity', this.deps.randomHex())
      const choice = input.identity
      // The flow this run signed in with, else the one the setup began with
      // (a setup finished after a restart), so the record keeps a kind of
      // credential the next check can compare.
      const began = SIGN_IN_METHODS.includes(j.method as SignInMethod) ? j.method as SignInMethod : undefined
      const authMethod = methodFromCredential(status.credential, this.signedInWith.get(j.accountId) ?? began)
      const committed = await ready.store.mutate((d, t) => chain(d, [
        ...(choice.mode === 'new' ? [(x: ProviderRegistryDoc) => createIdentity(x, { id: identityId, friendlyName: choice.friendlyName, colourKey: choice.colourKey, ...(choice.groupId !== undefined ? { groupId: choice.groupId } : {}) }, t)] : []),
        // Any subject the provider's status reported is recorded now (design
        // 9.3 step 4), so a later sign in again can be compared against it.
        (x) => commitAccountSetup(x, j.accountId, { identityId, authMethod, lastKnownAuthState: 'signed-in', identityAssurance: 'user-asserted', ...subjectOf(status) }, t),
      ]))
      const bad = this.fromStore(committed)
      if (bad) return bad
      this.signedInWith.delete(j.accountId)
      this.deps.secrets.discardForAccount(j.accountId)
      return { ok: true, accountId: j.accountId }
    } finally {
      lease.release()
    }
  }

  /** Drop a setup: sign its realm out through the provider, remove its
   *  folder, and only then the journal. Any failure keeps the journal, so
   *  the setup stays visible and nothing is left unmanaged. */
  async abandonSetup(input: { accountId: string }): Promise<AccountsResult> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const j = ready.doc.journals.find((x) => x.accountId === input.accountId)
    if (!j) return failure('not-found')
    if (this.signIns.has(j.accountId)) return failure('busy')
    const external = findRealm(ready.doc, j.realmId)?.ownership === 'external-default'
    const p = this.pkg(j.providerId)
    const runsCli = !external && !!p?.auth && !!p.realmFolders
    if (runsCli) {
      // Signing the realm out needs the provider's CLI: the setup is kept
      // (visible, retryable) rather than its folder left unchecked.
      const notNow = this.cliRefusal(j.providerId)
      if (notNow) return notNow
      if (!this.capability(p!, 'auth.status').enabled || !this.capability(p!, 'auth.logout').enabled) return failure('capability-disabled')
    }
    const release = await ready.store.exclusive((): (() => void) | AccountsFailure => {
      const notNow = runsCli ? this.cliRefusal(j.providerId) : null
      if (notNow) return notNow
      return this.deps.leases.hold(j.accountId, j.providerId) ?? failure('busy')
    })
    if (typeof release !== 'function') return release
    // Listed as running from here until it ends, whatever it ends with.
    this.discardsRunning.add(j.accountId)
    this.changed()
    try {
      // Write-ahead (review round 2, L1-1): the registry says this setup is
      // being discarded, on disk, before anything is signed out or removed.
      // A write that did not land stops here with nothing touched; a Discard
      // cut short afterwards is finished by the next one. The document it
      // writes is the one this process holds, so a switch or a completion
      // whose write was reported as failed is undone on disk first.
      const marked = await ready.store.mutate((d, t) => markSetupDiscarding(d, j.accountId, t))
      const notMarked = this.fromStore(marked)
      if (notMarked) return notMarked
      if (runsCli && p?.auth && p.realmFolders) {
        await this.ensureDiscovered(p)
        const status = await p.auth.status({ authRealmId: j.realmId }).catch(() => null)
        if (status?.ok && status.state === 'signed-in') {
          const out = await p.auth.logout({ authRealmId: j.realmId }).catch((): AuthOperationResult => ({ ok: false, code: 'not-started' }))
          if (!out.ok) return this.fromAuth(out)
        }
        // A sign in again's replacement may hold the history carried over
        // into it: that bound, not the removal's own, applies to it.
        const removed = await p.realmFolders.remove({ authRealmId: j.realmId }, { contents: 'all', ...(j.replacesAccountId !== undefined ? { holdsHistory: true } : {}) })
          .catch(() => ({ ok: false as const, code: 'io-failed' as const }))
        if (!removed.ok) return failure((removed.code ?? 'io-failed') as AccountsFailureCode, 'The account folder could not be removed; the setup is kept.')
      }
      const dropped = await ready.store.mutate((d) => abandonAccountSetup(d, j.accountId))
      const bad = this.fromStore(dropped)
      if (bad) return bad
      this.signedInWith.delete(j.accountId)
      this.deps.secrets.discardForAccount(j.accountId)
      return { ok: true }
    } finally {
      this.discardsRunning.delete(j.accountId)
      release()
      this.changed()
    }
  }

  // -------------------------------------------------------------------------
  // The first sign-in on this computer (2.1.3-beta.45, the one short setup)
  // -------------------------------------------------------------------------

  /** The one door an assistant is signed in by while the app holds no account of it: a package with a way of its own
   *  signs in on this computer, in a terminal the app owns (deps.signInTerminal); for one without, the app makes an
   *  account of its own and signs it in as Settings does. The answer names the account that signed in, read after the
   *  sign-in. One at a time for each assistant. */
  async firstSignIn(input: { providerId: ProviderId }, senderId: number, onOutput?: (text: string) => void): Promise<AccountsResult<{ signIn: FirstSignInAnswer }>> {
    const p = this.pkg(input.providerId)
    const own = !!p?.setup?.firstSignIn
    if (!p || (!own && !this.managesAccounts(p))) return failure('unsupported')
    const notNow = this.cliRefusal(p.id)
    if (notNow) return notNow
    if (!own) {
      const refused = this.methodAllowed(p, 'browser')
      if (refused) return refused
    }
    if (this.firstSignIns.has(p.id)) return failure('busy')
    // Claimed before any await: a second call is busy, and a window that goes away gives this one up.
    const run: FirstSignInRunning = { controller: new AbortController(), senderId, own }
    this.firstSignIns.set(p.id, run)
    this.changed()
    const say = (text: string): void => { try { onOutput?.(text) } catch { /* display only */ } }
    try {
      return own ? await this.signInItsOwnWay(p, run, say) : await this.signInAnAccount(p, run, say)
    } finally {
      this.firstSignIns.delete(p.id)
      this.changed()
    }
  }

  /** The window that asked gives its first sign-in up. */
  cancelFirstSignIn(input: { providerId: ProviderId }, senderId: number): AccountsResult {
    const run = this.firstSignIns.get(input.providerId)
    if (!run || run.senderId !== senderId) return failure('not-found')
    this.giveUp(run)
    return { ok: true }
  }

  /** Every sign-in under way is given up (a first one, a new account's, a sign
   *  in again): the app is quitting or an update is being installed. */
  stopSignIns(): void {
    for (const run of this.firstSignIns.values()) this.giveUp(run)
    for (const run of this.signIns.values()) run.controller.abort()
  }

  private giveUp(run: FirstSignInRunning): void {
    run.controller.abort()
    if (run.accountId !== undefined) this.signIns.get(run.accountId)?.controller.abort()
  }

  private async signInItsOwnWay(p: ProviderPackage, run: FirstSignInRunning, say: (text: string) => void): Promise<AccountsResult<{ signIn: FirstSignInAnswer }>> {
    const door: FirstSignInRun = {
      terminal: async (command) => this.deps.signInTerminal
        ? this.deps.signInTerminal(p.id, command, { signal: run.controller.signal, onLine: say })
        : 'not-started',
    }
    let result: FirstSignInResult
    try {
      result = await p.setup!.firstSignIn!(door)
    } catch (e) {
      this.log(`the first sign-in of ${p.id} failed (${e instanceof Error ? e.message : String(e)})`)
      result = { outcome: 'failed' }
    }
    if (result.outcome !== 'signed-in') return { ok: true, signIn: { outcome: result.outcome } }
    // The account the package's way left on the app's own list is taken into the registry before the answer.
    await this.writeThroughProviders([p.id])
    return { ok: true, signIn: { outcome: 'signed-in', who: signedInAs(result.account) } }
  }

  private async signInAnAccount(p: ProviderPackage, run: FirstSignInRunning, say: (text: string) => void): Promise<AccountsResult<{ signIn: FirstSignInAnswer }>> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    if (ready.doc.accounts.some((a) => a.providerId === p.id && a.lifecycle !== 'archived')) {
      return failure('already-signed-in', 'This app already has an account of this assistant. Sign in to it in Settings, Accounts.')
    }
    const begun = await this.beginSetup({ providerId: p.id, method: 'browser' })
    if (!begun.ok) return begun
    const accountId = begun.accountId
    run.accountId = accountId
    /** Nothing was signed in: the setup goes, and Settings shows it if it could not. */
    const dropped = async (outcome: 'given-up' | 'failed'): Promise<AccountsResult<{ signIn: FirstSignInAnswer }>> => {
      const gone = await this.abandonSetup({ accountId })
      if (!gone.ok) this.log(`a first sign-in's setup of ${p.id} was kept (${gone.code})`)
      return { ok: true, signIn: { outcome } }
    }
    if (run.controller.signal.aborted) return dropped('given-up')
    const signed = await this.signIn({ accountId, method: 'browser' }, run.senderId, say)
    if (!signed.ok) return dropped(run.controller.signal.aborted ? 'given-up' : 'failed')
    const taken = new Set((this.currentStore()?.current()?.identities ?? []).map((i) => i.colourKey))
    const free = IDENTITY_COLOR_KEYS.find((k) => !taken.has(k)) ?? IDENTITY_COLOR_KEYS[0]
    const done = await this.completeSetup({ accountId, identity: { mode: 'new', colourKey: free } })
    if (!done.ok) {
      if (done.code === 'not-signed-in') return dropped(run.controller.signal.aborted ? 'given-up' : 'failed')
      // Signed in, and not recorded: the setup is kept, and Settings can finish it.
      this.log(`a first sign-in of ${p.id} was not completed (${done.code})`)
      return { ok: true, signIn: { outcome: 'failed' } }
    }
    const account = this.currentStore()?.current()?.accounts.find((a) => a.id === accountId)
    return { ok: true, signIn: { outcome: 'signed-in', who: signedInAs(account?.providerLabel) } }
  }

  // -------------------------------------------------------------------------
  // Accounts (5.3, 11)
  // -------------------------------------------------------------------------

  private accountContext(accountId: string): { store: AccountRegistryStore; doc: ProviderRegistryDoc; p: ProviderPackage | null; external: boolean; legacy: boolean; legacyRecord: boolean; realmActive: boolean } | AccountsFailure {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const a = findAccount(ready.doc, accountId)
    if (!a) return failure('not-found')
    const realm = findRealm(ready.doc, a.authRealmId)
    return {
      ...ready, p: this.pkg(a.providerId), external: realm?.ownership === 'external-default', legacy: isLegacyLinked(ready.doc, accountId),
      legacyRecord: legacyRecordOf(ready.doc, a),
      realmActive: realm?.lifecycle === 'active' && realm.ownerProviderAccountId === accountId,
    }
  }

  /** Whether a provider operation may run on this account at all: the
   *  provider offers it, the account is not archived and its realm is live
   *  (an archived external record names the same home a newer account may
   *  use -- its leases are that account's, not this one's), the provider is
   *  on and answered (cliRefusal), and every capability the operation uses
   *  is enabled. */
  private runnable(
    ctx: { p: ProviderPackage | null; realmActive: boolean },
    a: { lifecycle: AccountLifecycle; providerId: ProviderId },
    caps: readonly CapabilityKey[],
  ): AccountsFailure | null {
    if (!ctx.p?.auth) return failure('unsupported')
    if (a.lifecycle === 'archived' || !ctx.realmActive) return failure('lifecycle', 'This account is archived; nothing runs on it here.')
    const notNow = this.cliRefusal(a.providerId)
    if (notNow) return notNow
    for (const c of caps) if (!this.capability(ctx.p, c).enabled) return failure('capability-disabled')
    return null
  }

  /** Take an operation lease under the registry lock -- only while the
   *  provider is on and answered (cliRefusal) and nothing holds the account
   *  (nor, for a setup, a sign-in runs on it) -- or say why not. */
  private async operationLease(store: AccountRegistryStore, accountId: string, providerId: ProviderId): Promise<AccountLease | AccountsFailure> {
    const ownerId = `op-${++this.opSeq}`
    return store.exclusive((): AccountLease | AccountsFailure => {
      const notNow = this.cliRefusal(providerId)
      if (notNow) return notNow
      if (this.signIns.has(accountId)) return failure('busy')
      const r = this.deps.leases.add(accountId, providerId, { kind: 'operation', ownerId })
      return r.ok ? r.lease : failure('busy')
    })
  }

  /** Take the account exclusively under the registry lock, or say why not. */
  private async exclusiveHold(store: AccountRegistryStore, accountId: string, providerId: ProviderId): Promise<(() => void) | AccountsFailure> {
    const r = await store.exclusive(() => {
      // Under the lock a switch-off takes: never both. What runs under this
      // hold (a sign-out, an archive's check) runs the CLI: cliRefusal.
      const notNow = this.cliRefusal(providerId)
      if (notNow) return notNow
      const release = this.deps.leases.hold(accountId, providerId)
      return release ?? (this.deps.leases.count(accountId) > 0 ? failure('consumers', undefined, { consumers: this.deps.leases.count(accountId) }) : failure('busy'))
    })
    return r
  }

  /** The provider's status check on one account, recorded. Single-flight
   *  per account: a check asked for while one runs joins it, so a burst of
   *  "Check sign-in" clicks starts one CLI process and holds one lease. */
  refreshStatus(input: { accountId: string }): Promise<AccountsResult<{ state: KnownAuthState }>> {
    const key = String(input?.accountId)
    const running = this.statusChecks.get(key)
    if (running) return running
    const check = this.runStatusCheck(input).finally(() => { this.statusChecks.delete(key) })
    this.statusChecks.set(key, check)
    return check
  }

  private async runStatusCheck(input: { accountId: string }): Promise<AccountsResult<{ state: KnownAuthState }>> {
    const ctx = this.accountContext(input.accountId)
    if ('ok' in ctx) return ctx
    const a = findAccount(ctx.doc, input.accountId)!
    const refused = this.runnable(ctx, a, ['auth.status'])
    if (refused) return refused
    const lease = await this.operationLease(ctx.store, a.id, a.providerId)
    if ('ok' in lease) return lease
    let status: AuthOperationResult & { state: KnownAuthState }
    try {
      await this.ensureDiscovered(ctx.p!)
      // An old sign-in a sign in again left (kept in recovery, or the app
      // closed before it was removed): removed first. This check of the
      // account's own realm is then the replacement's revalidation.
      await this.settleOldSignIns(ctx.store, ctx.p!, a.id, { revalidate: false })
      status = await ctx.p!.auth!.status({ authRealmId: a.authRealmId }).catch(() => ({ ok: false, code: 'not-started' as const, state: 'error' as const }))
    } finally {
      lease.release()
    }
    // A check that could not run is not evidence about the account.
    if (!status.ok) return this.fromAuth(status)
    // After a sign-in the record could not take, a status that names no kind
    // is compared with the kind that sign-in left, not taken as clean.
    const checked = this.checkInput(status)
    const remembered = this.unrecordedSignIns.get(a.id)
    if (status.state === 'signed-in' && checked.observedCredential === undefined && remembered !== undefined) checked.observedCredential = remembered
    const recorded = await ctx.store.mutate((d, t) => recordAuthCheck(d, a.id, checked, t))
    const bad = this.fromStore(recorded)
    if (bad) return bad
    if (this.unrecordedSignIns.delete(a.id)) this.changed()
    return { ok: true, state: status.state }
  }

  /** "This is still my account": the explicit reconcile after a blocked
   *  check (design 5.3, 5.5), and the only way to clear `blocked`. Checks
   *  the realm now and makes the record say what it holds; the user's
   *  request is the vouching. A check that cannot run changes nothing. */
  async reconcileSignIn(input: { accountId: string }): Promise<AccountsResult<{ state: KnownAuthState }>> {
    const ctx = this.accountContext(input.accountId)
    if ('ok' in ctx) return ctx
    const a = findAccount(ctx.doc, input.accountId)!
    const refused = this.runnable(ctx, a, ['auth.status'])
    if (refused) return refused
    const lease = await this.operationLease(ctx.store, a.id, a.providerId)
    if ('ok' in lease) return lease
    let status: AuthOperationResult & { state: KnownAuthState }
    try {
      await this.ensureDiscovered(ctx.p!)
      status = await ctx.p!.auth!.status({ authRealmId: a.authRealmId }).catch(() => ({ ok: false, code: 'not-started' as const, state: 'error' as const }))
    } finally {
      lease.release()
    }
    if (!status.ok) return this.fromAuth(status)
    const r = await ctx.store.mutate((d, t) => reconcileAccountSignIn(d, a.id, this.checkInput(status), t))
    const bad = this.fromStore(r)
    if (bad) return bad
    // The record now says what the realm holds, which may be another sign-in.
    this.dropUsageReadings(a.id)
    if (this.unrecordedSignIns.delete(a.id)) this.changed()
    return { ok: true, state: status.state }
  }

  /** What a status reported, as the registry records and compares it: the
  *  state, the kind of credential, and any subject, authority and label the
  *  provider reported (the registry judges whether they are reliable; Codex
  *  reports them for a ChatGPT sign-in, CODEXID). */
  private checkInput(status: AuthOperationResult & { state: KnownAuthState }): { state: KnownAuthState; observedCredential?: CredentialClass; providerSubject?: string; providerAuthorityId?: string; providerLabel?: string } {
    const c = status.state === 'signed-in' ? observedCredential(status.credential) : undefined
    return { state: status.state, ...(c ? { observedCredential: c } : {}), ...subjectOf(status) }
  }

  /** Design 5.5: before an operation that acts on an external home, check
   *  that it still holds the sign-in the record says. The check is recorded;
   *  a different sign-in (or one already blocked) refuses the operation
   *  until the user reconciles it. A check that cannot run proves nothing
   *  either way and is reported as such. Runs under the caller's hold. */
  private async externalStillMatches(
    store: AccountRegistryStore, p: ProviderPackage, accountId: string, realmId: string,
    opts: { unansweredBlocks: boolean; launch?: boolean },
  ): Promise<AccountsFailure | null> {
    // Blocked is sticky: an account already blocked stays refused, answer or not.
    const blocked = () => (store.current() && findAccount(store.current()!, accountId)?.operationalState === 'blocked' ? failure('sign-in-changed') : null)
    const notNow = this.cliRefusal(p.id)
    if (notNow) return opts.unansweredBlocks ? notNow : blocked()
    if (!this.capability(p, 'auth.status').enabled) return opts.unansweredBlocks ? failure('capability-disabled') : blocked()
    await this.ensureDiscovered(p)
    // A check of the CLI can be a long wait: the rule is asked again right
    // before the CLI is.
    const off: { now: AccountsFailure | null } = { now: null }
    const ask = async (): Promise<AuthOperationResult & { state: KnownAuthState }> => {
      off.now = this.cliRefusal(p.id)
      if (off.now) return { ok: false, code: 'not-started', state: 'error' }
      return p.auth!.status({ authRealmId: realmId }).catch((): AuthOperationResult & { state: KnownAuthState } => ({ ok: false, code: 'not-started', state: 'error' }))
    }
    const status = opts.launch === true ? await this.afterChecks(p, ask) : await ask()
    if (off.now) return opts.unansweredBlocks ? off.now : blocked()
    if (!status.ok) return opts.unansweredBlocks ? this.fromAuth(status) : blocked()
    const recorded = await store.mutate((d, t) => recordAuthCheck(d, accountId, this.checkInput(status), t))
    if (!recorded.ok) return this.fromStore(recorded)
    const now = findAccount(recorded.doc, accountId)
    return now?.operationalState === 'blocked' ? failure('sign-in-changed', undefined, { state: status.state }) : null
  }

  /** Sign an account's realm out. Blocked while anything uses the account;
   *  an external home needs the user's acknowledgement of its wider effect. */
  async logout(input: { accountId: string; acknowledgeExternal?: boolean }): Promise<AccountsResult<{ state: KnownAuthState }>> {
    const ctx = this.accountContext(input.accountId)
    if ('ok' in ctx) return ctx
    const a = findAccount(ctx.doc, input.accountId)!
    const refused = this.runnable(ctx, a, ctx.external ? ['auth.logout', 'auth.status'] : ['auth.logout'])
    if (refused) return refused
    if (ctx.external && input.acknowledgeExternal !== true) return failure('acknowledgement-required')
    const p = ctx.p!
    // Usage track MP8 (#49): a fresh read under way is stopped and has
    // ended, and none starts, before the hold: it never makes a sign-out
    // refuse as "in use".
    const unbar = await this.settleUsageRead(a.id)
    let release: (() => void) | AccountsFailure
    try { release = await this.exclusiveHold(ctx.store, a.id, a.providerId) } finally { unbar() }
    if (typeof release !== 'function') return release
    this.dropServed(a.id)
    try {
      if (ctx.external) {
        // The sign-out itself needs the CLI, so a check that cannot run blocks it.
        const changed = await this.externalStillMatches(ctx.store, p, a.id, a.authRealmId, { unansweredBlocks: true })
        if (changed) return changed
      }
      await this.ensureDiscovered(p)
      // The user's acknowledgement goes with the sign-out whenever it was
      // given (always, for an external home, by the check above): a provider
      // may hold another account's realm to be this computer's own sign-in
      // too (a Claude primary profile, and every Claude profile on macOS) and
      // run its sign-out only with it (WP2 PR 4 review, A2-S1).
      const acknowledged = input.acknowledgeExternal === true
      const out = await p.auth!.logout({ authRealmId: a.authRealmId }, acknowledged ? { acknowledgeExternalRealm: true } : {})
        .catch((): AuthOperationResult => ({ ok: false, code: 'not-started' }))
      if (!out.ok && out.code === 'external-ack-required' && !acknowledged) {
        return failure('acknowledgement-required', typeof out.message === 'string' && out.message ? out.message : undefined)
      }
      // What the sign-out left, as far as it is known: a sign-out that may
      // have run but whose result was not read back is not evidence of
      // either state, so the account needs a check (review round 2, L2-1).
      const state = signOutLeft(out)
      if (state) {
        const recorded = await ctx.store.mutate((d, t) => recordAuthCheck(d, a.id, { state }, t))
        if (!recorded.ok) this.log(`a sign-out result was not saved (${recorded.code})`)
      }
      if (!out.ok) return this.fromAuth(out)
      this.failedSignIns.delete(a.id)
      // Signed out: an old sign-in a sign in again left goes too (as at
      // archive: nothing of the account stays signed in; review round 2, L1-2).
      await this.settleOldSignIns(ctx.store, p, a.id, { revalidate: false, archiving: true })
      return { ok: true, state: 'signed-out' }
    } finally {
      release()
    }
  }

  async setLifecycle(input: { accountId: string; lifecycle: AccountLifecycle; acknowledgeExternal?: boolean }): Promise<AccountsResult> {
    // Usage track MP8 (#49): a lifecycle change (an inactivate or archive
    // above all) stops a fresh read of the account and waits for its
    // process chain first, and none starts while it runs: a read never makes
    // either refuse as "in use".
    // An id that names no account is refused before anything is settled
    // (Q3: no settle count for a stranger).
    const known = this.accountContext(input?.accountId)
    if ('ok' in known) return known
    const unbar = await this.settleUsageRead(input.accountId)
    this.dropServed(input.accountId)
    try {
      return await this.changeLifecycle(input)
    } finally {
      unbar()
    }
  }

  private async changeLifecycle(input: { accountId: string; lifecycle: AccountLifecycle; acknowledgeExternal?: boolean }): Promise<AccountsResult> {
    const ctx = this.accountContext(input.accountId)
    if ('ok' in ctx) return ctx
    const a = findAccount(ctx.doc, input.accountId)!
    const next = input.lifecycle
    if (a.lifecycle === 'archived' && next === 'inactive') {
      // O5 (2.1.1-beta.3, owner decision 2026-10-11): an archived account
      // for the provider's own sign-in on this computer (one 2.1.1-beta.2
      // registered) never comes back: archiving it is how a user moves off
      // that retired sign-in, so Restore would take it in again. Refused
      // first, whatever else holds, and nothing changes.
      if (ctx.external) return this.externalSignInRetired(a.providerId, 'restore')
      // Restore (design 5.3): back to inactive, its realm live again, and
      // nothing about its sign-in trusted until making it active checks it.
      // Only while the provider is on: an account of a provider that is off
      // is listed, never managed.
      const notNow = this.cliRefusal(a.providerId)
      if (notNow) return notNow
      const r = await ctx.store.mutate((d, t) => restoreArchivedAccount(d, a.id, t))
      return this.fromStore(r) ?? { ok: true }
    }
    const apply = async (opts: { archiveCleared?: boolean } = {}): Promise<AccountsResult> => {
      let consumers = 0
      let sessions: string[] = []
      let unnamed = 0
      let held = false
      let inUse = false
      let noop = false
      let changedMeanwhile = false
      const r = await ctx.store.mutate((d, t) => {
        noop = findAccount(d, a.id)?.lifecycle === next
        // Under the lock that applies it: a sign-out, archive or abandon
        // holding the account is never overtaken by a lifecycle change.
        if (this.deps.leases.isHeld(a.id)) { held = true; return { ok: false, code: 'blocked-by-consumers', message: 'held' } }
        // P4.6: an archive commits only through a path that ran the archive
        // hook first. A path chosen before this lock (the account then not
        // inactive, so the registry was to name the rule) whose account has
        // since become archivable is refused here, under the lock, and asked
        // again.
        if (next === 'archived' && !opts.archiveCleared && !ctx.legacyRecord && findAccount(d, a.id)?.lifecycle === 'inactive') {
          changedMeanwhile = true
          return { ok: false, code: 'blocked-by-consumers', message: 'changed' }
        }
        // A mirrored account's own record held by a session that takes no
        // lease (a Claude profile): refused here as on the provider's own
        // surface, whichever channel asks. Checked at the moment of the
        // request: a UX rule, not an isolation boundary. Already at the
        // requested state: a no-op, never refused (as the registry treats it).
        if (next !== 'active' && !noop && this.legacyRecordInUse(d, a.id)) { inUse = true; return { ok: false, code: 'blocked-by-consumers', message: 'in use' } }
        consumers = this.deps.leases.count(a.id)
        // Which sessions hold it, read with the count: the refusal names them.
        sessions = this.deps.leases.sessionsHolding(a.id)
        unnamed = this.deps.leases.unattributed(a.id)
        return setAccountLifecycle(d, a.id, next, { consumers }, t)
      })
      if (held) return failure('busy')
      if (inUse) return failure('in-use')
      if (changedMeanwhile) return failure('lifecycle', 'This account changed while it was being archived. Try again.')
      const bad = this.fromStore(r, consumers, sessions, unnamed)
      if (bad) return bad
      // A mirrored account's lifecycle is the provider's own list's too:
      // write it there now, not at the next start. A no-op changed nothing,
      // so it writes nothing.
      if (ctx.legacy && !noop) await this.writeThroughProviders([a.providerId])
      return { ok: true }
    }
    if (next === 'inactive') return apply()
    if (next === 'active') {
      // Re-activation checks the sign-in first (11): a signed-out account
      // comes back needing attention, never as ready -- so a check that
      // cannot run (capability off, provider off) refuses it.
      // A legacy record (a Claude profile, linked or not) comes back as its
      // own store says, with no check run on its behalf (WP2 PR 4 review, U2.1).
      if (ctx.p?.auth && !ctx.legacyRecord && a.lifecycle === 'inactive') {
        const checked = await this.refreshStatus({ accountId: a.id })
        if (!checked.ok) return checked
      }
      return apply()
    }
    if (next === 'archived') {
      // A legacy record, linked or not, is never signed out or checked here:
      // the registry refuses it (removed where it was created) before anything
      // runs (WP2 PR 4 review, U2.1).
      if (ctx.legacyRecord) return apply()
      if (ctx.external) {
        // Credentials stay under the other client's control: say so first.
        // And it is final (O5): an archived external home is never restored
        // (the archived -> inactive refusal above), so the message says that.
        if (input.acknowledgeExternal !== true) return failure('acknowledgement-required', 'Archiving is final: this account cannot be restored, because this app no longer uses this sign-in. Archiving only forgets it here; it stays signed in for other apps. Confirm to continue.')
        if (a.lifecycle !== 'inactive') return apply() // the registry names the rule
        if (!ctx.p?.auth) return this.withArchiveCleared(a, () => apply({ archiveCleared: true }))
        const release = await this.exclusiveHold(ctx.store, a.id, a.providerId)
        if (typeof release !== 'function') return release
        let cleared: (() => void) | null = null
        try {
          // Held from here: no lifecycle change can land. The lifecycle read
          // above came before the hold, so it is read again under it.
          if (this.lifecycleNow(ctx, a.id) !== 'inactive') return failure('lifecycle', 'This account changed while it was being archived. Try again.')
          // Design 5.5: a home that now holds another sign-in is reconciled
          // first. Archiving changes nothing outside this app, so a check
          // that cannot run (the CLI gone) does not keep the record.
          const changed = await this.externalStillMatches(ctx.store, ctx.p, a.id, a.authRealmId, { unansweredBlocks: false })
          if (changed) return changed
          // P4.6: what the account holds outside its sign-in is cleared after
          // the read-only check and before anything changes; a clear that
          // fails refuses the archive.
          const c = await this.clearedForArchive(a)
          if (typeof c !== 'function') return c
          cleared = c
          // Held: the count is 0 and nothing new could start.
          const r = await ctx.store.mutate((d, t) => setAccountLifecycle(d, a.id, 'archived', { consumers: this.deps.leases.count(a.id) }, t))
          const archived = this.fromStore(r)
          if (!archived) this.forgetRealms(ctx.p, ctx.store.current() ?? ctx.doc, a.id, a.authRealmId)
          return archived ?? { ok: true }
        } finally {
          try { cleared?.() } catch { /* a release never fails the archive */ }
          release()
        }
      }
      if (!ctx.p?.auth) return a.lifecycle === 'inactive' ? this.withArchiveCleared(a, () => apply({ archiveCleared: true })) : apply()
      // A managed archive leaves a credential-free tombstone: sign out first,
      // and a failed sign-out fails the archive (the account stays inactive).
      if (a.lifecycle !== 'inactive') return apply() // the registry names the rule
      const refused = this.runnable(ctx, a, ['auth.status', 'auth.logout'])
      if (refused) return refused
      const release = await this.exclusiveHold(ctx.store, a.id, a.providerId)
      if (typeof release !== 'function') return release
      let cleared: (() => void) | null = null
      try {
        // Held from here: no lifecycle change can land. The lifecycle read
        // above came before the hold, so it is read again under it.
        if (this.lifecycleNow(ctx, a.id) !== 'inactive') return failure('lifecycle', 'This account changed while it was being archived. Try again.')
        await this.ensureDiscovered(ctx.p)
        // The account's own folder answers first (a status run: the folder in
        // place, no .env): nothing is signed out before the archive is known
        // to be able to finish (review round 2, L2-3).
        const status = await ctx.p.auth.status({ authRealmId: a.authRealmId }).catch((): AuthOperationResult & { state: KnownAuthState } => ({ ok: false, code: 'not-started', state: 'error' }))
        if (!status.ok) return this.fromAuth(status)
        // P4.6: what the account holds outside its sign-in (a Codex account's
        // chatgpt.com web session) is cleared after the read-only check and
        // before anything is signed out or removed; a clear that fails
        // refuses the archive.
        const c = await this.clearedForArchive(a)
        if (typeof c !== 'function') return c
        cleared = c
        // Then an old sign-in a sign in again left: an archived account keeps
        // none. One that still cannot be removed refuses the archive before
        // this account's own sign-in is touched.
        await this.settleOldSignIns(ctx.store, ctx.p, a.id, { revalidate: false, archiving: true })
        if (unsettledSupersededRealms(ctx.store.current() ?? ctx.doc, a.id).length > 0) return failure('lifecycle', 'The old sign-in of this account could not be removed yet. Check its sign-in, then try again.')
        if (status.state !== 'signed-out') {
          const out = await ctx.p.auth.logout({ authRealmId: a.authRealmId }).catch((): AuthOperationResult => ({ ok: false, code: 'not-started' }))
          if (!out.ok) {
            // What the sign-out left, as a plain sign-out records it.
            const left = signOutLeft(out)
            if (left) {
              const recorded = await ctx.store.mutate((d, t) => recordAuthCheck(d, a.id, { state: left }, t))
              if (!recorded.ok) this.log(`a sign-out result was not saved (${recorded.code})`)
            }
            return this.fromAuth(out)
          }
        }
        const signedOut = await ctx.store.mutate((d, t) => recordAuthCheck(d, a.id, { state: 'signed-out' }, t))
        if (!signedOut.ok) return this.fromStore(signedOut)!
        // Held: the count is 0 and nothing new could start.
        const r = await ctx.store.mutate((d, t) => setAccountLifecycle(d, a.id, 'archived', { consumers: this.deps.leases.count(a.id) }, t))
        const archived = this.fromStore(r)
        if (!archived) this.forgetRealms(ctx.p, ctx.store.current() ?? ctx.doc, a.id, a.authRealmId)
        return archived ?? { ok: true }
      } finally {
        try { cleared?.() } catch { /* a release never fails the archive */ }
        release()
      }
    }
    return failure('invalid-request')
  }

  /** The account's lifecycle in the registry as it stands now. */
  private lifecycleNow(ctx: { store: AccountRegistryStore; doc: ProviderRegistryDoc }, accountId: string): AccountLifecycle | undefined {
    return findAccount(ctx.store.current() ?? ctx.doc, accountId)?.lifecycle
  }

  /** P4.6 (row 58): before an account is archived, what it holds outside its
   *  sign-in (a Codex account's chatgpt.com web session) is cleared, through
   *  the provider-neutral archive seam (archive-hooks.ts). A clear
   *  that fails refuses the archive, as Claude's account delete refuses when
   *  its claude.ai session cannot be cleared. Resolves to the release to run
   *  once the archive has settled, or the refusal. */
  private async clearedForArchive(a: { id: string; providerId: ProviderId }): Promise<(() => void) | AccountsFailure> {
    try {
      return await prepareAccountArchive(a.id, a.providerId)
    } catch (err) {
      this.log(`an archive was refused: the account's web sign-in could not be cleared (${(err as Error)?.message ?? err})`)
      return failure('lifecycle', 'This account\'s web sign-in could not be cleared, so it was not archived. Try again.')
    }
  }

  /** Run an archive step with the account's web state cleared first. */
  private async withArchiveCleared(a: { id: string; providerId: ProviderId }, run: () => Promise<AccountsResult>): Promise<AccountsResult> {
    const cleared = await this.clearedForArchive(a)
    if (typeof cleared !== 'function') return cleared
    try {
      return await run()
    } finally {
      try { cleared() } catch { /* a release never fails the archive */ }
    }
  }

  /** An account was archived: the provider forgets what it kept about each
   *  realm the account has had (its current one and every one a sign in again
   *  moved it off) besides the folder (ADR-023: the carry marks). Never throws. */
  private forgetRealms(p: ProviderPackage | null, doc: ProviderRegistryDoc, accountId: string, authRealmId: string): void {
    const ids = new Set<string>([authRealmId])
    try { for (const r of doc.realms) if (r.ownerProviderAccountId === accountId) ids.add(r.id) } catch { /* the current realm alone */ }
    for (const id of ids) {
      try { p?.realmFolders?.forget?.({ authRealmId: id }) } catch { /* a forgotten mark never fails the archive */ }
    }
  }

  async setDefault(input: { accountId: string }): Promise<AccountsResult> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const r = await ready.store.mutate((d, t) => setProviderDefault(d, input.accountId, t))
    return this.fromStore(r) ?? { ok: true }
  }

  /** Which account a provider's reviewer invocations use when a request
   *  names none; null goes back to the provider default. */
  async setReviewerDefault(input: SetReviewerDefaultRequest): Promise<AccountsResult> {
    const p = this.pkg(input.providerId)
    if (!p) return failure('not-found')
    const ready = this.ready()
    if ('ok' in ready) return ready
    // An account this platform never lets review is refused with the reason,
    // not stored to be refused at every review (prepare still refuses too).
    const chosen = input.accountId ? findAccount(ready.doc, input.accountId) : undefined
    if (chosen && chosen.providerId === input.providerId) {
      const refusal = this.reviewRefusalOf(ready.doc, chosen)
      if (refusal) return failure('review-unavailable', refusal.message)
    }
    const r = await ready.store.mutate((d, t) => setReviewerDefault(d, input.providerId, input.accountId, t))
    const bad = this.fromStore(r)
    if (bad) return bad
    if (this.reviewerNotices.delete(input.providerId)) this.changed()
    return { ok: true }
  }

  /** The groups of the user's own settings an account may leave out, as its program's settings part offers them
   *  (ADR-068). None for the user's own sign-in (its settings are the user's own) or a closed account. */
  private settingsChoicesOf(a: ProviderAccount, external: boolean): readonly SettingsChoice[] {
    if (external || a.lifecycle === 'archived') return []
    return this.pkg(a.providerId)?.settings?.choices ?? []
  }

  /** The user's answer for one group of their own settings in one account. It takes effect at the account's next
   *  start, wherever that is. */
  async setSettingsChoice(input: SetSettingsChoiceRequest): Promise<AccountsResult> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const a = findAccount(ready.doc, input.accountId)
    if (!a) return failure('not-found')
    const external = findRealm(ready.doc, a.authRealmId)?.ownership === 'external-default'
    if (!this.settingsChoicesOf(a, external).some((c) => c.id === input.choice)) return failure('unsupported', 'This account has no such setting.')
    const r = await ready.store.mutate((d, t) => setAccountSettingsChoice(d, input.accountId, input.choice, input.on, t))
    return this.fromStore(r) ?? { ok: true }
  }

  /** Why this account cannot host its provider's reviewer invocations here
   *  (the package's platform rule), as the surface shows it, or undefined.
   *  A rule that could not tell refuses (`unknown`): nothing is offered on a
   *  guess. On macOS the Claude rule reads profiles.json, so a caller that
   *  asks for many accounts passes one `memo` for the call. */
  private reviewRefusalOf(doc: ProviderRegistryDoc, account: { providerId: ProviderId; authRealmId: string }, memo?: Map<string, PlatformReviewRule>): ReviewRefusalView | undefined {
    const r = this.platformReviewRule(doc, account, memo)
    if (r.kind === 'refused') return { reason: 'platform', message: r.message }
    if (r.kind === 'unknown') return { reason: 'unknown', message: 'This app could not check whether this account can run reviews here.' }
    return undefined
  }

  /** The package's platform rule, telling "refused" apart from "could not
   *  tell" (the rule threw): only a definite refusal clears a choice. */
  private platformReviewRule(doc: ProviderRegistryDoc, account: { providerId: ProviderId; authRealmId: string }, memo?: Map<string, PlatformReviewRule>): PlatformReviewRule {
    const p = this.pkg(account.providerId)
    if (!p?.launch?.reviewRefusal || !launchKindsOf(p).includes('review')) return { kind: 'allowed' }
    const realm = findRealm(doc, account.authRealmId)
    if (!realm) return { kind: 'allowed' }
    const known = memo?.get(realm.id)
    if (known) return known
    let rule: PlatformReviewRule
    try {
      const message = p.launch.reviewRefusal(realm)
      rule = typeof message === 'string' && message ? { kind: 'refused', message } : { kind: 'allowed' }
    } catch {
      rule = { kind: 'unknown' }
    }
    memo?.set(realm.id, rule)
    return rule
  }

  /** A reviewer default this platform can never use (chosen before the rule
   *  applied, or the account stopped qualifying) is cleared, never silently
   *  swapped for another: reviews then use the provider default, and the
   *  Accounts surface says what happened. Run at start-up, so a rule that
   *  only becomes definite later leaves the choice in place for that run
   *  (the tool is still not offered on it; the surface shows the refusal). */
  async clearUnusableReviewerDefaults(): Promise<void> {
    const ready = this.ready()
    if ('ok' in ready) return
    for (const a of ready.doc.accounts) {
      if (a.isReviewerDefault !== true) continue
      if (this.platformReviewRule(ready.doc, a).kind !== 'refused') continue
      // Decided again under the lock, on the document the write applies to:
      // a choice the user made meanwhile is theirs, and only a definite
      // refusal clears (a rule that could not tell, e.g. the profile list
      // unreadable at start-up, clears nothing).
      let cleared: string | null = null
      const r = await ready.store.mutate((d, t) => {
        const cur = findAccount(d, a.id)
        if (cur?.isReviewerDefault !== true) return { ok: true, doc: d }
        const rule = this.platformReviewRule(d, cur)
        if (rule.kind !== 'refused') return { ok: true, doc: d }
        const out = setReviewerDefault(d, a.providerId, null, t)
        if (out.ok) cleared = rule.message
        return out
      })
      if (!r.ok) { this.log(`an unusable ${a.providerId} reviewer default was not cleared (${r.code})`); continue }
      if (cleared === null) continue
      this.reviewerNotices.set(a.providerId, { message: cleared, store: ready.store })
      this.changed()
    }
  }

  /** Whether a review of this provider could run now, and on which account:
   *  the answer reviewReady gives, for the surface. */
  private reviewReadiness(p: ProviderPackage, doc: ProviderRegistryDoc | null, memo: Map<string, PlatformReviewRule>): ReviewReadinessView | undefined {
    if (!p.review || !p.launch || !launchKindsOf(p).includes('review')) return undefined
    const chosen = doc ? chooseReviewerAccount(doc, p.id) : null
    const choice = chosen?.ok && chosen.source !== 'explicit' ? { accountId: chosen.accountId, source: chosen.source } : {}
    return { ready: this.reviewReady(p.id, memo), ...choice }
  }

  // -------------------------------------------------------------------------
  // Identities and groups (5.1, 5.2)
  // -------------------------------------------------------------------------

  /** Legacy stores whose accounts use this identity: they mirror its name
   *  and colour, so they get the edit now. */
  private async writeThrough(doc: ProviderRegistryDoc, identityIds: readonly string[]): Promise<void> {
    const providers = new Set<ProviderId>()
    for (const a of doc.accounts) if (identityIds.includes(a.identityId) && isLegacyLinked(doc, a.id)) providers.add(a.providerId)
    await this.writeThroughProviders([...providers])
  }

  private async writeThroughProviders(providers: readonly ProviderId[]): Promise<void> {
    if (!this.deps.reconcileLegacy) return
    for (const id of providers) {
      try { await this.deps.reconcileLegacy(id) } catch (e) { this.log(`legacy write-through for ${id} failed; it is retried at the next start (${e instanceof Error ? e.message : String(e)})`) }
    }
  }

  async updateIdentity(input: { identityId: string } & IdentityPatch): Promise<AccountsResult> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    // The registry's own transition reads only the patch fields it knows.
    const { identityId: _id, ...patch } = input
    const r = await ready.store.mutate((d, t) => updateIdentity(d, input.identityId, patch, t))
    const bad = this.fromStore(r)
    if (bad) return bad
    if (r.ok) await this.writeThrough(r.doc, [input.identityId])
    return { ok: true }
  }

  /** Settle a name or colour edited in both places (design 6.2): keep this
   *  app's value (written through to the provider's own list now) or the
   *  provider's (already there). */
  async resolveIdentityConflict(input: ResolveConflictRequest): Promise<AccountsResult> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const { keep, ...ref } = input
    const r = await ready.store.mutate((d, t) => resolveIdentityConflict(d, ref, keep, t))
    const bad = this.fromStore(r)
    if (bad) return bad
    if (r.ok) await this.writeThrough(r.doc, [input.identityId])
    return { ok: true }
  }

  async createGroup(input: { name: string }): Promise<AccountsResult<{ groupId: string }>> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const groupId = makeOpaqueId('group', this.deps.randomHex())
    const r = await ready.store.mutate((d, t) => createGroup(d, { id: groupId, name: input.name }, t))
    return this.fromStore(r) ?? { ok: true, groupId }
  }

  async renameGroup(input: { groupId: string; name: string }): Promise<AccountsResult> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const r = await ready.store.mutate((d, t) => renameGroup(d, input.groupId, input.name, t))
    return this.fromStore(r) ?? { ok: true }
  }

  async deleteGroup(input: { groupId: string }): Promise<AccountsResult> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const r = await ready.store.mutate((d, t) => deleteGroup(d, input.groupId, t))
    return this.fromStore(r) ?? { ok: true }
  }

  async linkIdentity(input: { accountId: string; identityId: string }): Promise<AccountsResult> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const r = await ready.store.mutate((d, t) => linkAccountIdentity(d, input.accountId, input.identityId, t))
    const bad = this.fromStore(r)
    if (bad) return bad
    if (r.ok) await this.writeThrough(r.doc, [input.identityId])
    return { ok: true }
  }

  async unlinkIdentity(input: { accountId: string }): Promise<AccountsResult<{ identityId: string }>> {
    const ready = this.ready()
    if ('ok' in ready) return ready
    const identityId = makeOpaqueId('identity', this.deps.randomHex())
    const r = await ready.store.mutate((d, t) => unlinkAccountIdentity(d, input.accountId, identityId, t))
    const bad = this.fromStore(r)
    if (bad) return bad
    if (r.ok) await this.writeThrough(r.doc, [identityId])
    return { ok: true, identityId }
  }

  // -------------------------------------------------------------------------
  // The provider's own default sign-in (6.3, 9.3)
  // -------------------------------------------------------------------------

  /** The status of the provider's own default home, the step "use my existing
   *  sign-in" and its read-only check share. Refused, before anything is
   *  reserved or written, unless the provider's CLI may run now (cliRefusal:
   *  on, answered, and read just now) and it can report status. The run
   *  needs a realm to run in, so an account and realm are reserved for the
   *  home first (which also keeps a second run from overlapping it). The
   *  adoption asks the status under an operation lease, so a switch-off waits
   *  for it; the read-only check (`readOnly`) holds none, so switching the
   *  provider off never waits for a check, and whether the CLI may run is
   *  asked again just before and just after its status runs: a refusal then
   *  makes its answer no answer, and drops the reservation. An answer comes
   *  back with that reservation still held, for the caller to commit or
   *  drop; a failure has dropped it already. Nothing is read from the home's
   *  files: the provider's CLI answers. */
  private async externalDefaultStatus(providerId: ProviderId, opts: { readOnly: boolean }): Promise<AccountsFailure | {
    p: ProviderPackage; spec: ExternalDefaultRealmSpec; store: AccountRegistryStore
    accountId: string; identityId: string; status: AuthOperationResult & { state: KnownAuthState }; drop: () => Promise<void>
  }> {
    const p = this.pkg(providerId)
    const spec = p?.externalDefaultRealm
    if (!p || !spec || !p.auth || !p.setup) return failure('unsupported')
    const notNow = this.cliRefusal(p.id)
    if (notNow) return notNow.code === 'provider-not-set-up' ? failure('provider-not-set-up', `${p.displayName} is not set up yet. Say you use ${p.displayName} first.`) : notNow
    if (!this.capability(p, 'auth.status').enabled) return failure('capability-disabled')
    const ready = this.ready()
    if ('ok' in ready) return ready
    const accountId = makeOpaqueId('account', this.deps.randomHex())
    const realmId = makeOpaqueId('realm', this.deps.randomHex())
    const identityId = makeOpaqueId('identity', this.deps.randomHex())
    // Known as this service's own before its write lands: a sweep queued on
    // the lock behind the write never takes it, whatever order the promises
    // settle in.
    this.externalReservations.add(accountId)
    // The reservation's record goes if it is there (a write or a commit that
    // threw may or may not have landed), and the id goes either way: a record
    // left behind is then the next sweep's, never shielded by this id.
    const drop = async () => {
      try {
        const r = await ready.store.mutate((d) => (d.journals.some((j) => j.accountId === accountId) ? abandonAccountSetup(d, accountId) : { ok: true, doc: d }))
        if (!r.ok) this.log(`a reservation of the provider's own sign-in was not dropped (${r.code}); it shows as a pending setup until the next start drops it`)
      } finally {
        this.externalReservations.delete(accountId)
      }
    }
    let begun: StoreResult
    try {
      begun = await ready.store.mutate((d, t) => beginAccountSetup(d, {
        accountId, realmId, providerId: p.id, method: 'external', realmKind: spec.kind, ownership: 'external-default', pathRef: EXTERNAL_DEFAULT_PATH_REF,
      }, t))
    } catch (e) {
      await drop().catch(() => undefined)
      throw e
    }
    const bad = this.fromStore(begun)
    if (bad) {
      this.externalReservations.delete(accountId)
      return bad.code === 'realm-conflict' ? failure('realm-conflict', 'That sign-in is already registered, or being set up; try again when that finishes.') : bad
    }
    // The adoption's lease: held where a provider switch-off sees it, and
    // refused once it is off (or no longer answered: cliRefusal). A lease
    // step that throws drops the reservation too.
    let lease: AccountLease | null = null
    if (!opts.readOnly) {
      let leased: ReturnType<ConsumerLeaseRegistry['add']> | null
      try {
        leased = await ready.store.exclusive(() => (this.cliRefusal(p.id) ? null : this.deps.leases.add(accountId, p.id, { kind: 'operation', ownerId: `op-${++this.opSeq}` })))
      } catch (e) {
        await drop().catch(() => undefined)
        throw e
      }
      if (!leased?.ok) { await drop(); return leased ? failure('busy') : this.cliRefusal(p.id) ?? failure('provider-disabled') }
      lease = leased.lease
    }
    // The read-only check can be stopped: a switch-off, or an answer lost,
    // while it is prepared or runs stops its CLI (stopChecks).
    const stop = opts.readOnly ? new AbortController() : null
    if (stop) this.checkRuns.set(stop, p.id)
    let refusedNow: AccountsFailure | null = null
    let status: AuthOperationResult & { state: KnownAuthState } = { ok: false, code: 'not-started', state: 'error' }
    try {
      await this.discover(p.id)
      // Asked again just before the CLI runs: switched off (or no longer
      // answered) meanwhile, it does not run.
      refusedNow = this.cliRefusal(p.id)
      if (!refusedNow) status = await p.auth.status({ authRealmId: realmId }, stop ? { signal: stop.signal } : undefined)
    } catch {
      status = { ok: false, code: 'not-started', state: 'error' }
    } finally {
      lease?.release()
      if (stop) this.checkRuns.delete(stop)
    }
    // The read-only check held no lease, so a switch-off may have landed
    // while it ran: its answer is then no answer, and it leaves nothing.
    if (!refusedNow && opts.readOnly) refusedNow = this.cliRefusal(p.id)
    if (refusedNow) { await drop(); return refusedNow }
    if (!status.ok) { await drop(); return this.fromAuth(status) }
    return { p, spec, store: ready.store, accountId, identityId, status, drop }
  }

  /** Retired in 2.1.1-beta.3 (owner decision 2026-10-11): the app no longer
   *  offers the provider's own default sign-in, so neither the check below
   *  nor the adoption runs. Refused first, before anything is reserved,
   *  written or run, with a message that says what to do instead. The IPC
   *  channels stay (their shape is unchanged) and answer this refusal. */
  private externalAdoptionRetired(providerId: ProviderId): AccountsFailure | null {
    if (this.deps.beta2ExternalAdoptionForTests === true) return null
    return this.externalSignInRetired(providerId, 'adopt')
  }

  /** The refusal for the retired sign-in, adopted, restored or signed in
   *  again. Named only
   *  for a provider that has such a sign-in (Codex): any other provider
   *  (Claude never offered one) gets a bare 'unsupported', so no message
   *  claims a sign-in it never had. */
  private externalSignInRetired(providerId: ProviderId, what: 'adopt' | 'restore' | 'sign-in-again'): AccountsFailure {
    const p = this.pkg(providerId)
    if (!p?.externalDefaultRealm) return failure('unsupported')
    const name = p.displayName
    const why = what === 'restore' ? ', so this account cannot be restored'
      : what === 'sign-in-again' ? ', so it is not signed in again here'
        : ''
    return failure('unsupported', `This app no longer uses the ${name} sign-in already on this computer${why}. Add a ${name} account on the Accounts page instead.`)
  }

  /** Whether the provider's own default home is signed in, asked without
   *  taking it in. 2.1.1-beta.2's setup of an assistant asked it before it
   *  offered "Use this sign-in". Retired: always refused now
   *  (externalAdoptionRetired). The same status run as the adoption below,
   *  and nothing is kept: the reservation is always dropped, and no account,
   *  identity or marker is written. */
  async probeExternalDefault(input: { providerId: ProviderId }): Promise<AccountsResult<{ state: KnownAuthState }>> {
    const retired = this.externalAdoptionRetired(input.providerId)
    if (retired) return retired
    const r = await this.externalDefaultStatus(input.providerId, { readOnly: true })
    if ('ok' in r) return r
    await r.drop()
    return { ok: true, state: r.status.state }
  }

  /** 2.1.1-beta.2's explicit "use my existing sign-in" (and "check again"):
   *  status in the provider's own default home, then a realm-only account
   *  when it is signed in. Unverified until the user re-authenticates into a
   *  managed account; never linked. Retired in 2.1.1-beta.3 (owner decision
   *  2026-10-11): a new adoption is always refused (externalAdoptionRetired),
   *  so the home is never taken in. An account beta.2 registered this way
   *  keeps working: confirmed at each launch, never a reviewer. */
  async adoptExternalDefault(input: { providerId: ProviderId }): Promise<AccountsResult<{ accountId: string }>> {
    const retired = this.externalAdoptionRetired(input.providerId)
    if (retired) return retired
    const r = await this.externalDefaultStatus(input.providerId, { readOnly: false })
    if ('ok' in r) return r
    const { p, spec, store, accountId, identityId, status, drop } = r
    if (status.state !== 'signed-in') { await drop(); return failure('not-signed-in', 'Your existing sign-in is signed out; sign in to add an account.', { state: status.state }) }
    const authMethod: AuthMethod = status.credential === 'api-key' ? 'apiKey' : status.credential === 'account' ? 'external' : 'unknown'
    let committed: StoreResult
    try {
      committed = await store.mutate((d, t) => chain(d, [
        (x) => createIdentity(x, { id: identityId, friendlyName: spec.identityLabel, colourKey: EXTERNAL_IDENTITY_COLOUR }, t),
        (x) => commitAccountSetup(x, accountId, { identityId, authMethod, lastKnownAuthState: 'signed-in', identityAssurance: 'realm-only' }, t),
        // The answer, recorded (append-only): once this account is archived,
        // Settings, Accounts still knows the home was found signed in (the Set
        // up Codex page asks Codex again: it never trusts an old answer).
        (x) => recordProviderMigration(x, { providerId: p.id, step: 'external-default', outcome: 'registered' }, t),
      ]))
    } catch (e) {
      // A commit that threw may still have landed: the reservation's record
      // goes if it is still there, and the id goes either way (drop).
      await drop().catch(() => undefined)
      throw e
    }
    const notSaved = this.fromStore(committed)
    if (notSaved) { await drop(); return notSaved }
    // An account stands for the home now: nothing is reserved any more.
    this.externalReservations.delete(accountId)
    return { ok: true, accountId }
  }

  /** At start, and when the resources directory changes: drop every
   *  reservation of a provider's own default home that an earlier run left
   *  (a 2.1.1-beta.2 app closed while its read-only check or an adoption
   *  ran). Since O5 (2.1.1-beta.3) nothing reserves the home any more, as
   *  the check and the adoption are refused as retired, so only a leftover
   *  from beta.2 can be found. Nothing resumes one (the Accounts surface
   *  offers no Resume for it). Only the record goes: the home is the
   *  provider's, and nothing of it was written. Never one this service
   *  holds now. */
  async dropLeftoverExternalReservations(): Promise<void> {
    const ready = this.ready()
    if ('ok' in ready) return
    const leftover = (d: ProviderRegistryDoc) => d.journals.filter((j) => !this.externalReservations.has(j.accountId) && findRealm(d, j.realmId)?.ownership === 'external-default')
    if (leftover(ready.doc).length === 0) return
    // Decided again under the lock, on the document the write applies to.
    const r = await ready.store.mutate((d) => chain(d, leftover(d).map((j) => (x: ProviderRegistryDoc) => abandonAccountSetup(x, j.accountId))))
    if (!r.ok) this.log(`reservations of a provider's own sign-in left by an earlier run were not dropped (${r.code})`)
  }

  // -------------------------------------------------------------------------
  // Launch leases (sessions: commit 4; reviewer invocations: commit 5) and
  // renderer lifetime
  // -------------------------------------------------------------------------

  /** Bind a launch to its account and hold the account while it runs. ONE
   *  path for both kinds of launch: an interactive session names its
   *  account; a reviewer invocation may name one, else gets the provider's
   *  reviewer default, else its default account. Either way the choice, the
   *  binding (resolved from the account id alone) and the lease are made
   *  under the registry lock, so no lifecycle change can slip between them
   *  (A11, WP1.42). */
  async acquireLaunchLease(input: {
    kind: LaunchLeaseKind
    providerId: ProviderId
    /** Required for a session; optional for a reviewer invocation. */
    providerAccountId?: string
    /** The session id or review id: one lease per owner. */
    ownerId: string
    /** The app session the launch runs for (a review: the session that asked). */
    sessionId?: string
    acknowledgeRealmOnly?: boolean
  }): Promise<LaunchLeaseResult> {
    if (!LAUNCH_LEASE_KINDS.includes(input.kind)) return failure('invalid-request')
    if (input.kind === 'session' && input.providerAccountId === undefined) return failure('invalid-request', 'A session must name its account.')
    const store = this.currentStore()
    if (!store) return failure('registry-unavailable')
    const leased = await store.exclusive((): LaunchLeaseResult => {
      const doc = store.current()
      if (!doc || store.status().mode !== 'ready') return failure('registry-unavailable')
      let accountId = input.providerAccountId
      let reviewer: ReviewerChoice | undefined
      if (input.kind === 'review') {
        const chosen = chooseReviewerAccount(doc, input.providerId, input.providerAccountId)
        if (!chosen.ok) return failure('not-found', chosen.message)
        accountId = chosen.accountId
        reviewer = chosen.source
      }
      const b = resolveLaunchBinding(doc, { providerId: input.providerId, providerAccountId: accountId! })
      if (!b.ok) return failure(b.code === 'realm-unavailable' ? 'realm-unavailable' : b.code === 'not-active' ? 'lifecycle' : b.code === 'blocked' ? 'lifecycle' : b.code === 'provider-mismatch' ? 'invalid-request' : b.code, b.message)
      // Under the lock, the launch rule again: off, not answered, or a setting
      // that cannot be read now refuses, whatever it was when the launch began.
      const notNow = this.cliRefusal(input.providerId)
      if (notNow) return notNow
      if (b.realmOnly && input.acknowledgeRealmOnly !== true) return failure('acknowledgement-required', 'This sign-in is unverified: confirm that this launch may use it.')
      // Nothing launches on an account whose sign-in is being replaced (a
      // "sign in again" in flight): its realm changes underneath the launch.
      if (this.signIns.has(b.binding.providerAccountId) || this.deps.leases.countKind(b.binding.providerAccountId, 'sign-in') > 0) {
        return failure('busy', 'This account is signing in again; try again when that finishes.')
      }
      if (this.unrecordedSignIns.has(b.binding.providerAccountId)) {
        return failure('sign-in-changed', 'This account signed in again, but the app could not record it. Check it in Accounts before using it.')
      }
      const added = this.deps.leases.add(b.binding.providerAccountId, input.providerId, {
        kind: input.kind, ownerId: input.ownerId, ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
      })
      if (!added.ok) return added.code === 'held' ? failure('busy') : failure('invalid-request', 'That launch is already bound to another account.')
      return { ok: true, lease: added.lease, binding: b.binding, realmOnly: b.realmOnly, ...(reviewer ? { reviewer } : {}) }
    })
    // Usage track MP8 (#49): held now, so no fresh read starts on the
    // account; one under way is stopped and its process chain has ended
    // before the launch goes on. What is held of its allowance stays: a
    // launch does not change whose account it is.
    if (leased.ok) (await this.settleUsageRead(leased.lease.accountId, { keepReadings: true }))()
    return leased
  }

  /** Why a session of this provider cannot run on another machine (an SSH
   *  session), or null when it can: its `session.ssh` capability, never its
   *  name. Asked before anything else is done for such a spawn. */
  remoteLaunchRefusal(providerId: ProviderId): AccountsFailure | null {
    const p = this.pkg(providerId)
    if (!p) return failure('unsupported')
    if (this.capability(p, 'session.ssh').enabled) return null
    return failure('unsupported', `${p.displayName} runs on this computer only in this release; it is not available in SSH sessions.`)
  }

  /** Why a session of this provider cannot start on this computer, or null
   *  when it can: its `session.launch` capability, never its name, resolved
   *  as every other capability is here (this platform, and the experimental
   *  declarations the owner enabled for this provider). The same answer
   *  prepareLaunch and reviewReady act on, so the PTY manager, which asks
   *  before it starts a local session, cannot decide differently. */
  localLaunchRefusal(providerId: ProviderId): AccountsFailure | null {
    const p = this.pkg(providerId)
    if (!p) return failure('unsupported')
    if (this.capability(p, 'session.launch').enabled) return null
    return failure('capability-disabled')
  }

  /** Whether a reviewer invocation of this provider can be prepared now: a
   *  review tool is offered only then (commit 5b, decision 3). The package
   *  reviews and prepares reviews here, the provider is on, and the account a
   *  review would use (the reviewer default, else the provider default) is
   *  active, not blocked, locatable, and needs no per-launch acknowledgement,
   *  which an agent cannot give. The same checks prepareLaunch makes before
   *  it runs anything; the executable and the lease are checked when a
   *  review starts. Synchronous, and asked per MCP connection: no CLI, and
   *  no I/O beyond the platform rule (on macOS the Claude rule reads
   *  profiles.json). */
  reviewReady(providerId: ProviderId, memo?: Map<string, PlatformReviewRule>): boolean {
    const p = this.pkg(providerId)
    if (!p?.launch || !p.review || !launchKindsOf(p).includes('review')) return false
    // Not offered for a provider the launch rule refuses (off, not answered, or
    // a setting that cannot be read now): prepareLaunch refuses it.
    if (!this.capability(p, 'session.launch').enabled || this.cliRefusal(p.id)) return false
    const ready = this.ready()
    if ('ok' in ready) return false
    const chosen = chooseReviewerAccount(ready.doc, p.id)
    if (!chosen.ok) return false
    const a = findAccount(ready.doc, chosen.accountId)
    if (!a || a.identityAssurance === 'realm-only' || findRealm(ready.doc, a.authRealmId)?.ownership === 'external-default') return false
    // Never offered on an account this platform will not let review.
    if (this.reviewRefusalOf(ready.doc, a, memo)) return false
    // Nor while its sign-in is being replaced or could not be recorded:
    // prepareLaunch refuses both (acquireLaunchLease).
    if (this.signIns.has(a.id) || this.deps.leases.countKind(a.id, 'sign-in') > 0 || this.unrecordedSignIns.has(a.id)) return false
    return resolveLaunchBinding(ready.doc, { providerId: p.id, providerAccountId: a.id }).ok
  }

  // -------------------------------------------------------------------------
  // Usage (usage track MP3; plan section 3)
  // -------------------------------------------------------------------------

  /** The package that reports this provider's usage, or null: it must
   *  expose the usage port AND have `account.usage` enabled. Decided by the
   *  capability and the port, never by the provider's name. */
  private usagePackage(providerId: ProviderId): (ProviderPackage & { usage: NonNullable<ProviderPackage['usage']> }) | null {
    const p = this.pkg(providerId)
    if (!p || !p.usage || !this.capability(p, 'account.usage').enabled) return null
    return p as ProviderPackage & { usage: NonNullable<ProviderPackage['usage']> }
  }

  /** One account's allowance view (plan section 3): an account the page saw
   *  change. With `read` a closed account is read afresh (usage track MP8),
   *  never from a kept reading; `read` is in-process only: the IPC carries no
   *  such key, and main's own read of an idle account is
   *  backgroundUsageRead (the background check's, and a Refresh's, which the
   *  renderer asks for on one account whose reading is old or says No reading
   *  since reset, and main decides on: account-usage.ts readUsageOnAsk). A provider that is off, not set
   *  up, or whose setting cannot be read reads nothing at all (D5). An
   *  archived account is not served. */
  async readAccountUsage(input: { accountId: string }, opts: { read?: boolean; signal?: AbortSignal } = {}): Promise<AccountsResult<{ usage: ProviderAccountUsageView }>> {
    const id = input && typeof input === 'object' ? (input as { accountId?: unknown }).accountId : undefined
    if (typeof id !== 'string' || !id) return failure('not-found')
    const ready = this.ready()
    if ('ok' in ready) return ready
    const a = findAccount(ready.doc, id)
    if (!a || a.lifecycle === 'archived') return failure('not-found')
    const p = this.usagePackage(a.providerId)
    if (!p) return failure('unsupported')
    if (this.launchRefusal(p.id)) return { ok: true, usage: { accountId: a.id, providerId: a.providerId, status: 'off', buckets: [] } }
    return { ok: true, usage: await this.usageView(p, ready.doc, a, { reuse: false, read: opts?.read === true, ...(opts?.signal ? { signal: opts.signal } : {}) }) }
  }

  /**
   * 2.1.3-beta.42 (PARI42 PR 5, D36): a session on another machine (a tab through the session helper, in the account's own folder
   * there) runs on this account. Its reports go into the account's live figure (the provider's `tabSession`), and the account is in
   * use for its views until `close` is called (once; it also lets the figure go when it was the last source). Holds no lease and
   * starts nothing. Refused for an account that is not here, archived, or of a provider with no such figure or that is off.
   */
  async openTabUsage(input: { accountId: string }): Promise<AccountsResult<{ tab: TabUsageSession }>> {
    const id = input && typeof input === 'object' ? (input as { accountId?: unknown }).accountId : undefined
    if (typeof id !== 'string' || !id) return failure('not-found')
    const ready = this.ready()
    if ('ok' in ready) return ready
    const a = findAccount(ready.doc, id)
    if (!a || a.lifecycle === 'archived') return failure('not-found')
    const p = this.usagePackage(a.providerId)
    if (!p || !p.usage.tabSession) return failure('unsupported')
    if (this.launchRefusal(p.id)) return failure('provider-disabled')
    const realm = findRealm(ready.doc, a.authRealmId)
    if (!realm || realm.lifecycle !== 'active') return failure('realm-unavailable')
    const session = await p.usage.tabSession({ authRealmId: realm.id })
    if (!session) return failure('realm-unavailable')
    this.tabUsage.set(a.id, (this.tabUsage.get(a.id) ?? 0) + 1)
    let open = true
    return {
      ok: true,
      tab: {
        record: (reading) => { if (open) session.record(reading) },
        close: () => {
          if (!open) return
          open = false
          const left = (this.tabUsage.get(a.id) ?? 1) - 1
          if (left > 0) this.tabUsage.set(a.id, left)
          else this.tabUsage.delete(a.id)
          session.close()
        },
      },
    }
  }

  /** Every listed account of a provider, one view each, sent as it is ready.
   *  Listed: not archived (an account whose realm is not active shows as an
   *  error, and nothing of it is read). Nothing is read or sent for a
   *  provider that is off, not set up, or whose setting cannot be read (D5);
   *  the rule is asked again before each account, and `shouldContinue` too (a
   *  page that closed, or a newer stream), after the event loop has had a turn
   *  (so the event that closed the page has been delivered), so a switch-off
   *  or a closed page stops the stream before the next account is read.
   *  `signal` (MP8) also stops a fresh read under way: the page closed, or
   *  a newer stream began. */
  async streamAccountUsage(
    input: { providerId: ProviderId },
    onResult: (view: ProviderAccountUsageView) => void,
    opts: { shouldContinue?: () => boolean; signal?: AbortSignal; read?: boolean } = {},
  ): Promise<ProviderUsageStreamResult> {
    const p = this.usagePackage(input?.providerId)
    if (!p) return failure('unsupported')
    if (this.launchRefusal(p.id)) return { ok: true, provider: 'off', accounts: 0 }
    const ready = this.ready()
    if ('ok' in ready) return ready
    const wanted = () => {
      if (opts.signal?.aborted) return false
      try { return !opts.shouldContinue || opts.shouldContinue() === true } catch { return false }
    }
    const listed = ready.doc.accounts.filter((a) => a.providerId === p.id && a.lifecycle !== 'archived').map((a) => a.id)
    const mode: UsageReadMode = { reuse: true, read: opts.read === true, pass: { transient: 0 }, ...(opts.signal ? { signal: opts.signal } : {}) }
    let sent = 0
    for (const id of listed) {
      await yieldTurn()
      if (!wanted() || this.launchRefusal(p.id)) break
      // The registry as it is now, not as it was when the stream began: an
      // account archived or removed meanwhile is skipped, one made inactive
      // is read as inactive (nothing read).
      const now = this.ready()
      if ('ok' in now) break
      const a = findAccount(now.doc, id)
      if (!a || a.providerId !== p.id || a.lifecycle === 'archived') continue
      const view = await this.usageView(p, now.doc, a, mode)
      if (!wanted() || this.launchRefusal(p.id)) break
      onResult(view)
      sent++
    }
    return { ok: true, provider: 'on', accounts: sent }
  }

  /** The matrix of plan section 3 for one account of a provider that is on. */
  private async usageView(
    p: ProviderPackage & { usage: NonNullable<ProviderPackage['usage']> },
    doc: ProviderRegistryDoc,
    a: ProviderRegistryDoc['accounts'][number],
    mode: UsageReadMode,
  ): Promise<ProviderAccountUsageView> {
    const base: ProviderAccountUsageView = { accountId: a.id, providerId: a.providerId, status: 'error', buckets: [] }
    if (a.lifecycle === 'inactive') return { ...base, status: 'inactive' }
    // Billed per token: no allowance to read.
    if (a.authMethod === 'apiKey') return { ...base, status: 'per-token' }
    const realm = findRealm(doc, a.authRealmId)
    if (!realm || realm.lifecycle !== 'active') return base
    const ref: RealmRef = { authRealmId: realm.id }
    // In use: a session, review, sign-in or other operation; a fresh read's
    // own lease aside (the next ask queues behind it).
    const inUse = this.signIns.has(a.id) || this.deps.leases.count(a.id) - (this.usageReadLeases.get(a.id) ?? 0) > 0 || (this.tabUsage.get(a.id) ?? 0) > 0
    const shown = (r: UsageReading | null, source: ProviderAccountUsageView['source'] | undefined, status: ProviderAccountUsageView['status'] = 'ok'): ProviderAccountUsageView => {
      const view: ProviderAccountUsageView = { ...base, status, ...(r ? allowanceOfReading(r) : {}) }
      if (r) {
        view.source = source
        view.buckets = r.buckets
        if (typeof r.readingAt === 'number') view.readingAt = r.readingAt
        if (r.planLabel) view.planLabel = r.planLabel
        // Codex credits (ADR-023): the three validated fields, from the live,
        // read or last-seen reading alike; no key when the reading has none.
        if (r.credits) view.credits = r.credits
      }
      if (!view.planLabel && a.planLabel) view.planLabel = a.planLabel
      if (!inUse && !this.usageReadable(p, a, realm)) view.readable = false
      return view
    }
    try {
      // In use: the open session's figure, else its history (never a read).
      // A realm the package refuses (it fails the launch's own checks) is an
      // error, with nothing read.
      if (inUse) {
        const live = await p.usage.live(ref)
        if (!live || live.ok !== true) return base
        if (live.reading) {
          this.noteUsageSeen(a.id, live.reading)
          await this.keepPlan(a, live.reading)
          return shown(live.reading, 'live')
        }
      }
      // Closed (MP8): a fresh reading where the rule allows one; any
      // failure shows the last-seen reading below. #509: the page asks for
      // none; it shows the background check's last reading, unless the
      // account's session history holds a newer one.
      let seen: Awaited<ReturnType<typeof p.usage.lastSeen>> | undefined
      if (!inUse && this.usageReadable(p, a, realm)) {
        const fresh = await this.freshUsage(p, a, realm.id, mode)
        if (fresh) {
          if (!mode.read) {
            seen = await p.usage.lastSeen(ref)
            const newer = seen && seen.ok === true ? seen.reading : null
            if (newer && (newer.readingAt ?? Number.NEGATIVE_INFINITY) > (fresh.readingAt ?? Number.NEGATIVE_INFINITY)) {
              this.noteUsageSeen(a.id, newer)
              return shown(newer, 'last-seen')
            }
          }
          await this.keepPlan(a, fresh)
          return shown(fresh, 'read')
        }
      }
      if (seen === undefined) seen = await p.usage.lastSeen(ref)
      if (!seen || seen.ok !== true) return base
      if (seen.reading) this.noteUsageSeen(a.id, seen.reading)
      if (!inUse && (a.lastKnownAuthState === 'signed-out' || a.lastKnownAuthState === 'expired')) return shown(seen.reading, 'last-seen', 'not-signed-in')
      return seen.reading ? shown(seen.reading, 'last-seen') : shown(null, undefined, 'no-session-yet')
    } catch {
      return base
    }
  }

  // -------------------------------------------------------------------------
  // Usage track MP8: the fresh read of a closed account (ADR-022)
  //
  // One rule for what may run beside a read. A read holds its account (an
  // operation lease) and, inside the package, its realm's sign-in lock (a
  // status check still runs beside it). Anything that changes who the
  // account is, where it lives, or whether it is open -- a launch, a sign
  // in again, a sign-out, a lifecycle change -- first stops the read and
  // waits for its process chain here (settleUsageRead, #49), so it is never
  // refused because of one; anything that still meets a read at the realm
  // lock is refused as busy, never run beside it. The rule that lets a read
  // start (the provider on, nothing open on the account, the record) is
  // asked under the registry lock when the lease is taken and again right
  // before the spawn, after every wait (usageMayStart).
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // the background check (account-usage.ts,
  // usage-checker.ts) reads idle accounts; the page starts one only through
  // Refresh (account-usage.ts readUsageOnAsk), the same read of one account
  // whose reading is more than 6 hours old or says No reading since reset,
  // outside the check's spacing, at most once a minute, never while a rate
  // limit pauses its host.
  // Its read is the MP8 read above, unchanged: a usage read only, one at a
  // time app-wide, under the account's own lease and its realm, the helper's
  // end waited for, every rule asked again right before the process starts.
  // -------------------------------------------------------------------------

  /** Keep the time of a session reading the page was shown, for the check. */
  private noteUsageSeen(accountId: string, r: UsageReading): void {
    const at = r.readingAt
    if (typeof at !== 'number' || !Number.isFinite(at)) return
    const held = this.usageSeenAt.get(accountId)
    if (held === undefined || at > held) { this.usageSeenAt.set(accountId, at); this.usageSeen.set(accountId, r) }
  }

  /** The readings of an account's allowance held in memory now: the last one
   *  read, the newest one shown from its sessions, what its open sessions
   *  report and, where the package holds it in memory, its last-seen one
   *  (Ask Conductor's "limit reached"). Nothing is read or started. */
  async heldUsage(accountId: string): Promise<UsageReading[]> {
    const ready = this.ready()
    const a = 'ok' in ready ? undefined : findAccount(ready.doc, accountId)
    const p = a ? this.usagePackage(a.providerId) : null
    if (!a || !p) return []
    const ref = { authRealmId: a.authRealmId }
    const live = await p.usage.live(ref).catch(() => null)
    const kept = p.usage.lastSeenHeld ? await p.usage.lastSeen(ref).catch(() => null) : null
    return [this.usageFresh.get(a.id)?.reading, this.usageSeen.get(a.id), live?.ok ? live.reading : null, kept?.ok ? kept.reading : null].filter((r): r is UsageReading => !!r)
  }

  /** The accounts the background check may read now: of a provider that is
   *  on and has a fresh read, listed and active, readable by the MP8 rule
   *  (usageReadable: signed in with the provider's own sign-in, in a realm
   *  this app manages, not blocked), and idle: no session, review, sign-in
   *  or other operation on it. An account in use is never listed. Nothing
   *  after the app began to quit. */
  backgroundUsageCandidates(): string[] {
    if (this.usageStopped) return []
    const ready = this.ready()
    if ('ok' in ready) return []
    const out: string[] = []
    for (const a of ready.doc.accounts) {
      if (a.lifecycle !== 'active') continue
      const p = this.usagePackage(a.providerId)
      if (!p || typeof p.usage.read !== 'function' || this.launchRefusal(p.id)) continue
      const realm = findRealm(ready.doc, a.authRealmId)
      if (!realm || realm.lifecycle !== 'active' || !this.usageReadable(p, a, realm)) continue
      if (this.signIns.has(a.id) || this.deps.leases.count(a.id) > 0) continue
      out.push(a.id)
    }
    return out
  }

  /** When the newest reading of the account the service holds is from
   *  (epoch ms): its last background read, or the newest session reading
   *  seen; null for none. */
  backgroundUsageLastAt(accountId: string): number | null {
    const kept = this.usageFresh.get(accountId)
    const keptAt = kept ? (typeof kept.reading.readingAt === 'number' ? kept.reading.readingAt : kept.at) : null
    const seen = this.usageSeenAt.get(accountId) ?? null
    if (keptAt === null) return seen
    if (seen === null) return keptAt
    return Math.max(keptAt, seen)
  }

  /**
   * One background read of one idle account (#509). `skipped`: nothing was
   * read (it is no longer one to read, or its latest session's reading is
   * younger than `freshMs`); `ok`: a reading, kept and shown by the page
   * from then on until a newer one; `transient`: a read that failed in a
   * way that may pass (offline, a refusal of the moment); `rate-limited`:
   * the service said it is asked too often; `failed`: any other failure. A failure shows the last-seen reading with its time, as
   * before. Never rejects.
   */
  async backgroundUsageRead(accountId: string, freshMs: number): Promise<'ok' | 'skipped' | 'transient' | 'rate-limited' | 'failed'> {
    try {
      if (!this.backgroundUsageCandidates().includes(accountId)) return 'skipped'
      const ready = this.ready()
      if ('ok' in ready) return 'skipped'
      const a = findAccount(ready.doc, accountId)
      const realm = a ? findRealm(ready.doc, a.authRealmId) : undefined
      const p = a ? this.usagePackage(a.providerId) : null
      if (!a || !realm || !p) return 'skipped'
      // A reading in its latest session young enough: nothing is read.
      const seen = await p.usage.lastSeen({ authRealmId: realm.id })
      if (seen && seen.ok === true && seen.reading) {
        this.noteUsageSeen(a.id, seen.reading)
        const at = seen.reading.readingAt
        if (typeof at === 'number' && this.usageNow() - at < freshMs) return 'skipped'
      }
      if (this.usageStopped) return 'skipped'
      const running = this.usageReads.get(a.id)
      const run = running && !running.stop.signal.aborted ? running : this.startUsageRead(p, a.id, a.providerId, realm.id, undefined)
      let outcome: UsageReadOutcome
      try { outcome = await run.outcome } catch { outcome = { ok: false, failure: 'refused' } }
      if (outcome.ok === true) {
        if (!outcome.reading) return 'failed'
        // Kept only when nothing settled the account since the read began.
        if ((this.usageEpoch.get(a.id) ?? 0) === run.epoch) this.usageFresh.set(a.id, { at: this.usageNow(), reading: outcome.reading })
        this.usageFailedAt.delete(a.id)
        await this.keepPlan(a, outcome.reading)
        return 'ok'
      }
      if (outcome.failure === 'transient') return outcome.rateLimited ? 'rate-limited' : 'transient'
      // Refused because it stopped being one to read meanwhile (a session
      // opened on it, a settle stopped the read): nothing was read.
      if (outcome.failure === 'refused' && !this.backgroundUsageCandidates().includes(a.id)) return 'skipped'
      return 'failed'
    } catch {
      return 'failed'
    }
  }

  /** At app quit: every fresh read under way is stopped now, so the
   *  runner's pending-kill flush that follows kills what they started, and
   *  none starts again. */
  stopUsageReads(): void {
    this.usageStopped = true
    // A run is replaced only once it was stopped, so the current runs are
    // every live run not already stopped. CXF38: a model list read alone
    // (Sentinel's) is in no account's current run, so every live run is
    // stopped too.
    for (const run of this.usageReads.values()) {
      try { run.stop.abort() } catch { /* best effort at quit */ }
    }
    for (const runs of this.usageRunsLive.values()) {
      for (const run of runs) {
        try { run.stop.abort() } catch { /* best effort at quit */ }
      }
    }
  }

  private usageNow(): number {
    try {
      const n = this.deps.usageReads?.now ? this.deps.usageReads.now() : Date.now()
      return Number.isFinite(n) ? n : Date.now()
    } catch {
      return Date.now()
    }
  }

  private usageSetting(key: 'gapMs' | 'reuseMs' | 'retryFloorMs' | 'settleMaxMs', shipped: number): number {
    const v = this.deps.usageReads?.[key]
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : shipped
  }

  /** May this account be read afresh (ADR-022, bound 2)? Only a package
   *  with a read; only an account signed in with the provider's own account
   *  sign-in (browser or device: never an API key or an unknown method), not
   *  blocked and not waiting for its sign-in to be recorded; only in a realm
   *  this app manages (never the user's own home, which their own tools
   *  share); and not while a launch, sign-in, sign-out or lifecycle change
   *  settles it. The callers have already refused an inactive account and a
   *  realm that is not live, asked the launch rule and found nothing using
   *  the account. */
  private usageReadable(
    p: ProviderPackage & { usage: NonNullable<ProviderPackage['usage']> },
    a: ProviderRegistryDoc['accounts'][number],
    realm: ProviderRegistryDoc['realms'][number],
  ): boolean {
    return this.usageSignInGood(p, a, realm) && !this.usageBarred.has(a.id)
  }

  /** The part of that rule the record alone answers, whatever uses the
   *  account now. */
  private usageSignInGood(
    p: ProviderPackage & { usage: NonNullable<ProviderPackage['usage']> },
    a: ProviderRegistryDoc['accounts'][number],
    realm: ProviderRegistryDoc['realms'][number],
  ): boolean {
    return typeof p.usage.read === 'function'
      && a.lifecycle === 'active'
      && realm.lifecycle === 'active'
      && a.operationalState !== 'blocked'
      && (a.authMethod === 'browser' || a.authMethod === 'device')
      && a.lastKnownAuthState === 'signed-in'
      && realm.ownership === 'conductor-managed'
      && !this.unrecordedSignIns.has(a.id)
  }

  /** Does the record hold a sign-in the background check could read, once
   *  nothing uses the account? */
  protected signInReadable(accountId: string): boolean {
    const ready = this.ready()
    if ('ok' in ready) return false
    const a = ready.doc.accounts.find((x) => x.id === accountId)
    const p = a ? this.usagePackage(a.providerId) : null
    const realm = a ? findRealm(ready.doc, a.authRealmId) : undefined
    return !!a && !!p && !!realm && this.usageSignInGood(p, a, realm)
  }

  /** A fresh reading of a closed account, or null (show the last-seen one).
   *  A stream shows a reading under USAGE_READ_REUSE_MS old again; after
   *  USAGE_READ_TRANSIENT_LIMIT transient failures in one stream the rest
   *  are not tried. A read already under way for the account is joined. */
  private async freshUsage(
    p: ProviderPackage & { usage: NonNullable<ProviderPackage['usage']> },
    a: ProviderRegistryDoc['accounts'][number],
    realmId: string,
    mode: UsageReadMode,
  ): Promise<UsageReading | null> {
    const kept = this.usageFresh.get(a.id)
    const age = kept ? this.usageNow() - kept.at : Number.NaN
    // A clock that went back reads as old.
    const within = (ms: number): boolean => !!kept && age >= 0 && age < ms
    const reuseMs = this.usageSetting('reuseMs', USAGE_READ_REUSE_MS)
    // Not one of the page's own asks: the kept reading, whatever its age,
    // else none (S1; #509: the background check keeps one hours apart, and
    // the caller shows a newer session reading instead when there is one).
    if (!mode.read) return kept ? kept.reading : null
    // A stream reuses a reading under a minute old; a Retry one under the
    // floor (C-M1), and a Retry under the floor after a failed read reads
    // nothing new (MP8 round 3).
    const floorMs = this.usageSetting('retryFloorMs', USAGE_READ_RETRY_FLOOR_MS)
    if (kept && within(mode.reuse ? reuseMs : floorMs)) return kept.reading
    const failedAt = this.usageFailedAt.get(a.id)
    if (!mode.reuse && failedAt !== undefined) {
      const since = this.usageNow() - failedAt
      if (since >= 0 && since < floorMs) return null
    }
    if (mode.pass && mode.pass.transient >= USAGE_READ_TRANSIENT_LIMIT) return null
    if (this.usageStopped) return null
    // A read already stopped is not joined (Q1): a new one queues after it.
    const running = this.usageReads.get(a.id)
    const run = running && !running.stop.signal.aborted ? running : this.startUsageRead(p, a.id, a.providerId, realmId, mode.signal)
    let outcome: UsageReadOutcome
    try { outcome = await run.outcome } catch { outcome = { ok: false, failure: 'refused' } }
    if (outcome.ok === true) {
      if (!outcome.reading) return null
      // Kept only when nothing settled the account since the read began: a
      // sign-in or sign-out may have changed whose reading this is.
      if ((this.usageEpoch.get(a.id) ?? 0) === run.epoch) this.usageFresh.set(a.id, { at: this.usageNow(), reading: outcome.reading })
      // A reading supersedes an earlier failure (the kept reading answers a
      // Retry under the floor first anyway).
      this.usageFailedAt.delete(a.id)
      return outcome.reading
    }
    if (outcome.failure === 'transient' && mode.pass) mode.pass.transient++
    // A read that ran and failed (not one refused or stopped: a settle stops
    // a read, so no failure outlives one) is remembered for the Retry floor.
    if (outcome.failure !== 'refused') this.usageFailedAt.set(a.id, this.usageNow())
    return null
  }

  /** Start one fresh read of an account and record it as under way. It
   *  waits its turn (one at a time app-wide, USAGE_READ_GAP_MS after the
   *  last one's chain ended), takes an operation lease on the account under
   *  the registry lock only while the rule still holds, proves the CLI if it
   *  is not yet (only now, after the rule passed), and asks the rule once
   *  more right before the process would start (`mayStart`). Its lease and
   *  its turn are let go only once the package says its process chain has
   *  ended. `signal` stops it (so does settleUsageRead).
   *
   *  CXF38 (ADR-052): once the usage read's chain has ended, still under its
   *  lease and in its turn, the account's own model list is read when it is
   *  due (accountModelListStep). `list.only` (Sentinel's Re-run, a check
   *  that finds the CLI) reads the list alone, whatever its spacing; such a
   *  run is never the one a usage ask joins. */
  private startUsageRead(
    p: ProviderPackage & { usage: NonNullable<ProviderPackage['usage']> },
    accountId: string,
    providerId: ProviderId,
    realmId: string,
    signal: AbortSignal | undefined,
    list: { only?: boolean } = {},
  ): UsageReadRun {
    const stop = new AbortController()
    const onAbort = () => stop.abort()
    if (signal) {
      if (signal.aborted) stop.abort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }
    let finish: () => void = () => {}
    const done = new Promise<void>((resolve) => { finish = resolve })
    const refused: UsageReadOutcome = { ok: false, failure: 'refused' }
    const prev = this.usageReadQueue
    let free: () => void = () => {}
    const mine = new Promise<void>((resolve) => { free = resolve })
    this.usageReadQueue = prev.then(() => mine)
    const run: UsageReadRun = { stop, outcome: Promise.resolve(refused), done, epoch: this.usageEpoch.get(accountId) ?? 0 }
    if (!list.only) this.usageReads.set(accountId, run)
    const live = this.usageRunsLive.get(accountId) ?? new Set<UsageReadRun>()
    live.add(run)
    this.usageRunsLive.set(accountId, live)
    run.outcome = (async (): Promise<UsageReadOutcome> => {
      let lease: AccountLease | null = null
      let ended: Promise<void> = Promise.resolve()
      try {
        await untilAborted(prev, stop.signal)
        // At most one gap: a clock that went back never makes a read wait longer.
        const gap = this.usageSetting('gapMs', USAGE_READ_GAP_MS)
        const wait = this.usageReadEndedAt + gap - this.usageNow()
        if (wait > 0) await pause(Math.min(wait, gap), stop.signal)
        // Stopped while it waited its turn: no lease, nothing started.
        if (stop.signal.aborted) return refused
        lease = await this.usageReadLease(accountId, providerId)
        if (!lease) return refused
        this.usageReadLeases.set(accountId, (this.usageReadLeases.get(accountId) ?? 0) + 1)
        await this.ensureDiscovered(p)
        if (list.only) return refused
        const r = await p.usage.read!({ authRealmId: realmId }, { signal: stop.signal, mayStart: () => this.usageMayStart(accountId, providerId) })
        if (r && r.ended instanceof Promise) ended = r.ended
        const o = r?.outcome
        // A stopped read (the page closed, a settle) is no transient failure:
        // it never counts toward a stream's cutoff (Q1). A reading that
        // arrived before the stop is still a reading.
        if (!o || (stop.signal.aborted && o.ok !== true)) return refused
        return o.ok === true ? { ok: true, reading: o.reading ?? null } : { ok: false, failure: o.failure, ...(o.rateLimited ? { rateLimited: true as const } : {}) }
      } catch {
        return refused
      } finally {
        const leased = lease
        void boundedWait(ended, this.usageSetting('settleMaxMs', USAGE_READ_SETTLE_MAX_MS)).then(
          // CXF38: the list read, still under this lease and in this turn.
          () => (leased ? this.accountModelListStep(p, accountId, providerId, realmId, stop.signal, run.epoch, list.only === true) : undefined),
        ).catch(() => undefined).then(() => {
          try { leased?.release() } catch { /* a release never breaks the read */ }
          if (leased) {
            const n = (this.usageReadLeases.get(accountId) ?? 1) - 1
            if (n > 0) this.usageReadLeases.set(accountId, n)
            else this.usageReadLeases.delete(accountId)
          }
          this.usageReadEndedAt = this.usageNow()
          if (signal) signal.removeEventListener('abort', onAbort)
          // A newer run may have replaced this stopped one (Q1).
          if (this.usageReads.get(accountId) === run) this.usageReads.delete(accountId)
          const runs = this.usageRunsLive.get(accountId)
          if (runs) {
            runs.delete(run)
            if (runs.size === 0) this.usageRunsLive.delete(accountId)
          }
          free()
          finish()
        })
      }
    })()
    return run
  }

  /** The read's operation lease (owner `usage:<accountId>:<n>`), taken under
   *  the registry lock only while the provider is on and answered, NOTHING
   *  else uses the account, and its record, as it is now, still allows a
   *  read (a check, a reconcile or a sign-in recorded while the read waited
   *  its turn may have changed it; a lifecycle change stops the read
   *  instead). Null when any of that fails. */
  private async usageReadLease(accountId: string, providerId: ProviderId): Promise<AccountLease | null> {
    const store = this.currentStore()
    if (!store) return null
    const ownerId = `usage:${accountId}:${++this.usageReadSeq}`
    try {
      return await store.exclusive((): AccountLease | null => {
        if (this.cliRefusal(providerId)) return null
        if (this.deps.leases.count(accountId) > 0) return null
        const doc = store.current()
        const a = doc ? findAccount(doc, accountId) : undefined
        const realm = doc && a ? findRealm(doc, a.authRealmId) : undefined
        const p = this.usagePackage(providerId)
        if (!a || !realm || !p || !this.usageReadable(p, a, realm)) return null
        const added = this.deps.leases.add(accountId, providerId, { kind: 'operation', ownerId })
        return added.ok ? added.lease : null
      })
    } catch {
      return null
    }
  }

  /** The rule once more, right before the process starts (after every
   *  wait: the queue, discovery, the package's own checks): the provider is
   *  on and answered; the read's own lease is the only thing on the account
   *  (a session, review or sign-in taken since refuses it); and its record,
   *  as it is now, still allows a read (signed in with ChatGPT, not an API
   *  key, managed, not blocked). A launch, sign-in, sign-out or lifecycle
   *  change stops the read instead (settleUsageRead). */
  private usageMayStart(accountId: string, providerId: ProviderId): boolean {
    try {
      if (this.launchRefusal(providerId) || this.deps.leases.count(accountId) !== 1) return false
      const doc = this.currentStore()?.current()
      const a = doc ? findAccount(doc, accountId) : undefined
      const realm = doc && a ? findRealm(doc, a.authRealmId) : undefined
      const p = this.usagePackage(providerId)
      return !!a && !!realm && !!p && this.usageReadable(p, a, realm)
    } catch {
      return false
    }
  }

  /** CXF38 (2.1.3-beta.38, ADR-052): the account's own model list, read
   *  after its usage read (or alone, `forced`: Sentinel's Re-run and a check
   *  that finds the CLI), under that read's lease and in its turn, by the
   *  same rule asked once more right before the process starts
   *  (usageMayStart: the provider
   *  on, nothing but the read's own lease on the account, its record still
   *  allowing a read). Only for a provider whose package reads one and whose
   *  lists someone keeps (onAccountModelList); at most once per
   *  ACCOUNT_MODEL_LIST_SPACING_MS per account unless forced, and a read
   *  refused before any start spends none of it. The list is handed on only
   *  when the read was not stopped and nothing settled the account since the
   *  run began; nothing about the account goes with it. Resolves once the
   *  read's process chain has ended (bounded, as a usage read's). Never
   *  rejects. */
  private async accountModelListStep(
    p: ProviderPackage & { usage: NonNullable<ProviderPackage['usage']> },
    accountId: string,
    providerId: ProviderId,
    realmId: string,
    signal: AbortSignal,
    epoch: number,
    forced: boolean,
  ): Promise<void> {
    try {
      const keep = this.modelListSinks.get(providerId)
      const read = p.usage.readModels
      if (!keep || typeof read !== 'function' || signal.aborted || this.usageStopped) return
      const now = this.usageNow()
      const last = this.modelListAskedAt.get(accountId)
      // A clock that went back makes it due, never later.
      if (!forced && last !== undefined && now >= last && now - last < ACCOUNT_MODEL_LIST_SPACING_MS) return
      this.modelListAskedAt.set(accountId, now)
      let ended: Promise<void> = Promise.resolve()
      try {
        const r = await read.call(p.usage, { authRealmId: realmId }, { signal, mayStart: () => this.usageMayStart(accountId, providerId) })
        if (r && r.ended instanceof Promise) ended = r.ended
        const o = r?.outcome
        if (o && o.ok === true) {
          if (!signal.aborted && (this.usageEpoch.get(accountId) ?? 0) === epoch) {
            try { keep(o) } catch { /* a keeper's failure never fails the read */ }
            this.keepServed(accountId, { provider: providerId, ids: o.models.map((m) => m.id), whole: true })
          }
        } else if (o && o.code === 'not-started') {
          // Nothing ran: the spacing is not spent.
          if (last === undefined) this.modelListAskedAt.delete(accountId)
          else this.modelListAskedAt.set(accountId, last)
        } else if (o) {
          this.log(`an account's model list was not read (${o.code})`)
        }
      } finally {
        await boundedWait(ended, this.usageSetting('settleMaxMs', USAGE_READ_SETTLE_MAX_MS))
      }
    } catch {
      /* never fails the read it rides */
    }
  }

  /** An account's served models, kept, and said to the window when they changed. */
  private keepServed(accountId: string, next: ServedModels): void {
    if (next.ids.length === 0 || JSON.stringify(this.served.get(accountId)) === JSON.stringify(next)) return
    this.served.set(accountId, next)
    this.changed()
  }

  private dropServed(accountId: string): void {
    if (this.served.delete(accountId)) this.changed()
  }

  /** A session on the account of the program's own profile `legacyId` runs `modelId`, a model marked "only where
   *  served": so that account is served it. */
  noteModelRan(legacyId: string, modelId: string): void {
    const doc = this.currentStore()?.current()
    const accountId = doc?.legacyLinks.find((l) => l.legacyId === legacyId)?.accountId
    const account = doc?.accounts.find((a) => a.id === accountId)
    if (!account || !modelId) return
    const held = this.served.get(account.id)
    if (held?.ids.includes(modelId)) return
    this.keepServed(account.id, { provider: account.providerId, ids: [...(held?.ids ?? []), modelId], whole: held?.whole ?? false })
  }

  /** What the app knows `accountId` is served; null: nothing. */
  servedModelsOf(accountId: string): ServedModels | null { return this.served.get(accountId) ?? null }

  /** What any account of `providerId` that can run is served: for a choice made before the account is known. A whole
   *  list only when every such account has its own. */
  servedModelsOfAny(providerId: ProviderId): ServedModels {
    const accounts = (this.currentStore()?.current()?.accounts ?? []).filter((a) => a.providerId === providerId && a.lifecycle === 'active')
    const lists = accounts.map((a) => this.served.get(a.id))
    return { provider: providerId, ids: [...new Set(lists.flatMap((l) => l?.ids ?? []))], whole: lists.every((l) => l?.whole === true) }
  }

  /** CXF38 (ADR-052): `keep` takes each model list a closed account of
   *  `providerId` gives (the registry's keeper, installed-codex-models.ts).
   *  One keeper per provider; the returned function removes it. With none,
   *  no account's list is read. */
  onAccountModelList(providerId: ProviderId, keep: (list: ModelCatalogueResult & { ok: true }) => void): () => void {
    this.modelListSinks.set(providerId, keep)
    return () => { if (this.modelListSinks.get(providerId) === keep) this.modelListSinks.delete(providerId) }
  }

  /** CXF38 (ADR-052): Sentinel's Re-run and every check that finds the CLI
   *  (checkAgain): one read of a provider's account model list now, whatever
   *  its spacing, in one account the background check may read
   *  (backgroundUsageCandidates: idle, signed in with the provider's own
   *  sign-in, managed, not blocked; never one in use), by the usage read's
   *  rule, lease and turn. The account whose list was never asked for goes
   *  first, then the one asked longest ago (modelListAskedAt), the registry's
   *  order between equals: so an account just closed, whose list an open
   *  session kept from being read, is the one read. Waits for it at most
   *  `waitMs` (ACCOUNT_MODEL_LIST_WAIT_MS); past that the read ends on its
   *  own. True when a read was asked of an account (it may still have been
   *  refused at its last word, or by the busy helper slot); false when none
   *  was (none idle, no keeper, no reader). Never rejects. */
  async readAccountModelList(providerId: ProviderId, opts: { waitMs?: number } = {}): Promise<boolean> {
    try {
      if (this.usageStopped || !this.modelListSinks.has(providerId)) return false
      const ready = this.ready()
      if ('ok' in ready) return false
      const askedAt = (id: string): number => this.modelListAskedAt.get(id) ?? Number.NEGATIVE_INFINITY
      // Array sort is stable: equals keep the registry's order.
      const candidates = this.backgroundUsageCandidates().sort((x, y) => {
        const ax = askedAt(x)
        const ay = askedAt(y)
        return ax === ay ? 0 : ax < ay ? -1 : 1
      })
      for (const id of candidates) {
        const a = findAccount(ready.doc, id)
        if (!a || a.providerId !== providerId) continue
        const realm = findRealm(ready.doc, a.authRealmId)
        const p = this.usagePackage(a.providerId)
        if (!realm || !p || typeof p.usage.readModels !== 'function') continue
        const run = this.startUsageRead(p, a.id, a.providerId, realm.id, undefined, { only: true })
        const ms = typeof opts.waitMs === 'number' && Number.isFinite(opts.waitMs) && opts.waitMs >= 0 ? opts.waitMs : ACCOUNT_MODEL_LIST_WAIT_MS
        await boundedWait(run.done, ms)
        return true
      }
      return false
    } catch {
      return false
    }
  }

  /** The readings held of an account's allowance are forgotten: whose
   *  account it is may have changed. */
  private dropUsageReadings(accountId: string): void {
    this.usageFresh.delete(accountId)
    this.usageSeenAt.delete(accountId)
    this.usageSeen.delete(accountId)
  }

  /** Stop a fresh read of this account and wait until its process chain has
   *  ended (#49: the read may refresh the realm's sign-in, so a launch,
   *  sign-in, sign-out, archive or inactivate never runs beside it and never
   *  refuses because of it). Until the returned release is called, no new
   *  read starts on the account. Its readings are dropped, as whose account
   *  the realm holds may be about to change, unless `keepReadings` (a
   *  launch, which does not change it): then they stay, each with its own
   *  time. A read under way is never kept either way. Never rejects. */
  private async settleUsageRead(accountId: string, opts: { keepReadings?: boolean } = {}): Promise<() => void> {
    this.usageBarred.set(accountId, (this.usageBarred.get(accountId) ?? 0) + 1)
    this.usageEpoch.set(accountId, (this.usageEpoch.get(accountId) ?? 0) + 1)
    if (!opts.keepReadings) this.dropUsageReadings(accountId)
    this.usageFailedAt.delete(accountId)
    let open = true
    const unbar = () => {
      if (!open) return
      open = false
      const n = (this.usageBarred.get(accountId) ?? 1) - 1
      if (n > 0) this.usageBarred.set(accountId, n)
      else this.usageBarred.delete(accountId)
    }
    // Every read of the account whose chain has not ended: a stopped one
    // still being killed as well as the one that replaced it (C-F1).
    const runs = [...(this.usageRunsLive.get(accountId) ?? [])]
    if (runs.length > 0) {
      for (const run of runs) {
        try { run.stop.abort() } catch { /* stopping never fails the caller */ }
      }
      await boundedWait(Promise.all(runs.map((run) => run.done)).then(() => {}), this.usageSetting('settleMaxMs', USAGE_READ_SETTLE_MAX_MS))
    }
    return unbar
  }

  /** The plan a current reading (a fresh read, an open session) names,
   *  recorded when it differs from the record. A last-seen reading may be
   *  older than the record and never writes. A failed write is logged. */
  private async keepPlan(a: ProviderRegistryDoc['accounts'][number], r: UsageReading): Promise<void> {
    if (typeof r.planLabel !== 'string' || !r.planLabel || r.planLabel === a.planLabel) return
    const store = this.currentStore()
    if (!store) return
    try {
      const saved = await store.mutate((d, t) => recordAccountPlan(d, a.id, r.planLabel as string, t))
      if (!saved.ok) this.log(`an account's plan was not saved (${saved.code})`)
    } catch {
      this.log("an account's plan was not saved")
    }
  }

  /** The transcript folders of a provider's live realms (plan A13), with
   *  whose sessions each holds (usage track MP9: the Tokenomics account
   *  attribution): the realm's account (null only for a record naming none),
   *  and whether it is this computer's own home (`external`), which the
   *  user's own tools share. What the usage index reads beside the
   *  provider's own default folder; the index settles its first sort on the
   *  first list it is given, so a list names every live realm's folder: one
   *  that cannot be found at that moment holds the list back, asked again
   *  after each pause (ACCOUNT_FOLDER_RETRY_MS), and only after the last
   *  does the list go without it, saying so once. Paths and opaque ids only. */
  async sessionsRoots(providerId: ProviderId): Promise<Array<{ dir: string; accountId: string | null; external: boolean }> | null> {
    const p = this.pkg(providerId)
    if (!p?.launch || !launchKindsOf(p).includes('session')) return []
    const launch = p.launch
    const pauses = this.accountFolderPauses()
    let gaps = this.accountFolderGaps.get(p.id)
    if (!gaps) { gaps = new Set<string>(); this.accountFolderGaps.set(p.id, gaps) }
    for (let attempt = 0; ; attempt++) {
      // Null while the registry has not been read (no store yet, or one not
      // loaded): the index is not told "no folders" before it could know
      // (MP9 round 1, lens B). A registry that cannot be read lists none, and
      // so does one still missing or unloaded once its load has run (its load
      // threw): otherwise the index would wait for it for ever.
      const store = this.currentStore()
      const status = store?.status()
      if (!store || (status?.mode === 'recovery' && status.reason === 'unloaded')) {
        let settled = false
        try { settled = this.deps.registrySettled?.() === true } catch { settled = false }
        return settled ? [] : null
      }
      const ready = this.ready()
      if ('ok' in ready) return []
      const out: Array<{ dir: string; accountId: string | null; external: boolean }> = []
      const live = new Set<string>()
      const missing: string[] = []
      for (const realm of ready.doc.realms) {
        if (realm.providerId !== p.id || realm.lifecycle !== 'active') continue
        live.add(realm.id)
        let dir: string | null = null
        try { dir = await launch.sessionsDir({ authRealmId: realm.id }) } catch { dir = null }
        if (typeof dir !== 'string' || !dir) { missing.push(realm.id); continue }
        gaps.delete(realm.id)
        if (out.some((o) => o.dir === dir)) continue
        out.push({ dir, accountId: findAccount(ready.doc, realm.ownerProviderAccountId)?.id ?? null, external: realm.ownership === 'external-default' })
      }
      for (const id of [...gaps]) if (!live.has(id)) gaps.delete(id)
      const waiting = missing.filter((id) => !gaps.has(id))
      if (waiting.length === 0) return out
      if (attempt >= pauses.length) {
        for (const id of waiting) gaps.add(id)
        this.log(`the usage index lists ${waiting.length} account folder(s) fewer: they could not be found`)
        return out
      }
      await new Promise<void>((resolve) => { setTimeout(resolve, pauses[attempt]) })
    }
  }

  /** The pauses a list of account folders waits through (tests shorten them). */
  private accountFolderPauses(): readonly number[] {
    const v = this.deps.usageReads?.accountFolderRetryMs
    return Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0) ? v : ACCOUNT_FOLDER_RETRY_MS
  }

  /** The account a provider's legacy record is linked to (usage track MP10:
   *  a Claude session's launch profile names its account for the usage
   *  index), or null when the registry is not ready or no link names one.
   *  Opaque ids only. */
  accountIdForLegacy(providerId: ProviderId, legacyId: string, opts: { ignoreCase?: boolean } = {}): string | null {
    const ready = this.ready()
    if ('ok' in ready) return null
    const links = ready.doc.legacyLinks.filter((l) => l.providerId === providerId)
    // A link spelled exactly as asked comes first. Then, without case where
    // the file system ignores it (Windows): a profile id read back from a
    // path may differ in case from the one on record. Only ASCII letters
    // fold, as a profile id is ASCII.
    let link = links.find((l) => l.legacyId === legacyId)
    if (!link && opts.ignoreCase === true && typeof legacyId === 'string') {
      const want = lowerAsciiLetters(legacyId)
      link = links.find((l) => typeof l.legacyId === 'string' && lowerAsciiLetters(l.legacyId) === want)
    }
    return link && findAccount(ready.doc, link.accountId) ? link.accountId : null
  }

  /** The same folders, paths only, by the same rule (sessionsRoots); none
   *  while the registry has not been read. Only a package whose sessions
   *  launch here writes session transcripts in its realms (a reviewer
   *  invocation persists none). */
  async sessionsDirs(providerId: ProviderId): Promise<string[]> {
    return ((await this.sessionsRoots(providerId)) ?? []).map((r) => r.dir)
  }

  /** WP2 PR 4, P4.4 (rows 55, 56): each account's own folders -- its log
   *  folder, memories folder and settings file -- for every provider whose
   *  package names them (ProviderLaunchOperations.accountFolders), with whose
   *  they are: the account, and whether it is this computer's own home
   *  (`external`). Only an account's current realm, and only while it is in
   *  use (active); a realm that cannot be located now is left out. Paths and
   *  opaque ids only, main only: the Memory page and the log-folder channels
   *  ask afresh per request and send a renderer no path but the memory
   *  listing's own. Null while the registry has not been read (as
   *  sessionsRoots). */
  async accountFolders(): Promise<Array<{ providerId: ProviderId; accountId: string; external: boolean; logDir: string; memoriesDir: string; configFile: string }> | null> {
    const store = this.currentStore()
    const status = store?.status()
    if (!store || (status?.mode === 'recovery' && status.reason === 'unloaded')) {
      let settled = false
      try { settled = this.deps.registrySettled?.() === true } catch { settled = false }
      return settled ? [] : null
    }
    const ready = this.ready()
    if ('ok' in ready) return []
    let packages: readonly ProviderPackage[]
    try { packages = this.deps.packages() } catch { return [] }
    const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0
    const out: Array<{ providerId: ProviderId; accountId: string; external: boolean; logDir: string; memoriesDir: string; configFile: string }> = []
    for (const p of packages) {
      const launch = p.launch
      const port = launch && typeof launch.accountFolders === 'function' ? launch.accountFolders.bind(launch) : null
      if (!port) continue
      for (const realm of ready.doc.realms) {
        if (realm.providerId !== p.id || realm.lifecycle !== 'active') continue
        const account = findAccount(ready.doc, realm.ownerProviderAccountId)
        if (!account || account.authRealmId !== realm.id || out.some((o) => o.accountId === account.id)) continue
        let f: ProviderAccountFolders | null = null
        try { f = await port({ authRealmId: realm.id }) } catch { f = null }
        if (!f || !text(f.logDir) || !text(f.memoriesDir) || !text(f.configFile)) continue
        out.push({ providerId: p.id, accountId: account.id, external: realm.ownership === 'external-default', logDir: f.logDir, memoriesDir: f.memoriesDir, configFile: f.configFile })
      }
    }
    return out
  }

  /** Prepare a launch in its account's realm (plan A10; design 5.5, 5.7, 11),
   *  one path for sessions and reviewer invocations:
   *  1. the provider must launch in realms here, locally unless it supports
   *     remote sessions, and be on;
   *  2. the account: the one named, else (a session) the provider default or
   *     (a review) the reviewer default, then the provider default;
   *  3. an unverified sign-in needs this launch's acknowledgement, before
   *     anything runs;
   *  4. an external home is checked first: a sign-in that changed blocks it;
   *  5. the lease, under the registry lock, on exactly that account;
   *  6. the provider's preparation (the realm's home and the executable setup
   *     proved, re-verified now), and the environment through the package's
   *     own policy. Any refusal after the lease releases it. */
  async prepareLaunch(input: {
    kind: LaunchLeaseKind
    providerId: ProviderId
    providerAccountId?: string
    ownerId: string
    /** The app session the launch runs for (a review: the session that asked). */
    sessionId?: string
    acknowledgeRealmOnly?: boolean
    /** The launch would run on another machine (an SSH session). */
    remote?: boolean
    /** Told, once, where a check of the CLI runs: looked at every LAUNCH_CHECK_SAID_AFTER_MS, counted from the
     *  launch's start until it has its account, and anew while it is prepared. */
    onWaiting?: () => void
  }): Promise<PreparedLaunchResult> {
    if (!LAUNCH_LEASE_KINDS.includes(input.kind)) return failure('invalid-request')
    const p = this.pkg(input.providerId)
    if (!p?.launch) return failure('unsupported')
    // The package says which kinds it prepares (data, not a provider name): a
    // Claude session keeps its own launch path (A12), so only its reviews come
    // here. Refused before an account is chosen or leased.
    if (!launchKindsOf(p).includes(input.kind)) return failure('unsupported', `${p.displayName} does not start ${LAUNCH_KIND_WORDS[input.kind]} this way.`)
    // A reviewer invocation always runs on this computer, beside the session
    // it serves.
    if (input.kind === 'review' && input.remote === true) return failure('unsupported', 'A review runs on this computer only.')
    // So does a background run (a Cloud Agent, P4.5): it runs in a project
    // folder on this computer.
    if (input.kind === 'background' && input.remote === true) return failure('unsupported', 'A background run runs on this computer only.')
    if (input.remote === true) {
      const remote = this.remoteLaunchRefusal(p.id)
      if (remote) return remote
      // 2.1.3-beta.25 plan phase 2: a provider whose
      // sessions on another machine run through the session helper only
      // (Codex) runs them on that machine's own sign-in (its accounts there
      // are plan phase 4): nothing of them is prepared, leased or run here.
      if (p.session.remoteLaunch?.helperOnly === true) return failure('unsupported', `A ${p.displayName} session on another machine runs on that machine's own sign-in; nothing is prepared for it on this computer.`)
    }
    if (!this.capability(p, 'session.launch').enabled) return failure('capability-disabled')
    // The launch rule (launchRefusal), behind the gate every entry point asks
    // first: nothing of a provider that is off, not set up, or whose setting
    // cannot be read now is prepared, and "not set up" says so.
    const notNow = this.cliRefusal(p.id)
    if (notNow) return notNow
    const ready = this.ready()
    if ('ok' in ready) return ready
    const chosen = input.kind === 'review' ? chooseReviewerAccount(ready.doc, p.id, input.providerAccountId) : chooseSessionAccount(ready.doc, p.id, input.providerAccountId)
    if (!chosen.ok) return failure('not-found', chosen.message)
    const a = findAccount(ready.doc, chosen.accountId)
    const realm = a ? findRealm(ready.doc, a.authRealmId) : undefined
    const external = realm?.ownership === 'external-default'
    // The acknowledgement is for the account the request NAMES: one sent with
    // no account acknowledges nothing, so a flag kept from an earlier launch
    // can never consent to whatever the default has since become.
    const acknowledged = input.acknowledgeRealmOnly === true && input.providerAccountId !== undefined && input.providerAccountId === chosen.accountId
    if (a && (a.identityAssurance === 'realm-only' || external) && !acknowledged) {
      return failure('acknowledgement-required', 'This sign-in is unverified: confirm that this launch may use it.')
    }
    // A check of the CLI can be slow on a busy computer (its version read is
    // given longer where nothing is known of the program yet): the caller is
    // told, once, that the launch waits, while a check is still running: here,
    // or beside the preparation below, where one can begin at any moment.
    let told = typeof input.onWaiting !== 'function'
    const sayIfSlow = () => setInterval(() => {
      if (told || !(this.discoveries.has(p.id) || p.setup?.checks?.().over)) return
      told = true
      try { input.onWaiting!() } catch { /* the caller's own */ }
    }, LAUNCH_CHECK_SAID_AFTER_MS)
    let said = sayIfSlow()
    try {
      // Design 5.5: before every launch on an external home, check it still
      // holds the sign-in on record. (An account that is blocked or inactive
      // now is refused by the binding below without running anything.)
      if (a && external && a.lifecycle === 'active' && a.operationalState !== 'blocked' && a.providerId === p.id) {
        const changed = await this.externalStillMatches(ready.store, p, a.id, a.authRealmId, { unansweredBlocks: true, launch: true })
        if (changed) return changed
      }
      // The executable the launch runs is the one discovery proved: the first
      // launch after a start proves it here rather than refusing.
      await this.ensureDiscovered(p)
    } finally {
      clearInterval(said)
    }
    const leased = await this.acquireLaunchLease({
      kind: input.kind, providerId: p.id, providerAccountId: chosen.accountId, ownerId: input.ownerId,
      ...(typeof input.sessionId === 'string' ? { sessionId: input.sessionId } : {}),
      ...(acknowledged ? { acknowledgeRealmOnly: true } : {}),
    })
    if (!leased.ok) return leased
    const release = (r: AccountsFailure): AccountsFailure => { leased.lease.release(); return r }
    let prep: Awaited<ReturnType<NonNullable<ProviderPackage['launch']>['prepare']>>
    const { launch } = p
    said = sayIfSlow()
    try { prep = await this.afterChecks(p, () => launch.prepare({ authRealmId: leased.binding.authRealmId })) } catch { prep = { ok: false, code: 'not-started' } } finally { clearInterval(said) }
    if (!prep || prep.ok !== true) return release(this.fromAuth(prep && prep.ok === false ? prep : { ok: false, code: 'not-started' }))
    // The preparation may have waited: the launch rule is asked once more.
    const notAfterAll = this.cliRefusal(p.id)
    if (notAfterAll) return release(notAfterAll)
    const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0
    if (!text(prep.home) || !text(prep.executable) || !text(prep.sessionsDir) || !prep.baseEnv || typeof prep.baseEnv !== 'object' || !prep.realmEnv || typeof prep.realmEnv !== 'object') {
      return release(failure('internal', 'The launch could not be prepared.'))
    }
    let env: Record<string, string>
    try {
      // The one place a realm patch is applied, with the registered package's
      // own policy: its ambient authority variables out, the selector last.
      env = realmEnvForProvider(p.id, prep.baseEnv, prep.realmEnv)
    } catch {
      return release(failure('internal', 'The launch environment could not be prepared.'))
    }
    // ADR-068: the user's own settings and instructions reach an account the app
    // added before a program starts in it here. The instructions go before every
    // run, a review and an analysis too, as each reads the user's own folder on
    // the user's own sign-in. The settings go before a session or a background
    // run; a review ignores that file and brings none. The user's own home is
    // never written, and a failure never stops a launch.
    if (p.settings && this.deps.bringSettings && prep.userHome && !external && input.remote !== true) {
      try {
        this.deps.bringSettings({ part: p.settings, userHome: prep.userHome, home: prep.home, providerAccountId: chosen.accountId, displayName: p.displayName, leftOut: a?.settingsLeftOut ?? [], settings: input.kind !== 'review' })
      } catch {
        this.deps.log?.('[accounts] the user\'s own settings could not be brought into the account; the launch goes on')
      }
    }
    // ADR-025: a launch on this computer starts the executable on the main
    // thread, which on Windows holds for seconds at a new program's first
    // start; the package starts it once off the main thread first. Never for
    // an SSH session (it runs on another machine), and never a gate.
    if (input.remote !== true && typeof p.launch.warmFirstStart === 'function') {
      try { await p.launch.warmFirstStart(prep.executable) } catch { /* the launch goes ahead */ }
    }
    return {
      ok: true, lease: leased.lease, binding: leased.binding, realmOnly: leased.realmOnly,
      ...(input.kind === 'review' ? { reviewer: chosen.source } : {}),
      home: prep.home, executable: prep.executable, env, sessionsDir: prep.sessionsDir,
    }
  }

  /** The launch ended: release its lease. Idempotent. */
  releaseLaunch(kind: LaunchLeaseKind, ownerId: string): boolean {
    if (!LAUNCH_LEASE_KINDS.includes(kind)) return false
    return this.deps.leases.releaseOwner(kind, ownerId)
  }

  /**
   * A running session switched to another account of its provider (P3.6,
   * row 22; parity with Claude's switch, which keeps the conversation): the
   * conversation the session is on is carried into the account it moves to,
   * and the respawn resumes it there by id.
   *
   * Called by main's respawn of that session only (pty:spawn, once the
   * session's previous process has ended): `conversation` is main's own
   * record of what that session is on and of the account it ran under
   * (pty-manager), and `input` names the account the new launch was
   * prepared on. Nothing here is the renderer's. Refused unless both
   * accounts are the same provider's, the provider is on and its package
   * copies conversations, and the destination is one a launch could run on
   * now (active, not blocked, its realm locatable, no sign-in replacing it).
   * The destination may be this computer's own sign-in: its conversations
   * folder is written under the same rules as a managed one's, as every
   * Claude profile shares one. Both accounts are leased under the registry
   * lock for the whole copy (no sign-out, archive, inactivation or
   * switch-off meanwhile), and the leases are released on every path.
   * `none`: nothing to carry (the session is on no known conversation, or
   * already on that account). `opts.current`: whether the respawn still
   * wants the copy (it is superseded, closed or out of time when not),
   * passed to the folder work (copyConversation), which asks it once the
   * realm locks are held and before each step (`cancelled`).
   */
  async carryConversation(
    input: { accountId: string },
    conversation: { uuid: string; cwd: string; accountId: string } | undefined,
    opts?: { current?: () => boolean },
  ): Promise<AccountsResult<{ carried: 'copied' | 'present' | 'extended' | 'none' }>> {
    const targetId = input && typeof input === 'object' ? (input as { accountId?: unknown }).accountId : undefined
    if (typeof targetId !== 'string' || !targetId) return failure('invalid-request')
    if (!conversation) return { ok: true, carried: 'none' }
    if (typeof conversation.uuid !== 'string' || typeof conversation.accountId !== 'string' || typeof conversation.cwd !== 'string') return failure('invalid-request')
    if (conversation.accountId === targetId) return { ok: true, carried: 'none' }
    const ready = this.ready()
    if ('ok' in ready) return ready
    const target = findAccount(ready.doc, targetId)
    const source = findAccount(ready.doc, conversation.accountId)
    if (!target || !source) return failure('not-found')
    if (target.providerId !== source.providerId) return failure('invalid-request', 'A session moves only to another account of its own provider.')
    const p = this.pkg(target.providerId)
    const folders = p?.realmFolders
    if (!p || !folders || typeof folders.copyConversation !== 'function') return failure('unsupported')
    const notNow = this.cliRefusal(p.id)
    if (notNow) return notNow
    const leases: AccountLease[] = []
    try {
      for (const accountId of [source.id, target.id]) {
        const leased = await this.operationLease(ready.store, accountId, p.id)
        if ('ok' in leased) return leased
        leases.push(leased)
      }
      // Held now: the registry as it stands, the destination checked as a
      // launch is (acquireLaunchLease), the source not archived.
      const doc = ready.store.current()
      if (!doc || ready.store.status().mode !== 'ready') return failure('registry-unavailable')
      const s = findAccount(doc, source.id)
      const t = findAccount(doc, target.id)
      if (!s || !t) return failure('not-found')
      if (s.lifecycle === 'archived') return failure('lifecycle', 'The account this session ran under is archived.')
      const b = resolveLaunchBinding(doc, { providerId: p.id, providerAccountId: t.id })
      if (!b.ok) return failure(b.code === 'realm-unavailable' ? 'realm-unavailable' : b.code === 'not-active' || b.code === 'blocked' ? 'lifecycle' : b.code === 'provider-mismatch' ? 'invalid-request' : b.code, b.message)
      if (this.unrecordedSignIns.has(t.id)) return failure('sign-in-changed', 'This account signed in again, but the app could not record it. Check it in Accounts before using it.')
      const current = opts?.current
      const copied = await folders.copyConversation({ authRealmId: s.authRealmId }, { authRealmId: b.binding.authRealmId }, { id: conversation.uuid, cwd: conversation.cwd }, typeof current === 'function' ? { current } : undefined)
        .catch((): { ok: false; code: 'io-failed'; message?: string; carried?: undefined } => ({ ok: false, code: 'io-failed' }))
      if (!copied || copied.ok !== true) {
        const code = (copied?.code ?? 'io-failed') as AccountsFailureCode
        return failure(code, typeof copied?.message === 'string' ? copied.message : 'The conversation could not be copied into the other account, so it was not carried over.')
      }
      return { ok: true, carried: copied.carried === 'present' || copied.carried === 'extended' ? copied.carried : 'copied' }
    } finally {
      for (const l of leases) { try { l.release() } catch { /* idempotent */ } }
    }
  }

  /** A renderer went away: stop what it started, release what it held. */
  releaseRenderer(senderId: number): void {
    for (const run of this.firstSignIns.values()) if (run.senderId === senderId) this.giveUp(run)
    for (const run of this.signIns.values()) if (run.senderId === senderId) run.controller.abort()
    // A run that is still stopping holds its account until its process has
    // actually ended: its own finally releases that lease.
    this.deps.leases.releaseForRenderer(senderId, (lease) => lease.kind === 'sign-in' && this.signIns.get(lease.ownerId)?.senderId === senderId)
    this.deps.secrets.discardForRenderer(senderId)
  }

  /** The provider's own record of this account in use by a session that
   *  takes no lease (legacyRecordInUse); a throw counts as in use. */
  private legacyRecordInUse(doc: ProviderRegistryDoc, accountId: string): boolean {
    const link = doc.legacyLinks.find((l) => l.accountId === accountId)
    if (!link || !this.deps.legacyRecordInUse) return false
    try { return this.deps.legacyRecordInUse(link.providerId, link.legacyId) } catch { return true }
  }

  /** For a message that names the blocker (design 10, 11). */
  consumersOf(accountId: string) {
    return this.deps.leases.describe(accountId)
  }

  /** Kept for tests and diagnostics: which identity an account shows. */
  identityOf(accountId: string): string | null {
    const doc = this.currentStore()?.current()
    const a = doc ? findAccount(doc, accountId) : undefined
    return a && doc && findIdentity(doc, a.identityId) ? a.identityId : null
  }
}
