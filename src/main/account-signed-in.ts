// src/main/account-signed-in.ts
//
// Signing in to an inactive account makes it active again (#910): the listener
// the web sign-ins tell (account-web/signed-in.ts). Only when the email that
// signed in is the account's own: a sign-in as somebody else, or one whose
// email was not read, changes nothing. An account still marked throwaway with
// its day passed stays active after it (throwawayExpiredOn: the day is applied
// once). A Codex account's own sign-in goes through the accounts service, which
// does the same (provider-accounts.ts signInAgain). Ids only in the log, and a
// failure by its code or name.
import { lowerAsciiLetters } from '../shared/profile-id'
import { listProfiles, makeProfileActive } from './account-profiles'
import type { SignedInOwner, SignInMatch } from './account-web/signed-in'
import { logInfo, logWarn } from './debug-logger'
import { getAccountsService, makeRegistryAccountActive } from './provider-accounts'

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/

/** The account's own email against the one that signed in. */
export function signInMatch(own: string | undefined | null, email: string | null): SignInMatch {
  const a = own?.trim() ?? ''
  const b = email?.trim() ?? ''
  if (!EMAIL_SHAPE.test(a) || !EMAIL_SHAPE.test(b)) return 'unknown'
  return lowerAsciiLetters(a) === lowerAsciiLetters(b) ? 'own' : 'other'
}

/** An error's code, or its name: never its message, which can carry more than an id. */
const failureOf = (err: unknown): string => (err as NodeJS.ErrnoException)?.code ?? (err instanceof Error ? err.name : 'error')

/** A web sign-in finished on this account: active again when it is its own. */
export function webSignInFinished(owner: SignedInOwner, email: string | null): SignInMatch {
  if ('profileId' in owner) {
    const match = signInMatch(listProfiles().find((p) => p.id === owner.profileId)?.accountEmail, email)
    if (match === 'own') {
      try {
        if (makeProfileActive(owner.profileId)) logInfo(`[accounts] ${owner.profileId}: active again, its owner signed in`)
      } catch (err) {
        logWarn(`[accounts] ${owner.profileId} was not made active after a sign-in: ${failureOf(err)}`)
      }
    }
    return match
  }
  const account = getAccountsService()?.snapshot().accounts.find((a) => a.id === owner.accountId)
  // A registry account's label is the email its provider's own sign-in gave.
  const match = signInMatch(account?.providerLabel, email)
  if (match === 'own' && account && account.lifecycle !== 'archived') {
    void makeRegistryAccountActive(owner.accountId).then((ok) => {
      if (ok) logInfo(`[accounts] ${owner.accountId}: active again, its owner signed in`)
    })
  }
  return match
}
