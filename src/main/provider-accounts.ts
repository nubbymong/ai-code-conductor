// WP2 commit 3: the accounts service at runtime. Provider core owns the rules
// (src/main/providers/core/accounts-service.ts); this module supplies the
// real settings, the one lease registry, the one secret store and the
// registered packages, and runs the start-up work after the legacy reconcile
// (never an adoption of a provider's own default sign-in: see
// runStartupProviderMigrations).
import { randomBytes } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { AccountsService, SecretHandleStore, listProviderPackages } from './providers/core'
import type { AccountsServiceDeps, ProviderEnablementSpec } from './providers/core'
import { isCapabilityKey, isOpaqueId, isProviderId } from '../shared/providers'
import type { AccountsResult, AccountsSnapshot, AccountView, ProviderId, ProviderPreference, ScopedCapabilityKey, CapabilityPlatform } from '../shared/providers'
import { defaultAccountName, isCalendarDay, type AccountDashboardFields } from '../shared/account-types'
import { getConfigDir } from './config-manager'
import { ACCOUNT_DASHBOARD_FILE } from './config-dir-files'
import { atomicWriteFileSync } from './atomic-write'
import { bringSettingsAtStart } from './account-settings'
import { noteRegistryReading } from './usage/usage-history'
import { noteRunEnded } from './usage/run-ended'
import type { ThrowawayMark } from './account-profiles'
import {
  accountRegistryLoadSettled, getAccountRegistry, getAccountRegistryResourcesDir, getConsumerLeases, initAccountRegistry, reconcileLegacyAccountStore,
  reconcileLegacyAccountStores, sameDirectory,
} from './provider-account-registry'
import { readConfigChecked } from './config-manager'
import { firstSetupAsks } from '../shared/first-setup'
import { logInfo, logError } from './debug-logger'
import { nodeToolsFound } from './node-tools-probe'
import { refreshWindowsPath } from './windows-path-refresh'
import { pathHintFor, addToolFolderToPath } from './install-folder-path'

/** The one-shot secret store behind API-key sign-in (A6). A monotonic
 *  clock: a wall-clock change neither shortens nor extends a handle. */
const secrets = new SecretHandleStore({ now: () => performance.now() })

/** The provider package takes a deposited key here, once, by handle. */
export function takeProviderSecret(handle: string): string | null {
  return secrets.take(handle)
}

let service: AccountsService | null = null

/** The saved settings, or null when they cannot be read (never "none"). */
function readSettings(): Record<string, unknown> | null {
  const r = readConfigChecked<Record<string, unknown>>('settings', { quarantineUnparseable: false, kept: true })
  if (r.outcome === 'absent') return {}
  if (r.outcome !== 'ok' || !r.value || typeof r.value !== 'object') return null
  return r.value
}

/** Three-way, as saved, by the package's own enablement data: true is on,
 *  false is off, absent is what the package says (Codex: not answered yet,
 *  since installation alone is never consent; Claude: on). A package that
 *  declares an answered key has an answer only once that key is saved true
 *  (Codex: `codexAnswered`); until then its saved on/off is ignored, and it
 *  reads as absent (owner decision 2026-09-26: an earlier build's Codex
 *  setting does not carry over). Unreadable settings are no answer, never a
 *  yes. A package without the data is on. */
export function providerPreferenceFromSettings(spec: ProviderEnablementSpec | undefined, settings: Record<string, unknown> | null): ProviderPreference {
  if (!spec) return 'on'
  if (settings === null) return 'undecided'
  if (spec.answeredKey !== undefined && !(Object.hasOwn(settings, spec.answeredKey) && settings[spec.answeredKey] === true)) return spec.absent
  const v = Object.hasOwn(settings, spec.settingsKey) ? settings[spec.settingsKey] : undefined
  return v === true ? 'on' : v === false ? 'off' : spec.absent
}

/** Throws when the saved settings cannot be read: the service then keeps
 *  the last value it read (no answer is never a yes). */
function preferenceOf(providerId: ProviderId): ProviderPreference {
  const pkg = listProviderPackages().find((p) => p.id === providerId)
  const settings = readSettings()
  if (settings === null && pkg?.enablement) throw new Error('the settings could not be read')
  return providerPreferenceFromSettings(pkg?.enablement, settings)
}

