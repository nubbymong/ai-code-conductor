/**
 * The splash's time and place, as plain numbers (2.1.3-beta.42, WAIT42 PR 6, #825). No Electron here: splash-window.ts reads the
 * screens and the clock and asks these.
 *
 * TIME. The splash stands 5.2 s from its first frame, or until the app is ready, whichever is later: 3.6 s for the mark to form and 1.6 s of
 * the finished mark. Nothing is added after the app is ready (the second that was is gone). With reduced motion the finished mark stands
 * 1.6 s and the splash is swapped for the app. A start that is ready sooner waits for nothing else: the app's own work runs under the splash
 * from the moment the window is ready.
 *
 * ONE RULE MORE: a cover is drawn only for a restore that is 0.3 s old (the waiting part's own rule, applied to the hand-over). A restore that
 * begins just before the hand-over would be a cover that blinks, so the splash stands until it is 0.3 s old. It follows from the numbers: it
 * matters only for a restore begun after 4.9 s (after 1.3 s in the still form).
 *
 * PLACE. 720 x 430, on the middle of the bounds the app's window will take, held whole on its screen. Where holding it whole moves it off that
 * middle, the hand-over is the plain fade: the mark could not land on the cover's place.
 */

/** The first frame to the hand-over, at the earliest. */
export const SPLASH_MIN_MS = 5200
/** The same with reduced motion: the finished mark alone. */
export const SPLASH_STILL_MS = 1600
/** The backstop: the splash can never orphan, whatever the app does. */
export const SPLASH_MAX_MS = 15_000
/** A cover is drawn for a restore this old (the waiting part's 300 ms). */
export const SPLASH_FRESH_MS = 300
/** The mark's glide to the cover's place, and so how long the fade waits after the page is told. */
export const SPLASH_DOCK_MS = 450
/** The card: today's size. */
export const SPLASH_WIDTH = 720
export const SPLASH_HEIGHT = 430
/** The app window is at least this big: index.ts takes its minWidth and minHeight from these two, so its bounds are never smaller (a test holds it). */
export const APP_WINDOW_MIN_WIDTH = 1280
export const APP_WINDOW_MIN_HEIGHT = 720

export interface Rect { x: number; y: number; width: number; height: number }
export interface Point { x: number; y: number }

export interface HandOverInput {
  /** When the splash drew its first frame (epoch ms), null until it has. */
  shownAt: number | null
  /** When the window said its first word, null until it has. */
  readyAt: number | null
  /** The last word: a restore is under way. */
  restoring: boolean
  /** When that restore began: the last word that turned false into true. */
  restoringSince: number | null
  /** Reduced motion: the still form. */
  still: boolean
}

/**
 * The time the hand-over may begin, or null while it may not (no first frame, or no word: the backstop covers a window that never says it).
 * Never earlier than 5.2 s (1.6 s still) from the first frame, never before the app is ready, and with a restore under way never before the
 * restore is 0.3 s old.
 */
export function handOverAt(i: HandOverInput): number | null {
  if (i.shownAt === null || i.readyAt === null) return null
  let at = Math.max(i.shownAt + (i.still ? SPLASH_STILL_MS : SPLASH_MIN_MS), i.readyAt)
  if (i.restoring && i.restoringSince !== null) at = Math.max(at, i.restoringSince + SPLASH_FRESH_MS)
  return at
}

export interface Place { x: number; y: number; /** On the middle asked for: false where it was moved in to stay whole on its screen. */ centred: boolean }

/**
 * Where the splash's top left goes so that its middle is `centre`, in whole pixels, and the whole card is on `work` (the work area of its
 * screen). An odd-sized window has its middle on half a pixel: it rounds up, as the page's own block does (a difference of half a pixel, at most
 * one physical pixel at 150 percent, for the 310 ms of the fade).
 */
export function splashPlace(centre: Point, work: Rect): Place {
  const wantX = Math.round(centre.x - SPLASH_WIDTH / 2)
  const wantY = Math.round(centre.y - SPLASH_HEIGHT / 2)
  const maxX = work.x + work.width - SPLASH_WIDTH
  const maxY = work.y + work.height - SPLASH_HEIGHT
  const x = Math.max(work.x, Math.min(wantX, maxX))
  const y = Math.max(work.y, Math.min(wantY, maxY))
  return { x, y, centred: x === wantX && y === wantY }
}

/** The middle of a rectangle. */
export function centreOf(r: Rect): Point {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}

/** The bounds the app's window will take from a saved state: never smaller than its minimum (the window is made no smaller). */
export function windowBounds(state: { x?: number; y?: number; width: number; height: number }): Rect {
  return {
    x: state.x ?? 0,
    y: state.y ?? 0,
    width: Math.max(state.width, APP_WINDOW_MIN_WIDTH),
    height: Math.max(state.height, APP_WINDOW_MIN_HEIGHT),
  }
}
