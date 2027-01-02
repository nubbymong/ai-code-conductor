// The Accounts page's weekly order of the accounts the app holds, for the
// Machines page's Accounts fold (2.1.3-beta.33 lane V2, review finding 8).
//
// Its source is the Accounts page's, never a reading of its own: the page's
// lines (accounts/ledger.ts ledgerItems) over the stores the app keeps, with
// what the page last showed (accountsPageShown) and main's last known figures
// (accountUsage.lastKnown: kept in main, no network, no credential read),
// the newer of the two, as the Switch Account list merges them
// (switch-account/model.ts mergeUsage). Both are read again each time the
// page comes to the front (the page's figures even when main's read gives
// nothing); while it is behind, nothing is worked out and the last order
// stands.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AccountUsage } from '../../../shared/usage-types'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { ledgerItems } from '../accounts/ledger'
import type { AccountsPageData } from '../accounts/model'
import { accountsPageShown } from '../accounts/useAccountsPageData'
import { mergeUsage } from '../switch-account/model'
import { weeklyKeys } from './model'

/** Main's last known figure of each profile (null when none could be read). */
async function readLastKnown(): Promise<Record<string, AccountUsage> | null> {
  try {
    const door = window.electronAPI?.accountUsage?.lastKnown
    if (typeof door !== 'function') return null
    const list = await door()
    if (!Array.isArray(list)) return null
    const ok = list.filter((u): u is AccountUsage =>
      !!u && typeof u.profileId === 'string' && u.status === 'ok' && Array.isArray(u.buckets) && typeof u.fetchedAt === 'number')
    return Object.fromEntries(ok.map((u) => [u.profileId, u]))
  } catch { return null }
}

const NO_ORDER: readonly string[] = []

/** Every account's row key (`provider:id`) in the weekly order. Every
 *  provider is listed: the order only ranks the rows a machine shows. */
export function useWeeklyOrder(active: boolean): readonly string[] {
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const [known, setKnown] = useState<Record<string, AccountUsage>>({})
  useEffect(() => {
    if (!active) return
    let alive = true
    void readLastKnown().then((k) => { if (alive && k) setKnown(k) })
    return () => { alive = false }
  }, [active])
  // `active` is one of the inputs: coming to the front works the order out
  // again from what the Accounts page last showed, whatever main's read
  // gives; behind, nothing is worked out and the last order stands.
  const order = useMemo(() => {
    if (!active) return null
    const shown = accountsPageShown()
    const data: AccountsPageData = {
      now: Date.now(),
      platform: (window.electronPlatform as AccountsPageData['platform']) ?? 'win32',
      profiles: { on: true, list: profiles, auth: shown.auth, usage: mergeUsage(shown.usage, known), lastOkAt: shown.lastOkAt, web: {}, cliAuthMethod: {} },
      registry: { on: true, usage: shown.views, web: {} },
      accounts: snapshot,
      running: {},
    }
    return weeklyKeys(ledgerItems(data).map((i) => ({ key: `${i.providerId}:${i.account.id}`, entry: i.entry })))
  }, [active, profiles, snapshot, known])
  const last = useRef<readonly string[]>(NO_ORDER)
  if (order) last.current = order
  return order ?? last.current
}