/** Whether the provider is on now, for network work that only runs while a
 *  provider is on (its status page, P3.4). Decided from ONE read of the
 *  saved settings, which must be an ok read that says on by the package's
 *  own enablement data (Claude Code: on unless turned off; Codex: only once
 *  answered on); a missing settings file, an unreadable or unparseable one,
 *  and not answered yet are all off (no answer is never a yes). The accounts
 *  service must agree as well, so a switch-off made there and not yet saved
 *  is off. A fresh first launch has no settings file, so nothing is read
 *  until its first save; the refresh after that save picks the provider up. */
export function providerOnNow(providerId: ProviderId): boolean {
  try {
    const r = readConfigChecked<Record<string, unknown>>('settings', { quarantineUnparseable: false, kept: true })
    if (r.outcome !== 'ok' || !r.value || typeof r.value !== 'object') return false
    const pkg = listProviderPackages().find((p) => p.id === providerId)
    if (providerPreferenceFromSettings(pkg?.enablement, r.value) !== 'on') return false
    return !service || service.preferenceOf(providerId) === 'on'
  } catch {
    return false
  }
}

/** Owner-enabled experimental capabilities: a provider-scoped allowlist in
 *  settings; anything malformed is ignored. */
export function experimentalFromSettings(settings: Record<string, unknown> | null): ScopedCapabilityKey[] {
  const raw = settings?.experimentalCapabilities
  if (!Array.isArray(raw)) return []
  return raw.filter((v): v is ScopedCapabilityKey => {
    if (typeof v !== 'string') return false
    const i = v.indexOf(':')
    return i > 0 && isProviderId(v.slice(0, i)) && isCapabilityKey(v.slice(i + 1))
  })
}

/** Build the service once the registry has been loaded (or failed to).
 *  `unleasedSessions`, `legacyRecordInUse` and `signInTerminal` come from
 *  the composition root (pty-manager, the Claude session identities,
 *  assistant-run), so this module imports no PTY or provider session code. */
export function initProviderAccounts(opts: {
  unleasedSessions?: (providerId: ProviderId) => number
  legacyRecordInUse?: (providerId: ProviderId, legacyId: string) => boolean
  signInTerminal?: AccountsServiceDeps['signInTerminal']
} = {}): AccountsService {
  service = new DashboardAccountsService({
    ...(opts.unleasedSessions ? { unleasedSessions: opts.unleasedSessions } : {}),
    ...(opts.legacyRecordInUse ? { legacyRecordInUse: opts.legacyRecordInUse } : {}),
    // The terminal an assistant's own first sign-in runs in (assistant-run.ts).
    ...(opts.signInTerminal ? { signInTerminal: opts.signInTerminal } : {}),
    // A review or another run with no session ended: its account is due for a usage read (#904).
    runEnded: noteRunEnded,
    // Asked afresh each time: a resources-directory change re-creates it.
    store: () => getAccountRegistry(),
    // Once the load has run, a registry missing or unloaded (its load threw)
    // can never be read: the usage index is then told no folders.
    registrySettled: () => accountRegistryLoadSettled(),
    leases: getConsumerLeases(),
    secrets,
    packages: () => listProviderPackages(),
    preference: preferenceOf,
    experimentalEnabled: () => experimentalFromSettings(readSettings()),
    platform: process.platform as CapabilityPlatform,
    randomHex: () => randomBytes(16).toString('hex'),
    reconcileLegacy: (id) => reconcileLegacyAccountStore(id),
    log: (m) => logInfo(m),
    // The user's own settings of a program, into an account the app added (account-settings.ts; ADR-068).
    bringSettings: bringSettingsAtStart,
    // An npm install command says when Node.js is not found (owner decision
    // D3), and a check the user asked for brings PATH up to date first (D4).
    nodeToolsFound: () => nodeToolsFound(),
    refreshPath: () => refreshWindowsPath(),
    // Read each time: the setup ends in the same run.
    firstSetupAsks: () => firstSetupAsks(readConfigChecked('appMeta', { quarantineUnparseable: false, kept: true })),
    // A check that still finds nothing looks in the publisher's own install
    // folder, and on Windows the user may have main add that one folder to
    // PATH (install-folder-path.ts; ADR-024).
    pathHint: (providerId) => pathHintFor(providerId),
    addToPath: (providerId) => addToolFolderToPath(providerId),
  })
  return service
}

