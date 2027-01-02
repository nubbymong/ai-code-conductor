/**
 * The per-account folder rule (ADR-030 S41), one list for this computer and
 * for the machines an account signs in on (2.1.3-beta.20 section 3.1.3): an
 * account's own config folder keeps its sign-in (`.credentials.json`,
 * `.claude.json`) to itself and links these folders to the shared
 * `~/.claude`, so its conversations, memory, agents, skills, commands and
 * plugins are the same on every account. On this computer
 * account-profiles.ts links them from a profile's home; on a machine the
 * Claude package's remote accounts link them from the account's folder in
 * `~/.aicc/accounts/` (providers/claude/remote-launch.ts).
 *
 * Identity files (.credentials.json, .claude.json, statsig, telemetry,
 * caches) are deliberately NOT here: they stay private per account.
 */
export const SHARED_DIR_NAMES = ['projects', 'memory', 'agents', 'skills', 'commands', 'plugins'] as const

/**
 * 2.1.3-beta.30 (lane L8 part 2): `path` as a path under a machine's home
 * folder `home`, its names joined by `/` as the session helper's field mode
 * and host reads take it on any machine; null when it is not under it. A
 * Windows machine's (`windows`) paths are joined by `\`, its home folder the
 * profile folder its probe read (an account's folder there:
 * remote-helper/host-accounts.ts accountFolder). A trailing separator is
 * dropped from either.
 */
export function underHostHome(home: string, path: string, windows: boolean): string | null {
  const trail = windows ? /\\+$/ : /\/+$/
  const base = `${home.replace(trail, '')}${windows ? '\\' : '/'}`
  if (!path.startsWith(base) || path.length <= base.length) return null
  const rel = path.slice(base.length).replace(trail, '')
  return windows ? rel.split('\\').join('/') : rel
}
