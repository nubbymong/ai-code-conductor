// The Account usage page as a grid (the approved
// mockup v1; regrouped by #510, read as used by #507, projected by #509): each
// card's state and the figures it is ordered by, which group it falls in, and
// the rule that the order only changes once the readings have settled. 2.1.3-beta.31 (#534):
// the Accounts dashboard has no Sort or Provider control (contexts and the
// overview's tiles take their place), so the order within a group is always
// the room order, and the group "Not in use" is "Available". Pure: no React, no IPC,
// no store. The Accounts page (accounts/ledger.ts) builds an entry per line with
// `usageRowEntry` (a Claude Code profile's reading) or `accountViewEntry` (a
// registry account's provider-neutral view) and draws what `arrangeCards`
// gives back.
//
// Every figure here is the share USED (0-100), as the meters show it. A window
// whose reset time has passed has no known figure: null, never 0 (the shared
// rule, shared/usage-labels.ts usedNow; owner, 12 Dec 2026). Nothing read
// since says how much of the new window is used, so it reads "No reading
// since reset" and sorts after every known figure. The windows are the ones
// the reading reports: an account with no 5h window is measured by its weekly
// one, never pushed down for lacking one.
import type { AccountUsage, UsageBucket } from '../../shared/usage-types'
import type { AccountView, ProviderAccountUsageView, ProviderId } from '../../shared/providers'
import { bucketPastReset, isModelBucket, usedNow } from '../../shared/usage-labels'

/** The shared rule (usage-labels.ts usedNow), here where the page's code
 *  has always taken it. */
export { usedNow }

// --- A card's state ---

export type UsageCardState =
  /** Usable, with a reading. */
  | 'ready'
  /** A session is open on it: read live from that session. */
  | 'in-use'
  /** Usable as far as the page knows, with no figure to show: no reading
   *  yet, billed per token, no limits reported, or a read that failed. */
  | 'unread'
  /** No reading yet, and one is on its way (the first load only). */
  | 'pending'
  /** An account-wide window is used up until its reset. */
  | 'out'
  /** Its sign-in has run out: Sign in again. */
  | 'sign-in'
  /** Parked (inactive): never polled. */
  | 'parked'
  /** Its provider is off: nothing of it was read. */
  | 'off'

const USABLE: ReadonlySet<UsageCardState> = new Set<UsageCardState>(['ready', 'in-use', 'unread', 'pending'])

/** Whether a card in this state can be used now. */
export function isUsableState(state: UsageCardState): boolean {
  return USABLE.has(state)
}

/** The order of the states in a sort by room: the usable ones, then out
 *  until a reset, then to sign in, then parked (the mockup's order). */
export function stateRank(state: UsageCardState): number {
  if (isUsableState(state)) return 0
  if (state === 'out') return 1
  if (state === 'sign-in') return 2
  return 3
}

/** The account-wide window of a group (`session` is the 5h window, `weekly`
 *  the week): the first bucket of that group that is not a per-model one.
 *  Buckets are discovered from each reading, never a fixed list. */
export function mainWindow(buckets: readonly UsageBucket[], group: 'session' | 'weekly'): UsageBucket | null {
  return buckets.find((b) => b.group === group && !isModelBucket(b)) ?? null
}

/** The share of a bucket used, 0-100, whole. */
export function percentUsed(bucket: Pick<UsageBucket, 'percent'>): number {
  return Math.round(Math.min(100, Math.max(0, bucket.percent)))
}

/** The share of a group's account-wide window used now, or null when the
 *  reading reports no such window (or an unreadable figure for it), or when
 *  that window is past its reset (usedNow: not known). */
export function windowUsed(buckets: readonly UsageBucket[], group: 'session' | 'weekly', now: number): number | null {
  const b = mainWindow(buckets, group)
  if (!b || !Number.isFinite(b.percent)) return null
  return usedNow(b, now)
}

/** The account-wide window that is used up with its reset still ahead, 5h
 *  first: the card is out until it comes back. Null when none is. A per-model
 *  bucket used up leaves the account's other models, so it is not one. */
