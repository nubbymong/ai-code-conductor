/**
 * The animated boot splash. Lifted out of `index.ts` (2.1.1) as a pure move; reworked in 2.1.3-beta.42 (WAIT42 PR 6, #825).
 *
 * WHAT IT DOES NOW (design "Restoring sessions" v3, approved):
 *  - It is a window of its own, so that it is there before the app's window and keeps moving while the app's thread is busy.
 *  - It opens on the middle of the bounds the app's window will take (the same clampToVisibleDisplay(loadWindowState()) the window uses; the work
 *    area of its screen for a maximised window), held whole on that screen. The app's window shows UNDER it at its first show (first-show.ts); the splash
 *    then becomes its child, is no longer always on top, and follows its move, resize, maximise and restore.
 *  - It stands 5.2 s from its first frame, or until the app is ready, whichever is later (splash-plan.ts), and the app's own work runs under it.
 *  - The app's window says app:ready (one boolean: a restore is under way) when it is ready and when that changes; the last word before the
 *    hand-over decides it: true, the mark glides to the Restoring cover's place (the page is sent to #dock, nothing else), then the fade; false,
 *    on Wayland, or where the splash was moved to stay on its screen, the plain fade.
 *  - The window learns of the splash by its load address (splash=1, only while a splash window exists) and, when the splash's window is
 *    destroyed, whatever ended it, by one more step on app:step (splash-gone); see appPageQuery, withSplashFlag and noteAppPageLoaded.
 *
 * Unchanged: the 15 s backstop, the page's own strict policy (resources/splash/index.html), and the window's isolation flags.
 */
import { BrowserWindow, app, screen, systemPreferences } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'
import { splashBuildQuery } from './splash-info'
import { logInfo } from './debug-logger'
import { loadWindowState, clampToVisibleDisplay } from './window-state'
import { sayStep } from './app-steps'
import {
  SPLASH_DOCK_MS, SPLASH_HEIGHT, SPLASH_MAX_MS, SPLASH_MIN_MS, SPLASH_WIDTH,
  centreOf, handOverAt, splashPlace, windowBounds,
} from './splash-plan'
import { readingsWanted, startSplashReadings, type SplashReadings } from './splash-readings'

export { SPLASH_MIN_MS }

/** The page, bundled under resources/splash/ (packaged inside the asar): the only thing the splash window ever loads. */
const splashHtml = join(__dirname, '..', '..', 'resources', 'splash', 'index.html')

/** What the app window does that the splash follows. */
const FOLLOWS = ['move', 'resize', 'maximize', 'unmaximize', 'restore'] as const
/** The fade of the window (so that the app shows through): about 310 ms in twelve steps. */
const FADE_STEP_MS = 28
const FADE_STEP = 0.09
/** Chromium's code for a navigation that was replaced by another: not a page that failed to load. */
const ERR_ABORTED = -3

// `up`: standing, taking words. `handing-over`: the hand-over has begun (a dock in the page): no word is taken. `ending`: fading out.
type Phase = 'up' | 'handing-over' | 'ending'

let splashWindow: BrowserWindow | null = null
let phase: Phase = 'up'
let splashBackstopTimer: ReturnType<typeof setTimeout> | null = null
let handOverTimer: ReturnType<typeof setTimeout> | null = null
let dockTimer: ReturnType<typeof setTimeout> | null = null
let fadeTimer: ReturnType<typeof setInterval> | null = null
let shownAt: number | null = null
let readyAt: number | null = null
let restoring = false
let restoringSince: number | null = null
let still = false
let offCentre = false
let followed: { win: BrowserWindow; follow: () => void } | null = null
let readings: SplashReadings | null = null
let createdAt = 0
/** The app window that was shown under a splash without being made the active window: it is given the keyboard when the splash is gone. */
let keyboardOwedTo: BrowserWindow | null = null

// Build-time defines (electron.vite.config.ts). Guarded with typeof so a
// context without the defines (unit tests, a bare tsx run) degrades to
// app.getVersion() + "dev" rather than a ReferenceError at boot.
declare const __APP_VERSION__: string
declare const __BUILD_SHA__: string
declare const __BUILD_TIME__: string
function getBuildIdentityInput(): { version: string; sha?: string; buildTime?: string } {
  let version = ''
  try { if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__) version = __APP_VERSION__ } catch { /* undefined */ }
  if (!version) version = app.getVersion()
  let sha: string | undefined
  try { if (typeof __BUILD_SHA__ === 'string') sha = __BUILD_SHA__ } catch { /* undefined */ }
  let buildTime: string | undefined
  try { if (typeof __BUILD_TIME__ === 'string') buildTime = __BUILD_TIME__ } catch { /* undefined */ }
  return { version, sha, buildTime }
}

