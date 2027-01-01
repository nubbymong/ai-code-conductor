// A sign-in tab on this computer.
//
// Adding a Claude account, or signing one in again (useAddAccount,
// useReauthAccount), opens a shell-only tab under that account, and the
// renderer marks its spawn with `localAccountSignIn`. Main then starts the
// installed Claude Code in it (pty-manager, the line localSignInLine builds),
// as a Claude tab starts it, so the user only signs in there: when Claude
// Code asks (a new account's first start), or by typing /login. A sign-in
// that is still valid renews by itself. The app starts it instead of leaving
// the user to type `claude`, which Windows PowerShell can read as npm's
// claude.ps1 and refuse.
//
// Two places in main act on that mark and must agree on it: pty:spawn, which
// treats the tab as a launch of the provider it starts (the provider-off
// rule, the Claude Code lookup hold, no command secrets), and pty-manager,
// which starts that provider's CLI in it. Both ask this one rule.
//
// Which provider's tab it can be is asked of the provider registry, not
// written here: a provider's package says its accounts sign in in such a tab
// (SessionProvider.localSignInTab), and Claude Code's alone says so.
//
// Like a Claude tab, a sign-in tab runs only on the account it names and
// that is set up here, never on this computer's own Claude sign-in:
// the tab's account checks (start-preparation.ts) ask signInTabAccountRefusal,
// and the line is built only under the account's own home (localSignInLine).
// And, like a Claude tab, never on an account that is inactive (Make inactive
// in Settings, Accounts): they ask assertSignInTabAccountActive.
import { ambientAuthVariablesForProvider, getProvider, tryGetProvider } from './providers'
import { LEFT_OUT_ENV, leftOutValue } from './terminal-launch-line'
import { DEFAULT_PROVIDER_ID, isProviderId, type ProviderId } from '../shared/providers/ids'
import { inactiveAccountWords } from './account-profiles'
import type { AccountProfile } from '../shared/account-types'
import { logWarn } from './debug-logger'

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
 *  started; and what localSignInLine (below), the backstop pty-manager asks
 *  before the shell starts, says if a sign-in tab ever reaches the shell with
 *  no account home. A Claude Code started then would
 *  run on this computer's own Claude sign-in, and a /login in it would
 *  replace that sign-in. A sign-in tab that names an account not set up here
 *  says SIGN_IN_REMOVED_ACCOUNT_REFUSAL instead. */
export const SIGN_IN_NO_ACCOUNT_REFUSAL = 'This sign-in tab has no Claude account set up here to sign in to, so Claude Code was not started. Add the account again on the Accounts page.'

/** What a sign-in tab says when the account it names is not set up here (its
 *  folder is gone, as when the account was removed while the tab was open and
 *  the tab is restarted, or the id is not an account's), so Claude Code is not
 *  started. A Claude tab is told to choose another account
 *  (providers/claude/prepare REMOVED_ACCOUNT_REFUSAL); a sign-in tab cannot be, since it was
 *  opened to sign one account in, so it says how to get that account back. */
export const SIGN_IN_REMOVED_ACCOUNT_REFUSAL = 'This sign-in tab\'s Claude account is no longer set up here, so Claude Code was not started. Add the account again on the Accounts page.'

/**
 * Why a sign-in tab starts nothing when its account checks find
 * that the account it names is not set up here (its folder is missing, or
 * the id is not an account's), or that it names none. Logs why and gives
 * back the sentence: a deferred start writes it to the terminal
 * (pty-manager emitDeferredSpawnFailure); a direct one refuses pty:spawn
 * with it.
 *
 * A sign-in tab is held to a Claude tab's rule (it runs on the account it
 * names or not at all, never on another account in its place), because the
 * app starts Claude Code in it: on the bare global home a /login there would
 * replace this computer's own Claude sign-in. It gets its own sentences: it
 * was opened for this one account, so it cannot be told to choose another,
 * as a Claude tab is. One that names no account has none to sign in to. It
 * is not given the primary in its place (as a Claude tab is): signing in is
 * about one account, the one the tab was opened for.
 */
export function signInTabAccountRefusal(sessionId: string, wantProfileId: string | undefined): string {
  if (wantProfileId) {
    logWarn(`[profiles] session ${sessionId}: the account it names is not set up here (folder missing, or not an account id); the sign-in tab is not started`)
    return SIGN_IN_REMOVED_ACCOUNT_REFUSAL
  }
  logWarn(`[profiles] session ${sessionId}: a sign-in tab names no account; Claude Code is not started`)
  return SIGN_IN_NO_ACCOUNT_REFUSAL
}