export function getAccountsService(): AccountsService | null {
  return service
}

/** The start-up work after the registry load and the legacy reconcile,
 *  outside the registry lock. It does NOT adopt a provider's own default
 *  sign-in (Codex's own home folder), and nothing else does either: the
 *  one-time start-up adoption that ran here is gone (owner decision
 *  2026-09-26), and since 2.1.1-beta.3 so is 2.1.1-beta.2's explicit "Use
 *  this sign-in" (O5, owner decision 2026-10-11: the service refuses it). */
export async function runStartupProviderMigrations(): Promise<void> {
  const s = service
  if (!s) return
  // A check or an adoption of that sign-in that an earlier run left
  // unfinished is dropped: nothing resumes it, and it would read as in use.
  try {
    await s.dropLeftoverExternalReservations()
  } catch (e) {
    logError(`[accounts] dropping unfinished checks of a provider's own sign-in threw: ${e instanceof Error ? e.message : String(e)}`)
  }
  // An old sign-in a sign in again left when the app closed is settled
  // (P3.3 review round 1, Q2), by the same rule as after the switch.
  try {
    await s.settleLeftoverSignIns()
  } catch (e) {
    logError(`[accounts] settling an old sign-in left at start threw: ${e instanceof Error ? e.message : String(e)}`)
  }
  // A reviewer choice this platform can never use is cleared, and said so.
  try {
    await s.clearUnusableReviewerDefaults()
  } catch (e) {
    logError(`[accounts] clearing unusable reviewer defaults threw: ${e instanceof Error ? e.message : String(e)}`)
  }
}

/** Once at start: look for the CLI of every provider that is switched on, in
 *  the background (the service decides which; see discoverAtStart). Without
 *  it a provider's status reads "not checked yet" until some operation or a
 *  click on Check again looks. Never throws and never waits. */
export function discoverProvidersAtStart(): void {
  try {
    service?.discoverAtStart()
  } catch (e) {
    logError(`[accounts] provider discovery at start threw: ${e instanceof Error ? e.message : String(e)}`)
  }
}

/** The resources directory changed while the app runs (the first-run setup
 *  chooses it after start). The registry's file port captured the old one,
 *  so it is loaded again from the new one, with the same start-up work --
 *  the legacy reconcile, then runStartupProviderMigrations -- before anything
 *  reads or reconciles it. The service follows the new store by itself. */
export async function followResourcesDirectory(resourcesDir: string): Promise<void> {
  const loaded = getAccountRegistryResourcesDir()
  // The same folder spelled another way (case, a trailing separator, a link)
  // is no change: a second store over one file would have its own lock.
  if (!resourcesDir || (loaded !== null && sameDirectory(loaded, resourcesDir))) return
  try {
    initAccountRegistry(resourcesDir)
    await reconcileLegacyAccountStores()
    await runStartupProviderMigrations()
  } catch (e) {
    logError(`[accounts] following the resources directory failed: ${e instanceof Error ? e.message : String(e)}`)
  }
}

export function _resetProviderAccountsForTest(): void {
  service = null
}

/** Test seam: the service the module's functions use. */
export function _setAccountsServiceForTest(s: AccountsService | null): void {
  service = s
}

// -- 2.1.3-beta.31: the Accounts dashboard's fields on a registry account ----
// (plan section 3.1, lane L1.) The app's own
// profiles keep `throwaway`, `throwawayUntil` and `nameIsDefault` in
// profiles.json (account-profiles.ts). An account the provider registry
// manages keeps the same three here, in account-dashboard.json beside the
// registry, by its registry account id: ids and those three fields, nothing
// else. The registry's snapshot carries them on each account's view
// (AccountView & AccountDashboardFields), so the page reads both stores'
// accounts the same way.

export { ACCOUNT_DASHBOARD_FILE }

/** The provider whose accounts are the app's own profiles (the package that
 *  carries the legacy accounts port), or null when none does. Found by what
 *  the package carries, never by its name. */