/** The system asks for reduced motion: the splash is the finished mark alone and stands 1.6 s. */
function prefersReducedMotion(): boolean {
  try { return systemPreferences.getAnimationSettings().prefersReducedMotion === true } catch { return false }
}

/** A system that places windows itself (Wayland): the splash cannot be put on the window's middle, so its hand-over is the plain fade. */
function placesWindowsItself(): boolean {
  return process.platform === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || !!process.env.WAYLAND_DISPLAY)
}

/** Where the splash goes for a window with these bounds, on the screen that holds them (the work area's middle for a maximised one). */
function placeFor(bounds: { x: number; y: number; width: number; height: number }, maximised: boolean): ReturnType<typeof splashPlace> {
  const work = screen.getDisplayMatching(bounds).workArea
  return splashPlace(centreOf(maximised ? work : bounds), work)
}

/** Whether a splash window is up (made, and not yet destroyed): the app window is loaded with splash=1 only then. */
export function splashIsUp(): boolean {
  return splashWindow !== null && !splashWindow.isDestroyed()
}

/** The query of the app window's page: splash=1 while a splash window exists as the page is loaded. */
export function appPageQuery(): Record<string, string> {
  return splashIsUp() ? { splash: '1' } : {}
}

/** The same for a development address (a dev server's), which keeps what it has. An address that does not parse is left as it is. */
export function withSplashFlag(url: string): string {
  if (!splashIsUp()) return url
  try {
    const u = new URL(url)
    if (u.searchParams.get('splash') === '1') return url
    u.searchParams.set('splash', '1')
    return u.toString()
  } catch {
    return url
  }
}

/** The end of every page load of the app window: with no splash up it says splash-gone again (a reload keeps its address, and a splash can end before the page is there). */
export function noteAppPageLoaded(): void {
  if (!splashIsUp()) sayStep({ step: 'splash-gone' })
}

function loadSplash(win: BrowserWindow, hash?: string): void {
  // #384: the build identity ("v2.1.0-beta.17 · beta · build 3a1b2e2 · 2026-08-22") rides the URL query — the page is static with a strict
  // CSP (no inline script, no preload), so a query string read back by splash-info.js is the one channel that needs no new capability. Only
  // main builds this URL; the page sets textContent, never markup. The still form (reduced motion) rides it too, and so does the hand-over:
  // the fragment #dock, which the page hears as a hash change (the same page, no reload).
  win.loadFile(splashHtml, { query: splashBuildQuery(getBuildIdentityInput(), { still, readings: readings !== null }), ...(hash ? { hash } : {}) }).catch(() => { /* did-fail-load ends the splash */ })
}