/**
 * What a sign-in tab says when the account it names is inactive (Make
 * inactive in Settings, Accounts), so Claude Code is not started; null when
 * the account may start. Inactive means the
 * account is not used: a sign-in tab starts Claude Code under it, and after
 * /login that is a full Claude Code session on it. A Claude tab on such an
 * account is told to choose another account (account-profiles
 * inactiveAccountRefusal); a sign-in tab cannot be, since it was opened for
 * this one account, so it says to make the account active first. The
 * account is found and named by the Claude tab's own rule
 * (inactiveAccountWords): by its name, else its email, as its row in
 * Settings, Accounts is titled, else as this Claude account; the primary
 * account is always active, and an account not in the list is left to the
 * missing-account refusal.
 */
export function signInTabInactiveRefusal(profileId: string, list?: () => AccountProfile[]): string | null {
  const w = inactiveAccountWords(profileId, list)
  if (w === null) return null
  return `${w.opening} is inactive, so this sign-in tab did not start Claude Code. Make the account active first: use Make active on ${w.name} on the Accounts page, then sign it in again.`
}

/**
 * The one call a sign-in tab's preparation makes (start-preparation.ts), before
 * anything starts, for a tab whose account is set up here: logs and throws the sentence above when that
 * account is inactive. A direct start refuses pty:spawn with it; a held one
 * (asked again when its wait ends) writes it to the tab
 * (pty-manager emitDeferredSpawnFailure). A plain terminal tab is not asked.
 */
export function assertSignInTabAccountActive(profileId: string, sessionId: string): void {
  const why = signInTabInactiveRefusal(profileId)
  if (!why) return
  logWarn(`[profiles] session ${sessionId}: the account its sign-in tab names is switched off; Claude Code is not started`)
  throw new Error(why)
}

/**
 * A sign-in tab's line: the program a tab of its assistant would start (the
 * package's resolveBinary: for Claude Code the one a Claude tab starts, on
 * Windows the full path of claude.exe, claude.cmd or claude.bat found in
 * PATH's folders), built by the same package (SessionProvider.signInTabLine:
 * Claude Code's is the Claude tab's own builder), for the tab's folder
 * (`cwd`). pty-manager asks for it BEFORE the shell starts, so a program
 * that is not found, or a line the builder refuses, starts nothing and the
 * tab says why, as a Claude tab does.
 *
 * Only under the account's own home (`home`): the tab's account checks
 * already refuse a sign-in tab without one (signInTabAccountRefusal), and
 * this is the second guard, so Claude Code is never typed into a tab on this
 * computer's own sign-in. The program is looked up only once the home is
 * known.
 */
export function localSignInLine(opts: { sessionId: string; home: string | null; platform: NodeJS.Platform; cwd: string
  /** The names the environment of the tab's shell has. */
  held: readonly string[]
  /** The tab's assistant (localSignInProvider). */
  provider: ProviderId }): { line: string; env: Record<string, string> } {
  if (!opts.home) {
    logWarn(`[profiles] session ${opts.sessionId}: a sign-in tab has no account home; Claude Code is not started`)
    throw new Error(SIGN_IN_NO_ACCOUNT_REFUSAL)
  }
  // A sign-in tab only signs its account in, so on every account, this computer's own included, the line clears, after the
  // shell's own files ran, what its assistant says decides who signs in. `env` is what the shell's environment also gets.
  const leftOut = leftOutValue(ambientAuthVariablesForProvider(opts.provider), opts.held, opts.platform)
  const assistant = getProvider(opts.provider)
  // The tab's own program. It throws, saying why, where it cannot name one.
  const resolved = assistant.resolveBinary()
  if (!resolved) throw new Error(`the ${opts.provider.charAt(0).toUpperCase()}${opts.provider.slice(1)} provider resolved no executable`)
  // A provider with localSignInTab, which is how the tab got here, has the line.
  const line = assistant.signInTabLine!({ platform: opts.platform === 'win32' ? 'win32' : 'posix', cwd: opts.cwd, program: resolved.cmd, leftOutFromEnv: leftOut !== null })
  // No line, no start: a shell that waits at its prompt is not a sign-in tab.
  if (typeof line !== 'string' || !line.trim()) throw new Error(`the ${opts.provider.charAt(0).toUpperCase()}${opts.provider.slice(1)} provider gave no line for its sign-in tab`)
  return { line, env: leftOut === null ? {} : { [LEFT_OUT_ENV]: leftOut } }
}