export function profileProviderId(): ProviderId | null {
  try {
    return listProviderPackages().find((p) => p.legacyAccounts)?.id ?? null
  } catch {
    return null
  }
}

/** One registry account's three fields as they are kept, or null when they
 *  do not check (a day no calendar has, a day with no throwaway mark). */
export function dashboardFieldsOf(raw: unknown): AccountDashboardFields | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const out: AccountDashboardFields = {}
  if (o.throwaway === true) {
    out.throwaway = true
    if (o.throwawayUntil !== undefined) {
      if (!isCalendarDay(o.throwawayUntil)) return null
      out.throwawayUntil = o.throwawayUntil
    }
  } else if (o.throwawayUntil !== undefined) return null
  if (o.nameIsDefault === true) out.nameIsDefault = true
  // Owner, 12 Dec 2026: the day an expiry applied for (throwaway-expiry.ts);
  // one that is not a calendar day is dropped, the rest kept.
  if (isCalendarDay(o.throwawayExpiredOn)) out.throwawayExpiredOn = o.throwawayExpiredOn
  return out.throwaway || out.nameIsDefault || out.throwawayExpiredOn ? out : null
}

/** account-dashboard.json: the three fields of each registry account that has
 *  any. A file that could not be READ is never written over until a read
 *  succeeds (the persist-latch rule, #371); one that does not parse, or an
 *  entry that does not check, is dropped. */
export class RegistryDashboardFields {
  private fields = new Map<string, AccountDashboardFields>()
  private loaded = false
  private readFailed = false

  constructor(private readonly file: () => string, private readonly log: (m: string) => void = (m) => logInfo(m)) {}

  private load(): void {
    if (this.loaded && !this.readFailed) return
    let text: string
    try {
      text = fs.readFileSync(this.file(), 'utf8')
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      this.loaded = true
      this.readFailed = code !== 'ENOENT'
      if (this.readFailed) this.log(`[accounts] ${ACCOUNT_DASHBOARD_FILE} could not be read (${code ?? 'error'}); nothing is written to it until it can be`)
      return
    }
    let parsed: unknown = null
    try { parsed = JSON.parse(text) } catch { this.log(`[accounts] ${ACCOUNT_DASHBOARD_FILE} did not parse; it starts again`) }
    const accounts = parsed && typeof parsed === 'object' ? (parsed as { accounts?: unknown }).accounts : undefined
    if (accounts && typeof accounts === 'object' && !Array.isArray(accounts)) {
      for (const [id, v] of Object.entries(accounts as Record<string, unknown>)) {
        const f = dashboardFieldsOf(v)
        if (f && isOpaqueId(id, 'account') && !this.fields.has(id)) this.fields.set(id, f)
      }
    }
    this.loaded = true
    this.readFailed = false
  }

  get(accountId: string): AccountDashboardFields | undefined {
    this.load()
    return this.fields.get(accountId)
  }

  all(): ReadonlyMap<string, AccountDashboardFields> {
    this.load()
    return this.fields
  }

  /**
   * Change one account's fields (`edit` answers the new ones; none left
   * drops the account) and write the file. `known`, when given, is every
   * registry account there is: an account no longer among them is dropped as
   * the file is written. False when nothing could be written (the file could
   * not be read, or the write failed); the change is then not kept either.
   */
  update(accountId: string, edit: (prev: AccountDashboardFields) => AccountDashboardFields, known?: ReadonlySet<string>): boolean {
    this.load()
    if (this.readFailed) return false
    const next = new Map(this.fields)
    const f = dashboardFieldsOf(edit({ ...(next.get(accountId) ?? {}) }))
    if (f) next.set(accountId, f)
    else next.delete(accountId)
    if (known) for (const id of [...next.keys()]) if (!known.has(id)) next.delete(id)
    try {
      const file = this.file()
      fs.mkdirSync(path.dirname(file), { recursive: true })
      atomicWriteFileSync(file, JSON.stringify({ version: 1, accounts: Object.fromEntries(next) }, null, 2))
    } catch (err) {
      this.log(`[accounts] ${ACCOUNT_DASHBOARD_FILE} was not written: ${err instanceof Error ? err.message : String(err)}`)
      return false
    }
    this.fields = next
    return true
  }
}

