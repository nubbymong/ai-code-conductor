// The Accounts page's ledger (nubbymong/aicc_planning#499): one line per
// account, read across the same columns (Account, Usage, Sign-in, Web
// session). Pure: no React, no IPC, no store state. Each line's
// place comes from the Account usage page's own entries and bands
// (accountUsageGrid.ts, unchanged), and every date on the page reads in one
// grammar: "Until 22 Dec", "Ends in 5 days", "Expired 28 Nov". The 7 and 2
// day steps are describeAuthWindow's own, applied to all three sign-in layers.
import { describeAuthWindow, type ProfileAuthInfo } from '../../../shared/account-auth'
import { accountPlanLabel } from '../../../shared/account-plan'
import { isAccountActive, type AccountDashboardFields, type AccountProfile, type AccountUsageHistory } from '../../../shared/account-types'
import type { AccountRunningSession, AccountViewSubject } from '../../../shared/account-views'
import { resolveAccountColourKey } from '../../../shared/account-chip-color'
import type { IdentityColorKey } from '../../../shared/identity-colors'
import type { AccountWebSession, CodexWebSessionView } from '../../../shared/account-web-session'
import type { AccountView, AccountsSnapshot, ProviderAccountUsageView, ProviderId } from '../../../shared/providers'
import type { AccountUsage } from '../../../shared/usage-types'
import { USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_WRONG_ACCOUNT } from '../../../shared/usage-types'
import { joinNames } from '../../../shared/host-accounts'
import { accountViewEntry, usageRowEntry, type UsageGridEntry } from '../../utils/accountUsageGrid'
import { profilesInAddedOrder } from '../../stores/accountProfilesStore'
import {
  accountDisplayName, accountForLegacyId, accountState, confirmEachLaunchWhy, identityOf, linkedAccountLabel, linkedAccounts, managedListProviders,
  providerView, selectProviderAccounts, showsReviewerBadge,
} from '../../stores/providerAccountsStore'
import { PROVIDER_NAMES } from '../../provider-names'
import type { AccountKey, AccountsPageData } from './model'
import { historyKeyOf } from './accountsApi'
import { CANNOT_CHECK_HERE, NEEDS_ATTENTION } from './words'

/** The provider whose accounts are the app's own profiles (profiles.json):
 *  Claude Code's. Every other provider's accounts are the registry's. */
export const PROFILES_PROVIDER: ProviderId = 'claude'

const DAY = 86_400_000
/** A date further than this from now names its year ("2 Dec 2027"). */
const YEAR_SHOWN_AFTER = 180 * DAY

/** How a cell's words are coloured. Colour is never the only signal: a
 *  warning or danger cell also says something different. */
export type CellTone = 'plain' | 'muted' | 'warning' | 'danger'

/** What a cell says: one short phrase, its tone, and a second quiet line. */
export interface CellText {
  text: string
  tone: CellTone
  sub?: string
  /** The sentence the text stands for, where the text cuts it to a state
   *  (planning #565): its hover. */
  title?: string
}

// --- Dates ---

/** "22 Dec"; "2 Dec 2027" when the date is far from now. */
export function shortDate(ts: number, now: number): string {
  const far = Math.abs(ts - now) > YEAR_SHOWN_AFTER
  try {
    return new Date(ts).toLocaleDateString([], far ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' })
  } catch { return '' }
}

/** Whole calendar days from `now` to `ts` (0: the same day). */
export function calendarDays(now: number, ts: number): number {
  const a = new Date(now)
  const b = new Date(ts)
  const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())
  const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())
  return Math.round((db - da) / DAY)
}

/** How far off an end is: more than a week, under a week, under two days, past. */
export type EndLevel = 'ok' | 'soon' | 'very-soon' | 'ended'

/** The one grammar for a date something ends on: "Until 22 Dec" (a week or
 *  more away), "Ends in 5 days", "Ends tomorrow", "Ends today", "Expired 28
 *  Nov". The steps are describeAuthWindow's (7 days, 2 days). */
