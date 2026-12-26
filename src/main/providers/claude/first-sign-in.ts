// The first sign-in on this computer (2.1.3-beta.45, the setup's first page): Claude Code's own browser sign-in for
// this computer's own login, which the app then takes as its first account, so that a session, a review and Ask
// Conductor have one to run on.
import type { FirstSignInCommand, FirstSignInResult, FirstSignInRun } from '../core'
import { logInfo, logWarn } from '../../debug-logger'

export interface ClaudeFirstSignInPorts {
  /** The environment the app runs with. */
  env(): Record<string, string>
  /** `claude auth status` of this computer's own login (account-web/claude-cli-auth.ts). */
  status(env: Record<string, string>): Promise<{ authenticated: boolean; email?: string }>
  /** `claude auth login`, ready for a terminal; null where Claude Code cannot be started. */
  loginCommand(env: Record<string, string>): Promise<FirstSignInCommand | null>
  /** This computer's login becomes the app's first account (first-run-accounts.ts). Answers the account that is there
   *  now, or null where the app has none. */
  capture(): { email: string } | null
}

/** `env` without the variables named, in whatever spelling. */
function without(env: Record<string, string>, names: readonly string[]): Record<string, string> {
  const gone = new Set(names.map((n) => n.toUpperCase()))
  return Object.fromEntries(Object.entries(env).filter(([k]) => !gone.has(k.toUpperCase())))
}

/** Claude Code's own first sign-in on this computer. `ambient`: the variables that would decide who signs in (the
 *  package's ambientAuthVariables), left out as they are of every session and sign-in tab of the app's. */
export function claudeFirstSignIn(ports: ClaudeFirstSignInPorts, ambient: readonly string[]): (run: FirstSignInRun) => Promise<FirstSignInResult> {
  return async (run) => {
    try {
      const env = without(ports.env(), ambient)
      let now = await ports.status(env)
      if (!now.authenticated) {
        const command = await ports.loginCommand(env)
        if (!command) return { outcome: 'failed' }
        const ended = await run.terminal(command)
        if (ended === 'not-started') return { outcome: 'failed' }
        // The CLI's own answer decides, however its terminal ended.
        now = await ports.status(env)
        if (!now.authenticated) return { outcome: ended === 'stopped' ? 'given-up' : 'failed' }
      }
      if (!ports.capture()) {
        logWarn('[account-auth] first sign-in: signed in, but the app has no account to show for it')
        return { outcome: 'failed' }
      }
      logInfo('[account-auth] first sign-in: this computer is signed in to Claude Code')
      // The account is the one the CLI names after the sign-in: the browser it opened may have held another's.
      return { outcome: 'signed-in', ...(now.email ? { account: now.email } : {}) }
    } catch (err) {
      logWarn(`[account-auth] first sign-in: Claude Code was not signed in: ${err instanceof Error ? err.message : String(err)}`)
      return { outcome: 'failed' }
    }
  }
}
