// The Account usage copy and the small parts the Accounts page draws with:
// the lines a reading shows in place of bars,
// why an account must sign in again, when a figure is from, the plan pill,
// the bar's colour, the quiet text button and the meters' placeholder. The
// words came here unchanged from the Account usage page, which this page
// replaces. The line's button, the segmented choice and the tooltip for cut
// text are the Machines page's too, and live in components/rows.
//
// One type scale for the whole page: 13 px for an account's name, 12 px for
// everything read, 11 px for quiet labels and notes; two weights (400, 500).
// One rhythm: every text line sits in a 20 px box, and every control is 24 px
// high with 12 px text.
import React from 'react'
import { FORM_LABEL_TRACK, WINDOW_COLS, WINDOW_ROW_PX } from './layout'
import { PendingPie } from './UsagePie'
import { titleWhenCut } from '../rows/RowParts'
import { CLAUDE_OFF_ACCOUNTS_LINE } from '../../lib/claudeOff'
import { countdownText } from '../../utils/accountUsageGrid'
import { relAgo } from '../../../shared/usage-labels'
import { joinNames } from '../../../shared/host-accounts'
import type { ProfileAuthInfo } from '../../../shared/account-auth'
import type { ProviderAccountUsageView } from '../../../shared/providers'
import {
  USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_EXPIRED, USAGE_DETAIL_WRONG_ACCOUNT, usageSignInProblem,
  type AccountUsage, type AllowanceCredits, type UsageSignInProblem,
} from '../../../shared/usage-types'

export const MUTED = 'var(--text-muted)'

/** D5 (usage UX, approved as drawn): the one line the page shows for Claude
 *  Code while it is switched off. */
export const CLAUDE_OFF_USAGE_LINE = CLAUDE_OFF_ACCOUNTS_LINE

/** Usage track MP4 (approved canvas, Account usage option A): the notes a
 *  Codex account shows in place of bars. */
export const NO_SESSION_YET_LINE = 'No session on this account yet. Its allowance shows after the first one.'
export const PER_TOKEN_LINE = 'Billed per token, so there is no plan allowance.'

export const UNAVAILABLE_LINE = 'Couldn’t load this account’s usage.'

/** An idle account with no reading at all yet.
 *  The background check reads it, unless no check will (its sign-in lapsed or
 *  was refused): then it reads when a session opens on it. */
export const NO_READING_LINE = 'No reading yet. The background check reads it.'
export const NO_READING_SESSION_LINE = 'No reading yet. It reads when you next open a session on it.'
/** #509: an account in use whose session has not reported yet. */
export const WAITING_FIRST_LINE = 'Waiting for its session’s first reading'
/** #509: a figure delivered by the account's open session is shown as live,
 *  and this old or older adds its age ("· 10 min ago"). */
export const LIVE_AGE_AFTER_MS = 2 * 60_000
const EXPIRED_NOTE = 'Its long-lived sign-in ran out, so Claude Code needs you to sign in once.'
const MISSING_NOTE = 'This account has no sign-in stored, so Claude Code needs you to sign in once.'
/** What a duplicate or wrong-account
 *  account says under its reason, and the button that clears it. */
const duplicateNote = (account: string | null) =>
  `Both are signed in to ${account ?? 'one account'}, so each renewal in one spends the other’s sign-in. Sign this profile in as its own account.`
const wrongAccountNote = (labelledAs: string | null) =>
  labelledAs ? `Sign it in again as ${labelledAs}, the account it is labelled with.` : 'Sign it in again as the account it is labelled with.'
/** A duplicate's button says "Sign in again" (one to three
 *  words); what it does for a duplicate is its hover. */
const DUPLICATE_ACTION = 'Sign in as its own account'

/** While a line counts down to a rate limit's
 *  end, the page re-renders every second. */
export const COUNTDOWN_TICK_MS = 1_000

/** A quieter button that reads as a link ("Change"): the same 24 px height
 *  and 12 px text as a LineButton, no border. */
export function TextButton({ children, onClick, disabled, testId, title }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; testId?: string; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="relative z-[1] inline-flex items-center h-6 px-1 rounded-[6px] text-[12px] leading-none whitespace-nowrap shrink-0 focus-ring hover:underline disabled:opacity-40"
      style={{ color: 'var(--brand)' }}
      data-testid={testId}
    >
      {children}
    </button>
  )
}