export function usedUpWindow(buckets: readonly UsageBucket[], now: number): UsageBucket | null {
  for (const group of ['session', 'weekly'] as const) {
    const b = mainWindow(buckets, group)
    if (b && Number.isFinite(b.percent) && b.percent >= 100 && !bucketPastReset(b, now)) return b
  }
  return null
}

/** The account-wide window (5h or weekly) that resets soonest, its reset
 *  still to come; a used-up one's reset is when it is back. Null when
 *  neither has one ahead (none reported, none readable, or both past). A
 *  tie goes to the 5h window. */
export function soonestResetWindow(buckets: readonly UsageBucket[], now: number): UsageBucket | null {
  let soonest: UsageBucket | null = null
  let soonestAt = Infinity
  for (const group of ['session', 'weekly'] as const) {
    const b = mainWindow(buckets, group)
    const at = b?.resetsAt ? Date.parse(b.resetsAt) : NaN
    if (b && Number.isFinite(at) && at > now && at < soonestAt) { soonest = b; soonestAt = at }
  }
  return soonest
}

/** Whether a Claude Code profile has a session open on it now: the card's In
 *  use (its reading says so; a parked account never is). */
export function usageRowInUse(row: AccountUsage | undefined, active: boolean): boolean {
  return active && row?.status !== 'inactive' && row?.active !== false && row?.inSession === true
}

/**
 * A Claude Code profile's card state, from the verdicts the app already has:
 * the profile's active flag and its reading (`status`, `inSession`). "Sign in
 * again" is the reading's own `needs-login` verdict and nothing else: when
 * that verdict is set is decided in main (usage/account-usage.ts), not here.
 * There is no Refreshing state here: the page asks for a read only through
 * Refresh, offered where cards.ts canRefresh says (a reading more than 6
 * hours old, or No reading since reset; main decides whether it reads), and
 * while that runs the card draws its pending figure; else a card shows its
 * last reading until main has a newer one.
 */
export function usageRowState(
  row: AccountUsage | undefined,
  opts: { active: boolean; now: number; loading: boolean },
): UsageCardState {
  if (!opts.active || row?.status === 'inactive' || row?.active === false) return 'parked'
  if (!row) return opts.loading ? 'pending' : 'unread'
  if (row.status === 'off') return 'off'
  if (row.status === 'needs-login') return 'sign-in'
  if (row.status === 'ok' && usedUpWindow(row.buckets, opts.now)) return 'out'
  if (row.inSession) return 'in-use'
  if (row.status === 'ok' && row.buckets.length > 0) return 'ready'
  return 'unread'
}

/** A registry account's card state, from its lifecycle and its usage view. */
export function accountViewState(
  account: Pick<AccountView, 'lifecycle'>,
  view: ProviderAccountUsageView | undefined,
  opts: { now: number; loading: boolean },
): UsageCardState {
  if (account.lifecycle === 'inactive' || view?.status === 'inactive') return 'parked'
  if (!view) return opts.loading ? 'pending' : 'unread'
  if (view.status === 'not-signed-in') return 'sign-in'
  if (view.status !== 'ok') return 'unread'
  if (usedUpWindow(view.buckets, opts.now)) return 'out'
  if (view.source === 'live') return 'in-use'
  return view.buckets.length > 0 ? 'ready' : 'unread'
}

/** Whether a registry account has a session open on it now: its view is an
 *  open session's (Codex's own in-use signal). */
export function accountViewInUse(account: Pick<AccountView, 'lifecycle'>, view: ProviderAccountUsageView | undefined): boolean {
  return account.lifecycle !== 'inactive' && view?.status === 'ok' && view.source === 'live'
}

// --- Entries ---

