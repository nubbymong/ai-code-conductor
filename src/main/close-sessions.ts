/**
 * close-sessions.ts - the user's close of the app's sessions, behind a window that is gone from the screen.
 *
 * The close dialog's "Keep running" and "Close all" (renderer handleSaveAndClose / discardAndClose) end every
 * session through `session:gracefulExit` before the window may close: each CLI is given its exit keys and a
 * session that has not ended after 5 s is force-killed. That wait was measured in the installed app's own
 * logs: median 5.05 s over 16 quits with tabs open, at the 5 s cap in 10 of them, and the window stayed up
 * the whole time showing "Closing..." (issue 801).
 *
 * So the window is hidden as soon as the session close starts. The wait is as long as it was, the force kill at
 * the cap still ends whatever is left, and nothing is left running: a user no longer waits at a window
 * they have already closed.
 *
 * Two guards keep that safe:
 *   - The window is given back GIVE_BACK_MS after the sessions have ended if the renderer has not allowed the
 *     close by then (a hung page: it can never answer, and a hidden window with no taskbar button would be an
 *     app nobody can see or end). A page that answers makes the window go within milliseconds, and the
 *     timer then finds it gone (index.ts showWindow).
 *   - A launch during the wait is not lost: while the window is hidden for a close, focusExistingWindow
 *     (second-instance.ts) asks for one relaunch, which Electron takes when the app exits, instead of
 *     focusing a window that is closing. `windowHiddenForClose` is that state; `windowMade` clears it for a
 *     window made afterwards (the macOS dock reopen).
 *
 * Pure: Electron reaches it only through the deps. No default export (project convention).
 */

/** How long after the sessions have ended an unanswered close gets its window back. A page that answers allows the close in a few ms. */
export const GIVE_BACK_MS = 5_000

export interface EndSessionsDeps {
  /** Take the window off the screen; never throws for a window that is gone (index.ts guards isDestroyed). */
  hideWindow: () => void
  /** Bring it back. */
  showWindow: () => void
  /** End every session: exit keys, then a force kill at the cap (pty-manager gracefulExitAllPty). */
  gracefulExitAll: () => Promise<unknown>
}

let hidden = false
let giveBack: NodeJS.Timeout | null = null

/** The window is hidden for a close that is under way (until a window is made, or it was given back). */
export function windowHiddenForClose(): boolean {
  return hidden
}

/** A window was (re)made: it is not in a close. */
export function windowMade(): void {
  hidden = false
  if (giveBack) { clearTimeout(giveBack); giveBack = null }
}

/**
 * Hide the window, then end the sessions; answers true once they have ended (the renderer's close then goes on). A failed wait is passed on: the
 * renderer's catch allows the close all the same, and the give-back below stays armed.
 */
export async function endSessionsForClose(deps: EndSessionsDeps): Promise<true> {
  hidden = true
  try { deps.hideWindow() } catch { /* a window that is gone has nothing to hide */ }
  try {
    await deps.gracefulExitAll()
  } finally {
    if (giveBack) clearTimeout(giveBack)
    giveBack = setTimeout(() => {
      giveBack = null
      hidden = false
      try { deps.showWindow() } catch { /* the window went in the meantime: the close was allowed */ }
    }, GIVE_BACK_MS)
    // The timer must never be what keeps the quitting app alive.
    giveBack.unref?.()
  }
  return true
}
