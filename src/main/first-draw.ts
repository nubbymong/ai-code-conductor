/**
 * Has the app's window drawn anything? Asked on Windows, where the window was shown without Electron's `ready-to-show` (first-show.ts).
 *
 * THE FAULT (#1047): now and then, at the first start on a Windows computer with no graphics card, Chromium's graphics process runs, uses no processor
 * time and never draws a frame for the window. The page is loaded and answers, and the window stays empty until the app is started again: showing,
 * moving or resizing it does nothing.
 *
 * WHAT IS DONE: the graphics process is ended. Chromium starts a new one by itself, and the page draws at once. It is done only where the page says at
 * once that it is visible and has drawn nothing since it was loaded, at most MAX_ENDED times in a start, and the log says so each time. A page that has
 * drawn, that is not visible or that does not answer is left alone.
 */
import { HEARING_WORLD_ID } from './window-hears'

/** How long after its show the window has to draw: one that only waited to be shown draws within a few frames. */
export const DRAW_GRACE_MS = 500
/** How long a new graphics process has to draw before the page is asked again. */
export const DRAW_AGAIN_MS = 2_000
/** The page answers within this, or nothing is done. */
export const DRAW_ANSWER_MS = 1_000
/** So often the graphics process is ended in one start. Chromium gives up on one that ends more often. */
export const MAX_ENDED = 2

/** Run in the page, in a world of its own: false where the page is visible and nothing of it has been drawn since it was loaded. */
export const DRAWN_CODE = `document.visibilityState !== 'visible' || performance.getEntriesByType('paint').length > 0`

/** The part of the app's window this uses. */
export interface DrawWindow {
  isDestroyed(): boolean
  readonly webContents: {
    isDestroyed(): boolean
    executeJavaScriptInIsolatedWorld(worldId: number, scripts: Array<{ code: string }>): Promise<unknown>
  }
}

export interface FirstDrawDeps {
  platform: NodeJS.Platform
  /** The process id of Chromium's graphics process (app.getAppMetrics); none where it has none. */
  graphicsProcess(): number | undefined
  end(pid: number): void
  log(message: string): void
  warn(message: string): void
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })

/** True or false as the page says; undefined where it does not answer in time, or not in words this knows. */
async function hasDrawn(win: DrawWindow): Promise<boolean | undefined> {
  let limit: NodeJS.Timeout | undefined
  try {
    const answer = await Promise.race([
      win.webContents.executeJavaScriptInIsolatedWorld(HEARING_WORLD_ID, [{ code: DRAWN_CODE }]),
      new Promise<undefined>((resolve) => { limit = setTimeout(() => resolve(undefined), DRAW_ANSWER_MS) }),
    ])
    return typeof answer === 'boolean' ? answer : undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(limit)
  }
}

/** Called once, when the window has been shown without the word. Never throws. */
export async function drawAfterShow(win: DrawWindow, deps: FirstDrawDeps): Promise<void> {
  if (deps.platform !== 'win32') return
  const gone = (): boolean => win.isDestroyed() || win.webContents.isDestroyed()
  for (let ended = 0; ; ended++) {
    await wait(ended === 0 ? DRAW_GRACE_MS : DRAW_AGAIN_MS)
    if (gone()) return
    const drawn = await hasDrawn(win)
    if (gone()) return
    if (drawn !== false) {
      if (ended > 0) deps.log(drawn ? `[window] the page draws since the graphics process was ended (${ended} of ${MAX_ENDED})` : '[window] the page did not say whether it draws now')
      return
    }
    if (ended === MAX_ENDED) {
      deps.warn(`[window] the page still draws nothing after the graphics process was ended ${ended} times`)
      return
    }
    try {
      const pid = deps.graphicsProcess()
      if (pid === undefined) {
        deps.warn('[window] the page is loaded and has drawn nothing, and there is no graphics process to end')
        return
      }
      deps.warn(`[window] the page is loaded and has drawn nothing: the graphics process is ended and a new one starts by itself (${ended + 1} of ${MAX_ENDED})`)
      deps.end(pid)
    } catch (err) {
      deps.warn(`[window] the page is loaded and has drawn nothing, and the graphics process could not be ended: ${(err as Error)?.message ?? err}`)
      return
    }
  }
}
