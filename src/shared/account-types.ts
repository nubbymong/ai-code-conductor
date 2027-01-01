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
  /** 2.1.3-beta.31: a throwaway account, one
   *  with a known day on which it drops to the free plan. Missing => not one. */
  throwaway?: boolean
  /** With `throwaway`: that day, as the user entered it (THROWAWAY_DATE_RE).
   *  The app cannot detect it. Missing => no day entered. */
  throwawayUntil?: string
  /** Owner, 12 Dec 2026: the day the expiry made the account
   *  inactive (throwawayExpiryDue). Kept when the user makes it active again,
   *  so that sticks; a later day re-arms the rule. Missing => no expiry has
   *  applied, as for a day not later than throwawayUntil. */
  throwawayExpiredOn?: string
  /** #910: the user made the account inactive themselves (Make inactive), so
   *  only their own Make active, or a sign-in to it, changes that. Written
   *  with the inactive state and gone with it. The expiry writes it only on an
   *  account that was inactive before its day. */
  inactiveByHand?: boolean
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

/** The account's record made active, or inactive by the user's own hand
 *  (#910), so `inactiveByHand` goes with the state it says. The user's own
 *  switches and every return to active are written through this; the throwaway
 *  expiry writes its inactive state itself (throwaway-expiry.ts). */
export function withActive(p: AccountProfile, active: boolean): AccountProfile {
  const { inactiveByHand: _h, ...rest } = p
  return active ? { ...rest, active: true } : { ...rest, active: false, inactiveByHand: true }
}

// -- 2.1.3-beta.31, the Accounts dashboard (#534; plan section 3.1) -----------
// The shapes of the accounts channels (shared/ipc-channels.ts ACCOUNTS_*).
// Types only: lane L1 writes and answers them, lane L2 reads them.

/** The three fields #534 adds to an account, in both stores: the app's own
 *  profiles (AccountProfile) and the accounts the provider registry manages,
 *  which take the same three. */
export type AccountDashboardFields = Pick<AccountProfile, 'throwaway' | 'throwawayUntil' | 'nameIsDefault' | 'throwawayExpiredOn' | 'inactiveByHand'>

/** `throwawayUntil` as it is stored and sent: a calendar day, `YYYY-MM-DD`.
 *  The shape only: a day no calendar has (31 Feb) is the writer's to refuse.
 *  The screen shows it in the app's own grammar ("9 Dec 2026"), never this. */