export function endDate(expiry: number, now: number): { text: string; level: EndLevel } {
  const w = describeAuthWindow({ hasRefreshToken: true, refreshTokenExpiresAt: expiry }, now)
  if (w.tone === 'expired') return { text: `Expired ${shortDate(expiry, now)}`, level: 'ended' }
  if (w.tone === 'ok' || w.tone === 'unknown') return { text: `Until ${shortDate(expiry, now)}`, level: 'ok' }
  const days = calendarDays(now, expiry)
  const text = days <= 0 ? 'Ends today' : days === 1 ? 'Ends tomorrow' : `Ends in ${days} days`
  return { text, level: w.tone === 'warning' ? 'soon' : 'very-soon' }
}

const LEVEL_TONE: Readonly<Record<EndLevel, CellTone>> = { ok: 'plain', soon: 'warning', 'very-soon': 'danger', ended: 'danger' }

/** A sign-in's end said as a sentence, from the same grammar: "Signed in
 *  until 22 Dec", "Sign-in ends in 5 days", "Sign-in expired 28 Nov". The
 *  details bar says it only where its Sign-in row names a problem instead. */
export function signInDateLine(expiry: number, now: number): { text: string; tone: CellTone } {
  const d = endDate(expiry, now)
  const text = d.level === 'ok' ? `Signed in until ${shortDate(expiry, now)}` : `Sign-in ${d.text.charAt(0).toLowerCase()}${d.text.slice(1)}`
  return { text, tone: LEVEL_TONE[d.level] }
}

// --- One line per account ---

/** One account as the ledger draws it. */
export interface LedgerItem {
  /** The grid's key, `<provider>:<id>`. */
  key: string
  account: AccountKey
  /** Where the account lives: one of the app's profiles (profiles.json, with
   *  its own sign-in on this computer and its web session), or a registry
   *  account. */
  source: 'profile' | 'registry'
  providerId: ProviderId
  /** Its place: state, band, figures (accountUsageGrid.ts). */
  entry: UsageGridEntry
  /** The name it leads with; the email when it has no name. */
  name: string
  /** The email under the name (null when the name is the email, or none). */
  email: string | null
  colourKey: IdentityColorKey
  /** The plan the account reports; null for no pill. */
  plan: string | null
  /** Primary, Reviewer, Default, Confirm each launch: plain words after
   *  the email. */
  roles: string[]
  /** The other live accounts on its identity, as "Linked with" names them. */
  linked: LinkedAccount[]
  /** Why it cannot run code reviews: the hover of the details bar's
   *  Reviews row, which says "Cannot run reviews"; null when nothing stops
   *  it. */
  reviews: string | null
  /** Its launches are confirmed each time (this computer's own sign-in, or
   *  an unverified one): why, as a clause; null otherwise. */
  confirmWhy: string | null
  /** A profile whose sign-in never finished: no email is recorded for it. */
  setupIncomplete: boolean
  /** Titles of the tabs running on it now. */
  running: readonly string[]
  /** 2.1.3-beta.31 (#534): the sessions running on it, merged from every
   *  place the app knows of (AccountsPageData.sessions): the pill's count,
   *  the bar's Running list. `entry.inUse` is true when there is one. */
  sessions: readonly AccountRunningSession[]
  /** The reading's own "a session is open on it" (usageRowInUse,
   *  accountViewInUse), before the merge: figuresAreEstimate reads this, so
   *  an account whose only session has no tab here keeps its figures and
   *  does not wait for a session's reading. */
  readingInUse: boolean
  /** It may be picked for sessions (isAccountActive; a registry account's
   *  lifecycle `active`). */
  active: boolean
  throwaway: boolean
  /** With `throwaway`: its day, YYYY-MM-DD, when one was entered. */
  throwawayUntil?: string
  /** Its name is the default the app gave it when it was added (the
   *  provider's name and the next number), not one the user chose: the
   *  details bar asks for a better one. */
  nameIsDefault: boolean
  /** Its kept usage history: the spark and the bar's weekly curve. */
  history?: AccountUsageHistory
  /** What a saved view's rules ask of it. */
  subject: AccountViewSubject
  /** It may be made inactive or active from the page: false for the primary. */
  primary: boolean
  /** Its registry record (a Claude Code profile's mirror, or the Codex account). */
  registry?: AccountView
  // Claude Code only.
  profile?: AccountProfile
  row?: AccountUsage
  auth?: ProfileAuthInfo
  lastOkAt?: number
  // Codex only.
  view?: ProviderAccountUsageView
}

