// The Account usage copy and the small parts the Accounts page draws with
// (nubbymong/aicc_planning#499): the lines a reading shows in place of bars,
// why an account must sign in again, when a figure is from, the plan pill,
// the bar's colour, the header's segmented choice, the line's buttons and
// the meters' placeholder. The words came here unchanged from the Account
// usage page, which this page replaces.
//
// One type scale for the whole page: 13 px for an account's name, 12 px for
// everything read, 11 px for quiet labels and notes; two weights (400, 500).
// One rhythm: every text line sits in a 20 px box, and every control is 24 px
// high with 12 px text.
import React from 'react'
import { FORM_LABEL_TRACK, METER_COLS } from './layout'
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

/** How readings work, less the last sentence, which says where the page
 *  shows the date a sign-in must be renewed by. */
export const RENEWAL_BODY = 'An account in use reads live from its session. An idle account shows its last reading, and a window reads 0% used once its reset time passes. A figure marked ~ is an estimate from an older reading. A slow background check reads only the usage of idle accounts still signed in, each at most every few hours, to catch use elsewhere. The app never renews a sign-in itself: a sign-in renews when you next open a session on it.'
export const UNAVAILABLE_LINE = 'Couldn’t load this account’s usage.'

/** nubbymong/aicc_planning#509: an idle account with no reading at all yet.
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
/** nubbymong/aicc_planning#444 review P4-1: what a duplicate or wrong-account
 *  account says under its reason, and the button that clears it. */
const duplicateNote = (account: string | null) =>
  `Both are signed in to ${account ?? 'one account'}, so each renewal in one spends the other’s sign-in. Sign this profile in as its own account.`
const wrongAccountNote = (labelledAs: string | null) =>
  labelledAs ? `Sign it in again as ${labelledAs}, the account it is labelled with.` : 'Sign it in again as the account it is labelled with.'
const DUPLICATE_ACTION = 'Sign in as its own account'

/** nubbymong/aicc_planning#509: while a line counts down to a rate limit's
 *  end, the page re-renders every second. */
export const COUNTDOWN_TICK_MS = 1_000

/** The element's text does not fit its box (cut at its end, or clamped). */
function isCut(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight
}

/** A tooltip only while the text is cut (nubbymong/aicc_planning#517): a
 *  `title` that repeats the words already on screen pops a box that says
 *  nothing new (the open line's "Readings" label did, and read as a button).
 *  Set as an element's onMouseEnter, it gives the element its full text as a
 *  title when it does not fit, and takes the title away when it does. Only
 *  where the pointer can reach the element: on an account's closed line, the
 *  line's toggle covers its text, which is marked `data-cut` instead
 *  (titleOfCutUnder). */
export function titleWhenCut(text: string) {
  return (e: React.MouseEvent<HTMLElement>) => {
    const el = e.currentTarget
    if (isCut(el)) el.title = text
    else el.removeAttribute('title')
  }
}

/** The tooltip for text under an account line's toggle (#517 UX review).
 *  The toggle is stretched over the whole line, so it takes every pointer
 *  event there and the text under it never sees one. The line's text that
 *  can be cut is marked `data-cut`, holding its full words; set as the
 *  toggle's onMouseMove, this finds the marked element under the pointer,
 *  within `line`, and while its text is cut gives the toggle that text as
 *  its own title (and takes the title away anywhere else). Spread both
 *  handlers onto the toggle: the pointer can leave straight off a cut element
 *  (mousemoves are coalesced per frame), and a title left behind is another
 *  cell's text, read out as the toggle's description when it is focused. */
export function titleOfCutUnder(line: React.RefObject<HTMLElement | null>) {
  return {
    onMouseMove: (e: React.MouseEvent<HTMLElement>) => {
      const cover = e.currentTarget
      const box = line.current
      const under = box && typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(e.clientX, e.clientY) : []
      const cut = under.find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.cut && !!box?.contains(el) && isCut(el))
      if (cut) cover.title = cut.dataset.cut!
      else cover.removeAttribute('title')
    },
    onMouseLeave: (e: React.MouseEvent<HTMLElement>) => {
      e.currentTarget.removeAttribute('title')
    },
  }
}

/** A button on an account's line: 24 px high, 12 px text. In a 20 px line
 *  box it reaches 2 px past it above and below, so the line keeps the page's
 *  rhythm. */
export function LineButton({ children, onClick, disabled, testId, title }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; testId?: string; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="relative z-[1] inline-flex items-center h-6 px-2 rounded-[6px] border text-[12px] leading-none font-medium whitespace-nowrap shrink-0 focus-ring-strong transition-colors disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--surface-overlay)]"
      style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
      data-testid={testId}
    >
      {children}
    </button>
  )
}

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

/** One row of an open line's form: a quiet label and its value. */
export interface FormRowSpec {
  key: string
  label: string
  value: React.ReactNode
  testId?: string
}

export { FORM_LABEL_TRACK } from './layout'

