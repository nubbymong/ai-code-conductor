// src/main/usage/usage-checker.ts
//
// What reads an idle account's usage in the
// background. The Accounts page shows what main already holds (account-usage.ts
// accountUsageNow), and asks for a read only through Refresh, on one account
// whose reading is more than 6 hours old or whose judged window is past its
// reset (account-usage.ts readUsageOnAsk). An account a session uses
// reads live from that session's status line, and an idle account's usage
// does not grow, so its last reading stands, with each window past its reset
// not known (No reading since reset, never 0%). This checker reads idle accounts in the background only to
// catch use made elsewhere (claude.ai, another machine). A check is a usage
// read only, never a sign-in renewal, and its rules are fixed:
//  - one account at a time, and never two checks at once;
//  - at least CHECK_SPACING_MS (10 minutes) between the starts of any two
//    checks, whatever account they are for;
//  - an account at most once per IDLE_CHECK_INTERVAL_MS (3 hours), whatever
//    a check came to, and not while its newest reading (its last session's or
//    its last check's) is younger; a failed read is never tried again sooner;
//  - a read the service refused (its sign-in is not accepted) is not tried
//    again until the account's sign-in is written (a session renews it, or the
//    user signs in again), and then not before its interval is up: the
//    request that was refused counts as a request; an account that must sign
//    in again (nothing sent) waits for that or the interval;
//  - while a rate limit pauses the host a candidate reads from
//    (usage-rate-limit.ts), nothing is sent to it; the next turn comes when
//    the pause ends, and after ten minutes at most;
//  - the candidates are the caller's: only idle accounts it may read (for
//    Claude Code, those whose stored sign-in is still valid); an account a
//    session uses is never among them, and the renderer has no way to start
//    a check or change these rules (a Refresh reads one account outside them,
//    by its own rules: below);
//  - a Refresh the user asks for on one account (account-usage.ts
//    readUsageOnAsk) is told here as a check of it (noteCheck), so the
//    account is not read again inside its interval; one the service refused
//    holds it as a check's does, and a Refresh asks dueAt first, so neither
//    sends that sign-in again until it is written;
//  - a run of the app's own that used an account with no session (a code
//    review, another headless run) makes it due at once (markRan,
//    2.1.3-beta.45), ahead of accounts that are only old, but never within
//    CHECK_SPACING_MS of its reading or its last read, never sooner than a
//    read that gave no reading allows, and by every rule above. Many runs in
//    a row give one read after the spacing. A check for it that reads nothing
//    is tried again at the spacing while the newest reading is older than the
//    run, and no longer goes ahead. It uses the checker's one timer;
//  - an account the user signed in again is due as after such a run, also
//    where its last read failed: that read was the earlier sign-in's
//    (markSignedIn, #929).
//
// Pure but for its dependencies, all injected, so the tests run it on fake
// timers.

/** The least time between the starts of two checks, whatever account they
 *  are for: ten minutes. */
export const CHECK_SPACING_MS = 10 * 60_000
/** The least time between two checks of one account, and the least age of
 *  its newest reading before it is checked: three hours. */
export const IDLE_CHECK_INTERVAL_MS = 3 * 60 * 60_000
/** The wait before the first turn after a start. */
export const FIRST_CHECK_DELAY_MS = CHECK_SPACING_MS

/** What one check came to:
 *  - `ok`: a reading;
 *  - `failed`: a read that went out and failed (a network error, a server
 *    error), or a read the provider could not make;
 *  - `rate-limited`: a read that went out and drew a rate limit (the host is
 *    paused by it, every account with it);
 *  - `refused`: a read the service refused for its sign-in (HTTP 401 or 403);
 *  - `needs-login`: an account that must sign in again (nothing sent);
 *  - `paused`: nothing sent, because a rate limit pause held (the host's, not
 *    the account's: not counted as a check of it);
 *  - `skipped`: nothing sent, because the account stopped being one to read
 *    (a session opened on it, its sign-in lapsed, it was parked). */