/** A linked account as its line names it. */
export interface LinkedAccount {
  providerId: ProviderId
  providerName: string
  label: string
}

/** The accounts linked with this one ("Linked with"), from the registry. */
function linkedOf(snapshot: AccountsSnapshot | null, account: AccountView | undefined): LinkedAccount[] {
  if (!account) return []
  return linkedAccounts(snapshot, account).map((a) => ({
    providerId: a.providerId,
    providerName: providerView(snapshot, a.providerId)?.displayName ?? PROVIDER_NAMES[a.providerId],
    label: linkedAccountLabel(snapshot, a),
  }))
}

/** Why a profile cannot run code reviews, in the words its Settings row
 *  used: the platform's own refusal (on macOS, said plainly), or that the
 *  app could not tell. */
function profileReviewRefusal(account: AccountView | undefined, platform: AccountsPageData['platform']): string | null {
  const refusal = account?.reviewRefusal
  if (!refusal) return null
  if (refusal.reason === 'platform') return platform === 'darwin' ? 'Can’t run Claude reviews on macOS.' : refusal.message
  return 'Can’t check whether this account can run reviews right now.'
}

/** The name a Claude Code line leads with, as its Account usage card does:
 *  the identity's name unless it is the email; else the email; else the
 *  profile's own name. */
function claudeName(friendly: string | undefined, email: string | null, plain: string): { title: string; hasName: boolean } {
  const named = friendly?.trim()
  const hasName = !!named && named !== email
  return { title: hasName ? named! : (email || plain), hasName }
}

/** Every account the page can show, in the list's own order (Claude Code's
 *  profiles in the order they were added, then each Codex account, usable
 *  ones first): the order ties keep once the bands sort them. */
export function ledgerItems(d: AccountsPageData): LedgerItem[] {
  const out: BaseItem[] = []
  const snapshot = d.accounts
  const loading = !!d.reading
  if (d.profiles.on) {
    for (const p of profilesInAddedOrder(d.profiles.list ?? [])) {
      const row = d.profiles.usage[p.id]
      const auth = d.profiles.auth[p.id]
      const registry = accountForLegacyId(snapshot, PROFILES_PROVIDER, p.id)
      const identity = registry ? identityOf(snapshot, registry) : undefined
      const email = row?.email || p.accountEmail || null
      const { title, hasName } = claudeName(identity?.friendlyName ?? (p.name?.trim() || undefined), email, row?.name || p.name || 'Account')
      const key = `${PROFILES_PROVIDER}:${p.id}`
      const roles: string[] = []
      if (p.isPrimary) roles.push('Primary')
      if (registry && showsReviewerBadge(registry)) roles.push('Reviewer')
      const setupIncomplete = !p.accountEmail
      if (setupIncomplete) roles.unshift('Setup incomplete')
      out.push({
        key,
        account: { providerId: PROFILES_PROVIDER, id: p.id, source: 'profile' },
        source: 'profile',
        providerId: PROFILES_PROVIDER,
        entry: usageRowEntry(PROFILES_PROVIDER, p.id, title, row, { active: isAccountActive(p), now: d.now, loading: loading && !row }),
        name: title,
        email: hasName ? email : null,
        colourKey: (identity?.colourKey as IdentityColorKey | undefined) ?? resolveAccountColourKey(p.accountEmail || undefined, d.profiles.colourOverrides as Record<string, IdentityColorKey> | undefined, p.colourKey),
        plan: accountPlanLabel(auth?.planDisplayName),
        roles,
        linked: linkedOf(snapshot, registry),
        reviews: profileReviewRefusal(registry, d.platform),
        confirmWhy: null,
        setupIncomplete,
        running: d.running[key] ?? [],
        primary: !!p.isPrimary,
        registry,
        profile: p,
        row,
        auth,
        lastOkAt: d.profiles.lastOkAt[p.id],
      })
    }
  }
  if (d.registry.on) {
    for (const a of managedListProviders(snapshot).flatMap((p) => selectProviderAccounts(snapshot, p.providerId))) {
      const view = d.registry.usage[a.id]
      const name = accountDisplayName(snapshot, a)
      const key = `${a.providerId}:${a.id}`
      const email = a.external ? null : a.providerLabel?.trim() || null
      const roles: string[] = []
      if (a.lifecycle === 'active' && a.isProviderDefault) roles.push('Default')
      if (showsReviewerBadge(a)) roles.push('Reviewer')
      // A sign-in confirmed at each launch cannot run reviews: the line says
      // so in its roles, and the details bar says why.
      const confirmWhy = a.external || a.unverified ? confirmEachLaunchWhy(a) : null
      if (confirmWhy) roles.push('Confirm each launch')
      out.push({
        key,
        account: { providerId: a.providerId, id: a.id, source: 'registry' },
        source: 'registry',
        providerId: a.providerId,
        entry: accountViewEntry(a, name, view, { now: d.now, loading: loading && !view }),
        name,
        email: email && email !== name ? email : null,
        colourKey: (identityOf(snapshot, a)?.colourKey as IdentityColorKey | undefined) ?? 'mauve',
        plan: view?.planLabel || a.planLabel || null,
        roles,
        linked: linkedOf(snapshot, a),
        reviews: confirmWhy ? `Cannot run reviews: ${confirmWhy}.` : null,
        confirmWhy,
        setupIncomplete: false,
        running: d.running[key] ?? [],
        primary: false,
        registry: a,
        view,
      })
    }
  }
  return out.map((it) => withDashboard(it, d))
}

