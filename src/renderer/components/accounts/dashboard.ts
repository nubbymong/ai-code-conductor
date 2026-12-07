// The Accounts dashboard's pure rules (2.1.3-beta.31,
// nubbymong/aicc_planning#534, plan 3.1): which lines a context shows, what
// an overview tile counts and draws, a throwaway's days-left mark, and the
// add mode's defaults. No React, no IPC, no store.
//
// Every count reads the band (accountUsageGrid.ts bandOf) of the merged
// in-use (ledger.ts withDashboard): the tile's "N available now", the
// Availability context and "Hide in use" agree with the line's pill.
import { throwawayDaysLeft } from '../../../shared/account-types'
import { accountMatchesView, type AccountContext, type AccountView as SavedView } from '../../../shared/account-views'
import { IDENTITY_COLOR_KEYS, type IdentityColorKey } from '../../../shared/identity-colors'
import type { ProviderId } from '../../../shared/providers'
import { bandOf, type UsageBandId } from '../../utils/accountUsageGrid'
import { THROWAWAY_RED_DAYS, THROWAWAY_SHOWN_DAYS, TILE_COLUMN_MAX_PX, TILE_SLOT_MAX_PX, TILE_SLOT_MIN_PX } from './layout'
import type { LedgerItem } from './ledger'

/** The saved view a context names, when it names one that is saved. */
export function contextView(context: AccountContext, views: readonly SavedView[]): SavedView | undefined {
  return context.kind === 'view' ? views.find((v) => v.id === context.viewId) : undefined
}

/**
 * Whether a context shows a line. The pressed tile keeps its provider's
 * lines only. Availability shows the available and in-use lines ("Hide in
 * use" leaves the in-use ones out); All shows every line; a saved view shows
 * the lines all its rules hold for (a view no longer saved shows every line).
 * `editing`: the rules being built in the bar, shown as they are built.
 */
export function contextShows(item: Pick<LedgerItem, 'providerId' | 'entry' | 'subject'>, context: AccountContext, views: readonly SavedView[], today: string, editing?: Pick<SavedView, 'rules'> | null): boolean {
  if (context.providerId && item.providerId !== context.providerId) return false
  if (editing) return accountMatchesView(item.subject, editing, today)
  if (context.kind === 'all') return true
  if (context.kind === 'view') {
    const view = contextView(context, views)
    return view ? accountMatchesView(item.subject, view, today) : true
  }
  const band = bandOf(item.entry)
  if (band === 'not') return false
  return !(context.hideInUse && band === 'in-use')
}

/** One column of a tile's chart. */
export interface TileColumn {
  key: string
  name: string
  band: UsageBandId
  /** What is left of its week now, 0 to 100, or null with no reading of it. */
  left: number | null
}

export interface TileStats {
  providerId: ProviderId
  /** Its accounts that are Available now. */
  available: number
  columns: TileColumn[]
}

/** A provider's tile: how many of its accounts are available now, and one
 *  column per account, as tall as the share of its week that is left. */
export function tileStats(items: readonly LedgerItem[], providerId: ProviderId): TileStats {
  const mine = items.filter((i) => i.providerId === providerId)
  return {
    providerId,
    available: mine.filter((i) => bandOf(i.entry) === 'free').length,
    columns: mine.map((i) => ({ key: i.key, name: i.name, band: bandOf(i.entry), left: i.entry.weeklyUsed === null ? null : Math.max(0, Math.min(100, 100 - i.entry.weeklyUsed)) })),
  }
}

/** "N available now". */
export function availableWords(n: number): string {
  return `${n} available now`
}

/** The slot every tile's columns sit in (the same in every tile): as wide as
 *  lets the tile with the most accounts fit `chartPx`, between
 *  TILE_SLOT_MIN_PX and TILE_SLOT_MAX_PX; the column is half of it, at most
 *  TILE_COLUMN_MAX_PX. */
export function tileSlot(mostAccounts: number, chartPx: number): { slot: number; column: number } {
  const n = Math.max(1, mostAccounts)
  const slot = Math.max(TILE_SLOT_MIN_PX, Math.min(TILE_SLOT_MAX_PX, Math.floor(chartPx / n)))
  return { slot, column: Math.max(2, Math.min(TILE_COLUMN_MAX_PX, Math.floor(slot / 2))) }
}

/** A throwaway's mark on its line: its days left, from THROWAWAY_SHOWN_DAYS
 *  out, red from THROWAWAY_RED_DAYS (open point 6); null further out, with no
 *  day entered, or for an account that is not a throwaway. A day passed
 *  says it has dropped to the free plan. */
export function throwawayMark(item: Pick<LedgerItem, 'throwaway' | 'throwawayUntil'>, today: string): { text: string; title: string; red: boolean } | null {
  if (!item.throwaway || !item.throwawayUntil) return null
  const left = throwawayDaysLeft(item.throwawayUntil, today)
  if (left === null || left > THROWAWAY_SHOWN_DAYS) return null
  if (left <= 0) return { text: 'Free plan', title: 'The day it drops to the free plan has come', red: true }
  return { text: `${left}d left`, title: `${left} ${left === 1 ? 'day' : 'days'} until it drops to the free plan`, red: left <= THROWAWAY_RED_DAYS }
}

/** The colour the add mode picks first: the first no account uses, else the
 *  first (with more accounts than colours, colours repeat: open point 7). */
export function firstUnusedColour(used: ReadonlySet<string>): IdentityColorKey {
  return IDENTITY_COLOR_KEYS.find((k) => !used.has(k)) ?? IDENTITY_COLOR_KEYS[0]
}

/** A new saved view's id (ACCOUNT_VIEW_ID_RE). */
export function newViewId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return `v-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}
