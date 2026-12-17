/**
 * Saved views on the Accounts page (plan section
 * 3.1 and D22). A view is a name and a list of rules, all of which must hold.
 *
 * 2.1.3-beta.31. Lane L0 fixed the shapes; lane L1 (this file's code) adds
 * the one pure matcher that the list and the view editor's live count both
 * use, the readers of the two settings keys that keep the views and the
 * chosen context (`accountViews`, `accountContext`), and the one count of
 * the sessions running on each account that the page's "In use" reads.
 * Pure: no store, no I/O, nothing of Electron.
 */
import type { ProviderId } from './types'
import { isProviderId } from './providers/ids'
import { stripSpoofableText } from './safe-text'
import { throwawayDaysLeft, type SessionAccountEntry } from './account-types'
import type { HeldSession } from './machines'
import type { RemoteKeptSession } from './remote-machines'
import type { DetachedRemote } from './types'

/** One rule of a view. */
export type AccountViewRule =
  /** The account has a session running now (the page's merged count), or none. */
  | { kind: 'inUse'; is: boolean }
  /** What is left of its weekly window: at least, or at most, `percent` (0 to 100). */
  | { kind: 'weeklyLeft'; op: 'atLeast' | 'atMost'; percent: number }
  /** It belongs to this provider. */
  | { kind: 'provider'; providerId: ProviderId }
  /** It is a throwaway (shared/account-types.ts AccountProfile.throwaway), or not. */
  | { kind: 'throwaway'; is: boolean }
  /** A throwaway whose day comes within `days` days of today. */
  | { kind: 'expiresWithin'; days: number }
  /** D22: it may be picked for sessions (account-types.ts isAccountActive), or not. */
  | { kind: 'active'; is: boolean }

/** One saved view. */
export interface AccountView {
  /** Stable id, given when the view is first saved. */
  id: string
  name: string
  rules: AccountViewRule[]
}

// -- Bounds ------------------------------------------------------------------
// What a saved view may hold. The settings file is the user's, and a value
// read from it is trusted no further than these.

/** The most views kept. */
export const ACCOUNT_VIEWS_MAX = 50
/** The longest name a view may have. */
export const ACCOUNT_VIEW_NAME_MAX = 60
/** The most rules one view may have. */
export const ACCOUNT_VIEW_RULES_MAX = 12
/** The most days an "Expires within" rule may name. */
export const EXPIRES_WITHIN_DAYS_MAX = 366
/** A view's id. */
export const ACCOUNT_VIEW_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

// -- The matcher -------------------------------------------------------------

/** What a rule asks about one account, as the page has it now. */
export interface AccountViewSubject {
  providerId: ProviderId
  /** It has a session running now: the merged count (sessionsOnAccounts). */
  inUse: boolean
  /** What is left of its weekly window now, 0 to 100, or null when no
   *  reading reports one. */
  weeklyLeft: number | null
  throwaway: boolean
  /** With `throwaway`: its day, `YYYY-MM-DD`. */
  throwawayUntil?: string
  /** It may be picked for sessions (isAccountActive; a registry account's
   *  lifecycle `active`). */
  active: boolean
}

/** Whether one rule holds for an account. `today` is `YYYY-MM-DD`
 *  (account-types.ts localDay). A weekly rule never holds for an account no
 *  reading reports a week for: nothing is known of what is left. "Expires
 *  within N days" holds for a throwaway with a day N days away or less, a day
 *  already passed included (it has dropped to the free plan); never for one
 *  that is not a throwaway or has no day. */
export function ruleHolds(rule: AccountViewRule, a: AccountViewSubject, today: string): boolean {
  switch (rule.kind) {
    case 'inUse': return a.inUse === rule.is
    case 'weeklyLeft':
      if (a.weeklyLeft === null || !Number.isFinite(a.weeklyLeft)) return false
      return rule.op === 'atLeast' ? a.weeklyLeft >= rule.percent : a.weeklyLeft <= rule.percent
    case 'provider': return a.providerId === rule.providerId
    case 'throwaway': return a.throwaway === rule.is
    case 'expiresWithin': {
      if (!a.throwaway) return false
      const left = throwawayDaysLeft(a.throwawayUntil, today)
      return left !== null && left <= rule.days
    }
    case 'active': return a.active === rule.is
  }
}

/** Whether an account shows in a view: every rule holds. A view with no
 *  rule shows every account. The one matcher the list and the view
 *  editor's live count both use. */
export function accountMatchesView(a: AccountViewSubject, view: Pick<AccountView, 'rules'>, today: string): boolean {
  return view.rules.every((r) => ruleHolds(r, a, today))
}

/** How many accounts a view shows (the count beside "Add rule"). */
export function countMatching(accounts: readonly AccountViewSubject[], view: Pick<AccountView, 'rules'>, today: string): number {
  return accounts.filter((a) => accountMatchesView(a, view, today)).length
}