/** The pieces a line has as the list sees it before the merge: the rest is
 *  added by withDashboard. */
type BaseItem = Omit<LedgerItem, 'sessions' | 'readingInUse' | 'active' | 'throwaway' | 'throwawayUntil' | 'nameIsDefault' | 'history' | 'subject'>

/** This window's tabs on an account, as sessions, for a page given no merged
 *  count (the Machines page's account rows). */
function tabSessions(it: BaseItem): AccountRunningSession[] {
  return it.running.map((title, i) => ({ key: `${it.key}#${i}`, sessionId: null, providerId: it.providerId, accountId: it.account.id, title, from: 'tab' }))
}

/** A line's dashboard facts (#534): its merged sessions (In use when it has
 *  one), its active state, its throwaway mark, whether its name is the
 *  default one, its history, and what a view asks of it. */
function withDashboard(it: BaseItem, d: AccountsPageData): LedgerItem {
  const sessions = d.sessions ? (d.sessions.get(it.key) ?? []) : tabSessions(it)
  const marks: AccountDashboardFields | undefined = it.source === 'profile' ? it.profile : (it.registry as (AccountView & AccountDashboardFields) | undefined)
  const throwaway = marks?.throwaway === true
  const throwawayUntil = throwaway && typeof marks?.throwawayUntil === 'string' ? marks.throwawayUntil : undefined
  const active = it.source === 'profile' ? (it.profile ? isAccountActive(it.profile) : true) : it.registry?.lifecycle === 'active'
  // The band reads the merged sessions alone (plan 3.1), so the band, the
  // tile, Availability, "Hide in use", the pill and the bar's Running list
  // agree: a reading that says a session is open with no session the app
  // knows of is not In use here. A page given no merged count (the Machines
  // page's account rows) keeps the reading's own in-use beside its tabs.
  const inUse = d.sessions ? sessions.length > 0 : it.entry.inUse || sessions.length > 0
  const entry = inUse === it.entry.inUse ? it.entry : { ...it.entry, inUse }
  return {
    ...it,
    entry,
    sessions,
    readingInUse: it.entry.inUse,
    active,
    throwaway,
    ...(throwawayUntil ? { throwawayUntil } : {}),
    nameIsDefault: marks?.nameIsDefault === true,
    history: d.history?.[historyKeyOf(it.source, it.account.id)],
    subject: {
      providerId: it.providerId,
      inUse,
      weeklyLeft: entry.weeklyUsed === null ? null : 100 - entry.weeklyUsed,
      throwaway,
      ...(throwawayUntil ? { throwawayUntil } : {}),
      active,
    },
  }
}

/** A Claude Code profile's name as other lines name it (a duplicate's
 *  "Same as Work"): its own name before its email. */