/** One card as the grid places it. */
export interface UsageGridEntry {
  /** Unique across providers: `<provider>:<id>`. */
  key: string
  providerId: ProviderId
  /** The name the card leads with. */
  name: string
  state: UsageCardState
  /** A session is open on the account now (In use), whatever its state. */
  inUse: boolean
  /** The share of the 5h window used now, 0-100; null when the reading
   *  reports no 5h window, or that window is past its reset (not known). */
  fiveHourUsed: number | null
  /** The share of the week used now; null when it reports no weekly window,
   *  or that window is past its reset (not known). */
  weeklyUsed: number | null
  /** Its weekly window is there and past its reset: the week is not known
   *  ("No reading since reset"), which is not the same as no weekly window,
   *  so the order never falls back to the 5h window for it. Absent: not so. */
  weeklyPastReset?: true
  /** When an `out` card's window comes back (ISO); null otherwise or unknown. */
  backAt: string | null
  /** When the soonest of its account-wide windows still to come resets (ms;
   *  a used-up one's, when it is back: soonestResetWindow). A time, not a
   *  countdown, so the page's clock ticking never changes an entry. Null when
   *  none is ahead, or when the line shows no figures (to sign in, inactive,
   *  off, nothing read). */
  nextReset: number | null
}

/** The states whose line shows its meters, and so its resets. */
const SHOWS_RESETS: ReadonlySet<UsageCardState> = new Set<UsageCardState>(['ready', 'in-use', 'out'])

function entryOf(providerId: ProviderId, id: string, name: string, state: UsageCardState, inUse: boolean, buckets: readonly UsageBucket[] | null, now: number): UsageGridEntry {
  const used = state === 'out' && buckets ? usedUpWindow(buckets, now) : null
  const next = buckets && SHOWS_RESETS.has(state) ? soonestResetWindow(buckets, now) : null
  const week = buckets ? mainWindow(buckets, 'weekly') : null
  return {
    key: `${providerId}:${id}`,
    providerId,
    name,
    state,
    inUse,
    fiveHourUsed: buckets ? windowUsed(buckets, 'session', now) : null,
    weeklyUsed: buckets ? windowUsed(buckets, 'weekly', now) : null,
    ...(week && Number.isFinite(week.percent) && bucketPastReset(week, now) ? { weeklyPastReset: true as const } : {}),
    backAt: used && used.resetsAt ? used.resetsAt : null,
    nextReset: next ? Date.parse(next.resetsAt) : null,
  }
}

/** A Claude Code profile's entry. Its figures are those of an `ok` reading. */
export function usageRowEntry(
  providerId: ProviderId,
  profileId: string,
  name: string,
  row: AccountUsage | undefined,
  opts: { active: boolean; now: number; loading: boolean },
): UsageGridEntry {
  const state = usageRowState(row, opts)
  return entryOf(providerId, profileId, name, state, usageRowInUse(row, opts.active), row && row.status === 'ok' ? row.buckets : null, opts.now)
}

/** A registry account's entry. A signed-out view's last-seen bars count too. */
export function accountViewEntry(
  account: Pick<AccountView, 'id' | 'providerId' | 'lifecycle'>,
  name: string,
  view: ProviderAccountUsageView | undefined,
  opts: { now: number; loading: boolean },
): UsageGridEntry {
  const state = accountViewState(account, view, opts)
  const shown = view && (view.status === 'ok' || view.status === 'not-signed-in') ? view.buckets : null
  return entryOf(account.providerId, account.id, name, state, accountViewInUse(account, view), shown, opts.now)
}

// --- Sorting, groups and the most room ---

/** The share used of the window room is measured by: the 5h window when the
 *  reading reports one, else the weekly one. */
export function roomUsed(e: Pick<UsageGridEntry, 'fiveHourUsed' | 'weeklyUsed'>): number | null {
  return e.fiveHourUsed ?? e.weeklyUsed
}

/** The other window, the tie-break: the week after the 5h window. */
function otherUsed(e: UsageGridEntry): number | null {
  return e.fiveHourUsed === null ? null : e.weeklyUsed
}

/** Less used first (more room); no figure after every figure. */
function byRoom(a: number | null, b: number | null): number {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a - b
}

/**
 * The entries in the room order: the usable first, then out, to sign in and
 * parked; within a rank, the least used of the tightest window the account
 * reports (the most room), then the least of the week. Ties left after that
 * keep the order the entries came in (the list's own order), always.
 */
