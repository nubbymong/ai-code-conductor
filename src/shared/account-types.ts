// src/shared/account-types.ts
import type { IdentityColorKey } from './identity-colors'
import type { ProviderId } from './types'

export interface AccountProfile {
  /** Stable id, e.g. `profile-<random>`. Used as the on-disk dir name. */
  id: string
  /** Display name, renameable. Empty when the account has no name, and its
   *  email shows in its place. A name the app gave it is marked by
   *  `nameIsDefault`. */
  name: string
  /** oauthAccount.emailAddress read from the profile's own .claude.json. */
  accountEmail: string
  /** Identity-palette colour key for the chip/dot. */
  colourKey?: IdentityColorKey
  /** The profile cloned from the default ~/.claude at the 1->2 transition. */
  isPrimary?: boolean
  /** Whether this account may be chosen when switching a session's account.
   *  Missing/undefined => active, so accounts that predate this field stay
   *  selectable with no migration. An inactive account still appears in the
   *  accounts list and the switcher, marked inactive, but cannot be selected. */
  active?: boolean
  createdAt: number
  /** 2.1.3-beta.31 (nubbymong/aicc_planning#534): a throwaway account, one
   *  with a known day on which it drops to the free plan. Missing => not one. */
  throwaway?: boolean
  /** With `throwaway`: that day, as the user entered it (THROWAWAY_DATE_RE).
   *  The app cannot detect it. Missing => no day entered. */
  throwawayUntil?: string
  /** 2.1.3-beta.31 (#534): `name` is the default the app gave the account when
   *  it was added (the provider's name and the next number), not one the user
   *  chose, so the details bar can ask for a better one. A rename clears it.
   *  Missing => the user's own name, or none. */
  nameIsDefault?: boolean
}

export interface AccountProfilesConfig {
  profiles: AccountProfile[]
}

/** An account is selectable unless it has been explicitly deactivated.
 *  Undefined => active, so pre-existing profiles need no migration and the
 *  first update after this ships leaves every account active.
 *
 *  The primary account is ALWAYS active. The write path already refuses to
 *  deactivate it, but this is enforced on read too: a corrupted or hand-edited
 *  profiles.json marking the primary inactive must never grey it out of the
 *  switcher and leave no valid account to select. */
export function isAccountActive(p: Pick<AccountProfile, 'active' | 'isPrimary'>): boolean {
  if (p.isPrimary) return true
  return p.active !== false
}

// -- 2.1.3-beta.31, the Accounts dashboard (#534; plan section 3.1) -----------
// The shapes of the accounts channels (shared/ipc-channels.ts ACCOUNTS_*).
// Types only: lane L1 writes and answers them, lane L2 reads them.

/** The three fields #534 adds to an account, in both stores: the app's own
 *  profiles (AccountProfile) and the accounts the provider registry manages,
 *  which take the same three. */
export type AccountDashboardFields = Pick<AccountProfile, 'throwaway' | 'throwawayUntil' | 'nameIsDefault'>

/** `throwawayUntil` as it is stored and sent: a calendar day, `YYYY-MM-DD`.
 *  The shape only: a day no calendar has (31 Feb) is the writer's to refuse.
 *  The screen shows it in the app's own grammar ("9 Dec 2026"), never this. */
export const THROWAWAY_DATE_RE = /^[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$/

/** Where an account lives: one of the app's own profiles (`profile`), or an
 *  account the provider registry manages (`registry`). The Accounts page keys
 *  its lines the same way (accounts/model.ts AccountKey). */
export type AccountSource = 'profile' | 'registry'

/** One account: where it lives, and its id there (a profile id, or a
 *  registry account id). */
export interface AccountRef {
  source: AccountSource
  id: string
}

/** ACCOUNTS_SET_THROWAWAY's request. A day goes only with `throwaway` true,
 *  so the type has no way to say "not a throwaway, until a day". */
export type SetThrowawayRequest = AccountRef & (
  | {
      throwaway: true
      /** The day (THROWAWAY_DATE_RE). Left out, the account is a throwaway
       *  with no day entered. */
      throwawayUntil?: string
    }
  | {
      throwaway: false
      throwawayUntil?: never
    }
)

/** ACCOUNTS_SET_THROWAWAY's answer: `error` is main's reason, said as it is. */
export type SetThrowawayResult = { ok: true } | { ok: false; error: string }

/** One day of an account's use: how many points its weekly window rose that
 *  day, counted on either side of a reset (the drop at a reset is not use).
 *  0 is a day with no use; a day with no reading has no entry. */
export interface AccountUsageDay {
  /** The day, `YYYY-MM-DD`. */
  day: string
  /** Percentage points of the weekly window, 0 or more. */
  rise: number
}

/** One reading of an account's weekly window. */
export interface AccountUsagePoint {
  /** When it was read, epoch ms. */
  at: number
  /** The weekly window's percent used then. */
  percent: number
  /** The first reading after the window reset. */
  reset?: true
}

/** ACCOUNTS_USAGE_HISTORY's answer, one per account that has any history. */
export interface AccountUsageHistory extends AccountRef {
  /** Per day, oldest first: the last 14 days at most. */
  days: AccountUsageDay[]
  /** The weekly window's readings, oldest first: the last 8 days, at most
   *  one per 15 minutes, so the window before the last reset shows. */
  weekly: AccountUsagePoint[]
}

/** One entry of the app's own record of the sessions it started
 *  (session-accounts.json; ACCOUNTS_SESSIONS's answer). Ids and a title
 *  only: no credential, no terminal text. */
export interface SessionAccountEntry {
  /** The app's session id: a tab's id, and the `appSessionId` of the held or
   *  kept session that tab started. */
  sessionId: string
  providerId: ProviderId
  /** The account it runs on: a profile id, or a registry account id. */
  accountId: string
  /** The tab's title when the app last saved its tabs. */
  title: string
  /** The machine it runs on (its `did`); missing => This computer. */
  machineId?: string
}
