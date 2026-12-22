// Whether a set of usage windows can be an account's, judged against the
// reading the app holds of that account (owner, 12 Dec 2026).
//
// One account has one reset per live window: its 5-hour window and its week
// each reset at one time until that time passes. So when a new set of
// windows and the held reading both carry the same account-wide window, each
// with its reset still ahead, the two resets must be the same time, give or
// take the fraction of a second (or the minute or two) a reading's reset
// carries. Two resets further apart than RESET_AGREE_MS are two accounts'
// windows. A window past its reset says nothing (a new window began), nor
// does one with no readable reset, nor a window only one side carries, nor a
// per-model window.
//
// Pure: no clock, no store. The reading's filing rules use it
// (usage/account-usage.ts recordHelperTabUsage).
import type { UsageBucket } from '../../shared/usage-types'
import { readingTimeOf } from '../../shared/usage-labels'

/** How far apart two reset times of one window may be and still be one
 *  window. */
export const RESET_AGREE_MS = 5 * 60_000

/** The keys a status frame and a usage reading name the account's two account-wide windows by: the 5-hour window and the week.
 *  Spelled here alone (tests/unit/architecture/one-spelling.test.ts). */
export const FIVE_HOUR_WINDOW_KEY = 'session:'
export const WEEK_WINDOW_KEY = 'weekly_all:'

/** The account-wide windows compared: the 5-hour window and the week. */
export const CHECKED_WINDOW_KEYS: readonly string[] = Object.freeze([FIVE_HOUR_WINDOW_KEY, WEEK_WINDOW_KEY])

/** What the windows say against the held reading: `contradicts`, a window
 *  both carry, both resets ahead, more than RESET_AGREE_MS apart (another
 *  account's); `agrees`, at least one such window within RESET_AGREE_MS and
 *  none apart; `nothing`, no window both carry with both resets ahead. */
export type WindowsVerdict = 'contradicts' | 'agrees' | 'nothing'

/** A window's reset time, or NaN when it has none that reads. */
function resetOf(b: Pick<UsageBucket, 'resetsAt'> | undefined): number {
  return b && typeof b.resetsAt === 'string' && b.resetsAt ? Date.parse(b.resetsAt) : NaN
}

/** `windows` against `held` (the account's held reading's windows; none:
 *  nothing to compare), at `now`. */
export function windowsAgainstHeld(windows: readonly UsageBucket[], held: readonly UsageBucket[] | null | undefined, now: number): WindowsVerdict {
  if (!held || held.length === 0) return 'nothing'
  let agrees = false
  for (const key of CHECKED_WINDOW_KEYS) {
    const a = resetOf(windows.find((b) => b.key === key))
    const b = resetOf(held.find((x) => x.key === key))
    if (!(a > now) || !(b > now)) continue
    if (Math.abs(a - b) > RESET_AGREE_MS) return 'contradicts'
    agrees = true
  }
  return agrees ? 'agrees' : 'nothing'
}

// -- What a tab draws (PARI42 PR 2, D10) -----------------------------------

/** A window's time, known or not (a time it was read, or "as current as the
 *  status that carried it"); NaN for a window the app marked time-unknown, and
 *  one whose readingAt is not a time (usage-labels.ts readingTimeOf). */
const timeOf = readingTimeOf

/** Which of two windows of one key a tab draws. The same window (both resets
 *  ahead and within RESET_AGREE_MS): the higher percent, since use only grows
 *  inside a window; on an equal percent the one whose time is known, then the
 *  newest. Not the same window, or one past its reset: the one that resets
 *  later, and a window with no readable reset gives way to one that has it.
 *  No step compares the clocks of two computers: resets are the provider's
 *  times, a percent is decided before any time, and the only times compared
 *  are readings this computer made. The first wins a tie. */
function drawn(a: UsageBucket, b: UsageBucket, now: number): UsageBucket {
  const ra = resetOf(a)
  const rb = resetOf(b)
  const hasA = Number.isFinite(ra)
  const hasB = Number.isFinite(rb)
  if (hasA !== hasB) return hasA ? a : b
  const sameWindow = hasA && ra > now && rb > now && Math.abs(ra - rb) <= RESET_AGREE_MS
  if (hasA && !sameWindow && ra !== rb) return rb > ra ? b : a
  if (a.percent !== b.percent) return b.percent > a.percent ? b : a
  const ta = timeOf(a, now)
  const tb = timeOf(b, now)
  const knownA = Number.isFinite(ta)
  const knownB = Number.isFinite(tb)
  if (knownA !== knownB) return knownA ? a : b
  return knownA && tb > ta ? b : a
}

/** The windows a tab draws for its account: its own two (the 5-hour window and
 *  the week its status carried; none when the status carried none) and the
 *  readings known of the account, as one list (decisions D10 and D24).
 *
 *  A reading the own windows contradict (windowsAgainstHeld) is another
 *  account's: nothing of it is drawn, its per-model windows included, and the
 *  own windows stand alone. Of what is left, each key is drawn once, by the
 *  rule of `drawn`; the own windows come first, then the others in the order
 *  the readings give them. A window keeps the time of its own it came with
 *  (the same object comes back). Pure: the clock is `now`. */
export function windowsDrawn(own: readonly UsageBucket[], readings: ReadonlyArray<readonly UsageBucket[]>, now: number): UsageBucket[] {
  const byKey = new Map<string, UsageBucket>()
  const add = (b: UsageBucket) => {
    const held = byKey.get(b.key)
    byKey.set(b.key, held ? drawn(held, b, now) : b)
  }
  for (const b of own) add(b)
  for (const reading of readings) {
    if (windowsAgainstHeld(own, reading, now) === 'contradicts') continue
    for (const b of reading) add(b)
  }
  return [...byKey.values()]
}
