// Which account of an assistant the setup names, and starts its first session on (2.1.3-beta.45): the provider's
// default when it is signed in, else another that is. Only an account a launch takes without a question: active, on the
// app's own list, confirmed and not blocked. One rule for the row and for the config the first session is. And what a
// sign-in made in the setup said, held only until the list says otherwise.
import type { AccountsSnapshot, AccountView, KnownAuthState, ProviderId } from '../../shared/providers'
import type { SignedInAs } from '../../shared/first-setup'
import { selectProviderAccounts } from '../stores/providerAccountsStore'

export function signedInAccount(snapshot: AccountsSnapshot | null, providerId: ProviderId): AccountView | undefined {
  const yes = selectProviderAccounts(snapshot, providerId).filter((a) => a.lifecycle === 'active' && !a.external && !a.unverified && a.operationalState !== 'blocked' && a.lastKnownAuthState === 'signed-in')
  return yes.find((a) => a.isProviderDefault) ?? yes[0]
}

/** A sign-in the setup saw end signed in: who, which account of the list it was, and what the list said then. */
export interface SignedInHere {
  who: SignedInAs
  accountId?: string
  state?: KnownAuthState
  /** The revision of the list read after the sign-in ended: only a later one can take it back. */
  revision: number
}

/** The account of the list that a sign-in signed in: the one with the name it gave, else the default, else the only one. */
export function accountSignedIn(snapshot: AccountsSnapshot | null, providerId: ProviderId, who: SignedInAs): AccountView | undefined {
  const mine = selectProviderAccounts(snapshot, providerId).filter((a) => a.lifecycle === 'active' && !a.external && !a.unverified)
  const named = who.checked ? mine.filter((a) => a.providerLabel?.trim() === who.name) : []
  return named.find((a) => a.isProviderDefault) ?? named[0] ?? mine.find((a) => a.isProviderDefault) ?? (mine.length === 1 ? mine[0] : undefined)
}

/** Whether a list read since the sign-in says its account is no longer signed in: gone, not active, blocked, or signed
 *  out where it did not say so then. */
export function takenBack(snapshot: AccountsSnapshot | null, said: SignedInHere): boolean {
  if (!snapshot || !said.accountId || snapshot.revision <= said.revision) return false
  const a = snapshot.accounts.find((x) => x.id === said.accountId)
  if (!a || a.lifecycle !== 'active' || a.operationalState === 'blocked') return true
  return a.lastKnownAuthState !== said.state && (a.lastKnownAuthState === 'signed-out' || a.lastKnownAuthState === 'expired')
}
