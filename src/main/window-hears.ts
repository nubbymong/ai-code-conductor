/**
 * Does the app's window hear a key or a click? Asked once at each start of its page, on Windows (issue 816, ADR-064 point 3 as amended).
 *
 * THE FAULT: now and then on Windows (from once in several thousand starts to a few in a thousand, by version) the window draws and its page runs, and
 * no key and no click ever reaches the page. They are lost inside Chromium, between the browser process and the page's. Only loading the page again
 * frees such a window.
 *
 * WHAT IS DONE: the question the page asks before it reads its config (setup:windowHears) waits for this check, so no config is read and no tab is open
 * or starting: a page loaded again here loses nothing. Main sends the page a key that has no meaning (F24, down and up) and asks the page,
 * in a world of its own that the app's code cannot see, whether one came. The answer is there within milliseconds of the page's first frame.
 * Only a page that is drawn, visible and answering, and that got none of ROUNDS_TO_BE_SURE keys, each with its own time to come, is loaded again,
 * at most MAX_RELOADS times in a row. In every other case (a page that has not drawn, that does not answer, an error) nothing is judged, and the
 * page has its answer LIMIT_MS after its question at the latest. Only while the window is shown and its page has drawn nothing at all does that time not
 * run: first-draw.ts brings such a page back a few seconds after the show, and one brought back may still hear nothing, so its keys are counted then.
 * The answer comes EMPTY_LIMIT_MS after the question even where the page stays empty.
 *
 * In the page the key goes no further than the check's own listener. One listener of the app is set up before that one and hears the key first, the
 * shortcuts' capture listener on the window (useKeyboardShortcuts): it has no shortcut for F24, and at a start the user's own shortcuts are not read
 * yet. The check's listener goes away LISTENER_STAYS_MS after a key was heard, so a real F24 of the user's is theirs.
 */
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { logInfo, logWarn } from './debug-logger'
import { appWindowSender } from './ipc/trusted-sender'

/** The key: it exists (so Chromium sends it), no keyboard has it by default and nothing in the app answers to it. */
export const HEARING_KEY = 'F24'
/** The check's own world in the page (0 is the page's, 999 the preload's; 1 and 2 are read with in the account pages). */
export const HEARING_WORLD_ID = 816
/** The time one key has to come before the next is sent. */
export const ROUND_MS = 100
/** So many keys, each sent to a page that was drawn and visible, and none came: the window does not hear. */
export const ROUNDS_TO_BE_SURE = 10
/** The page's first question is held no longer than this for one check. */
export const LIMIT_MS = 5_000
/** The same where the window is shown and its page has drawn nothing: longer than first-draw.ts asks and waits. */
export const EMPTY_LIMIT_MS = 20_000
/** Loaded again at most so many times in a row. */
export const MAX_RELOADS = 2
/** The old page's question waits this long for the new page's, and is then answered: a load that never came must not leave the page waiting. */
export const RELOAD_WAIT_MS = 5_000
/** The listener stays this long after a key was heard: the key's own release, and one sent just before, end there too. */
export const LISTENER_STAYS_MS = 1_000

/** What the page says of itself. */
export interface HearingAnswer {
  /** A key or a click has come, the check's or the user's. */
  heard: boolean
  /** The page has drawn and is visible: before that Chromium drops keys in a healthy window too. */
  drawn: boolean
  /** The page is visible and has drawn nothing since it was loaded. */
  empty: boolean
}

/**
 * The code run in the page: the listener is set up the first time; the answer comes at the first key heard, or after `waitMs`.
 * It is a text, not a function turned into one: the build may rename what a function holds.
 */
export function hearingCode(waitMs: number): string {
  return `(() => {
  const w = window
  if (!w.__hearing) {
    const s = w.__hearing = { heard: false, told: null }
    const types = ['keydown', 'keyup', 'pointerdown', 'pointermove']
    const on = (e) => {
      if (!e.isTrusted) return
      if (e.key === '${HEARING_KEY}') { e.stopImmediatePropagation(); e.preventDefault() }
      if (s.heard) return
      s.heard = true
      setTimeout(() => { for (const t of types) w.removeEventListener(t, on, true) }, ${LISTENER_STAYS_MS})
      if (s.told) s.told()
    }
    for (const t of types) w.addEventListener(t, on, true)
  }
  const s = w.__hearing
  const say = () => {
    const visible = document.visibilityState === 'visible', painted = performance.getEntriesByType('paint').length > 0
    return { heard: s.heard, drawn: visible && painted, empty: visible && !painted }
  }
  if (s.heard || ${waitMs} === 0) return say()
  return new Promise((resolve) => {
    const t = setTimeout(() => { s.told = null; resolve(say()) }, ${waitMs})
    s.told = () => { s.told = null; clearTimeout(t); resolve(say()) }
  })
})()`
}

function answerOf(value: unknown): HearingAnswer | null {
  if (!value || typeof value !== 'object') return null
  const v = value as { heard?: unknown; drawn?: unknown; empty?: unknown }
  return typeof v.heard === 'boolean' && typeof v.drawn === 'boolean' && typeof v.empty === 'boolean' ? { heard: v.heard, drawn: v.drawn, empty: v.empty } : null
}

