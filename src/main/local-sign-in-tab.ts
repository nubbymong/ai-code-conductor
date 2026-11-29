// A sign-in tab on this computer (nubbymong/aicc_planning#458).
//
// Adding a Claude account, or signing one in again (useAddAccount,
// useReauthAccount), opens a shell-only tab under that account, and the
// renderer marks its spawn with `localAccountSignIn`. Main then starts the
// installed Claude Code in it (pty-manager, buildClaudeSignInLine), so the
// user only signs in there: when Claude Code asks (a new account's first
// start), or by typing /login. A sign-in that is still valid renews by itself.
//
// Two places in main act on that mark and must agree on it: pty:spawn, which
// treats the tab as a launch of the provider it starts (the provider-off
// rule, the Claude Code lookup hold, no command secrets), and pty-manager,
// which starts that provider's CLI in it. Both ask this one rule.
//
// Which provider's tab it can be is asked of the provider registry, not
// written here: a provider's package says its accounts sign in in such a tab
// (SessionProvider.localSignInTab), and Claude Code's alone says so.
import { tryGetProvider } from './providers'
import { DEFAULT_PROVIDER_ID, isProviderId, type ProviderId } from '../shared/providers/ids'

/** The spawn option fields that decide it. pty:spawn's options and
 *  pty-manager's both carry these. */
export interface LocalSignInSpawnFields {
  shellOnly?: boolean
  localAccountSignIn?: true
  ssh?: unknown
  elevated?: boolean
  terminalOptions?: { elevated?: boolean }
  provider?: string
}

/**
 * The provider a spawn's sign-in tab on this computer starts, or null when
 * the spawn is no such tab. A sign-in tab is shell-only, marked by the
 * renderer, not SSH (a sign-in on another machine goes through the session
 * helper), never elevated, and of a provider whose package says its accounts
 * sign in in such a tab (SessionProvider.localSignInTab). A spawn that names
 * no provider is the default provider's (DEFAULT_PROVIDER_ID). The registry
 * is asked last, so an unmarked spawn never reaches it.
 */
export function localSignInProvider(options: LocalSignInSpawnFields | null | undefined): ProviderId | null {
  if (!options) return null
  if (options.shellOnly !== true || options.localAccountSignIn !== true || options.ssh) return null
  if ((options.elevated ?? options.terminalOptions?.elevated) === true) return null
  const id = options.provider ?? DEFAULT_PROVIDER_ID
  if (!isProviderId(id)) return null
  return tryGetProvider(id)?.localSignInTab === true ? id : null
}

/** What a sign-in tab says when it names no account, so Claude Code is not
 *  started; and what pty-manager's backstop says if a sign-in tab ever
 *  reaches the shell with no account home. A Claude Code started then would
 *  run on this computer's own Claude sign-in, and a /login in it would
 *  replace that sign-in. A sign-in tab that names an account not set up here
 *  says SIGN_IN_REMOVED_ACCOUNT_REFUSAL instead. */
export const SIGN_IN_NO_ACCOUNT_REFUSAL = 'This sign-in tab has no Claude account set up here to sign in to, so Claude Code was not started. Add the account again in Settings, Accounts.'

/** What a sign-in tab says when the account it names is not set up here (its
 *  folder is gone, as when the account was removed while the tab was open and
 *  the tab is restarted, or the id is not an account's), so Claude Code is not
 *  started. A Claude tab is told to choose another account
 *  (pty-manager REMOVED_ACCOUNT_REFUSAL); a sign-in tab cannot be, since it was
 *  opened to sign one account in, so it says how to get that account back. */
export const SIGN_IN_REMOVED_ACCOUNT_REFUSAL = 'This sign-in tab\'s Claude account is no longer set up here, so Claude Code was not started. Add the account again in Settings, Accounts.'
