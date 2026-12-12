// src/renderer/utils/configAccount.ts
//
// 2.1.3-beta.37 (crash recovery, phase 2): which account a saved config last
// ran on, read from main's config accounts record (config-accounts.json; the
// renderer's copy is stores/configAccountsStore.ts), and only while that
// account can start a session there now. A fresh start of the config takes it
// before the config's own account (hooks/useLaunchConfig.ts
// buildLaunchSession); the Start picker reads the same function.
//
// Pure: everything it reads comes in through its context.
import type { ConfigAccountEntry } from '../../shared/account-types'
import { isAccountActive, type AccountProfile } from '../../shared/account-types'
import type { AccountsSnapshot } from '../../shared/providers/accounts-view'
import { DEFAULT_PROVIDER_ID, type ProviderId } from '../../shared/providers/ids'
import type { SshConfig } from '../../shared/types'
import { sessionMachine, type HostMachineRef } from './hostAccounts'

/** What a config is read for: its id, provider, place and whether it is a
 *  terminal only config. */
export interface ConfigForAccount {
  id: string
  provider?: ProviderId
  sessionType?: 'local' | 'ssh'
  shellOnly?: boolean
  sshConfig?: Pick<SshConfig, 'host' | 'port' | 'username'>
}

/** Everything the record is read against. */
export interface ConfigAccountContext {
  /** Main's record. */
  entries: readonly ConfigAccountEntry[]
  /** The added machines (stores/hostAccountsStore.ts machines). */
  machines: readonly HostMachineRef[]
  /** This computer's account profiles (stores/accountProfilesStore.ts). */
  profiles: readonly Pick<AccountProfile, 'id' | 'active' | 'isPrimary'>[]
  /** The registry's accounts; null until the list has arrived. */
  snapshot: AccountsSnapshot | null
  /** The provider whose accounts are the app's own profiles; every other
   *  provider's are registry accounts. The default provider's, unless said. */
  profileProvider?: ProviderId
  /** Whether a fresh start of a config of `providerId` on an added machine
   *  goes through the session helper now (the switch on, or a provider that
   *  runs on other machines through the helper only). A machine's record is
   *  read only then: on the usual SSH path the machine's own sign-in runs the
   *  tab. Absent: it does. */
  viaHelper?: (providerId: ProviderId) => boolean
}

/** Where a config starts: This computer (`{ machineId: undefined }`), the
 *  added machine its SSH target is (`{ machineId: did }`), or null when it
 *  runs on another computer that is not an added machine (no record then). */
export function configMachineId(config: Pick<ConfigForAccount, 'sessionType' | 'sshConfig'>, machines: ConfigAccountContext['machines']): { machineId?: string } | null {
  if (config.sessionType !== 'ssh') return {}
  if (!config.sshConfig) return null
  const m = sessionMachine({ sshConfig: config.sshConfig }, machines)
  return m ? { machineId: m.did } : null
}

/**
 * The account the record names for `config` at the place it starts, while
 * that account can start a session there now; undefined otherwise (the start
 * then takes the config's own account, else the primary or the provider
 * default, as before). A profile counts while it exists and is active; a
 * registry account while it is active and not blocked (on a machine: one the
 * machine's lists offer). While the registry's list has not arrived, its
 * account is returned as it is: main still checks it at the launch. On a
 * machine, only while a start there goes through the session helper
 * (`viaHelper`): the usual SSH path runs on the machine's own sign-in.
 */
export function lastAccountFor(config: ConfigForAccount, ctx: ConfigAccountContext): string | undefined {
  return recordedAccount(config, ctx)?.accountId
}

/** The same account as the start names it: a profile provider's as its
 *  `profileId`, any other provider's as its `providerAccountId`; none, {}. */
export function lastAccountFields(config: ConfigForAccount, ctx: ConfigAccountContext): { profileId?: string; providerAccountId?: string } {
  const r = recordedAccount(config, ctx)
  if (!r) return {}
  return r.profile ? { profileId: r.accountId } : { providerAccountId: r.accountId }
}

function recordedAccount(config: ConfigForAccount, ctx: ConfigAccountContext): { accountId: string; profile: boolean } | undefined {
  if (!config?.id || config.shellOnly === true) return undefined
  const place = configMachineId(config, ctx.machines)
  if (!place) return undefined
  const providerId = config.provider ?? DEFAULT_PROVIDER_ID
  if (place.machineId !== undefined && ctx.viaHelper && !ctx.viaHelper(providerId)) return undefined
  const entry = ctx.entries.find((e) => e.configId === config.id && e.providerId === providerId && e.machineId === place.machineId)
  if (!entry) return undefined
  const profileProvider = ctx.profileProvider ?? DEFAULT_PROVIDER_ID
  if (providerId === profileProvider) {
    const p = ctx.profiles.find((x) => x.id === entry.accountId)
    return p && isAccountActive(p) ? { accountId: entry.accountId, profile: true } : undefined
  }
  const named = { accountId: entry.accountId, profile: false }
  if (!ctx.snapshot) return named
  const a = ctx.snapshot.accounts.find((x) => x.id === entry.accountId && x.providerId === providerId)
  if (!a || a.lifecycle !== 'active' || a.operationalState === 'blocked') return undefined
  // On a machine: never this computer's own sign-in, which no machine signs
  // in (the rule of utils/hostProviderAccounts.ts registryHostAccounts).
  return place.machineId !== undefined && a.external ? undefined : named
}
