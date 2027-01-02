/**
 * The first show of the app's window.
 *
 * Electron says `ready-to-show` once the page has drawn for the first time, and the window is shown at that word, so it never flashes empty. The
 * word hangs on the drawing of a window that is not on the screen yet, and a start can go by without it: the page is loaded and works, and no
 * window is there. So the end of the page's load sets a limit: where the word has not come FIRST_SHOW_WAIT_MS later, the window is shown all the
 * same, once. The word that this show may bring along is then not a second one.
 */

/** How long after the end of its page's load the window waits for the word. */
export const FIRST_SHOW_WAIT_MS = 3_000

/** What this asks of the window: a part of Electron's BrowserWindow. */
export interface FirstShowWindow {
  on(event: 'ready-to-show', listener: () => void): unknown
  isDestroyed(): boolean
  isVisible(): boolean
  readonly webContents: { once(event: 'did-finish-load', listener: () => void): unknown }
}

export interface FirstShowDeps {
  /** Shows the window, and does what waits until it is shown. */
  show(): void
  /** False while the window is kept off the screen on purpose: it is hidden for a close that is under way. */
  mayShow(): boolean
  /** Called after a show that did not wait for the word any longer. */
  shownWithoutWord(): void
  log(message: string): void
}

export function showWhenReady(win: FirstShowWindow, deps: FirstShowDeps): void {
  let said = false
  let shownWithoutIt = false
  win.on('ready-to-show', () => {
    said = true
    if (shownWithoutIt) { shownWithoutIt = false; return }
    deps.show()
  })
  win.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      if (said || win.isDestroyed() || win.isVisible() || !deps.mayShow()) return
      shownWithoutIt = true
      deps.log(`[main] no ready-to-show was handled in the ${FIRST_SHOW_WAIT_MS / 1000} s after the window's page had loaded: the window is shown now`)
      deps.show()
      deps.shownWithoutWord()
    }, FIRST_SHOW_WAIT_MS)
  })
}
