// WP1 provider core (main): the provider registry.
//
// Two views over one registration: the session-provider registry the runtime
// already uses (`getProvider('claude')` from pty-manager, `providerMembers` from boot), and the
// package registry WP1 adds (capabilities, ambient/owned variables, setup/
// auth/realm operations). Only the composition root (`../compose.ts`)
// registers packages; this module imports no concrete provider.
import type {
  ProviderId, RealmEnvPatch, ManagedLaunchPreflightInput, ManagedLaunchPreflight,
} from '../../../shared/providers'
import {
  PROVIDER_IDS, isProviderId, isCapabilityPlatform, resolveCapability, missingCapabilityKeys, applyRealmEnvPatch,
  CAPABILITY_KEYS, CAPABILITY_OPERATION, isNeverOwnedLaunchVariable, isRealmKindOf,
} from '../../../shared/providers'
import type { CapabilityKey, CapabilityPlatform, CapabilityResolution, ScopedCapabilityKey } from '../../../shared/providers'
import type { SessionProvider } from '../types'
import type { ProviderPackage, ProviderSettingsPart } from './package'

const sessions = new Map<ProviderId, SessionProvider>()
const packages = new Map<ProviderId, ProviderPackage>()

/** Session-provider registration (pre-WP1 API). No production module calls it
 *  any more -- both providers register through their package, and R3 forbids a
 *  reference to it outside the registry and the composition roots -- so in
 *  practice it is the shape tests register a fake through. Kept because the
 *  refusal below is the invariant that matters: once a package owns an id, the
 *  package and its runtime surface can never be made to disagree. */
export function registerProvider(provider: SessionProvider): void {
  if (!isProviderId(provider.id)) throw new Error(`registerProvider: unknown provider id "${String(provider.id)}"`)
  if (packages.has(provider.id)) throw new Error(`registerProvider(${provider.id}): a provider package owns this id; register through the package`)
  sessions.set(provider.id, provider)
}

export function getProvider(id: ProviderId): SessionProvider {
  const p = sessions.get(id)
  if (!p) throw new Error(`SessionProvider "${id}" not registered`)
  return p
}

export function tryGetProvider(id: ProviderId): SessionProvider | null {
  return sessions.get(id) ?? null
}

/** A member a session provider may leave out that is a function. */
export type OptionalProviderMethod = {
  [K in keyof SessionProvider]-?: undefined extends SessionProvider[K]
    ? (NonNullable<SessionProvider[K]> extends (...args: never[]) => unknown ? K : never)
    : never
}[keyof SessionProvider]

/** One registered provider's member, called on that provider. */
export interface ProviderMemberCall<K extends OptionalProviderMethod> {
  readonly id: ProviderId
  readonly member: K
  readonly call: NonNullable<SessionProvider[K]>
}

/** For each registered provider in the registry's order (PROVIDER_IDS), each
 *  of `members` it offers, in the order given, bound to that provider. A
 *  provider that leaves a member out has no entry for it. A caller that loops
 *  over the answer reaches every provider that offers the member, and names
 *  none (the start's script deploys and its sweep, src/main/index.ts). */
export function providerMembers<K extends OptionalProviderMethod>(members: readonly K[]): Array<ProviderMemberCall<K>> {
  const out: Array<ProviderMemberCall<K>> = []
  for (const id of PROVIDER_IDS) {
    const provider = sessions.get(id)
    if (!provider) continue
    for (const member of members) {
      const fn: unknown = provider[member]
      if (typeof fn === 'function') out.push({ id, member, call: fn.bind(provider) as NonNullable<SessionProvider[K]> })
    }
  }
  return out
}

/** A file or folder name of one part, never `.` or `..`: what a settings part names is joined onto a home. */
const PLAIN_PART_NAME = /^(?!\.\.?$)[A-Za-z0-9._-]{1,128}$/

/** A package's saved-prices file name: a plain lower-case .json name, no
 *  separator and no leading dot. Tokenomics joins it onto the app's config
 *  folder to read and to write the day's copy, so a name that is not plain
 *  could write outside that folder. */
const SAVED_PRICES_NAME = /^[a-z0-9][a-z0-9._-]{0,63}\.json$/

/** Why a package is not registrable, or null. Exported so the conformance
 *  suite can assert the same rule the composition root relies on. Accepts
 *  `unknown` because it is the shape check: a malformed package must come
 *  back as a message, never as a TypeError from the check itself. */
