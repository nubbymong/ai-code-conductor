import { commandSecretEnvName, commandSecretIds, commandSecretKey } from '../shared/command-secret'
import { showsInConfig, type ShowsInFields } from '../shared/command-shows-in'

/**
 * Which command secrets a SHELL spawn should carry in its environment.
 *
 * Called from the pty:spawn handler, in main, with the commands file as read
 * from disk and a keychain loader. Nothing here is trusted: the commands file is
 * user data and may be any shape, the ids are checked before they can become a
 * variable name, and only commands that (a) hold a secret and (b) are
 * visible to the spawning config — All configs, This config only for exactly
 * it, or Selected configs listing it, by the one show rule the bar draws by
 * (shared/command-shows-in: a list is strings only, capped, and can only name
 * configs) — are looked up at all. A command's TARGET is deliberately not consulted: the env var is
 * inert if nothing types its name, and the spawn being a shell is already the
 * condition that matters.
 *
 * A command holds its unnamed secret when hasSecretArg is exactly true (its
 * value under its own id), and each named secret of its list (2.1.3-beta.38;
 * each value under that secret's own id), read by the one reader
 * (shared/command-secret namedSecretsOf: SAFE_ID ids, names by the pattern,
 * at most 8). A command whose own id could not be a variable name gives
 * none.
 *
 * Returns a map of secret id → value (a command's id for its unnamed
 * secret, a named secret's id for that one), with ids already validated, so
 * the spawn builder can turn each straight into a variable. Nothing here
 * logs.
 */
export function collectCommandSecrets(
  commands: unknown,
  configId: string | undefined,
  load: (key: string) => string | null,
): Record<string, string> {
  const out: Record<string, string> = {}
  if (!Array.isArray(commands)) return out
  for (const c of commands) {
    if (!c || typeof c !== 'object') continue
    const cmd = c as ShowsInFields & { id?: unknown; hasSecretArg?: unknown; secrets?: unknown }
    if (typeof cmd.id !== 'string' || !commandSecretEnvName(cmd.id)) continue
    const ids = commandSecretIds(cmd)
    if (ids.length === 0) continue
    if (!showsInConfig(cmd, configId)) continue
    for (const id of ids) {
      const value = load(commandSecretKey(id))
      if (value) out[id] = value
    }
  }
  return out
}
