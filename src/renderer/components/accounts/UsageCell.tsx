// An account's usage, as the Accounts dashboard shows it (2.1.3-beta.31,
// first the ledger's Usage column), with
// the Account usage page's own rules (#507 used, #509 projected past a reset,
// #511 no assumed windows).
//
// The CARD shows one figure (lineFigure, then cards.ts cardUsage: #564's
// weekly window), "Inactive" for an account that may not be picked, or what
// stands in for a figure. The right bar's Usage section (UsageCell) shows
// the windows the account reports, each drawn as the card draws its week
// (2.1.3-beta.33 lane V2, the approved mockup v2: its pie in the one band
// rule's colour and "N%"; no rail), and the hours to its reset as one big
// number rounded up (the exact time is its tooltip), under one head row
// that says "Resets in". The 5h window has a row only while it is the one
// the account is judged by (#564: used up, the week not). 2.1.3-beta.32 (the approved
// "Accounts page" mockup v1): beta.31's "Usage read" row is merged into the
// section's heading, "Live · 2 min ago" or "Last reading 4 min ago"
// (usageAside), whose tooltip keeps where the figure is from, the note that
// changes what it means and the age of any window kept from an older
// reading; its rows (usageMoreRows) say the credits and a rate limit's
// countdown. In place of the windows, a state in a word or two, its reason
// in the tooltip (no sentence on the page).
//
// An account that must sign in again names why ONCE, in its sign-in row.
// Its usage carries only the button that fixes it (and how old its last
// reading is).
import React from 'react'
import { bucketPastReset, isModelBucket, newestReadingAt, noReadingSinceReset, relAgo, windowShown } from '../../../shared/usage-labels'
import {
  USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_NO_READING, USAGE_DETAIL_WRONG_ACCOUNT, usageSignInProblem, type UsageBucket, type UsageSignInProblem,
} from '../../../shared/usage-types'
import { mainWindow, usedNow, usedUpWindow } from '../../utils/accountUsageGrid'
import { canOfferSignInAgain } from '../../stores/providerAccountsStore'
import { ragFor, type RagState } from '../usage-dots'
import { WINDOW_COLS, WINDOW_ROW_PX } from './layout'
import { calendarDays, shortDate } from './ledger'
import { clockText } from '../services/servicesModel'
import {
  MetersPending, MUTED, type FormRowSpec, NO_READING_LINE, NO_READING_SESSION_LINE, NO_SESSION_YET_LINE, PER_TOKEN_LINE, RateLimitedLine,
  UNAVAILABLE_LINE, WAITING_FIRST_LINE, codexCreditsText, creditsCount, creditsText, estimateLine, figuresAreEstimate, inSessionLine, readingLine, signInWhy,
} from './usage-parts'
import { LineButton, titleWhenCut } from '../rows/RowParts'
import type { LedgerItem } from './ledger'
import type { AccountKey } from './model'
import { UsagePie } from './UsagePie'
import {
  FIGURE_NO_LIMITS, FIGURE_NO_READING, FIGURE_NO_SESSION, FIGURE_OFF, FIGURE_PER_TOKEN, FIGURE_SIGNED_OUT, FIGURE_UNAVAILABLE, FIGURE_WAITING,
  INACTIVE_USAGE_LINE, INACTIVE_USAGE_WORD, NEXT_CHECK_LEAD, NO_LIMITS_WHY, NO_READING_SINCE_RESET, OFF_WHY, OTHER_ACCOUNT_WORD, REFRESH, RESET_WORD, RESETS_IN, SAME_ACCOUNT_WORD,
  USED_PERCENT, lastReadingAgo, liveAgo, noReadingSinceResetTitle, unavailableWhy,
} from './words'


/** The windows a line shows, in the reading's order. Open: every window.
 *  Closed (the line's figure): the account-wide ones only. A reading with no
 *  account-wide window gives its one per-model window used most, so the
 *  figure is never empty. */
export function shownBuckets(buckets: readonly UsageBucket[], now: number, expanded: boolean): UsageBucket[] {
  if (expanded) return [...buckets]
  const wide = buckets.filter((b) => !isModelBucket(b))
  if (wide.length > 0) return wide
  let top: UsageBucket | null = null
  for (const b of buckets) if (!top || usedMore(b, top, now)) top = b
  return top ? [top] : []
}

/** `a` is used more now than `b`: a window not known (past its reset,
 *  usedNow) counts as less than any known figure, so it is never the worst. */
