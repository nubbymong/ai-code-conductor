// The name and colour a new account is offered, wherever one is named (the Add
// account form, a sign in again for a different account, the step after a
// sign-in, the card of an account being added): the next default name of its
// assistant, and the first colour nothing it is shown has. One function, so one
// page never says two things about who has a colour.
import { defaultAccountName } from '../../../../shared/account-types'
import type { IdentityColorKey } from '../../../../shared/identity-colors'
import type { AccountsSnapshot, ProviderId } from '../../../../shared/providers'
import { accountDisplayName } from '../../../stores/providerAccountsStore'
import { firstUnusedColour } from '../dashboard'

/** An account, or one being added, as naming counts it (a page's line is one). */
export interface NamedAccount {
  providerId: ProviderId
  name: string
  /** None: it holds no colour, and still counts. */
  colourKey?: string
}

export interface NamingSuggestion {
  name: string
  colourKey: IdentityColorKey
  /** Who uses each colour already. */
  usedBy: Map<string, string[]>
}

/** The accounts of the list, for a place with no page to ask (the sign-in
 *  window): every one not archived, with or without a name of its own. */
export function listedAccounts(snapshot: AccountsSnapshot | null): NamedAccount[] {
  return (snapshot?.accounts ?? []).filter((a) => a.lifecycle !== 'archived').map((a) => ({
    providerId: a.providerId,
    name: accountDisplayName(snapshot, a),
    colourKey: snapshot?.identities.find((i) => i.id === a.identityId)?.colourKey,
  }))
}

/** What a new account of `providerId` is offered, stepping past `known`. */
export function suggestNaming(providerId: ProviderId | undefined, providerName: string, known: readonly NamedAccount[]): NamingSuggestion {
  const names: string[] = []
  const usedBy = new Map<string, string[]>()
  for (const k of known) {
    if (k.providerId === providerId) names.push(k.name)
    if (k.colourKey) usedBy.set(k.colourKey, [...(usedBy.get(k.colourKey) ?? []), k.name])
  }
  return { name: defaultAccountName(providerName, names), colourKey: firstUnusedColour(new Set(usedBy.keys())), usedBy }
}
