// A sign-in tab on this computer (nubbymong/aicc_planning#458).
//
// Adding a Claude account, or signing one in again (useAddAccount,
// useReauthAccount), opens a shell-only tab under that account, and the
// renderer marks its spawn with `localAccountSignIn`. Main then starts the
// installed Claude Code in it (pty-manager, buildClaudeSignInLine), so the
// user only types /login.
//
// Two places in main act on that mark and must agree on it: pty:spawn, which
// treats the tab as a Claude launch (the provider-off rule, the Claude Code
// lookup hold, no command secrets), and pty-manager, which starts Claude Code
// in it. Both ask this one rule.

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

/** Whether a spawn is a sign-in tab on this computer: shell-only, marked by
 *  the renderer, not SSH (a sign-in on another machine goes through the
 *  session helper), never elevated, and of the Claude provider (a spawn that
 *  names none is Claude's). */
export function isLocalSignInSpawn(options: LocalSignInSpawnFields | null | undefined): boolean {
  if (!options) return false
  return options.shellOnly === true
    && options.localAccountSignIn === true
    && !options.ssh
    && (options.elevated ?? options.terminalOptions?.elevated) !== true
    && (options.provider ?? 'claude') === 'claude'
}

/** What a sign-in tab says when it names no account, so Claude Code is not
 *  started; and what pty-manager's backstop says if a sign-in tab ever
 *  reaches the shell with no account home. A Claude Code started then would
 *  run on this computer's own Claude sign-in, and a /login in it would
 *  replace that sign-in. A sign-in tab that names an account not set up here
 *  (its folder is gone, or the id is not an account's) says what a Claude
 *  tab says instead (pty-manager REMOVED_ACCOUNT_REFUSAL). */
export const SIGN_IN_NO_ACCOUNT_REFUSAL = 'This sign-in tab has no Claude account set up here to sign in to, so Claude Code was not started. Add the account again in Settings, Accounts.'
