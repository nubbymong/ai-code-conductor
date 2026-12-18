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
 *     timer then finds it gone (index.ts showWindow). The bound is armed at the hide, for the session cap plus
 *     GIVE_BACK_MS, and the end of the wait only moves it earlier: a wait that never settles (a forced kill
 *     that threw while a CLI never ended) gives the window back all the same. A second session:gracefulExit
 *     call while a close is under way keeps the first hide's deadline too: a later call may only move it
 *     earlier, so a page that keeps calling the channel cannot keep the window hidden.
 *   - A launch during the wait is not lost: while the window is hidden for a close, focusExistingWindow
 *     (second-instance.ts) asks for a relaunch instead of focusing a window that is closing. The ask is a
 *     flag (`askRelaunch`): Electron cannot take app.relaunch() back once it is called, so index.ts calls it
 *     at the quit, and only if the flag still stands. A window given back drops it (the user can see the
 *     app and is not waiting for a start). `windowHiddenForClose` is the state; `windowMade` clears it for a
 *     window made afterwards (the macOS dock reopen).
 *
 * Pure: Electron reaches it only through the deps. No default export (project convention).
 */

/** How long after the sessions have ended an unanswered close gets its window back. A page that answers allows the close in a few ms. */
export const GIVE_BACK_MS = 5_000

/** The sessions' wait: the cap gracefulExitAllPty is given (every CLI its exit keys, a force kill at this). The give-back's bound is counted from it. */
export const SESSION_CAP_MS = 5_000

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
/** When the armed give-back fires (ms since the epoch); null with no give-back armed. */
let giveBackAt: number | null = null
/** A second launch asked the app to start again once it has ended. */
let relaunch = false
/** Counts the windows made: a close that began before a window was made does not act on the new one. */
let epoch = 0

/** The window is hidden for a close that is under way (until a window is made, or it was given back). */
export function windowHiddenForClose(): boolean {
  return hidden
}

/** A second launch, while the window is hidden for a close that ends the app, asks for the app to start again when it has ended. Asking again changes nothing. */
export function askRelaunch(): void {
  relaunch = true
}

/** Whether a relaunch is still asked: index.ts calls app.relaunch() at the quit when it is. */
export function relaunchWanted(): boolean {
  return relaunch
}

/** A window was (re)made: it is not in a close, and nobody waits for a relaunch. */
export function windowMade(): void {
  epoch++
  hidden = false
  relaunch = false
  if (giveBack) { clearTimeout(giveBack); giveBack = null }
  giveBackAt = null
}

/** What app.relaunch() is given. */
export interface RelaunchOptions {
  execPath: string
  args: string[]
}

/** The one file system read relaunchOptions uses (index.ts gives fs.realpathSync). */
export interface RelaunchFiles {
  realpath: (path: string) => string
}

/**
 * The options app.relaunch() needs for a Linux AppImage; undefined when the default is right. With no execPath Electron starts process.execPath, which
 * for an AppImage is the file inside its squashfs mount, gone once the app exits: the relaunch then silently did not happen. $APPIMAGE is the file the
 * runtime started, read as github-update.ts prepareLinuxAppImageUpdate reads it: resolved through symlinks, and used only when what it resolves to is
 * named *.AppImage (a wrapper could point the variable anywhere). It does not also check that the file is a regular one, as github-update does: that
 * is one more synchronous file call on the main thread, which the sync-fs ratchet (tests/unit/architecture) holds where it is, and a directory named
 * *.AppImage cannot be started, so the relaunch then does nothing. The arguments are the running app's own; none come from the second launch.
 */
export function relaunchOptions(env: Readonly<Record<string, string | undefined>>, argv: readonly string[], files: RelaunchFiles): RelaunchOptions | undefined {
  const image = env.APPIMAGE
  if (!image) return undefined
  try {
    const real = files.realpath(image)
    if (!real.endsWith('.AppImage')) return undefined
    return { execPath: real, args: argv.slice(1) }
  } catch {
    return undefined
  }
}

/**
 * Hide the window, then end the sessions; answers true once they have ended (the renderer's close then goes on). A failed wait is passed on: the
 * renderer's catch allows the close all the same, and the give-back below stays armed.
 */
export async function endSessionsForClose(deps: EndSessionsDeps): Promise<true> {
  hidden = true
  const mine = epoch
  const hiddenAt = Date.now()
  const bound = SESSION_CAP_MS + GIVE_BACK_MS
  try { deps.hideWindow() } catch { /* a window that is gone has nothing to hide */ }
  // Armed at the hide: it never depends on the wait settling. The end of the wait moves it earlier, never later.
  armGiveBack(deps, bound)
  try {
    await deps.gracefulExitAll()
  } finally {
    // A window made while the wait ran is not this close's to give back, and a window already given back (the bound ran out first) is not hidden again.
    if (epoch === mine && giveBack) armGiveBack(deps, Math.max(0, Math.min(GIVE_BACK_MS, hiddenAt + bound - Date.now())))
  }
  return true
}

/**
 * (Re)arm the one give-back: the window is shown again, the close is no longer under way, and a relaunch asked meanwhile is dropped. While a close is
 * under way the deadline only moves EARLIER: a second session:gracefulExit call (a page that keeps calling the channel) arms its own bound from its own
 * hide, which is later than the first one's, and must not give a hung page more time with the window hidden and the single-instance lock held.
 */
function armGiveBack(deps: EndSessionsDeps, ms: number): void {
  const at = Date.now() + ms
  if (giveBack && giveBackAt !== null && giveBackAt <= at) return
  if (giveBack) clearTimeout(giveBack)
  giveBackAt = at
  giveBack = setTimeout(() => {
    giveBack = null
    giveBackAt = null
    hidden = false
    relaunch = false
    try { deps.showWindow() } catch { /* the window went in the meantime: the close was allowed */ }
  }, ms)
  // The timer must never be what keeps the quitting app alive.
  giveBack.unref?.()
}
