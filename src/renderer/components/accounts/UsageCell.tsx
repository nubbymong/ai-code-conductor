// The Accounts page's Usage column (nubbymong/aicc_planning#499): one line per
// window the account reports, "label, bar, N% used, when", with the Account
// usage page's own rules (#507 used, #509 projected past a reset, #510 the
// bold sorted window, #511 no assumed windows).
//
// Two parts. The LINE is always drawn: the account-wide windows, a per-model
// one only once it is at 90% or more (every window while the line is open),
// and one quiet line only where it changes what the number means. The MORE
// part is drawn under it while the line is open: the credits and where the
// figure is from.
//
// An account that must sign in again names why ONCE, in its Sign-in cell.
// Its Usage cell carries only the button that fixes it (and how old its last
// reading is); the open line adds only what the reason alone does not say
// (which account a duplicate or wrong sign-in is on).
import React from 'react'
import { formatResetTime } from '../../utils/terminalFormatting'
import { bucketPastReset, isModelBucket, relAgo } from '../../../shared/usage-labels'
import {
  USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_NO_READING, USAGE_DETAIL_WRONG_ACCOUNT, usageSignInProblem, type UsageBucket, type UsageSignInProblem,
} from '../../../shared/usage-types'
import { mainWindow, roomWindow, usedNow, usedUpWindow, type UsageSortKey } from '../../utils/accountUsageGrid'
import { RowButton } from '../settings/accounts/accounts-ui'
import {
  MetersPending, NO_READING_LINE, NO_READING_SESSION_LINE, NO_SESSION_YET_LINE, PER_TOKEN_LINE, RateLimitedLine,
  UNAVAILABLE_LINE, WAITING_FIRST_LINE, codexCreditsText, creditsText, estimateLine, fillColour, inSessionLine, readingLine, signInWhy,
} from './usage-parts'
import type { LedgerItem } from './ledger'
import type { AccountKey } from './model'

const MUTED = 'var(--text-muted)'

/** The closed line shows a per-model window only from this share used on. */
export const MODEL_SHOWN_FROM = 90

/** "Parked, not polled.": the Accounts page's short form, with its own Make
 *  active beside it (the action lives on this page now). */
export const PARKED_SHORT_LINE = 'Parked, not polled.'

/** The meters' columns: label, bar, "N% used", when. One template for every
 *  line, so bars and figures align down the page. */
const METER_COLS = 'grid-cols-[2.75rem_minmax(2.5rem,1fr)_4.25rem_minmax(0,7.75rem)]'

/** The window the sort measures room by: the week for Weekly, else the
 *  tightest the reading reports (its 5h window, else its weekly one). */
function boldKey(buckets: readonly UsageBucket[], sort: UsageSortKey): string | undefined {
  return (roomWindow(sort) === 'weekly' ? mainWindow(buckets, 'weekly') : (mainWindow(buckets, 'session') ?? mainWindow(buckets, 'weekly')))?.key
}

/** The windows a line shows, in the reading's order. */
export function shownBuckets(buckets: readonly UsageBucket[], now: number, expanded: boolean): UsageBucket[] {
  return buckets.filter((b) => expanded || !isModelBucket(b) || usedNow(b, now) >= MODEL_SHOWN_FROM)
}

/** One window: its label, a 4px bar that fills with use, "N% used", and when
 *  it resets ("resets 4:10 pm"), reset ("reset 1:05 pm": projected past its
 *  reset, so 0% used) or comes back ("back at 6:40 pm": used up). */
function MeterLine({ bucket, now, bold, usedUp, expanded }: { bucket: UsageBucket; now: number; bold: boolean; usedUp: boolean; expanded: boolean }) {
  const small = isModelBucket(bucket)
  const projected = bucketPastReset(bucket, now)
  const used = usedNow(bucket, now)
  const when = projected ? 'reset' : usedUp ? 'back at' : 'resets'
  // A window kept from an older reading says how old its own figure is, on
  // a line of its own under the reset time (never cut short).
  const age = expanded && !projected && typeof bucket.readingAt === 'number' ? relAgo(bucket.readingAt, now) : ''
  const size = small ? 'text-[11px]' : 'text-[12px]'
  const resetText = bucket.resetsAt ? `${when} ${formatResetTime(bucket.resetsAt)}` : ''
  const whenText = `${resetText}${age ? ` · as of ${age}` : ''}`
  return (
    <>
      <span
        className={`${size} truncate ${bold ? 'font-medium' : ''}`}
        style={{ color: bold ? 'var(--text-primary)' : small ? MUTED : 'var(--text-secondary)' }}
        title={bucket.label}
      >
        {bucket.label}
      </span>
      <span
        className={`block ${small ? 'h-[3px]' : 'h-[4px]'} rounded-full bg-surface2 overflow-hidden`}
        role="progressbar"
        aria-label={`${bucket.label} used`}
        aria-valuenow={used}
        aria-valuetext={`${used}% used`}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span className="block h-full rounded-full" style={{ width: `${used}%`, backgroundColor: fillColour(used) }} />
      </span>
      <span className={`${size} tabular-nums text-right whitespace-nowrap`} style={{ color: 'var(--text-secondary)' }} data-testid="accounts-used">{used}% used</span>
      <span className={`${small ? 'text-[10.5px]' : 'text-[11px]'} tabular-nums ${age ? 'leading-[14px]' : 'whitespace-nowrap truncate'}`} style={{ color: MUTED }} title={whenText}>
        {age
          ? <>{resetText && <span className="block whitespace-nowrap">{resetText}</span>}<span className="block whitespace-nowrap" data-testid="accounts-window-age">{`as of ${age}`}</span></>
          : whenText}
      </span>
    </>
  )
}

