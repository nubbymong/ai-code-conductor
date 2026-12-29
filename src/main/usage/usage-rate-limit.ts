// src/main/usage/usage-rate-limit.ts
//
// What the app's own usage reads do when
// Anthropic rate-limits them (USAGE_HOST; the app sends nothing else there:
// it renews no sign-in). An HTTP 429 pauses EVERY call to that host, from
// every caller, until the time it gives (its Retry-After header, in seconds or
// as an HTTP date), however far off that is; with none, or one that cannot be
// read or names no wait at all, a back-off that starts at about fifteen
// minutes and doubles up to four hours, with a little jitter so the next call
// does not land on the limit's own boundary. A success resets the back-off.
// The log gets one line when a pause starts (the host, why, and when it ends)
// and one when it ends (the host, why it began, and when it ended), never a
// line per account per try.
//
// Pure but for the clock, the random source and the log, all injectable, so
// the tests run on fake time.
import { logInfo, logWarn } from '../debug-logger'

/** Where the usage read goes (providers/claude/usage-read.ts). */
export const USAGE_HOST = 'api.anthropic.com'

/** The first back-off with no usable Retry-After: about fifteen minutes. */
export const BACKOFF_START_MS = 15 * 60_000
/** The longest back-off with no usable Retry-After: four hours. */
export const BACKOFF_CAP_MS = 4 * 60 * 60_000
/** The share of a back-off drawn as jitter, either way (10%). */
export const BACKOFF_JITTER = 0.1

/**
 * A Retry-After header as a wait in ms from `now`: delta-seconds ("120") or an
 * HTTP date ("Wed, 02 Dec 2026 11:05:00 GMT"), with no cap: the service's own
 * time is kept however far off it is. Null (the back-off) when absent, not
 * readable, or naming no wait at all (0 seconds, a date not after now).
 */
export function parseRetryAfter(header: string | string[] | undefined | null, now: number): number | null {
  const v = (Array.isArray(header) ? header[0] : header)?.trim()
  if (!v) return null
  if (/^\d+$/.test(v)) {
    const ms = Number(v) * 1000
    return Number.isFinite(ms) && ms > 0 ? ms : null
  }
  // A date: it names its day and month in words (an RFC 7231 HTTP date), so
  // a bare number or a stray word is never read as one.
  if (!/[A-Za-z]{3}/.test(v)) return null
  const at = Date.parse(v)
  if (!Number.isFinite(at) || at <= now) return null
  return at - now
}

/**
 * The back-off after `level` rate limits in a row with no success between
 * (level 0 is the first): BACKOFF_START_MS doubled `level` times, capped at
 * BACKOFF_CAP_MS, then moved by up to BACKOFF_JITTER either way (`random`
 * gives 0 to 1). Never more than the cap plus its jitter.
 */
export function backoffDelay(level: number, random: () => number = Math.random): number {
  const steps = Math.max(0, Math.min(Math.floor(level), 16))
  const base = Math.min(BACKOFF_START_MS * 2 ** steps, BACKOFF_CAP_MS)
  let r = 0.5
  try { const v = random(); if (Number.isFinite(v)) r = Math.min(1, Math.max(0, v)) } catch { /* the middle */ }
  return Math.round(base * (1 + BACKOFF_JITTER * (2 * r - 1)))
}

/** A time for the log, in UTC ("2026-12-02T11:05:00Z"): a pause may now end
 *  on another day. */
function clockOf(ms: number): string {
  try { return new Date(ms).toISOString().slice(0, 19) + 'Z' } catch { return String(ms) }
}

interface HostState {
  /** Epoch ms the pause ends; null when not paused. */
  until: number | null
  /** Rate limits in a row, and failed reads in a row, with no success
   *  between: each kind's own back-off step. */
  level: Record<PauseKind, number>
  /** Why the pause under way began, for its end's log line. */
  why: string
  /** What the pause under way began for: a rate limit (a 429), or a failed
   *  read (another provider's read, which names no rate limit). */
  kind: PauseKind
  /** Epoch ms the latest rate limit in it ends; null when none is in it. */
  limitUntil: number | null
}

