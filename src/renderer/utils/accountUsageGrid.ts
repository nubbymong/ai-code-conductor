// The Account usage page as a grid (nubbymong/aicc_planning#445, the approved
// mockup v1; regrouped by #510, read as used by #507, projected by #509): each
// card's state and the figures it is sorted by, which group it falls in, which
// free account has the most room, the summary's counts, and the rule that the
// order only changes once the readings have settled. Pure: no React, no IPC,
// no store. The Accounts page (accounts/ledger.ts) builds an entry per line with
// `usageRowEntry` (a Claude Code profile's reading) or `accountViewEntry` (a
// registry account's provider-neutral view) and draws what `arrangeCards`
// gives back.
//
// Every figure here is the share USED (0-100), as the meters show it. A window
// whose reset time has passed reads 0% used: an account not used since has
// used none of its new window, so the page projects that without a request
// (#509). The windows are the ones the reading reports: an account with no 5h
// window is measured by its weekly one, never pushed down for lacking one.
import type { AccountUsage, UsageBucket } from '../../shared/usage-types'
import type { AccountView, ProviderAccountUsageView, ProviderId } from '../../shared/providers'
import { isProviderId } from '../../shared/providers/ids'
import { bucketPastReset, isModelBucket } from '../../shared/usage-labels'

// --- Sort and filter, kept per viewer in the saved settings ---

/** What the cards are sorted by: the room left in the tightest window the
 *  account reports (its 5h window, else its weekly one), the week, name, or
 *  the soonest reset still to come (planning #518; the owner, 4 Dec 2026:
 *  "Yes then you have a good numeric people can ordeer by if they wish").
 *  The saved keys are kept as they were ('5h' is the room sort). */
export type UsageSortKey = '5h' | 'weekly' | 'name' | 'reset'
export const USAGE_SORT_KEYS: readonly UsageSortKey[] = ['5h', 'weekly', 'name', 'reset']
export const USAGE_SORT_LABEL: Readonly<Record<UsageSortKey, string>> = Object.freeze({
  '5h': 'Room',
  weekly: 'Weekly',
  name: 'Name',
  reset: 'Resets soonest',
})
export const DEFAULT_USAGE_SORT: UsageSortKey = '5h'

/** A saved sort, read: anything that is not one of the keys is the default. */
export function resolveUsageSort(value: unknown): UsageSortKey {
  return (USAGE_SORT_KEYS as readonly unknown[]).includes(value) ? (value as UsageSortKey) : DEFAULT_USAGE_SORT
}

/** Which provider's cards show: every one, or one provider's. */
export type UsageProviderFilter = 'all' | ProviderId

/** A saved filter, read against the providers the page shows. A provider the
 *  page does not show now (switched off), or a page that shows one provider
 *  only (it draws no filter then), is All. The saved value itself is left as
 *  it is, so turning the provider back on brings the choice back. */
export function resolveUsageProviderFilter(value: unknown, shown: readonly ProviderId[]): UsageProviderFilter {
  return shown.length > 1 && isProviderId(value) && shown.includes(value) ? value : 'all'
}

/** Whether a filter shows a provider's cards. */
export function filterShows(filter: UsageProviderFilter, providerId: ProviderId): boolean {
  return filter === 'all' || filter === providerId
}

/** The entries a filter keeps, in their order. */
export function filterEntries<T extends { providerId: ProviderId }>(entries: readonly T[], filter: UsageProviderFilter): T[] {
  return entries.filter((e) => filterShows(filter, e.providerId))
}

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

/** The share of a bucket used now: 0 once its reset time has passed (#509:
 *  the account has used none of its new window since, as far as the page
 *  knows; nothing was read), else its reading. */
export function usedNow(bucket: Pick<UsageBucket, 'percent' | 'resetsAt'>, now: number): number {
  return bucketPastReset(bucket, now) ? 0 : percentUsed(bucket)
}

/** The share of a group's account-wide window used now, or null when the
 *  reading reports no such window (or an unreadable figure for it). */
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
 * There is no Refreshing state: the page never reads an account itself
 * (#509), so a card shows its last reading until main has a newer one.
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
  /** The name the card leads with (sorting by name reads it). */
  name: string
  state: UsageCardState
  /** A session is open on the account now (In use), whatever its state. */
  inUse: boolean
  /** The share of the 5h window used now, 0-100; null when the reading
   *  reports no 5h window. */
  fiveHourUsed: number | null
  /** The share of the week used now; null when it reports no weekly window. */
  weeklyUsed: number | null
  /** When an `out` card's window comes back (ISO); null otherwise or unknown. */
  backAt: string | null
  /** When the soonest of its account-wide windows still to come resets (ms;
   *  a used-up one's, when it is back: soonestResetWindow), for the Resets
   *  soonest sort. A time, not a countdown, so the page's clock ticking
   *  never changes an entry (the sort moves lines only when the readings
   *  do). Null when none is ahead, or when the line shows no meters (to sign
   *  in, parked, off, nothing read). */
  nextReset: number | null
}

