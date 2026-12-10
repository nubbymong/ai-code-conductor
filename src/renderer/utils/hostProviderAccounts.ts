// src/renderer/utils/hostProviderAccounts.ts
//
// 2.1.3-beta.25 plan phase 4 (aicc_planning#482): Codex accounts sign in on a
// machine too, as Claude Code's account profiles have since 2.1.3-beta.20.
// Which provider's accounts are which is the provider's own word (its
// renderer descriptor's `remoteAccounts`), never its name: a provider whose
// accounts sign in on machines as registry accounts (Codex) names a tab's
// account by `providerAccountId`, and lists its accounts from the accounts
// registry; the default provider's are this computer's account profiles,
// named by `profileId`, as before. Main asks its own package the same
// (RemoteAccounts.accountOption).
import type { ProviderId } from '../../shared/types'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import type { AccountsSnapshot } from '../../shared/providers/accounts-view'
import { listRendererProviders, tryGetRendererProvider } from '../providers/core'
import { accountDisplayName } from '../stores/providerAccountsStore'
import type { HostSignInWords } from '../../shared/host-accounts'
import { DEFAULT_HOST_SIGN_IN_WORDS } from './hostAccounts'

/** Fix round 1: how a sentence says a sign-in of provider `p`'s accounts on
 *  a machine: its descriptor's words, else Claude Code's (as main's
 *  RemoteAccounts.cliName and endItThere default). */
export function hostSignInWords(p: ProviderId | undefined): HostSignInWords {
  return (p ? tryGetRendererProvider(p)?.remoteSignInWords : undefined) ?? DEFAULT_HOST_SIGN_IN_WORDS
}

/** One account of a provider as a machine's lists show it: its id (its
 *  folder's name there), its name here, and whether a tab may start on it. */
export interface HostListedAccount {
  id: string
  name: string
  active: boolean
}

/** True when provider `p`'s accounts sign in on machines as registry
 *  accounts (its descriptor's `remoteAccounts`). */
export function signsInByRegistry(p: ProviderId | undefined): boolean {
  return !!p && tryGetRendererProvider(p)?.remoteAccounts === 'registry'
}

/** The providers whose accounts sign in on machines as registry accounts, in
 *  the registry's order. */
export function registryHostProviders(): ProviderId[] {
  return listRendererProviders().filter((d) => d.remoteAccounts === 'registry').map((d) => d.id)
}

/** The account a tab is on, as main binds it on its machine: its
 *  `providerAccountId` for a provider whose accounts are registry accounts,
 *  else its `profileId`. Undefined: the machine's own sign-in. */
export function sessionHostAccountId(s: { provider?: ProviderId; profileId?: string; providerAccountId?: string }): string | undefined {
  return signsInByRegistry(s.provider) ? s.providerAccountId : s.profileId
}

/** Provider `p`'s registry accounts as a machine's lists show them, in the
 *  registry's order: every one not archived that is not this computer's own
 *  sign-in (which no machine signs in), named as the app names it. Main
 *  lists the same (its package's RemoteAccounts.profiles). */
export function registryHostAccounts(snapshot: AccountsSnapshot | null, p: ProviderId): HostListedAccount[] {
  if (!snapshot) return []
  return snapshot.accounts
    .filter((a) => a.providerId === p && a.lifecycle !== 'archived' && !a.external)
    .map((a) => ({ id: a.id, name: accountDisplayName(snapshot, a), active: a.lifecycle === 'active' && a.operationalState !== 'blocked' }))
}

/** How a sentence names one of those accounts by its id; `fallback` for an
 *  id the list does not hold. */
export function registryHostNamer(accounts: readonly HostListedAccount[], fallback: string): (id: string) => string {
  return (id) => accounts.find((a) => a.id === id)?.name ?? fallback
}

/** The account a tab's spawn names for main to bind on its machine: a tab on
 *  another machine (`ssh`) of a provider whose accounts sign in there as
 *  registry accounts (Codex) names its `providerAccountId` (a sign-in tab's
 *  too); anything else names none here. None named: the machine's own
 *  sign-in, and nothing of this computer's sign-in is resolved for it. */
export function remoteSpawnAccount(s: { providerAccountId?: string } | null | undefined, provider: ProviderId | undefined, ssh: boolean): { providerAccountId?: string } {
  return ssh && signsInByRegistry(provider) && s?.providerAccountId ? { providerAccountId: s.providerAccountId } : {}
}

/** 2.1.3-beta.34 (Restart session v2): the version of provider `p`'s CLI a
 *  machine's last Check found (Claude Code's, or Codex's); a tab with no
 *  provider runs Claude Code. */
export function machineCliVersion(m: { claudeVersion?: string; codexVersion?: string }, p: ProviderId | undefined): string | undefined {
  const byProvider: Partial<Record<ProviderId, string | undefined>> = { claude: m.claudeVersion, codex: m.codexVersion }
  return byProvider[p ?? DEFAULT_PROVIDER_ID]
}