// -- The two settings keys ----------------------------------------------------

/** The context the page shows (settings.accountContext): Availability (the
 *  default; available and in-use accounts, with its "Hide in use" switch),
 *  All, or a saved view; and the pressed harness chip, when one is. */
export interface AccountContext {
  kind: 'availability' | 'all' | 'view'
  /** With `view`: the view's id. */
  viewId?: string
  /** Availability's "Hide in use" switch. Kept while another context is
   *  shown, so it is as it was on the way back. */
  hideInUse?: boolean
  /** The pressed harness chip (beta.31's overview tile before it): only this
   *  provider's accounts. Missing => every provider. */
  providerId?: ProviderId
}

export const DEFAULT_ACCOUNT_CONTEXT: AccountContext = { kind: 'availability' }

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
const isBool = (v: unknown): v is boolean => typeof v === 'boolean'

/** One rule as it was saved, or null when it is not one this build reads. */
export function accountViewRuleOf(raw: unknown): AccountViewRule | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  switch (r.kind) {
    case 'inUse': return isBool(r.is) ? { kind: 'inUse', is: r.is } : null
    case 'throwaway': return isBool(r.is) ? { kind: 'throwaway', is: r.is } : null
    case 'active': return isBool(r.is) ? { kind: 'active', is: r.is } : null
    case 'weeklyLeft':
      return (r.op === 'atLeast' || r.op === 'atMost') && isInt(r.percent, 0, 100) ? { kind: 'weeklyLeft', op: r.op, percent: r.percent } : null
    case 'provider': return isProviderId(r.providerId) ? { kind: 'provider', providerId: r.providerId } : null
    case 'expiresWithin': return isInt(r.days, 0, EXPIRES_WITHIN_DAYS_MAX) ? { kind: 'expiresWithin', days: r.days } : null
    default: return null
  }
}

/** A view's name as it is kept: what a reader cannot see out, runs of space
 *  made one, trimmed, within the bound; '' when nothing is left. */
export function accountViewNameOf(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return stripSpoofableText(raw, ACCOUNT_VIEW_NAME_MAX * 4).replace(/\s+/g, ' ').trim().slice(0, ACCOUNT_VIEW_NAME_MAX).trim()
}

/**
 * The saved views, read from a saved value: each a view with a well-formed
 * id (each id once) and a name, its rules those this build reads (a rule it
 * does not is dropped, never the view), within the bounds. A value that is
 * not a list is no views, so a hand-edited or damaged value cannot break the
 * page or Settings.
 */
export function accountViewsOf(raw: unknown): AccountView[] {
  if (!Array.isArray(raw)) return []
  const out: AccountView[] = []
  const ids = new Set<string>()
  for (const v of raw) {
    if (out.length >= ACCOUNT_VIEWS_MAX) break
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue
    const o = v as Record<string, unknown>
    if (typeof o.id !== 'string' || !ACCOUNT_VIEW_ID_RE.test(o.id) || ids.has(o.id)) continue
    const name = accountViewNameOf(o.name)
    if (!name) continue
    const rules = (Array.isArray(o.rules) ? o.rules : [])
      .map(accountViewRuleOf)
      .filter((r): r is AccountViewRule => r !== null)
      .slice(0, ACCOUNT_VIEW_RULES_MAX)
    ids.add(o.id)
    out.push({ id: o.id, name, rules })
  }
  return out
}

/** The chosen context, read from a saved value: a view that is no longer
 *  saved reads as Availability, and anything not well formed as the default. */
export function accountContextOf(raw: unknown, views: readonly Pick<AccountView, 'id'>[]): AccountContext {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_ACCOUNT_CONTEXT }
  const r = raw as Record<string, unknown>
  const extra: Pick<AccountContext, 'hideInUse' | 'providerId'> = {
    ...(r.hideInUse === true ? { hideInUse: true } : {}),
    ...(isProviderId(r.providerId) ? { providerId: r.providerId } : {}),
  }
  if (r.kind === 'all') return { kind: 'all', ...extra }
  if (r.kind === 'view' && typeof r.viewId === 'string' && views.some((v) => v.id === r.viewId)) return { kind: 'view', viewId: r.viewId, ...extra }
  return { kind: 'availability', ...extra }
}

// -- Sessions per account (the page's "In use"; owner note a3) ---------------

/** The key the page keys an account by: `<provider id>:<account id>`. */
export function accountKeyOf(providerId: ProviderId, accountId: string): string {
  return `${providerId}:${accountId}`
}

/** Where a running session was found. */
export type AccountSessionSource = 'tab' | 'held' | 'kept' | 'left-running'

/** One session running on an account, as the page's pill and the bar's
 *  Running list show it. */
