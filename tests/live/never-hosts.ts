/**
 * The hosts a live run over ssh must never touch (owner rule: never the
 * owner's production server), and the check each live file makes on its
 * target before it connects (2.1.3-beta.21 final read, F-3).
 *
 * The repository is public, so no such host is written in a tracked file.
 * The list comes from the run itself, and both places are read:
 *   - a "never" list in the hosts file the run already takes
 *     (REMOTE_HELPER_HOSTS: { "host", "user", "port", "never": [...] });
 *   - REMOTE_HELPER_NEVER, the same names separated by commas or spaces.
 * A run given neither, or only empty ones, refuses to start, so the guard
 * cannot quietly go.
 *
 * The one run that needs none: a GitHub-hosted runner (GITHUB_ACTIONS 'true'
 * and RUNNER_ENVIRONMENT 'github-hosted') checking its own sshd (127.0.0.1,
 * localhost or ::1). That is the dispatch-only remote-helper-e2e job of
 * ci.yml, whose hosts file names this computer and no list; the machine is
 * GitHub's, so it cannot be the owner's server. The live files note which
 * applied in their readings, never the names on the list.
 *
 * Names compare trimmed and case-blind, a bracketed IPv6 address as its
 * address. Pure: the caller hands in what it read.
 */

/** This computer's own sshd, as the live files name it. */
const LOOPBACK: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '::1'])

/** A host name as the list compares it. */
function hostKey(name: string): string {
  const t = name.trim().toLowerCase()
  return t.startsWith('[') && t.endsWith(']') ? t.slice(1, -1) : t
}

/** The hosts to refuse: the hosts file's "never" (when it has one, a list of
 *  names, or this throws) and REMOTE_HELPER_NEVER, without repeats or blanks. */
export function neverList(file: unknown, env: string | undefined): string[] {
  const names: string[] = []
  const field = file !== null && typeof file === 'object' ? (file as { never?: unknown }).never : undefined
  if (field !== undefined) {
    if (!Array.isArray(field) || field.some((n) => typeof n !== 'string')) throw new Error('the hosts file\'s "never" is a list of host names')
    names.push(...(field as string[]))
  }
  if (env) names.push(...env.split(/[\s,]+/))
  return [...new Set(names.map(hostKey).filter((n) => n !== ''))]
}

export type NeverInputs = Readonly<{
  /** The hosts file, as parsed. */
  file: unknown
  /** REMOTE_HELPER_NEVER. */
  env: string | undefined
  /** GITHUB_ACTIONS. */
  githubActions: string | undefined
  /** RUNNER_ENVIRONMENT. */
  runnerEnvironment: string | undefined
}>

export type NeverCheck = Readonly<{ list: readonly string[]; why: 'list' | 'github-hosted-loopback' }>

/** Throws when the run must not go on: the target is listed, or no list was
 *  given outside the one run that needs none. Its errors name no listed host. */
export function checkTarget(host: string, inputs: NeverInputs): NeverCheck {
  const list = neverList(inputs.file, inputs.env)
  const key = hostKey(host)
  if (list.includes(key)) throw new Error('never this host (owner rule)')
  if (list.length > 0) return { list, why: 'list' }
  if (inputs.githubActions === 'true' && inputs.runnerEnvironment === 'github-hosted' && LOOPBACK.has(key)) return { list, why: 'github-hosted-loopback' }
  throw new Error('no hosts to refuse were given (owner rule: never the owner\'s production server): name them in the hosts file as "never": ["<host>", ...] or in REMOTE_HELPER_NEVER, separated by commas')
}
