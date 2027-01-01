// What Claude Code does around a start of it on this computer, as the package's
// members give it (index.ts). The app asks the session's own package, or every
// package, and names none.
import type { ProviderSignInTab } from '../types'
import { buildClaudeSignInLine } from './launch-command'

/** SessionProvider.signInTabLine: the line a sign-in tab types, a Claude tab's
 *  own with nothing of a session's in it. */
export function claudeSignInTabLine(tab: ProviderSignInTab): string {
  return buildClaudeSignInLine({ platform: tab.platform, cwd: tab.cwd, claudeBin: tab.program, leftOutFromEnv: tab.leftOutFromEnv })
}