/** What a pause is for, in its log lines. */
export type PauseKind = 'rate limit' | 'failure'

export interface HostPausesDeps {
  now?: () => number
  random?: () => number
  info?: (line: string) => void
  warn?: (line: string) => void
}

/**
 * Each host's pause. Every caller asks `pausedUntil(host)` before a call and
 * sends nothing while it is set (a Refresh of another provider's account asks
 * `rateLimitedUntil(host)`: only a rate limit holds it); a 429 is `rateLimited(host, retryAfter)`, a
 * success `succeeded(host)`, and a pause carried over an app restart
 * `adopt(host, until, why)`.
 */
export class HostPauses {
  private readonly hosts = new Map<string, HostState>()
  constructor(private readonly deps: HostPausesDeps = {}) {}

  private listener: ((host: string, until: number | null) => void) | null = null

  /** Told each time a host's pause starts, moves or ends (its end, or null),
   *  so main can tell the status line scripts (account-usage.ts). One
   *  listener; a throw from it is ignored. */
  onChange(listener: ((host: string, until: number | null) => void) | null): void { this.listener = listener }

  private changed(host: string, until: number | null): void {
    try { this.listener?.(host, until) } catch { /* a listener must not break a read */ }
  }

  private now(): number { return this.deps.now ? this.deps.now() : Date.now() }
  private stateOf(host: string): HostState {
    let s = this.hosts.get(host)
    if (!s) { s = { until: null, level: { 'rate limit': 0, failure: 0 }, why: '', kind: 'rate limit', limitUntil: null }; this.hosts.set(host, s) }
    return s
  }

  /** When the host's pause ends (epoch ms), or null when it is not paused.
   *  A pause whose time has come ends here, with its one log line. */
  pausedUntil(host: string): number | null {
    const s = this.hosts.get(host)
    if (!s || s.until === null) return null
    if (this.now() >= s.until) {
      const ended = s.until
      s.until = null
      s.limitUntil = null
      ;(this.deps.info ?? logInfo)(`[account-usage] ${s.kind} pause on ${host} ended at ${clockOf(ended)} (it began for ${s.why || s.kind}); background checks go on`)
      this.changed(host, null)
      return null
    }
    return s.until
  }

  /** The latest end among the paused hosts, or null when none is paused. */
  anyPausedUntil(): number | null {
    let out: number | null = null
    for (const host of [...this.hosts.keys()]) {
      const u = this.pausedUntil(host)
      if (u !== null && (out === null || u > out)) out = u
    }
    return out
  }

  /**
   * A 429 from `host`: pause it until its Retry-After (a wait in ms, already
   * read with parseRetryAfter; no cap) or, with none, the next back-off step. One log
   * line per pause; a 429 that lands while a rate limit already holds the
   * host (a call sent before it began) moves the end later, if it does,
   * silently, and the first one inside a failed read's pause has its own
   * line. Returns the pause's end.
   */
  rateLimited(host: string, retryAfterMs: number | null, why: string, kind: PauseKind = 'rate limit'): number {
    const s = this.stateOf(host)
    const now = this.now()
    const fromHeader = retryAfterMs !== null && Number.isFinite(retryAfterMs) && retryAfterMs > 0
    const wait = fromHeader ? (retryAfterMs as number) : backoffDelay(s.level[kind], this.deps.random)
    const until = now + wait
    const already = s.until !== null && s.until > now
    s.level[kind] = Math.min(s.level[kind] + 1, 16)
    const source = fromHeader ? 'its Retry-After' : 'the back-off'
    const what = kind === 'failure' ? `a background read from ${host} failed` : `rate limited by ${host}`
    const say = (): void => (this.deps.warn ?? logWarn)(`[account-usage] ${what} (${why}); background checks to it pause until ${clockOf(until)} (${Math.round(wait / 1000)} s, ${source})`)
    const inFailure = already && kind === 'rate limit' && !(s.limitUntil !== null && s.limitUntil > now)
    if (kind === 'rate limit') s.limitUntil = Math.max(already ? s.limitUntil ?? until : until, until)
    else if (!already) s.limitUntil = null
    if (already) {
      if (inFailure) say()
      if (until > (s.until as number)) {
        s.until = until
        if (inFailure) { s.kind = kind; s.why = why }
        this.changed(host, until)
      }
      return s.until as number
    }
    s.until = until
    s.why = why
    s.kind = kind
    say()
    this.changed(host, until)
    return until
  }

