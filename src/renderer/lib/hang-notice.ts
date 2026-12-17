/**
 * 2.1.3-beta.37 (crash recovery phase 1): the last run's hang, said once.
 *
 * When the app was ended while it did not answer, main reads the heartbeat
 * the freeze watchdog left and puts the hang in the diagnostics snapshot
 * (DiagnosticsSnapshot.hang), on every build. It is said once, in the tab on
 * show: main's own words, a
 * state ("Not responding 9 min from 01:54. F: did not answer."), and one
 * action, Copy report. With no tab on show it waits for the first one (the
 * effect runs again when the active tab changes). untilSeen: a tab hidden
 * behind a page keeps it until it is looked at.
 */
import type { DiagnosticsSnapshot } from '../../shared/service-health'
import type { TabNoticeInput } from '../stores/pasteHintStore'

/** The words of the one action the notice has. */
export const FREEZE_WORDS = Object.freeze({ copy: 'Copy report' })

export interface FreezeToastDeps {
  activeSessionId: () => string | null
  notify: (sessionId: string, notice: TabNoticeInput) => void
  copy: (text: string) => void
}

export const HANG_TOAST_ORIGIN = 'hang'
/** How long it stays once seen. */
export const HANG_TOAST_MS = 15_000

/** The hangs already said (by when each began). */
const told = new Set<number>()

/** Say the snapshot's hang once, in the tab on show; true when it said it now. */
export function sayLastHang(snap: DiagnosticsSnapshot | null | undefined, deps: FreezeToastDeps): boolean {
  const h = snap?.hang
  if (!h || typeof h.text !== 'string' || typeof h.fromMs !== 'number') return false
  if (told.has(h.fromMs)) return false
  const sessionId = deps.activeSessionId()
  if (!sessionId) return false
  told.add(h.fromMs)
  const report = typeof h.report === 'string' ? h.report : h.text
  deps.notify(sessionId, {
    text: h.text,
    tone: 'info',
    ms: HANG_TOAST_MS,
    origin: HANG_TOAST_ORIGIN,
    untilSeen: true,
    action: { label: FREEZE_WORDS.copy, run: () => deps.copy(report) },
  })
  return true
}

/** Test-only: forget what was said. */
export function _resetHangNoticeForTest(): void {
  told.clear()
}
