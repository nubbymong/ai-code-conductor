// The environment a Codex setup or sign-in operation starts FROM, before the
// allowlist in cli-env.ts narrows it (WP2, plan A8). On macOS and Linux an app
// started from Finder, the Dock or a desktop launcher inherits a minimal PATH
// without Homebrew or npm's global bin -- the same reason the resolver asks a
// LOGIN shell where codex is. An npm-installed codex is a JS file with
// `#!/usr/bin/env node`, so the version check and every sign-in need that
// login shell's PATH too, or node is not found and the CLI reads as broken.
import { absolutePosixPathEntries, loginShellPathFor } from '../../login-shell'
import { absolutePathValue } from './cli-env'

/** The inherited environment with, on macOS and Linux, the login shell's
 *  PATH. Everything else is narrowed later by codexCliEnv. It is also what a
 *  Codex session's launch is built on (auth-operations prepareLaunch). On
 *  every platform the environment keeps only absolute PATH entries: on macOS
 *  and Linux whether or not the login shell answered (P3.10 round 3b); on
 *  Windows only fully qualified folders, in every spelling of the variable
 *  (cli-env.ts absolutePathValue, the rule every Windows PATH filter keeps),
 *  so a relative entry is never read against the project folder a session
 *  runs in. A variable left with none is dropped. The login shell's PATH is
 *  the one every check asks (login-shell.ts loginShellPathFor, off the event
 *  loop: fish as an interactive shell first; a sh-family shell that names no
 *  codex once more as an interactive one, for a node manager set up only in
 *  .bashrc or .zshrc). */
export async function codexOperationBaseEnv(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Promise<Record<string, string | undefined>> {
  const loginPath = platform === 'win32' ? null : await loginShellPathFor(env, platform, ['codex'])
  if (loginPath) return { ...env, PATH: loginPath }
  const out: Record<string, string | undefined> = { ...env }
  if (platform === 'win32') {
    for (const key of Object.keys(out)) {
      if (key.toUpperCase() !== 'PATH') continue
      const value = out[key]
      const kept = typeof value === 'string' ? absolutePathValue(value, true) : null
      if (kept !== null) out[key] = kept
      else delete out[key]
    }
    return out
  }
  if (typeof out.PATH === 'string') {
    const kept = absolutePosixPathEntries(out.PATH)
    if (kept) out.PATH = kept
    else delete out.PATH
  }
  return out
}
