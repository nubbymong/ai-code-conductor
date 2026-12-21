/**
 * host-ping.ts — the ping half of a machine's reach.
 *
 * 2.1.3-beta.42 (lane REACH41, PR 5): what the window used to ask here (is the host answering at all, by one ICMP echo and then a
 * knock on the SSH port, on a timer and at each restore) is gone, with its two doors (ssh:pingHost, ssh:checkDetachedLive): the
 * window no longer pings or verifies anything. Main looks at a machine through its one owner of the tries (remote-helper/reach.ts),
 * and the cards read what it says. What stays is the boundary a ping needs when it comes back as one word of a failed try (PR 6: a
 * try that heard nothing sends one echo to say Ping only): the host check, the binary and the argv.
 *
 * SECURITY POSTURE. A host string reaches a process argv, so it is validated against a strict charset BEFORE any spawn and rejected
 * outright otherwise (never "cleaned" and passed on). `execFile` with an ARRAY argv and no shell — a hostile value like
 * `-oProxyCommand=…` is refused by the leading-dash rule rather than relying on argv separation alone.
 *
 * No default export (project convention).
 */

/** Wall-clock budget for one reachability attempt (each tier), ms. */
export const HOST_PING_TIMEOUT_MS = 3000

/** Longest host we will even look at, before charset validation. */
const MAX_HOST_LENGTH = 255

/**
 * The ONLY characters a pingable host may contain: DNS names, IPv4, IPv6 (bare
 * or bracketed), and the underscore some private zones use. Deliberately has no
 * whitespace, no quotes, no shell metacharacters, and no `%` (IPv6 zone ids are
 * not routable from here anyway) — anything outside this set is a
 * configuration error or an attack, and both are answered the same way.
 */
const HOST_CHARSET_RE = /^[A-Za-z0-9.:\[\]_-]+$/

/**
 * True iff `host` is safe to hand to a process argv / socket connect. Rejects
 * a non-string, an empty string, an over-long one, anything starting with `-`
 * (an option, not a host — this is what stops `-oProxyCommand=...` and friends),
 * and anything outside HOST_CHARSET_RE. Exported so the boundary rule is
 * unit-tested against the real predicate rather than a copy of it.
 *
 * Deliberately NOT a `host is string` type guard: callers pass an already-typed
 * string, and a predicate would narrow the REJECT branch to `never`, hiding the
 * runtime fact that a hostile value can still be sitting in that variable.
 */
export function isValidPingHost(host: unknown): boolean {
  if (typeof host !== 'string') return false
  if (host.length === 0 || host.length > MAX_HOST_LENGTH) return false
  if (host.startsWith('-')) return false
  return HOST_CHARSET_RE.test(host)
}

/** The ping binary for a platform (mirrors pty-manager's `ssh.exe` / `ssh`). */
export function pingBinary(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'ping.exe' : 'ping'
}

/**
 * Argv for a ONE-shot ping with a ~3s budget. Windows and macOS take their wait in ms
 * (`-w`, `-W`: measured on a macOS runner, REACH41 PR 1, where `-W 3` was 3 ms), every other
 * system in whole seconds (`-W`). Array form only — there is no shell string anywhere in this
 * module.
 */
export function buildPingArgs(host: string, platform: NodeJS.Platform): string[] {
  if (platform === 'win32') return ['-n', '1', '-w', String(HOST_PING_TIMEOUT_MS), host]
  if (platform === 'darwin') return ['-c', '1', '-W', String(HOST_PING_TIMEOUT_MS), host]
  return ['-c', '1', '-W', String(Math.ceil(HOST_PING_TIMEOUT_MS / 1000)), host]
}