export type CheckOutcome = 'ok' | 'failed' | 'rate-limited' | 'refused' | 'needs-login' | 'paused' | 'skipped'

export interface UsageCheckerDeps {
  /** The accounts that may be checked now: idle (no session uses them), and
   *  readable by the caller's rules. An account in use must never be listed. */
  candidates(): string[]
  /** When the account's newest reading is from (epoch ms), or null for none. */
  lastReadingAt(id: string): number | null
  /** Whether the account's sign-in was written since `at` (it clears a
   *  refused read's wait, and an account that must sign in again). Absent:
   *  never. */
  signInChangedSince?(id: string, at: number): boolean
  /** One check of one account. A throw is a failure. `ranAt`: when a run of
   *  the app's own on it ended, for a check that run made due. */
  check(id: string, ranAt?: number): Promise<CheckOutcome>
  /** When the pause on the host the account reads from ends (epoch ms), or
   *  null when it is not paused. */
  pausedUntil(id: string): number | null
  now?(): number
  setTimer?(fn: () => void, ms: number): unknown
  clearTimer?(timer: unknown): void
  /** Told at each turn, before anything is checked (the throwaway expiry
   *  looks at the day: throwaway-expiry.ts). A throw is ignored. */
  turned?(): void
}

interface Attempt {
  at: number
  /** When the account may be checked again; Infinity until its sign-in is
   *  written (`untilSignIn`). */
  retryAt: number
  /** A sign-in written after `at` clears the wait. */
  untilSignIn: boolean
  /** It gave no reading: a later run brings no read sooner. */
  held: boolean
  /** When the account may be checked again once its sign-in is written: a
   *  read that went out and was refused is still a request, so not before
   *  its interval is up; one that sent nothing (it must sign in again) has no
   *  floor. */
  afterSignIn: number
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
  /** A run of the app's own on an account with no reading newer than it:
   *  when it ended, and when a check for it last read nothing. */
  private readonly ran = new Map<string, { at: number; skippedAt: number | null }>()
  /** When the user last signed the account in again (markSignedIn). */
  private readonly signedInAt = new Map<string, number>()
  private timer: unknown = null
  /** When the timer fires (epoch ms), or null with none. */
  private timerAt: number | null = null
  private running = false
  private started = false
  private startedAt = 0
  private lastStartAt: number | null = null

  constructor(private readonly deps: UsageCheckerDeps) {}

  private now(): number { return this.deps.now ? this.deps.now() : Date.now() }

  private pauseOf(id: string, now: number): number | null {
    let u: number | null = null
    try { u = this.deps.pausedUntil(id) } catch { u = null }
    return typeof u === 'number' && u > now ? u : null
  }

  /** When the account is due for a check (epoch ms): -Infinity for one never
   *  read and never tried; Infinity for one whose read was refused and whose
   *  sign-in has not been written since. */
  dueAt(id: string): number {
    const reading = this.deps.lastReadingAt(id)
    let due = reading === null ? -Infinity : reading + IDLE_CHECK_INTERVAL_MS
    const a = this.attempts.get(id)
    if (a) {
      let cleared = false
      if (a.untilSignIn) {
        try { cleared = this.deps.signInChangedSince?.(id, a.at) === true } catch { cleared = false }
      }
      due = Math.max(due, cleared ? a.afterSignIn : a.retryAt)
    }
    const ran = this.ran.get(id)
    if (ran === undefined) return due
    // A reading newer than the run shows its use: the mark is spent.
    if (reading !== null && reading > ran.at) { this.ran.delete(id); return due }
    if (a?.held) return due
    // Used since its reading: due now, but not within the spacing of that
    // reading, of the last read of it, or of a check that read nothing.
    return Math.min(due, Math.max(ran.at, reading === null ? ran.at : reading + CHECK_SPACING_MS, a ? a.at + CHECK_SPACING_MS : ran.at, ran.skippedAt === null ? ran.at : ran.skippedAt + CHECK_SPACING_MS))
  }

