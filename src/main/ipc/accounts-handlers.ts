// src/main/ipc/accounts-handlers.ts
//
// 2.1.3-beta.31 (nubbymong/aicc_planning#534; plan section 3.1, lane L1): the
// Accounts dashboard's three channels (shared/ipc-channels.ts ACCOUNTS_*),
// the accounts IPC handler file. Each answers the app's own window only
// (trusted-sender.ts); each takes and answers ids, days and figures, never a
// credential (#320 A13).
//
//  - accounts:usage-history: each account's kept usage history
//    (usage/usage-history.ts). Cached data only: no network, no credential.
//  - accounts:set-throwaway: mark an account of either store a throwaway,
//    with its day, or clear the mark; written beside the rename and colour
//    writes of its store (account-profiles.ts setProfileThrowaway,
//    provider-accounts.ts setRegistryThrowaway).
//  - accounts:sessions: the app's own record of the sessions it started and
//    the account each runs on (session-accounts.ts). Asking for it also lists
//    This computer (the Machines page's status of the session helper), after
//    the answer, so a closed tab's entry whose session ended there goes.
//  - accounts:usage-refresh: one account's usage read now, on the user's
//    Refresh (usage/account-usage.ts readUsageOnAsk decides all of it).
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { isCalendarDay, type AccountUsageHistory, type SessionAccountEntry, type SetThrowawayResult } from '../../shared/account-types'
import { isValidProfileId } from '../../shared/profile-id'
import { isOpaqueId } from '../../shared/providers/ids'
import type { MachineStatus } from '../../shared/machines'
import { appWindowSender } from './trusted-sender'
import { answer, getMachinesSource, MACHINES_STATUS_TIMEOUT_MS } from './machines-handlers'
import { usageHistory } from '../usage/usage-history'
import { readUsageOnAsk } from '../usage/account-usage'
import type { UsageRefreshResult } from '../../shared/usage-types'
import { noteThisComputerListing, sessionAccountEntries } from '../session-accounts'
import { ProfilesUnreadableError, PROFILES_UNREADABLE, setProfileThrowaway, type ThrowawayMark } from '../account-profiles'
import { setRegistryThrowaway } from '../provider-accounts'
import { logWarn } from '../debug-logger'

const UNTRUSTED = { ok: false, code: 'untrusted-sender', error: 'That request was not accepted.' } as const
/** A request that is not one this channel takes. */
export const THROWAWAY_INVALID = 'That change was not understood, so nothing was changed.'
const NOT_FOUND = 'That account is not on this computer.'
const REQUEST_KEYS = new Set(['source', 'id', 'throwaway', 'throwawayUntil'])

/** A set-throwaway request as it was sent, checked: the store, the id in
 *  that store's shape, the mark, and a day only with the mark and only a day
 *  a calendar has. Null for anything else (an extra key included). */
export function throwawayRequestOf(raw: unknown): { source: 'profile' | 'registry'; id: string; mark: ThrowawayMark } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (Object.keys(r).some((k) => !REQUEST_KEYS.has(k))) return null
  if (r.source === 'profile' ? !isValidProfileId(r.id) : r.source === 'registry' ? !isOpaqueId(r.id, 'account') : true) return null
  if (typeof r.throwaway !== 'boolean') return null
  if (r.throwawayUntil !== undefined && (!r.throwaway || !isCalendarDay(r.throwawayUntil))) return null
  const mark: ThrowawayMark = r.throwaway
    ? { throwaway: true, ...(r.throwawayUntil !== undefined ? { throwawayUntil: r.throwawayUntil as string } : {}) }
    : { throwaway: false }
  return { source: r.source as 'profile' | 'registry', id: r.id as string, mark }
}

/** Write one account's mark, by its store. */
export function setThrowaway(raw: unknown): SetThrowawayResult {
  const req = throwawayRequestOf(raw)
  if (!req) return { ok: false, error: THROWAWAY_INVALID }
  try {
    if (req.source === 'registry') return setRegistryThrowaway(req.id, req.mark)
    return setProfileThrowaway(req.id, req.mark) ? { ok: true } : { ok: false, error: NOT_FOUND }
  } catch (err) {
    if (err instanceof ProfilesUnreadableError) {
      logWarn(`[accounts] a throwaway mark was refused: ${err.message}`)
      return { ok: false, error: PROFILES_UNREADABLE }
    }
    logWarn(`[accounts] a throwaway mark was not written: ${err instanceof Error ? err.message : String(err)}`)
    return { ok: false, error: 'The change could not be saved. Try again.' }
  }
}

let listing: Promise<void> | null = null

/** List This computer for the record, one listing at a time; a listing that
 *  fails or does not answer in time removes nothing. */
export function listThisComputerForRecord(): Promise<void> {
  listing ??= answer<MachineStatus | null>('accounts sessions listing', MACHINES_STATUS_TIMEOUT_MS, () => getMachinesSource().status(), () => null)
    .then((status) => noteThisComputerListing(status))
    .catch(() => undefined)
    .finally(() => { listing = null })
  return listing
}

export function registerAccountsHandlers(getWindow: () => BrowserWindow | null): void {
  const trusted = appWindowSender(getWindow)
  const handle = (channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, (e, ...args) => (trusted(e) ? fn(e, ...args) : UNTRUSTED))
  }

  handle(IPC.ACCOUNTS_USAGE_HISTORY, (): AccountUsageHistory[] => usageHistory().answer())

  handle(IPC.ACCOUNTS_SET_THROWAWAY, (_e, req): SetThrowawayResult => setThrowaway(req))

  handle(IPC.ACCOUNTS_SESSIONS, (): SessionAccountEntry[] => {
    const entries = sessionAccountEntries()
    void listThisComputerForRecord()
    return entries
  })

  handle(IPC.ACCOUNTS_USAGE_REFRESH, (_e, req): Promise<UsageRefreshResult> => readUsageOnAsk(req))
}
