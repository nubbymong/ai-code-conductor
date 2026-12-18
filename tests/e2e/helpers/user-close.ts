/**
 * What the e2e reads of the USER's Close all (2.1.3-beta.40, lane QUITTIME40, issue 801; tests/e2e/services-sentinel-v4.spec.ts, its last test).
 * No Playwright import, so the unit suite reads this directly (tests/unit/e2e-user-close.test.ts).
 *
 * The e2e close (app-end.ts quitApp) ends the app by a second quit, which is the user overriding their own dialog: it never runs the path a user takes.
 * A user's Close all (renderer discardAndClose, then session:gracefulExit, src/main/close-sessions.ts) hides the main window, then ends every session
 * (exit keys, a force kill at the 5 s cap), and the app ends. With a tab that does not end at once, the window must be off the screen for that wait, not
 * showing "Closing..." as it did before. The spec arms a hook in main before the press, presses Close all, and reads when the window was hidden (and what
 * isVisible said then), when the app's 'quit' event came and when the process ended; the times are printed as one line, which is the user's quit time with the
 * code as it is.
 *
 * What is judged (2.1.3-beta.40, lane QSTALL40, issue 808, round 2): the press to the 'quit' event, which is the app's own part (the 5 s cap, a moment for the
 * sessions' end, the teardown), with 7 s as the bound. The process's end after it is Chromium's own shutdown (the network service's flush of cookies and cache,
 * then its storage databases, which the disk decides): 2 of 10 closes of one probe run lingered to 7.8 and 10.7 s with the quit on time at 5.2 s, so a bound on
 * the exit would be red for what the app does not hold. The exit is printed, with a hang ceiling above Chromium's own wait.
 */

/** With a tab that does not end, the sessions' wait is the 5 s cap: the window must have been off the screen for at least this much of it (a slow runner's start of the wait is not counted against it). */
export const HIDDEN_FOR_WAIT_MIN_MS = 3_000

/** The press to the app's 'quit' event may take this long at most: the 5 s cap, about 0.3 to 2 s for the sessions' end and the teardown, and the will-quit hold (1 s at most) for terminals the quit killed. */
export const USER_CLOSE_QUIT_MAX_MS = 7_000

/** The press to the process's end is a reading, not a bound; it is a problem only past this: the 5 s cap, Chromium's own 10 s wait for its network service, and a margin. */
export const USER_CLOSE_HANG_MS = 20_000

/** What armHideStamp uses of the main window. */
export interface HideWindow {
  once(event: 'hide' | 'show', fn: () => void): unknown
  isVisible(): boolean
}

/** What armHideStamp uses of the app: its 'quit' event, the end of the quit. */
export interface HideApp {
  once(event: 'quit', fn: () => void): unknown
}

/** What armHideStamp uses of the process it runs in. */
export interface HideHost {
  getBuiltinModule?: (id: string) => unknown
  mainModule?: { require?: (id: string) => unknown } | null
}

/**
 * Runs in main (Playwright's app.evaluate, with Electron's module first): when the first window is hidden, the time (Date.now()) and what isVisible says
 * at that event are written to `file`; so is the time of the app's 'quit' event (the file is written again, with everything so far in it), and the time
 * of a 'show' of the window after its hide (the give-back: the window coming back during a quit; a guard, as the window is destroyed before a give-back
 * could fire in a quit that goes through). Answers 'armed', or why it is not ('no window', 'no fs'). The file module is had as armQuitStamp has it
 * (process.getBuiltinModule, else process.mainModule.require). Self-contained (Playwright sends it as its source text): no name from this module is in
 * it. A file that cannot be written leaves no reading, which the spec then fails on by name. `host` is the process; it is given only by the unit test.
 */
export function armHideStamp(electron: { app?: HideApp; BrowserWindow: { getAllWindows(): HideWindow[] } }, file: string, host: HideHost = process as unknown as HideHost): string {
  let fs: { writeFileSync(path: string, text: string): void } | undefined
  try { fs = host.getBuiltinModule?.('node:fs') as typeof fs } catch { fs = undefined }
  if (!fs) {
    try { fs = host.mainModule?.require?.('fs') as typeof fs } catch { fs = undefined }
  }
  const win = electron.BrowserWindow.getAllWindows()[0]
  if (!win) return 'no window'
  if (!fs) return 'no fs'
  const stamp: { at?: number; visible?: boolean; quitAt?: number; shownAt?: number } = {}
  const save = (): void => {
    try { fs?.writeFileSync(file, JSON.stringify(stamp)) } catch { /* no reading: the spec says so */ }
  }
  win.once('hide', () => {
    stamp.at = Date.now()
    let visible = true
    try { visible = win.isVisible() } catch { visible = true }
    stamp.visible = visible
    save()
    // From the hide on: a show before it is the test's own.
    try { win.once('show', () => { stamp.shownAt = Date.now(); save() }) } catch { /* no reading: nothing to guard */ }
  })
  try { electron.app?.once('quit', () => { stamp.quitAt = Date.now(); save() }) } catch { /* no quit stamp: the spec says so */ }
  return 'armed'
}