export function createSplashWindow(): void {
  // Playwright-driven runs (e2e + the training-screenshot capture) assume the
  // first window is the main window; keep the splash out of them. The probe
  // that visually verifies the splash sets CCC_FORCE_SPLASH=1 to override.
  if (process.env.CCC_E2E_DATA_DIR && process.env.CCC_FORCE_SPLASH !== '1') {
    logInfo('[splash] Skipped for e2e run')
    return
  }

  // The animated splash is self-contained under resources/splash/ (packaged
  // inside the asar via the `files` glob). Resolved relative to __dirname
  // (out/main/ in every launch mode): app.getAppPath() is the js file's
  // directory when Electron is handed out/main/index.js directly, which made
  // an appPath-based lookup miss. All assets are local — three.js and the
  // fonts are vendored — so it renders with no network. The page
  // carries its own <meta> CSP (script-src 'self', no 'unsafe-inline'): the
  // app-wide onHeadersReceived CSP does not reach a file:// document, so the
  // splash must police itself, which is why its script lives in a separate
  // module file rather than inline.
  if (!existsSync(splashHtml)) {
    logInfo('[splash] Animated splash page not found, skipping')
    return
  }

  // A new splash starts from nothing: every word, timer and place of an earlier one is let go.
  clearTimers()
  unfollow()
  phase = 'up'
  shownAt = null
  readyAt = null
  restoring = false
  restoringSince = null
  keyboardOwedTo = null
  still = prefersReducedMotion()
  createdAt = Date.now()

  // The bounds the app's window will take: the one clamp it uses itself.
  const planned = clampToVisibleDisplay(loadWindowState())
  const place = placeFor(windowBounds(planned), planned.isMaximized)
  offCentre = !place.centred

  const win = new BrowserWindow({
    width: SPLASH_WIDTH,
    height: SPLASH_HEIGHT,
    x: place.x,
    y: place.y,
    frame: false,
    // Opaque + frameless so Windows 11 gives the window its native rounded
    // corners (transparent windows lose them). The page paints #0b0e15.
    transparent: false,
    backgroundColor: '#0b0e15',
    // On top of other windows until the app's window is shown under it; then it is that window's child instead (revealAppWindow).
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  splashWindow = win

  if (readingsWanted()) readings = startSplashReadings(win, createdAt)

  // Whatever ends the window, the app's window is told once it is gone.
  win.once('closed', () => onClosed(win))

  // If the splash page itself fails to load or its renderer dies, close it
  // rather than show a blank always-on-top window.
  win.webContents.on('did-fail-load', (_event: unknown, errorCode?: number) => { if (errorCode !== ERR_ABORTED) closeSplashWindow() })
  win.webContents.on('render-process-gone', () => closeSplashWindow())

  loadSplash(win)
  win.once('ready-to-show', () => {
    shownAt = Date.now()
    win.show()
    readings?.firstFrame()
    arm()
  })

  // Unconditional backstop so the splash can never orphan: if the app's window never says it is ready (renderer crash, GPU wedge) or
  // createWindow() throws, this timer ends it, so the user is never left with a frameless window that also blocks app quit.
  splashBackstopTimer = setTimeout(() => closeSplashWindow(), SPLASH_MAX_MS)
}

function clearTimers(): void {
  if (splashBackstopTimer) { clearTimeout(splashBackstopTimer); splashBackstopTimer = null }
  if (handOverTimer) { clearTimeout(handOverTimer); handOverTimer = null }
  if (dockTimer) { clearTimeout(dockTimer); dockTimer = null }
  if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null }
}

function unfollow(): void {
  const f = followed
  followed = null
  if (!f) return
  try { for (const ev of FOLLOWS) (f.win as unknown as NodeJS.EventEmitter).removeListener(ev, f.follow) } catch { /* the app window is gone */ }
}

/** The splash's window is gone, however it went: nothing it owned is left, and the app's window is told. */
function onClosed(win: BrowserWindow): void {
  if (splashWindow !== win) return
  splashWindow = null
  clearTimers()
  unfollow()
  readings?.stop()
  readings = null
  giveKeyboardToApp()
  sayStep({ step: 'splash-gone' })
}

/**
 * The splash is gone: the app window, shown under it without the keyboard, is made the active window now (what its show() did at the end of the
 * old hold). Nothing is asked of a window that is gone or minimised, and it is asked once.
 */
function giveKeyboardToApp(): void {
  const owed = keyboardOwedTo
  keyboardOwedTo = null
  if (!owed) return
  try {
    if (!owed.isDestroyed() && !owed.isMinimized()) owed.focus()
  } catch { /* a window that went while the splash was fading */ }
}

/** When the hand-over may begin is a function of what is known: arm the one timer for it, or begin at once if it is due. */
function arm(): void {
  if (!splashWindow || phase !== 'up') return
  if (handOverTimer) { clearTimeout(handOverTimer); handOverTimer = null }
  const at = handOverAt({ shownAt, readyAt, restoring, restoringSince, still })
  if (at === null) return
  const wait = at - Date.now()
  if (wait <= 0) { startHandOver(); return }
  handOverTimer = setTimeout(() => { handOverTimer = null; arm() }, wait)
}

/**
 * A word of the app window (app:ready): whether a restore is under way. The first word says the window is ready; a word that CHANGES is said
 * again, and the last one before the hand-over begins decides how it goes. Dropped: anything that is no boolean, a word with no splash up, and
 * every word once the hand-over has begun. Answers whether it was taken.
 */
export function splashWord(value: unknown): boolean {
  if (typeof value !== 'boolean') return false
  if (!splashWindow || splashWindow.isDestroyed() || phase !== 'up') return false
  const now = Date.now()
  if (readyAt === null) readyAt = now
  if (value && !restoring) restoringSince = now
  if (!value) restoringSince = null
  restoring = value
  arm()
  return true
}

function startHandOver(): void {
  const win = splashWindow
  if (!win || win.isDestroyed() || phase !== 'up') return
  if (handOverTimer) { clearTimeout(handOverTimer); handOverTimer = null }
  phase = 'handing-over'
  if (still) {
    // The still form: a swap, with no travel and no fade.
    win.destroy()
    return
  }
  if (restoring && !offCentre && !placesWindowsItself()) {
    // Into the Restoring cover: the mark glides to its place (the page is sent to #dock and nothing else), then the fade that exists.
    loadSplash(win, 'dock')
    dockTimer = setTimeout(() => { dockTimer = null; fadeOut(win) }, SPLASH_DOCK_MS)
    return
  }
  fadeOut(win)
}

/**
 * Fade the whole window out (revealing the app's window behind it), then destroy it. The opacity of the window itself gives a clean cross-fade:
 * the splash is opaque (#0b0e15, for Win11 rounded corners), so fading the page body would only reveal that dark rectangle, not the app.
 */
function fadeOut(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  phase = 'ending'
  if (fadeTimer) clearInterval(fadeTimer)
  let op = 1
  const step = (): void => {
    if (win.isDestroyed()) { if (fadeTimer) clearInterval(fadeTimer); fadeTimer = null; return }
    op -= FADE_STEP
    if (op <= 0) {
      if (fadeTimer) clearInterval(fadeTimer)
      fadeTimer = null
      if (!win.isDestroyed()) win.destroy()
      return
    }
    try { win.setOpacity(op) } catch { /* setOpacity unsupported → destroy next step */ }
  }
  step()
  if (!win.isDestroyed()) fadeTimer = setInterval(step, FADE_STEP_MS)
}

/** End the splash now, with the plain fade (a failed window, a headless run, the backstop, a page that did not load). Idempotent. */
export function closeSplashWindow(): void {
  const win = splashWindow
  if (!win || win.isDestroyed()) return
  if (phase === 'ending') return
  if (handOverTimer) { clearTimeout(handOverTimer); handOverTimer = null }
  if (dockTimer) { clearTimeout(dockTimer); dockTimer = null }
  fadeOut(win)
}

/**
 * The app's window is shown, at its first show (first-show.ts): maximised first when it was, and under the splash. The splash becomes its child (it
 * stays above it), is no longer always on top, and follows its move, resize, maximise and restore. With no splash up this only shows the window.
 *
 * Under a splash the window is shown WITHOUT being made the active window (showInactive), so the keyboard stays in the splash: a start that
 * restores with nothing asked runs under it, its front tab takes the focus the moment the window is the active one, and a blind Enter or Escape
 * would go into a session that cannot be seen. It is made the active window when the splash is gone, whatever ended it (giveKeyboardToApp).
 *
 * Showing it inactive is not enough on every system, so the keyboard is also given back to the splash when the app window holds it after the
 * show: Electron's maximize() of a window that is not shown SHOWS it and, on Windows (ShowWindow with SW_SHOWMAXIMIZED, then Activate) and
 * Linux, activates it too (the showInactive() after it then changes nothing), and showInactive() is not supported on Wayland.
 * That hand-back is proved for Windows by its own cases only; on Wayland and on X11 it is NOT proved: a window manager or a compositor activates a
 * window some time after it is mapped, so isFocused() right after the pair may still be false, the check then does not fire, and the app window takes
 * the keyboard a moment later. What holds there is the renderer's side: a terminal does not take the focus while the splash is up (splash-hold.ts).
 */
export function revealAppWindow(main: BrowserWindow, opts: { maximize: boolean }): void {
  // Maximize BEFORE show to avoid flash of non-maximized window
  if (opts.maximize) main.maximize()
  const win = splashWindow
  const underSplash = !!win && !win.isDestroyed()
  if (underSplash) {
    main.showInactive()
    keyboardOwedTo = main
    try {
      if (main.isFocused() && !win.isDestroyed()) win.focus()
    } catch { /* a splash that will not take the keyboard back: the window is still shown and followed, and the renderer holds its terminals */ }
  } else {
    main.show()
  }
  readings?.appShown()
  if (!win || !underSplash || phase === 'ending') return
  try { win.setParentWindow(main) } catch { /* a system that will not parent it: it is then no longer on top and may fall behind, so keep it up */ win.setAlwaysOnTop(true); return }
  win.setAlwaysOnTop(false)
  const follow = (): void => {
    if (!splashWindow || splashWindow.isDestroyed() || main.isDestroyed()) return
    const place = placeFor(main.getBounds(), main.isMaximized())
    offCentre = !place.centred
    const at = splashWindow.getBounds()
    if (at.x !== place.x || at.y !== place.y) splashWindow.setPosition(place.x, place.y)
  }
  unfollow()
  followed = { win: main, follow }
  for (const ev of FOLLOWS) (main as unknown as NodeJS.EventEmitter).on(ev, follow)
  follow()
}