export function nameOfProfile(items: readonly LedgerItem[], profileId: string): string | undefined {
  return items.find((i) => i.source === 'profile' && i.account.id === profileId)?.name
}

// --- The three sign-in columns ---

/** This computer's Claude Code sign-in: its end date, or what is wrong with it. */
export function claudeSignInCell(auth: ProfileAuthInfo | undefined, row: AccountUsage | undefined, now: number, nameOf: (profileId: string) => string | undefined): CellText {
  const blocked = row?.status === 'needs-login'
  const dupIds = auth?.duplicateOfProfileIds ?? []
  if (row?.detail === USAGE_DETAIL_DUPLICATE || (!blocked && dupIds.length > 0)) {
    const problemIds = row?.signInProblem?.kind === 'duplicate' ? row.signInProblem.profileIds : dupIds
    const names = problemIds.map(nameOf).filter((n): n is string => !!n)
    return { text: names.length ? `Same as ${joinNames(names)}` : 'Same as another account', tone: blocked ? 'danger' : 'warning' }
  }
  if (row?.detail === USAGE_DETAIL_WRONG_ACCOUNT || auth?.identityMismatch) return { text: 'Wrong account', tone: blocked ? 'danger' : 'warning' }
  if (!auth) return { text: 'Not read yet', tone: 'muted' }
  if (auth.credentialsMissing) return { text: 'Not signed in', tone: 'danger' }
  if (auth.hasRefreshToken === false) return { text: 'Sign-in incomplete', tone: 'danger' }
  const expiry = auth.refreshTokenExpiresAt
  if (typeof expiry !== 'number' || !Number.isFinite(expiry) || expiry <= 0) {
    return blocked ? { text: 'Not signed in', tone: 'danger' } : { text: 'Signed in', tone: 'plain' }
  }
  const d = endDate(expiry, now)
  return { text: d.text, tone: LEVEL_TONE[d.level] }
}

/** A Codex account's sign-in: its state as Settings words it, never a date
 *  (the app never reads one). While it keeps the account from being used
 *  (`blocked`), it is red, as a Claude Code sign-in that has run out is: one
 *  fact, one tone, and this cell is the only place the row says it. */
export function codexSignInCell(account: AccountView, blocked = false): CellText {
  const s = accountState(account)
  const text = registrySignInWords(account, s.text)
  const title = text === s.text ? {} : { title: s.text }
  if (blocked && s.tone !== 'ok') return { text, tone: 'danger', ...title }
  return { text, tone: s.tone === 'ok' ? 'plain' : s.tone === 'warn' ? 'warning' : 'muted', ...title }
}

/** The store's state (accountState) in a word or two (planning #565, review
 *  F3): a blocked account, or one whose old sign-in is still there, "Needs
 *  attention"; one this computer cannot check, "Can't check here". Any other
 *  state is already a word or two. The store's sentence is the hover. */
function registrySignInWords(account: Pick<AccountView, 'operationalState' | 'oldSignInLeft' | 'lastKnownAuthState'>, text: string): string {
  if (account.operationalState === 'blocked' || account.oldSignInLeft) return NEEDS_ATTENTION
  if (account.lastKnownAuthState === 'unsupported') return CANNOT_CHECK_HERE
  return text
}

/** A web session's end. It only affects artifacts and never stops a session
 *  starting, so it is never coloured: an end that is near, or past, reads in
 *  the quiet tone, and its words say which. */
function webEnd(expiresAt: number | null | undefined, now: number): CellText {
  if (typeof expiresAt !== 'number') return { text: 'Signed in', tone: 'plain' }
  const d = endDate(expiresAt, now)
  return { text: d.text, tone: d.level === 'ok' ? 'plain' : 'muted' }
}

/** The claude.ai web session (artifacts). Optional: none is a quiet "None",
 *  so it never reads like the Sign-in cell beside it. */
export function claudeWebCell(web: AccountWebSession | null | undefined, unread: boolean, now: number): CellText {
  if (unread) return { text: 'Couldn’t check', tone: 'muted' }
  if (!web) return { text: 'None', tone: 'muted' }
  return webEnd(web.expiresAt, now)
}