/** The part of the app's window the check uses. */
export interface HearingWindow {
  isDestroyed(): boolean
  isVisible(): boolean
  webContents: {
    isDestroyed(): boolean
    executeJavaScriptInIsolatedWorld(worldId: number, scripts: Array<{ code: string }>): Promise<unknown>
    sendInputEvent(event: { type: 'keyDown' | 'keyUp'; keyCode: string }): void
    reload(): void
  }
}

export interface HearingDeps {
  platform: NodeJS.Platform
  getWindow: () => HearingWindow | null
  /** A clock that only goes forward: the limit is measured with it, and the computer's own clock can be set back at any moment. */
  now: () => number
  /** Runs `fn` after `ms`; the answer takes it back. */
  after: (ms: number, fn: () => void) => () => void
  info: (line: string) => void
  warn: (line: string) => void
}

export interface WindowHearing {
  /** Before the page's first question is answered. Never throws. A page that is being loaded again is not answered before the new one has asked. */
  beforeFirstAnswer: () => Promise<void>
}

export function createWindowHearing(deps: HearingDeps): WindowHearing {
  /** The check under way: a page that asks twice shares it. True: the page is being loaded again. */
  let current: Promise<boolean> | null = null
  /** The questions of a page that is being loaded again. */
  let held: Array<() => void> = []
  let reloads = 0

  /** `work`, or undefined when it failed or took longer than `ms`. */
  function within<T>(ms: number, work: Promise<T>): Promise<T | undefined> {
    return new Promise((resolve) => {
      const cancel = deps.after(Math.max(0, ms), () => resolve(undefined))
      work.then((v) => { cancel(); resolve(v) }, () => { cancel(); resolve(undefined) })
    })
  }

  async function check(): Promise<boolean> {
    const win = deps.getWindow()
    if (!win || win.isDestroyed()) return false
    const page = win.webContents
    const startedAt = deps.now()
    let until = startedAt + LIMIT_MS
    const left = (): number => until - deps.now()
    const ask = async (waitMs: number): Promise<HearingAnswer | null> => {
      const answer = answerOf(await within(left(), page.executeJavaScriptInIsolatedWorld(HEARING_WORLD_ID, [{ code: hearingCode(waitMs) }])))
      if (answer?.empty && !win.isDestroyed() && win.isVisible()) until = Math.min(startedAt + EMPTY_LIMIT_MS, deps.now() + LIMIT_MS)
      return answer
    }
    let sent = 0
    let sure = 0
    let answer = await ask(0)
    while (answer && !answer.heard && sure < ROUNDS_TO_BE_SURE && left() > 0) {
      if (win.isDestroyed() || page.isDestroyed()) return false
      // Counted only where the page was drawn, visible and shown BEFORE its key was sent.
      const counts = answer.drawn && win.isVisible()
      page.sendInputEvent({ type: 'keyDown', keyCode: HEARING_KEY })
      page.sendInputEvent({ type: 'keyUp', keyCode: HEARING_KEY })
      sent++
      answer = await ask(ROUND_MS)
      if (answer && !answer.heard && counts) sure++
    }
    const took = Math.round(deps.now() - startedAt)
    if (answer?.heard) {
      deps.info(`[window] the page hears keys: ${took} ms after its first question, ${sent} sent${reloads > 0 ? `, loaded again ${reloads} time(s)` : ''}`)
      reloads = 0
      return false
    }
    if (sure < ROUNDS_TO_BE_SURE) {
      deps.info(`[window] whether the page hears keys is not known: ${took} ms, ${sent} sent, ${sure} of them to a drawn page`)
      return false
    }
    if (reloads >= MAX_RELOADS) {
      deps.warn(`[window] the page still hears no key after it was loaded again ${reloads} time(s)`)
      return false
    }
    if (win.isDestroyed() || page.isDestroyed()) return false
    reloads++
    deps.warn(`[window] the page is drawn and heard none of ${sure} keys in ${took} ms: it is loaded again (${reloads} of ${MAX_RELOADS})`)
    page.reload()
    return true
  }

  return {
    beforeFirstAnswer: async () => {
      if (deps.platform !== 'win32') return
      // A page asks: the one loaded before it is gone, and its question can end.
      if (!current) for (const go of held.splice(0)) go()
      if (!current) {
        const mine: Promise<boolean> = check()
          .catch((err) => {
            deps.warn(`[window] the check whether the page hears keys failed: ${(err as Error)?.message ?? err}`)
            return false
          })
          .finally(() => { if (current === mine) current = null })
        current = mine
      }
      if (!(await current)) return
      await new Promise<void>((resolve) => {
        const cancel = deps.after(RELOAD_WAIT_MS, resolve)
        held.push(() => { cancel(); resolve() })
      })
    },
  }
}

/** The check for the app's own window, as the first question's handler takes it: a question of any other page is not held. */
export function windowHearing(getWindow: () => BrowserWindow | null): (event: IpcMainInvokeEvent) => Promise<void> {
  const fromAppWindow = appWindowSender(getWindow)
  const hearing = createWindowHearing({
    platform: process.platform,
    getWindow,
    now: () => performance.now(),
    after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t) },
    info: logInfo,
    warn: logWarn,
  })
  return async (event) => { if (fromAppWindow(event)) await hearing.beforeFirstAnswer() }
}
