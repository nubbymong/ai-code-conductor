// The accounts the Sentinel overlay names (2.1.3-beta.36, lane SVS; the
// approved Services and Sentinel v4, canvas 2db7e0ab91292cecba6c3577): the
// account each assistant's check ran on (its row's Account line), and the
// one a row that could not run on its set account offers (Use <account>).
//
// Each is drawn with the parts of a Switch account row (switch-account/
// SwitchRows.tsx: its dot, its name and role, its weekly share, its hours to
// reset), from the Accounts page's own lines (accounts/ledger.ts) over what
// the app already holds: the profiles, the provider registry, what the page
// last showed, and main's last known figures (accountUsage.lastKnown: kept
// in main, no network, no credential read), read once as the overlay opens.
// Nothing is read while it is closed.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SentinelHarnessRecord, SentinelProvider } from '../../../shared/sentinel-types'
import { sentinelAccountUsable, sentinelPickOrder } from '../../../shared/sentinel-account-pick'
import { isAccountFailure } from '../../../shared/sentinel-result'
import type { AccountUsage } from '../../../shared/usage-types'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useClaudeOff } from '../../lib/claudeOff'
import { ledgerItems, signedInHere, type LedgerItem } from '../accounts/ledger'
import { cardRole } from '../accounts/cards'
import type { AccountsPageData } from '../accounts/model'
import { accountsPageShown } from '../accounts/useAccountsPageData'
import { mergeUsage, switchFigure, type SwitchRow } from '../switch-account/model'

/** An account as the overlay draws it: a Switch account row's parts. */
export type SentinelAccountRow = Pick<SwitchRow, 'id' | 'name' | 'role' | 'colourKey' | 'used' | 'approx' | 'band' | 'usedTitle' | 'hours' | 'hoursTitle' | 'order'> & {
  /** A check may run on it now (sentinelAccountUsable, main's own rule). */
  usable: boolean
  /** The primary sign-in. */
  primary: boolean
}

/** Signed in, as main's pick reads it: a profile with its sign-in recorded,
 *  a registry account signed in on this computer. */
const SIGNED_IN: Readonly<Record<LedgerItem['source'], (it: LedgerItem, now: number) => boolean>> = {
  profile: (it) => !it.setupIncomplete,
  registry: (it, now) => signedInHere(it, now),
}

/** An assistant's accounts, in the page's order: `offered`, when given, the
 *  ids its Settings select lists (the others are left out). */
export function sentinelAccountRows(items: readonly LedgerItem[], h: SentinelProvider, offered: readonly string[] | null, now: number): SentinelAccountRow[] {
  const keep = offered ? new Set(offered) : null
  return items
    .filter((it) => it.providerId === h && (!keep || keep.has(it.account.id)))
    .map((it, order) => {
      const figure = switchFigure(it, now)
      const usable = sentinelAccountUsable({ id: it.account.id, active: it.active, signedIn: SIGNED_IN[it.source](it, now), used: figure.used, hours: figure.hours, order })
      return { id: it.account.id, name: it.name, role: cardRole(it), colourKey: it.colourKey, ...figure, order, usable, primary: it.primary }
    })
}

/**
 * The account a row offers (Use <account>), or null. Only a row whose check
 * could not run for its account (a limit, signed out, made inactive), on an
 * account set in Settings: an Auto row never offers one (Auto moves by
 * itself), nor does a check Auto ran, and with no other usable account there
 * is none. The best first, as Auto would pick (least weekly used);
 * `primaryOnly`, only the primary (Claude Code on a Mac, as Auto picks there).
 */
export function sentinelOffer(rows: readonly SentinelAccountRow[], record: SentinelHarnessRecord | null, setId: string | null | undefined, primaryOnly = false): SentinelAccountRow | null {
  if (!setId || !record || record.account?.auto === true || !isAccountFailure(record.failed)) return null
  const ran = record.account?.id ?? setId
  return rows
    .filter((r) => r.usable && r.id !== ran && r.id !== setId && (!primaryOnly || r.primary))
    .slice()
    .sort(sentinelPickOrder)[0] ?? null
}

/** The offer's hover: the account, its weekly share, its hours to reset. */
export function sentinelOfferTip(row: SentinelAccountRow): string {
  const parts = [`Use ${row.name}`]
  if (row.used !== null) parts.push(row.usedTitle.charAt(0).toLowerCase() + row.usedTitle.slice(1))
  if (row.hours !== null) parts.push(`${row.hours} h to reset`)
  return parts.join(' · ')
}

/** Main's last known figure of each profile (the Switch account list's own
 *  read): null when none came. */
async function readKnown(): Promise<Record<string, AccountUsage> | null> {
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

/** The page's lines, while `enabled` (the overlay open): main's last known
 *  figures are read once each time it turns on. Once it shuts, the lines last
 *  drawn are held until the overlay is gone, so the Account line and an offer
 *  stay through the closing fade and no row changes height. */
export function useSentinelLedger(enabled: boolean): LedgerItem[] {
  const claudeOff = useClaudeOff()
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const colourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const [known, setKnown] = useState<Record<string, AccountUsage>>({})
  useEffect(() => {
    if (!enabled) return
    let alive = true
    void readKnown().then((k) => { if (alive && k) setKnown(k) })
    return () => { alive = false }
  }, [enabled])
  const held = useRef<LedgerItem[]>([])
  const live = useMemo(() => {
    if (!enabled) return null
    const shown = accountsPageShown()
    const data: AccountsPageData = {
      now: Date.now(),
      platform: (window.electronPlatform as AccountsPageData['platform']) ?? 'win32',
      profiles: { on: !claudeOff, list: claudeOff ? [] : profiles, auth: shown.auth, usage: mergeUsage(shown.usage, known), lastOkAt: shown.lastOkAt, web: {}, cliAuthMethod: {}, ...(colourOverrides ? { colourOverrides } : {}) },
      registry: { on: true, usage: shown.views, web: {} },
      accounts: snapshot,
      running: {},
    }
    return ledgerItems(data)
  }, [enabled, claudeOff, profiles, colourOverrides, snapshot, known])
  if (live) held.current = live
  return live ?? held.current
}
