// The windows a session shows, with the time each was read (PARI42 PR 2). The
// strip and the footer draw each through WindowMeter (windowShown decides).
import { windowShown, withWindowTime, type LimitWindow } from '../../shared/usage-labels'

type MeterWindow = LimitWindow

/** How often a strip or footer that shows a limit with a time draws again, so
 *  the age on it moves: once a minute (hooks/useRenderEvery.ts). */
export const LIMIT_AGE_TICK_MS = 60_000

/** What a session knows of when its own 5-hour and weekly figures were read
 *  (sessionStore Session): the status that carried them. */
export interface SessionWindowTime {
  usageReadAt?: number
  usageTimeUnknown?: boolean
}

/** A window with the time its session's own figures were read where it has
 *  none of its own (nor a mark that its time is not known), by the one rule
 *  (usage-labels.ts withWindowTime): the session's own two figures, and a
 *  window stored with no time. The windows the subscription stores carry
 *  theirs. The same object when it has its own time, so a bar that did not
 *  change skips its render. */
export function timedWindow<T extends MeterWindow>(w: T, s: SessionWindowTime | null | undefined): T {
  if (!s) return w
  return withWindowTime(w, s.usageTimeUnknown === true ? undefined : s.usageReadAt)
}

/** The 5-hour or weekly window of a session's own fields (the strip's
 *  own-figures branch), timed as the session's status was; null when the
 *  session has no such window. */
export function ownWindow(s: (SessionWindowTime & { rateLimitCurrent?: number; rateLimitCurrentResets?: string; rateLimitWeekly?: number; rateLimitWeeklyResets?: string }) | null | undefined, which: 'current' | 'weekly'): MeterWindow | null {
  if (!s) return null
  const percent = which === 'current' ? s.rateLimitCurrent : s.rateLimitWeekly
  if (typeof percent !== 'number') return null
  const resetsAt = (which === 'current' ? s.rateLimitCurrentResets : s.rateLimitWeeklyResets) ?? ''
  return timedWindow({ percent, resetsAt }, s)
}

/** The extra usage of a session as a window of its own time (the figure is not
 *  one: windowShown reads its time alone), so its age is told by the rule a
 *  window's is and its age keeps the redraw going; null with no extra usage on
 *  or no time of its reading (PARI42 PR 2). */
export function extraWindow(s: { rateLimitExtra?: { enabled?: boolean }; rateLimitExtraAt?: number } | null | undefined): MeterWindow | null {
  if (!s || s.rateLimitExtra?.enabled !== true || typeof s.rateLimitExtraAt !== 'number') return null
  return { percent: 0, resetsAt: '', readingAt: s.rateLimitExtraAt }
}

/** How old a session's extra usage is, as the strip says it ("3h old"); undefined when it is read lately or its time is not known. */
export function extraAge(s: Parameters<typeof extraWindow>[0], now: number): string | undefined {
  const shown = windowShown(extraWindow(s), now)
  return shown.kind === 'aged' ? shown.age : undefined
}

/** The tick a strip or footer needs for the windows it shows at `now`: once a
 *  minute while any of them has a time that moves (a figure with its age, or
 *  one still read recently), else none: a window past its reset, one whose
 *  time is not known and the waiting look need no clock (a reset has its own
 *  timer, hooks/useRenderAtNextReset.ts). */
export function limitAgeTick(windows: ReadonlyArray<LimitWindow>, now: number): number | null {
  for (const w of windows) {
    const kind = windowShown(w, now).kind
    if (kind === 'current' || kind === 'aged') return LIMIT_AGE_TICK_MS
  }
  return null
}
