// Each account's usage over time, for the Accounts dashboard (2.1.3-beta.31,
// plan section 3.1, lane L1).
//
// usage-snapshots.ts keeps one reading per account, the newest: enough for a
// figure, not for a picture of a week. This keeps two series per account,
// both of its weekly window (the account-wide one, never a per-model one):
//
//  - per day, how many points the window rose that day (the line's spark,
//    seven spikes; 14 days are kept). A rise counts on either side of a reset:
//    after one, the window's new figure is all use since the reset. The drop
//    at a reset is not use, and neither is any other drop.
//  - the window's readings over the last 8 days, at most one per 15 minutes
//    (the right bar's curve, so the week before the last reset shows), the
//    first reading after a reset marked.
//
// Written where a reading is stored: usage-snapshots.ts saveSnapshots hands
// each account's newest reading here (an app profile's), and
// provider-accounts.ts each reading the provider registry shows (a registry
// account's). A reading this has already counted (the same time, or an older
// one) changes nothing, so the same snapshot saved again is no new use.
//
// Kept in usage-history.json beside usage-snapshots.json. Figures only: no
// token, no email, no path. As a snapshot, a convenience and never a source of
// truth: a file that does not parse is started again, an entry that does not
// check is dropped, and a file that could not be READ is never written over
// until a later read succeeds (the persist-latch rule, #371).
//
// The pure functions are exported for the tests.
import * as fs from 'fs'
import * as path from 'path'
import { getConfigDir } from '../config-manager'
import { atomicWriteFileSync } from '../atomic-write'
import type { OffThreadSaver } from '../offthread-save'
import { configSaves } from '../config-saves'
import { orphansOf } from './usage-repair'
import { isModelBucket } from '../../shared/usage-labels'
import { calendarDayNumber, isCalendarDay, localDay, type AccountRef, type AccountSource, type AccountUsageDay, type AccountUsageHistory, type AccountUsagePoint } from '../../shared/account-types'
import type { UsageBucket } from '../../shared/usage-types'

/** Days of daily rises kept (the spark draws seven). */
export const HISTORY_DAYS = 14
/** Days of weekly readings kept (the bar's curve). */
export const WEEKLY_POINT_DAYS = 8
/** At most one weekly reading is kept per slot this long. */
export const WEEKLY_POINT_SLOT_MS = 15 * 60_000
/** A reset time that moved on by this much or more, with the figure falling,
 *  before the old reset time came: the window reset between the readings (see
 *  resetBetween; it moves on by a week). A smaller move is the same window
 *  read twice. */
export const RESET_MOVE_MS = 60 * 60_000
/** The most accounts kept. */
export const HISTORY_ACCOUNTS_MAX = 200
/** A reading dated later than now by more than this is not counted. */
const FUTURE_SLACK_MS = 5 * 60_000
const DAY_MS = 86_400_000

export const USAGE_HISTORY_FILE = 'usage-history.json'

/** One reading of an account's weekly window. */
export interface WeeklyReading {
  /** When it was read, epoch ms. */
  at: number
  /** Percent used, 0 to 100. */
  percent: number
  /** When the window resets, epoch ms, or null when the reading gives no time. */
  resetsAt: number | null
}

/** One account's history as it is kept. */
export interface AccountHistoryRecord {
  /** Oldest first. */
  days: AccountUsageDay[]
  /** Oldest first. */
  weekly: AccountUsagePoint[]
  /** The last reading counted: the next one's rise is measured from it. */
  last?: WeeklyReading
  /** The build whose first whole reading of the account repaired its week
   *  (repairWeeklyHistory). Absent: not repaired by any build yet. */
  repairedFor?: string
}

/** The account-wide weekly window of a reading (the first `weekly` bucket that
 *  is not a per-model one: usage-labels.ts isModelBucket), with its own time:
 *  the window's `readingAt` when the reading carried it over from an older
 *  one, else the reading's. Null when the reading reports no such window. */
