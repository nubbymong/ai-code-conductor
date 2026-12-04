// The Accounts page's Usage column (nubbymong/aicc_planning#499): one line per
// window the account reports, "label, bar, N% used, when", with the Account
// usage page's own rules (#507 used, #509 projected past a reset, #510 the
// bold sorted window, #511 no assumed windows).
//
// Two parts. The LINE is always drawn. Closed, every account's has one shape
// (nubbymong/aicc_planning#517): its account-wide windows (a reading reports
// two at most), a 20 px line each, and nothing under them. A per-model window
// at 90% or more is named on the last of them ("Opus 92% used"), over that
// line's bar and never in its reset track (planning #518: the Resets column
// holds a reset on every line, so no line gives its reset up), and a figure
// that is an estimate is marked "~" ("~36% used"). Open, it shows every
// window, each on its own line. The MORE part is rows of the open part's
// form (usageMoreRows): the credits, then "Usage read": where the figure is
// from, every note (the estimate, the wait for a session's first reading, a
// rate limit) and the age of any window kept from an older reading.
//
// An account that must sign in again names why ONCE, in its Sign-in cell.
// Its Usage cell carries only the button that fixes it (and how old its last
// reading is); the open line adds only what the reason alone does not say
// (which account a duplicate or wrong sign-in is on).
import React from 'react'
import { bucketPastReset, isModelBucket, relAgo } from '../../../shared/usage-labels'
import {
  USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_NO_READING, USAGE_DETAIL_WRONG_ACCOUNT, usageSignInProblem, type UsageBucket, type UsageSignInProblem,
} from '../../../shared/usage-types'
import { mainWindow, roomWindow, soonestResetWindow, usedNow, usedUpWindow, type UsageSortKey } from '../../utils/accountUsageGrid'
import { METER_COLS } from './layout'
import { calendarDays, shortDate } from './ledger'
import {
  MetersPending, MUTED, type FormRowSpec, NO_READING_LINE, NO_READING_SESSION_LINE, NO_SESSION_YET_LINE, PER_TOKEN_LINE, RateLimitedLine,
  UNAVAILABLE_LINE, WAITING_FIRST_LINE, codexCreditsText, creditsText, estimateLine, figuresAreEstimate, fillColour, inSessionLine, readingLine, signInWhy,
} from './usage-parts'
import { LineButton, titleWhenCut } from '../rows/RowParts'
import type { LedgerItem } from './ledger'
import type { AccountKey } from './model'

/** The closed line names a per-model window only from this share used on. */
export const MODEL_SHOWN_FROM = 90

/** "Parked, not polled.": the Accounts page's short form, with its own Make
 *  active beside it (the action lives on this page now). */
export const PARKED_SHORT_LINE = 'Parked, not polled.'

export { METER_COLS } from './layout'

/** The window the sort measures room by: the week for Weekly, else the
 *  tightest the reading reports (its 5h window, else its weekly one). */
function boldKey(buckets: readonly UsageBucket[], sort: UsageSortKey): string | undefined {
  return (roomWindow(sort) === 'weekly' ? mainWindow(buckets, 'weekly') : (mainWindow(buckets, 'session') ?? mainWindow(buckets, 'weekly')))?.key
}

/** The per-model window used most, when it is at MODEL_SHOWN_FROM or more:
 *  the one a closed line names, over the last account-wide line's bar. */
export function hotModel(buckets: readonly UsageBucket[], now: number): UsageBucket | null {
  let hot: UsageBucket | null = null
  for (const b of buckets) {
    if (!isModelBucket(b) || usedNow(b, now) < MODEL_SHOWN_FROM) continue
    if (!hot || usedNow(b, now) > usedNow(hot, now)) hot = b
  }
  return hot
}

/** The windows a line shows, in the reading's order. Open: every window.
 *  Closed: the account-wide ones only, so every closed line has one shape (a
 *  per-model window at MODEL_SHOWN_FROM or more is named on the last of them,
 *  hotModel). A reading with no account-wide window shows its one per-model
 *  window used most, so the cell is never empty. */
export function shownBuckets(buckets: readonly UsageBucket[], now: number, expanded: boolean): UsageBucket[] {
  if (expanded) return [...buckets]
  const wide = buckets.filter((b) => !isModelBucket(b))
  if (wide.length > 0) return wide
  let top: UsageBucket | null = null
  for (const b of buckets) if (!top || usedNow(b, now) > usedNow(top, now)) top = b
  return top ? [top] : []
}

