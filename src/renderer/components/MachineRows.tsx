// The parts of the Machines page's cards that read the app's stores
// (2.1.3-beta.32, lane L6; the approved mockup "Accounts and Machines" v3):
// the card's shell and its facts line, and the accounts the page names a
// session's account by. The rest of the page's parts are in machines/.
//
// Planning #518 (section 10 item 1) and #540: a session's account, and This
// computer's accounts, are named and coloured as the Accounts page names and
// colours them, from the same lookup that page draws its lines with
// (accounts/ledger.ts ledgerItems), so a row and the account's line never
// disagree.
import React, { useMemo } from 'react'
import type { ProviderId } from '../../shared/providers'
import { resolveIdentityColor } from '../../shared/identity-colors'
import { useClaudeOff } from '../lib/claudeOff'
import { usesCodex } from '../onboarding/provider-choice'
import { useSettingsStore } from '../stores/settingsStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useResolvedTheme } from '../hooks/useThemeController'
import { ledgerItems } from './accounts/ledger'
import type { AccountsPageData } from './accounts/model'

/** A machine's card: the panel's surface, a hairline, radius 10, 16 px
 *  padding, its own stacking context for the mark behind its text. */
export const MACHINE_CARD_CLASS = 'relative isolate block min-w-0 p-4 rounded-[10px]'

/** The card's fill and border; the card the bar is open on wears the accent. */
export function machineCardStyle(current = false): React.CSSProperties {
  return current
    ? { background: 'var(--surface-panel)', border: '1px solid color-mix(in srgb, var(--accent) 60%, transparent)', boxShadow: 'var(--highlight-inset), 0 0 0 1px color-mix(in srgb, var(--accent) 60%, transparent)' }
    : { background: 'var(--surface-panel)', border: '1px solid var(--border-subtle)', boxShadow: 'var(--highlight-inset)' }
}

/** The card's text edge: 56 px in, past the mark. */
export const CARD_TEXT_EDGE = 'pl-14'

/** A card's facts line: 12 px quiet text, each fact after a middle dot,
 *  wrapping with no dot at a line's start (styles.css .machine-facts). */
export function Facts({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <div className="machine-facts mt-1 text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} data-testid={testId}>
      <div>{children}</div>
    </div>
  )
}

/** One fact on that line; `strong`: the system's name, in the line's
 *  stronger colour. */
export function Fact({ strong = false, testId, children }: { strong?: boolean; testId?: string; children: React.ReactNode }) {
  return <span className="machine-fact" style={strong ? { color: 'var(--text-secondary)' } : undefined} data-copy="data" data-testid={testId}>{children}</span>
}

/** An account by the Accounts page's name and colour. */
export interface RowAccount { name: string; colour: string }

/** One account the app holds, as the Accounts page lists it. */
export interface LedgerAccount { provider: ProviderId; id: string; name: string; colour: string }

/** Every account the Accounts page lists, in its order, named and coloured
 *  as it does: from the stores the app keeps without the page's own reads.
 *  The registry's accounts (Codex's) are in it only while the saved Codex
 *  switch is on (usesCodex, as the Accounts page reads it). */
export function useLedgerAccounts(): LedgerAccount[] {
  const claudeOff = useClaudeOff()
  const codexOn = useSettingsStore((s) => usesCodex(s.settings))
  const colourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const theme = useResolvedTheme()
  return useMemo(() => {
    const data: AccountsPageData = {
      now: Date.now(),
      platform: (window.electronPlatform as AccountsPageData['platform']) ?? 'win32',
      profiles: { on: !claudeOff, list: claudeOff ? [] : profiles, auth: {}, usage: {}, lastOkAt: {}, web: {}, cliAuthMethod: {}, colourOverrides },
      registry: { on: codexOn, usage: {}, web: {} },
      accounts: snapshot,
      running: {},
      sort: undefined,
      provider: undefined,
    }
    return ledgerItems(data).map((i) => ({ provider: i.providerId, id: i.account.id, name: i.name, colour: resolveIdentityColor(i.colourKey, theme) }))
  }, [claudeOff, codexOn, colourOverrides, profiles, snapshot, theme])
}

/**
 * The account a session runs on, by its provider and id, as the Accounts
 * page names and colours it. Undefined for an id the app does not hold.
 */
export function useRowAccounts(): (provider: ProviderId, id: string | undefined) => RowAccount | undefined {
  const accounts = useLedgerAccounts()
  return useMemo(() => {
    const byKey = new Map(accounts.map((a) => [`${a.provider}:${a.id}`, { name: a.name, colour: a.colour }] as const))
    return (provider, id) => (id ? byKey.get(`${provider}:${id}`) : undefined)
  }, [accounts])
}
