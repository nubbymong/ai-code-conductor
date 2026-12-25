// The window's marks for the app log's minute line (#849): what only the window
// knows, sent one way on log:mark. Nothing waits for it and nothing fails by it.
import { APP_PAGES, type WindowMarkKind } from '../../shared/log-marks'

function send(kind: WindowMarkKind, detail: number | string): void {
  try { window.electronAPI?.log?.mark(kind, detail) } catch { /* the log's own */ }
}

/** A text pasted into a terminal, with its size in KB (at least 1). */
export function markTextPaste(text: string): void {
  if (text) send('paste', Math.max(1, Math.ceil(text.length / 1024)))
}

/** A page of the app was opened (the sessions view is none). */
export function logPageOpened(view: string): void {
  if ((APP_PAGES as readonly string[]).includes(view)) send('page', view)
}

/** A session's canvas pane was opened or closed. */
export function logCanvasPane(open: boolean): void {
  send(open ? 'canvas' : 'canvas closed', 1)
}
