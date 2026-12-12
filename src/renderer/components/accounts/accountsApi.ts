// The Accounts dashboard's own channels (2.1.3-beta.31,
// nubbymong/aicc_planning#534): usage history (not read by the page since
// 2.1.3-beta.33 lane V2: nothing on it draws one), the throwaway mark and
// the app's record of the sessions it started. The preload exposes them as
// `window.electronAPI.accounts` (src/preload/index.ts); the renderer's typing
// of the bridge (types/electron.d.ts) does not list them yet, so the page
// reads them through this one accessor, typed from the shared types, and
// treats a bridge without them (an older preload, a test) as "nothing kept".
import type {
  AccountUsageHistory, SessionAccountEntry, SetThrowawayRequest, SetThrowawayResult,
} from '../../../shared/account-types'
import type { UsageRefreshRequest, UsageRefreshResult } from '../../../shared/usage-types'

export interface AccountsBridge {
  usageHistory: () => Promise<AccountUsageHistory[]>
  setThrowaway: (req: SetThrowawayRequest) => Promise<SetThrowawayResult>
  sessions: () => Promise<SessionAccountEntry[]>
}

/** The bridge's accounts channels, or null when this preload has none. */
export function accountsBridge(): AccountsBridge | null {
  const api = (window as unknown as { electronAPI?: { accounts?: Partial<AccountsBridge> } }).electronAPI?.accounts
  if (!api || typeof api.usageHistory !== 'function' || typeof api.setThrowaway !== 'function' || typeof api.sessions !== 'function') return null
  return api as AccountsBridge
}

/** Refresh's channel (owner, 12 Dec 2026), or null when this preload has
 *  none (an older preload, a test): Refresh then reads nothing. */
export function refreshUsageBridge(): ((req: UsageRefreshRequest) => Promise<UsageRefreshResult>) | null {
  const api = (window as unknown as { electronAPI?: { accounts?: { refreshUsage?: unknown } } }).electronAPI?.accounts
  return api && typeof api.refreshUsage === 'function' ? (api.refreshUsage as (req: UsageRefreshRequest) => Promise<UsageRefreshResult>) : null
}