/** The chatgpt.com web session of a Codex account. */
export function codexWebCell(view: CodexWebSessionView | undefined, now: number): CellText {
  if (!view) return { text: 'Couldn’t check', tone: 'muted' }
  if (view.unavailable) return { text: 'Not available', tone: 'muted' }
  if (view.status === 'none') return { text: 'None', tone: 'muted' }
  if (view.status === 'expired') return { text: typeof view.expiresAt === 'number' ? `Expired ${shortDate(view.expiresAt, now)}` : 'Expired', tone: 'muted' }
  return webEnd(view.expiresAt, now)
}

/** The claude.ai or chatgpt.com web session's state for the details bar. */
export type WebState = 'none' | 'active' | 'expired' | 'unread' | 'unavailable'

export function claudeWebState(web: AccountWebSession | null | undefined, unread: boolean, now: number): WebState {
  if (unread) return 'unread'
  if (!web) return 'none'
  return typeof web.expiresAt === 'number' && web.expiresAt <= now ? 'expired' : 'active'
}

export function codexWebState(view: CodexWebSessionView | undefined): WebState {
  if (!view) return 'unread'
  if (view.unavailable) return 'unavailable'
  return view.status
}

/** The page foot's line ("2 archived, 1 unfinished setup."): the archived
 *  registry accounts (Codex's) and unfinished setups, which Settings,
 *  Accounts still manages. Null when there are none. */
export function leftoversLine(snapshot: AccountsSnapshot | null): string | null {
  const managed = (id: ProviderId) => !!providerView(snapshot, id)?.managedAccounts
  const archived = (snapshot?.accounts ?? []).filter((a) => managed(a.providerId) && a.lifecycle === 'archived').length
  const setups = (snapshot?.pendingSetups ?? []).filter((s) => managed(s.providerId) && !s.replacesAccountId).length
  const parts: string[] = []
  if (archived) parts.push(`${archived} archived`)
  if (setups) parts.push(`${setups} unfinished setup${setups === 1 ? '' : 's'}`)
  if (!parts.length) return null
  const lead = parts.join(', ')
  return `${lead.charAt(0).toUpperCase()}${lead.slice(1)}.`
}

/** A line's sign-in today, as its dot and the bar's Sign-in row say it
 *  (#534): the profile's own cell, or the registry account's state. */
export function signInCellOf(item: LedgerItem, now: number, nameOf: (profileId: string) => string | undefined): CellText {
  if (item.source === 'profile') return claudeSignInCell(item.auth, item.row, now, nameOf)
  return item.registry ? codexSignInCell(item.registry, item.entry.state === 'sign-in') : { text: 'Not read yet', tone: 'muted' }
}

/** The account is signed in on this computer as itself (#540, the bar's
 *  Machines count): a sign-in that has not run out, that its provider has
 *  not blocked, on the account it is labelled with, and not shared with
 *  another profile. Amber "Ends in 5 days" and red "Ends tomorrow" still
 *  count; "Same as Work", "Wrong account", "Expired 7 Dec" and "Not signed
 *  in" do not. */
export function signedInHere(item: LedgerItem, now: number): boolean {
  if (item.entry.state === 'sign-in') return false
  if (item.source !== 'profile') return !!item.registry && codexSignInCell(item.registry).tone === 'plain'
  const auth = item.auth
  if (!auth || auth.credentialsMissing || auth.hasRefreshToken === false || auth.identityMismatch) return false
  if ((auth.duplicateOfProfileIds?.length ?? 0) > 0) return false
  const row = item.row
  if (row?.status === 'needs-login' || row?.detail === USAGE_DETAIL_DUPLICATE || row?.detail === USAGE_DETAIL_WRONG_ACCOUNT) return false
  const expiry = auth.refreshTokenExpiresAt
  return !(typeof expiry === 'number' && Number.isFinite(expiry) && expiry > 0 && expiry <= now)
}

/** A line's web session, as the bar's Web session row says it (#534). */
export function webCellOf(item: LedgerItem, d: Pick<AccountsPageData, 'profiles' | 'registry'>, now: number): CellText {
  if (item.source === 'profile') return claudeWebCell(d.profiles.web[item.account.id], (d.profiles.webUnread ?? []).includes(item.account.id), now)
  return codexWebCell(d.registry.web[item.account.id], now)
}
