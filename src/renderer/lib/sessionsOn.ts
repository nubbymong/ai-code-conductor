import { useRef } from 'react'
import type { Session } from '../stores/sessionStore'
import { useSessionStore } from '../stores/sessionStore'
import { sameStatusValue } from './sameValue'

/**
 * 2.1.3-beta.40 (lane STAT40, PR 3): reading the session list through the fields a reader shows.
 *
 * A status line (the telemetry a working session ticks one to three times a second) replaces the session store's array. A
 * reader that takes the whole list is told on every line, and the title bar's fold was one: its machine parts (twice) and
 * its helper cards re-ran, and the bar rendered, for lines that changed nothing it shows. The shell avoids the same cost with
 * its structural fields (sessionStore.ts structuralSessionsEqual); the title bar reads fewer, so it names its own.
 *
 * `sessionsEqualOn(fields)` is the equality to hand `useSessionsKept` (below): two lists are alike when they hold the same
 * sessions in the same order and none of the named fields differs on any of them, by value (a status line delivers its
 * objects freshly, so an sshConfig of the same value is the same). A reader then keeps the list it has until one of its
 * fields changes, and a line that changes none renders nothing. `useSessionsKept` is the one way the window reads the list
 * by such a rule; it is not zustand's `useStoreWithEqualityFn`, which needs the store's subscribe and getState, and tests
 * replace the store with a plain function.
 */
export function sessionsEqualOn(fields: readonly string[]): (a: readonly Session[], b: readonly Session[]) => boolean {
  return (a, b) => {
    if (a === b) return true
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      const sa = a[i] as unknown as Record<string, unknown>
      const sb = b[i] as unknown as Record<string, unknown>
      if (sa === sb) continue
      for (const f of fields) if (!sameStatusValue(sa[f], sb[f])) return false
    }
    return true
  }
}

/** What the title bar's machine parts read of a session (lib/linkRetry.ts machinePartsOf, sessionOrder.ts sidebarSessionOrder):
 *  who it is, its name, the machine it runs on, whether its terminal has ended, and the list it is in. A reader of the parts
 *  must name every field those two read: a field missing here is a change the bar does not draw. */
export const MACHINE_PART_SESSION_FIELDS = ['id', 'label', 'customName', 'remoteDid', 'sshConfig', 'ptyExited', 'neverStarted', 'configId', 'kind'] as const

/** What the helper cards read of a session (servicesModel.ts): endedTabsByMachine, the tabs of a machine whose process has
 *  ended; and machineAway by isTabOn, whether the app still has a tab there. */
export const ENDED_TAB_SESSION_FIELDS = ['id', 'sessionType', 'remoteDid', 'sshConfig', 'ptyExited', 'neverStarted'] as const

/**
 * 2.1.3-beta.43: the figures of the moment a status line brings: the context reading, the tokens, the cost, the time, the lines,
 * the allowance windows with their times and the account's credits. A session's own bar shows them and reads its record whole;
 * its card shows the context share and the footer its meters, each reading the fields it shows. A part that reads the records
 * without them (useSessionsBesidesFigures, useSessionBesidesFigures) is not drawn by a tick that changes only figures
 * (status-tick-render-count.test.tsx counts such parts). A field not named here is compared, so a new field reaches every reader
 * until it is named a figure. A reader that takes a record this way must not show or decide anything from a figure: what it
 * holds of one is as old as the last change of anything else.
 */
export const FIGURE_SESSION_FIELDS = [
  'contextPercent', 'contextWindowSize', 'inputTokens', 'autoCompactLevel', 'autoCompactBounds',
  'costUsd', 'totalDurationMs', 'linesAdded', 'linesRemoved',
  'rateLimitCurrent', 'rateLimitCurrentResets', 'rateLimitWeekly', 'rateLimitWeeklyResets', 'rateLimitExtra', 'rateLimitExtraAt',
  'usageBuckets', 'usageReadAt', 'usageTimeUnknown', 'allowanceCredits',
] as const satisfies readonly (keyof Session)[]

const FIGURES: ReadonlySet<string> = new Set(FIGURE_SESSION_FIELDS)

/** Two records alike in everything but their figures, by value (sameStatusValue). */
export function sameBesidesFigures(a: Session | undefined, b: Session | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  const ra = a as unknown as Record<string, unknown>
  const rb = b as unknown as Record<string, unknown>
  for (const k of Object.keys(ra)) if (!FIGURES.has(k) && !sameStatusValue(ra[k], rb[k])) return false
  for (const k of Object.keys(rb)) if (!FIGURES.has(k) && !(k in ra) && rb[k] !== undefined) return false
  return true
}

/** Two lists of the same sessions in the same order, each alike besides its figures. */
export function sameListBesidesFigures(a: readonly Session[], b: readonly Session[]): boolean {
  return a === b || (a.length === b.length && a.every((s, i) => sameBesidesFigures(s, b[i])))
}

/** What `pick` reads, kept as it was for as long as the next reading is the same (as zustand's useShallow keeps it). */
function useKept<T>(pick: (sessions: Session[]) => T, same: (a: T, b: T) => boolean): T {
  const held = useRef<{ value: T } | null>(null)
  return useSessionStore((s) => {
    const next = pick(s.sessions)
    if (held.current && same(held.current.value, next)) return held.current.value
    held.current = { value: next }
    return next
  })
}

const wholeList = (sessions: Session[]): Session[] => sessions

/** The session list, kept as it was while `same` calls the next one the same (sessionsEqualOn(fields), or the figures rule). */
export function useSessionsKept(same: (a: readonly Session[], b: readonly Session[]) => boolean): Session[] {
  return useKept(wholeList, same)
}

/** The session list for a part that shows no figure: it is not told of a tick that changes only figures. */
export function useSessionsBesidesFigures(): Session[] {
  return useKept(wholeList, sameListBesidesFigures)
}

/** One record, the same way. */
export function useSessionBesidesFigures(pick: (sessions: Session[]) => Session | undefined): Session | undefined {
  return useKept(pick, sameBesidesFigures)
}