export function weeklyReadingOf(buckets: readonly UsageBucket[], readAt: number): WeeklyReading | null {
  const b = buckets.find((x) => x.group === 'weekly' && !isModelBucket(x))
  if (!b || typeof b.percent !== 'number' || !Number.isFinite(b.percent)) return null
  const at = typeof b.readingAt === 'number' && Number.isFinite(b.readingAt) ? b.readingAt : readAt
  if (typeof at !== 'number' || !Number.isFinite(at)) return null
  const t = Date.parse(b.resetsAt)
  return { at, percent: Math.min(100, Math.max(0, Math.round(b.percent))), resetsAt: Number.isFinite(t) ? t : null }
}

/** Whether the window reset between two readings: the earlier one's reset time
 *  had come by the later one, or the reset time moved on (RESET_MOVE_MS) while
 *  the figure fell. A moved time with no fall is no evidence of a reset (the
 *  provider moved its schedule, or its clock did), and counting it as one would
 *  draw the whole new figure as use in a day. */
export function resetBetween(prev: WeeklyReading, next: WeeklyReading): boolean {
  if (prev.resetsAt === null) return false
  if (prev.resetsAt <= next.at) return true
  return next.resetsAt !== null && next.resetsAt - prev.resetsAt >= RESET_MOVE_MS && next.percent < prev.percent
}

/** The record with its old days and readings dropped, as of `now`. */
export function trimRecord(rec: AccountHistoryRecord, now: number): AccountHistoryRecord {
  const firstDay = (calendarDayNumber(localDay(now)) ?? 0) - (HISTORY_DAYS - 1)
  const days = rec.days.filter((d) => (calendarDayNumber(d.day) ?? -Infinity) >= firstDay)
  const weekly = rec.weekly.filter((p) => p.at >= now - WEEKLY_POINT_DAYS * DAY_MS)
  const out: AccountHistoryRecord = { days, weekly }
  if (rec.last && rec.last.at >= now - WEEKLY_POINT_DAYS * DAY_MS) out.last = rec.last
  if (rec.repairedFor !== undefined) out.repairedFor = rec.repairedFor
  return out
}

/**
 * The record with one more reading counted, as of `now`. A reading no newer
 * than the last one counted, or dated in the future, changes nothing (the
 * same record is answered). The first reading of an account has nothing to
 * be measured from: it starts the series and counts no day. Its rise goes to
 * the day it was read on (this computer's day).
 */
export function addReading(rec: AccountHistoryRecord | undefined, r: WeeklyReading, now: number): AccountHistoryRecord {
  const base: AccountHistoryRecord = rec ?? { days: [], weekly: [] }
  if (!Number.isFinite(r.at) || r.at > now + FUTURE_SLACK_MS) return base
  if (base.last && r.at <= base.last.at) return base
  const reset = base.last ? resetBetween(base.last, r) : false
  const days = base.days.slice()
  if (base.last) {
    const rise = reset ? r.percent : Math.max(0, r.percent - base.last.percent)
    const day = localDay(r.at)
    const i = days.findIndex((d) => d.day === day)
    if (i >= 0) days[i] = { day, rise: days[i].rise + rise }
    else {
      days.push({ day, rise })
      days.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    }
  }
  const weekly = base.weekly.slice()
  const point: AccountUsagePoint = { at: r.at, percent: r.percent, ...(reset ? { reset: true as const } : {}) }
  const prev = weekly[weekly.length - 1]
  if (prev && Math.floor(prev.at / WEEKLY_POINT_SLOT_MS) === Math.floor(r.at / WEEKLY_POINT_SLOT_MS)) {
    // One point per slot: the newest reading in it, still marked when the
    // first after a reset was in this slot.
    weekly[weekly.length - 1] = prev.reset || reset ? { at: r.at, percent: r.percent, reset: true } : point
  } else {
    weekly.push(point)
  }
  return trimRecord({ days, weekly, last: r, ...(base.repairedFor !== undefined ? { repairedFor: base.repairedFor } : {}) }, now)
}