/** The windows kept from an older reading, each with its own age ("Weekly
 *  as of 3 h ago"): said once, on the open part's Usage read row. */
export function keptWindowAges(buckets: readonly UsageBucket[], now: number): string[] {
  return buckets
    .filter((b) => typeof b.readingAt === 'number' && !bucketPastReset(b, now))
    .map((b) => `${b.label} as of ${relAgo(b.readingAt!, now)}`)
}

/** When a window resets, as a day and a time: "Today 8:50 am", "Tomorrow
 *  8:50 am", else the page's short date, "10 Dec 8:00 am"; the time in the
 *  locale's own 12- or 24-hour clock, as the old reset words had it. The
 *  Resets cell's tooltip says it (resetTitle). `after`: it follows a word,
 *  so its day is in lower case ("reset today 1:05 pm"). '' for a time that
 *  cannot be read. */
export function resetDayTime(iso: string, now: number, after = false): string {
  const at = new Date(iso).getTime()
  if (!Number.isFinite(at)) return ''
  try {
    const time = new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase()
    const days = calendarDays(now, at)
    const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : shortDate(at, now)
    return `${after && (days === 0 || days === 1) ? day.toLowerCase() : day} ${time}`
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
function agoText(ms: number): string {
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

/** One window: its label, a 4 px bar that fills with use, "N% used", and in
 *  the Resets column the time from now to its reset ("in 1h 52m"), since it
 *  reset ("reset 1h ago": projected past its reset, so 0% used) or until it
 *  comes back ("back in 4h 22m": used up, the one coloured phrase, since a
 *  used-up window stops a session starting), in the line's own 12 px and
 *  colour, with the exact day and time as its tooltip (resetTitle).
 *  `approx`: the figure is an estimate, "~36% used". `hot`: a per-model
 *  window at 90% or more, which this line names (planning #518): a caption
 *  over the line's bar, in the warning colour ("Opus 92% used"), in the
 *  bar's own track, so the line keeps its 20 px, its figure and its reset.
 *  A long name gives way, never the figure: "GPT-5.3-Codex-… 92% used"
 *  (#517 UX review). It stays when this window is the used-up one: the
 *  "back" is in the Resets track, the caption is not. `boldReset`: under the
 *  Resets soonest sort, this window's reset set the line's place, so its
 *  reset is the medium one, as the label of the window a room sort
 *  measures is.
 *
 *  The line sits under its toggle, so its words that can be cut are marked
 *  `data-cut` for the toggle's tooltip, and the reset's title is the
 *  toggle's tooltip over it (usage-parts titleOfCutUnder). */
function MeterLine({ bucket, now, bold, boldReset, usedUp, approx, hot }: { bucket: UsageBucket; now: number; bold: boolean; boldReset: boolean; usedUp: boolean; approx: boolean; hot: UsageBucket | null }) {
  const small = isModelBucket(bucket)
  const used = usedNow(bucket, now)
  const resets = resetText(bucket, now, usedUp)
  const exact = resetTitle(bucket, now, usedUp)
  const bar = (
    <span
      className={`block ${small ? 'h-[3px]' : 'h-1'} rounded-full bg-surface2 overflow-hidden`}
      role="progressbar"
      aria-label={`${bucket.label} used`}
      aria-valuenow={used}
      aria-valuetext={`${approx ? 'about ' : ''}${used}% used`}
      aria-valuemin={0}
      aria-valuemax={100}
      data-testid="accounts-bar"
    >
      <span className="block h-full rounded-full" style={{ width: `${used}%`, backgroundColor: fillColour(used) }} />
    </span>
  )
  const hotFigure = hot ? usedText(usedNow(hot, now), approx) : null
  return (
    <>
      <span
        className={`${small ? 'text-[11px]' : 'text-[12px]'} leading-5 truncate ${bold ? 'font-medium' : 'font-normal'}`}
        style={{ color: bold ? 'var(--text-primary)' : small ? MUTED : 'var(--text-secondary)' }}
        data-cut={bucket.label}
        data-testid="accounts-window-label"
      >
        {bucket.label}
      </span>
      {hot && hotFigure !== null
        ? (
          // 16 px of caption over the 4 px bar: the line's own 20 px.
          <span className="flex min-w-0 flex-col">
            <span
              className="flex min-w-0 text-[11px] leading-4 tabular-nums whitespace-nowrap"
              style={{ color: 'var(--status-warning)' }}
              data-testid="accounts-model-hot"
            >
              <span className="truncate min-w-0" data-cut={`${hot.label} ${hotFigure}`} data-testid="accounts-model-hot-name">{hot.label}</span>
              <span className="shrink-0 whitespace-pre" data-testid="accounts-model-hot-figure">{` ${hotFigure}`}</span>
            </span>
            {bar}
          </span>
        )
        : bar}
      <span className="text-[12px] leading-5 tabular-nums text-right whitespace-nowrap" style={{ color: 'var(--text-secondary)' }} data-testid="accounts-used">{usedText(used, approx)}</span>
      <span
        className={`text-[12px] leading-5 tabular-nums whitespace-nowrap truncate ${boldReset ? 'font-medium' : 'font-normal'}`}
        style={{ color: usedUp ? 'var(--status-danger)' : boldReset ? 'var(--text-primary)' : 'var(--text-secondary)' }}
        title={exact || undefined}
        data-cut={resets}
        data-testid="accounts-reset"
      >
        {resets}
      </span>
    </>
  )
}

/** The meters: one grid of 20 px lines, so a line's bars, figures and reset
 *  times align. Closed, a per-model window at 90% or more is named on the last
 *  account-wide line (hotModel); open, every window has its own line. Under
 *  the Resets soonest sort, the reset that set the line's place is the
 *  medium one (soonestResetWindow, the sort's own rule); the medium label
 *  keeps Room's window. */
function Meters({ buckets, now, sort, expanded, approx }: { buckets: readonly UsageBucket[]; now: number; sort: UsageSortKey; expanded: boolean; approx: boolean }) {
  const bold = boldKey(buckets, sort)
  const boldReset = sort === 'reset' ? soonestResetWindow(buckets, now)?.key : undefined
  const out = usedUpWindow(buckets, now)
  const shown = shownBuckets(buckets, now, expanded)
  const hot = expanded ? null : hotModel(buckets, now)
  const namedOn = hot ? [...shown].reverse().find((b) => !isModelBucket(b)) : undefined
  return (
    <div className={`grid items-center gap-x-2.5 ${METER_COLS} auto-rows-[20px]`} data-testid="accounts-meters">
      {shown.map((b) => (
        <MeterLine key={b.key} bucket={b} now={now} bold={b.key === bold} boldReset={b.key === boldReset} usedUp={out?.key === b.key} approx={approx} hot={b === namedOn ? hot : null} />
      ))}
    </div>
  )
}

/** A quiet 11 px line in a 20 px box, on the open part (out from under the
 *  line's toggle, so it takes its own tooltip). */
function Quiet({ text, testId }: { text: string; testId?: string }) {
  return <p className="text-[11px] leading-5 truncate" style={{ color: MUTED }} data-testid={testId} onMouseEnter={titleWhenCut(text)}>{text}</p>
}

/** A credit count as this line words it: the label already says "Credits", so
 *  "1,250 credits" reads "1,250" ("Unlimited" and the like are unchanged). */
export function creditsCount(text: string): string {
  return text.replace(/\s+credits$/, '')
}

/** In place of meters while an account must sign in again: the one button
 *  that fixes it, and how old its last reading is. The reason is the Sign-in
 *  cell's to say. */
function SignInInstead({ action, onClick, lastAt, now }: { action: string; onClick: () => void; lastAt: number | null; now: number }) {
  return (
    <div className="flex items-center gap-3 h-5" data-testid="accounts-signin-action">
      <LineButton onClick={onClick}>{action}</LineButton>
      {lastAt !== null && <span className="text-[11px] leading-5 truncate" style={{ color: MUTED }} data-cut={`Last reading ${relAgo(lastAt, now)}`}>{`Last reading ${relAgo(lastAt, now)}`}</span>}
    </div>
  )
}

/** The line in place of meters (two lines at most), with its button at the
 *  right. Its words are quiet; the button is never dimmed. Clamped, they are
 *  whole in the toggle's tooltip (`data-cut`, as MeterLine's). */
function Instead({ children, action, testId }: { children: string; action?: React.ReactNode; testId?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 min-h-5">
      <p className="text-[12px] leading-5 line-clamp-2 min-w-0" style={{ color: MUTED }} data-cut={children} data-testid={testId}>{children}</p>
      {action && <span className="shrink-0 h-5 flex items-center">{action}</span>}
    </div>
  )
}

export interface UsageCellProps {
  item: LedgerItem
  now: number
  sort: UsageSortKey
  /** The line is open: it shows every window, and its notes are on the
   *  open part's Usage read row (a closed line shows none). */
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

/** A note on the open part's Usage read row, and how it is drawn: `lead`
 *  when it is the row's first words (no source line before it), in the row's
 *  own 12 px like any row's value; else as a quiet 11 px line under the
 *  source (#517 UX review: the sentence that matters most is not the
 *  faintest). */
interface Note { id: string; draw: (lead: boolean) => React.ReactNode }

/** What an account's usage says, worked out once for both parts: the line's
 *  body, its notes, and the open part's facts. */
interface UsageParts {
  body: React.ReactNode
  /** The quiet notes, most telling first: said on the open part's Usage
   *  read row only (#517). */
  notes: Note[]
  /** The figures are an estimate, marked "~" (#517): exactly where the first
   *  note changes what the number means (in use and waiting for its
   *  session's first reading, or idle with its last reading an estimate). */
  approx: boolean
  /** The windows the line draws from. */
  buckets: readonly UsageBucket[]
  credits: { value: string; muted: boolean; testId: string } | null
  /** Where the figure is from, said on the open part only. */
  source: string | null
  /** What the Sign-in cell's reason does not say (a duplicate's account). */
  signInNote: string | null
}

const NONE: Omit<UsageParts, 'body'> = { notes: [], approx: false, buckets: [], credits: null, source: null, signInNote: null }

function makeActiveButton(p: UsageCellProps): React.ReactNode {
  return p.onMakeActive ? <LineButton onClick={p.onMakeActive} disabled={p.makeActiveBusy} testId="accounts-make-active">Make active</LineButton> : null
}

/** A profile's usage (Claude Code's). */
function profileParts(p: UsageCellProps): UsageParts {
  const { item, now, sort, expanded, reading, nameOf, onSignInAgain } = p
  const { entry, row, auth } = item
  const state = entry.state
  if (state === 'parked') return { ...NONE, body: <Instead action={makeActiveButton(p)} testId="accounts-parked">{PARKED_SHORT_LINE}</Instead> }
  if (state === 'off') return { ...NONE, body: <Instead>Claude Code is off: nothing is read for this account.</Instead> }
  if (state === 'pending' || (reading && !row)) return { ...NONE, body: <MetersPending /> }
  if (state === 'sign-in' && row) {
    const why = signInWhy(row, auth, now, nameOf)
    const adds = row.detail === USAGE_DETAIL_DUPLICATE || row.detail === USAGE_DETAIL_WRONG_ACCOUNT
    const problem = usageSignInProblem(row.signInProblem)
    return {
      ...NONE,
      body: <SignInInstead action={why.action} onClick={() => onSignInAgain(item.account, problem)} lastAt={typeof item.lastOkAt === 'number' ? item.lastOkAt : null} now={now} />,
      signInNote: adds ? why.note : null,
    }
  }
  const ok = row?.status === 'ok' ? row : null
  const inUse = entry.inUse
  const limitedUntil = !inUse && typeof row?.rateLimitedUntil === 'number' && row.rateLimitedUntil > now ? row.rateLimitedUntil : null
  // Where the figures are an estimate (figuresAreEstimate, the rule the Most
  // room summary uses too), they are marked "~" and a note says why: waiting
  // for the session's first reading, or the idle account's last reading.
  const approx = figuresAreEstimate(ok, inUse)
  const waiting = approx && inUse
  const meaning = !ok || !approx ? null : inUse ? inSessionLine(ok, now) : estimateLine(ok, now)

  let body: React.ReactNode
  if (ok && ok.buckets.length > 0) body = <Meters buckets={ok.buckets} now={now} sort={sort} expanded={expanded} approx={approx} />
  else if (ok) body = <Instead>No usage limits reported.</Instead>
  else if (row?.status === 'waiting') body = <Instead testId="accounts-waiting">{`${WAITING_FIRST_LINE}.`}</Instead>
  else if (row?.status === 'error' && row.detail === USAGE_DETAIL_NO_READING) body = <Instead testId="accounts-no-reading">{row.estimate ? NO_READING_SESSION_LINE : NO_READING_LINE}</Instead>
  // A failed read with its reason, worded as the Account usage card worded it.
  else if (row?.status === 'error' && row.detail) body = <Instead testId="accounts-unavailable">{`Couldn’t load usage (${row.detail}).`}</Instead>
  else body = <Instead testId="accounts-unavailable">{UNAVAILABLE_LINE}</Instead>

  // The notes that change what the number means, most telling first.
  const notes: Note[] = []
  if (meaning) {
    notes.push({
      id: 'meaning',
      draw: (lead) => (lead ? <span className="block truncate" onMouseEnter={titleWhenCut(meaning)} data-testid="accounts-note">{meaning}</span> : <Quiet text={meaning} testId="accounts-note" />),
    })
  }
  if (limitedUntil !== null) notes.push({ id: 'rate-limited', draw: (lead) => <RateLimitedLine until={limitedUntil} now={now} value={lead} /> })
  // Where the figure is from, unless a note already says it.
  const source = ok
    ? (inUse ? (waiting ? null : inSessionLine(ok, now)) : ok.estimate ? null : `Updated ${relAgo(ok.fetchedAt, now)}`)
    : null
  const credits = ok?.credits
    ? { value: creditsText(ok.credits) + (typeof ok.creditsFetchedAt === 'number' ? ` · as of ${relAgo(ok.creditsFetchedAt, now)}` : ''), muted: !ok.credits.enabled, testId: 'accounts-credits-row' }
    : null
  return { body, notes, approx, buckets: ok?.buckets ?? [], credits, source, signInNote: null }
}

/** A registry account's usage (Codex's). */
function registryParts(p: UsageCellProps): UsageParts {
  const { item, now, sort, expanded, reading, onSignInAgain } = p
  const { entry, view } = item
  const state = entry.state
  if (state === 'parked') return { ...NONE, body: <Instead action={makeActiveButton(p)} testId="accounts-parked">{PARKED_SHORT_LINE}</Instead> }
  if (state === 'pending' || (reading && !view)) return { ...NONE, body: <MetersPending /> }
  if (state === 'sign-in') {
    return { ...NONE, body: <SignInInstead action="Sign in again" onClick={() => onSignInAgain(item.account)} lastAt={typeof view?.readingAt === 'number' ? view.readingAt : null} now={now} /> }
  }
  const ok = view && view.status === 'ok' && view.buckets.length > 0 ? view : null
  const balance = ok?.credits ? codexCreditsText(ok.credits) : null
  const credits = balance === null ? null : { value: creditsCount(balance), muted: false, testId: 'accounts-credits' }
  const source = ok ? readingLine(ok, now) : null
  let body: React.ReactNode
  if (ok) body = <Meters buckets={ok.buckets} now={now} sort={sort} expanded={expanded} approx={false} />
  else if (view?.status === 'no-session-yet') body = <Instead>{NO_SESSION_YET_LINE}</Instead>
  else if (view?.status === 'per-token') body = <Instead>{PER_TOKEN_LINE}</Instead>
  else if (view?.status === 'ok') body = <Instead>No usage limits reported.</Instead>
  else body = <Instead testId="accounts-unavailable">{UNAVAILABLE_LINE}</Instead>
  return { ...NONE, body, buckets: ok?.buckets ?? [], credits, source }
}

function partsOf(p: UsageCellProps): UsageParts {
  return p.item.source === 'profile' ? profileParts(p) : registryParts(p)
}

/** The Usage cell's line: its body alone, open or closed (#517: no note
 *  under it, so every closed line has one shape). */
export function UsageCell(props: UsageCellProps) {
  const u = partsOf(props)
  return (
    <div className="flex flex-col min-w-0" data-testid="accounts-usage">
      {u.body}
    </div>
  )
}

/** The open part's rows that come from the usage: the credits; "Usage
 *  read", where the figure is from, with every note and the age of each
 *  window kept from an older reading; and what a duplicate's or a wrong
 *  sign-in's reason does not say. */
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
  const readings: React.ReactNode[] = []
  if (u.source) readings.push(<span key="source" className="block truncate" data-testid="accounts-source">{u.source}</span>)
  // With no source line, the first note is the row's value, in its style.
  u.notes.forEach((n, i) => readings.push(<React.Fragment key={n.id}>{n.draw(!u.source && i === 0)}</React.Fragment>))
  const ages = keptWindowAges(u.buckets, props.now)
  if (ages.length) readings.push(<span key="ages" className="block text-[11px] truncate" style={{ color: MUTED }} onMouseEnter={titleWhenCut(ages.join(' · '))} data-testid="accounts-window-age">{ages.join(' · ')}</span>)
  if (readings.length) {
    rows.push({
      key: 'readings',
      label: 'Usage read',
      value: <div className="flex flex-col min-w-0" style={{ color: 'var(--text-secondary)' }}>{readings}</div>,
      testId: 'accounts-readings-row',
    })
  }
  if (u.signInNote) rows.push({ key: 'sign-in-note', label: 'Sign-in', value: <span data-testid="accounts-signin-note" style={{ color: 'var(--text-secondary)' }}>{u.signInNote}</span> })
  return rows
}
