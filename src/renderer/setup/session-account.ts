// Which account of an assistant the setup names, and starts its first session on (2.1.3-beta.45): the provider's
// default when it is signed in, else another that is. Only an account a launch takes without a question: active, on the
// app's own list, confirmed and not blocked. One rule for the row and for the config the first session is.
import type { AccountsSnapshot, AccountView, ProviderId } from '../../shared/providers'
import { selectProviderAccounts } from '../stores/providerAccountsStore'

export function signedInAccount(snapshot: AccountsSnapshot | null, providerId: ProviderId): AccountView | undefined {
  const yes = selectProviderAccounts(snapshot, providerId).filter((a) => a.lifecycle === 'active' && !a.external && !a.unverified && a.operationalState !== 'blocked' && a.lastKnownAuthState === 'signed-in')
  return yes.find((a) => a.isProviderDefault) ?? yes[0]
}
