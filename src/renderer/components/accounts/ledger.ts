// The Accounts page's ledger (nubbymong/aicc_planning#499): one line per
// account, read across the same five columns (Account, Usage, Sign-in, Web
// session, Setup token). Pure: no React, no IPC, no store state. Each line's
// place comes from the Account usage page's own entries and bands
// (accountUsageGrid.ts, unchanged), and every date on the page reads in one
// grammar: "Until 22 Dec", "Ends in 5 days", "Expired 28 Nov". The 7 and 2
// day steps are describeAuthWindow's own, applied to all three sign-in layers.
import { describeAuthWindow, type ProfileAuthInfo } from '../../../shared/account-auth'
import { accountPlanLabel } from '../../../shared/account-plan'
import { isAccountActive, type AccountProfile } from '../../../shared/account-types'
import { resolveAccountColourKey } from '../../../shared/account-chip-color'
import type { IdentityColorKey } from '../../../shared/identity-colors'
import type { AccountWebSession, CodexWebSessionView } from '../../../shared/account-web-session'
import type { AccountView, AccountsSnapshot, ProviderAccountUsageView, ProviderId } from '../../../shared/providers'
import type { AccountUsage } from '../../../shared/usage-types'
import { USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_WRONG_ACCOUNT } from '../../../shared/usage-types'
import { joinNames } from '../../../shared/host-accounts'
import { accountViewEntry, usageRowEntry, type UsageGridEntry } from '../../utils/accountUsageGrid'
import { profilesInAddedOrder } from '../../stores/accountProfilesStore'
import { accountDisplayName, accountForLegacyId, accountState, identityOf, providerView, selectProviderAccounts, showsReviewerBadge } from '../../stores/providerAccountsStore'
import type { AccountKey, AccountsPageData, RemoteSignIn, SetupTokenFacts } from './model'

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
}

// --- Dates ---

/** "22 Dec"; "2 Dec 2027" when the date is far from now. */
export function shortDate(ts: number, now: number): string {
  const far = Math.abs(ts - now) > YEAR_SHOWN_AFTER
  try {
    return new Date(ts).toLocaleDateString([], far ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' })
  } catch { return '' }
}

/** "2 Dec 2026". */
export function fullDate(ts: number): string {
  try { return new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) } catch { return '' }
}