  /** A run of the app's own that used the account ended (at `at`): it is due
   *  for a read, and the checker's timer comes forward for it. */
  markRan(id: string, at: number = this.now()): void {
    this.ran.set(id, { at, skippedAt: null })
    if (!this.started || this.running) return
    const spaced = this.lastStartAt === null ? -Infinity : this.lastStartAt + CHECK_SPACING_MS
    const when = Math.max(this.dueAt(id), this.now(), this.startedAt + FIRST_CHECK_DELAY_MS, spaced)
    if (Number.isFinite(when) && (this.timerAt === null || when < this.timerAt)) this.schedule(when - this.now())
  }

  /** The user signed the account in again (at `at`): what a read begun before
   *  came to says nothing of this sign-in, so the account is due as after a
   *  run (markRan), with no wait left from that read. */
  markSignedIn(id: string, at: number = this.now()): void {
    this.attempts.delete(id)
    this.signedInAt.set(id, at)
    this.markRan(id, at)
  }

  /** Whether the account was signed in again since `at` (a read's start): such
   *  a read used the sign-in it had before. */
  signedInSince(id: string, at: number): boolean {
    return at <= (this.signedInAt.get(id) ?? -Infinity)
  }

  /** Whether a due account goes ahead of those that are only old: not once
   *  a check for its run read nothing, so it holds no other account back. */
  private usedSince(id: string, due: number, now: number): boolean {
    return this.ran.get(id)?.skippedAt === null && due <= now
  }

  /** Start the turns (the first after FIRST_CHECK_DELAY_MS). Again is nothing. */
  start(): void {
    if (this.started) return
    this.started = true
    this.startedAt = this.now()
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
    this.timerAt = null
  }

  private schedule(ms: number): void {
    if (!this.started) return
    this.clear()
    // A timer longer than setTimeout holds runs again at its limit.
    const wait = Math.min(Math.max(1_000, Math.round(ms)), 2_000_000_000)
    const set = this.deps.setTimer ?? ((fn: () => void, t: number) => {
      const h = setTimeout(fn, t)
      // A timer of the checker never keeps the app running.
      try { (h as { unref?: () => void }).unref?.() } catch { /* not unref-able */ }
      return h
    })
    this.timerAt = this.now() + wait
    this.timer = set(() => { this.timer = null; this.timerAt = null; void this.turn() }, wait)
  }

  private candidates(): string[] {
    try { return this.deps.candidates() } catch { return [] }
  }

  /**
   * One turn: nothing while a check runs; else, once the spacing since the
   * last start has passed, the longest overdue candidate whose host is not
   * paused is checked, and the next turn comes CHECK_SPACING_MS after it
   * finishes. With every due candidate held by a pause, the next turn comes
   * when the first such pause ends, and never later than one spacing: a pause
   * can end early, and an account on another host can fall due meanwhile.
   */
  async turn(): Promise<void> {
    if (!this.started || this.running) return
    try { this.deps.turned?.() } catch { /* a listener never stops a turn */ }
    const now = this.now()
    if (this.lastStartAt !== null && now - this.lastStartAt < CHECK_SPACING_MS) {
      this.schedule(this.lastStartAt + CHECK_SPACING_MS - now)
      return
    }
    const due = this.candidates()
      .map((id) => ({ id, due: this.dueAt(id) }))
      .filter((d) => d.due <= now)
      .sort((x, y) => Number(this.usedSince(y.id, y.due, now)) - Number(this.usedSince(x.id, x.due, now)) || x.due - y.due)
    let id: string | undefined
    let pauseEnds = Infinity
    for (const d of due) {
      const p = this.pauseOf(d.id, now)
      if (p === null) { id = d.id; break }
      pauseEnds = Math.min(pauseEnds, p)
    }
    if (id === undefined) {
      this.schedule(Math.min(pauseEnds - now + 1_000, CHECK_SPACING_MS))
      return
    }
    this.running = true
    this.lastStartAt = now
    let outcome: CheckOutcome
    try { outcome = await this.deps.check(id, this.ran.get(id)?.at) } catch { outcome = 'failed' }
    this.record(id, outcome, now)
    this.running = false
    this.schedule(CHECK_SPACING_MS)
  }

