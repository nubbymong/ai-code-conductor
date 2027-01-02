/**
 * signed-in.ts: a decoupling seam, as partition-revocation.ts is.
 *
 * When a web sign-in (claude.ai, chatgpt.com) finishes, in its own window or
 * in a session's browser pane, the account it was made on may have to become
 * active again (#910). The accounts are kept by modules with a wide graph
 * (account-profiles.ts, provider-accounts.ts), which the sign-in surfaces do
 * not import: they say it here, and the one listener is set at start
 * (index.ts, account-signed-in.ts).
 *
 * No default export (project convention).
 */

/** The account a sign-in was made on: one of the app's own profiles, or an
 *  account of the registry. */
export type SignedInOwner = { profileId: string } | { accountId: string }

/** Whose sign-in it was, by its email against the account's own: this
 *  account's, another's, or not known (either email is missing). */
export type SignInMatch = 'own' | 'other' | 'unknown'

type Listener = (owner: SignedInOwner, email: string | null) => SignInMatch

let listener: Listener | null = null

/** Set the one listener (index.ts); null: none (a test's end). */
export function onWebSignedIn(fn: Listener | null): void {
  listener = fn
}

/** A web sign-in finished and its record is written. Never throws. */
export function noteWebSignedIn(owner: SignedInOwner, email: string | null): SignInMatch {
  try {
    return listener?.(owner, email) ?? 'unknown'
  } catch {
    return 'unknown'
  }
}