/** Whole calendar days from `now` to `ts` (0: the same day). */
function calendarDays(now: number, ts: number): number {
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
 *  open line says it only where its Sign-in cell names a problem instead. */
export function signInDateLine(expiry: number, now: number): { text: string; tone: CellTone } {
  const d = endDate(expiry, now)
  const text = d.level === 'ok' ? `Signed in until ${shortDate(expiry, now)}` : `Sign-in ${d.text.charAt(0).toLowerCase()}${d.text.slice(1)}`
  return { text, tone: LEVEL_TONE[d.level] }
}

/** The menu's "Sign in again now" line on this page: the date it moves on,
 *  in the page's own grammar (never a day count). */
export function signInNowLine(expiry: number | undefined, now: number): string {
  const known = typeof expiry === 'number' && Number.isFinite(expiry) && expiry > now
  return known
    ? `Resets the sign-in date (now ${shortDate(expiry, now)}). Opens a terminal for this account.`
    : 'Resets the sign-in date. Opens a terminal for this account.'
}

// --- One line per account ---

/** One account as the ledger draws it. */
export interface LedgerItem {
  /** The grid's key, `<provider>:<id>`. */
  key: string
  account: AccountKey
  /** Where the account lives: a Claude Code profile (profiles.json, with
   *  its own sign-in, web session and setup token), or a registry account. */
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
  /** Primary, Reviewer, Default: plain words after the name. */
  roles: string[]
  /** Titles of the tabs running on it now. */
  running: readonly string[]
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
  const out: LedgerItem[] = []
  const snapshot = d.accounts
  const loading = !!d.reading
  if (d.claude.on) {
    for (const p of profilesInAddedOrder(d.claude.profiles ?? [])) {
      const row = d.claude.usage[p.id]
      const auth = d.claude.auth[p.id]
      const registry = accountForLegacyId(snapshot, 'claude', p.id)
      const identity = registry ? identityOf(snapshot, registry) : undefined
      const email = row?.email || p.accountEmail || null
      const { title, hasName } = claudeName(identity?.friendlyName ?? (p.name?.trim() || undefined), email, row?.name || p.name || 'Account')
      const key = `claude:${p.id}`
      const roles: string[] = []
      if (p.isPrimary) roles.push('Primary')
      if (registry && showsReviewerBadge(registry)) roles.push('Reviewer')
      out.push({
        key,
        account: { providerId: 'claude', id: p.id },
        source: 'profile',
        providerId: 'claude',
        entry: usageRowEntry('claude', p.id, title, row, { active: isAccountActive(p), now: d.now, loading: loading && !row }),
        name: title,
        email: hasName ? email : null,
        colourKey: (identity?.colourKey as IdentityColorKey | undefined) ?? resolveAccountColourKey(email ?? undefined, undefined, p.colourKey),
        plan: accountPlanLabel(auth?.planDisplayName),
        roles,
        running: d.running[key] ?? [],
        primary: !!p.isPrimary,
        registry,
        profile: p,
        row,
        auth,
        lastOkAt: d.claude.lastOkAt[p.id],
      })
    }
  }
  if (d.codex.on) {
    for (const a of selectProviderAccounts(snapshot, 'codex')) {
      const view = d.codex.usage[a.id]
      const name = accountDisplayName(snapshot, a)
      const key = `${a.providerId}:${a.id}`
      const email = a.external ? null : a.providerLabel?.trim() || null
      const roles: string[] = []
      if (a.lifecycle === 'active' && a.isProviderDefault) roles.push('Default')
      if (showsReviewerBadge(a)) roles.push('Reviewer')
      out.push({
        key,
        account: { providerId: 'codex', id: a.id },
        source: 'registry',
        providerId: 'codex',
        entry: accountViewEntry(a, name, view, { now: d.now, loading: loading && !view }),
        name,
        email: email && email !== name ? email : null,
        colourKey: (identityOf(snapshot, a)?.colourKey as IdentityColorKey | undefined) ?? 'mauve',
        plan: view?.planLabel || a.planLabel || null,
        roles,
        running: d.running[key] ?? [],
        primary: false,
        registry: a,
        view,
      })
    }
  }
  return out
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
  if (blocked && s.tone !== 'ok') return { text: s.text, tone: 'danger' }
  return { text: s.text, tone: s.tone === 'ok' ? 'plain' : s.tone === 'warn' ? 'warning' : 'muted' }
}

/** A web session's end. It only affects artifacts, so it is never red. */
function webEnd(expiresAt: number | null | undefined, now: number): CellText {
  if (typeof expiresAt !== 'number') return { text: 'Signed in', tone: 'plain' }
  const d = endDate(expiresAt, now)
  return { text: d.text, tone: d.level === 'ok' ? 'plain' : 'warning' }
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
  if (view.status === 'expired') return { text: typeof view.expiresAt === 'number' ? `Expired ${shortDate(view.expiresAt, now)}` : 'Expired', tone: 'warning' }
  return webEnd(view.expiresAt, now)
}

/** The claude.ai or chatgpt.com web session's state for the open line. */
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

// --- Setup token and Lend (proposed, #500 and #443) ---

/** A token the app can still lend: stored, readable and not ended. */
export function tokenUsable(facts: SetupTokenFacts | undefined, now: number): boolean {
  return !!facts && !facts.unreadable && facts.expiresAt > now
}

/** The setup token cell. A token that cannot be used is quiet unless the
 *  account is lent (then other machines cannot start a session on it). */
export function tokenCell(facts: SetupTokenFacts | undefined, lent: boolean, now: number): CellText {
  if (!facts) return { text: 'None', tone: 'muted' }
  const sub = lent ? 'Lent to other machines' : undefined
  if (facts.unreadable) return { text: 'Can’t be read', tone: lent ? 'danger' : 'muted', sub }
  const d = endDate(facts.expiresAt, now)
  const tone: CellTone = d.level === 'ended' ? (lent ? 'danger' : 'muted') : LEVEL_TONE[d.level]
  return { text: d.text, tone, sub }
}

/** The account's choice for its sessions on other machines; absent is
 *  "Sign in on that machine". */
export function remoteSignInOf(d: Pick<AccountsPageData, 'remoteSignIn'>, profileId: string): RemoteSignIn {
  return d.remoteSignIn[profileId] === 'lend' ? 'lend' : 'on-machine'
}

export const ON_MACHINE_LINE = 'Claude Code signs in on the machine the first time a tab opens there, and the sign-in stays on that machine.'
export const LEND_LINE = 'Sessions on other machines get this account’s setup token from this computer; nothing is saved there. Remote Control and claude.ai connectors do not work on a token.'
export const LEND_NEEDS_TOKEN_LINE = 'Lending needs a setup token. Generate one first.'
export const CODEX_OTHER_MACHINES_LINE = 'On other machines: Codex signs in on the machine the first time a tab opens there.'

/** What the "On other machines" line says for a Claude Code account: its
 *  choice, whether Lend can be chosen, and its one sentence. `canGenerate`:
 *  this computer can make a token now (it has a keyring); without one the
 *  sentence stops at what is wrong, and the keyring line says what to do. */
export function otherMachinesLine(choice: RemoteSignIn, facts: SetupTokenFacts | undefined, now: number, canGenerate = true): { lendable: boolean; sentence: string; tone: CellTone; hint?: string } {
  const usable = tokenUsable(facts, now)
  if (choice === 'lend' && facts && !usable) {
    const sentence = facts.unreadable
      ? 'The setup token can’t be read, so sessions on other machines cannot start.'
      : `The setup token expired on ${shortDate(facts.expiresAt, now)}, so sessions on other machines cannot start.${canGenerate ? ' Generate a new one.' : ''}`
    return { lendable: true, sentence, tone: 'danger' }
  }
  if (choice === 'lend') return { lendable: true, sentence: LEND_LINE, tone: 'muted' }
  return usable
    ? { lendable: true, sentence: ON_MACHINE_LINE, tone: 'muted' }
    : { lendable: false, sentence: ON_MACHINE_LINE, tone: 'muted', hint: canGenerate ? LEND_NEEDS_TOKEN_LINE : 'Lending needs a setup token.' }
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
