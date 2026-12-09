// src/renderer/utils/switchAccountItems.ts
//
// P3.6 (row 22): what the Switch account lists show -- the strip's account
// pill (SessionStatusStrip) and the sidebar's right-click Switch Account
// (SessionContextMenu) -- for every provider, from one rule, so the two can
// never disagree. Claude's reads exactly as it always has (its profiles:
// the current one marked, inactive ones greyed). A provider whose sessions
// run under a registry account (Codex) lists that provider's accounts the
// same way, archived ones left out, plus the two states its launch picker
// already names: an account that needs attention (blocked) is greyed like
// an inactive one, and one launched only with that launch's confirmation
// (this computer's own sign-in, any unverified sign-in) is marked
// "confirm at launch" (utils/launchAccount.ts sessionAccountOptions).
import type { AccountsSnapshot, ProviderId } from '../../shared/providers'
import type { AccountProfile } from '../../shared/account-types'
import { isAccountActive } from '../../shared/account-types'
import { resolveAccountName, middleTruncateEmail } from '../../shared/account-chip-color'
import { accountDisplayName, selectProviderAccounts } from '../stores/providerAccountsStore'
import { launchNeedsAcknowledgement } from './launchAccount'
import { sessionProviderAccount } from './accountChip'
import type { HostMachineAccounts } from '../../shared/host-accounts'

const MIDDOT = String.fromCharCode(0xb7)

export type SwitchAccountState = 'inactive' | 'needs attention' | 'confirm at launch'

export interface SwitchAccountItem {
  /** What a pick switches to: a Claude profile id, or a registry account id. */
  value: string
  label: string
  /** The account's address, middle-truncated ('' when it has none). */
  detail: string
  /** The full address (else the name), for a tooltip. */
  title: string
  /** Why the row reads differently: greyed (inactive, needs attention) or
   *  asked about at launch (confirm at launch). */
  state?: SwitchAccountState
  /** The session's current account (a pick of it changes nothing). */
  active: boolean
  /** Listed but not offered. Never the current account. */
  disabled: boolean
}

/** One line for a row that has room for one (the strip's popup): the
 *  address, and the state after a middle dot. 2.1.3-beta.33 (#550, the
 *  approved Switch Account mockup v3; D47): no account's sign-in on a helper
 *  tab's machine, and so no machine's name, on a row: the session menu and
 *  its dialog (components/switch-account) are where that is read, and the
 *  strip's popup now reads as they do. */
export function switchItemHint(item: Pick<SwitchAccountItem, 'detail' | 'state'>): string {
  const parts = [item.detail, item.state].filter((p): p is string => !!p)
  return parts.join(` ${MIDDOT} `)
}

/** The tab's machine and its accounts' last read, for a tab through the
 *  session helper (2.1.3-beta.20 section 5). Its presence says the tab is
 *  on another machine (a Codex list leaves this computer's own sign-in out
 *  there); the machine's name and read are no longer drawn on a row. */
export interface SwitchHostSource {
  machineName: string
  accounts: HostMachineAccounts | undefined
}

/** The accounts a session's Switch account offers, in its provider's own
 *  order. None for a session of no provider. `host`: a helper tab's machine,
 *  whose last read marks each account's sign-in there. */
export function switchAccountItems(
  session: { provider?: ProviderId; profileId?: string; providerAccountId?: string } | null | undefined,
  sources: {
    profiles: ReadonlyArray<Pick<AccountProfile, 'id' | 'name' | 'accountEmail' | 'active' | 'isPrimary'>>
    aliases: Record<string, string> | undefined
    snapshot: AccountsSnapshot | null
  },
  host?: SwitchHostSource,
): SwitchAccountItem[] {
  if (!session) return []
  const provider = session.provider ?? 'claude'
  if (provider === 'claude') {
    return sources.profiles.map((p) => {
      const current = p.id === session.profileId
      const inactive = !isAccountActive(p as AccountProfile)
      return {
        value: p.id,
        label: resolveAccountName(p.accountEmail, p.name, sources.aliases),
        detail: middleTruncateEmail(p.accountEmail),
        title: p.accountEmail,
        ...(inactive ? { state: 'inactive' as const } : {}),
        active: current,
        disabled: inactive && !current,
      }
    })
  }
  const snapshot = sources.snapshot
  // 2.1.3-beta.25 plan phase 4: a tab through the helper (`host`) is on the
  // account it names, or on the machine's own sign-in (none current); this
  // computer's own sign-in is not offered there (no machine signs it in).
  // Nothing of a launch here is asked there.
  const currentId = host ? session.providerAccountId : sessionProviderAccount({ provider, providerAccountId: session.providerAccountId }, snapshot)?.id
  return selectProviderAccounts(snapshot, provider).filter((a) => !host || !a.external).map((a) => {
    const current = a.id === currentId
    const inactive = a.lifecycle !== 'active'
    const blocked = a.operationalState === 'blocked'
    const state: SwitchAccountState | undefined = inactive ? 'inactive' : blocked ? 'needs attention' : !host && launchNeedsAcknowledgement(a) ? 'confirm at launch' : undefined
    const label = a.providerLabel?.trim()
    const name = accountDisplayName(snapshot, a)
    return {
      value: a.id,
      label: name,
      detail: label ? middleTruncateEmail(label) : '',
      title: label || name,
      ...(state ? { state } : {}),
      active: current,
      disabled: (inactive || blocked) && !current,
    }
  })
}
