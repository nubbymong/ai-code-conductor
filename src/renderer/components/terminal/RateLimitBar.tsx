import React from 'react'
import { formatResetTime, formatResetTimeParts } from '../../utils/terminalFormatting'
import { shortBucketLabel, windowShown, relAgo, type LimitWindow } from '../../../shared/usage-labels'
import {
  RATE_LIMIT_RESET_WRAP_CLASS,
  RATE_LIMIT_RESET_CLASS,
  STRIP_METER_CLASS,
  STRIP_METER_LABEL_CLASS,
  STRIP_METER_BAR_WRAP_CLASS,
  STRIP_METER_BAR_CLASS,
  STRIP_METER_PCT_CLASS,
  STRIP_METER_AGE_WRAP_CLASS,
  STRIP_METER_AGE_CLASS,
  STRIP_METER_RESET_WRAP_CLASS,
  STRIP_METER_RESET_CLASS,
  STRIP_METER_RESET_TIME_CLASS,
  STRIP_PIECES_CLASS,
  STRIP_FIGURES_HOLD_CLASS,
} from '../session-strip-layout'
import { meterWidth } from '../../lib/meterWidth'

// Slim contiguous bar instead of a row of dots. Easier to scan in
// peripheral vision and uses less horizontal space — UX audit 2026-04-25
// flagged the dot row as the hardest-to-parse element on the status line.

// The compact label rule lives in src/shared/usage-labels.ts so main (which
// builds the buckets) and the renderer share one rule; re-exported here so
// existing imports keep working.
export { shortBucketLabel }

/**
 * Placeholder meter for a statusline that has not reported yet.
 *
 * Geometry is IDENTICAL to the live bar (same label form, same track width and
 * height, same gaps), so nothing reflows when the first payload arrives -- the
 * fill simply appears. That matters more than it sounds: the footer centres its
 * cluster, so a width change on first tick would visibly shove every other
 * account sideways. The status strip's form of the live bar is the exception:
 * it is narrower where the strip is short of room or holds the Copilot meter
 * (session-strip-layout.ts), and there the bar shortens at the first reading.
 *
 * No colour and no number: the live bar's colour ramp and percentage both carry
 * meaning, and a placeholder that borrowed either would read as a real value.
 *
 * PARI42 PR 2: it draws no text of a figure ("--%" is gone): the bar's
 * waiting look and its label say it, and nothing reads as a number.
 *
 * L5.5: its words do not say it waits for the status line.
 * The reading comes from the session's own report, which can be held up by
 * something other than the status line: Claude Code asking which account a
 * conversation belongs to sends nothing until the user answers. So it says
 * only that there is no reading yet, which is true in every case.
 */
export function RateLimitBarPending({ label, compact }: { label: string; compact?: boolean }) {
  return (
    <span
      className="flex items-center gap-1.5"
      title={`${label} window — no reading yet; it shows once the session reports one`}
      data-testid="rate-limit-pending"
    >
      <span className="text-subtext0 opacity-60">{compact ? shortBucketLabel(label) : `${label}:`}</span>
      <span
        className="statusline-pending-track inline-block bg-surface1 rounded-sm"
        style={{ width: compact ? '46px' : '64px', height: '6px' }}
        role="progressbar"
        // Indeterminate: aria-valuenow is deliberately ABSENT (there is no
        // value yet), but min/max stay so the bar matches the live one and
        // validators that expect a bounded range are satisfied.
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext="no reading yet"
        aria-label={`${label} rate limit used, not yet reported`}
      />
    </span>
  )
}

/** The dash the meters' tooltips join their parts with. */
const DASH = String.fromCharCode(0x2014)

/** What a window past its reset says in place of a figure. */
export const NOT_READ = 'Not read'

/**
 * D2 of the usage UX: a window whose reset time has passed has no current
 * figure (PARI42 PR 2: it says Not read, with no bar and no number, never a
 * bare "--%"). Its hover says when it reset and, where known, when it was
 * last read.
 */
export function RateLimitBarNoReading({ label, resetsAt, readAt, now, compact }: { label: string; resetsAt: string; readAt?: number | null; now?: number; compact?: boolean }) {
  const last = typeof readAt === 'number' ? `, last read ${relAgo(readAt, now ?? Date.now())}` : ''
  return (
    <span
      className="flex items-center gap-1.5"
      title={`${label} window ${DASH} ${NOT_READ}, reset ${formatResetTime(resetsAt)}${last}`}
      data-testid="rate-limit-no-reading"
    >
      <span className="text-subtext0 opacity-60">{compact ? shortBucketLabel(label) : `${label}:`}</span>
      <span className="text-subtext0 opacity-60">{NOT_READ}</span>
    </span>
  )
}

/**
 * A window the status line left out of a report that gave another one (the
 * weekly window with no 5-hour one, 2.1.3-beta.19 fix round 5): nothing is on
 * its way, so it says so in words. No meter and no "--%", which read as
 * waiting.
 */