/** A week, the window repairWeeklyHistory reads. */
const WEEK_MS = 7 * DAY_MS
/** How far a held reading's reset may be from a whole reading's and still be
 *  the same window. */
const SAME_RESET_MS = 5 * 60_000

/**
 * The record repaired by a whole reading of the account (owner, 12 Dec
 * 2026): `trusted`, the account's own weekly window read in full. Inside that
 * window (the week up to its reset, up to the reading's time) the figure
 * only rises, so a point there above the trusted figure is another
 * account's (a helper tab's frame filed under this one) and goes. A reset
 * mark inside the window is false, except on the first point after the
 * window began. The days inside the window, after the day it began, are
 * counted again from the points kept. A `last` reading inside the window
 * that went, or whose reset is not the window's, gives way to the newest
 * point kept there (with the window's reset), so the trusted reading is
 * measured from the account's own figure; with none, the series starts
 * again from the trusted reading. Pure; the record as it was when there is
 * nothing to repair (no reset time on the trusted reading).
 */
export function repairWeeklyHistory(rec: AccountHistoryRecord, trusted: WeeklyReading, now: number): AccountHistoryRecord {
  if (trusted.resetsAt === null) return rec
  const start = trusted.resetsAt - WEEK_MS
  if (!(trusted.at > start)) return rec
  const inWindow = (at: number): boolean => at > start && at <= trusted.at
  const weekly: AccountUsagePoint[] = []
  for (const p of rec.weekly) {
    if (inWindow(p.at) && p.percent > trusted.percent) continue
    const prev = weekly[weekly.length - 1]
    // A reset inside the window is real only where the window began: on
    // the first point after it, its predecessor before it.
    const real = !!prev && !inWindow(prev.at) && prev.at <= start
    weekly.push(inWindow(p.at) && p.reset && !real ? { at: p.at, percent: p.percent } : p)
  }
  // Each in-window day after the window's first, counted again.
  const firstDay = calendarDayNumber(localDay(start)) ?? Infinity
  const lastDay = calendarDayNumber(localDay(trusted.at)) ?? -Infinity
  const counted = (day: string): boolean => {
    const n = calendarDayNumber(day)
    return n !== null && n > firstDay && n <= lastDay
  }
  const rises = new Map<string, number>()
  for (let i = 0; i < weekly.length; i++) {
    const p = weekly[i]
    const day = localDay(p.at)
    if (!inWindow(p.at) || !counted(day)) continue
    const prev = weekly[i - 1]
    const rise = !prev ? 0 : !inWindow(prev.at) ? p.percent : Math.max(0, p.percent - prev.percent)
    rises.set(day, (rises.get(day) ?? 0) + rise)
  }
  const days = rec.days.filter((d) => !counted(d.day))
  for (const [day, rise] of rises) if (rise > 0) days.push({ day, rise })
  days.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  const out: AccountHistoryRecord = { days, weekly }
  if (rec.repairedFor !== undefined) out.repairedFor = rec.repairedFor
  const last = rec.last
  const lastGone = !!last && inWindow(last.at) && (last.percent > trusted.percent || (last.resetsAt !== null && Math.abs(last.resetsAt - trusted.resetsAt) > SAME_RESET_MS))
  if (last && !lastGone) out.last = last
  else if (last) {
    let own: AccountUsagePoint | undefined
    for (const p of weekly) if (inWindow(p.at)) own = p
    if (own) out.last = { at: own.at, percent: own.percent, resetsAt: trusted.resetsAt }
  }
  return trimRecord(out, now)
}

/** The key an account's history is kept under. */
export function historyKey(ref: AccountRef): string {
  return `${ref.source}:${ref.id}`
}

const KEY_RE = /^(profile|registry):([a-z0-9][a-z0-9-]{0,127})$/
/** The longest build name a marker keeps. */
const BUILD_MAX = 64

/** A build name as a marker keeps it, or undefined. */
function buildOf(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 && v.length <= BUILD_MAX ? v : undefined
}

