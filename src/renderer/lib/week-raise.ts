/**
 * 2.1.3-beta.40 (FRZ40 PR 4): a cause that keeps coming back reaches the title bar.
 *
 * Main's snapshot (betas only) carries `raise`: the causes in `week` that
 * repeat (a freeze cause seen 3 times or 60 s in the week) or a background
 * process over 5 % of a core for six hours. The Services part of the title bar
 * (ConductorHealthPill) says Slow, in amber, for one it has not shown, and a
 * press opens Services in Advanced at This week. It is said once per cause
 * until Services is opened; never a toast. What was shown is kept here, for the
 * run, in the renderer: no channel and no setting.
 */
import type { DiagnosticsSnapshot } from '../../shared/service-health'

/** The word the part says, and its hover in the overlay's own words. */
export const SLOW_WORD = 'Slow'
export const SLOW_TIP = 'Services: slow'

/** The raised causes the part has not shown, in the order main sent them. */
export function unseenRaise(snap: DiagnosticsSnapshot | null | undefined, seen: ReadonlySet<string>): string[] {
  const raise = snap?.raise
  return Array.isArray(raise) ? raise.filter((c) => typeof c === 'string' && !seen.has(c)) : []
}

let weekFocus = false

/** The press that opens Services from a raise asks for it to open at This week. */
export function requestWeekFocus(): void {
  weekFocus = true
}

/** The overlay, as it opens: whether it was asked to open at This week (once). */
export function takeWeekFocus(): boolean {
  const asked = weekFocus
  weekFocus = false
  return asked
}
