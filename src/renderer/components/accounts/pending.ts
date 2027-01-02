// The accounts being added that the list of accounts does not hold yet: a new
// account's setup, under way or left unfinished, as the Accounts page draws it
// on a card of its own. Read from the snapshot's pending setups; a run in the
// sign-in store adds what was asked (name, colour) and how it stands. Nothing
// here makes such a setup an account: no picker, strip or reviewer reads it.
import type { IdentityColorKey } from '../../../shared/identity-colors'
import type { AccountsSnapshot, PendingSetupView, ProviderId } from '../../../shared/providers'
import { providerView } from '../../stores/providerAccountsStore'
import type { SignInRun } from '../../stores/signInRunStore'
import { cardSigningState, type CardSigningState } from './sign-in/CardSigning'
import { listedAccounts, suggestNaming, type NamedAccount } from './sign-in/naming'

/** What a card says of its setup: the words are PENDING_WORDS in PendingAccountCard.tsx. */
export type PendingState = CardSigningState | 'finish' | 'sign-in'

export interface PendingAccount {
  accountId: string
  providerId: ProviderId
  name: string
  colourKey: IdentityColorKey
  state: PendingState
}

/** A setup the page draws a card for: a new account of an assistant whose
 *  accounts the app manages. Never this computer's own sign-in, a sign in
 *  again's replacement or one being discarded: those stay in Settings. */
export function hasPendingCard(setup: PendingSetupView, snapshot: AccountsSnapshot | null): boolean {
  return !!providerView(snapshot, setup.providerId)?.managedAccounts
    && !setup.external && setup.replacesAccountId === undefined && setup.state !== 'discarding' && !setup.discardRunning
}

function stateOf(setup: PendingSetupView, run: SignInRun | undefined): PendingState {
  const signing = cardSigningState(run, setup.signingIn)
  if (signing) return signing
  if (run?.state === 'named') return 'finish'
  if (run?.state === 'failed') return 'sign-in'
  return setup.state === 'credentials-written' ? 'finish' : 'sign-in'
}

/** The cards, oldest first. A setup no run gave a name is offered the next
 *  default name and the first free colour, one after the other. `accounts`:
 *  what the page lists; without one, what the list holds. */
export function pendingAccounts(snapshot: AccountsSnapshot | null, runs: readonly SignInRun[], accounts: readonly NamedAccount[] = listedAccounts(snapshot)): PendingAccount[] {
  const setups = (snapshot?.pendingSetups ?? []).filter((s) => hasPendingCard(s, snapshot)).sort((a, b) => a.createdAt - b.createdAt)
  const out: PendingAccount[] = []
  for (const setup of setups) {
    const run = runs.find((r) => r.accountId === setup.accountId)
    const providerName = providerView(snapshot, setup.providerId)?.displayName ?? setup.providerId
    const suggested = suggestNaming(setup.providerId, providerName, [...accounts, ...out])
    out.push({
      accountId: setup.accountId,
      providerId: setup.providerId,
      name: run?.choice?.name || suggested.name,
      colourKey: (run?.choice?.colourKey as IdentityColorKey | undefined) ?? suggested.colourKey,
      state: stateOf(setup, run),
    })
  }
  return out
}
