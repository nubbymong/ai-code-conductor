// An account's usage, as the Accounts dashboard shows it (2.1.3-beta.31,
// nubbymong/aicc_planning#534; first the ledger's Usage column, #499), with
// the Account usage page's own rules (#507 used, #509 projected past a reset,
// #511 no assumed windows).
//
// The CARD shows one figure (lineFigure, then cards.ts cardUsage: #564's
// weekly window), "Inactive" for an account that may not be picked, or what
// stands in for a figure. The right bar's Usage section (UsageCell) shows
// every window the account reports, each with its dot, "N% used" and the
// hours to its reset as one big number rounded up (the exact time is its
// tooltip); there are no bars (#534). 2.1.3-beta.32 (the approved
// "Accounts page" mockup v1): beta.31's "Usage read" row is merged into the
// section's heading, "Live · 2 min ago" or "Last reading 4 min ago"
// (usageAside), whose tooltip keeps where the figure is from, the note that
// changes what it means and the age of any window kept from an older
// reading; its rows (usageMoreRows) say the credits and a rate limit's
// countdown. In place of the windows, a state in a word or two, its reason
// in the tooltip (planning #565: no sentence on the page).
//
// An account that must sign in again names why ONCE, in its sign-in row.
// Its usage carries only the button that fixes it (and how old its last
// reading is).
import React from 'react'
import { bucketPastReset, isModelBucket, relAgo } from '../../../shared/usage-labels'
import {
  USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_NO_READING, USAGE_DETAIL_WRONG_ACCOUNT, usageSignInProblem, type UsageBucket, type UsageSignInProblem,
} from '../../../shared/usage-types'
import { mainWindow, usedNow, usedUpWindow } from '../../utils/accountUsageGrid'
import { NoReadingDot, PendingDot, RAG_WORD, UsageDot, ragFor, type RagState } from '../usage-dots'
import { WINDOW_COLS } from './layout'
import { calendarDays, shortDate } from './ledger'
import {
  MetersPending, MUTED, type FormRowSpec, NO_READING_LINE, NO_READING_SESSION_LINE, NO_SESSION_YET_LINE, PER_TOKEN_LINE, RateLimitedLine,
  UNAVAILABLE_LINE, WAITING_FIRST_LINE, codexCreditsText, creditsText, estimateLine, figuresAreEstimate, inSessionLine, readingLine, signInWhy,
} from './usage-parts'
import { LineButton, titleWhenCut } from '../rows/RowParts'
import type { LedgerItem } from './ledger'
import type { AccountKey } from './model'
import { lastReadingAgo, liveAgo } from './words'

/** An inactive account's usage in the details bar: it is not read. The bar's
 *  Active switch, just above, is the one control that changes it (#534: the
 *  v3 note's word is "Inactive"). The words are its tooltip; the bar says
 *  INACTIVE_USAGE_WORD (planning #565). */
export const INACTIVE_USAGE_LINE = 'Inactive: not read.'
export const INACTIVE_USAGE_WORD = 'Not read'


/** The window room is measured by: the tightest the reading reports (its 5h
 *  window, else its weekly one). Its label is the medium one. */
function boldKey(buckets: readonly UsageBucket[]): string | undefined {
  return (mainWindow(buckets, 'session') ?? mainWindow(buckets, 'weekly'))?.key
}

/** The windows a line shows, in the reading's order. Open: every window.
 *  Closed (the line's figure): the account-wide ones only. A reading with no
 *  account-wide window gives its one per-model window used most, so the
 *  figure is never empty. */
export function shownBuckets(buckets: readonly UsageBucket[], now: number, expanded: boolean): UsageBucket[] {
  if (expanded) return [...buckets]
  const wide = buckets.filter((b) => !isModelBucket(b))
  if (wide.length > 0) return wide
  let top: UsageBucket | null = null
  for (const b of buckets) if (!top || usedNow(b, now) > usedNow(top, now)) top = b
  return top ? [top] : []
}

/** The windows kept from an older reading, each with its own age ("Weekly
 *  as of 3 h ago"): said once, on the details bar's Usage read row. */
