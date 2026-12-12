// src/renderer/stores/configAccountsStore.ts
//
// 2.1.3-beta.37 (crash recovery, phase 2): the renderer's copy of main's
// config accounts record (main/config-accounts.ts): each saved config's last
// account, per place and provider, ids only. Hydrated once at start-up by App
// and kept current by ONE process-lifetime subscription to main's push, like
// the provider accounts store. Read only here: main writes the record at a
// launch it took. The one thing the renderer asks for is a config's record
// let go (the config dialog's edit of its account), which `dropConfig`
// mirrors at once.
import { create } from 'zustand'
import type { ConfigAccountEntry } from '../../shared/account-types'
import type { ProviderId } from '../../shared/providers/ids'
import { configAccountsBridge } from '../components/accounts/accountsApi'
import { lastAccountFields, lastAccountFor, type ConfigAccountContext, type ConfigForAccount } from '../utils/configAccount'
import { useAccountProfilesStore } from './accountProfilesStore'
import { useHostAccountsStore } from './hostAccountsStore'
import { useProviderAccountsStore } from './providerAccountsStore'

interface ConfigAccountsState {
  /** Main's record; empty until it has answered. */
  entries: ConfigAccountEntry[]
  /** The first request has answered (an empty or failed answer included). */
  loaded: boolean
  /** Subscribe once (process lifetime) and fetch the record. */
  hydrate: () => Promise<void>
  /** A pushed record. Pushes arrive in order, so the latest wins. */
  receive: (entries: ConfigAccountEntry[]) => void
  /** Drop a config's entries here at once (every provider's, or one's), as
   *  main does on the forget request. */
  dropConfig: (configId: string, providerId?: ProviderId) => void
}

// Module-level: armed once per renderer lifetime, never torn down on unmount.
let subscribed = false
/** A push has arrived: the fetch's answer is older and does not replace it. */
let pushed = false

/** Only well-formed entries are kept (main sends ids only; nothing else). */
function entriesOf(raw: unknown): ConfigAccountEntry[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((e): e is ConfigAccountEntry => !!e && typeof e === 'object'
    && typeof (e as ConfigAccountEntry).configId === 'string'
    && typeof (e as ConfigAccountEntry).providerId === 'string'
    && typeof (e as ConfigAccountEntry).accountId === 'string'
    && ((e as ConfigAccountEntry).machineId === undefined || typeof (e as ConfigAccountEntry).machineId === 'string'))
}

export const useConfigAccountsStore = create<ConfigAccountsState>((set, get) => ({
  entries: [],
  loaded: false,
  hydrate: async () => {
    const api = configAccountsBridge()
    if (!api.configAccounts) { set({ loaded: true }); return }
    // Subscribe BEFORE the fetch so a change landing in between is not lost.
    if (!subscribed && api.onConfigAccountsChanged) {
      subscribed = true
      try { api.onConfigAccountsChanged((list) => get().receive(list)) } catch { subscribed = false }
    }
    let fetched: ConfigAccountEntry[] | null = null
    try { fetched = entriesOf(await api.configAccounts()) } catch { fetched = null }
    if (fetched && !pushed) set({ entries: fetched, loaded: true })
    else set({ loaded: true })
  },
  receive: (list) => { pushed = true; set({ entries: entriesOf(list), loaded: true }) },
  dropConfig: (configId, providerId) => set((s) => ({
    entries: s.entries.filter((e) => !(e.configId === configId && (providerId === undefined || e.providerId === providerId))),
  })),
}))

/** The account the record names for `config` now (utils/configAccount.ts
 *  lastAccountFor), read against the stores as they stand. Undefined when
 *  there is none, it cannot start a session now, or a store cannot be read. */
export function lastAccountForNow(config: ConfigForAccount): string | undefined {
  try { return lastAccountFor(config, contextNow()) } catch { return undefined }
}

/** The same, as the start names it (utils/configAccount.ts
 *  lastAccountFields): {} when there is none or a store cannot be read. */
export function lastAccountFieldsNow(config: ConfigForAccount): { profileId?: string; providerAccountId?: string } {
  try { return lastAccountFields(config, contextNow()) } catch { return {} }
}

/** The stores as they stand. Throws when one cannot be read (a test's stand-in). */
function contextNow(): ConfigAccountContext {
  return {
    entries: useConfigAccountsStore.getState().entries,
    machines: useHostAccountsStore.getState().machines ?? [],
    profiles: useAccountProfilesStore.getState().profiles ?? [],
    snapshot: useProviderAccountsStore.getState().snapshot ?? null,
  }
}

/** Ask main to let a config's record go (every provider's, or one's), and
 *  drop it here at once. Never throws; false when it could not be asked. */
export async function forgetConfigAccount(configId: string, providerId?: ProviderId): Promise<boolean> {
  try { useConfigAccountsStore.getState().dropConfig(configId, providerId) } catch { /* the ask still goes */ }
  const api = configAccountsBridge()
  if (!api.forgetConfigAccount) return false
  try { return (await api.forgetConfigAccount(providerId === undefined ? { configId } : { configId, providerId })) === true } catch { return false }
}

/** Test seam: the module's once-per-lifetime marks. */
export function _resetConfigAccountsStoreForTest(): void {
  subscribed = false
  pushed = false
  useConfigAccountsStore.setState({ entries: [], loaded: false })
}
