// src/main/ipc/accounts-handlers.ts
//
// 2.1.3-beta.31 (plan section 3.1, lane L1): the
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
//
// 2.1.3-beta.37 (crash recovery, phase 2): each saved config's record of the
// account it last ran on (config-accounts.ts), ids only.
//  - accounts:config-accounts: the record.
//  - accounts:config-account-forget: a config's record is let go (the config
//    dialog's edit of its account). The one write a renderer can ask for: it
//    can make a config forget its last account, nothing more. No channel sets
//    an entry; main writes them at a launch it took.
//  - accounts:config-accounts-changed (main to the window): the record after
//    a change, only on a change.
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { isCalendarDay, type AccountUsageHistory, type ConfigAccountEntry, type ForgetConfigAccountRequest, type SessionAccountEntry, type SetThrowawayResult } from '../../shared/account-types'
import { isValidProfileId } from '../../shared/profile-id'
import { isOpaqueId, isProviderId, type ProviderId } from '../../shared/providers/ids'
import type { MachineStatus } from '../../shared/machines'
import { appWindowSender } from './trusted-sender'
import { answer, getMachinesSource, MACHINES_STATUS_TIMEOUT_MS } from './machines-handlers'
import { usageHistory } from '../usage/usage-history'
import { readUsageOnAsk } from '../usage/account-usage'
import type { UsageRefreshResult } from '../../shared/usage-types'
import { noteThisComputerListing, sessionAccountEntries } from '../session-accounts'
import { configAccountEntries, forgetConfigAccounts, onConfigAccountsChanged } from '../config-accounts'
import { ProfilesUnreadableError, PROFILES_UNREADABLE, setProfileThrowaway, type ThrowawayMark } from '../account-profiles'
import { setRegistryThrowaway } from '../provider-accounts'
import { logWarn } from '../debug-logger'
import { appSetupTokens, type SetupTokens } from '../setup-token'
import type { SetupTokensState } from '../../shared/setup-token'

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
export async function setThrowaway(raw: unknown): Promise<SetThrowawayResult> {
  const req = throwawayRequestOf(raw)
  if (!req) return { ok: false, error: THROWAWAY_INVALID }
  try {
    if (req.source === 'registry') return await setRegistryThrowaway(req.id, req.mark)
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

/** The keys a forget request takes. */
const FORGET_KEYS = new Set(['configId', 'providerId', 'thisComputer'])
/** A config id: letters and digits, at most 64 (pty-handlers' configIdSchema). */
const CONFIG_ID_RE = /^[A-Za-z0-9]{1,64}$/

/** A forget request as it was sent, checked: a config id and, when named, a
 *  provider id and the this-computer mark (`true` only). Null for anything
 *  else (an extra key included). */
export function forgetConfigAccountRequestOf(raw: unknown): ForgetConfigAccountRequest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (Object.keys(r).some((k) => !FORGET_KEYS.has(k))) return null
  if (typeof r.configId !== 'string' || !CONFIG_ID_RE.test(r.configId)) return null
  if (r.providerId !== undefined && !isProviderId(r.providerId)) return null
  if (r.thisComputer !== undefined && r.thisComputer !== true) return null
  return { configId: r.configId, ...(r.providerId !== undefined ? { providerId: r.providerId as ProviderId } : {}), ...(r.thisComputer === true ? { thisComputer: true as const } : {}) }
}

let listing: Promise<void> | null = null
/** The push's subscription, so a second registration replaces the first. */
let stopConfigAccountsPush: (() => void) | null = null

/** List This computer for the record, one listing at a time; a listing that
 *  fails or does not answer in time removes nothing. */
export function listThisComputerForRecord(): Promise<void> {
  listing ??= answer<MachineStatus | null>('accounts sessions listing', MACHINES_STATUS_TIMEOUT_MS, () => getMachinesSource().status(), () => null)
    .then((status) => noteThisComputerListing(status))
    .catch(() => undefined)
    .finally(() => { listing = null })
  return listing
}

/** The account a setup token request names, when it is an id of an account's shape. */
function accountIdOf(raw: unknown): string | null {
  const id = raw && typeof raw === 'object' ? (raw as { accountId?: unknown }).accountId : null
  return isValidProfileId(id) ? id : null
}

async function withAccount(raw: unknown, act: (tokens: SetupTokens, accountId: string) => boolean | Promise<boolean>): Promise<boolean> {
  const tokens = appSetupTokens()
  const id = accountIdOf(raw)
  return !!tokens && !!id && await act(tokens, id)
}

export function registerAccountsHandlers(getWindow: () => BrowserWindow | null): void {
  const trusted = appWindowSender(getWindow)
  const handle = (channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, (e, ...args) => (trusted(e) ? fn(e, ...args) : UNTRUSTED))
  }

  handle(IPC.ACCOUNTS_USAGE_HISTORY, (): AccountUsageHistory[] => usageHistory().answer())

  handle(IPC.ACCOUNTS_SET_THROWAWAY, (_e, req): Promise<SetThrowawayResult> => setThrowaway(req))

  handle(IPC.ACCOUNTS_SESSIONS, (_e, quiet): SessionAccountEntry[] => {
    const entries = sessionAccountEntries()
    // A quiet read (the Accounts page's repeated one) lists nothing: the listing starts the helper's program.
    if (quiet !== true) void listThisComputerForRecord()
    return entries
  })

  handle(IPC.ACCOUNTS_CONFIG_ACCOUNTS, (): ConfigAccountEntry[] => configAccountEntries())

  handle(IPC.ACCOUNTS_CONFIG_ACCOUNT_FORGET, (_e, raw): boolean => {
    const req = forgetConfigAccountRequestOf(raw)
    if (!req) return false
    forgetConfigAccounts(req.configId, req.providerId, req.thisComputer)
    return true
  })

  // The record after a change, to the app's window: ids only, only on a change.
  stopConfigAccountsPush?.()
  stopConfigAccountsPush = onConfigAccountsChanged((list) => {
    try {
      const win = getWindow()
      if (win && !win.isDestroyed()) win.webContents.send(IPC.ACCOUNTS_CONFIG_ACCOUNTS_CHANGED, list)
    } catch { /* a push never stops the record */ }
  })

  handle(IPC.ACCOUNTS_USAGE_REFRESH, (_e, req): Promise<UsageRefreshResult> => readUsageOnAsk(req))

  // 2.1.3-beta.44: the setup token. Only ids come in; no answer carries a token (setup-token.ts).
  handle(IPC.ACCOUNTS_SETUP_TOKEN_STATE, async (): Promise<SetupTokensState> => await appSetupTokens()?.state() ?? { making: null, keyStore: 'closed', accounts: {}, supported: [] })
  handle(IPC.ACCOUNTS_SETUP_TOKEN_MAKE, async (_e, raw) => {
    const tokens = appSetupTokens()
    const id = accountIdOf(raw)
    if (!tokens || !id) return { ok: false, reason: 'refused' }
    const made = await tokens.make(id)
    return made.ok ? { ...made, start: tokens.shownStart(id) ?? '' } : made
  })
  handle(IPC.ACCOUNTS_SETUP_TOKEN_CANCEL, (_e, raw): Promise<boolean> => withAccount(raw, (tokens, id) => { tokens.cancel(id); return true }))
  handle(IPC.ACCOUNTS_SETUP_TOKEN_DELETE, (_e, raw): Promise<boolean> => withAccount(raw, (tokens, id) => tokens.remove(id)))
  handle(IPC.ACCOUNTS_SETUP_TOKEN_TICK, (_e, raw): Promise<boolean> => withAccount(raw, (tokens, id) => {
    const { machineId, on } = raw as { machineId?: unknown; on?: unknown }
    return typeof machineId === 'string' && typeof on === 'boolean' && tokens.tick(id, machineId, on)
  }))
  handle(IPC.ACCOUNTS_SETUP_TOKEN_COPY, (_e, raw): Promise<boolean> => withAccount(raw, (tokens, id) => tokens.copy(id)))
  handle(IPC.ACCOUNTS_SETUP_TOKEN_COPY_CLOSE, (_e, raw): Promise<boolean> => withAccount(raw, (tokens, id) => { tokens.closeCopy(id); return true }))
}
