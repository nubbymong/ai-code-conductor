/**
 * A click with no key and no mouse before it, as a screen reader presses a link: the browser
 * marks it trusted, one a script makes not. Both scripts run in the app's own isolated world.
 */

/** Keeps when the document last had a trusted click. Installed once a document. */
export const CLICK_WATCH = `(() => {
  if (window.__aiccClicks) return
  const state = { at: null }
  window.__aiccClicks = state
  window.addEventListener('click', (e) => { if (e.isTrusted === true) state.at = e.timeStamp }, true)
})()`

/** How long ago, in milliseconds, that click was; null where there is none.
 *  It is read once, so one click lets nothing else through. */
export const CLICK_TAKE = `(() => {
  const state = window.__aiccClicks
  if (!state || state.at === null) return null
  const age = performance.now() - state.at
  state.at = null
  return age
})()`