export function RateLimitNotReported({ label, title }: { label: string; title: string }) {
  return (
    <span className="flex items-center gap-1.5" title={title} data-testid="rate-limit-not-reported">
      <span className="text-subtext0 opacity-60">{`${label}:`}</span>
      <span className="text-subtext0 opacity-60">not reported</span>
    </span>
  )
}

// The bar below is memoized, so it renders only when its
// props change. Its reset text also depends on today's date (formatResetTime
// drops the date for a reset later today), so every bar also checks the local
// date: one timer for all mounted bars, and again whenever the window is shown.
// The timer aims just past the next local midnight but never waits longer than
// DAY_CHECK_MAX_MS: a timer runs late after a system sleep, and does not move
// when the clock or the time zone changes, so the cap bounds how long a stale
// date can stay. A check that finds the same date renders nothing
// (useSyncExternalStore compares the two numbers).
const DAY_CHECK_MAX_MS = 15 * 60_000
const dayListeners = new Set<() => void>()
let dayTimer: ReturnType<typeof setTimeout> | null = null

function checkDay(): void {
  for (const wake of [...dayListeners]) wake()
}

function armDayCheck(): void {
  if (dayTimer !== null || dayListeners.size === 0) return
  const next = new Date()
  next.setHours(24, 0, 0, 0)
  dayTimer = setTimeout(() => {
    dayTimer = null
    checkDay()
    armDayCheck()
  }, Math.min(next.getTime() - Date.now() + 1000, DAY_CHECK_MAX_MS))
}

function subscribeDay(wake: () => void): () => void {
  if (dayListeners.size === 0) document.addEventListener('visibilitychange', checkDay)
  dayListeners.add(wake)
  armDayCheck()
  return () => {
    dayListeners.delete(wake)
    if (dayListeners.size > 0) return
    document.removeEventListener('visibilitychange', checkDay)
    if (dayTimer !== null) {
      clearTimeout(dayTimer)
      dayTimer = null
    }
  }
}

/** The local date, as a number that changes only when the date does. */
function localDay(): number {
  const d = new Date()
  return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate()
}

/**
 * The status strip's reset time: "resets <day>" and then the time, each whole or
 * not at all (session-strip-layout.ts); one for today is a single piece.
 */
function StripResetPieces({ resets }: { resets: string }) {
  const { day, time } = formatResetTimeParts(resets)
  const muted = { color: 'var(--text-muted)' }
  return (
    <span className={STRIP_PIECES_CLASS}>
      <span className={STRIP_FIGURES_HOLD_CLASS} aria-hidden="true" />
      <span className={STRIP_METER_RESET_CLASS} style={muted}>resets {day ?? time}</span>
      {day !== null && <span className={STRIP_METER_RESET_TIME_CLASS} style={muted}>{` ${time}`}</span>}
    </span>
  )
}

