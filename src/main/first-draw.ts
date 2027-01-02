/**
 * Has the page of the app's window drawn anything? Asked on Windows, where the window was shown without Electron's `ready-to-show` (first-show.ts).
 *
 * THE FAULT (#1047): now and then, at the first start on a Windows computer with no graphics card, Chromium's graphics process runs, uses no processor
 * time and never draws a frame for the window. The page is loaded and answers, and the window stays empty until the app is started again: showing,
 * moving or resizing it does nothing.
 *
 * WHAT IS DONE: the graphics process is ended, once. Chromium starts a new one by itself, and the page draws. It is done only where the page itself says
 * that it is visible and has drawn nothing. One that is hidden, that was loaded a moment ago or that does not answer in time is asked again, a few
 * times. A page brought back this way may still hear no key and no click: window-hears.ts, which waits while the page is empty, finds that and loads
 * it again.
 *
 * ONCE, because Chromium counts the ends of its graphics process: at the third within a few minutes it goes on with less, and with nothing less left it
 * ends the app. A second end has never been needed.
 */
import { HEARING_WORLD_ID } from './window-hears'

/** How long after its show the window has to draw. One that only waited to be shown mostly draws within a few frames. */
export const DRAW_GRACE_MS = 500
/** The time between two questions, and what a new graphics process has to draw. */
export const DRAW_AGAIN_MS = 2_000
/** One question waits no longer than this for its answer. */
export const DRAW_ANSWER_MS = 1_000
/** So often the page is asked at most. */
export const MAX_ASKS = 5
/** A page loaded less than this ago has not had its time to draw: one that window-hears.ts has loaded again, say. */
export const YOUNG_PAGE_MS = 2_000

/** What the page says: 'empty' is visible, loaded long enough and nothing drawn since. */
const WORDS = ['drawn', 'hidden', 'young', 'empty'] as const
type PageSays = (typeof WORDS)[number]

/** Run in the page, in a world of its own. */
export const DRAWN_CODE = `performance.getEntriesByType('paint').length > 0 ? 'drawn' : document.visibilityState !== 'visible' ? 'hidden' : performance.now() < ${YOUNG_PAGE_MS} ? 'young' : 'empty'`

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

/** Undefined where the page does not answer in time, or in no word this knows. */
async function askPage(win: DrawWindow): Promise<PageSays | undefined> {
  let limit: NodeJS.Timeout | undefined
  try {
    const answer = await Promise.race([
      win.webContents.executeJavaScriptInIsolatedWorld(HEARING_WORLD_ID, [{ code: DRAWN_CODE }]),
      new Promise<undefined>((resolve) => { limit = setTimeout(() => resolve(undefined), DRAW_ANSWER_MS) }),
    ])
    return WORDS.find((word) => word === answer)
  } catch {
    return undefined
  } finally {
    clearTimeout(limit)
  }
}

/** Called once, when the window has been shown without the word. Never throws, and is over within MAX_ASKS questions. */
export async function drawAfterShow(win: DrawWindow, deps: FirstDrawDeps): Promise<void> {
  if (deps.platform !== 'win32') return
  const gone = (): boolean => win.isDestroyed() || win.webContents.isDestroyed()
  let ended = false
  for (let asked = 0; asked < MAX_ASKS; asked++) {
    await wait(asked === 0 ? DRAW_GRACE_MS : DRAW_AGAIN_MS)
    if (gone()) return
    const says = await askPage(win)
    if (gone()) return
    if (says === 'drawn') {
      if (ended) deps.log('[window] the page draws since the graphics process was ended')
      return
    }
    if (says !== 'empty') continue
    if (ended) {
      deps.warn('[window] the page still draws nothing after the graphics process was ended')
      return
    }
    try {
      const pid = deps.graphicsProcess()
      if (pid === undefined) {
        deps.warn('[window] the page is loaded and has drawn nothing, and there is no graphics process to end')
        return
      }
      deps.warn('[window] the page is loaded and has drawn nothing: the graphics process is ended and a new one starts by itself')
      ended = true
      deps.end(pid)
    } catch (err) {
      // It ended by itself meanwhile: a new one starts all the same.
      if ((err as NodeJS.ErrnoException)?.code === 'ESRCH') continue
      deps.warn(`[window] the page is loaded and has drawn nothing, and the graphics process could not be ended: ${(err as Error)?.message ?? err}`)
      return
    }
  }
  deps.warn(`[window] whether the page has drawn is not known${ended ? ' since the graphics process was ended' : ''}: it did not say in ${MAX_ASKS} questions`)
}
