/**
 * The GitHub sync and the app window that is gone (2.1.3-beta.40, CLIC40).
 *
 * The owner's log of the beta.39 update showed "Unhandled rejection:
 * TypeError: Object has been destroyed" from emitSyncState, called by a sync
 * timer after the window was gone. Main's window getter hands back the window
 * object even after it is destroyed, and reading `webContents` on a destroyed
 * window throws. Two things are here, both leaf code with no import beyond a
 * type, so the exit teardown (hard-exit.ts) can take them without the
 * handlers' whole graph:
 *
 *  - sendToAppWindow: the one send every GitHub handler goes through (the sync
 *    data and state, the notifications, the AI usage meter). It does nothing
 *    when the window is gone, whichever way it went, and never throws.
 *  - the stop the handlers register for the app's exit paths (the quit
 *    teardown, and the update install and SIGTERM exits through
 *    hard-exit.ts): the sync's timers, the notifications poller's and the AI
 *    usage meter's, so none fires into a window that is being destroyed.
 */
import type { BrowserWindow } from 'electron'

/** Send `payload` on `channel` to the app window, when there is one. False,
 *  and nothing sent, when there is no window, it is destroyed, its
 *  webContents is, or the send throws (the window went between the check and
 *  the send). Never throws. */
export function sendToAppWindow(getWindow: () => BrowserWindow | null, channel: string, payload: unknown): boolean {
  try {
    const win = getWindow()
    if (!win || win.isDestroyed()) return false
    const contents = win.webContents
    if (contents.isDestroyed()) return false
    contents.send(channel, payload)
    return true
  } catch {
    return false
  }
}

let stopper: (() => void) | null = null

/** What stops the sync, registered by registerGitHubHandlers (null: none). */
export function setGitHubSyncStopper(stop: (() => void) | null): void {
  stopper = stop
}

/** Stop the GitHub sync's timers for an exit. Safe to call twice and when
 *  nothing is registered; never throws, so it cannot stop the exit. */
export function stopGitHubSync(): void {
  try { stopper?.() } catch { /* the exit goes ahead */ }
}
