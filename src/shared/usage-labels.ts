// Labels and small time rules for usage figures, shared by main (which builds
// the buckets) and the renderer (the Account usage page, the footer and the
// session strip). Pure: no Node or DOM imports.

import type { UsageBucket } from './usage-types'
import type { ProviderId } from './types'
import { isProviderId } from './providers/ids'

/** The provider the multi-account footer's older, bare hidden labels belong
 *  to (usage track MP6): they were written when the footer showed only Claude
 *  Code's meters. Newer entries name their provider (`<provider>:<label>`). */
export const FOOTER_BARE_LABEL_PROVIDER: ProviderId = 'claude'

/**
 * One entry of the footer's hidden list, read: `<provider>:<label>` names its
 * provider; anything else is a bare label of FOOTER_BARE_LABEL_PROVIDER's (a
 * colon that names no provider is part of the label). Null for a value that
 * is not an entry. The one reader: the footer, Settings and the migration all
 * use it, so they cannot disagree about an entry.
 */
export function parseFooterHiddenEntry(entry: unknown): { providerId: ProviderId; label: string; scoped: boolean } | null {
  if (typeof entry !== 'string' || !entry) return null
  const i = entry.indexOf(':')
  const prefix = i > 0 ? entry.slice(0, i) : ''
  if (isProviderId(prefix)) return { providerId: prefix, label: entry.slice(i + 1), scoped: true }
  return { providerId: FOOTER_BARE_LABEL_PROVIDER, label: entry, scoped: false }
}

/** The labels the footer's hidden list hides for one provider. */
export function footerHiddenLabelsFor(hidden: readonly unknown[], providerId: ProviderId): string[] {
  const out: string[] = []
  for (const entry of hidden) {
    const e = parseFooterHiddenEntry(entry)
    if (e && e.providerId === providerId && !out.includes(e.label)) out.push(e.label)
  }
  return out
}

const MINUTES_PER_DAY = 1440
const MINUTES_PER_WEEK = 10080

/**
 * The label a window of `minutes` reads as (Q1.3 of the approved usage UX):
 * 300 is "5h", 10080 is "Weekly", whole days read in days ("3d"), other whole
 * hours in hours ("12h"). A length that is not a whole hour reads in minutes
 * ("90m") rather than being rounded into a window it is not. Null for a
 * missing or nonsensical length, so the caller decides what an unknown window
 * reads as.
 */
export function windowLabel(minutes: number | null | undefined): string | null {
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes <= 0) return null
  if (minutes === MINUTES_PER_WEEK) return 'Weekly'
  if (minutes % MINUTES_PER_DAY === 0) return `${minutes / MINUTES_PER_DAY}d`
  if (minutes % 60 === 0) return `${minutes / 60}h`
  return `${minutes}m`
}

/**
 * Short code for a bucket label, for the compact (multi-account footer) form.
 *
 * The footer shows one row per account, each with every bucket, so the words
 * repeat across the whole strip and crowd out the thing you actually read, the
 * coloured bar. Labels come from the API and are open-ended (5h, Weekly, then a
 * bucket per model), so this is a rule rather than a fixed list.
 *
 * Only the fixed TIME windows shorten. "5h" is already minimal and Weekly goes
 * to a single "W"; both are positional and unambiguous once seen. Model
 * buckets keep their full name: "Fable" is the label actually worth scanning
 * for, and truncating it ("Fab") saves a few pixels at the cost of the one
 * label that has to stay legible as new models are added.
 */
export function shortBucketLabel(label: string): string {
  const l = label.trim()
  if (/^\d+\s*h$/i.test(l)) return l.replace(/\s+/g, '').toLowerCase()  // "5h", "5 H" -> 5h
  if (/^week(ly)?$/i.test(l)) return 'W'
  return l
}

/**
 * Whether a bucket is a PER-MODEL weekly (Fable, and whatever follows it) as
 * opposed to a time window (5h, Weekly-all).
 *
 * Group alone cannot decide this: `usage-buckets.ts` gives a per-model weekly
 * `group: 'weekly'`, the same as weekly-all. What it does do is encode the model
 * into the key as `<kind>:<model display name>`, leaving that segment empty for
 * the time windows -- so the key is the producer's own answer to the question.
 * The footer's legacy synthesis (MultiAccountStatusline.tsx) uses bare keys
 * with no colon at all, which lands on "not a model bucket", which is right.
 */
