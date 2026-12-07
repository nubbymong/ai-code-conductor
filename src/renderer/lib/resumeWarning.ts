import { useSessionStore } from '../stores/sessionStore'
import { resumeWarningText } from '../../shared/canvas-decision-notice'
import type { CanvasLibraryRow } from '../../shared/canvas'

/**
 * 2.1.3-beta.31 (planning #536 fix 3; plan section 3.4, fix round 1, review
 * MAJOR 4): Resume's warning, read at click time for a surface that does not
 * hold the project's Library rows itself (the Agent Canvas button's queue
 * popover). The front page reads the same two facts from the rows it already
 * shows (CanvasEmptyState): this tab's own canvas in flight (owned here, not
 * completed, not archived, something owed: the front page's in-flight card),
 * and how many of this tab's decisions have not reached its agent.
 *
 * Null when nothing is in flight here. An unread Library counts as nothing in
 * flight (the decisions still count), so a failed read never invents a
 * canvas, and Resume still warns for a decision not reached.
 */
export async function readResumeWarning(sessionId: string, resumeTitle: string, undelivered: number): Promise<string | null> {
  return resumeWarningText({ resumeTitle, inFlightTitle: await inFlightTitleOf(sessionId), undelivered })
}

/** This tab's own canvas in flight (the front page's in-flight card), or null. */
export function inFlightRowOf(rows: readonly CanvasLibraryRow[]): CanvasLibraryRow | null {
  return rows.find((r) => !r.archived && r.ownedByThisSession && !r.completed && !!r.owed) ?? null
}

async function inFlightTitleOf(sessionId: string): Promise<string | null> {
  const list = window.electronAPI?.canvas?.libraryList
  if (typeof list !== 'function') return null
  try {
    const res = await list({ sessionId, openTileSessionIds: useSessionStore.getState().sessions.map((s) => s.id), sort: 'recent' })
    const rows = Array.isArray(res?.rows) ? res.rows : []
    return inFlightRowOf(rows)?.title ?? null
  } catch {
    return null
  }
}
