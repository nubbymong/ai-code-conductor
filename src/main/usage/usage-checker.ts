// src/main/usage/usage-checker.ts
//
// nubbymong/aicc_planning#509: the one thing in the app that asks Anthropic
// for an account's usage. The Account usage page never does: it shows what
// main already holds (account-usage.ts accountUsageNow). An account a session
// uses reads live from that session's status line, and an idle account's usage
// does not grow, so its last reading stands, with each window past its reset
// read as 0% used. This checker reads idle accounts in the background only to
// catch use made elsewhere (claude.ai, another machine):
//  - one account at a time, and never two checks at once;
//  - at least CHECK_SPACING_MS between the starts of two checks, whatever
//    account they are for;
//  - an account at most once per IDLE_CHECK_INTERVAL_MS, and not while its
//    newest reading (its last session's or its last check's) is younger;
//  - a check that failed for any reason but a rate limit waits the same
//    back-off a rate limit does (about two minutes, doubling to thirty), so
//    a refusal is never retried in a loop; an account that must sign in
//    again (its sign-in refused as expired, say) waits IDLE_CHECK_INTERVAL_MS,
//    so its spent sign-in is not posted again and again; either is checked
//    again at the next turn once its sign-in is written after the failure;
//  - while any host is paused by a rate limit (usage-rate-limit.ts), no check
//    starts, and the next turn comes when the pause ends;
//  - an account a session uses is never among the candidates, and the
//    renderer has no way to start a check.
//
// Pure but for its dependencies, all injected, so the tests run it on fake
// timers.
import { backoffDelay } from './usage-rate-limit'

/** The least time between the starts of two checks, whatever account they
 *  are for. */
export const CHECK_SPACING_MS = 3 * 60_000
/** The least time between two checks of one account, and the least age of
 *  its newest reading before it is checked. */
export const IDLE_CHECK_INTERVAL_MS = 3 * 60 * 60_000
/** The wait before the first turn after a start. */
export const FIRST_CHECK_DELAY_MS = CHECK_SPACING_MS

/** What one check came to: a reading (`ok`), an account that must sign in
 *  again (`needs-login`), one stopped by a rate limit pause
 *  (`rate-limited`), or any other failure (`failed`). */
export type CheckOutcome = 'ok' | 'failed' | 'rate-limited' | 'needs-login'

export interface UsageCheckerDeps {
  /** The accounts that may be checked now: active, idle (no session uses
   *  them), their provider on. An account in use must never be listed. */
  candidates(): string[]
  /** When the account's newest reading is from (epoch ms), or null for none. */
  lastReadingAt(id: string): number | null
  /** Whether the account's sign-in was written since `at` (a sign-in again
   *  clears a failure's back-off). Absent: never. */
  signInChangedSince?(id: string, at: number): boolean
  /** One check of one account. A throw is a failure. */
  check(id: string): Promise<CheckOutcome>
  /** When the pause on any host ends (epoch ms), or null when none is paused. */
  pausedUntil(): number | null
  now?(): number
  random?(): number
  setTimer?(fn: () => void, ms: number): unknown
  clearTimer?(timer: unknown): void
}

interface Attempt {
  at: number
  ok: boolean
  /** Failures in a row (the back-off step). */
  level: number
  /** When a failed account may be tried again. */
  retryAt: number
}

/** Each account's place in the queue, for its card. */
export interface CheckSchedule {
  /** About when the account is next checked (epoch ms). */
  nextCheckAt: number
  /** Set while a rate limit pause holds a check the account is due for: when
   *  the pause ends (epoch ms). */
  rateLimitedUntil?: number
}

export class UsageChecker {
  private readonly attempts = new Map<string, Attempt>()
  private timer: unknown = null
  private running = false
  private started = false
  private lastStartAt: number | null = null

  constructor(private readonly deps: UsageCheckerDeps) {}

  private now(): number { return this.deps.now ? this.deps.now() : Date.now() }

  /** When the account is due for a check (epoch ms); -Infinity for one never
   *  read and never tried. */
  dueAt(id: string): number {
    const reading = this.deps.lastReadingAt(id)
    let due = reading === null ? -Infinity : reading + IDLE_CHECK_INTERVAL_MS
    const a = this.attempts.get(id)
    if (a) {
      if (a.ok) due = Math.max(due, a.at + IDLE_CHECK_INTERVAL_MS)
      else {
        let changed = false
        try { changed = this.deps.signInChangedSince?.(id, a.at) === true } catch { changed = false }
        if (!changed) due = Math.max(due, a.retryAt)
      }
    }
    return due
  }

