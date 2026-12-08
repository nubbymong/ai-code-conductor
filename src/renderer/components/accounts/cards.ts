// What an account card on the Accounts page shows and where it goes
// (2.1.3-beta.32, nubbymong/aicc_planning#534, the approved "Accounts page"
// mockup v1; #564 for the order and the figure).
//
// #564 (owner, 2026-12-08): accounts are judged by their WEEKLY window. The
// 5h window counts only as a blocker: an account whose 5h window is used up
// while its week is not cannot start a session until the 5h window comes
// back, so the card shows that window and its "back in" hours. A per-model
// window (Fable) is always secondary: it is never the card's figure while
// an account-wide window is there.
//
// Pure: the page's real readings in, the card's figure, its reset and the
// order out.
import type { UsageBucket } from '../../../shared/usage-types'
import { mainWindow, stateRank, usedNow, type UsageGridEntry } from '../../utils/accountUsageGrid'
import { ragFor } from '../usage-dots'
import type { LedgerItem } from './ledger'
import { agoText, hoursToReset, lineFigure, readingBuckets, resetTitle, shownBuckets, type LineFigure } from './UsageCell'
import { resetAgo } from './words'

/** The share a card is judged by (#564): its week used, else, for a reading
 *  with no weekly window, its 5h window's. Null with neither. */
export function judgedUsed(e: Pick<UsageGridEntry, 'weeklyUsed' | 'fiveHourUsed'>): number | null {
  return e.weeklyUsed ?? e.fiveHourUsed
}

/** Less used first; no figure after every figure. */
function byUsed(a: number | null, b: number | null): number {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a - b
}

/**
 * A group's cards in the weekly order (#564): the usable first, then out
 * until a reset, to sign in and inactive (the states' own order,
 * stateRank: a 5h window used up makes an account `out`, the 5h blocker);
 * within a state, the least of the week used first. Ties keep the order the
 * entries came in. Never the 5h window as a tie-break: it is not how an
 * account is judged.
 */
export function weeklyOrder(entries: readonly UsageGridEntry[]): UsageGridEntry[] {
  return entries
    .map((e, i) => ({ e, i }))
    .sort((x, y) => stateRank(x.e.state) - stateRank(y.e.state) || byUsed(judgedUsed(x.e), judgedUsed(y.e)) || x.i - y.i)
    .map((x) => x.e)
}

/** The window a card is judged by (#564): its 5h window while that is used
 *  up and its week is not (the blocker), else its weekly window, else the
 *  worst account-wide window it reports (a reading with none: its per-model
 *  window used most, so the figure is never empty). */
export function judgedWindow(buckets: readonly UsageBucket[], now: number): UsageBucket | null {
  const five = mainWindow(buckets, 'session')
  const week = mainWindow(buckets, 'weekly')
  const weekUsed = week && Number.isFinite(week.percent) ? usedNow(week, now) : null
  if (five && Number.isFinite(five.percent) && usedNow(five, now) >= 100 && (weekUsed === null || weekUsed < 100)) return five
  if (week && weekUsed !== null) return week
  let worst: UsageBucket | null = null
  for (const b of shownBuckets(buckets, now, false)) if (!worst || usedNow(b, now) > usedNow(worst, now)) worst = b
  return worst
}

/** A card's reset: one big number of hours to it, rounded up ("Resets 100
 *  h"; for a used-up window, when it is back), or, once it has passed, how
 *  long ago ("Reset 22h ago"). The exact day and time are its title. */
export type CardReset =
  | { kind: 'hours'; hours: number; back: boolean; title: string }
  | { kind: 'past'; text: string; title: string }

/** What a card shows: its figure, and the reset of the window it is of. */
export interface CardUsage {
  figure: LineFigure
  /** The window the figure is of; null where the card shows no figure. */
  window: UsageBucket | null
  reset: CardReset | null
}

export function cardReset(window: Pick<UsageBucket, 'resetsAt' | 'percent'>, now: number): CardReset | null {
  const at = window.resetsAt ? Date.parse(window.resetsAt) : NaN
  if (!Number.isFinite(at)) return null
  const back = at > now && Number.isFinite(window.percent) && window.percent >= 100
  const title = resetTitle(window, now, back)
  if (at <= now) return { kind: 'past', text: resetAgo(agoText(now - at)), title }
  const hours = hoursToReset(window, now)
  return hours === null ? null : { kind: 'hours', hours, back, title }
}

/** A card's figure and reset (#564): the judged window's share used, with
 *  its reset; what stands in for a figure where there is none (inactive,
 *  signed out, off, before the first reading, no reading). */
export function cardUsage(item: LedgerItem, now: number, reading: boolean): CardUsage {
  const base = lineFigure(item, now, reading)
  if (base.kind !== 'figure') return { figure: base, window: null, reset: null }
  const buckets = readingBuckets(item)
  const window = buckets ? judgedWindow(buckets, now) : null
  if (!window) return { figure: base, window: null, reset: null }
  const used = usedNow(window, now)
  return {
    figure: { kind: 'figure', used, approx: base.approx, rag: ragFor(used), label: window.label },
    window,
    reset: cardReset(window, now),
  }
}