function numberIn(v: unknown, lo: number, hi: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
}

/** One kept reading, or null. */
function readingOf(v: unknown, now: number): WeeklyReading | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (!numberIn(o.at, 0, now + FUTURE_SLACK_MS) || !numberIn(o.percent, 0, 100)) return null
  const resetsAt = numberIn(o.resetsAt, 0, Number.MAX_SAFE_INTEGER) ? o.resetsAt : null
  return { at: o.at, percent: o.percent, resetsAt }
}

/**
 * Validate a parsed usage-history.json into records, entry by entry: an
 * account under a key this does not read, a day that is not a calendar day,
 * a reading with no time or a figure outside 0 to 100, is dropped; one bad
 * entry never costs another. Trimmed as of `now`; an account left with
 * nothing is not kept.
 */
export function parseHistory(raw: unknown, now: number): Map<string, AccountHistoryRecord> {
  const out = new Map<string, AccountHistoryRecord>()
  const accounts = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { accounts?: unknown }).accounts : undefined
  if (!accounts || typeof accounts !== 'object' || Array.isArray(accounts)) return out
  for (const [key, value] of Object.entries(accounts as Record<string, unknown>)) {
    if (out.size >= HISTORY_ACCOUNTS_MAX) break
    if (!KEY_RE.test(key) || !value || typeof value !== 'object') continue
    const v = value as Record<string, unknown>
    const days: AccountUsageDay[] = []
    for (const d of Array.isArray(v.days) ? v.days : []) {
      const o = d as Record<string, unknown> | null
      if (!o || !isCalendarDay(o.day) || !numberIn(o.rise, 0, 100_000) || days.some((x) => x.day === o.day)) continue
      days.push({ day: o.day, rise: o.rise })
    }
    days.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    const weekly: AccountUsagePoint[] = []
    for (const p of Array.isArray(v.weekly) ? v.weekly : []) {
      const o = p as Record<string, unknown> | null
      if (!o || !numberIn(o.at, 0, now + FUTURE_SLACK_MS) || !numberIn(o.percent, 0, 100)) continue
      weekly.push({ at: o.at, percent: o.percent, ...(o.reset === true ? { reset: true as const } : {}) })
    }
    weekly.sort((a, b) => a.at - b.at)
    const last = readingOf(v.last, now)
    const repairedFor = buildOf(v.repairedFor)
    const rec = trimRecord({ days, weekly, ...(last ? { last } : {}), ...(repairedFor ? { repairedFor } : {}) }, now)
    if (rec.days.length || rec.weekly.length || rec.last) out.set(key, rec)
  }
  return out
}

/** The records as the channel answers them: each account with any history,
 *  trimmed as of `now`. Figures only. */
export function historyAnswer(records: ReadonlyMap<string, AccountHistoryRecord>, now: number): AccountUsageHistory[] {
  const out: AccountUsageHistory[] = []
  for (const [key, rec] of records) {
    const m = KEY_RE.exec(key)
    if (!m) continue
    const t = trimRecord(rec, now)
    if (!t.days.length && !t.weekly.length) continue
    out.push({ source: m[1] as AccountSource, id: m[2], days: t.days.map((d) => ({ ...d })), weekly: t.weekly.map((p) => ({ ...p })) })
  }
  return out
}

/** usage-history.json, and the accounts' records it holds. */
export class UsageHistoryStore {
  private records = new Map<string, AccountHistoryRecord>()
  /** The build whose start dropped the histories of removed accounts
   *  (pruneOrphans): kept beside the accounts. */
  private prunedFor: string | undefined
  private loaded = false
  /** The last read was a failure (not an absence): nothing is written until
   *  a read succeeds, so a file that is there is never written over by a
   *  store that did not see it. */
  private readFailed = false