  /** Start the turns (the first after FIRST_CHECK_DELAY_MS). Again is nothing. */
  start(): void {
    if (this.started) return
    this.started = true
    this.schedule(FIRST_CHECK_DELAY_MS)
  }

  /** Stop the turns and any timer (on quit). A check under way finishes, and
   *  nothing follows it. */
  stop(): void {
    this.started = false
    this.clear()
  }

  get isRunning(): boolean { return this.running }

  private clear(): void {
    if (this.timer !== null) {
      try { (this.deps.clearTimer ?? ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>)))(this.timer) } catch { /* gone */ }
      this.timer = null
    }
  }

  private schedule(ms: number): void {
    if (!this.started) return
    this.clear()
    const wait = Math.max(1_000, Math.round(ms))
    const set = this.deps.setTimer ?? ((fn: () => void, t: number) => {
      const h = setTimeout(fn, t)
      // A timer of the checker never keeps the app running.
      try { (h as { unref?: () => void }).unref?.() } catch { /* not unref-able */ }
      return h
    })
    this.timer = set(() => { this.timer = null; void this.turn() }, wait)
  }

  /** The candidates due now, the longest overdue first. */
  private dueNow(now: number): string[] {
    let ids: string[] = []
    try { ids = this.deps.candidates() } catch { ids = [] }
    return ids
      .map((id) => ({ id, due: this.dueAt(id) }))
      .filter((d) => d.due <= now)
      .sort((x, y) => x.due - y.due)
      .map((d) => d.id)
  }

  /**
   * One turn: nothing while a check runs or a pause holds; else, once the
   * spacing since the last start has passed, the longest overdue candidate is
   * checked, and the next turn comes CHECK_SPACING_MS after it finishes.
   */
  async turn(): Promise<void> {
    if (!this.started || this.running) return
    const now = this.now()
    const paused = this.deps.pausedUntil()
    if (paused !== null && paused > now) { this.schedule(paused - now + 1_000); return }
    if (this.lastStartAt !== null && now - this.lastStartAt < CHECK_SPACING_MS) {
      this.schedule(this.lastStartAt + CHECK_SPACING_MS - now)
      return
    }
    const id = this.dueNow(now)[0]
    if (id === undefined) { this.schedule(CHECK_SPACING_MS); return }
    this.running = true
    this.lastStartAt = now
    let outcome: CheckOutcome
    try { outcome = await this.deps.check(id) } catch { outcome = 'failed' }
    this.record(id, outcome, now)
    this.running = false
    this.schedule(CHECK_SPACING_MS)
  }

  private record(id: string, outcome: CheckOutcome, at: number): void {
    // A rate limit is the host's, not the account's: the pause governs it.
    if (outcome === 'rate-limited') return
    if (outcome === 'ok') { this.attempts.set(id, { at, ok: true, level: 0, retryAt: at + IDLE_CHECK_INTERVAL_MS }); return }
    // Another check would only ask the same of a sign-in that cannot answer
    // (an expired one would be posted to the token address again): it waits
    // for a sign-in again, or the interval.
    if (outcome === 'needs-login') { this.attempts.set(id, { at, ok: false, level: 0, retryAt: at + IDLE_CHECK_INTERVAL_MS }); return }
    const prev = this.attempts.get(id)
    const level = prev && !prev.ok ? prev.level + 1 : 0
    this.attempts.set(id, { at, ok: false, level, retryAt: at + backoffDelay(level, this.deps.random) })
  }

  /**
   * Where each candidate stands in the queue now, for its card: about when it
   * is next checked, and, while a pause holds a check it is due for, when the
   * pause ends. The accounts due go one per CHECK_SPACING_MS, the longest
   * overdue first, from the moment checks can start again.
   */
  queueNow(now: number = this.now()): Map<string, CheckSchedule> {
    const out = new Map<string, CheckSchedule>()
    let ids: string[] = []
    try { ids = this.deps.candidates() } catch { ids = [] }
    const paused = this.deps.pausedUntil()
    const pause = paused !== null && paused > now ? paused : null
    let resume = Math.max(now, pause ?? now, this.lastStartAt !== null ? this.lastStartAt + CHECK_SPACING_MS : now)
    const rows = ids.map((id) => ({ id, due: this.dueAt(id) })).sort((x, y) => x.due - y.due)
    for (const { id, due } of rows) {
      const at = Math.max(due, resume)
      const row: CheckSchedule = { nextCheckAt: at }
      if (pause !== null && due <= pause) row.rateLimitedUntil = pause
      out.set(id, row)
      if (due <= resume) resume = at + CHECK_SPACING_MS
    }
    return out
  }

  /** Test seam: forget every attempt and the spacing. */
  _reset(): void {
    this.attempts.clear()
    this.lastStartAt = null
    this.running = false
  }
}