export interface AccountRunningSession {
  /** What makes it one: its app session id when that is known, else the
   *  held session's own id (`held:<id>`). */
  key: string
  /** The app session id (a tab's id), when known. */
  sessionId: string | null
  providerId: ProviderId
  accountId: string
  title: string
  from: AccountSessionSource
  /** The machine it runs on, when it is not This computer. */
  machineId?: string
  /** It runs on another computer over the usual SSH path. */
  overSsh?: true
}

/** What the count is made of. Each source is what the page already has. */
export interface AccountSessionSources {
  /** This window's tabs that run on an account now (started and not ended,
   *  not terminal-only), each with the account the page resolves for it (a
   *  Claude Code tab that names none runs on the primary account). */
  tabs?: ReadonlyArray<{ sessionId: string; providerId: ProviderId; accountId: string; title: string }>
  /** The sessions the session helper holds on This computer (the Machines
   *  page's MachineStatus.sessions). */
  held?: ReadonlyArray<Pick<HeldSession, 'id' | 'kind' | 'label' | 'tabId' | 'accountId' | 'run'>>
  /** The sessions kept on each machine that was listed. */
  kept?: ReadonlyArray<{ did: string; sessions: ReadonlyArray<RemoteKeptSession> }>
  /** The left-running entries not known to be dead. */
  leftRunning?: ReadonlyArray<Pick<DetachedRemote, 'sessionId' | 'label' | 'did'>>
  /** The app's own record of the sessions it started (accounts:sessions). */
  record: readonly SessionAccountEntry[]
}

/**
 * The sessions running on each account, keyed accountKeyOf (plan 3.1,
 * "Sessions per account"): the union, once per app session id, of this
 * window's tabs, the sessions held on This computer, the sessions kept on
 * machines whose program still runs, and the left-running entries not known
 * to be dead. A session whose account is not known is not counted: a held one
 * that names none, a kept or left-running one the record does not hold, and
 * a held agent session that is a report (`run`), which no tab shows. The
 * first source that has a session gives its title (a tab's own first).
 * The length of an account's list is its pill; more than none is "In use".
 */
export function sessionsOnAccounts(s: AccountSessionSources): Map<string, AccountRunningSession[]> {
  const record = new Map<string, SessionAccountEntry>()
  const byHeld = new Map<string, SessionAccountEntry>()
  for (const e of s.record) {
    record.set(e.sessionId, e)
    if (e.heldId) byHeld.set(e.heldId, e)
  }
  const seen = new Set<string>()
  const out = new Map<string, AccountRunningSession[]>()
  const add = (x: AccountRunningSession): void => {
    if (seen.has(x.key)) return
    seen.add(x.key)
    const k = accountKeyOf(x.providerId, x.accountId)
    const list = out.get(k)
    if (list) list.push(x)
    else out.set(k, [x])
  }
  const where = (e: SessionAccountEntry | undefined): Pick<AccountRunningSession, 'machineId' | 'overSsh'> =>
    e?.machineId ? { machineId: e.machineId } : e?.overSsh ? { overSsh: true } : {}

  for (const t of s.tabs ?? []) {
    if (!t.sessionId || !t.accountId || !isProviderId(t.providerId)) continue
    add({ key: t.sessionId, sessionId: t.sessionId, providerId: t.providerId, accountId: t.accountId, title: t.title, from: 'tab', ...where(record.get(t.sessionId)) })
  }
  for (const h of s.held ?? []) {
    if (h.run === true || !isProviderId(h.kind)) continue
    // Its entry: by its tab while one shows it, else by its held id.
    const found = (h.tabId ? record.get(h.tabId) : undefined) ?? byHeld.get(h.id)
    const e = found && found.providerId === h.kind ? found : undefined
    const accountId = h.accountId ?? e?.accountId
    if (!accountId) continue
    const sessionId = h.tabId ?? e?.sessionId ?? null
    add({ key: sessionId ?? `held:${h.id}`, sessionId, providerId: h.kind, accountId, title: e?.title || h.label, from: 'held' })
  }
  for (const m of s.kept ?? []) {
    for (const k of m.sessions) {
      if (!k.running || !k.appSessionId) continue
      const e = record.get(k.appSessionId)
      if (!e) continue
      add({ key: k.appSessionId, sessionId: k.appSessionId, providerId: e.providerId, accountId: k.accountId ?? e.accountId, title: k.title ?? e.title, from: 'kept', machineId: m.did })
    }
  }
  for (const d of s.leftRunning ?? []) {
    const e = record.get(d.sessionId)
    if (!e) continue
    add({ key: d.sessionId, sessionId: d.sessionId, providerId: e.providerId, accountId: e.accountId, title: e.title || d.label, from: 'left-running', ...(d.did ? { machineId: d.did } : where(e)) })
  }
  return out
}

/** The accounts with a session running now (the page's `inUse`), keyed
 *  accountKeyOf. */
export function accountsInUse(s: AccountSessionSources): Set<string> {
  return new Set(sessionsOnAccounts(s).keys())
}
