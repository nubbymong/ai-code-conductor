/**
 * 2.1.3-beta.34 (freeze tracking, item 5): "Froze N s", on betas.
 *
 * Main lists today's freezes in the diagnostics snapshot on betas only
 * (DiagnosticsSnapshot.freezes; a stable build sends none, so nothing here
 * ever shows there). A new one of FREEZE_TOAST_MIN_MS or more is said once
 * in the active tab's own toast (the tab toast, as every tab notice is): a
 * state and one action, Copy report, which puts the freeze's report on the
 * clipboard. untilSeen: a tab hidden behind a page keeps it until it is
 * looked at. With no tab open nothing is said; the Services panel lists it.
 * A freeze that ended FRESH_MS or more before the snapshot (one read back
 * from earlier today) is not said.
 */
import type { DiagnosticsSnapshot, FreezeEntry } from '../../shared/service-health'
import type { TabNoticeInput } from '../stores/pasteHintStore'

export const FREEZE_TOAST_MIN_MS = 5_000
export const FREEZE_TOAST_ORIGIN = 'freeze'
/** How long it stays once seen. */
export const FREEZE_TOAST_MS = 12_000
/** A freeze older than this when first seen is not said. */
export const FRESH_MS = 10 * 60_000

export const FREEZE_WORDS = Object.freeze({ copy: 'Copy report' })

/** The toast's words: "Froze 8 s". */
export function frozeText(ms: number): string {
  return `Froze ${Math.max(1, Math.round(ms / 1000))} s`
}

/** The freezes already said (by when each began, and its kind). */
const told = new Set<string>()
const keyOf = (f: FreezeEntry) => `${f.kind}|${f.at}`

export interface FreezeToastDeps {
  activeSessionId: () => string | null
  notify: (sessionId: string, notice: TabNoticeInput) => void
  copy: (text: string) => void
}

/** Say each new freeze of 5 s or more in the snapshot; returns how many it said. */
export function sayNewFreezes(snap: DiagnosticsSnapshot | null | undefined, deps: FreezeToastDeps): number {
  const list = snap?.freezes
  if (!snap || !Array.isArray(list)) return 0
  let said = 0
  for (const f of list) {
    const key = keyOf(f)
    if (told.has(key)) continue
    told.add(key)
    if (f.ms < FREEZE_TOAST_MIN_MS) continue
    if (snap.capturedAt - (f.at + f.ms) >= FRESH_MS) continue
    const sessionId = deps.activeSessionId()
    if (!sessionId) continue
    const report = f.report
    deps.notify(sessionId, {
      text: frozeText(f.ms),
      tone: 'info',
      ms: FREEZE_TOAST_MS,
      origin: FREEZE_TOAST_ORIGIN,
      untilSeen: true,
      action: { label: FREEZE_WORDS.copy, run: () => deps.copy(report) },
    })
    said++
  }
  // Only today's are listed: keep the told set no larger than the list.
  if (told.size > 200) {
    const now = new Set(list.map(keyOf))
    for (const k of told) if (!now.has(k)) told.delete(k)
  }
  return said
}

/** Test-only: forget what was said. */
export function _resetFreezeToastForTest(): void {
  told.clear()
}
