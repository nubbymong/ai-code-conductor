// The Account usage copy and the small parts both account pages draw with: the
// lines a reading shows in place of bars, why an account must sign in again,
// when a figure is from, the plan pill, the credits row, the bar's colour, the
// header's segmented choice and the meters' placeholder. Moved here word for
// word from AccountUsagePanel.tsx (which imports them back), so the Accounts
// page (nubbymong/aicc_planning#499) and the Account usage page cannot word
// a state two ways.
import React from 'react'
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

const MUTED = 'var(--text-muted)'

/** D5 (usage UX, approved as drawn): the one line the page shows for Claude
 *  Code while it is switched off. */
export const CLAUDE_OFF_USAGE_LINE = CLAUDE_OFF_ACCOUNTS_LINE

/** Usage track MP4 (approved canvas, Account usage option A): the notes a
 *  Codex account shows in place of bars. */
export const NO_SESSION_YET_LINE = 'No session on this account yet. Its allowance shows after the first one.'
export const PER_TOKEN_LINE = 'Billed per token, so there is no plan allowance.'

/** How readings work, less the last sentence, which says where each page
 *  shows the date a sign-in must be renewed by. */
export const RENEWAL_BODY = 'An account in use reads live from its session. An idle account shows its last reading, and a window reads 0% used once its reset time passes. A slow background check reads only the usage of idle accounts still signed in, each at most every few hours, to catch use elsewhere. The app never renews a sign-in itself: a sign-in renews when you next open a session on it.'
export const RENEWAL_LINE = `${RENEWAL_BODY} The countdown is the date you must sign in again.`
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
 *  card says under its reason, and the button that clears it. */
const duplicateNote = (account: string | null) =>
  `Both are signed in to ${account ?? 'one account'}, so each renewal in one spends the other’s sign-in. Sign this profile in as its own account.`
const wrongAccountNote = (labelledAs: string | null) =>
  labelledAs ? `Sign it in again as ${labelledAs}, the account it is labelled with.` : 'Sign it in again as the account it is labelled with.'
const DUPLICATE_ACTION = 'Sign in as its own account'
export const SIGNED_OUT_NOTE = 'It needs signing in again before its usage can be read.'

/** nubbymong/aicc_planning#509: while a card counts down to a rate limit's
 *  end, the page re-renders every second. */
export const COUNTDOWN_TICK_MS = 1_000

// The header's segmented choice (the mockup's): one pressed button of a group.
// An option may be disabled (the Accounts page's Lend, with no usable token).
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
            className={`text-[11.5px] px-2 min-h-6 rounded-[5px] whitespace-nowrap transition-colors focus-ring disabled:opacity-40 disabled:cursor-not-allowed ${on ? 'bg-surface0 text-text' : 'text-subtext0 hover:text-text'}`}
            data-testid={`${testId}-${o.value}`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

// A card's meters before its first reading: two rows of shimmer. No label is
// drawn: the windows are discovered from a reading, never assumed.
export function MetersPending() {
  const shimmer = 'statusline-pending-track bg-surface1 rounded'
  return (
    <div className="flex flex-col gap-2.5" role="status" aria-busy="true" aria-label="Reading usage" data-testid="account-usage-loading">
      {[0, 1].map((i) => (
        <div key={i}>
          <div className="flex items-center gap-1.5 mb-1">
            <span className={`${shimmer} h-3`} style={{ width: '2.75rem' }} />
            <span className={`${shimmer} ml-auto h-3`} style={{ width: '4.5rem' }} />
          </div>
          <span className={`${shimmer} block h-[7px] rounded-full`} />
        </div>
      ))}
    </div>
  )
}

/** A bar's fill, from the share USED: the same steps the status line paints
 *  at, so a card never disagrees with the footer's meter for the same window. */
export function fillColour(percentUsed: number): string {
  const used = Math.min(100, Math.max(0, percentUsed))
  return used >= 90 ? 'var(--color-red)' : used >= 70 ? 'var(--color-peach)' : used >= 50 ? 'var(--color-yellow)' : 'var(--color-green)'
}

// A small rounded label on a card's heading: the plan, Primary, Default,
// Inactive (`account-usage-pill`); In use carries its own test id and tone.
// No Refreshing and no Most room pill (#509, #510): the page never reads an
// account itself, and the groups and the summary already say which has room.
export function CardPill({ children, tone = 'plain', testId = 'account-usage-pill' }: { children: React.ReactNode; tone?: 'plain' | 'plan' | 'live'; testId?: string }) {
  const cls = tone === 'live' ? 'text-green border-green/35 inline-flex items-center gap-1' : 'border-surface1'
  return (
    <span
      className={`text-[0.625rem] font-normal border rounded-full px-1.5 leading-4 shrink-0 ${cls}`}
      style={tone === 'plan' ? { color: 'var(--text-secondary)' } : tone === 'plain' ? { color: MUTED } : undefined}
      data-testid={testId}
    >
      {tone === 'live' && <span className="w-1.5 h-1.5 rounded-full bg-green" aria-hidden="true" />}
      {children}
    </span>
  )
}

/** #509: an idle card waiting out a rate limit says so, with the time left
 *  until the background check can read again, while it keeps its reading. */
export function RateLimitedLine({ until, now }: { until: number; now: number }) {
  return (
    <p className="text-[0.71875rem] text-peach tabular-nums" role="status" data-testid="account-usage-rate-limited">
      Rate limited · next check in {countdownText(until, now)}
    </p>
  )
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
 *  estimate from it until a session opens on it. */
export function estimateLine(row: AccountUsage, now: number): string {
  const ago = relAgo(row.fetchedAt, now)
  return ago ? `Last reading ${ago} · estimate` : 'Estimate from its last reading'
}

/** The day a sign-in ran out: "21 Nov". */
export function dayOf(ts: number): string {
  try { return new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short' }) } catch { return '' }
}

/** The Credits row of a card, one markup for both providers: the label on the
 *  left, the value on the right, under the bars. `muted` greys the value (an
 *  account whose credit is switched off). Only the Codex card names a test id. */
export function CreditsRow({ value, muted, testId }: { value: string; muted?: boolean; testId?: string }) {
  return (
    <div className="flex items-center justify-between text-[0.8125rem] mt-1 pt-2 border-t border-surface0/60" data-testid={testId}>
      <span className="text-overlay1">Credits</span>
      <span className={`tabular-nums ${muted ? 'text-overlay1' : 'text-text'}`}>{value}</span>
    </div>
  )
}

/** A Codex account's credits as its card words them (ADR-023). Codex credits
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

/** The "Sign in again now" item's line: what it resets and what it opens. */
export function signInNowDetail(days: number | null): string {
  const countdown = typeof days === 'number' && days > 0 ? `the ${days}-day forced sign-in countdown` : 'the forced sign-in countdown'
  return `Resets ${countdown}. Opens a terminal for this account.`
}

/**
 * Why a Claude Code card must sign in again, from its reading's own detail
 * (the shared constants main sets, nubbymong/aicc_planning#444): its red
 * reason line, the note under it and the button's words.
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

/** When a Codex card's figure is from: "Updated <age>" for a fresh read,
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
