/**
 * The window's motion state (#555; plan 2.1.3-beta.32, L1.1, D15 and D58).
 *
 * One mark on the page, from the window's own visibility and focus events
 * (no IPC), on the root element as `data-window-motion`:
 *  - `hidden`    the page is hidden: the window is hidden or minimised.
 *                styles.css pauses every animation; nothing is on screen.
 *  - `unfocused` the window is shown without focus (on a second monitor, say).
 *                styles.css sets `animation: none` on the allow-listed loops
 *                and on the three signals that ask for the user, so each shows
 *                its rest state. One-shot entries and the progress signals are
 *                not touched, and a change is still seen.
 *  - absent      shown and focused: everything runs.
 *
 * Focus inside a frame of the page (the canvas, the browser pane) is focus:
 * `document.hasFocus()` answers true for it. The window's `blur` fires when
 * focus moves into such a frame, so every event is read again a moment later,
 * once the focus has landed. A window that loses focus while a frame holds it
 * sends the page no event, and nor does focus that comes back into that frame
 * (it goes to the frame's own window). So while a frame holds focus and the
 * page is shown, the state is read again every second, focused or not, and
 * only then. A read that finds no change writes nothing.
 *
 * App.tsx starts it by importing this module.
 */

export const WINDOW_MOTION_ATTR = 'data-window-motion'

export type WindowMotion = 'hidden' | 'unfocused' | null

/*
 * The census (#555, L1.4): every animation in the renderer that runs more than
 * once is named here, by the selector that sets it. A single run (an entry, an
 * exit, a flash) needs no entry. tests/unit/renderer/motion-census.test.ts
 * fails on any other loop or repeated signal in the stylesheets, and on any
 * animation set as an inline style; window-motion.test.ts holds the `unfocused`
 * rule in styles.css to exactly ALLOWED_LOOPS, TAILWIND_LOOPS and
 * ASKING_SIGNALS.
 *
 * Not the app's, so not here: xterm's cursor blink. Its DOM renderer (used
 * where WebGL is not) sets `1s step-end infinite` on the cursor of the
 * terminal that has focus, and only that one; the WebGL renderer blinks it
 * from a timer. Either stops when the terminal loses focus, so a window
 * without focus has none. tests/e2e/window-motion.spec.ts records it apart
 * from the app's own loops.
 */

/** Loops that run for ever, each only while the thing it marks runs, and each
 *  stopped while the window has no focus. */
export const ALLOWED_LOOPS: Readonly<Record<string, string>> = {
  '.rr-host-check': 'the host-check dot, while a check of a kept session is in flight',
  '.indexing-spin': 'the usage index spinner, while the index the user asked for is built',
  '.ob-root .sv-wd-dot': 'the tour art, while the tour is open',
  '.ob-root .sv-caret': 'the tour art, while the tour is open',
  // 2.1.3-beta.33 (lane SB, review round 2): mockup v8's starting row.
  '.q2-row[data-starting] .q2-line > i': 'the line under a saved row, while a session of it is on its way (attaching or restarting)',
}

/** Tailwind's endless utilities. Each use is a spinner or a dot shown while an
 *  operation the user started runs, or while a page the user opened loads;
 *  the census test lists every use by file. Only the plain class: the rule's
 *  selectors match no variant (`motion-safe:animate-spin`), no important mark
 *  and no other animate utility (bounce, an arbitrary or a custom one), so
 *  the census fails on each of those. */
export const TAILWIND_LOOPS: readonly string[] = ['.animate-pulse', '.animate-ping', '.animate-spin']

/** Signals that ask for the user, with their pulse count: they pulse when they
 *  start, rest while the window has no focus, and pulse again when it returns
 *  (D58). */
export const ASKING_SIGNALS: Readonly<Record<string, number>> = {
  '.attention-pulse-bg': 3,
  '.footer-update-pulse': 3,
  '.browser-page-waiting': 3,
  // planning #553 (lane L19): the needs-you icon of a tab's toast.
  '.tab-toast-beat': 3,
  // 2.1.3-beta.33 (lane V3): the title bar's Services dot while a session
  // helper needs the user (Services v3 and mockup v8: the amber dot alone).
  '.cap-part[data-needs] .cap-dot': 3,
}