/** One row of the details bar's form: a quiet label and its value. */
export interface FormRowSpec {
  key: string
  label: string
  value: React.ReactNode
  testId?: string
}

export { FORM_LABEL_TRACK } from './layout'

/** One row of the details bar's form, on a 28 px pitch: an 11 px quiet label
 *  in the 96 px track, then the value and its buttons (24 px controls with
 *  2 px above and below; a 20 px line of text centred in the same 28). A
 *  value that wraps grows the row; its label stays on the first line. */
export function FormRow({ label, children, testId }: { label: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-start`} data-testid={testId} data-form-row="">
      <span className="text-[11px] leading-5 pt-1 truncate" style={{ color: MUTED }} onMouseEnter={titleWhenCut(label)} data-testid="accounts-form-label">{label}</span>
      <div className="min-w-0 min-h-7 py-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>{children}</div>
    </div>
  )
}

// The bar's windows before the first reading: two rows of shimmer, the
// height two windows take, on the windows' own grid (a label's line, the
// pie's round place, and the hours' track left empty), so nothing moves when
// they arrive. No label is drawn: the windows are discovered from a reading,
// never assumed.
export function MetersPending({ rows = 2, line = false }: { rows?: number; line?: boolean } = {}) {
  const shimmer = 'statusline-pending-track bg-surface1 rounded'
  return (
    <div className="flex flex-col" role="status" aria-busy="true" aria-label="Reading usage" data-testid="accounts-meters-pending">
      {line ? <div className="flex items-center h-5"><span className={`${shimmer} h-2.5`} style={{ width: 72 }} /></div> : Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`grid ${WINDOW_COLS} gap-x-3 items-center`} style={{ height: WINDOW_ROW_PX }} data-testid="accounts-meters-pending-row">
          <span className={`${shimmer} h-2.5`} style={{ width: 44 }} />
          <PendingPie testId="accounts-meters-pending-pie" />
          <span />
        </div>
      ))}
    </div>
  )
}

/** The plan beside an account's name: a quiet 11 px label in a hairline. No
 *  Refreshing and no Most room pill (#509, #510): the page asks for a read
 *  only through Refresh, on an account whose reading is more than 6 hours old
 *  or says No reading since reset (a running Refresh shows the pending
 *  figure, not a pill), and the groups
 *  and the room order already say which has room. */
export function PlanPill({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <span
      className="inline-flex items-center h-4 text-[11px] leading-none font-normal border border-surface1 rounded-full px-1.5 shrink-0"
      style={{ color: 'var(--text-secondary)' }}
      data-testid={testId}
    >
      {children}
    </span>
  )
}

/** The words before the details bar's countdown: its row's label (Usage read)
 *  already says whose figures they are. */
export const RATE_LIMITED_LEAD = 'Rate limited · next check in'
// The words before the page's countdown, under its contexts, and its
// tooltip (2.1.3-beta.32: a state, no sentence) are
// RATE_LIMITED_PAGE_LEAD and RATE_LIMITED_PAGE_TITLE in words.ts (review F7):
// whose check waits, the background check of idle accounts, not a session
// and not the usage itself (#517 UX review), is the tooltip.

/** #509: an idle account waiting out a rate limit says so, with the time left
 *  until the background check can read again, while it keeps its reading. A
 *  quiet note: the limit is on the app's background check, and never stops a
 *  session starting. #517: the page says it once, in its Usage heading (the
 *  pause is the host's, the same for every account waiting on it; `as` span,
 *  RATE_LIMITED_PAGE_LEAD), and the details bar on its own Usage read row;
 *  never on an account's line. `value`: the row's first words (no source line before
 *  it), drawn in the row's own 12 px, not as a quiet 11 px note. `wrap`:
 *  the words wrap at the right end instead of being cut (the
 *  heading's note shares the Usage column with the Resets heading, and at
 *  the column's 402 px floor it has less room than its words take).
 *
 *  The words are a status; the time is not announced: it changes every
 *  second for as long as the wait lasts (up to 4 hours), so it sits in a
 *  child that is not live. */
export function RateLimitedLine({ until, now, testId = 'accounts-rate-limited', as: Tag = 'p', lead = RATE_LIMITED_LEAD, value = false, wrap = false }: {
  until: number
  now: number
  testId?: string
  as?: 'p' | 'span'
  lead?: string
  value?: boolean
  wrap?: boolean
}) {
  return (
    <Tag className={`block min-w-0 ${value ? 'text-[12px]' : 'text-[11px]'} leading-5 tabular-nums ${wrap ? 'text-right' : 'truncate'}`} style={value ? undefined : { color: MUTED }} role="status" data-testid={testId}>
      {`${lead} `}<span aria-live="off" data-testid={`${testId}-countdown`}>{countdownText(until, now)}</span>
    </Tag>
  )
}

/** #517: a Claude Code account's figures are an estimate, marked "~", where a
 *  note changes what the number means: in use and waiting for its session's
 *  first reading, or idle with its last reading an estimate (its sign-in
 *  lapsed or was refused). One rule for its line (UsageCell) and the page's
 *  Most room summary, so the two cannot disagree. */
export function figuresAreEstimate(row: AccountUsage | null | undefined, inUse: boolean): boolean {
  if (row?.status !== 'ok') return false
  return inUse ? row.sessionReading === false : !!row.estimate
}

/** #509: when an account in use's figure is from: live from its open
 *  session (with its age once that is a couple of minutes or more), or,
 *  before the session's first report, that it waits for it. `at`: the time
 *  the Usage heading shows (headingTimeOf), the one the heading's own words
 *  say: the reading's, `fetchedAt`, when none is given. */
export function inSessionLine(row: AccountUsage, now: number, at: number = row.fetchedAt): string {
  if (row.sessionReading === false) return `${WAITING_FIRST_LINE} · last reading ${relAgo(at, now)}`
  return now - at >= LIVE_AGE_AFTER_MS ? `Live from its open session · ${relAgo(at, now)}` : 'Live from its open session'
}

/** #509: an idle account no background check will read (its sign-in lapsed,
 *  or was refused): its last reading's age, and that the bars are an
 *  estimate from it until a session opens on it. #517: said in the details
 *  bar only; the account's line marks its figure "~" instead. `at`: the time
 *  the Usage heading shows, as for inSessionLine. */
export function estimateLine(row: AccountUsage, now: number, at: number = row.fetchedAt): string {
  const ago = relAgo(at, now)
  return ago ? `Last reading ${ago} · estimate` : 'Estimate from its last reading'
}

/** The day a sign-in ran out: "21 Nov". */
export function dayOf(ts: number): string {
  try { return new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short' }) } catch { return '' }
}

/** A Codex account's credits as the page words them (ADR-023). Codex credits
 *  are a COUNT, not money, so this is not Claude's money text: "Unlimited", or
 *  the balance and the CLI's own word for it ("1,250 credits"), to two
 *  fraction digits; a positive balance under the smallest figure that shows
 *  reads "<0.01 credits", never "0 credits". Null is no row: no balance to
 *  show, or credits the reading says the account does not have (a state no
 *  real account has shown, so nothing is invented for it). */
export function codexCreditsText(c: AllowanceCredits): string | null {
  if (c.unlimited) return 'Unlimited'
  if (c.hasCredits && typeof c.balance === 'number' && Number.isFinite(c.balance)) {
    const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
    if (c.balance > 0 && c.balance < 0.005) return `<${fmt.format(0.01)} credits`
    return `${fmt.format(c.balance)} credits`
  }
  return null
}

/** A credit count where a label already says "Credits" (the Accounts
 *  page's line, the status strip's "credits:"): "1,250 credits" reads
 *  "1,250" ("Unlimited" and the like are unchanged). */
export function creditsCount(text: string): string {
  return text.replace(/\s+credits$/, '')
}

/** CXF38 part 2 (2.1.3-beta.38): an account's credits as the session's
 *  status update carries them (StatuslineData.allowanceCredits), checked
 *  before anything keeps or draws them: a plain object whose two flags are
 *  booleans and whose balance is null or a finite number from 0. A copy of
 *  the three fields; null for anything else. Never throws. */
export function allowanceCreditsOf(v: unknown): AllowanceCredits | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null
  const proto = Object.getPrototypeOf(v)
  if (proto !== Object.prototype && proto !== null) return null
  const o = v as Record<string, unknown>
  const own = (k: string): unknown => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined)
  const hasCredits = own('hasCredits')
  const unlimited = own('unlimited')
  const balance = own('balance')
  if (typeof hasCredits !== 'boolean' || typeof unlimited !== 'boolean') return null
  if (balance !== null && !(typeof balance === 'number' && Number.isFinite(balance) && balance >= 0)) return null
  return { hasCredits, unlimited, balance }
}

export function creditsText(c: NonNullable<AccountUsage['credits']>): string {
  if (!c.enabled) {
    const why = c.disabledReason === 'out_of_credits' ? 'Out of credits' : 'Off'
    return c.used > 0 ? `${why} · ${fmtMoney(c.used, c.currency)} used` : why
  }
  if (c.remaining != null) return `${fmtMoney(c.remaining, c.currency)} left`
  return `${fmtMoney(c.used, c.currency)} used`
}

/**
 * Why a Claude Code account must sign in again, from its reading's own detail
 * (the shared constants main sets): its reason,
 * the note under it and the button's words.
 * - a duplicate names the profiles on the same account; its button signs this
 *   one in as its own account (signing in as the same account cannot clear it);
 * - a wrong account names the account it is on and the one it is labelled;
 * - an expired sign-in (the service's answer, or the stored expiry passed)
 *   gives the day when it is known;
 * - otherwise no sign-in is stored.
 */
export function signInWhy(row: AccountUsage, auth: ProfileAuthInfo | undefined, now: number, nameOf?: (profileId: string) => string | undefined): { reason: string; note: string; action: string; actionTitle?: string } {
  const problem: UsageSignInProblem | null = usageSignInProblem(row.signInProblem)
  if (row.detail === USAGE_DETAIL_DUPLICATE) {
    const ids = problem?.kind === 'duplicate' ? problem.profileIds : []
    const names = ids.map((id) => nameOf?.(id)).filter((n): n is string => !!n)
    const who = names.length === 0 || names.length < ids.length
      ? (ids.length > 1 ? `${ids.length} other profiles` : 'another profile')
      : joinNames(names)
    return {
      reason: `Signed in to the same account as ${who}`,
      note: duplicateNote(problem?.kind === 'duplicate' ? problem.account : null),
      action: 'Sign in again',
      actionTitle: DUPLICATE_ACTION,
    }
  }
  if (row.detail === USAGE_DETAIL_WRONG_ACCOUNT) {
    const wrong = problem?.kind === 'wrong-account' ? problem : null
    return {
      reason: wrong ? `Signed in as ${wrong.signedInAs}, labelled ${wrong.labelledAs}` : 'Signed in as a different account than its label',
      note: wrongAccountNote(wrong?.labelledAs ?? null),
      action: 'Sign in again',
    }
  }
  const expiry = auth?.refreshTokenExpiresAt
  const expiredAt = typeof expiry === 'number' && Number.isFinite(expiry) && expiry > 0 && expiry <= now ? expiry : null
  if (row.detail === USAGE_DETAIL_EXPIRED || expiredAt !== null) {
    return { reason: expiredAt !== null ? `Sign-in expired on ${dayOf(expiredAt)}` : 'Sign-in expired', note: EXPIRED_NOTE, action: 'Sign in again' }
  }
  return { reason: 'Not signed in', note: MISSING_NOTE, action: 'Sign in again' }
}

/** When a Codex account's figure is from: "Updated <age>" for a fresh read,
 *  "Updated <age>, from its open session" for an open session's figure, "As
 *  of <age>, from its latest session" for the last one in its history. `at`:
 *  the time the Usage heading shows (headingTimeOf), the one the heading's own
 *  words say: the view's own `readingAt` when none is given (undefined); null
 *  says no time is known. */
export function readingLine(view: ProviderAccountUsageView, now: number, at: number | null = typeof view.readingAt === 'number' ? view.readingAt : null): string | null {
  const age = at !== null ? relAgo(at, now) : ''
  if (view.source === 'last-seen') return age ? `As of ${age}, from its latest session` : 'From its latest session'
  if (view.source === 'live') return age ? `Updated ${age}, from its open session` : 'From its open session'
  return age ? `Updated ${age}` : null
}

function fmtMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${currency}`
  }
}
