// The first sign-in on this computer (2.1.3-beta.45, the setup's first page): Claude Code's own browser sign-in for
// this computer's own login, which the app then takes as its first account, so that a session, a review and Ask
// Conductor have one to run on.
import type { FirstSignInCommand, FirstSignInOutcome, FirstSignInRun } from '../core'

export interface ClaudeFirstSignInPorts {
  /** The environment the app runs with. */
  env(): Record<string, string>
  /** `claude auth status` of this computer's own login (account-web/claude-cli-auth.ts). */
  status(env: Record<string, string>): Promise<{ authenticated: boolean }>
  /** `claude auth login`, ready for a terminal; null where Claude Code cannot be started. */
  loginCommand(env: Record<string, string>): Promise<FirstSignInCommand | null>
  /** This computer's login becomes the app's first account (first-run-accounts.ts). */
  capture(): void
}

export function claudeFirstSignIn(_ports: ClaudeFirstSignInPorts, _ambient: readonly string[]): (run: FirstSignInRun) => Promise<FirstSignInOutcome> {
  return async () => 'failed'
}
