/**
 * 2.1.3-beta.40 (FRZ40 PR 4): a cause that keeps coming back reaches the title bar.
 *
 * Main's snapshot (betas only) carries `raise`: the causes in `week` that
 * repeat (a freeze cause seen 3 times or 60 s in the week) or a background
 * process over 5 % of a core for six hours. The Services part of the title bar
 * (ConductorHealthPill) says Slow, in amber, for one it has not shown, and a
 * press opens Services in Advanced at This week. It is said once per cause
 * until its row of This week has been drawn (2.1.3-beta.42, #827: Services open
 * in Advanced, the rows on show; opening it in Simple, where This week is not
 * drawn, shows nothing); never a toast. What was shown is kept in the
 * settings (servicesWeekSeen, through the same updateSettings the view switch
 * uses: no channel), because the week is read from the files at every start and
 * a cause that was seen would else be said again after every restart. A cause
 * that leaves the raise is dropped from the list, so a real return is said again.
 */
import type { DiagnosticsSnapshot } from '../../shared/service-health'

/** The word the part says, and its hover in the overlay's own words. */
export const SLOW_WORD = 'Slow'
export const SLOW_TIP = 'Services: slow'

/** How many causes are kept as seen, and how long a cause may be (as main's rows are). */
export const SEEN_MAX = 32
const SEEN_TEXT_MAX = 100

/** The saved list as it may be trusted: text only, each once, within the bounds. */
export function seenOf(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const c of v) {
    if (typeof c !== 'string' || c === '' || c.length > SEEN_TEXT_MAX || out.includes(c)) continue
    out.push(c)
    if (out.length >= SEEN_MAX) break
  }
  return out
}

/** The list to keep after this snapshot, or null when it stays as it is. Once main has read the whole
 *  week, a saved cause that is no longer raised is dropped (a return is said again; after an update this
 *  is what clears a cause the new build no longer raises, with no migration); a raised cause whose row of
 *  This week is among `drawn` (the causes of the rows the open panel draws, in Advanced) is seen. The
 *  oldest go when the bound is passed. */
export function nextSeen(saved: readonly string[], snap: DiagnosticsSnapshot | null | undefined, drawn: readonly string[]): string[] | null {
  if (!snap) return null
  const raise = Array.isArray(snap.raise) ? snap.raise.filter((c): c is string => typeof c === 'string') : []
  let next = snap.weekRead === true ? saved.filter((c) => raise.includes(c)) : [...saved]
  for (const c of raise) if (drawn.includes(c) && !next.includes(c) && c !== '' && c.length <= SEEN_TEXT_MAX) next.push(c)
  if (next.length > SEEN_MAX) next = next.slice(next.length - SEEN_MAX)
  return next.length === saved.length && next.every((c, i) => c === saved[i]) ? null : next
}

/** The raised causes the part has not shown, in the order main sent them. */
export function unseenRaise(snap: DiagnosticsSnapshot | null | undefined, seen: ReadonlySet<string>): string[] {
  const raise = snap?.raise
  return Array.isArray(raise) ? raise.filter((c) => typeof c === 'string' && !seen.has(c)) : []
}

/** Whether every cause the part would say Slow for is on show right now (its row is among the rows This week draws):
 *  then the part does not say it, as it did not while Services was open, and it is about to be marked seen. False
 *  with Services open in Simple, or with this cause's row not drawn: the part goes on saying Slow. */
export function raiseOnShow(unseen: readonly string[], drawn: readonly string[]): boolean {
  return unseen.length > 0 && unseen.every((c) => drawn.includes(c))
}

let weekFocus = false
let freezesFocus = false

/** The press that opens Services from a raise asks for it to open at This week. */
export function requestWeekFocus(): void {
  weekFocus = true
  freezesFocus = false
}

/** The overlay, as it opens: whether it was asked to open at This week (once). */
export function takeWeekFocus(): boolean {
  const asked = weekFocus
  weekFocus = false
  return asked
}

/** The press that opens Services from a slow freeze (lib/services-slow.ts) asks for it to open at
 *  Freezes today; the one ask at a time. */
export function requestFreezesFocus(): void {
  freezesFocus = true
  weekFocus = false
}

/** The overlay, as it opens: whether it was asked to open at Freezes today (once). */
export function takeFreezesFocus(): boolean {
  const asked = freezesFocus
  freezesFocus = false
  return asked
}