/** `strip`: the status strip's form, whose bar gives way to a floor after the reset time, and whose age after that (session-strip-layout.ts). */
function RateLimitBar({ label, pct, resets, showReset, compact, age, muted, readMinute, strip }: { label: string; pct: number; resets?: string; showReset?: boolean; compact?: boolean; age?: string; muted?: boolean; readMinute?: number; strip?: boolean }) {
  // localDay is also the server snapshot: React's server renderer throws
  // without one.
  React.useSyncExternalStore(subscribeDay, localDay, localDay)
  const clamped = Math.min(100, Math.max(0, pct))
  // Drive from theme tokens so the bar adapts to light/dark — hard-
  // coded Catppuccin Mocha hex didn't repaint when the user flipped
  // theme and clashed with the lighter palette.
  // Monotonic warm ramp: green -> yellow -> peach -> red as utilisation rises
  // (peach is the hotter of the two middle stops).
  const color = clamped >= 90
    ? 'var(--color-red)'
    : clamped >= 70
      ? 'var(--color-peach)'
      : clamped >= 50
        ? 'var(--color-yellow)'
        : 'var(--color-green)'
  // Compact drops the colon and the trailing "NN%" and shortens the label; the
  // exact figure moves into the tooltip, which is where it was always going to
  // be read from anyway once there are four accounts of these on one strip.
  // The bar has always filled with use; its
  // tooltip and its name for a screen reader say "used" in every form. The
  // visible figure stays a bare "NN%": the strip keeps the label and the
  // figure at their width, and four "used" words there would push the reset
  // times out sooner (session-strip-layout.ts).
  const pctText = `${Math.round(clamped)}%`
  // PARI42 PR 2: its age is on the strip beside the figure; the hover says
  // when it was read, as a clock time (a hover of "3 min ago" would go stale
  // while the bar, which draws again only when its props change, did not).
  const title = [
    `${label} window`,
    `${pctText} used`,
    readMinute !== undefined ? `read ${formatResetTime(new Date(readMinute * 60_000).toISOString())}` : '',
    resets ? `resets ${formatResetTime(resets)}` : '',
  ].filter(Boolean).join(' — ')
  // PR 763 fix round 10: the label and the percentage keep their width; the
  // reset time gives way, still in the title (session-strip-layout.ts says why
  // it sits in a grid): with an ellipsis, and in the status strip by whole
  // pieces. #922: the strip's bar gives way after it, down to its floor, and
  // then its age.
  const bar = (
    <span
      className={strip ? STRIP_METER_BAR_CLASS : 'inline-block bg-surface1 rounded-sm overflow-hidden shrink-0'}
      style={strip ? { height: '6px' } : { width: compact ? '46px' : '64px', height: '6px' }}
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuetext={age ? `${pctText} used, ${age}` : `${pctText} used`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={`${label} rate limit used`}
    >
      {/* The whole percent the figure shows (meterWidth), so a report that leaves it alone does not restart the transition. */}
      <span
        className="block h-full rounded-sm transition-[width] duration-300 ease-out"
        style={{ width: meterWidth(clamped), backgroundColor: muted ? 'var(--text-muted)' : color }}
      />
    </span>
  )
  return (
    <span
      className={strip ? STRIP_METER_CLASS : 'flex items-center gap-1.5'}
      title={title}
      data-muted={muted ? 'true' : undefined}
      data-testid={`limit-meter-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
    >
      <span className={strip ? STRIP_METER_LABEL_CLASS : 'text-subtext0 shrink-0'}>{compact ? shortBucketLabel(label) : `${label}:`}</span>
      {strip ? <span className={STRIP_METER_BAR_WRAP_CLASS}>{bar}</span> : bar}
      {!compact && <span className={strip ? STRIP_METER_PCT_CLASS : 'text-subtext0 tabular-nums shrink-0'} style={muted ? { color: 'var(--text-muted)' } : undefined}>{pctText}</span>}
      {age && (strip ? (
        // The status strip's age gives way too, after the bar, whole; its time is still in the title.
        <span className={STRIP_METER_AGE_WRAP_CLASS}>
          <span className={STRIP_PIECES_CLASS}>
            <span className={STRIP_FIGURES_HOLD_CLASS} aria-hidden="true" />
            <span className={STRIP_METER_AGE_CLASS} style={{ color: 'var(--text-muted)' }} data-testid="rate-limit-age">{age}</span>
          </span>
        </span>
      ) : (
        <span className="tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }} data-testid="rate-limit-age">{age}</span>
      ))}
      {showReset && resets && (strip ? (
        <span className={STRIP_METER_RESET_WRAP_CLASS}>
          <StripResetPieces resets={resets} />
        </span>
      ) : (
        <span className={RATE_LIMIT_RESET_WRAP_CLASS}>
          <span className={RATE_LIMIT_RESET_CLASS} style={{ color: 'var(--text-muted)' }}>resets {formatResetTime(resets)}</span>
        </span>
      ))}
    </span>
  )
}

// Every footer and strip bar re-rendered on any session's
// statusline tick. Its props are primitives, so a bar whose figures did not
// change skips the render (it still renders when the local date changes,
// above). Exported under the inner function's name, which stays RateLimitBar
// so CPU profiles (scripts/perf) still find it by that name.
const MemoRateLimitBar = React.memo(RateLimitBar)
export { MemoRateLimitBar as RateLimitBar }

/** The window a meter draws: the fields windowShown reads. */
export type MeterWindow = LimitWindow

/**
 * One limit window, drawn as scope section 4 says (windowShown decides, here
 * and for the strip, the footer and the Accounts page alike): the figure
 * alone, the figure with its age, the figure muted when its time is not
 * known, Not read past its reset, or the waiting look with no window. It is
 * not memoized itself: it decides at `now` and hands primitives to the bar,
 * which is, so a bar whose figure and age did not change skips the render.
 */
export function WindowMeter({ label, bucket, now, showReset, compact, strip }: { label: string; bucket: MeterWindow | null | undefined; now: number; showReset?: boolean; compact?: boolean; strip?: boolean }) {
  const shown = windowShown(bucket, now)
  if (shown.kind === 'waiting' || !bucket) return <RateLimitBarPending label={label} compact={compact} />
  if (shown.kind === 'not-read') return <RateLimitBarNoReading label={label} resetsAt={shown.resetsAt} readAt={shown.readAt} now={now} compact={compact} />
  const readAt = typeof bucket.readingAt === 'number' && Number.isFinite(bucket.readingAt) && bucket.timeUnknown !== true ? bucket.readingAt : undefined
  return (
    <MemoRateLimitBar
      label={label}
      pct={bucket.percent}
      resets={bucket.resetsAt || undefined}
      showReset={showReset}
      compact={compact}
      strip={strip}
      age={shown.kind === 'aged' ? shown.age : undefined}
      muted={shown.kind === 'time-unknown'}
      readMinute={readAt === undefined ? undefined : Math.floor(Math.min(readAt, now) / 60_000)}
    />
  )
}
