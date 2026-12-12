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
//
// A record that names a machine is read against the added machines
// (stores/hostAccountsStore.ts), which nothing else reads at start-up when no
// tab runs on one (after Don't open, for example): the store asks for them
// once, as soon as the record names a machine, so a fresh start of a config
// on that machine finds its place.
import { create } from 'zustand'
import type { ConfigAccountEntry } from '../../shared/account-types'
import type { ProviderId } from '../../shared/providers/ids'
import { configAccountsBridge } from '../components/accounts/accountsApi'
import { lastAccountFields, type ConfigAccountContext, type ConfigForAccount } from '../utils/configAccount'
import { tryGetRendererProvider } from '../providers/core'
import { useAccountProfilesStore } from './accountProfilesStore'
import { useHostAccountsStore } from './hostAccountsStore'
import { useProviderAccountsStore } from './providerAccountsStore'
import { useSettingsStore } from './settingsStore'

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
/** The added machines were asked for (once per run: a record that names one). */
let machinesAsked = false
/** Each config record let go here whose forget main has not answered yet.
 *  A push main sent before it took the forget (a launch's, say) would bring
 *  the entry back, so such entries stay out until the forget answers; main's
 *  own push of the list after the forget arrives before that answer. */
const pendingDrops: Array<{ configId: string; providerId?: ProviderId }> = []

const dropsEntry = (d: { configId: string; providerId?: ProviderId }, e: ConfigAccountEntry): boolean =>
  e.configId === d.configId && (d.providerId === undefined || e.providerId === d.providerId)

/** The record without the entries a forget under way lets go. */
const withoutPending = (list: ConfigAccountEntry[]): ConfigAccountEntry[] =>
  pendingDrops.length === 0 ? list : list.filter((e) => !pendingDrops.some((d) => dropsEntry(d, e)))

/** The record names a machine and the added machines were never read this
 *  run: read them once (their last reads only; no exec), so the record's
 *  machine entries have a place to be read against. Never throws. */
function machinesForRecord(list: readonly ConfigAccountEntry[]): void {
  if (machinesAsked || !list.some((e) => e.machineId !== undefined)) return
  machinesAsked = true
  try {
    const host = useHostAccountsStore.getState()
    if (!host.loaded) void host.load().catch(() => { /* read again by the next page that asks */ })
  } catch { /* a start then reads no machine record, as before */ }
}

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
    if (fetched && !pushed) set({ entries: withoutPending(fetched), loaded: true })
    else set({ loaded: true })
    machinesForRecord(get().entries)
  },
  receive: (list) => {
    pushed = true
    const entries = withoutPending(entriesOf(list))
    set({ entries, loaded: true })
    machinesForRecord(entries)
  },
  dropConfig: (configId, providerId) => set((s) => ({
    entries: s.entries.filter((e) => !dropsEntry({ configId, providerId }, e)),
  })),
}))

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
    viaHelper: viaHelperNow,
  }
}

/** Whether a fresh start of a config of `providerId` on a machine goes
 *  through the session helper now: the switch (Settings) is on, or its
 *  provider runs on other machines through the helper only (its renderer
 *  descriptor's remoteHelperOnly). The registry is asked, not a name. */
function viaHelperNow(providerId: ProviderId): boolean {
  if (useSettingsStore.getState().settings?.remoteSessionsThroughHelper === true) return true
  try { return tryGetRendererProvider(providerId)?.remoteHelperOnly === true } catch { return false }
}

/** Ask main to let a config's record go (every provider's, or one's), and
 *  drop it here at once; a push main sent before it took the forget does not
 *  bring it back. Never throws; false when it could not be asked. */
export async function forgetConfigAccount(configId: string, providerId?: ProviderId): Promise<boolean> {
  const drop = providerId === undefined ? { configId } : { configId, providerId }
  const api = configAccountsBridge()
  if (api.forgetConfigAccount) pendingDrops.push(drop)
  try { useConfigAccountsStore.getState().dropConfig(configId, providerId) } catch { /* the ask still goes */ }
  if (!api.forgetConfigAccount) return false
  try {
    return (await api.forgetConfigAccount(drop)) === true
  } catch {
    return false
  } finally {
    const i = pendingDrops.indexOf(drop)
    if (i >= 0) pendingDrops.splice(i, 1)
  }
}

/** Test seam: the module's once-per-lifetime marks. */
export function _resetConfigAccountsStoreForTest(): void {
  subscribed = false
  pushed = false
  machinesAsked = false
  pendingDrops.length = 0
  useConfigAccountsStore.setState({ entries: [], loaded: false })
}