export function packageRegistrationProblem(pkg: ProviderPackage): string | null {
  if (!pkg || typeof pkg !== 'object') return `package must be an object, got ${pkg === null ? 'null' : typeof pkg}`
  if (!isProviderId(pkg.id)) return `unknown provider id "${String(pkg.id)}"`
  if (!pkg.session || pkg.session.id !== pkg.id) return `session provider id "${String(pkg.session?.id)}" does not match`
  // A sign-in tab types the line its own package gives.
  if (pkg.session.localSignInTab === true && typeof pkg.session.signInTabLine !== 'function') return 'session.signInTabLine() must be a function when localSignInTab is declared'
  const missing = missingCapabilityKeys(pkg.capabilities)
  if (missing.length) return `capability declaration incomplete or invalid: ${missing.join(', ')}`
  for (const list of ['ambientAuthVariables', 'ownedLaunchVariables'] as const) {
    if (!Array.isArray(pkg[list]) || pkg[list].some((v) => typeof v !== 'string' || !v)) return `${list} must be declared`
    // A package may not own a variable that decides what the child process
    // executes -- owning PATH would make "no PATH hijack" a comment rather
    // than a rule, and the launch path, not the realm patch, composes PATH.
    const denied = pkg[list].find((v) => isNeverOwnedLaunchVariable(v))
    if (denied) return `${list} may not contain ${denied}: it decides what the child process executes, not which realm it uses`
  }
  const ml = pkg.managedLaunch
  if (ml !== undefined) {
    if (typeof ml !== 'object' || ml === null) return 'managedLaunch must be an object when present'
    if (typeof ml.minimumCliVersion !== 'string' || !ml.minimumCliVersion) return 'managedLaunch.minimumCliVersion must be declared'
    for (const fn of ['preflight', 'authoritySettingsKeys'] as const) {
      if (typeof ml[fn] !== 'function') return `managedLaunch.${fn}() must be a function`
    }
  }
  const st = pkg.settings
  if (st !== undefined) {
    if (typeof st !== 'object' || st === null) return 'settings must be an object when present'
    if (typeof st.file !== 'string' || !PLAIN_PART_NAME.test(st.file)) return 'settings.file must be a plain file name'
    if (st.accountFolder !== '' && (typeof st.accountFolder !== 'string' || !PLAIN_PART_NAME.test(st.accountFolder))) return 'settings.accountFolder must be empty or a plain folder name'
    if (typeof st.whole !== 'boolean') return 'settings.whole must be true or false'
    const ins: unknown = st.instructions
    if (ins !== undefined && ins !== null) {
      const { file, readFirst } = (typeof ins === 'object' ? ins : {}) as { file?: unknown; readFirst?: unknown }
      if (typeof file !== 'string' || !PLAIN_PART_NAME.test(file)) return 'settings.instructions must be null or name a plain file'
      if (readFirst !== undefined && (!Array.isArray(readFirst) || !readFirst.every((n) => typeof n === 'string' && PLAIN_PART_NAME.test(n)))) return 'settings.instructions.readFirst must be plain file names'
    }
    if (typeof st.compose !== 'function') return 'settings.compose() must be a function'
  }
  const rf = pkg.realmFolders
  if (rf !== undefined) {
    if (typeof rf !== 'object' || rf === null) return 'realmFolders must be an object when present'
    for (const fn of ['prepare', 'remove'] as const) {
      if (typeof rf[fn] !== 'function') return `realmFolders.${fn}() must be a function`
    }
  }
  const ah = pkg.accountHome
  if (ah !== undefined) {
    if (typeof ah !== 'object' || ah === null) return 'accountHome must be an object when present'
    for (const fn of ['keeps', 'startEnv'] as const) {
      if (typeof ah[fn] !== 'function') return `accountHome.${fn}() must be a function`
    }
  }
  // Who manages the accounts is stated in words, and the words fit the members.
  const who: unknown = pkg.accountsManagedBy
  if (who !== undefined && who !== 'registry' && who !== 'package') return "accountsManagedBy must be 'registry' or 'package' when present"
  if (rf !== undefined && who !== 'registry') return "a package with realmFolders must state accountsManagedBy 'registry'"
  if (ah !== undefined && who !== 'package') return "a package with accountHome must state accountsManagedBy 'package'"
  if (who === 'package' && ah === undefined) return "accountsManagedBy 'package' needs accountHome"
  const pricing = pkg.pricing
  if (pricing !== undefined) {
    if (typeof pricing !== 'object' || pricing === null) return 'pricing must be an object when present'
    if (typeof pricing.savedAs !== 'string' || !SAVED_PRICES_NAME.test(pricing.savedAs)) return 'pricing.savedAs must be a plain lower-case .json file name'
  }
  const usage = pkg.usage
  if (usage !== undefined) {
    if (typeof usage !== 'object' || usage === null) return 'usage must be an object when present'
    for (const fn of ['live', 'lastSeen'] as const) {
      if (typeof usage[fn] !== 'function') return `usage.${fn}() must be a function`
    }
    if (usage.lastSeenHeld !== undefined && usage.lastSeenHeld !== true) return 'usage.lastSeenHeld must be true when present'
  }
  const ext = pkg.externalDefaultRealm
  if (ext !== undefined) {
    if (typeof ext !== 'object' || ext === null) return 'externalDefaultRealm must be an object when present'
    if (!isRealmKindOf(ext.kind, pkg.id)) return `externalDefaultRealm.kind is not a realm kind of ${pkg.id}`
    if (typeof ext.identityLabel !== 'string' || !ext.identityLabel.trim()) return 'externalDefaultRealm.identityLabel must be declared'
    if (ext.displayHome !== undefined && typeof ext.displayHome !== 'function') return 'externalDefaultRealm.displayHome must be a function when present'
    // Adopting a shared home needs the operations that check it first.
    if (!pkg.setup || !pkg.auth) return 'externalDefaultRealm needs the setup and auth operations'
  }
  const en = pkg.enablement
  if (en !== undefined) {
    if (typeof en !== 'object' || en === null) return 'enablement must be an object when present'
    if (typeof en.settingsKey !== 'string' || !/^[a-z][A-Za-z0-9]{0,40}Enabled$/.test(en.settingsKey)) return 'enablement.settingsKey must name a boolean ...Enabled setting'
    if (en.absent !== 'on' && en.absent !== 'undecided') return 'enablement.absent must be on or undecided'
    if (en.answeredKey !== undefined && (typeof en.answeredKey !== 'string' || !/^[a-z][A-Za-z0-9]{0,40}Answered$/.test(en.answeredKey))) return 'enablement.answeredKey must name a boolean ...Answered setting'
  }
  for (const key of CAPABILITY_KEYS) {
    const d = pkg.capabilities[key]
    // Platform overrides are declarations too: a key that is `unknown` by
    // default and `supported` on win32 resolves enabled on win32, so it must
    // be backed exactly as an unconditional `supported` would be.
    const claimed = [d.state, ...Object.values(d.platformOverrides ?? {})].find((s) => s === 'supported' || s === 'experimental')
    if (!claimed) continue
    const backing = CAPABILITY_OPERATION[key]
    if (!backing) return `${key} is ${claimed} but nothing on the package backs it (declare it unknown until an operation exists)`
    if ('operations' in backing) {
      if (!pkg[backing.operations]) return `${key} is ${claimed} but the package exposes no ${backing.operations} operations (declare it unknown until wired)`
    } else if (typeof sessionMember(pkg.session, backing.sessionMethod) !== 'function') {
      return `${key} is ${claimed} but the session provider has no ${backing.sessionMethod}() (declare it unknown until wired)`
    }
  }
  return null
}