  /** `saver`: the file thread's save (FRZ40, 2.1.3-beta.40; the app's own store passes it, and a store
   *  made without one writes on this thread as it always did). */
  constructor(
    private readonly file: () => string,
    private readonly now: () => number = Date.now,
    private readonly log: (m: string) => void = () => {},
    private readonly saver: Pick<OffThreadSaver, 'save' | 'answer'> | null = null,
  ) {}

  /** Read the file into the store (once, or again after a failed read). */
  private load(): void {
    if (this.loaded && !this.readFailed) return
    let text: string
    try {
      // A save still waiting for the file thread is the newest text there is.
      const waiting = this.saver?.answer(this.file()) ?? null
      text = waiting ?? fs.readFileSync(this.file(), 'utf8')
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT') { this.loaded = true; this.readFailed = false; return }
      if (!this.readFailed) this.log(`[usage-history] ${USAGE_HISTORY_FILE} could not be read (${code ?? 'error'}); it is not written until it can be`)
      this.loaded = true
      this.readFailed = true
      return
    }
    let parsed: unknown = null
    try { parsed = JSON.parse(text) } catch { this.log(`[usage-history] ${USAGE_HISTORY_FILE} did not parse; the history starts again`) }
    const fromDisk = parseHistory(parsed, this.now())
    // What this run counted before the read stays: it is newer.
    for (const [k, rec] of fromDisk) if (!this.records.has(k)) this.records.set(k, rec)
    if (this.prunedFor === undefined && parsed && typeof parsed === 'object') this.prunedFor = buildOf((parsed as { orphansPrunedFor?: unknown }).orphansPrunedFor)
    this.loaded = true
    this.readFailed = false
  }

  private save(): void {
    if (this.readFailed) { this.load(); if (this.readFailed) return }
    const accounts: Record<string, AccountHistoryRecord> = {}
    for (const [k, rec] of this.records) accounts[k] = rec
    const writeHere = (file: string, text: string): boolean => {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        atomicWriteFileSync(file, text)
        return true
      } catch (err) {
        this.log(`[usage-history] ${USAGE_HISTORY_FILE} was not written: ${err instanceof Error ? err.message : String(err)}`)
        return false
      }
    }
    try {
      const file = this.file()
      const text = JSON.stringify({ version: 1, ...(this.prunedFor !== undefined ? { orphansPrunedFor: this.prunedFor } : {}), accounts })
      if (this.saver) this.saver.save({ file, text, mode: 0o600, now: (t) => writeHere(file, t) })
      else writeHere(file, text)
    } catch (err) {
      this.log(`[usage-history] ${USAGE_HISTORY_FILE} was not written: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** Count each account's newest reading; written once when any changed.
   *  Never throws. Answers whether anything changed. */
  note(readings: ReadonlyArray<{ ref: AccountRef; reading: WeeklyReading }>): boolean {
    try {
      this.load()
      const now = this.now()
      let changed = false
      for (const { ref, reading } of readings) {
        const key = historyKey(ref)
        if (!KEY_RE.test(key)) continue
        const before = this.records.get(key)
        const after = addReading(before, reading, now)
        // Not counted: the same record, or (a first reading refused) nothing.
        if (after === before || !after.last) continue
        this.records.delete(key)
        this.records.set(key, after)
        changed = true
      }
      // The accounts read longest ago go first past the bound.
      while (this.records.size > HISTORY_ACCOUNTS_MAX) {
        const oldest = this.records.keys().next().value as string
        this.records.delete(oldest)
      }
      if (changed) this.save()
      return changed
    } catch (err) {
      this.log(`[usage-history] a reading was not counted: ${err instanceof Error ? err.message : String(err)}`)
      return false
    }
  }

  /**
   * The start's repair (owner, 12 Dec 2026), once per build: the histories
   * of app profiles not on `listed` (the accounts list as it read in full)
   * go, by usage-repair.ts orphansOf. A registry account's history is left
   * alone. The build is kept in the file, so the next start of the same
   * build does nothing. Answers how many went, or null when nothing was done
   * (done already for this build, the file could not be read, or `listed`
   * names no account). Never throws.
   */
  pruneOrphans(listed: readonly string[], build: string): number | null {
    try {
      if (!buildOf(build)) return null
      this.load()
      if (this.readFailed || this.prunedFor === build) return null
      const profiles: string[] = []
      for (const key of this.records.keys()) {
        const m = KEY_RE.exec(key)
        if (m && m[1] === 'profile') profiles.push(m[2])
      }
      // The one rule (usage-repair.ts): nothing goes on an empty list.
      const orphans = orphansOf(profiles, listed)
      if (orphans === null) return null
      for (const id of orphans) this.records.delete(historyKey({ source: 'profile', id }))
      const gone = orphans.length
      this.prunedFor = build
      this.save()
      return gone
    } catch (err) {
      this.log(`[usage-history] the removed accounts' histories were not dropped: ${err instanceof Error ? err.message : String(err)}`)
      return null
    }
  }