export function keptWindowAges(buckets: readonly UsageBucket[], now: number): string[] {
  return buckets
    .filter((b) => typeof b.readingAt === 'number' && !bucketPastReset(b, now))
    .map((b) => `${b.label} as of ${relAgo(b.readingAt!, now)}`)
}

/** When a window resets, as a day and a time: "Today 8:50 am", "Tomorrow
 *  8:50 am", else the page's short date, "10 Dec 8:00 am"; the time in the
 *  locale's own 12- or 24-hour clock, as the old reset words had it. The
 *  Resets cell's tooltip says it (resetTitle). '' for a time that cannot be
 *  read. */
export function resetDayTime(iso: string, now: number): string {
  const at = new Date(iso).getTime()
  if (!Number.isFinite(at)) return ''
  try {
    const time = new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase()
    const days = calendarDays(now, at)
    const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : shortDate(at, now)
    return `${day} ${time}`
  } catch { return '' }
}

const MINUTE_MS = 60_000

/** The time still to wait, as the Resets column counts it down: "42m" under
 *  an hour ("1m" under a minute, never "0m"), "2h 14m" under a day ("2h" on
 *  the hour), else "3d 4h" ("3d" on the day): a weekly window is up to 7
 *  days away, and hours alone stop reading well past a day. Rounded UP at the
 *  unit shown (the minute under a day, else the hour): it can say a reset is
 *  later than it is by less than that unit, never sooner. A countdown that
 *  runs out before the window does is the worse mistake, most of all for a
 *  used-up window's "back in" (2h 14m 1s is "2h 15m"; 3d 4h 1m is "3d 5h").
 *  A time exactly on the unit says itself. */
function waitText(ms: number): string {
  const minutes = Math.ceil(ms / MINUTE_MS)
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return minutes % 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes / 60}h`
  const hours = Math.ceil(minutes / 60)
  return hours % 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours / 24}d`
}

/** The time since, in one whole unit rounded DOWN, so it never says a window
 *  reset longer ago than it did: "just now" under a minute, "12m ago", "3h
 *  ago", "2d ago". */
