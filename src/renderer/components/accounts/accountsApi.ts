// The Accounts dashboard's own channels (2.1.3-beta.31,
// nubbymong/aicc_planning#534): usage history, the throwaway mark and the
// app's record of the sessions it started. The preload exposes them as
// `window.electronAPI.accounts` (src/preload/index.ts); the renderer's typing
// of the bridge (types/electron.d.ts) does not list them yet, so the page
// reads them through this one accessor, typed from the shared types, and
// treats a bridge without them (an older preload, a test) as "nothing kept".
import type {
  AccountSource, AccountUsageHistory, SessionAccountEntry, SetThrowawayRequest, SetThrowawayResult,
} from '../../../shared/account-types'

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

/** How the page keys an account's history: by its store and id. */
export function historyKeyOf(source: AccountSource, id: string): string {
  return `${source}:${id}`
}
