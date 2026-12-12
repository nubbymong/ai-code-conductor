/**
 * Sentinel's Auto account (2.1.3-beta.36, lane SVS; the approved Services
 * and Sentinel v4, canvas 2db7e0ab91292cecba6c3577): with no account set in
 * Settings for an assistant, its check runs on that assistant's usable
 * account with the most weekly room. Pure: main picks the account a check
 * runs on with it, and the window the one a row that could not run offers.
 *
 * Usable: signed in (as far as the app holds it), not inactive, and the
 * window it is judged by below 100 (#564: its week, or its 5h window while
 * that is used up and the week is not). Ranked as Switch account ranks its
 * rows (switch-account/model.ts switchOrder; a parity test holds the two
 * together): least used first, an account with no figure after every figure,
 * then the sooner reset, then the list's own order. A window past its reset
 * has no figure (the shared rule, usage-labels.ts usedNow; owner, 12 Dec
 * 2026: never 0), so an account read only before its reset ranks after
 * every account with a known figure, and stays usable.
 *
 * It reads only what the app already holds (each account's last reading):
 * the pick makes no request.
 */
import type { UsageBucket } from './usage-types'
import { isModelBucket, usedNow } from './usage-labels'

export interface SentinelPickCandidate {
  id: string
  /** Signed in, as far as the app holds it: false leaves it out, absent is
   *  not known (its run says so if it is not). */
  signedIn?: boolean
  /** Not made inactive. */
  active: boolean
  /** The share used of the window it is judged by (judgedShare); null with
   *  no reading. */
  used: number | null
  /** Hours to that window's reset, rounded up; null with none. */
  hours: number | null
  /** Its place in the list it came from, for ties. */
  order: number
  /** The primary sign-in. */
  primary?: boolean
}

/** May a check run on it now. */
export function sentinelAccountUsable(c: SentinelPickCandidate): boolean {
  return c.active === true && c.signedIn !== false && (c.used === null || c.used < 100)
}

/** Switch account's order (switchOrder): least used first, no figure after
 *  any figure; then the sooner reset, none after any; then the list's order. */
export function sentinelPickOrder(a: Pick<SentinelPickCandidate, 'used' | 'hours' | 'order'>, b: Pick<SentinelPickCandidate, 'used' | 'hours' | 'order'>): number {
  const byNull = (x: number | null, y: number | null): number => (x === null ? 1 : 0) - (y === null ? 1 : 0)
  return byNull(a.used, b.used)
    || (a.used ?? 0) - (b.used ?? 0)
    || byNull(a.hours, b.hours)
    || (a.hours ?? 0) - (b.hours ?? 0)
    || a.order - b.order
}

export interface SentinelPickOptions {
  /** Only the primary sign-in may be Auto's (Claude Code on a Mac). */
  primaryOnly?: boolean
  /** An account left out (the one a check could not run on). */
  not?: string | null
}

/** The usable accounts, best first. */
export function sentinelAutoOrder(candidates: readonly SentinelPickCandidate[], opts: SentinelPickOptions = {}): string[] {
  return candidates
    .filter((c) => sentinelAccountUsable(c) && (!opts.primaryOnly || c.primary === true) && c.id !== opts.not)
    .slice()
    .sort(sentinelPickOrder)
    .map((c) => c.id)
}

/** Auto's account: the usable one with the most weekly room; null with none. */
export function sentinelAutoPick(candidates: readonly SentinelPickCandidate[], opts: SentinelPickOptions = {}): string | null {
  return sentinelAutoOrder(candidates, opts)[0] ?? null
}

/** The account-wide window of a group, as the pages read it (accountUsageGrid
 *  mainWindow): the first of that group that is not a per-model one. */
function mainWindow(buckets: readonly UsageBucket[], group: 'session' | 'weekly'): UsageBucket | null {
  return buckets.find((b) => b && b.group === group && !isModelBucket(b)) ?? null
}

/** Hours to a window's reset, rounded up; null when it cannot be read or has
 *  passed (UsageCell hoursToReset). */
function hoursTo(b: UsageBucket, now: number): number | null {
  const at = b.resetsAt ? Date.parse(b.resetsAt) : Number.NaN
  if (!Number.isFinite(at) || at <= now) return null
  return Math.ceil((at - now) / 3_600_000)
}

/** The account-wide window an account is judged by (UsageCell
 *  judgedWindow for a reading with one): its 5h window while that is used up
 *  and its week is not (a week past its reset is not known, so not used
 *  up), else its weekly window, past its reset or not (then the account is
 *  "No reading since reset", never judged by its 5h window instead); null
 *  with neither. */
export function judgedBucket(buckets: readonly UsageBucket[] | null | undefined, now: number): UsageBucket | null {
  if (!Array.isArray(buckets)) return null
  const five = mainWindow(buckets, 'session')
  const week = mainWindow(buckets, 'weekly')
  const weekUsed = week && Number.isFinite(week.percent) ? usedNow(week, now) : null
  if (five && Number.isFinite(five.percent) && (usedNow(five, now) ?? 0) >= 100 && (weekUsed === null || weekUsed < 100)) return five
  if (week && Number.isFinite(week.percent)) return week
  return null
}

/** The share an account is judged by and the hours to its reset
 *  (judgedBucket): null for both with no such window, and for a window past
 *  its reset (the shared rule, usage-labels.ts usedNow: not known, never 0),
 *  which then ranks after every known figure. */
export function judgedShare(buckets: readonly UsageBucket[] | null | undefined, now: number): { used: number | null; hours: number | null } {
  const judged = judgedBucket(buckets, now)
  if (!judged) return { used: null, hours: null }
  return { used: usedNow(judged, now), hours: hoursTo(judged, now) }
}