/** The meters: one grid, so a line's bars and figures align. */
function Meters({ buckets, now, sort, expanded }: { buckets: readonly UsageBucket[]; now: number; sort: UsageSortKey; expanded: boolean }) {
  const bold = boldKey(buckets, sort)
  const out = usedUpWindow(buckets, now)
  return (
    <div className={`grid items-center gap-x-2.5 gap-y-[5px] ${METER_COLS}`} data-testid="accounts-meters">
      {shownBuckets(buckets, now, expanded).map((b) => (
        <MeterLine key={b.key} bucket={b} now={now} bold={b.key === bold} usedUp={out?.key === b.key} expanded={expanded} />
      ))}
    </div>
  )
}

function Quiet({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return <p className="text-[11.5px] leading-snug" style={{ color: MUTED }} data-testid={testId}>{children}</p>
}

/** A credit count as this line words it: the label already says "Credits", so
 *  "1,250 credits" reads "1,250" ("Unlimited" and the like are unchanged). */
export function creditsCount(text: string): string {
  return text.replace(/\s+credits$/, '')
}

/** The credits, at the open line's own size and tone: no rule above it, so
 *  it is no louder than the lines around it. `muted` greys the value (credit
 *  switched off). */
function CreditsLine({ value, muted = false, testId }: { value: string; muted?: boolean; testId?: string }) {
  return (
    <p className="text-[12px] leading-snug" data-testid={testId}>
      <span style={{ color: MUTED }}>Credits </span>
      <span className="tabular-nums" style={{ color: muted ? MUTED : 'var(--text-secondary)' }}>{value}</span>
    </p>
  )
}

/** In place of meters while an account must sign in again: the one button
 *  that fixes it, and how old its last reading is. The reason is the Sign-in
 *  cell's to say. */
function SignInInstead({ action, onClick, lastAt, now }: { action: string; onClick: () => void; lastAt: number | null; now: number }) {
  return (
    <div className="flex items-center gap-3 min-h-[22px]" data-testid="accounts-signin-action">
      <span className="relative z-[1] shrink-0"><RowButton onClick={onClick}>{action}</RowButton></span>
      {lastAt !== null && <span className="text-[11.5px]" style={{ color: MUTED }}>{`Last reading ${relAgo(lastAt, now)}`}</span>}
    </div>
  )
}

/** The line in place of meters, with its button at the right. */
function Instead({ children, action, testId }: { children: React.ReactNode; action?: React.ReactNode; testId?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 min-h-[22px]">
      <p className="text-[12px] leading-snug pt-[3px]" style={{ color: MUTED }} data-testid={testId}>{children}</p>
      {action && <span className="relative z-[1] shrink-0">{action}</span>}
    </div>
  )
}

export interface UsageCellProps {
  item: LedgerItem
  now: number
  sort: UsageSortKey
  /** Which part: the line (always drawn), or the more under an open line. */
  part: 'line' | 'more'
  /** The line is open: it shows every window. */
  expanded: boolean
  /** The page's first drawing, before the account's first reading. */
  reading: boolean
  nameOf: (profileId: string) => string | undefined
  onSignInAgain: (key: AccountKey, problem?: UsageSignInProblem | null) => void
  /** Make active, for a parked account (absent: not offered). */
  onMakeActive?: () => void
  /** A change of the account's active state is in flight: Make active waits. */
  makeActiveBusy?: boolean
}

function Stack({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-1.5 min-w-0">{children}</div>
}

/** A Claude Code account's usage. */
function ClaudeUsage({ item, now, sort, part, expanded, reading, nameOf, onSignInAgain, onMakeActive, makeActiveBusy }: UsageCellProps) {
  const { entry, row, auth } = item
  const state = entry.state
  const more = part === 'more'
  if (state === 'parked') {
    if (more) return null
    return <Instead action={onMakeActive && <RowButton onClick={onMakeActive} disabled={makeActiveBusy}>Make active</RowButton>} testId="accounts-parked">{PARKED_SHORT_LINE}</Instead>
  }
  if (state === 'off') return more ? null : <Instead>Claude Code is off: nothing is read for this account.</Instead>
  if (state === 'pending' || (reading && !row)) return more ? null : <MetersPending />
  if (state === 'sign-in' && row) {
    const why = signInWhy(row, auth, now, nameOf)
    if (more) {
      // Only what the Sign-in cell's reason does not say: the account a
      // duplicate or a wrong sign-in is on, and what clears it.
      const adds = row.detail === USAGE_DETAIL_DUPLICATE || row.detail === USAGE_DETAIL_WRONG_ACCOUNT
      return adds ? <Quiet testId="accounts-signin-note">{why.note}</Quiet> : null
    }
    const problem = usageSignInProblem(row.signInProblem)
    return <SignInInstead action={why.action} onClick={() => onSignInAgain(item.account, problem)} lastAt={typeof item.lastOkAt === 'number' ? item.lastOkAt : null} now={now} />
  }
  const ok = row?.status === 'ok' ? row : null
  const inUse = entry.inUse
  const waiting = !!ok && inUse && ok.sessionReading === false
  const limitedUntil = !inUse && typeof row?.rateLimitedUntil === 'number' && row.rateLimitedUntil > now ? row.rateLimitedUntil : null

  if (more) {
    // Where the figure is from, unless the line already says it, and the
    // credits. A failed read says its reason once, on the line itself.
    const source = ok
      ? (inUse ? (waiting ? null : inSessionLine(ok, now)) : ok.estimate ? null : `Updated ${relAgo(ok.fetchedAt, now)}`)
      : null
    const credits = ok?.credits
      ? <CreditsLine value={creditsText(ok.credits) + (typeof ok.creditsFetchedAt === 'number' ? ` · as of ${relAgo(ok.creditsFetchedAt, now)}` : '')} muted={!ok.credits.enabled} />
      : null
    if (!source && !credits) return null
    return (
      <Stack>
        {credits}
        {source && <Quiet testId="accounts-source">{source}</Quiet>}
      </Stack>
    )
  }

  let body: React.ReactNode
  if (ok && ok.buckets.length > 0) body = <Meters buckets={ok.buckets} now={now} sort={sort} expanded={expanded} />
  else if (ok) body = <Instead>No usage limits reported.</Instead>
  else if (row?.status === 'waiting') body = <Instead testId="accounts-waiting">{`${WAITING_FIRST_LINE}.`}</Instead>
  else if (row?.status === 'error' && row.detail === USAGE_DETAIL_NO_READING) body = <Instead testId="accounts-no-reading">{row.estimate ? NO_READING_SESSION_LINE : NO_READING_LINE}</Instead>
  // A failed read with its reason, worded as the Account usage card words it.
  else if (row?.status === 'error' && row.detail) body = <Instead testId="accounts-unavailable">{`Couldn’t load usage (${row.detail}).`}</Instead>
  else body = <Instead testId="accounts-unavailable">{UNAVAILABLE_LINE}</Instead>
  // One quiet line only where it changes what the number means.
  const quiet = waiting && ok ? inSessionLine(ok, now) : ok && !inUse && ok.estimate ? estimateLine(ok, now) : null
  return (
    <Stack>
      {body}
      {quiet && <Quiet testId="accounts-source">{quiet}</Quiet>}
      {limitedUntil !== null && <RateLimitedLine until={limitedUntil} now={now} />}
    </Stack>
  )
}

/** A Codex account's usage. */
function CodexUsage({ item, now, sort, part, expanded, reading, onSignInAgain, onMakeActive, makeActiveBusy }: UsageCellProps) {
  const { entry, view } = item
  const state = entry.state
  const more = part === 'more'
  if (state === 'parked') {
    if (more) return null
    return <Instead action={onMakeActive && <RowButton onClick={onMakeActive} disabled={makeActiveBusy}>Make active</RowButton>} testId="accounts-parked">{PARKED_SHORT_LINE}</Instead>
  }
  if (state === 'pending' || (reading && !view)) return more ? null : <MetersPending />
  if (state === 'sign-in') {
    if (more) return null
    return <SignInInstead action="Sign in again" onClick={() => onSignInAgain(item.account)} lastAt={typeof view?.readingAt === 'number' ? view.readingAt : null} now={now} />
  }
  const ok = view && view.status === 'ok' && view.buckets.length > 0 ? view : null
  if (more) {
    const credits = ok?.credits ? codexCreditsText(ok.credits) : null
    const creditsShown = credits === null ? null : creditsCount(credits)
    const source = ok ? readingLine(ok, now) : null
    if (credits === null && !source) return null
    return (
      <Stack>
        {creditsShown !== null && <CreditsLine value={creditsShown} testId="accounts-credits" />}
        {source && <Quiet testId="accounts-source">{source}</Quiet>}
      </Stack>
    )
  }
  if (ok) return <Meters buckets={ok.buckets} now={now} sort={sort} expanded={expanded} />
  if (view?.status === 'no-session-yet') return <Instead>{NO_SESSION_YET_LINE}</Instead>
  if (view?.status === 'per-token') return <Instead>{PER_TOKEN_LINE}</Instead>
  if (view?.status === 'ok') return <Instead>No usage limits reported.</Instead>
  return <Instead testId="accounts-unavailable">{UNAVAILABLE_LINE}</Instead>
}

export function UsageCell(props: UsageCellProps) {
  return props.item.source === 'profile' ? <ClaudeUsage {...props} /> : <CodexUsage {...props} />
}