  /** Whether this build's start repair is done (pruneOrphans). */
  orphansPrunedFor(build: string): boolean {
    try { this.load(); return this.prunedFor === build } catch { return false }
  }

  /** An account that was removed: its history goes. Never throws. Answers
   *  whether it had one. */
  forget(ref: AccountRef): boolean {
    try {
      this.load()
      if (!this.records.delete(historyKey(ref))) return false
      this.save()
      return true
    } catch { return false }
  }

  /** A whole reading of the account (`trusted`, its own weekly window): its
   *  history repaired once per build (repairWeeklyHistory), before the
   *  reading is counted. Answers whether it was. Never throws. */
  repairWith(ref: AccountRef, trusted: WeeklyReading, build: string): boolean {
    try {
      if (!buildOf(build)) return false
      this.load()
      const key = historyKey(ref)
      const rec = this.records.get(key)
      if (!rec || rec.repairedFor === build) return false
      const fixed = repairWeeklyHistory(rec, trusted, this.now())
      this.records.set(key, { ...fixed, repairedFor: build })
      this.save()
      return true
    } catch (err) {
      this.log(`[usage-history] a history was not repaired: ${err instanceof Error ? err.message : String(err)}`)
      return false
    }
  }

  /** Every account's history, as the channel answers it. Never throws. */
  answer(): AccountUsageHistory[] {
    try {
      this.load()
      return historyAnswer(this.records, this.now())
    } catch {
      return []
    }
  }
}

let store: UsageHistoryStore | null = null

/** The app's one store, in the CONFIG folder (followed when it moves). */
export function usageHistory(): UsageHistoryStore {
  store ??= new UsageHistoryStore(() => path.join(getConfigDir(), USAGE_HISTORY_FILE), Date.now, () => {}, configSaves)
  return store
}

/** An app profile's readings (usage-snapshots.ts saveSnapshots): each
 *  profile's newest, by its weekly window. Never throws. */
export function noteProfileReadings(snapshots: ReadonlyMap<string, { buckets: UsageBucket[]; fetchedAt: number }>): void {
  try {
    const readings: Array<{ ref: AccountRef; reading: WeeklyReading }> = []
    for (const [id, snap] of snapshots) {
      const reading = weeklyReadingOf(snap.buckets, snap.fetchedAt)
      if (reading) readings.push({ ref: { source: 'profile', id }, reading })
    }
    if (readings.length) usageHistory().note(readings)
  } catch { /* a history that is not counted never stops a snapshot */ }
}

/** A registry account's reading, as the provider registry shows it
 *  (provider-accounts.ts). Never throws. */
export function noteRegistryReading(accountId: string, buckets: readonly UsageBucket[], readingAt: number | undefined): void {
  try {
    if (typeof readingAt !== 'number') return
    const reading = weeklyReadingOf(buckets, readingAt)
    if (reading) usageHistory().note([{ ref: { source: 'registry', id: accountId }, reading }])
  } catch { /* as above */ }
}

/** Test seam: a store of the test's own, or none (the default again). */
export function _setUsageHistoryForTest(s: UsageHistoryStore | null): void {
  store = s
}
