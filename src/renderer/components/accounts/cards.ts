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
import { canOfferSignInAgain } from '../../stores/providerAccountsStore'
import { ragFor } from '../usage-dots'
import type { LedgerItem } from './ledger'
import { agoText, hoursToReset, lineFigure, readingBuckets, resetTitle, shownBuckets, usedText, type LineFigure } from './UsageCell'
import { CARD_ROLE_WORDS, resetAgo } from './words'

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

/** A card's usage mark (the mockup's `.um`, review F2): two rails, the 5h
 *  window's share over the week's. `five`: 0 with no 5h window. `week`:
 *  the weekly window's share, or, with none, the judged window's. `label`:
 *  every window the reading reports ("5h 3% used · Weekly 76% used · Fable
 *  100% used"), the mark's name and its figure's hover. */
export interface CardMeter {
  five: number
  week: number
  label: string
}

/** What a card shows: its figure, and the reset of the window it is of. */
export interface CardUsage {
  figure: LineFigure
  /** The window the figure is of; null where the card shows no figure. */
  window: UsageBucket | null
  reset: CardReset | null
  /** The usage mark beside the figure; null where the card shows no figure. */
  meter: CardMeter | null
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
  if (base.kind !== 'figure') return { figure: base, window: null, reset: null, meter: null }
  const buckets = readingBuckets(item)
  const window = buckets ? judgedWindow(buckets, now) : null
  if (!window) return { figure: base, window: null, reset: null, meter: null }
  const used = usedNow(window, now)
  return {
    figure: { kind: 'figure', used, approx: base.approx, rag: ragFor(used), label: window.label },
    window,
    reset: cardReset(window, now),
    meter: cardMeter(buckets!, window, now, base.approx),
  }
}

/** The card's usage mark from its reading (#564's judged window stands in
 *  for a week the reading does not report). */
export function cardMeter(buckets: readonly UsageBucket[], judged: UsageBucket, now: number, approx: boolean): CardMeter {
  const five = mainWindow(buckets, 'session')
  const week = mainWindow(buckets, 'weekly')
  const share = (b: UsageBucket | null | undefined) => (b && Number.isFinite(b.percent) ? usedNow(b, now) : null)
  return {
    five: share(five) ?? 0,
    week: share(week) ?? usedNow(judged, now),
    label: shownBuckets(buckets, now, true).map((b) => `${b.label} ${usedText(usedNow(b, now), approx)}`).join(' · '),
  }
}

/** The role a card names beside the account's name (the mockup: Primary, or
 *  the provider's Default); the bar's Roles row says every role. */
export function cardRole(item: Pick<LedgerItem, 'roles'>): string | null {
  return item.roles.find((r) => CARD_ROLE_WORDS.includes(r)) ?? null
}

/** The card's sign-in is a "sign in" button in place of its dot (the mockup:
 *  a sign-in that has ended): the account waits on a sign-in (the "To sign
 *  in" group), or a Claude Code profile's own sign-in here is missing,
 *  incomplete or past its end. Never for an inactive or switched-off
 *  account, and never for one that only ends soon (its dot says that).
 *  A registry account only while it waits on a sign-in AND the app may sign
 *  it in again (canOfferSignInAgain, the bar's own rule): never this
 *  computer's own sign-in (main refuses it; its CLI signs it in), nor one
 *  its provider blocked (it is confirmed first), nor an archived one. Those
 *  keep their dot. */
export function needsSignIn(item: Pick<LedgerItem, 'entry' | 'source' | 'auth' | 'registry'>, now: number): boolean {
  const state = item.entry.state
  if (item.source !== 'profile') return state === 'sign-in' && !!item.registry && canOfferSignInAgain(item.registry)
  if (state === 'sign-in') return true
  if (state === 'parked' || state === 'off') return false
  const auth = item.auth
  if (!auth) return false
  if (auth.credentialsMissing || auth.hasRefreshToken === false) return true
  const end = auth.refreshTokenExpiresAt
  return typeof end === 'number' && Number.isFinite(end) && end > 0 && end <= now
}