export const THROWAWAY_DATE_RE = /^[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$/

/** A day's number: whole days since 1 Jan 1970, by the calendar alone (no
 *  clock, no time zone), or null for a day that is not `YYYY-MM-DD` or that no
 *  calendar has (31 Feb, 30 Feb, 29 Feb outside a leap year). */
export function calendarDayNumber(day: unknown): number | null {
  if (typeof day !== 'string' || !THROWAWAY_DATE_RE.test(day)) return null
  const y = Number(day.slice(0, 4))
  const m = Number(day.slice(5, 7))
  const d = Number(day.slice(8, 10))
  const t = Date.UTC(y, m - 1, d)
  const back = new Date(t)
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null
  return Math.round(t / 86_400_000)
}

/** Whether `day` is a day a calendar has, written `YYYY-MM-DD`: the check
 *  every writer of `throwawayUntil` makes. */
export function isCalendarDay(day: unknown): day is string {
  return calendarDayNumber(day) !== null
}

/** The day `ms` falls on in this computer's own time zone, `YYYY-MM-DD`: the
 *  day a reading counts for and the "today" a throwaway's days are counted
 *  from. */
export function localDay(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** How many days from `today` to a throwaway's day: 0 on the day itself, 1
 *  the day before, below 0 once it has passed. Null when either is not a
 *  calendar day. */
export function throwawayDaysLeft(until: unknown, today: string): number | null {
  const a = calendarDayNumber(until)
  const b = calendarDayNumber(today)
  return a === null || b === null ? null : a - b
}

/** Whether a throwaway account's expiry is due `today` (owner, 12 Dec 2026):
 *  its day is past (it works all of its day; 25 Dec) and no expiry has applied
 *  since (`throwawayExpiredOn`). A day changed to a later one
 *  re-arms it. */
export function throwawayExpiryDue(a: Pick<AccountProfile, 'throwaway' | 'throwawayUntil' | 'throwawayExpiredOn'>, today: string): boolean {
  if (a.throwaway !== true) return false
  const left = throwawayDaysLeft(a.throwawayUntil, today)
  return left !== null && left < 0 && (a.throwawayExpiredOn ?? '') <= (a.throwawayUntil as string)
}

/** An account the user has just made active (Make active, or a sign-in; #910):
 *  one whose throwaway day has passed and was not applied yet takes `today` as
 *  the day applied, so the next pass does not undo it. Any other comes back as
 *  it was given. */
export function withPassedDayApplied<T extends Pick<AccountProfile, 'throwaway' | 'throwawayUntil' | 'throwawayExpiredOn'>>(a: T, today: string): T {
  return throwawayExpiryDue(a, today) ? { ...a, throwawayExpiredOn: today } : a
}

/** Whether changing the throwaway mark to `mark` lifts the day applied to an
 *  account with these fields (#910): its day was applied (`throwawayExpiredOn`,
 *  and not the user's own Make inactive), and that day no longer stands, the
 *  mark cleared or its day moved to one that has not passed. The applied day is
 *  then dropped, and an account that is inactive is made active again. A mark
 *  left with no day lifts nothing. */
export function throwawayDayLifted(
  was: Pick<AccountProfile, 'throwawayExpiredOn' | 'inactiveByHand'>,
  mark: { throwaway: boolean; throwawayUntil?: string },
  today: string,
): boolean {
  if (!was.throwawayExpiredOn || was.inactiveByHand === true) return false
  if (!mark.throwaway) return true
  const left = throwawayDaysLeft(mark.throwawayUntil, today)
  return left !== null && left >= 0
}

/** The longest name an account may have (account-profiles' rename bound). */
export const ACCOUNT_NAME_MAX = 120

/**
 * The name an account is given when it is added with none (#534, the owner's
 * note of 6 Dec 2026): the provider's name and the next number, "Claude Code
 * 10". The number is one more than the provider's accounts already listed,
 * and more than any number a name of the same shape already uses, so it never
 * repeats one. `names` are the names of that provider's accounts as they are
 * now (an account with no name counts too). The caller marks the account
 * `nameIsDefault`.
 */
export function defaultAccountName(providerName: string, names: readonly unknown[]): string {
  const base = providerName.trim()
  const prefix = `${base} `
  let highest = 0
  for (const raw of names) {
    const name = typeof raw === 'string' ? raw.trim() : ''
    if (!name.startsWith(prefix)) continue
    const rest = name.slice(prefix.length)
    if (/^[1-9][0-9]{0,5}$/.test(rest)) highest = Math.max(highest, Number(rest))
  }
  return `${base} ${Math.max(names.length, highest) + 1}`.slice(0, ACCOUNT_NAME_MAX)
}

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
  /** The machine it runs on (its `did`); missing => This computer, unless
   *  `overSsh`. */
  machineId?: string
  /** It runs on another computer over the usual SSH path (no helper, so no
   *  machine id): not This computer. Missing => not so. */
  overSsh?: true
  /** A session on This computer: the id its held session has there (the
   *  Machines page's HeldSession.id), so a held session whose tab is closed
   *  is matched to its entry. Missing elsewhere. */
  heldId?: string
}

/** 2.1.3-beta.37 (crash recovery, phase 2): one entry of each saved config's
 *  record of the account it last ran on (config-accounts.json; the
 *  ACCOUNTS_CONFIG_ACCOUNTS channel's answer and its push). One per config,
 *  place and provider. Ids only: no e-mail, no name, no path, no credential. */
export interface ConfigAccountEntry {
  /** The saved config's id. */
  configId: string
  providerId: ProviderId
  /** The account it last ran on: a profile id for the provider whose
   *  accounts are the app's own profiles, a registry account id for the
   *  others. */
  accountId: string
  /** The machine it ran on through the session helper (its device id);
   *  missing => This computer. */
  machineId?: string
}

/** ACCOUNTS_CONFIG_ACCOUNT_FORGET's request: a config's record is let go
 *  (all its places, or with `thisComputer` this computer's only), for one
 *  provider or, with none named, for every one. */
export interface ForgetConfigAccountRequest {
  configId: string
  providerId?: ProviderId
  /** This computer's entry only: the config's entries for machines stay. */
  thisComputer?: true
}
