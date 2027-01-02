// The guidance above a sign-in tab (TerminalView, a session with needsLogin).
//
// Two tabs carry it: a new account's (useAddAccount) and a re-auth of an
// existing one (useReauthAccount, `signInAgain`). The re-auth tab used to say
// "Setting up a new account", the wrong words for an account that exists.
// Starting Claude Code in that tab renews a
// sign-in that is still valid by itself; only one that has truly expired
// needs /login, and then as the same account. Either way the tab notices once
// the account's credentials change (the re-auth poll), and closes by itself.
//
// When an Accounts page line opened the tab for a duplicate or wrong-account
// profile (`problem`), "the same account" is the wrong advice: a duplicate is
// cleared by signing this profile in as its own account, a wrong-account one
// by signing it in as the account its label names.
//
// The tab starts Claude Code itself (signInTabStartsClaude, main's
// buildClaudeSignInLine), the one a Claude tab would start, so the banner
// never asks the user to type `claude`. On
// Windows that typed name could run npm's claude.ps1, which the default
// script policy refuses, and the account was never signed in.

import type { UsageSignInProblem } from '../../shared/usage-types'
import { DEFAULT_PROVIDER_ID, isProviderId } from '../../shared/providers/ids'
import { tryGetRendererProvider } from '../providers/core'

/** What the tab does, as every banner says it. */
const CLAUDE_STARTS_HERE = 'Claude Code starts in this tab'

/** The banner's text: a re-auth tab's (`signInAgain`, with the card's reason
 *  when it gave one) or a new account's. */
export function signInBannerText(signInAgain: boolean, problem?: UsageSignInProblem | null): string {
  if (signInAgain && problem?.kind === 'duplicate') {
    return `This profile is signed in to ${problem.account}, the same account as another profile. ${CLAUDE_STARTS_HERE}: type /login and choose the account this profile is for, not ${problem.account}. This tab closes by itself once you are signed in.`
  }
  if (signInAgain && problem?.kind === 'wrong-account') {
    return `This profile is labelled ${problem.labelledAs} but is signed in as ${problem.signedInAs}. ${CLAUDE_STARTS_HERE}: type /login and choose ${problem.labelledAs}. This tab closes by itself once you are signed in.`
  }
  if (signInAgain) {
    return `Signing this account in again. ${CLAUDE_STARTS_HERE}: a sign-in that is still valid renews by itself. If it asks you to sign in, type /login and choose this same account. This tab closes by itself once you are signed in.`
  }
  return `Setting up a new account. ${CLAUDE_STARTS_HERE}: sign in when it asks, or type /login, and choose the account. We'll detect it automatically.`
}

/** The fields of a session record that decide whether its tab is a sign-in
 *  tab on this computer. */
export interface SignInTabSession {
  needsLogin?: boolean
  shellOnly?: boolean
  sessionType?: string
  provider?: string
  remoteAccountSignIn?: true
}

/**
 * Whether this tab's spawn asks main to start Claude Code for a sign-in
 * (pty:spawn's localAccountSignIn): a shell-only tab on this computer still
 * waiting for its account (needsLogin, set by useAddAccount and
 * useReauthAccount), of a provider whose descriptor says its accounts sign in
 * in such a tab (localSignInTab: Claude Code's alone). The provider registry
 * is asked, not a name written here; a tab that names no provider is the
 * default provider's (DEFAULT_PROVIDER_ID). Never an SSH tab: a sign-in on
 * another machine is the session helper's (remoteAccountSignIn). Once the
 * account is detected needsLogin is cleared, so a Restart of a tab that stays
 * (a new account's) opens a plain shell.
 */
export function signInTabStartsClaude(session: SignInTabSession | null | undefined): boolean {
  if (!session || session.needsLogin !== true || session.shellOnly !== true) return false
  if (session.sessionType === 'ssh' || session.remoteAccountSignIn === true) return false
  const providerId = session.provider ?? DEFAULT_PROVIDER_ID
  return isProviderId(providerId) && tryGetRendererProvider(providerId)?.localSignInTab === true
}
