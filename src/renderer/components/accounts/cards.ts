// What an account card on the Accounts page shows and where it goes
// (2.1.3-beta.32, nubbymong/aicc_planning#534, the approved "Accounts page"
// mockup v1; #564 for the order and the figure; 2.1.3-beta.33 lane V2, the
// approved mockup v2: the week as one pie, and the 5h window as a small red
// mark only while it blocks).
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
import { isModelBucket } from '../../../shared/usage-labels'
import { mainWindow, stateRank, usedNow, type UsageGridEntry } from '../../utils/accountUsageGrid'
import { canOfferSignInAgain } from '../../stores/providerAccountsStore'
import { ragFor, type RagState } from '../usage-dots'
import type { LedgerItem } from './ledger'
import { agoText, hoursToReset, judgedWindow, lineFigure, readingBuckets, resetTitle, shownBuckets, type LineFigure } from './UsageCell'
import { CARD_ROLE_WORDS, resetAgo, shareTitle } from './words'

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

/** The window a card is judged by (#564): UsageCell.tsx judgedWindow, kept
 *  with the bar's windows that read it, and exported here with the rest of
 *  what a card shows. */
export { judgedWindow }

/** A card's reset: one big number of hours to it, rounded up ("Resets 100
 *  h"; for a used-up window, when it is back), or, once it has passed, how
 *  long ago ("Reset 22h ago"). The exact day and time are its title. */
export type CardReset =
  | { kind: 'hours'; hours: number; back: boolean; title: string }
  | { kind: 'past'; text: string; title: string }

/** A card's week (the mockup v2's `.ause`): its pie and the figure beside
 *  it. The weekly window's share used, or, for a reading with no weekly
 *  window, the judged window's (so a card with a reading always has one).
 *  `title`: the windows the card stands for, its hover ("Weekly 20% used";
 *  "5h 100% used · Weekly 40% used" while the 5h window blocks; a per-model
 *  window after the account-wide ones, "Weekly ~89% used · Fable ~100%
 *  used"), never the 5h window otherwise. */
export interface CardWeek {
  used: number
  approx: boolean
  band: RagState
  /** The window's label ("Weekly"). */
  label: string
  title: string
}

/** What a card shows: its figure, and the reset of the window it is of. */
export interface CardUsage {
  /** #564's figure: the share of the window the account is judged by (its
   *  week, or its 5h window while that is used up and the week is not). The
   *  Switch Account list reads it. */
  figure: LineFigure
  /** The window the figure is of; null where the card shows no figure. */
  window: UsageBucket | null
  /** That window's reset: with the 5h mark on, when the account is back. */
  reset: CardReset | null
  /** The card's pie and figure (v2): the week; null where the card shows no
   *  figure. */
  week: CardWeek | null
  /** The 5h window is used up and the week is not (#564's blocker): the
   *  card's small red "5h" mark after the week's figure. */
  fiveOut: boolean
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
  if (base.kind !== 'figure') return { figure: base, window: null, reset: null, week: null, fiveOut: false }
  const buckets = readingBuckets(item)
  const window = buckets ? judgedWindow(buckets, now) : null
  if (!window) return { figure: base, window: null, reset: null, week: null, fiveOut: false }
  const used = usedNow(window, now)
  const { week, fiveOut } = cardWeek(buckets!, window, now, base.approx)
  return {
    figure: { kind: 'figure', used, approx: base.approx, rag: ragFor(used), label: window.label },
    window,
    reset: cardReset(window, now),
    week,
    fiveOut,
  }
}

/** The card's week and its 5h mark from its reading and the window it is
 *  judged by (#564): the weekly window's share (the judged window's for a
 *  reading with no weekly window), and the mark while the judged window is
 *  the 5h one and the week is drawn beside it (used up, the week not). */
export function cardWeek(buckets: readonly UsageBucket[], judged: UsageBucket, now: number, approx: boolean): { week: CardWeek; fiveOut: boolean } {
  const five = mainWindow(buckets, 'session')
  const weekly = mainWindow(buckets, 'weekly')
  const pie = weekly && Number.isFinite(weekly.percent) ? weekly : judged
  const fiveOut = !!five && judged.key === five.key && pie.key !== five.key
  const used = usedNow(pie, now)
  const said = (b: UsageBucket) => shareTitle(b.label, usedNow(b, now), approx)
  const wide = fiveOut ? [judged, pie] : [pie]
  const perModel = shownBuckets(buckets, now, true).filter((b) => isModelBucket(b) && b.key !== pie.key)
  return {
    week: { used, approx, band: ragFor(used), label: pie.label, title: [...wide, ...perModel].map(said).join(' · ') },
    fiveOut,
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
