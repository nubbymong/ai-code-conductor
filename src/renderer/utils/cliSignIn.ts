// src/renderer/utils/cliSignIn.ts
//
// 2.1.3-beta.42 (PARI42 PR 5, D7): what the surfaces that draw "is the CLI signed in" take from the account stores and hand to
// cliSignInOf (utils/accountChip.ts), the one rule. The session menu's Sign in to Claude Code reads this.
import { claudeCodeNotChecked, type AccountAuthStatus } from '../stores/accountAuthStore'
import type { CliSignInMachines, CliSignInSession } from './accountChip'

/** What the session menu's Claude Code item needs: whether it reads "Signed in", and why it is refused when Claude Code was not
 *  checked. `status` is the acting profile's state on this computer, null with no acting profile. */
export function claudeCodeMenuState(
  _session: CliSignInSession,
  status: AccountAuthStatus | null | undefined,
  claudeOff: boolean,
  _machines: CliSignInMachines,
): { codeSignedIn: boolean; codeNotChecked: { word: string; label: string; reason: string } | undefined } {
  return { codeSignedIn: status?.cliAuthed === true, codeNotChecked: status ? claudeCodeNotChecked(status, claudeOff) ?? undefined : undefined }
}