  /**
   * A pause carried over an app restart (account-usage.ts adoptPauseFiles):
   * the host pauses until `until` (epoch ms),
   * as the earlier run did. It is not a new rate limit, so the back-off step
   * is left where it is (the first step, in a new run): the next 429 with no
   * Retry-After waits about fifteen minutes. Its one log line says it was
   * carried over, not where a wait came from. An end not after now changes
   * nothing, and one before the end of a pause already under way leaves that
   * end as it is. Returns the pause's end, or null when the host is not
   * paused.
   */
  adopt(host: string, until: number, why: string): number | null {
    const now = this.now()
    if (!Number.isFinite(until) || until <= now) return this.pausedUntil(host)
    const s = this.stateOf(host)
    if (s.until !== null && s.until > now) {
      s.limitUntil = Math.max(s.limitUntil ?? until, until)
      if (until > s.until) { s.until = until; this.changed(host, until) }
      return s.until
    }
    s.until = until
    s.limitUntil = until
    s.why = why
    s.kind = 'rate limit'
    ;(this.deps.warn ?? logWarn)(`[account-usage] a rate limit on ${host} carried over a restart (${why}); background checks to it pause until ${clockOf(until)} (${Math.round((until - now) / 1000)} s left)`)
    this.changed(host, until)
    return until
  }

  /** A failed read from `host` that names no rate limit (another provider's
   *  read): the host pauses on the same back-off
   *  ladder, with its own one line. Returns the pause's end. */
  failed(host: string, why: string): number {
    return this.rateLimited(host, null, why, 'failure')
  }

  /** A success from `host`: its back-off starts again from the first step. */
  succeeded(host: string): void {
    const s = this.hosts.get(host)
    if (s) s.level = { 'rate limit': 0, failure: 0 }
  }

  /** When the rate limit on the host ends, or null when none holds it (a
   *  pause for failed reads is none, and may go on after it). */
  rateLimitedUntil(host: string): number | null {
    if (this.pausedUntil(host) === null) return null
    const limit = this.hosts.get(host)?.limitUntil ?? null
    return limit !== null && limit > this.now() ? limit : null
  }

  /** `host` can be read again (`why`: a sign-in to it went through, a read
   *  the user asked for came back): a pause that began for a failed read ends
   *  now, and the failed reads' back-off starts again from the first step.
   *  A rate limit
   *  holds to its own end: the time the service named or, where it names none,
   *  the back-off's. */
  lift(host: string, why: string): void {
    const limit = this.rateLimitedUntil(host)
    const s = this.hosts.get(host)
    if (s) s.level.failure = 0
    if (limit !== null && s) {
      if (s.until !== null && s.until > limit) { s.until = limit; s.kind = 'rate limit'; this.changed(host, limit) }
      return
    }
    if (!s || s.until === null) return
    s.until = null
    ;(this.deps.info ?? logInfo)(`[account-usage] ${s.kind} pause on ${host} ended early (${why}); background checks go on`)
    this.changed(host, null)
  }

  /** Test seam: forget every pause and back-off. */
  reset(): void { this.hosts.clear() }
}

/** The one set of pauses every usage read in main shares. */
export const usageHostPauses = new HostPauses()
