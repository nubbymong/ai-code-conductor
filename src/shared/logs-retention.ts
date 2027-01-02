/**
 * logs-retention.ts — the rules of the Settings Logs group: Keep for and Size, shared by the log worker (which
 * deletes), the main process (which tells the worker the saved age), the export (Export first) and the
 * Settings group (which names the three ages and shows the counts); and which assistants are turned off, shared
 * by a launch, a running session and the pane that shows its conversation. One place, so the dialog's count, Export
 * first and the delete all name the same conversations. No default export; no Node and no Electron imports.
 */
import { formatPictureBytes } from './pictures'

/** A size in bytes, short (`3.4 KB`, `1.2 GB`): the Size of the index, as the Settings line for pictures says one. */
export const formatLogBytes: (bytes: number) => string = formatPictureBytes

/**
 * Whether Settings turned an assistant's indexing off (its Index row of the Logs group). The list is read from a
 * saved file, so anything that is not a list of text names nothing. The one rule a launch (shouldRegisterRun), a
 * session already running (pty-manager applyLoggingSwitches) and a tab's Conversation pane share.
 */
export function providerIndexingOff(settings: { loggingOffProviders?: unknown }, provider: string | undefined): boolean {
  const off = settings.loggingOffProviders
  return provider !== undefined && Array.isArray(off) && off.some((id) => id === provider)
}

/** The ages Keep for offers, longest first (Forever is no age: null). */
export const KEEP_DAYS = [365, 90, 30] as const
export type KeepDays = (typeof KEEP_DAYS)[number]

export const DAY_MS = 86_400_000

/** Whether a value is one of the three ages (a saved or sent value is untrusted: anything else is no choice). */
export function isKeepDays(value: unknown): value is KeepDays {
  return typeof value === 'number' && (KEEP_DAYS as readonly number[]).includes(value)
}

/** A conversation is older than `days` at `now` when its last time is before this. */
export function keepCutoff(days: KeepDays | number, now: number): number {
  return now - days * DAY_MS
}

/**
 * The age saved in the settings (loggingKeepDays), read as Forever (null) unless it is one of the three:
 * a value this build does not know never deletes anything. A missing key is Forever too, as it is for
 * a user who upgrades from a build before the choice.
 */
export function savedKeepDays(settings: { loggingKeepDays?: unknown }): KeepDays | null {
  const v = settings.loggingKeepDays
  return isKeepDays(v) ? v : null
}

/**
 * The clock as the index knows it, kept in its own meta row: the last time it was open (`seen`), and since when
 * Keep for waits (`heldAt`): after a clock that had `jumped`, or after the first start that had no time to compare
 * with. A delete cannot be taken back, so it never goes by a clock that has just jumped.
 */
export interface IndexClock { seen: number; heldAt: number | null; jumped: boolean }

/** More than this after the index was last open is a jump: a wrong clock, or a user who was away. */
export const CLOCK_JUMP_MS = 7 * DAY_MS
/** So is more than this before it: a clock put right by a few minutes is none. */
export const CLOCK_BACK_MS = 10 * 60_000
/** How long Keep for waits then. */
export const CLOCK_WAIT_MS = DAY_MS
/** While it waits, a start is believed up to this after the last one, so a user who opens the app every few weeks is not away each time. */
export const CLOCK_AWAY_MS = 60 * DAY_MS

/**
 * The clock at `now`, with the index open: a jump begins a wait, and a wait ends at a later start at least CLOCK_WAIT_MS on
 * whose own gap is believed (CLOCK_AWAY_MS); one whose gap is not begins it again. `ranMs`: how long this process has had the
 * index open since the time that is stored, by a clock that never jumps.
 */
export function nextIndexClock(was: IndexClock | null, now: number, ranMs = 0): IndexClock {
  if (was === null) return { seen: now, heldAt: now, jumped: false }
  const away = now - was.seen - ranMs
  if (was.seen - now > CLOCK_BACK_MS || away > (was.heldAt === null ? CLOCK_JUMP_MS : CLOCK_AWAY_MS)) return { seen: now, heldAt: now, jumped: true }
  // only a start ends it: ended while the app stays open, a start weeks later would find a jump and wait again, every time
  if (was.heldAt !== null && (ranMs > 0 || now - was.heldAt < CLOCK_WAIT_MS)) return { ...was, seen: now }
  return { seen: now, heldAt: null, jumped: false }
}

/** Whether Keep for may delete: a start not while it waits; an age the user just `chose`, its question answered, not for CLOCK_WAIT_MS after a jump. */
export function keepMayDelete(clock: IndexClock, chosen: boolean): boolean {
  return clock.heldAt === null || (chosen && (!clock.jumped || clock.seen - clock.heldAt >= CLOCK_WAIT_MS))
}

/** The clock as the index stored it; null for none, or one that does not read. */
export function readIndexClock(stored: string | undefined): IndexClock | null {
  try {
    const v = JSON.parse(stored ?? 'null') as Partial<IndexClock> | null
    if (typeof v?.seen !== 'number') return null
    return { seen: v.seen, heldAt: typeof v.heldAt === 'number' ? v.heldAt : null, jumped: v.jumped === true }
  } catch {
    return null
  }
}

/** What Size reads: the index file's size, the conversations the Logs page lists, and how many of them
 *  (never a live one) are older than each age. `ready` says the counts are real: while the one-time conversation
 *  build is not done the index cannot count them, answers 0 for each, and ready is false. A 0 with ready false is
 *  not a count, so nothing may be saved or deleted on it. `closed` (LOGSDEL40) says the app was started with Logging off: no log
 *  service runs, so `bytes` is the size of the index files read by main alone, there is no count (ready is false), and Reclaim space
 *  cannot run (it needs the index open). Delete all still works: main deletes those files. */
export interface LogsStorage {
  bytes: number
  conversations: number
  ready: boolean
  older: Record<KeepDays, number>
  closed?: true
}

/** What Reclaim space answers: the file's size before and after, or that the drive has no room for it
 *  (and how much it needs, in bytes). */
export type LogsReclaim = { before: number; after: number } | { noRoom: true; need: number }