  private record(id: string, outcome: CheckOutcome, at: number): void {
    // A run that ended before this check began has had its turn (a pause
    // leaves it waiting; a run since the check began waits for the next). A
    // check that read nothing leaves it, so the run's use is still read
    // (dueAt drops it once a newer reading is held).
    const ran = this.ran.get(id)
    if (outcome !== 'paused' && ran !== undefined && ran.at <= at) {
      if (outcome === 'skipped') this.ran.set(id, { at: ran.at, skippedAt: at })
      else this.ran.delete(id)
    }
    // Nothing went out: the account was not checked.
    if (outcome === 'paused' || outcome === 'skipped') return
    // Begun with the sign-in the account had before (markSignedIn).
    if (this.signedInSince(id, at)) return
    // Refused for its sign-in: the same sign-in would be refused again, so
    // nothing more is sent until it is written.
    // That request went out, so the account is still not read again inside
    // its interval once the sign-in is written.
    if (outcome === 'refused') { this.attempts.set(id, { at, retryAt: Infinity, untilSignIn: true, held: true, afterSignIn: at + IDLE_CHECK_INTERVAL_MS }); return }
    // Every other read that went out, whatever it came to, counts: the
    // account is not read again inside the interval (a failure is never
    // tried again sooner), and one that must sign in again waits for that or
    // the interval.
    this.attempts.set(id, { at, retryAt: at + IDLE_CHECK_INTERVAL_MS, untilSignIn: outcome === 'needs-login', held: outcome !== 'ok', afterSignIn: -Infinity })
  }

  /**
   * Where each candidate stands in the queue now, for its card: about when it
   * is next checked, and, while a pause holds a check it is due for, when the
   * pause ends. The accounts due go one per CHECK_SPACING_MS, the longest
   * overdue first, from the moment checks can start again. An account whose
   * read was refused, waiting for its sign-in, has no place in it.
   */
  queueNow(now: number = this.now()): Map<string, CheckSchedule> {
    const out = new Map<string, CheckSchedule>()
    const rows = this.candidates()
      .map((id) => ({ id, due: this.dueAt(id), pause: this.pauseOf(id, now) }))
      .filter((r) => r.due !== Infinity)
      .sort((x, y) => Number(this.usedSince(y.id, y.due, now)) - Number(this.usedSince(x.id, x.due, now)) || x.due - y.due)
    let resume = Math.max(now, this.lastStartAt !== null ? this.lastStartAt + CHECK_SPACING_MS : now)
    for (const { id, due, pause } of rows) {
      const start = Math.max(due, resume, pause ?? -Infinity)
      const row: CheckSchedule = { nextCheckAt: start }
      if (pause !== null && due <= pause) row.rateLimitedUntil = pause
      out.set(id, row)
      // Each check takes its slot: the next starts a spacing after it.
      resume = Math.max(resume, start + CHECK_SPACING_MS)
    }
    return out
  }

  /** A read made outside the turns (a Refresh), counted as a check of the
   *  account by the same rules as a turn's. */
  noteCheck(id: string, outcome: CheckOutcome, at: number = this.now()): void {
    this.record(id, outcome, at)
  }

  /** Test seam: forget every attempt and the spacing. */
  _reset(): void {
    this.attempts.clear()
    this.ran.clear()
    this.signedInAt.clear()
    this.lastStartAt = null
    this.running = false
  }
}
