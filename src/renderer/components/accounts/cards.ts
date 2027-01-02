// What an account card on the Accounts page shows and where it goes
// (2.1.3-beta.32, the approved "Accounts page"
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
import { isModelBucket, noReadingSinceReset, oldReading, relAgo } from '../../../shared/usage-labels'
import { judgedBucket } from '../../../shared/sentinel-account-pick'
import { mainWindow, stateRank, usedNow, type UsageGridEntry } from '../../utils/accountUsageGrid'
import { canOfferSignInAgain } from '../../stores/providerAccountsStore'
import { ragFor, type RagState } from '../usage-dots'
import type { PieBand } from './UsagePie'
import type { LedgerItem } from './ledger'
import { agoText, headingAtOf, hoursToReset, judgedWindow, lastReadingAt, lineFigure, liveReading, readingBuckets, resetTitle, shownBuckets, windowReadAt, type LineFigure } from './UsageCell'
import { CARD_ROLE_WORDS, noReadingSinceResetTitle, pastWindowTitle, shareTitle } from './words'

/** The share a card is judged by (#564): its week used, else, for a reading
 *  with no weekly window, its 5h window's. Null with neither, and for a week
 *  past its reset (not known: never its 5h window in its place), which the
 *  orders put after every known figure. */
export function judgedUsed(e: Pick<UsageGridEntry, 'weeklyUsed' | 'fiveHourUsed' | 'weeklyPastReset'>): number | null {
  return e.weeklyUsed ?? (e.weeklyPastReset ? null : e.fiveHourUsed)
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
 *  h"; for a used-up window, when it is back), or, once it has passed (No
 *  reading since reset), the age of the window's last reading ("4d ago"),
 *  where the hours sit; an old reading (oldReadingAt) says its age there
 *  too. The exact day and time are its title. */
export type CardReset =
  | { kind: 'hours'; hours: number; back: boolean; title: string }
  | { kind: 'past'; text: string; title: string }
  | { kind: 'old'; text: string; title: string }

/** The state "old reading" (2.1.3-beta.45, #904), for an account with no
 *  session open whose reading the card draws: its newest figure's time, when
 *  that is old (the shared rule, usage-labels.ts oldReading); else null. Never
 *  for an account that is inactive, off or waiting for a sign-in. */
export function oldReadingAt(item: LedgerItem, now: number): number | null {
  if (item.entry.inUse || liveReading(item)) return null
  const state = item.entry.state
  if (state !== 'ready' && state !== 'out' && state !== 'unread') return null
  const kind = lineFigure(item, now, false).kind
  if (kind !== 'figure' && kind !== 'past' && kind !== 'credits') return null
  const at = headingAtOf(item)
  return oldReading(at, now) ? at : null
}

/** A card's week (the mockup v2's `.ause`): its pie and the figure beside
 *  it. The weekly window's share used, or, for a reading with no weekly
 *  window, the judged window's (so a card with a reading always has one).
 *  `title`: the windows the card stands for, its hover ("Weekly 20% used";
 *  "5h 100% used · Weekly 40% used" while the 5h window blocks; a per-model
 *  window after the account-wide ones, "Weekly ~89% used · Fable ~100%
 *  used"), never the 5h window otherwise. */
