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
 * Only for a close the app itself has asked the window about and waits for (window-close-coordinator.ts closeRequest: the X, a quit), and once for each: a
 * call of the channel with none outstanding, or after that close's window was given back, ends the sessions and hides nothing.
 *
 * Two guards keep that safe:
 *   - The window is given back GIVE_BACK_MS after the sessions have ended if the renderer has not allowed the
 *     close by then (a hung page: it can never answer, and a hidden window with no taskbar button would be an
 *     app nobody can see or end). A page that answers makes the window go within milliseconds, and the
 *     timer then finds it gone (index.ts showWindow). The bound is armed at the hide, for the session cap plus
 *     GIVE_BACK_MS, and the end of the wait only moves it earlier: a wait that never settles (a forced kill
 *     that threw while a CLI never ended) gives the window back all the same. A second session:gracefulExit
 *     call while a close is under way keeps the first hide's deadline too: a later call may only move it
 *     earlier, and once the window was given back no call hides it again for that close, so a page that keeps
 *     calling the channel cannot keep the window hidden.
 *   - A launch during the wait is not lost: while the window is hidden for a close, focusExistingWindow
 *     (second-instance.ts) asks for a relaunch instead of focusing a window that is closing. The ask is a
 *     flag (`askRelaunch`): Electron cannot take app.relaunch() back once it is called, so index.ts calls it
 *     at the quit, and only if the flag still stands. A window given back drops it (the user can see the
 *     app and is not waiting for a start). `windowHiddenForClose` is the state; `windowMade` clears it for a
 *     window made afterwards (the macOS dock reopen). A launch that comes once the quit teardown has run (it
 *     is queued while the teardown runs, so it lands after the flag was read) makes the relaunch at once,
 *     through relaunchOnce, which the quit's own relaunch shares: the quit can no longer be taken back.
 *
 * 2.1.3-beta.42 (WAIT42 PR 5, #823): the wait is given a `progress` callback, and each count it reports (the whole count before any session is
 * asked to end, then one more closed as each ends) is said to the cover as a `sessions` step, before the work it names is over. The steps are seen
 * when the window stays or comes back; a quick close is still a window that goes. No limit of this file moves.
 *
 * Pure: Electron reaches it only through the deps. No default export (project convention).
 */

import type { AppStep, SessionsProgress } from '../shared/app-steps'

/** How long after the sessions have ended an unanswered close gets its window back. A page that answers allows the close in a few ms. */
export const GIVE_BACK_MS = 5_000

/** The sessions' wait: the cap gracefulExitAllPty is given (every CLI its exit keys, a force kill at this). The give-back's bound is counted from it. */
export const SESSION_CAP_MS = 5_000

export interface EndSessionsDeps {
  /** The close the app waits for an answer to (window-close-coordinator.ts closeRequest), or null: what the window may be hidden for. */
  closeRequest: () => number | null
  /** Take the window off the screen; never throws for a window that is gone (index.ts guards isDestroyed). */
  hideWindow: () => void
  /** Bring it back. */
  showWindow: () => void
  /** End every session: exit keys, then a force kill at the cap (pty-manager gracefulExitAllPty). It tells `progress` the whole count before the
   *  first session is asked to end and then each session as it ends. */
  gracefulExitAll: (progress?: (p: SessionsProgress) => void) => Promise<unknown>
  /** 2.1.3-beta.42 (WAIT42 PR 5): say a step to the cover (app-steps.ts sayStep); each count the wait reports goes out as a `sessions` step, before the
   *  work it names is over. May throw: a word on a cover never fails a close. Absent: nothing is said. */
  say?: (step: AppStep) => void
}

let hidden = false
/** The close the window was last hidden for, and the one it was last given back from: that one hides it no more. */
let hiddenFor: number | null = null
let givenBack: number | null = null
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

let relaunched = false

/**
 * Make the relaunch, at most once: the quit asks it when a launch left the flag (relaunchWanted), and a launch after the teardown asks it at once, and
 * Electron would run two relaunches at the app's exit. True when `make` ran now. A `make` that throws did not relaunch: it throws out to the caller and a
 * later ask tries again.
 */
export function relaunchOnce(make: () => void): boolean {
  if (relaunched) return false
  make()
  relaunched = true
  return true
}

/** What app.relaunch() is given. */
export interface RelaunchOptions {
  execPath: string
  args: string[]
}

/**
 * The options app.relaunch() needs for a Linux AppImage; undefined when the default is right. With no execPath Electron starts process.execPath, which
 * for an AppImage is the file inside its squashfs mount, gone once the app exits: the relaunch then silently did not happen. $APPIMAGE is the file the
 * AppImage runtime started (the runtime sets it to the real file, which github-update.ts prepareLinuxAppImageUpdate relies on too), used only when it
 * is named *.AppImage (a wrapper could point the variable anywhere). It makes no file system call at all: no realpath (a symlink named otherwise is not
 * followed, and the relaunch then does nothing but the default), no check that the file is a regular one. At the quit nothing may wait for a drive on
 * the main thread, and a synchronous call handed in by reference would only hide from the sync-fs ratchet (tests/unit/architecture). The arguments are
 * the running app's own; none come from the second launch.
 */
export function relaunchOptions(env: Readonly<Record<string, string | undefined>>, argv: readonly string[]): RelaunchOptions | undefined {
  const image = env.APPIMAGE
  if (!image || !image.endsWith('.AppImage')) return undefined
  return { execPath: image, args: argv.slice(1) }
}

/**
 * Hide the window, then end the sessions; answers true once they have ended (the renderer's close then goes on). A failed wait is passed on: the
 * renderer's catch allows the close all the same, and the give-back below stays armed. With no close outstanding, or one whose window was given back,
 * the sessions are ended and the window stays.
 */
export async function endSessionsForClose(deps: EndSessionsDeps): Promise<true> {
  const request = deps.closeRequest()
  const progress = (p: SessionsProgress): void => {
    try { deps.say?.({ step: 'sessions', closed: p.closed, kept: p.kept, total: p.total }) } catch { /* a word on a cover never fails a close */ }
  }
  if (request === null || request === givenBack) { await deps.gracefulExitAll(progress); return true }
  hiddenFor = request
  hidden = true
  const mine = epoch
  const hiddenAt = Date.now()
  const bound = SESSION_CAP_MS + GIVE_BACK_MS
  try { deps.hideWindow() } catch { /* a window that is gone has nothing to hide */ }
  // Armed at the hide: it never depends on the wait settling. The end of the wait moves it earlier, never later.
  armGiveBack(deps, bound)
  try {
    await deps.gracefulExitAll(progress)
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
    givenBack = hiddenFor
    relaunch = false
    try { deps.showWindow() } catch { /* the window went in the meantime: the close was allowed */ }
  }, ms)
  // The timer must never be what keeps the quitting app alive.
  giveBack.unref?.()
}