let dashboardFields: RegistryDashboardFields | null = null

/** The app's one store of the registry accounts' fields, in the CONFIG
 *  folder (followed when it moves). */
export function registryDashboardFields(): RegistryDashboardFields {
  dashboardFields ??= new RegistryDashboardFields(() => path.join(getConfigDir(), ACCOUNT_DASHBOARD_FILE))
  return dashboardFields
}

/** Test seam: a store of the test's own, or none (the default again). */
export function _setRegistryDashboardFieldsForTest(f: RegistryDashboardFields | null): void {
  dashboardFields = f
}

/** The registry's accounts, as its snapshot lists them, when it is ready;
 *  null when it is not (nothing is dropped then). */
function registryAccountIds(snapshot: AccountsSnapshot): Set<string> | null {
  return snapshot.registry.mode === 'ready' ? new Set(snapshot.accounts.map((a) => a.id)) : null
}

/**
 * Mark a registry account a throwaway, with its day, or clear the mark
 * (ACCOUNTS_SET_THROWAWAY), beside its rename and colour writes. Only an
 * account the registry lists, and never one that mirrors an app profile (its
 * fields are in profiles.json). The snapshot is published again with it.
 */
export function setRegistryThrowaway(accountId: string, mark: ThrowawayMark): { ok: true } | { ok: false; error: string } {
  const svc = service
  if (!svc) return { ok: false, error: 'The accounts are not ready yet. Try again in a moment.' }
  if (mark.throwaway && mark.throwawayUntil !== undefined && !isCalendarDay(mark.throwawayUntil)) return { ok: false, error: 'That is not a day on the calendar.' }
  const snap = svc.snapshot()
  const a = snap.accounts.find((x) => x.id === accountId)
  if (!a || a.legacyLinked) return { ok: false, error: 'That account is not on this computer.' }
  const ok = registryDashboardFields().update(accountId, (prev) => {
    const { throwaway: _t, throwawayUntil: _u, ...rest } = prev
    return mark.throwaway ? { ...rest, throwaway: true, ...(mark.throwawayUntil !== undefined ? { throwawayUntil: mark.throwawayUntil } : {}) } : rest
  }, registryAccountIds(snap) ?? undefined)
  if (!ok) return { ok: false, error: 'The change could not be saved. Try again.' }
  if (svc instanceof DashboardAccountsService) svc.dashboardChanged()
  return { ok: true }
}

/** A registry account's throwaway expiry was applied on `day` (owner, 12 Dec
 *  2026; throwaway-expiry.ts): the day kept beside its other fields, so the
 *  user's Make active sticks. False when it could not be written. */
export function markRegistryThrowawayExpired(accountId: string, day: string): boolean {
  if (!isOpaqueId(accountId, 'account') || !isCalendarDay(day)) return false
  const ok = registryDashboardFields().update(accountId, (prev) => ({ ...prev, throwawayExpiredOn: day }))
  if (ok && service instanceof DashboardAccountsService) service.dashboardChanged()
  return ok
}

/**
 * The accounts service, with the Accounts dashboard's part of a registry
 * account (#534) laid over it, so no other door is needed:
 *  - its snapshot carries each account's three fields (AccountView &
 *    AccountDashboardFields), and is published again when they change;
 *  - an account finished with no name, or with the default name the Add bar
 *    filled in, takes the default name (the provider's name and the next
 *    number) and is marked `nameIsDefault`;
 *  - a rename of an identity (its name set, changed or cleared) clears that
 *    mark on every registry account of it;
 *  - every reading of an account it shows is counted into the account's
 *    usage history (usage-history.ts), as a profile's is where it is saved.
 */
export class DashboardAccountsService extends AccountsService {
  private readonly dashboardListeners = new Set<() => void>()

  override subscribe(listener: () => void): () => void {
    this.dashboardListeners.add(listener)
    const off = super.subscribe(listener)
    return () => { this.dashboardListeners.delete(listener); off() }
  }

  /** The fields changed: the snapshot is published again. */
  dashboardChanged(): void {
    for (const l of this.dashboardListeners) {
      try { l() } catch { /* a listener never breaks the service */ }
    }
  }