function usedMore(a: UsageBucket, b: UsageBucket, now: number): boolean {
  return (usedNow(a, now) ?? -1) > (usedNow(b, now) ?? -1)
}

/** The age a window says on its own line ("3h old"), asked by field and the
 *  same for every account (PARI42 PR 2): a window says its own age only when
 *  the time of its own figure (readingAt) is older than the time the Usage
 *  heading shows (`headingAt`, headingTimeOf), and it is ten minutes old or
 *  more (windowShown). A window as new as the heading says none: the heading
 *  says it once, "Live · 30 min ago" or "Last reading 20 h ago". With no
 *  heading (`headingAt` null) nothing else says it, so the line does. Null for
 *  no age to say. */
export function windowOldAge(b: Pick<UsageBucket, 'percent' | 'resetsAt' | 'readingAt'>, now: number, headingAt: number | null): string | null {
  if (typeof b.readingAt !== 'number') return null
  if (headingAt !== null && b.readingAt >= headingAt) return null
  const shown = windowShown(b, now)
  return shown.kind === 'aged' ? shown.age : null
}

/** The time the Usage heading shows for a reading (PARI42 PR 2): the time of
 *  its NEWEST window (each window's own time, the reading's, `readAt`, for one
 *  with none), else the reading's. Null with no reading time. The account's
 *  freshness (its order, the stale judgement, the card) keeps the reading's own
 *  time: every text of the heading (its words, its hover, headingAtOf) and the
 *  window lines' ages (windowOldAge) read this one. */
export function headingTimeOf(buckets: readonly Pick<UsageBucket, 'readingAt'>[], readAt: number | null): number | null {
  return newestReadingAt(buckets, readAt)
}

/** When a window resets, as a day and a time: "Today 20:50", "Tomorrow
 *  08:50", else the page's short date, "10 Dec 08:00"; the time on the
 *  24-hour clock, as the Services overlay and the Machines page write it
 *  (services/servicesModel.ts clockText; 2.1.3-beta.33 lane V2: one time
 *  style in the app). The Resets cell's tooltip says it (resetTitle). ''
 *  for a time that cannot be read. */
