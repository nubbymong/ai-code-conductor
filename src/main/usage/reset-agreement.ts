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

/** How far apart two reset times of one window may be and still be one
 *  window. */
export const RESET_AGREE_MS = 5 * 60_000

/** The account-wide windows compared: the 5-hour window and the week. */
export const CHECKED_WINDOW_KEYS: readonly string[] = Object.freeze(['session:', 'weekly_all:'])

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