export function isModelBucket(b: Pick<UsageBucket, 'key'>): boolean {
  const i = b.key.indexOf(':')
  return i >= 0 && b.key.slice(i + 1).trim() !== ''
}

/**
 * D2 (approved as drawn): a window whose reset time has passed has no current
 * figure, so the page reads "No reading since reset" and the footer and strip
 * show a static no-reading meter. True from the reset instant on; false when
 * the reset time is missing or unreadable (there is nothing to compare).
 */
export function bucketPastReset(bucket: Pick<UsageBucket, 'resetsAt'>, now: number): boolean {
  const t = Date.parse(bucket.resetsAt)
  return Number.isFinite(t) && t <= now
}

/**
 * The share of a window used now, 0-100 and whole, or null once its reset
 * has passed: nothing read since says how much of the new window is used, so
 * the figure is not known, and never 0 (owner, 12 Dec 2026: a 0% read from a
 * window past its reset sent the owner to an account that was used up). The
 * one rule every reader takes: the Accounts cards and bar, the Switch list,
 * Sentinel Auto and the strip of a tab on another machine. A caller that
 * ranks by it puts null after every known figure.
 */
export function usedNow(bucket: Pick<UsageBucket, 'percent' | 'resetsAt'>, now: number): number | null {
  if (bucketPastReset(bucket, now)) return null
  return Math.round(Math.min(100, Math.max(0, bucket.percent)))
}

/** When a window's figure was read, to compare two windows of one key: its own
 *  time; `now` when it carries none (as current as the status it came in);
 *  NaN when its time is not known (marked so, or not a time). The one rule
 *  windowsDrawn (usage/reset-agreement.ts) and the footer's preferBucket share. */
export function readingTimeOf(b: Pick<UsageBucket, 'readingAt' | 'timeUnknown'>, now: number): number {
  if (b.timeUnknown === true) return NaN
  if (b.readingAt === undefined || b.readingAt === null) return now
  return typeof b.readingAt === 'number' && Number.isFinite(b.readingAt) ? b.readingAt : NaN
}

/**
 * THE RULE OF A WINDOW'S TIME, stated here and read by every place that puts a
 * time on a window (PARI42 PR 2; the third fault of one kind, a figure drawn
 * with a time that is not its own, closed as a class):
 *
 *  1. a window on screen carries the time at which THAT window's figure was
 *     read: its own `readingAt`, or its own mark `timeUnknown`;
 *  2. a time that belongs to the whole status (or reading) it came with, `at`,
 *     is used only for a window that has none of its own;
 *  3. with no such time either, the window is marked as of a time not known:
 *     it says so, and never borrows another window's or the status's clock.
 *
 * The same object comes back when the window has its own time, so a bar that
 * did not change skips its render. Asked by field, never by provider.
 */
export function withWindowTime<T extends Pick<UsageBucket, 'readingAt' | 'timeUnknown'>>(window: T, at: number | null | undefined): T {
  if (typeof window.readingAt === 'number' || window.timeUnknown === true) return window
  if (typeof at === 'number' && Number.isFinite(at)) return { ...window, readingAt: at }
  return { ...window, timeUnknown: true }
}

/** How long a figure is "the figure alone": read less than this ago it says
 *  nothing of its age. Ten minutes, twice the five the local status line's
 *  own reader keeps an answer for (PARI42, scope section 4). */
export const WINDOW_FRESH_MS = 10 * 60_000

/** The fields of a window that decide what it shows (windowShown). */
export type LimitWindow = Pick<UsageBucket, 'percent' | 'resetsAt' | 'readingAt' | 'timeUnknown'>

/** What one limit window shows, decided here and nowhere else (PARI42 PR 2):
 *  the strip, the footer and the Accounts page draw it.
 *  - `current`: the figure alone (read under WINDOW_FRESH_MS ago; a time in
 *    the future, another computer's clock, counts as now);
 *  - `aged`: the figure and its age, "3h old", its reset still ahead;
 *  - `time-unknown`: the figure, muted, with no age (its time is not known);
 *  - `not-read`: past its reset with no reading since: no bar, no percent;
 *    `readAt` is when it was last read, null when not known;
 *  - `waiting`: no reading yet (the waiting look, no text). */