/** The states whose line shows its meters, and so its resets. */
const SHOWS_RESETS: ReadonlySet<UsageCardState> = new Set<UsageCardState>(['ready', 'in-use', 'out'])

function entryOf(providerId: ProviderId, id: string, name: string, state: UsageCardState, inUse: boolean, buckets: readonly UsageBucket[] | null, now: number): UsageGridEntry {
  const used = state === 'out' && buckets ? usedUpWindow(buckets, now) : null
  const next = buckets && SHOWS_RESETS.has(state) ? soonestResetWindow(buckets, now) : null
  return {
    key: `${providerId}:${id}`,
    providerId,
    name,
    state,
    inUse,
    fiveHourUsed: buckets ? windowUsed(buckets, 'session', now) : null,
    weeklyUsed: buckets ? windowUsed(buckets, 'weekly', now) : null,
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

/** The window a sort measures room by: the week for Weekly, else the tightest
 *  window the account reports (a sort by name, or by the soonest reset, keeps
 *  that for the summary and the bold meter). */
export function roomWindow(sort: UsageSortKey): 'tightest' | 'weekly' {
  return sort === 'weekly' ? 'weekly' : 'tightest'
}

/** The share used of the window a sort measures room by: for the room sort,
 *  the 5h window when the reading reports one, else the weekly one. */
export function roomUsed(e: Pick<UsageGridEntry, 'fiveHourUsed' | 'weeklyUsed'>, room: 'tightest' | 'weekly'): number | null {
  return room === 'weekly' ? e.weeklyUsed : (e.fiveHourUsed ?? e.weeklyUsed)
}

/** The other window, the tie-break: the week after the tightest, the tightest after the week. */
function otherUsed(e: UsageGridEntry, room: 'tightest' | 'weekly'): number | null {
  return room === 'weekly' ? (e.fiveHourUsed ?? null) : (e.fiveHourUsed === null ? null : e.weeklyUsed)
}

/** Less used first (more room); no figure after every figure. */
function byRoom(a: number | null, b: number | null): number {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a - b
}

/** Sooner first; no time after every time. */
function bySoonest(a: number | null, b: number | null): number {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a - b
}

const NAMES = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

/**
 * The entries in a sort's order. By room: the usable first, then out, to sign
 * in and parked; within a rank, the least used of the sorted window (the most
 * room), then the least of the other. By name: A to Z, ignoring case. By the
 * soonest reset: the earliest still to come of each line's account-wide
 * windows first (a used-up one by when it is back), lines with none last,
 * ties by name. Ties left after that keep the order the entries came in
 * (the list's own order), always.
 */
export function sortEntries(entries: readonly UsageGridEntry[], sort: UsageSortKey): UsageGridEntry[] {
  const indexed = entries.map((e, i) => ({ e, i }))
  if (sort === 'name') {
    indexed.sort((x, y) => NAMES.compare(x.e.name, y.e.name) || x.i - y.i)
  } else if (sort === 'reset') {
    indexed.sort((x, y) => bySoonest(x.e.nextReset, y.e.nextReset) || NAMES.compare(x.e.name, y.e.name) || x.i - y.i)
  } else {
    const room = roomWindow(sort)
    indexed.sort((x, y) =>
      stateRank(x.e.state) - stateRank(y.e.state)
      || byRoom(roomUsed(x.e, room), roomUsed(y.e, room))
      || byRoom(otherUsed(x.e, room), otherUsed(y.e, room))
      || x.i - y.i)
  }
  return indexed.map((x) => x.e)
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

export const BAND_TITLE: Readonly<Record<UsageBandId, string>> = Object.freeze({
  'in-use': 'In use',
  free: 'Not in use',
  not: 'Not usable now',
})

/**
 * Which group a card falls in: In use (a session is open on it now, even
 * when it is used up: it is what is running), Not in use (free to start a
 * session on), or Not usable now (out until a reset, signed out, parked, or
 * its provider off).
 */
export function bandOf(e: Pick<UsageGridEntry, 'state' | 'inUse'>): UsageBandId {
  if (e.state === 'parked' || e.state === 'off' || e.state === 'sign-in') return 'not'
  if (e.inUse) return 'in-use'
  if (e.state === 'out') return 'not'
  return 'free'
}

/** A group's note: one short line, in used words, never naming a window. */
export function bandNote(id: UsageBandId, sort: UsageSortKey): string {
  if (id === 'in-use') return 'a session is open on it now'
  if (id === 'free') return sort === 'name' ? 'free to start on, A to Z' : sort === 'reset' ? 'free to start on, soonest reset first' : 'free to start on, most room first'
  return 'out until a reset, signed out or parked'
}

/** Sorted entries in their groups, in the sort's order within each. An empty
 *  group is left out. */
export function bandEntries(sorted: readonly UsageGridEntry[], sort: UsageSortKey): UsageBand[] {
  if (sorted.length === 0) return []
  const groups: Record<UsageBandId, UsageGridEntry[]> = { 'in-use': [], free: [], not: [] }
  for (const e of sorted) groups[bandOf(e)].push(e)
  const out: UsageBand[] = []
  for (const id of ['in-use', 'free', 'not'] as const) {
    if (groups[id].length) out.push({ id, title: BAND_TITLE[id], note: bandNote(id, sort), entries: groups[id] })
  }
  return out
}

/** The free account with the most room for a sort's window: the first, in a
 *  sort by it, that is ready, not in use, and has a figure for it. A sort by
 *  name or by the soonest reset measures room as Room does. */
export function mostRoom(entries: readonly UsageGridEntry[], sort: UsageSortKey): UsageGridEntry | null {
  const by: UsageSortKey = sort === 'weekly' ? 'weekly' : '5h'
  const room = roomWindow(by)
  return sortEntries(entries, by).find((e) => e.state === 'ready' && bandOf(e) === 'free' && roomUsed(e, room) !== null) ?? null
}

/** The summary line's details after the name: ", 9% of 5h and 36% of the
 *  week used." (the sorted window first; a window the account does not
 *  report is not named). `approx`: the account's line marks its figures as
 *  an estimate, and so does the summary: ", ~0% of 5h and ~18% of the week
 *  used." (nubbymong/aicc_planning#517). */
export function mostRoomDetail(best: UsageGridEntry, sort: UsageSortKey, approx = false): string {
  const mark = approx ? '~' : ''
  const h = best.fiveHourUsed !== null ? `${mark}${best.fiveHourUsed}% of 5h` : null
  const w = best.weeklyUsed !== null ? `${mark}${best.weeklyUsed}% of the week` : null
  const parts = (roomWindow(sort) === 'weekly' ? [w, h] : [h, w]).filter((p): p is string => p !== null)
  return `, ${parts.join(' and ')} used.`
}

export interface UsageCounts {
  /** A session open on it (In use), used up or not. */
  inUse: number
  /** Free to start on (Not in use). */
  free: number
  /** Out until a reset, not in use. */
  out: number
  /** The soonest an `out` card comes back (ISO); null with none known. */
  firstBack: string | null
  signIn: number
  parked: number
}

/** The summary's counts. */
export function countStates(entries: readonly UsageGridEntry[]): UsageCounts {
  const c: UsageCounts = { inUse: 0, free: 0, out: 0, firstBack: null, signIn: 0, parked: 0 }
  for (const e of entries) {
    const band = bandOf(e)
    if (band === 'in-use') c.inUse++
    else if (band === 'free') c.free++
    else if (e.state === 'sign-in') c.signIn++
    else if (e.state === 'parked') c.parked++
    else if (e.state === 'out') {
      c.out++
      const t = e.backAt ? Date.parse(e.backAt) : NaN
      if (Number.isFinite(t) && (c.firstBack === null || t < Date.parse(c.firstBack))) c.firstBack = e.backAt
    }
  }
  return c
}

// --- Settle, then sort ---

export interface UsageArrangement {
  /** The groups in order, each with its cards in order. Empty before the
   *  first settle. */
  bands: UsageBand[]
  /** Cards with no place yet, after the groups in the list's own order: every
   *  card before the first settle, and one that appeared during a load. */
  unplaced: UsageGridEntry[]
  /** The free card with the most room; null before the first settle or with none. */
  best: UsageGridEntry | null
}

/**
 * Where each card goes. The cards are placed by `basis`, the entries as they
 * stood when the readings last settled, never by the readings arriving now:
 * while a load runs every card keeps its place (its meters fill in where it
 * is), and the sort is applied once the load has settled and the page passes
 * the settled entries as the new basis. With no basis yet (the first load),
 * every card is drawn at once in the list's own order. A sort or filter
 * chosen during a load applies at once, to the basis's figures. The page
 * filters both lists the same way before it calls this.
 */
export function arrangeCards(live: readonly UsageGridEntry[], basis: readonly UsageGridEntry[] | null, sort: UsageSortKey): UsageArrangement {
  if (!basis) return { bands: [], unplaced: [...live], best: null }
  const liveKeys = new Set(live.map((e) => e.key))
  const placed = basis.filter((e) => liveKeys.has(e.key))
  const placedKeys = new Set(placed.map((e) => e.key))
  return {
    bands: bandEntries(sortEntries(placed, sort), sort),
    unplaced: live.filter((e) => !placedKeys.has(e.key)),
    best: mostRoom(placed, sort),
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