export interface CardWeek {
  /** Null: not known (its window is past its reset), a grey pie. */
  used: number | null
  approx: boolean
  band: PieBand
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

/** `readAt`: when the window was last read, the age a window past its reset
 *  shows; with none known, it shows none. */
export function cardReset(window: Pick<UsageBucket, 'resetsAt' | 'percent'>, now: number, readAt: number | null = null): CardReset | null {
  const at = window.resetsAt ? Date.parse(window.resetsAt) : NaN
  if (!Number.isFinite(at)) return null
  const back = at > now && Number.isFinite(window.percent) && window.percent >= 100
  const title = resetTitle(window, now, back)
  if (at <= now) return readAt === null ? null : { kind: 'past', text: agoText(Math.max(0, now - readAt)), title }
  const hours = hoursToReset(window, now)
  return hours === null ? null : { kind: 'hours', hours, back, title }
}

/** A card's figure and reset (#564): the judged window's share used, with
 *  its reset; what stands in for a figure where there is none (inactive,
 *  signed out, off, before the first reading, no reading). A judged window
 *  past its reset is the state "No reading since reset" (the shared rule:
 *  not known, never 0%): a grey pie, the words, and the age of the window's
 *  last reading where the hours sit. */
export function cardUsage(item: LedgerItem, now: number, reading: boolean): CardUsage {
  const base = lineFigure(item, now, reading)
  const old = oldReadingAt(item, now)
  if (base.kind === 'credits' && old !== null) return { figure: base, window: null, reset: { kind: 'old', text: agoText(now - old), title: '' }, week: null, fiveOut: false }
  if (base.kind !== 'figure' && base.kind !== 'past') return { figure: base, window: null, reset: null, week: null, fiveOut: false }
  const buckets = readingBuckets(item)
  const window = buckets ? judgedWindow(buckets, now) : null
  if (!window) return { figure: base, window: null, reset: null, week: null, fiveOut: false }
  const used = usedNow(window, now)
  const approx = base.kind === 'figure' ? base.approx : false
  const { week, fiveOut } = cardWeek(buckets!, window, now, approx)
  if (used === null) {
    const at = windowReadAt(window, lastReadingAt(item))
    return {
      figure: { kind: 'past', label: window.label, at },
      window,
      reset: cardReset(window, now, at),
      week: { ...week, used: null, approx: false, band: 'none', label: window.label, title: noReadingSinceResetTitle(at === null ? '' : relAgo(at, now)) },
      fiveOut: false,
    }
  }
  const reset = cardReset(window, now)
  return {
    figure: { kind: 'figure', used, approx, rag: ragFor(used), label: window.label },
    window,
    // An old reading says its age where the hours sit; the reset's day and time stay in the hover.
    reset: old === null ? reset : { kind: 'old', text: agoText(now - old), title: reset?.title ?? '' },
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
  const said = (b: UsageBucket) => { const u = usedNow(b, now); return u === null ? pastWindowTitle(b.label) : shareTitle(b.label, u, approx) }
  const wide = fiveOut ? [judged, pie] : [pie]
  const perModel = shownBuckets(buckets, now, true).filter((b) => isModelBucket(b) && b.key !== pie.key)
  return {
    // A week past its reset is a grey pie with no figure (never 0%).
    week: { used, approx: used === null ? false : approx, band: used === null ? 'none' : ragFor(used), label: pie.label, title: [...wide, ...perModel].map(said).join(' · ') },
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
export function needsSignIn(item: Pick<LedgerItem, 'entry' | 'source' | 'auth' | 'registry'> & { row?: Pick<NonNullable<LedgerItem['row']>, 'signInLapsed'> }, now: number): boolean {
  const state = item.entry.state
  if (item.source !== 'profile') return state === 'sign-in' && !!item.registry && canOfferSignInAgain(item.registry)
  if (state === 'sign-in') return true
  if (state === 'parked' || state === 'off') return false
  // A Refresh found its stored sign-in lapsed (main keeps that until a
  // sign-in is written): Sign in is offered in Refresh's place.
  if (item.row?.signInLapsed === true) return true
  const auth = item.auth
  if (!auth) return false
  if (auth.credentialsMissing || auth.hasRefreshToken === false) return true
  const end = auth.refreshTokenExpiresAt
  return typeof end === 'number' && Number.isFinite(end) && end > 0 && end <= now
}

/**
 * Whether a card and its bar offer Refresh: in one of two states, on an
 * account that could be read now. An old reading (oldReadingAt, 2.1.3-beta.45):
 * no session open on it, its newest figure over 6 hours old, usable or used
 * up until a reset (a limit can start again early). Or "No reading since
 * reset" (owner, 12 Dec 2026): the window the account is judged by past its
 * reset with no newer reading, on an account that is usable and idle
 * (`ready`). Never read before counts as nothing to refresh, one that must
 * sign in first offers Sign in instead, and one main does not read
 * (`readable` false) offers nothing. Not while its own read runs (`busy`).
 * Both states are judged by the rules main reads by before it reads
 * (usage-labels.ts oldReading, and noReadingSinceReset over
 * sentinel-account-pick.ts judgedBucket), so the button is never offered where
 * main would read nothing.
 */
export function canRefresh(item: LedgerItem, now: number, busy = false): boolean {
  if (busy || needsSignIn(item, now)) return false
  if (item.source !== 'profile' && item.view?.readable === false) return false
  if (oldReadingAt(item, now) !== null) return true
  if (item.entry.state !== 'ready') return false
  if (cardUsage(item, now, false).figure.kind !== 'past') return false
  return noReadingSinceReset(judgedBucket(readingBuckets(item), now), now)
}
