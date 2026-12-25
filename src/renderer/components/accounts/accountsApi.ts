// The Accounts dashboard's own channels (2.1.3-beta.31):
// usage history (not read by the page since
// 2.1.3-beta.33 lane V2: nothing on it draws one), the throwaway mark and
// the app's record of the sessions it started. The preload exposes them as
// `window.electronAPI.accounts` (src/preload/index.ts); the renderer's typing
// of the bridge (types/electron.d.ts) does not list them yet, so the page
// reads them through this one accessor, typed from the shared types, and
// treats a bridge without them (an older preload, a test) as "nothing kept".
import type {
  AccountUsageHistory, ConfigAccountEntry, ForgetConfigAccountRequest, SessionAccountEntry, SetThrowawayRequest, SetThrowawayResult,
} from '../../../shared/account-types'
import type { UsageRefreshRequest, UsageRefreshResult } from '../../../shared/usage-types'
import type { SetupTokenBridge } from '../../../shared/setup-token'

export interface AccountsBridge {
  usageHistory: () => Promise<AccountUsageHistory[]>
  setThrowaway: (req: SetThrowawayRequest) => Promise<SetThrowawayResult>
  sessions: (quiet?: boolean) => Promise<SessionAccountEntry[]>
  /** 2.1.3-beta.37: each saved config's record of the account it last ran
   *  on. Optional: an older preload has none, and answers as none. */
  configAccounts?: () => Promise<ConfigAccountEntry[]>
  /** Let a config's record go (the config dialog's edit of its account). */
  forgetConfigAccount?: (req: ForgetConfigAccountRequest) => Promise<boolean>
  /** The record after each change; returns the way to stop. */
  onConfigAccountsChanged?: (cb: (list: ConfigAccountEntry[]) => void) => () => void
}

/** The bridge's accounts channels, or null when this preload has none. */
export function accountsBridge(): AccountsBridge | null {
  const api = (window as unknown as { electronAPI?: { accounts?: Partial<AccountsBridge> } }).electronAPI?.accounts
  if (!api || typeof api.usageHistory !== 'function' || typeof api.setThrowaway !== 'function' || typeof api.sessions !== 'function') return null
  return api as AccountsBridge
}

/** 2.1.3-beta.37: the config accounts record's members of the bridge, each
 *  present only when this preload has it (none at all: an empty object). */
export function configAccountsBridge(): Pick<AccountsBridge, 'configAccounts' | 'forgetConfigAccount' | 'onConfigAccountsChanged'> {
  const api = (window as unknown as { electronAPI?: { accounts?: Partial<AccountsBridge> } }).electronAPI?.accounts
  if (!api) return {}
  return {
    ...(typeof api.configAccounts === 'function' ? { configAccounts: api.configAccounts } : {}),
    ...(typeof api.forgetConfigAccount === 'function' ? { forgetConfigAccount: api.forgetConfigAccount } : {}),
    ...(typeof api.onConfigAccountsChanged === 'function' ? { onConfigAccountsChanged: api.onConfigAccountsChanged } : {}),
  }
}

/** Refresh's channel (owner, 12 Dec 2026), or null when this preload has
 *  none (an older preload, a test): Refresh then reads nothing. */
export function refreshUsageBridge(): ((req: UsageRefreshRequest) => Promise<UsageRefreshResult>) | null {
  const api = (window as unknown as { electronAPI?: { accounts?: { refreshUsage?: unknown } } }).electronAPI?.accounts
  return api && typeof api.refreshUsage === 'function' ? (api.refreshUsage as (req: UsageRefreshRequest) => Promise<UsageRefreshResult>) : null
}

/** 2.1.3-beta.44: the setup token's channels, or null when this preload has none (an older preload, a test). */
export function setupTokenBridge(): SetupTokenBridge | null {
  const api = (window as unknown as { electronAPI?: { accounts?: { setupToken?: SetupTokenBridge } } }).electronAPI?.accounts
  return api?.setupToken && typeof api.setupToken.state === 'function' ? api.setupToken : null
}