/** Signals that report progress, with their run count: they run once each
 *  time their cause starts, end on their rest state and hold it, and a change
 *  of focus never starts them again (D58). */
export const PROGRESS_SIGNALS: Readonly<Record<string, number>> = {
  '.insights-pulse-dot': 3,
  '.statusline-pending-track::after': 6,
  '.browser-loading-pulse': 3,
  // 2.1.3-beta.33 (lane V3): the grey dot of a title-bar or tab-header part
  // while its state is read (mockup v8's wait dot).
  '.cap-part[data-s="wait"] .cap-dot': 4,
}

/** The state the page is in now. */
export function readWindowMotion(doc: Document): WindowMotion {
  if (doc.visibilityState === 'hidden') return 'hidden'
  if (!doc.hasFocus()) return 'unfocused'
  return null
}

/** Puts `state` on the root element, or takes the mark off. */
export function applyWindowMotion(doc: Document, state: WindowMotion): void {
  const root = doc.documentElement
  if (state === null) {
    if (root.hasAttribute(WINDOW_MOTION_ATTR)) root.removeAttribute(WINDOW_MOTION_ATTR)
  } else if (root.getAttribute(WINDOW_MOTION_ATTR) !== state) {
    root.setAttribute(WINDOW_MOTION_ATTR, state)
  }
}

/** How long after an event the state is read, so focus moving into a frame
 *  has landed. */
export const SETTLE_MS = 50
/** How often the state is read while a frame of the page holds focus. */
export const FRAME_FOCUS_RECHECK_MS = 1000

function frameHoldsFocus(doc: Document): boolean {
  const el = doc.activeElement
  if (!el) return false
  const tag = el.tagName
  return tag === 'IFRAME' || tag === 'WEBVIEW' || tag === 'FRAME'
}

let stopCurrent: (() => void) | null = null

/**
 * Starts marking `doc` from `win`'s events, once; a second call answers the
 * first one's stop. Answers a stop that removes the listeners and the mark.
 */
export function startWindowMotion(doc: Document = document, win: Window = window): () => void {
  if (stopCurrent) return stopCurrent
  let settleTimer: ReturnType<typeof setTimeout> | null = null
  let frameTimer: ReturnType<typeof setInterval> | null = null

  const update = (): void => {
    applyWindowMotion(doc, readWindowMotion(doc))
    // Not gated on focus: focus that comes back into the frame sends no event.
    const watchFrame = !doc.hidden && frameHoldsFocus(doc)
    if (watchFrame && !frameTimer) {
      frameTimer = setInterval(update, FRAME_FOCUS_RECHECK_MS)
    } else if (!watchFrame && frameTimer) {
      clearInterval(frameTimer)
      frameTimer = null
    }
  }
  const onEvent = (): void => {
    // Now, for the plain case, and again once a move into a frame has landed.
    update()
    if (settleTimer) clearTimeout(settleTimer)
    settleTimer = setTimeout(() => {
      settleTimer = null
      update()
    }, SETTLE_MS)
  }

  win.addEventListener('focus', onEvent)
  win.addEventListener('blur', onEvent)
  win.addEventListener('pageshow', onEvent)
  doc.addEventListener('visibilitychange', onEvent)
  doc.addEventListener('focusin', onEvent)
  update()

  const stop = (): void => {
    win.removeEventListener('focus', onEvent)
    win.removeEventListener('blur', onEvent)
    win.removeEventListener('pageshow', onEvent)
    doc.removeEventListener('visibilitychange', onEvent)
    doc.removeEventListener('focusin', onEvent)
    if (settleTimer) clearTimeout(settleTimer)
    if (frameTimer) clearInterval(frameTimer)
    settleTimer = null
    frameTimer = null
    applyWindowMotion(doc, null)
    if (stopCurrent === stop) stopCurrent = null
  }
  stopCurrent = stop
  return stop
}

// The renderer's one start (App.tsx imports this module for it). A page with
// no document (a unit test in node) starts nothing.
if (typeof document !== 'undefined' && typeof window !== 'undefined') startWindowMotion()