/** One row of the open part's form, on a 28 px pitch: an 11 px quiet label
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

// The header's segmented choice (the mockup's): one pressed button of a group.
export function Segmented<T extends string>({ label, showLabel, options, value, onChange, testId }: {
  label: string
  /** Show the label inside the group (Sort), not only to assistive technology. */
  showLabel?: boolean
  options: Array<{ value: T; label: string; disabled?: boolean; title?: string }>
  value: T
  onChange: (value: T) => void
  testId: string
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-0.5 p-0.5 rounded-[7px] border border-surface1" data-testid={testId}>
      {showLabel && <span className="text-[11px] pl-1 pr-1.5" style={{ color: MUTED }} aria-hidden="true">{label}</span>}
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={o.disabled}
            title={o.title}
            onClick={() => { if (!on) onChange(o.value) }}
            className={`text-[12px] px-2 h-6 rounded-[5px] whitespace-nowrap transition-colors focus-ring disabled:opacity-40 disabled:cursor-not-allowed ${on ? 'bg-surface0 text-text' : 'text-subtext0 hover:text-text'}`}
            data-testid={`${testId}-${o.value}`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

// A line's meters before its first reading: two 20 px lines of shimmer, the
// height two windows take, on the meters' own grid (label, bar, "% used",
// and the reset's track left empty), so nothing moves when they arrive. No
// label is drawn: the windows are discovered from a reading, never assumed.
export function MetersPending() {
  const shimmer = 'statusline-pending-track bg-surface1 rounded'
  return (
    <div className="flex flex-col" role="status" aria-busy="true" aria-label="Reading usage" data-testid="accounts-meters-pending">
      {[0, 1].map((i) => (
        <div key={i} className={`grid ${METER_COLS} gap-x-2.5 items-center h-5`} data-testid="accounts-meters-pending-row">
          <span className={`${shimmer} h-2.5`} style={{ width: 44 }} />
          <span className={`${shimmer} h-1 rounded-full`} />
          <span className={`${shimmer} h-2.5`} style={{ width: 60 }} />
          <span />
        </div>
      ))}
    </div>
  )
}

/** A bar's fill, from the share USED: the same steps the status line paints
 *  at, so a line never disagrees with the footer's meter for the same window. */
export function fillColour(percentUsed: number): string {
  const used = Math.min(100, Math.max(0, percentUsed))
  return used >= 90 ? 'var(--color-red)' : used >= 70 ? 'var(--color-peach)' : used >= 50 ? 'var(--color-yellow)' : 'var(--color-green)'
}

/** The plan beside an account's name: a quiet 11 px label in a hairline. No
 *  Refreshing and no Most room pill (#509, #510): the page never reads an
 *  account itself, and the groups and the summary already say which has room. */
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

/** The words before an open line's countdown: its row's label (Usage read)
 *  already says whose figures they are. */
export const RATE_LIMITED_LEAD = 'Rate limited · next check in'
/** The words before the page's countdown, in its Usage heading, where no
 *  label says whose check waits: the background check of idle accounts, not
 *  a session and not the usage itself (#517 UX review). */
export const RATE_LIMITED_PAGE_LEAD = 'Background check rate limited · retries in'

/** #509: an idle account waiting out a rate limit says so, with the time left
 *  until the background check can read again, while it keeps its reading. A
 *  quiet note: the limit is on the app's background check, and never stops a
 *  session starting. #517: the page says it once, in its Usage heading (the
 *  pause is the host's, the same for every account waiting on it; `as` span,
 *  RATE_LIMITED_PAGE_LEAD), and an open line on its own Usage read row; never
 *  on a closed line. `value`: the row's first words (no source line before
 *  it), drawn in the row's own 12 px, not as a quiet 11 px note.
 *
 *  The words are a status; the time is not announced: it changes every
 *  second for as long as the wait lasts (up to 4 hours), so it sits in a
 *  child that is not live. */
export function RateLimitedLine({ until, now, testId = 'accounts-rate-limited', as: Tag = 'p', lead = RATE_LIMITED_LEAD, value = false }: {
  until: number
  now: number
  testId?: string
  as?: 'p' | 'span'
  lead?: string
  value?: boolean
}) {
  return (
    <Tag className={`block min-w-0 ${value ? 'text-[12px]' : 'text-[11px]'} leading-5 tabular-nums truncate`} style={value ? undefined : { color: MUTED }} role="status" data-testid={testId}>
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
 *  before the session's first report, that it waits for it. */
export function inSessionLine(row: AccountUsage, now: number): string {
  if (row.sessionReading === false) return `${WAITING_FIRST_LINE} · last reading ${relAgo(row.fetchedAt, now)}`
  return now - row.fetchedAt >= LIVE_AGE_AFTER_MS ? `Live from its open session · ${relAgo(row.fetchedAt, now)}` : 'Live from its open session'
}

/** #509: an idle account no background check will read (its sign-in lapsed,
 *  or was refused): its last reading's age, and that the bars are an
 *  estimate from it until a session opens on it. #517: said on the open line
 *  only; the closed line marks its figures "~" instead. */
export function estimateLine(row: AccountUsage, now: number): string {
  const ago = relAgo(row.fetchedAt, now)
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
 * (the shared constants main sets, nubbymong/aicc_planning#444): its reason,
 * the note under it and the button's words.
 * - a duplicate names the profiles on the same account; its button signs this
 *   one in as its own account (signing in as the same account cannot clear it);
 * - a wrong account names the account it is on and the one it is labelled;
 * - an expired sign-in (the service's answer, or the stored expiry passed)
 *   gives the day when it is known;
 * - otherwise no sign-in is stored.
 */
export function signInWhy(row: AccountUsage, auth: ProfileAuthInfo | undefined, now: number, nameOf?: (profileId: string) => string | undefined): { reason: string; note: string; action: string } {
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
      action: DUPLICATE_ACTION,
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
 *  of <age>, from its latest session" for the last one in its history. */
export function readingLine(view: ProviderAccountUsageView, now: number): string | null {
  const age = typeof view.readingAt === 'number' ? relAgo(view.readingAt, now) : ''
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
