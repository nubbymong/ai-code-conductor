/**
 * host-ping.ts — the ping half of a machine's reach.
 *
 * 2.1.3-beta.42 (lane REACH41): the window no longer pings or verifies anything (PR 5 deleted its two doors, ssh:pingHost and
 * ssh:checkDetachedLive). Main looks at a machine through its one owner of the tries (remote-helper/reach.ts). This file is what a
 * ping needs when it comes back as ONE word of a failed try (PR 6): the owner sends one echo after an outage's first silent try
 * and one after a change of this computer's network, never on a timed try, and says Ping only when ssh heard nothing and the
 * host's echo was answered. It reads nothing else of the machine.
 *
 * ONE ECHO, READ BY ITS TTL. The answer counts only when the output carries a reply's own TTL (`ttl=64`, `TTL=128`, measured on
 * GitHub's runners in REACH41 PR 1): a router's "Destination host unreachable" (Windows ends with 0 there), a timeout and Windows's
 * IPv6 reply (it prints no TTL) are no answer. IPv6 is therefore not pinged at all, and such a machine reads No answer.
 *
 * SECURITY POSTURE. A host string reaches a process argv, so it is validated against a strict charset BEFORE any spawn and rejected
 * outright otherwise (never "cleaned" and passed on). `execFile` with an ARRAY argv and no shell — a hostile value like
 * `-oProxyCommand=…` is refused by the leading-dash rule rather than relying on argv separation alone. On Windows the program is
 * the system folder's own ping.exe (windows-programs.ts systemTool), never a bare name a search could resolve elsewhere. The one
 * process runs with a time-out, a bounded output and the owner's abort signal.
 *
 * No default export (project convention).
 */
import { execFile as nodeExecFile } from 'child_process'
import { systemTool } from './windows-programs'

/** Wall-clock budget of the one ping's own wait, ms (the ping's argument, in whole seconds or milliseconds by system). */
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

/** Longest the one ping process may live: its own wait, and a margin for starting. */
const PING_PROCESS_LIMIT_MS = HOST_PING_TIMEOUT_MS + 2000
/** The most output of one ping that is read. */
const PING_OUTPUT_MAX = 1 << 16

/** A reply's own TTL: `ttl=64` (Linux, macOS), `TTL=128` (Windows). */
const TTL_RE = /\bttl=\d{1,3}\b/i

/**
 * Did the ping's output carry a reply? Only a reply's own TTL counts, on every system: nothing else in a ping's output tells an
 * answer from a router's refusal, a timeout or a failure (measured, REACH41 PR 1). Anything that is not text is no answer.
 */
export function pingAnswer(output: unknown): boolean {
  return typeof output === 'string' && TTL_RE.test(output)
}

/**
 * The program of one ping: Windows's own, by its full path in the system folder; elsewhere the system's `ping` by name.
 * Null where Windows has no plain system folder to name it from: nothing is started.
 */
export function pingProgram(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string | null {
  if (platform !== 'win32') return pingBinary(platform)
  try { return systemTool(pingBinary(platform), env) } catch { return null }
}

/** child_process.execFile's shape, as far as the ping uses it. */
export type PingExecFile = (
  file: string,
  args: string[],
  options: { timeout: number; windowsHide: true; maxBuffer: number; signal?: AbortSignal },
  callback: (error: (Error & { code?: unknown; killed?: boolean }) | null, stdout: string, stderr: string) => void,
) => unknown

export interface PingDeps {
  execFile: PingExecFile
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
}

/** This computer itself: it always answers and says nothing of the machine. */
function isLoopbackHost(host: string): boolean {
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) || host.toLowerCase() === 'localhost'
}

/**
 * One echo to `host`: true when a reply with its TTL came back, false when the ping ran and none did, and null when nothing
 * was decided: the host is refused at the boundary (isValidPingHost), it is an IPv6 address or this computer's own, there is no
 * program to start, the process could not start or was cut (an abort, its own time-out), or its output was too long to read.
 * Never throws and never starts a shell.
 */
export function pingOnce(host: unknown, signal?: AbortSignal, deps: Partial<PingDeps> = {}): Promise<boolean | null> {
  if (!isValidPingHost(host)) return Promise.resolve(null)
  const h = host as string
  // IPv6 (a name never has a colon): Windows prints no TTL for its reply and macOS's ping takes none, so it could not be read.
  if (h.includes(':') || isLoopbackHost(h)) return Promise.resolve(null)
  if (signal?.aborted) return Promise.resolve(null)
  const platform = deps.platform ?? process.platform
  const program = pingProgram(platform, deps.env ?? process.env)
  if (program === null) return Promise.resolve(null)
  const run = deps.execFile ?? (nodeExecFile as unknown as PingExecFile)
  return new Promise<boolean | null>((resolve) => {
    try {
      run(program, buildPingArgs(h, platform), { timeout: PING_PROCESS_LIMIT_MS, windowsHide: true, maxBuffer: PING_OUTPUT_MAX, ...(signal ? { signal } : {}) }, (err, stdout) => {
        if (signal?.aborted || (err && (err.name === 'AbortError' || err.killed === true))) { resolve(null); return }
        if (pingAnswer(stdout)) { resolve(true); return }
        // An error that is not an exit code (no such program, not allowed, too much output) says the ping did not run to its end.
        if (err && typeof err.code === 'string') { resolve(null); return }
        resolve(false)
      })
    } catch {
      resolve(null)
    }
  })
}