/** The hide the hook wrote; null for no file, a file that is not that, or one with the wrong fields. */
export function parseHideStamp(text: string | null): { at: number; visible: boolean } | null {
  if (!text) return null
  try {
    const v = JSON.parse(text) as { at?: unknown; visible?: unknown }
    return typeof v.at === 'number' && typeof v.visible === 'boolean' ? { at: v.at, visible: v.visible } : null
  } catch {
    return null
  }
}

/** The quit and the show the hook wrote; each null when it is not in the file, or not a time. */
export function parseStampTimes(text: string | null): { quitAt: number | null; shownAt: number | null } {
  const none = { quitAt: null, shownAt: null }
  if (!text) return none
  try {
    const v = JSON.parse(text) as { quitAt?: unknown; shownAt?: unknown }
    return { quitAt: typeof v.quitAt === 'number' ? v.quitAt : null, shownAt: typeof v.shownAt === 'number' ? v.shownAt : null }
  } catch {
    return none
  }
}

/** The times of the user's close, in ms from the press. A time that was not read is null. */
export interface UserClose {
  /** The press to the window's hide. */
  hiddenMs: number | null
  /** What isVisible said at the hide. */
  visibleAtHide: boolean | null
  /** The hide to the process's end: how long the window was off the screen for the sessions' wait. */
  hiddenForMs: number | null
  /** The press to the app's 'quit' event: the app's own part of the quit, judged against USER_CLOSE_QUIT_MAX_MS. */
  quitMs: number | null
  /** The window was shown again after its hide. */
  shownAfterHide: boolean
  /** The press to the process's end: the user's quit time, a reading (Chromium's own shutdown is in it). */
  exitMs: number | null
}

export function userCloseReading(i: { pressedAt: number; hide: { at: number; visible: boolean } | null; exitAt: number | null; quitAt?: number | null; shownAt?: number | null }): UserClose {
  return {
    hiddenMs: i.hide ? i.hide.at - i.pressedAt : null,
    visibleAtHide: i.hide ? i.hide.visible : null,
    hiddenForMs: i.hide && i.exitAt !== null ? i.exitAt - i.hide.at : null,
    quitMs: typeof i.quitAt === 'number' ? i.quitAt - i.pressedAt : null,
    shownAfterHide: typeof i.shownAt === 'number',
    exitMs: i.exitAt !== null ? i.exitAt - i.pressedAt : null,
  }
}

/** Why the reading is not a pass, each as a sentence; none: it is. */
export function userCloseProblems(r: UserClose): string[] {
  const out: string[] = []
  if (r.exitMs === null) out.push('the process did not end by itself after Close all')
  if (r.hiddenMs === null) out.push("the window's hide was not read: the hook did not fire, or its file was not written")
  if (r.visibleAtHide === true) out.push('the window was still visible when it was hidden (isVisible true)')
  if (r.shownAfterHide) out.push('the window was shown again after it was hidden: it came back during the quit')
  if (r.quitMs === null) out.push("the app's quit event was not read: the hook did not fire, or its file was not written")
  else if (r.quitMs > USER_CLOSE_QUIT_MAX_MS) out.push(`the app took ${r.quitMs} ms from the press to its quit event; ${USER_CLOSE_QUIT_MAX_MS} ms or less were expected (the 5 s cap, a moment for the sessions' end and the teardown)`)
  if (r.exitMs !== null && r.exitMs > USER_CLOSE_HANG_MS) out.push(`the process ended ${r.exitMs} ms after the press, ${USER_CLOSE_HANG_MS} ms or less were expected even with Chromium's own shutdown`)
  if (r.hiddenForMs !== null && r.hiddenForMs < HIDDEN_FOR_WAIT_MIN_MS) {
    out.push(`the window was off the screen for only ${r.hiddenForMs} ms before the process ended; ${HIDDEN_FOR_WAIT_MIN_MS} ms or more were expected with a tab that does not end`)
  }
  return out
}

/** The reading as one line for the CI log: no path, no name of a person. */
export function userCloseLine(r: UserClose): string {
  const hide = (r.hiddenMs === null ? 'window hide not read' : `window hidden ${r.hiddenMs} ms after the press (isVisible ${r.visibleAtHide})`) + (r.shownAfterHide ? ', window shown again after the hide' : '')
  const quit = r.quitMs === null ? 'quit event not read' : `quit event ${r.quitMs} ms after it`
  const end = r.exitMs === null
    ? 'process did not end'
    : `process ended ${r.exitMs} ms after it${r.hiddenForMs === null ? '' : ` (hidden for ${r.hiddenForMs} ms of that)`}`
  return `[quit-time] the user's Close all with a tab that does not end: ${hide}, ${quit}, ${end}`
}