export function sortEntries(entries: readonly UsageGridEntry[]): UsageGridEntry[] {
  return entries
    .map((e, i) => ({ e, i }))
    .sort((x, y) =>
      stateRank(x.e.state) - stateRank(y.e.state)
      || byRoom(roomUsed(x.e), roomUsed(y.e))
      || byRoom(otherUsed(x.e), otherUsed(y.e))
      || x.i - y.i)
    .map((x) => x.e)
}

/** The page's groups (#510), in their order. */
export type UsageBandId = 'in-use' | 'free' | 'not'

export interface UsageBand {
  id: UsageBandId
  title: string
  /** The line beside the title. */
  note: string
  entries: UsageGridEntry[]
}

/** 2.1.3-beta.31 (#534): "Not in use" is "Available", as the Availability
 *  context and the overview's "N available now" say it. */
export const BAND_TITLE: Readonly<Record<UsageBandId, string>> = Object.freeze({
  'in-use': 'In use',
  free: 'Available',
  not: 'Not usable now',
})

/**
 * Which group a card falls in: In use (a session is open on it now, even
 * when it is used up: it is what is running), Available (free to start a
 * session on), or Not usable now (out until a reset, signed out, inactive,
 * or its provider off).
 */
export function bandOf(e: Pick<UsageGridEntry, 'state' | 'inUse'>): UsageBandId {
  if (e.state === 'parked' || e.state === 'off' || e.state === 'sign-in') return 'not'
  if (e.inUse) return 'in-use'
  if (e.state === 'out') return 'not'
  return 'free'
}

/** A group's note: one short line, in used words, never naming a window. */
export function bandNote(id: UsageBandId): string {
  if (id === 'in-use') return 'a session is running on it now'
  if (id === 'free') return 'free to start on, most room first'
  return 'out until a reset, signed out or inactive'
}

/** Sorted entries in their groups, in their order within each. An empty
 *  group is left out. */
export function bandEntries(sorted: readonly UsageGridEntry[]): UsageBand[] {
  if (sorted.length === 0) return []
  const groups: Record<UsageBandId, UsageGridEntry[]> = { 'in-use': [], free: [], not: [] }
  for (const e of sorted) groups[bandOf(e)].push(e)
  const out: UsageBand[] = []
  for (const id of ['in-use', 'free', 'not'] as const) {
    if (groups[id].length) out.push({ id, title: BAND_TITLE[id], note: bandNote(id), entries: groups[id] })
  }
  return out
}

// --- Settle, then order ---

export interface UsageArrangement {
  /** The groups in order, each with its cards in order. Empty before the
   *  first settle. */
  bands: UsageBand[]
  /** Cards with no place yet, after the groups in the list's own order: every
   *  card before the first settle, and one that appeared during a load. */
  unplaced: UsageGridEntry[]
}

/**
 * Where each card goes. The cards are placed by `basis`, the entries as they
 * stood when the readings last settled, never by the readings arriving now:
 * while a load runs every card keeps its place (its figures fill in where it
 * is), and the order is applied once the load has settled and the page passes
 * the settled entries as the new basis. With no basis yet (the first load),
 * every card is drawn at once in the list's own order. The page applies its
 * context to both lists the same way before it calls this.
 */
export function arrangeCards(live: readonly UsageGridEntry[], basis: readonly UsageGridEntry[] | null): UsageArrangement {
  if (!basis) return { bands: [], unplaced: [...live] }
  const liveKeys = new Set(live.map((e) => e.key))
  const placed = basis.filter((e) => liveKeys.has(e.key))
  const placedKeys = new Set(placed.map((e) => e.key))
  return {
    bands: bandEntries(sortEntries(placed)),
    unplaced: live.filter((e) => !placedKeys.has(e.key)),
  }
}

/** "4:32" (or "1:04:32" past an hour): the time until `until`, for the rate
 *  limit countdown; "0:00" once it has come. */
export function countdownText(until: number, now: number): string {
  const total = Math.max(0, Math.ceil((until - now) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