/** The session provider's member a backing names, by a dotted name
 *  (2.1.3-beta.25: `remoteLaunch.launch`); undefined when a step is missing. */
function sessionMember(session: unknown, name: string): unknown {
  let at: unknown = session
  for (const step of name.split('.')) at = at !== null && typeof at === 'object' ? (at as Record<string, unknown>)[step] : undefined
  return at
}

/** Package registration (WP1). Registers the package's session provider too.
 *  Fails closed on an incomplete declaration, an unbacked capability or a
 *  duplicate id. */
export function registerProviderPackage(pkg: ProviderPackage): void {
  const problem = packageRegistrationProblem(pkg)
  if (problem) throw new Error(`registerProviderPackage(${String(pkg?.id)}): ${problem}`)
  if (packages.has(pkg.id)) throw new Error(`registerProviderPackage(${pkg.id}): already registered`)
  // Two packages saving their prices in one file would overwrite each other's copy.
  const savedAs = pkg.pricing?.savedAs
  if (savedAs !== undefined) {
    for (const [id, other] of packages) {
      if (other.pricing?.savedAs === savedAs) throw new Error(`registerProviderPackage(${pkg.id}): pricing.savedAs "${savedAs}" is already ${id}'s`)
    }
  }
  packages.set(pkg.id, pkg)
  sessions.set(pkg.id, pkg.session)
}