export function agoText(ms: number): string {
  const minutes = Math.floor(ms / MINUTE_MS)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`
}

/** A window's reset time, or NaN when it cannot be read. */
function resetAt(bucket: Pick<UsageBucket, 'resetsAt'>): number {
  return bucket.resetsAt ? Date.parse(bucket.resetsAt) : NaN
}

/** What a line says in the Resets column (planning #518; the owner, 4 Dec
 *  2026: resets "represented in a number of hours from now"): the time from
 *  now, "in 2h 14m", "in 42m", "in 3d 4h" (the heading says "Resets", so
 *  the cell does not); a used-up window's, when it is back, "back in 2h
 *  14m"; one projected past its reset (0% used), how long ago it reset,
 *  "reset 12m ago", "reset just now". At its reset time exactly, a window
 *  has reset (bucketPastReset). The day and time are its tooltip
 *  (resetTitle). '' for a time that cannot be read. */
export function resetText(bucket: Pick<UsageBucket, 'resetsAt'>, now: number, usedUp: boolean): string {
  const at = resetAt(bucket)
  if (!Number.isFinite(at)) return ''
  if (at <= now) return `reset ${agoText(now - at)}`
  return `${usedUp ? 'back ' : ''}in ${waitText(at - now)}`
}

/** The Resets cell's tooltip: the exact day and time it counts to, "Resets
 *  Tomorrow 8:50 am", "Back Tomorrow 8:50 am" for a used-up window, "Reset
 *  Today 1:05 pm" for one past its reset. '' for a time that cannot be read. */
export function resetTitle(bucket: Pick<UsageBucket, 'resetsAt'>, now: number, usedUp: boolean): string {
  const at = resetAt(bucket)
  const when = Number.isFinite(at) ? resetDayTime(bucket.resetsAt, now) : ''
  if (!when) return ''
  return `${at <= now ? 'Reset' : usedUp ? 'Back' : 'Resets'} ${when}`
}

/** A share used, as a line words it: "36% used", or "~36% used" when the
 *  figure is an estimate (#517). */
export function usedText(used: number, approx: boolean): string {
  return `${approx ? '~' : ''}${used}% used`
}

/** The hours to a reset, as the bar says it (the owner, 4 Dec 2026: ONE big
 *  number of hours, rounded up, so it never says a reset is sooner than it
 *  is): "14" for 13 h 1 m. Null when the time cannot be read or has passed. */
export function hoursToReset(bucket: Pick<UsageBucket, 'resetsAt'>, now: number): number | null {
  const at = resetAt(bucket)
  if (!Number.isFinite(at) || at <= now) return null
  return Math.ceil((at - now) / (60 * MINUTE_MS))
}

/** One window in the bar: its label, its dot, "N% used", and the hours to
 *  its reset as one big number ("14h"; a used-up window's, when it is back,
 *  in the danger colour; one past its reset says "reset"), the exact day
 *  and time as its tooltip (resetTitle). `approx`: the figure is an
 *  estimate, "~36% used". `bold`: the window room is measured by. */
function WindowLine({ bucket, now, bold, usedUp, approx }: { bucket: UsageBucket; now: number; bold: boolean; usedUp: boolean; approx: boolean }) {
  const small = isModelBucket(bucket)
  const used = usedNow(bucket, now)
  const hours = hoursToReset(bucket, now)
  const exact = resetTitle(bucket, now, usedUp)
  const rag = ragFor(used)
  const said = hours === null ? resetText(bucket, now, usedUp) : `${usedUp ? 'back in' : 'resets in'} ${hours} ${hours === 1 ? 'hour' : 'hours'}`
  return (
    <>
      <span
        className={`${small ? 'text-[11px]' : 'text-[12px]'} leading-5 truncate ${bold ? 'font-medium' : 'font-normal'}`}
        style={{ color: bold ? 'var(--text-primary)' : small ? MUTED : 'var(--text-secondary)' }}
        onMouseEnter={titleWhenCut(bucket.label)}
        data-testid="accounts-window-label"
      >
        {bucket.label}
      </span>
      <span className="flex items-center justify-center">
        <UsageDot rag={rag} title={`${bucket.label}: ${usedText(used, approx)}`} label={`${bucket.label} ${RAG_WORD[rag]}`} />
      </span>
      <span className="text-[12px] leading-5 tabular-nums text-right whitespace-nowrap" style={{ color: 'var(--text-secondary)' }} data-testid="accounts-used">{usedText(used, approx)}</span>
      <span
        className="leading-5 tabular-nums text-right whitespace-nowrap"
        style={{ color: usedUp ? 'var(--status-danger)' : 'var(--text-primary)' }}
        title={exact || undefined}
        aria-label={said || undefined}
        data-testid="accounts-reset"
      >
        {hours === null
          ? <span className="text-[11px]" style={{ color: MUTED }}>{resetText(bucket, now, usedUp) ? 'reset' : ''}</span>
          : <><span className="text-[15px] font-medium" data-testid="accounts-reset-hours">{hours}</span><span className="text-[11px]" style={{ color: MUTED }}>h</span></>}
      </span>
    </>
  )
}

/** The windows: one grid of 20 px lines, so dots, figures and hours align.
 *  Every window the reading reports, each on its own line. */
function Meters({ buckets, now, approx }: { buckets: readonly UsageBucket[]; now: number; approx: boolean }) {
  const bold = boldKey(buckets)
  const out = usedUpWindow(buckets, now)
  return (
    <div className={`grid items-center gap-x-2.5 ${WINDOW_COLS} auto-rows-[20px]`} data-testid="accounts-meters">
      {shownBuckets(buckets, now, true).map((b) => (
        <WindowLine key={b.key} bucket={b} now={now} bold={b.key === bold} usedUp={out?.key === b.key} approx={approx} />
      ))}
    </div>
  )
}

/** A credit count as this line words it: the label already says "Credits", so
 *  "1,250 credits" reads "1,250" ("Unlimited" and the like are unchanged). */
export function creditsCount(text: string): string {
  return text.replace(/\s+credits$/, '')
}

/** In place of meters while an account must sign in again: the one button
 *  that fixes it. The reason is the Sign-in cell's to say, and how old its
 *  last reading is the Usage heading's (usageAside). */
function SignInInstead({ action, onClick }: { action: string; onClick: () => void }) {
  return (
    <div className="flex items-center gap-3 h-5" data-testid="accounts-signin-action">
      <LineButton onClick={onClick}>{action}</LineButton>
    </div>
  )
}

/** The words in place of meters, a state in a word or two (planning #565),
 *  with its button at the right; `why`, the reason, is its tooltip. Its
 *  words are quiet; the button is never dimmed. */
function Instead({ children, why, action, testId }: { children: string; why?: string; action?: React.ReactNode; testId?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 min-h-5">
      <p className="text-[12px] leading-5 truncate min-w-0" style={{ color: MUTED }} title={why} onMouseEnter={why ? undefined : titleWhenCut(children)} data-testid={testId}>{children}</p>
      {action && <span className="shrink-0 h-5 flex items-center">{action}</span>}
    </div>
  )
}

export interface UsageCellProps {
  item: LedgerItem
  now: number
  /** The page's first drawing, before the account's first reading. */
  reading: boolean
  nameOf: (profileId: string) => string | undefined
  onSignInAgain: (key: AccountKey, problem?: UsageSignInProblem | null) => void
}

/** What an account's usage says, worked out once for the details bar's
 *  Usage section and its rows: the body, its note, and the rows' facts. */
interface UsageParts {
  body: React.ReactNode
  /** The note that changes what the figure means (the estimate, the wait
   *  for a session's first reading): the Usage heading's tooltip (#517). */
  meaning: string | null
  /** An idle account waiting out a rate limit: until when (a row of its own). */
  limitedUntil: number | null
  /** The figures are an estimate, marked "~" (#517): exactly where the first
   *  note changes what the number means (in use and waiting for its
   *  session's first reading, or idle with its last reading an estimate). */
  approx: boolean
  /** The windows the Usage section draws from. */
  buckets: readonly UsageBucket[]
  credits: { value: string; muted: boolean; testId: string } | null
  /** Where the figure is from, said on the details bar's rows only. */
  source: string | null
  /** What the Sign-in cell's reason does not say (a duplicate's account),
   *  in a word or two, the note itself its tooltip (planning #565). */
  signInNote: { word: string; note: string } | null
}

const NONE: Omit<UsageParts, 'body'> = { meaning: null, limitedUntil: null, approx: false, buckets: [], credits: null, source: null, signInNote: null }

/** A profile's usage (Claude Code's). */
function profileParts(p: UsageCellProps): UsageParts {
  const { item, now, reading, nameOf, onSignInAgain } = p
  const { entry, row, auth } = item
  const state = entry.state
  if (state === 'parked') return { ...NONE, body: <Instead why={INACTIVE_USAGE_LINE} testId="accounts-parked">{INACTIVE_USAGE_WORD}</Instead> }
  if (state === 'off') return { ...NONE, body: <Instead why="Claude Code is off: nothing is read for this account.">Off</Instead> }
  if (state === 'pending' || (reading && !row)) return { ...NONE, body: <MetersPending /> }
  if (state === 'sign-in' && row) {
    const why = signInWhy(row, auth, now, nameOf)
    const adds = row.detail === USAGE_DETAIL_DUPLICATE || row.detail === USAGE_DETAIL_WRONG_ACCOUNT
    const problem = usageSignInProblem(row.signInProblem)
    return {
      ...NONE,
      body: <SignInInstead action={why.action} onClick={() => onSignInAgain(item.account, problem)} />,
      signInNote: adds ? { word: row.detail === USAGE_DETAIL_DUPLICATE ? SAME_ACCOUNT_WORD : OTHER_ACCOUNT_WORD, note: why.note } : null,
    }
  }
  const ok = row?.status === 'ok' ? row : null
  // The reading's own in-use, not the merged count (#534): a session with no
  // tab here leaves the figures as they are, never waiting for its reading.
  const inUse = item.readingInUse
  const limitedUntil = !inUse && typeof row?.rateLimitedUntil === 'number' && row.rateLimitedUntil > now ? row.rateLimitedUntil : null
  // Where the figures are an estimate (figuresAreEstimate, the rule the Most
  // room summary uses too), they are marked "~" and a note says why: waiting
  // for the session's first reading, or the idle account's last reading.
  const approx = figuresAreEstimate(ok, inUse)
  const waiting = approx && inUse
  const meaning = !ok || !approx ? null : inUse ? inSessionLine(ok, now) : estimateLine(ok, now)

  // In place of the windows: the card's own word for the state (lineFigure
  // noFigure), its reason in the tooltip.
  let body: React.ReactNode
  if (ok && ok.buckets.length > 0) body = <Meters buckets={ok.buckets} now={now} approx={approx} />
  else if (ok) body = <Instead why="No usage limits reported.">No limits</Instead>
  else if (row?.status === 'waiting') body = <Instead why={`${WAITING_FIRST_LINE}.`} testId="accounts-waiting">Waiting</Instead>
  else if (row?.status === 'error' && row.detail === USAGE_DETAIL_NO_READING) body = <Instead why={row.estimate ? NO_READING_SESSION_LINE : NO_READING_LINE} testId="accounts-no-reading">No reading</Instead>
  // A failed read with its reason, worded as the Account usage card worded it.
  else if (row?.status === 'error' && row.detail) body = <Instead why={`Couldn’t load usage (${row.detail}).`} testId="accounts-unavailable">Unavailable</Instead>
  else body = <Instead why={UNAVAILABLE_LINE} testId="accounts-unavailable">Unavailable</Instead>

  // Where the figure is from, unless a note already says it.
  const source = ok
    ? (inUse ? (waiting ? null : inSessionLine(ok, now)) : ok.estimate ? null : `Updated ${relAgo(ok.fetchedAt, now)}`)
    : null
  const credits = ok?.credits
    ? { value: creditsText(ok.credits) + (typeof ok.creditsFetchedAt === 'number' ? ` · as of ${relAgo(ok.creditsFetchedAt, now)}` : ''), muted: !ok.credits.enabled, testId: 'accounts-credits-row' }
    : null
  return { body, meaning, limitedUntil, approx, buckets: ok?.buckets ?? [], credits, source, signInNote: null }
}

/** A registry account's usage (Codex's). */
function registryParts(p: UsageCellProps): UsageParts {
  const { item, now, reading, onSignInAgain } = p
  const { entry, view } = item
  const state = entry.state
  if (state === 'parked') return { ...NONE, body: <Instead why={INACTIVE_USAGE_LINE} testId="accounts-parked">{INACTIVE_USAGE_WORD}</Instead> }
  if (state === 'pending' || (reading && !view)) return { ...NONE, body: <MetersPending /> }
  if (state === 'sign-in') {
    return { ...NONE, body: <SignInInstead action="Sign in again" onClick={() => onSignInAgain(item.account)} /> }
  }
  const ok = view && view.status === 'ok' && view.buckets.length > 0 ? view : null
  const balance = ok?.credits ? codexCreditsText(ok.credits) : null
  const credits = balance === null ? null : { value: creditsCount(balance), muted: false, testId: 'accounts-credits' }
  const source = ok ? readingLine(ok, now) : null
  let body: React.ReactNode
  if (ok) body = <Meters buckets={ok.buckets} now={now} approx={false} />
  else if (view?.status === 'no-session-yet') body = <Instead why={NO_SESSION_YET_LINE}>No session</Instead>
  else if (view?.status === 'per-token') body = <Instead why={PER_TOKEN_LINE}>Per token</Instead>
  else if (view?.status === 'ok') body = <Instead why="No usage limits reported.">No limits</Instead>
  else body = <Instead why={UNAVAILABLE_LINE} testId="accounts-unavailable">Unavailable</Instead>
  return { ...NONE, body, buckets: ok?.buckets ?? [], credits, source }
}

function partsOf(p: UsageCellProps): UsageParts {
  return p.item.source === 'profile' ? profileParts(p) : registryParts(p)
}

/** The bar's Usage section: every window, or what stands in for them. */
export function UsageCell(props: UsageCellProps) {
  const u = partsOf(props)
  return (
    <div className="flex flex-col min-w-0" data-testid="accounts-usage">
      {u.body}
    </div>
  )
}

/** The Usage heading's aside (2.1.3-beta.32, the approved mockup: beta.31's
 *  "Usage read" row merged into the heading): "Live · 2 min ago" for a
 *  reading from a session open on the account now, else "Last reading 4 min
 *  ago". Its title keeps the rest, never drawn as a sentence: where the
 *  figure is from, the note that changes what it means, and the age of any
 *  window kept from an older reading. Null with no reading. */
export function usageAside(props: UsageCellProps): { text: string; title: string; live: boolean } | null {
  const at = lastReadingAt(props.item)
  if (at === null) return null
  const u = partsOf(props)
  const live = liveReading(props.item)
  const ago = relAgo(at, props.now)
  const title = [u.source, u.meaning, ...keptWindowAges(u.buckets, props.now)].filter((t): t is string => !!t).join(' · ')
  return { text: live ? liveAgo(ago) : lastReadingAgo(ago), title, live }
}

/** The reading is a session's own, from a session open on the account now:
 *  a Claude Code profile's in-session reading once the session has reported
 *  (not the last reading kept while it waits), a registry account's live
 *  view. */
export function liveReading(item: LedgerItem): boolean {
  if (item.source === 'profile') return item.row?.status === 'ok' && item.readingInUse && !figuresAreEstimate(item.row, true)
  return item.view?.status === 'ok' && item.view.source === 'live'
}

/** The details bar's rows that come from the usage: the credits; an idle
 *  account's rate limit, with the time to the next check; and what a
 *  duplicate's or a wrong sign-in's reason does not say. */
export function usageMoreRows(props: UsageCellProps): FormRowSpec[] {
  const u = partsOf(props)
  const rows: FormRowSpec[] = []
  if (u.credits) {
    rows.push({
      key: 'credits',
      label: 'Credits',
      value: <span className="tabular-nums" style={{ color: u.credits.muted ? MUTED : 'var(--text-secondary)' }}>{u.credits.value}</span>,
      testId: u.credits.testId,
    })
  }
  if (u.limitedUntil !== null) {
    rows.push({
      key: 'rate-limited',
      label: 'Rate limited',
      value: <RateLimitedLine until={u.limitedUntil} now={props.now} lead={NEXT_CHECK_LEAD} value />,
      testId: 'accounts-rate-limited-row',
    })
  }
  if (u.signInNote) rows.push({ key: 'sign-in-note', label: 'Sign-in', value: <span title={u.signInNote.note} data-testid="accounts-signin-note" style={{ color: 'var(--text-secondary)' }}>{u.signInNote.word}</span> })
  return rows
}

/** The rate-limited row's words before its countdown. */
export const NEXT_CHECK_LEAD = 'Next check in'
/** A duplicate's Sign-in row, and a sign-in on another account than its
 *  label's: the note is the tooltip. */
export const SAME_ACCOUNT_WORD = 'Same account'
export const OTHER_ACCOUNT_WORD = 'Other account'

/** What the line shows in its figure track (#534): the dot and "N% used" of
 *  the worst account-wide window (the bottom bar's rule; a reading with none
 *  shows its per-model window used most), "Inactive" for an account that
 *  may not be picked, a pending dot before the first reading, or a hollow
 *  dot with why there is no figure. */
export type LineFigure =
  | { kind: 'figure'; used: number; approx: boolean; rag: RagState; label: string }
  | { kind: 'inactive' }
  | { kind: 'pending' }
  | { kind: 'none'; text: string; why?: string; unavailable?: boolean }

/** The account-wide windows of an account's current reading, or null when it has none to show. */
export function readingBuckets(item: LedgerItem): readonly UsageBucket[] | null {
  if (item.source === 'profile') return item.row?.status === 'ok' && item.row.buckets.length > 0 ? item.row.buckets : null
  return item.view && item.view.status === 'ok' && item.view.buckets.length > 0 ? item.view.buckets : null
}

export function lineFigure(item: LedgerItem, now: number, reading: boolean): LineFigure {
  const state = item.entry.state
  if (state === 'parked') return { kind: 'inactive' }
  if (state === 'off') return { kind: 'none', text: 'Off' }
  if (state === 'sign-in') return { kind: 'none', text: 'Signed out' }
  const buckets = readingBuckets(item)
  if (!buckets) {
    if (state === 'pending' || (reading && !(item.row ?? item.view))) return { kind: 'pending' }
    return noFigure(item)
  }
  let worst: UsageBucket | null = null
  for (const b of shownBuckets(buckets, now, false)) if (!worst || usedNow(b, now) > usedNow(worst, now)) worst = b
  if (!worst) return { kind: 'none', text: 'No reading' }
  const used = usedNow(worst, now)
  const approx = item.source === 'profile' ? figuresAreEstimate(item.row?.status === 'ok' ? item.row : null, item.readingInUse) : false
  return { kind: 'figure', used, approx, rag: ragFor(used), label: worst.label }
}

/** A line with no figure says why in a word or two; the dot's tooltip is
 *  the sentence the details say. */
function noFigure(item: LedgerItem): LineFigure {
  if (item.source === 'profile') {
    const row = item.row
    if (row?.status === 'ok') return { kind: 'none', text: 'No limits', why: 'No usage limits reported.' }
    if (row?.status === 'waiting') return { kind: 'none', text: 'Waiting', why: `${WAITING_FIRST_LINE}.` }
    if (row?.status === 'error' && row.detail === USAGE_DETAIL_NO_READING) return { kind: 'none', text: 'No reading', why: row.estimate ? NO_READING_SESSION_LINE : NO_READING_LINE }
    if (row?.status === 'error' && row.detail) return { kind: 'none', text: 'Unavailable', why: `Couldn’t load usage (${row.detail}).`, unavailable: true }
    return { kind: 'none', text: 'Unavailable', why: UNAVAILABLE_LINE, unavailable: true }
  }
  const view = item.view
  if (view?.status === 'no-session-yet') return { kind: 'none', text: 'No session', why: NO_SESSION_YET_LINE }
  if (view?.status === 'per-token') return { kind: 'none', text: 'Per token', why: PER_TOKEN_LINE }
  if (view?.status === 'ok') return { kind: 'none', text: 'No limits', why: 'No usage limits reported.' }
  return { kind: 'none', text: 'Unavailable', why: UNAVAILABLE_LINE, unavailable: true }
}

/** The line's figure track: the dot and its words. */
export function LineFigureCell({ figure }: { figure: LineFigure }) {
  if (figure.kind === 'inactive') {
    return <span className="text-[12px] leading-5 truncate" style={{ color: MUTED }} data-testid="accounts-line-inactive">Inactive</span>
  }
  if (figure.kind === 'pending') return <span className="flex items-center gap-2" data-testid="accounts-meters-pending"><PendingDot /></span>
  if (figure.kind === 'none') {
    return (
      <span className="flex items-center gap-2 min-w-0" data-testid={figure.unavailable ? 'accounts-unavailable' : 'accounts-line-none'} title={figure.why}>
        <NoReadingDot title={figure.why ?? figure.text} label={figure.text} />
        <span className="text-[12px] leading-5 truncate" style={{ color: MUTED }}>{figure.text}</span>
      </span>
    )
  }
  const words = usedText(figure.used, figure.approx)
  return (
    <span className="flex items-center gap-2 min-w-0" data-testid="accounts-line-figure">
      <UsageDot rag={figure.rag} title={`${figure.label}: ${words}`} label={`${figure.label} ${RAG_WORD[figure.rag]}`} />
      <span className="text-[12px] leading-5 tabular-nums whitespace-nowrap" style={{ color: 'var(--text-secondary)' }} data-testid="accounts-used">{words}</span>
    </span>
  )
}

/** When the account's last reading was taken, for the bar's "Last reading N
 *  ago" (the code's one wording); null with none. */
export function lastReadingAt(item: LedgerItem): number | null {
  if (item.source === 'profile') {
    if (item.row?.status === 'ok' && typeof item.row.fetchedAt === 'number') return item.row.fetchedAt
    return typeof item.lastOkAt === 'number' ? item.lastOkAt : null
  }
  return typeof item.view?.readingAt === 'number' ? item.view.readingAt : null
}
