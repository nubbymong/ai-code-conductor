// src/renderer/utils/cliSignIn.ts
//
// 2.1.3-beta.42 (PARI42 PR 5, D7, D16): what the surfaces that draw "is the CLI signed in" take from the account stores and hand
// to cliSignInOf (utils/accountChip.ts), the one rule: the header's Claude Code part, its Codex CLI part and the session menu's
// Sign in to Claude Code. `here` is what THIS computer's own state of the account says, in cliSignInOf's words; the rule uses it
// for a session on this computer and never for one on a machine.
import { claudeCodeNotChecked, type AccountAuthStatus } from '../stores/accountAuthStore'
import { cliSignInOf, type CliSignInKind, type CliSignInMachines, type CliSignInSession } from './accountChip'
import type { KnownAuthState } from '../../shared/providers/model'

/** This computer's own state of a Claude account's Claude Code sign-in (the header's part reads it as it always did): switched
 *  off or not checked, the first read not in (grey, or unknown when it failed), then signed in or out. */
export function claudeCliHere(status: AccountAuthStatus | undefined, claudeOff: boolean): CliSignInKind {
  if (claudeCodeNotChecked(status, claudeOff)) return 'not-checked'
  if (status?.fetchedAt === undefined) return status?.error ? 'unknown' : 'pending'
  return status.cliAuthed === true ? 'signed-in' : 'signed-out'
}

/** This computer's own last known state of a registry account's CLI sign-in (a Codex account's): what its account list says;
 *  an account it does not know, or one whose state is not known, is grey with no word, as it was. */
export function codexCliHere(state: KnownAuthState | undefined): CliSignInKind {
  return state === 'signed-in' || state === 'signed-out' || state === 'expired' || state === 'error' ? state : 'pending'
}

/** What the session menu's Claude Code item needs: whether it reads "Signed in", and why it is refused when Claude Code was not
 *  checked (this computer's own setting, so only for a session on this computer: a machine's answer is its own). `status` is the
 *  acting profile's state on this computer (undefined while it has not been read); null with no acting profile, which is refused
 *  nothing. */
export function claudeCodeMenuState(
  session: CliSignInSession,
  status: AccountAuthStatus | null | undefined,
  claudeOff: boolean,
  machines: CliSignInMachines,
): { codeSignedIn: boolean; codeNotChecked: { word: string; label: string; reason: string } | undefined } {
  // The header's own derivation of this computer's state (claudeCliHere), so the menu and the header cannot differ.
  const cli = cliSignInOf(session, claudeCliHere(status ?? undefined, claudeOff), machines)
  return {
    codeSignedIn: cli.kind === 'signed-in',
    codeNotChecked: cli.place === 'here' && status !== null ? claudeCodeNotChecked(status, claudeOff) ?? undefined : undefined,
  }
}