export function resetDayTime(iso: string, now: number): string {
  const at = new Date(iso).getTime()
  if (!Number.isFinite(at)) return ''
  try {
    const time = clockText(at)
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

/** What a line says in the Resets column (the owner, 4 Dec 2026: resets
 *  "represented in a number of hours from now"): the time from now, "in 2h
 *  14m", "in 42m", "in 3d 4h" (the heading says "Resets", so the cell does
 *  not); a used-up window's, when it is back, "back in 2h 14m"; one past its
 *  reset (No reading since reset), how long ago it reset, "reset 12m ago",
 *  "reset just now". At its reset time exactly, a window has reset
 *  (bucketPastReset). The day and time are its tooltip (resetTitle). '' for
 *  a time that cannot be read. */
export function resetText(bucket: Pick<UsageBucket, 'resetsAt'>, now: number, usedUp: boolean): string {
  const at = resetAt(bucket)
  if (!Number.isFinite(at)) return ''
  if (at <= now) return `reset ${agoText(now - at)}`
  return `${usedUp ? 'back ' : ''}in ${waitText(at - now)}`
}

/** The Resets cell's tooltip: the exact day and time it counts to, "Resets
 *  Tomorrow 08:50", "Back Tomorrow 08:50" for a used-up window, "Reset
 *  Today 13:05" for one past its reset. '' for a time that cannot be read. */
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

/** One window in the bar (the mockup v2's `.win`): its label; its pie in
 *  the one band rule's colour and "N%" (`.wu`), as the card draws its week;
 *  the hours to its reset as one big number ("14h"; for a used-up window,
 *  when it is back), the exact day and time as its tooltip (resetTitle).
 *  `approx`: the figure is an estimate, "~36%". A window past its reset has
 *  no figure (usedNow): a grey pie, "No reading since reset", and the age of
 *  its last reading (`readAt`) where the hours sit (PastWindowLine). */
function WindowLine({ bucket, now, usedUp, approx, readAt, headingAt }: { bucket: UsageBucket; now: number; usedUp: boolean; approx: boolean; readAt: number | null; headingAt: number | null }) {
  const used = usedNow(bucket, now)
  if (used === null) return <PastWindowLine bucket={bucket} now={now} readAt={readAt} />
  const hours = hoursToReset(bucket, now)
  const exact = resetTitle(bucket, now, usedUp)
  const said = hours === null ? resetText(bucket, now, usedUp) : `${usedUp ? 'back in' : 'resets in'} ${hours} ${hours === 1 ? 'hour' : 'hours'}`
  const words = usedText(used, approx)
  const old = windowOldAge(bucket, now, headingAt)
  return (
    <div className={`grid ${WINDOW_COLS} gap-x-3 items-center`} style={{ height: WINDOW_ROW_PX }} data-testid="accounts-window">
      <span
        className="text-[12px] leading-5 truncate"
        style={{ color: 'var(--text-secondary)' }}
        onMouseEnter={titleWhenCut(bucket.label)}
        data-testid="accounts-window-label"
        data-model={isModelBucket(bucket) ? 'true' : 'false'}
      >
        {bucket.label}
      </span>
      <span className="flex items-center gap-2 min-w-0 whitespace-nowrap" title={`${bucket.label} ${words}`}>
        <UsagePie used={used} band={ragFor(used)} label={`${bucket.label} ${words}`} testId="accounts-window-pie" />
        <span className="tabular-nums leading-5 whitespace-nowrap" data-testid="accounts-used" aria-label={words}>
          <span className="text-[15px] font-medium tracking-[-0.01em]" style={{ color: 'var(--text-primary)' }}>{`${approx ? '~' : ''}${used}`}</span>
          <span className="ml-px text-[11px]" style={{ color: MUTED }}>{USED_PERCENT}</span>
        </span>
        {old && <span className="text-[11px] leading-5 whitespace-nowrap" style={{ color: MUTED }} data-testid="accounts-window-old">{old}</span>}
      </span>
      <span
        className="leading-5 tabular-nums text-right whitespace-nowrap"
        style={{ color: 'var(--text-primary)' }}
        title={exact || undefined}
        aria-label={said || undefined}
        data-testid="accounts-reset"
        data-back={usedUp ? 'true' : 'false'}
      >
        {hours === null
          ? <span className="text-[11px]" style={{ color: MUTED }}>{resetText(bucket, now, usedUp) ? RESET_WORD : ''}</span>
          : <><span className="text-[15px] font-medium" data-testid="accounts-reset-hours">{hours}</span><span className="ml-0.5 text-[11px]" style={{ color: MUTED }}>h</span></>}
      </span>
    </div>
  )
}

/** A window past its reset, in the bar: its label, a grey pie and "No
 *  reading since reset" (no figure: the shared rule, never 0%), and the age
 *  of its last reading where the hours sit ("4d ago"); the reset's day and
 *  time are that age's hover. */
function PastWindowLine({ bucket, now, readAt }: { bucket: UsageBucket; now: number; readAt: number | null }) {
  const ago = readAt === null ? '' : agoText(Math.max(0, now - readAt))
  const title = noReadingSinceResetTitle(readAt === null ? '' : relAgo(readAt, now))
  return (
    <div className={`grid ${WINDOW_COLS} gap-x-3 items-center`} style={{ height: WINDOW_ROW_PX }} data-testid="accounts-window" data-past="true">
      <span
        className="text-[12px] leading-5 truncate"
        style={{ color: 'var(--text-secondary)' }}
        onMouseEnter={titleWhenCut(bucket.label)}
        data-testid="accounts-window-label"
        data-model={isModelBucket(bucket) ? 'true' : 'false'}
      >
        {bucket.label}
      </span>
      <span className="flex items-center gap-2 min-w-0 whitespace-nowrap" title={`${bucket.label}: ${title}`}>
        <UsagePie used={null} band="none" label={`${bucket.label}: ${title}`} testId="accounts-window-pie" />
        <span className="text-[12px] leading-5 truncate min-w-0" style={{ color: MUTED }} data-testid="accounts-window-past">{NO_READING_SINCE_RESET}</span>
      </span>
      <span className="leading-5 tabular-nums text-right whitespace-nowrap text-[11px]" style={{ color: MUTED }} title={resetTitle(bucket, now, false) || undefined} data-testid="accounts-window-age">
        {ago}
      </span>
    </div>
  )
}

/** The window a card is judged by (#564): its 5h window while that is used
 *  up and its week is not (the blocker), else its weekly window, else the
 *  worst account-wide window it reports (a reading with none: its per-model
 *  window used most, so the figure is never empty). */
export function judgedWindow(buckets: readonly UsageBucket[], now: number): UsageBucket | null {
  const five = mainWindow(buckets, 'session')
  const week = mainWindow(buckets, 'weekly')
  const weekUsed = week && Number.isFinite(week.percent) ? usedNow(week, now) : null
  if (five && Number.isFinite(five.percent) && (usedNow(five, now) ?? 0) >= 100 && (weekUsed === null || weekUsed < 100)) return five
  // A week past its reset is still the window it is judged by: not known
  // (No reading since reset), never the 5h window in its place.
  if (week && Number.isFinite(week.percent)) return week
  let worst: UsageBucket | null = null
  for (const b of shownBuckets(buckets, now, false)) if (!worst || usedMore(b, worst, now)) worst = b
  return worst
}

/** The windows the bar draws, in the reading's order: every window, but the
 *  5h one only while it is the window the account is judged by (#564: used
 *  up and the week not, or the reading's only account-wide window). */
export function barBuckets(buckets: readonly UsageBucket[], now: number): UsageBucket[] {
  const five = mainWindow(buckets, 'session')
  const judged = judgedWindow(buckets, now)
  return shownBuckets(buckets, now, true).filter((b) => !five || b.key !== five.key || b.key === judged?.key)
}

/** The windows (the mockup's `.wins`): a head row that says "Resets in"
 *  over the hours, then the windows (barBuckets), each on its own row as
 *  tall as its pie and its air. `readAt`: the reading's time, the age a
 *  window past its reset shows (its own `readingAt` first). `headingAt`: the
 *  time the Usage heading shows (headingAtOf), the one a line's own age is
 *  judged against (windowOldAge). `skip`: the
 *  window a Refresh row above already stands for. */
function Meters({ buckets, now, approx, readAt, headingAt, skip }: { buckets: readonly UsageBucket[]; now: number; approx: boolean; readAt: number | null; headingAt: number | null; skip?: string }) {
  const out = usedUpWindow(buckets, now)
  const shown = barBuckets(buckets, now).filter((b) => b.key !== skip)
  // Nothing left beside the window a Refresh row stands for: no head either.
  if (skip !== undefined && shown.length === 0) return null
  return (
    <div className="flex flex-col" data-testid="accounts-meters">
      <WindowsHead />
      {shown.map((b) => (
        <WindowLine key={b.key} bucket={b} now={now} usedUp={out?.key === b.key} approx={approx} readAt={windowReadAt(b, readAt)} headingAt={headingAt} />
      ))}
    </div>
  )
}

/** The head row over the windows: "Resets in" over the hours. */
function WindowsHead() {
  return (
    <div className={`grid ${WINDOW_COLS} gap-x-3 items-center h-5 text-[11px] leading-5 whitespace-nowrap`} style={{ color: MUTED }} data-testid="accounts-windows-head">
      <span />
      <span />
      <span className="justify-self-end">{RESETS_IN}</span>
    </div>
  )
}

/** An old reading's windows while its read runs: the same head row, a pending
 *  row for each window it showed, so nothing below moves. */
function MetersReading({ buckets, now }: { buckets: readonly UsageBucket[]; now: number }) {
  return (
    <div className="flex flex-col">
      <WindowsHead />
      <MetersPending rows={barBuckets(buckets, now).length} />
    </div>
  )
}

/** The credit count as this line words it (usage-parts.tsx; kept here for
 *  this file's importers). */
export { creditsCount }

/** In place of meters while an account must sign in again: the one button
 *  that fixes it. The reason is the Sign-in cell's to say, and how old its
 *  last reading is the Usage heading's (usageAside). */
function SignInInstead({ action, onClick, title }: { action: string; onClick: () => void; title?: string }) {
  return (
    <div className="flex items-center gap-3 h-5" data-testid="accounts-signin-action">
      <LineButton onClick={onClick} title={title}>{action}</LineButton>
    </div>
  )
}

/** The words in place of meters, a state in a word or two,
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
  /** Refresh, where the caller offers it (cards.ts canRefresh: an old
   *  reading, or the window the account is judged by past its reset, and
   *  nothing else stands in the way): the bar offers the one action, on that
   *  window's own row when it is past its reset, else in the Usage heading's
   *  line (usageHeadRefresh). `busy`: its read runs now (the pending figure,
   *  no button). */
  refresh?: { offered: boolean; busy: boolean; onRefresh: () => void }
}

/** When a window's figure was read: its own time when it was kept from an
 *  older reading, else the reading's. */
export function windowReadAt(b: Pick<UsageBucket, 'readingAt'>, readAt: number | null): number | null {
  return typeof b.readingAt === 'number' && Number.isFinite(b.readingAt) ? b.readingAt : readAt
}

/** In place of the window an account is judged by while it is past its
 *  reset: the state (its hover, the words and the age of that window's last
 *  reading), and Refresh at the right while it is offered (the pending
 *  figure while its read runs). */
function RefreshInstead({ refresh, judged, readAt, now }: { refresh: UsageCellProps['refresh']; judged: UsageBucket; readAt: number | null; now: number }) {
  if (refresh?.busy) return <MetersPending />
  const at = windowReadAt(judged, readAt)
  const action = refresh?.offered
    ? <LineButton onClick={refresh.onRefresh} testId="accounts-refresh">{REFRESH}</LineButton>
    : undefined
  return <Instead why={noReadingSinceResetTitle(at === null ? '' : relAgo(at, now))} action={action} testId="accounts-no-reading-since-reset">{NO_READING_SINCE_RESET}</Instead>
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
  /** Where the figure is from: said in the Usage heading's hover (usageAside's
   *  title), at the heading's time (headingAtOf). The details bar's rows
   *  (usageMoreRows) never draw it. */
  source: string | null
  /** What the Sign-in cell's reason does not say (a duplicate's account),
   *  in a word or two, the note itself its tooltip. */
  signInNote: { word: string; note: string } | null
}

const NONE: Omit<UsageParts, 'body'> = { meaning: null, limitedUntil: null, approx: false, buckets: [], credits: null, source: null, signInNote: null }

/** A profile's usage (Claude Code's). */
function profileParts(p: UsageCellProps): UsageParts {
  const { item, now, reading, nameOf, onSignInAgain } = p
  const { entry, row, auth } = item
  const state = entry.state
  if (state === 'parked') return { ...NONE, body: <Instead why={INACTIVE_USAGE_LINE} testId="accounts-parked">{INACTIVE_USAGE_WORD}</Instead> }
  if (state === 'off') return { ...NONE, body: <Instead why={OFF_WHY}>{FIGURE_OFF}</Instead> }
  if (state === 'pending' || (reading && !row)) return { ...NONE, body: <MetersPending /> }
  if (state === 'sign-in' && row) {
    const why = signInWhy(row, auth, now, nameOf)
    const adds = row.detail === USAGE_DETAIL_DUPLICATE || row.detail === USAGE_DETAIL_WRONG_ACCOUNT
    const problem = usageSignInProblem(row.signInProblem)
    return {
      ...NONE,
      body: <SignInInstead action={why.action} title={why.actionTitle} onClick={() => onSignInAgain(item.account, problem)} />,
      signInNote: adds ? { word: row.detail === USAGE_DETAIL_DUPLICATE ? SAME_ACCOUNT_WORD : OTHER_ACCOUNT_WORD, note: why.note } : null,
    }
  }
  const ok = row?.status === 'ok' ? row : null
  // The time the Usage heading shows, worked out once: every text of the
  // heading and each line's age read it (headingAtOf).
  const headingAt = headingAtOf(item)
  // The reading's own in-use, not the merged count (#534): a session with no
  // tab here leaves the figures as they are, never waiting for its reading.
  const inUse = item.readingInUse
  const limitedUntil = !inUse && typeof row?.rateLimitedUntil === 'number' && row.rateLimitedUntil > now ? row.rateLimitedUntil : null
  // Where the figures are an estimate (figuresAreEstimate, the rule the Most
  // room summary uses too), they are marked "~" and a note says why: waiting
  // for the session's first reading, or the idle account's last reading.
  const approx = figuresAreEstimate(ok, inUse)
  const waiting = approx && inUse
  const meaning = !ok || !approx || headingAt === null ? null : inUse ? inSessionLine(ok, now, headingAt) : estimateLine(ok, now, headingAt)

  // In place of the windows: the card's own word for the state (lineFigure
  // noFigure), its reason in the tooltip.
  let body: React.ReactNode
  const judged = ok && ok.buckets.length > 0 ? judgedWindow(ok.buckets, now) : null
  if (ok && judged && noReadingSinceReset(judged, now)) {
    body = <><RefreshInstead refresh={p.refresh} judged={judged} readAt={ok.fetchedAt} now={now} /><Meters buckets={ok.buckets} now={now} approx={approx} readAt={ok.fetchedAt} headingAt={headingAt} skip={judged.key} /></>
  }
  else if (ok && p.refresh?.busy) body = ok.buckets.length > 0 ? <MetersReading buckets={ok.buckets} now={now} /> : <MetersPending />
  else if (ok && ok.buckets.length > 0) body = <Meters buckets={ok.buckets} now={now} approx={approx} readAt={ok.fetchedAt} headingAt={headingAt} />
  else if (ok) body = <Instead why={NO_LIMITS_WHY}>{FIGURE_NO_LIMITS}</Instead>
  else if (row?.status === 'waiting') body = <Instead why={`${WAITING_FIRST_LINE}.`} testId="accounts-waiting">{FIGURE_WAITING}</Instead>
  else if (row?.status === 'error' && row.detail === USAGE_DETAIL_NO_READING) body = <Instead why={row.estimate ? NO_READING_SESSION_LINE : NO_READING_LINE} testId="accounts-no-reading">{FIGURE_NO_READING}</Instead>
  // A failed read with its reason, worded as the Account usage card worded it.
  else if (row?.status === 'error' && row.detail) body = <Instead why={unavailableWhy(row.detail)} testId="accounts-unavailable">{FIGURE_UNAVAILABLE}</Instead>
  else body = <Instead why={UNAVAILABLE_LINE} testId="accounts-unavailable">{FIGURE_UNAVAILABLE}</Instead>

  // Where the figure is from, unless a note already says it.
  const source = ok && headingAt !== null
    ? (inUse ? (waiting ? null : inSessionLine(ok, now, headingAt)) : ok.estimate ? null : `Updated ${relAgo(headingAt, now)}`)
    : null
  const credits = ok?.credits
    ? { value: creditsText(ok.credits) + (typeof ok.creditsFetchedAt === 'number' ? ` · as of ${relAgo(ok.creditsFetchedAt, now)}` : ''), muted: !ok.credits.enabled, testId: 'accounts-credits-row' }
    : null
  return { body, meaning, limitedUntil, approx, buckets: ok?.buckets ?? [], credits, source, signInNote: null }
}

/** Whether the Usage cell knows the kind of allowance a view carries (HDEF39
 *  PR 2): windows, or none given (every reading today). A kind it does not know
 *  draws nothing: not a window, not "No limits", never a 0% (ADR-042: an unknown
 *  figure is not zero). A budget is one of those until its drawing is approved
 *  (its mockup is waiting): its reading is carried, and not shown. */
export function usageKindKnown(view: { kind?: unknown } | null | undefined): boolean {
  return !view || view.kind === undefined || view.kind === 'windows'
}

/** A registry account's usage (Codex's). */
function registryParts(p: UsageCellProps): UsageParts {
  const { item, now, reading, onSignInAgain } = p
  const { entry, view } = item
  const state = entry.state
  if (state === 'parked') return { ...NONE, body: <Instead why={INACTIVE_USAGE_LINE} testId="accounts-parked">{INACTIVE_USAGE_WORD}</Instead> }
  if (state === 'pending' || (reading && !view)) return { ...NONE, body: <MetersPending /> }
  if (state === 'sign-in') {
    // Only where the app may sign it in again (the CLI layer's own rule):
    // this computer's own sign-in (its CLI signs it in) and a blocked
    // account (confirmed first) say they are signed out, with no button
    // main would refuse.
    if (item.registry && !canOfferSignInAgain(item.registry)) return { ...NONE, body: <Instead testId="accounts-signed-out">{FIGURE_SIGNED_OUT}</Instead> }
    return { ...NONE, body: <SignInInstead action="Sign in again" onClick={() => onSignInAgain(item.account)} /> }
  }
  if (!usageKindKnown(view)) return { ...NONE, body: null }
  const ok = view && view.status === 'ok' && view.buckets.length > 0 ? view : null
  // CXF38 part 2 (2.1.3-beta.38): a report of the credits alone (no window)
  // is a reading: its credits are the figure, and the details row stays.
  const read = ok ?? (view && view.status === 'ok' && view.credits ? view : null)
  const balance = read?.credits ? codexCreditsText(read.credits) : null
  const credits = balance === null ? null : { value: creditsCount(balance), muted: false, testId: 'accounts-credits' }
  // The time the Usage heading shows, worked out once (headingAtOf): its hover says it too.
  const headingAt = headingAtOf(item)
  const source = read && (ok || balance !== null) ? readingLine(read, now, headingAt) : null
  let body: React.ReactNode
  const judged = ok ? judgedWindow(ok.buckets, now) : null
  const readAt = typeof ok?.readingAt === 'number' ? ok.readingAt : null
  if (ok && judged && noReadingSinceReset(judged, now)) body = <><RefreshInstead refresh={p.refresh} judged={judged} readAt={readAt} now={now} /><Meters buckets={ok.buckets} now={now} approx={false} readAt={readAt} headingAt={headingAt} skip={judged.key} /></>
  else if (ok && p.refresh?.busy) body = <MetersReading buckets={ok.buckets} now={now} />
  else if (ok) body = <Meters buckets={ok.buckets} now={now} approx={false} readAt={readAt} headingAt={headingAt} />
  else if (read && p.refresh?.busy) body = <MetersPending line={balance !== null} />
  else if (balance !== null) body = <p className="text-[12px] leading-5 truncate min-w-0 tabular-nums" style={{ color: 'var(--text-secondary)' }} data-testid="accounts-credits-figure">{balance}</p>
  else if (view?.status === 'no-session-yet') { const n = noSessionYet(item); body = <Instead why={n.why} testId="accounts-no-session-yet">{n.text}</Instead> }
  else if (view?.status === 'per-token') body = <Instead why={PER_TOKEN_LINE}>{FIGURE_PER_TOKEN}</Instead>
  else if (view?.status === 'ok') body = <Instead why={NO_LIMITS_WHY}>{FIGURE_NO_LIMITS}</Instead>
  else body = <Instead why={UNAVAILABLE_LINE} testId="accounts-unavailable">{FIGURE_UNAVAILABLE}</Instead>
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

/** The Refresh that stands in the Usage heading's line, after its age: an old
 *  reading's. Null where none is offered, and while the window the account is
 *  judged by is past its reset, whose own row holds it. */
export function usageHeadRefresh(props: UsageCellProps): (() => void) | null {
  if (!props.refresh?.offered) return null
  const buckets = readingBuckets(props.item)
  const judged = buckets ? judgedWindow(buckets, props.now) : null
  return judged && noReadingSinceReset(judged, props.now) ? null : props.refresh.onRefresh
}

/** The Usage heading's aside (2.1.3-beta.32, the approved mockup: beta.31's
 *  "Usage read" row merged into the heading): "Live · 2 min ago" for a
 *  reading from a session open on the account now, else "Last reading 4 min
 *  ago", of the newest window's time (headingAtOf). Its title keeps the
 *  rest, never drawn as a sentence: where the figure is from and the note
 *  that changes what it means, with the same time. The age of a window
 *  older than the heading is on its own line (windowOldAge). Null with no
 *  reading. */
export function usageAside(props: UsageCellProps): { text: string; title: string; live: boolean } | null {
  if (props.item.source !== 'profile' && !usageKindKnown(props.item.view)) return null
  const at = headingAtOf(props.item)
  if (at === null) return null
  const u = partsOf(props)
  const live = liveReading(props.item)
  const ago = relAgo(at, props.now)
  const title = [u.source, u.meaning].filter((t): t is string => !!t).join(' · ')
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


/** What the line shows in its figure track (#534): the dot and "N% used" of
 *  the worst account-wide window (the bottom bar's rule; a reading with none
 *  shows its per-model window used most), "Inactive" for an account that
 *  may not be picked, a pending dot before the first reading, or a hollow
 *  dot with why there is no figure. */
export type LineFigure =
  | { kind: 'figure'; used: number; approx: boolean; rag: RagState; label: string }
  /** No reading since reset: the window it stands for is past its reset,
   *  with no newer reading (the shared rule: not known, never 0%). `at`:
   *  when that window was last read (its own `readingAt`, else the
   *  reading's time); null when not known. */
  | { kind: 'past'; label: string; at: number | null }
  | { kind: 'inactive' }
  | { kind: 'pending' }
  | { kind: 'none'; text: string; why?: string; unavailable?: boolean }
  /** CXF38 part 2 (2.1.3-beta.38): a reading of the account's credits and
   *  no window: the count ("1,250", "Unlimited"), never a share. */
  | { kind: 'credits'; count: string }

/** The account-wide windows of an account's current reading, or null when it has none to show. */
export function readingBuckets(item: LedgerItem): readonly UsageBucket[] | null {
  if (item.source === 'profile') return item.row?.status === 'ok' && item.row.buckets.length > 0 ? item.row.buckets : null
  return item.view && item.view.status === 'ok' && item.view.buckets.length > 0 && usageKindKnown(item.view) ? item.view.buckets : null
}

export function lineFigure(item: LedgerItem, now: number, reading: boolean): LineFigure {
  const state = item.entry.state
  if (state === 'parked') return { kind: 'inactive' }
  if (state === 'off') return { kind: 'none', text: FIGURE_OFF }
  if (state === 'sign-in') return { kind: 'none', text: FIGURE_SIGNED_OUT }
  // A kind the cell does not know: no figure, in no words (never a 0%; the cell draws nothing either).
  if (item.source !== 'profile' && !usageKindKnown(item.view)) return { kind: 'none', text: '' }
  const buckets = readingBuckets(item)
  if (!buckets) {
    if (state === 'pending' || (reading && !(item.row ?? item.view))) return { kind: 'pending' }
    const view = item.source === 'profile' ? null : item.view
    const text = view && view.status === 'ok' && view.credits ? codexCreditsText(view.credits) : null
    if (text !== null) return { kind: 'credits', count: creditsCount(text) }
    return noFigure(item)
  }
  // The window the account is judged by past its reset, with no newer
  // reading: the state, never a figure from another window in its place.
  const judged = judgedWindow(buckets, now)
  if (judged && noReadingSinceReset(judged, now)) return { kind: 'past', label: judged.label, at: windowReadAt(judged, lastReadingAt(item)) }
  let worst: UsageBucket | null = null
  for (const b of shownBuckets(buckets, now, false)) if (!worst || usedMore(b, worst, now)) worst = b
  const used = worst ? usedNow(worst, now) : null
  if (!worst || used === null) return { kind: 'none', text: FIGURE_NO_READING }
  const approx = item.source === 'profile' ? figuresAreEstimate(item.row?.status === 'ok' ? item.row : null, item.readingInUse) : false
  return { kind: 'figure', used, approx, rag: ragFor(used), label: worst.label }
}

/** A registry account with no reading yet: "No session" while none runs on
 *  it; once one does (merged from every place the app knows of, the card's
 *  sessions pill), "No reading", waiting for that session's first reading
 *  (lane V2, review finding 5: a running account never says "No session"). */
export function noSessionYet(item: Pick<LedgerItem, 'sessions' | 'entry'>): { kind: 'none'; text: string; why: string } {
  return item.sessions.length > 0 || item.entry.inUse
    ? { kind: 'none', text: FIGURE_NO_READING, why: `${WAITING_FIRST_LINE}.` }
    : { kind: 'none', text: FIGURE_NO_SESSION, why: NO_SESSION_YET_LINE }
}

/** A line with no figure says why in a word or two; the dot's tooltip is
 *  the sentence the details say. */
function noFigure(item: LedgerItem): LineFigure {
  if (item.source === 'profile') {
    const row = item.row
    if (row?.status === 'ok') return { kind: 'none', text: FIGURE_NO_LIMITS, why: NO_LIMITS_WHY }
    if (row?.status === 'waiting') return { kind: 'none', text: FIGURE_WAITING, why: `${WAITING_FIRST_LINE}.` }
    if (row?.status === 'error' && row.detail === USAGE_DETAIL_NO_READING) return { kind: 'none', text: FIGURE_NO_READING, why: row.estimate ? NO_READING_SESSION_LINE : NO_READING_LINE }
    if (row?.status === 'error' && row.detail) return { kind: 'none', text: FIGURE_UNAVAILABLE, why: unavailableWhy(row.detail), unavailable: true }
    return { kind: 'none', text: FIGURE_UNAVAILABLE, why: UNAVAILABLE_LINE, unavailable: true }
  }
  const view = item.view
  if (view?.status === 'no-session-yet') return noSessionYet(item)
  if (view?.status === 'per-token') return { kind: 'none', text: FIGURE_PER_TOKEN, why: PER_TOKEN_LINE }
  if (view?.status === 'ok') return { kind: 'none', text: FIGURE_NO_LIMITS, why: NO_LIMITS_WHY }
  return { kind: 'none', text: FIGURE_UNAVAILABLE, why: UNAVAILABLE_LINE, unavailable: true }
}

/** The time the Usage heading shows for an account (headingTimeOf): worked
 *  out here once, by field, for both providers. Its words, its hover (where the
 *  figure is from, the note on what it means) and the age a window line says
 *  against it (windowOldAge) all read this one. Null with no reading. */
export function headingAtOf(item: LedgerItem): number | null {
  return headingTimeOf(readingBuckets(item) ?? [], lastReadingAt(item))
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