export type WindowShown =
  | { kind: 'current'; percent: number }
  | { kind: 'aged'; percent: number; age: string; readAt: number }
  | { kind: 'time-unknown'; percent: number }
  | { kind: 'not-read'; readAt: number | null; resetsAt: string }
  | { kind: 'waiting' }

/** How old a reading is, in the strip's words and one whole unit rounded
 *  down so it never looks newer than it is: "10m old", "3h old", "2d old". */
export function ageOld(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000)
  if (minutes < 60) return `${minutes}m old`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h old` : `${Math.floor(hours / 24)}d old`
}

/**
 * What a window shows at `now` (scope section 4). The window's time is its
 * own `readingAt`, which the caller fills with the time of the reading the
 * window came from when it carries none of its own (a window with none and
 * no `timeUnknown` flag is not known either, never fresh). Past its reset
 * decides first: a figure of the window before is not this window's. Pure:
 * no clock but `now`.
 */
export function windowShown(window: LimitWindow | null | undefined, now: number): WindowShown {
  if (!window || typeof window.percent !== 'number' || !Number.isFinite(window.percent)) return { kind: 'waiting' }
  const readAt = typeof window.readingAt === 'number' && Number.isFinite(window.readingAt) && window.timeUnknown !== true ? window.readingAt : null
  if (bucketPastReset(window, now)) return { kind: 'not-read', readAt, resetsAt: window.resetsAt }
  const percent = Math.round(Math.min(100, Math.max(0, window.percent)))
  if (readAt === null) return { kind: 'time-unknown', percent }
  const age = now - readAt
  return age < WINDOW_FRESH_MS ? { kind: 'current', percent } : { kind: 'aged', percent, age: ageOld(age), readAt }
}

/** The state "No reading since reset": the window an account is judged by
 *  is past its reset, with no newer reading. False with no window. */
export function noReadingSinceReset(judged: Pick<UsageBucket, 'resetsAt'> | null | undefined, now: number): boolean {
  return !!judged && bucketPastReset(judged, now)
}

/** How old a reading is before an account with no session open is in the
 *  state "old reading" (2.1.3-beta.45, #904): twice the background check's own
 *  interval (usage-checker.ts IDLE_CHECK_INTERVAL_MS), so the check has had
 *  its turn and brought nothing newer. */
export const OLD_READING_MS = 6 * 60 * 60_000

/** The time of the newest figure a reading holds: each window's own time,
 *  else the reading's (`readAt`); with no window, the reading's. Null with no
 *  reading time. */
export function newestReadingAt(buckets: readonly Pick<UsageBucket, 'readingAt'>[], readAt: number | null | undefined): number | null {
  if (typeof readAt !== 'number') return null
  let newest: number | null = null
  for (const b of buckets) {
    const at = typeof b.readingAt === 'number' && Number.isFinite(b.readingAt) ? b.readingAt : readAt
    if (Number.isFinite(at) && (newest === null || at > newest)) newest = at
  }
  return newest ?? readAt
}

/** The state "old reading": the newest figure (newestReadingAt) was read more
 *  than OLD_READING_MS ago. Never for a time that is not known. The one rule
 *  the Accounts page offers Refresh by and main reads by before it reads. */
export function oldReading(newestAt: number | null, now: number): boolean {
  return newestAt !== null && now - newestAt > OLD_READING_MS
}

/**
 * How long ago `ts` was, in the page's words: "just now", "N min ago",
 * "N h ago", "N day(s) ago". Whole units, rounded down, so a reading never
 * looks newer than it is. A time in the future reads "just now"; an unreadable
 * one reads as nothing.
 */
export function relAgo(ts: number, now: number): string {
  if (!Number.isFinite(ts) || !Number.isFinite(now)) return ''
  const minutes = Math.floor(Math.max(0, now - ts) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return minutes === 1 ? '1 min ago' : `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? '1 day ago' : `${days} days ago`
}