  override snapshot(): AccountsSnapshot {
    const snap = super.snapshot()
    const fields = registryDashboardFields().all()
    if (fields.size === 0) return snap
    const accounts = snap.accounts.map((a): AccountView & AccountDashboardFields => {
      const f = a.legacyLinked ? undefined : fields.get(a.id)
      return f ? { ...a, ...f } : a
    })
    return { ...snap, accounts }
  }

  /** The default name for the account a setup finishes, or null when the
   *  snapshot does not name its provider. */
  private defaultNameFor(snap: AccountsSnapshot, accountId: string): string | null {
    const providerId = snap.pendingSetups.find((x) => x.accountId === accountId)?.providerId ?? snap.accounts.find((x) => x.id === accountId)?.providerId
    const provider = providerId ? snap.providers.find((x) => x.providerId === providerId) : undefined
    if (!provider) return null
    const names = snap.accounts
      .filter((x) => x.providerId === provider.providerId && x.id !== accountId)
      .map((x) => snap.identities.find((i) => i.id === x.identityId)?.friendlyName ?? '')
    return defaultAccountName(provider.displayName, names)
  }

  override async completeSetup(input: Parameters<AccountsService['completeSetup']>[0]): Promise<AccountsResult<{ accountId: string }>> {
    let identity = input?.identity
    let named = false
    if (identity && identity.mode === 'new') {
      const fallback = this.defaultNameFor(super.snapshot(), input.accountId)
      const given = typeof identity.friendlyName === 'string' ? identity.friendlyName.trim() : ''
      if (fallback && (!given || given === fallback)) {
        identity = { ...identity, friendlyName: fallback }
        named = true
      }
    }
    const r = await super.completeSetup(identity === input?.identity ? input : { ...input, identity })
    if (r.ok && named) {
      const done = registryDashboardFields().update(r.accountId, (prev) => ({ ...prev, nameIsDefault: true }))
      if (done) this.dashboardChanged()
    }
    return r
  }

  override async updateIdentity(input: Parameters<AccountsService['updateIdentity']>[0]): Promise<AccountsResult> {
    const r = await super.updateIdentity(input)
    if (r.ok && input && typeof input === 'object' && input.friendlyName !== undefined) {
      let changed = false
      for (const a of super.snapshot().accounts) {
        // A mirrored app profile keeps its mark in profiles.json, cleared by
        // its own rename (account-profiles.ts upsertProfile).
        if (a.identityId !== input.identityId || a.legacyLinked) continue
        if (registryDashboardFields().get(a.id)?.nameIsDefault) {
          changed = registryDashboardFields().update(a.id, (prev) => { const { nameIsDefault: _d, ...rest } = prev; return rest }) || changed
        }
      }
      if (changed) this.dashboardChanged()
    }
    return r
  }

  override async readAccountUsage(...args: Parameters<AccountsService['readAccountUsage']>): ReturnType<AccountsService['readAccountUsage']> {
    const r = await super.readAccountUsage(...args)
    if (r.ok) noteRegistryReading(r.usage.accountId, r.usage.buckets, r.usage.readingAt)
    return r
  }

  override async streamAccountUsage(...[input, onResult, opts]: Parameters<AccountsService['streamAccountUsage']>): ReturnType<AccountsService['streamAccountUsage']> {
    return super.streamAccountUsage(input, (view) => {
      noteRegistryReading(view.accountId, view.buckets, view.readingAt)
      onResult(view)
    }, opts)
  }

  override async backgroundUsageRead(accountId: string, freshMs: number): Promise<'ok' | 'skipped' | 'transient' | 'failed'> {
    const outcome = await super.backgroundUsageRead(accountId, freshMs)
    if (outcome === 'ok' || outcome === 'skipped') {
      // What the read kept, as the page would be shown it: no read of its own
      // (readAccountUsage reads afresh only when told to). A pass that read
      // nothing because its latest session's reading was young enough ('skipped')
      // still shows that reading, and a reading the history has counted changes
      // nothing: with the Accounts page closed, an account's use is still kept.
      try {
        const r = await super.readAccountUsage({ accountId })
        if (r.ok) noteRegistryReading(r.usage.accountId, r.usage.buckets, r.usage.readingAt)
      } catch { /* the history misses one reading */ }
    }
    return outcome
  }
}