export function getProviderPackage(id: ProviderId): ProviderPackage {
  const p = packages.get(id)
  if (!p) throw new Error(`ProviderPackage "${id}" not registered`)
  return p
}

export function tryGetProviderPackage(id: ProviderId): ProviderPackage | null {
  return packages.get(id) ?? null
}

export function listProviderPackages(): readonly ProviderPackage[] {
  return PROVIDER_IDS.map((id) => packages.get(id)).filter((p): p is ProviderPackage => !!p)
}

/** The names of the files any registered provider's program leaves in a home folder (ProviderPackage.homeLeftovers). */
export function homeLeftoverNames(): readonly RegExp[] {
  return listProviderPackages().flatMap((p) => p.homeLeftovers ?? [])
}

/** Resolve a capability for a registered provider on the current platform.
 *  `experimentalEnabled` is the owner-approved, provider-scoped list; absent
 *  means none. An unregistered provider or an unknown platform resolves
 *  disabled, never throws: a feature asking gets "no". */
export function providerCapability(
  id: ProviderId,
  key: CapabilityKey,
  opts: { platform?: CapabilityPlatform; experimentalEnabled?: readonly ScopedCapabilityKey[] } = {},
): CapabilityResolution {
  const platform = opts.platform ?? process.platform
  return resolveCapability(packages.get(id)?.capabilities, key, {
    providerId: id,
    platform: (isCapabilityPlatform(platform) ? platform : 'unknown') as CapabilityPlatform,
    experimentalEnabled: opts.experimentalEnabled,
  })
}

/** The launch-path API for the realm environment (D3): the policy comes from
 *  the registered package, never from the caller, so a launch cannot opt out
 *  of the ambient-variable removal. */
export function realmEnvForProvider(id: ProviderId, base: Readonly<Record<string, string | undefined>>, patch: RealmEnvPatch): Record<string, string> {
  const pkg = getProviderPackage(id)
  return applyRealmEnvPatch(base, patch, {
    ambientAuthVariables: pkg.ambientAuthVariables,
    ownedVariables: pkg.ownedLaunchVariables,
  })
}

/** The ambient authority variables a provider declares. A READ, for a launch
 *  path that needs to REPORT what the removal pass took out -- the removal
 *  itself happens inside `realmEnvForProvider` and nowhere else. Returns a
 *  copy. */
export function ambientAuthVariablesForProvider(id: ProviderId): readonly string[] {
  return [...getProviderPackage(id).ambientAuthVariables]
}

/** A provider's settings part (ADR-068), or undefined when it declares none or is not registered. A caller with none
 *  writes nothing into an account: passing the user's file through unread would be the hole the part closes. */
export function settingsPartFor(id: ProviderId): ProviderSettingsPart | undefined {
  return tryGetProviderPackage(id)?.settings
}

/** The authority-bearing keys a settings payload contains, for a file the app
 *  does not own.
 *
 *  NULL when there is nobody to ask -- the provider is not registered, or
 *  declares no managed-launch hardening. That is deliberately distinct from an
 *  empty list: an unregistered provider is a boot-order fault, and reporting it as
 *  "this project carries no authority settings" would be an answer the data
 *  does not support (adversarial re-attack, MINOR). */
export function authoritySettingsKeysFor(id: ProviderId, raw: string): readonly string[] | null {
  const ml = tryGetProviderPackage(id)?.managedLaunch
  return ml ? ml.authoritySettingsKeys(raw) : null
}

/** Run a provider's managed-launch preflight. An unregistered provider, or one
 *  with no hardening to offer, cannot be reported on -- the caller gets null
 *  and must not read that as a pass. */
export function managedLaunchPreflightFor(id: ProviderId, input: ManagedLaunchPreflightInput): ManagedLaunchPreflight | null {
  const ml = tryGetProviderPackage(id)?.managedLaunch
  return ml ? ml.preflight(input) : null
}

/** The oldest CLI version this provider's host controls have been proven on,
 *  or null when it declares no floor. */
export function minimumManagedCliVersionFor(id: ProviderId): string | null {
  return tryGetProviderPackage(id)?.managedLaunch?.minimumCliVersion ?? null
}

/** Test-only: clear both views. */
export function _resetProviderRegistryForTest(): void {
  sessions.clear()
  packages.clear()
}
