/**
 * click-watch.ts: a click the account view's page was given with no key and no
 * mouse press before it, as a screen reader or Voice Access presses a link.
 * The browser marks such a click trusted; one a script makes it does not. Both
 * scripts run in the app's own isolated world, so no script of the page reads
 * or changes what they hold.
 */

/** Keeps when the document last had a trusted click. Installed once a document. */
export const CLICK_WATCH = `(() => {
  if (window.__aiccClicks) return
  const state = { at: null }
  window.__aiccClicks = state
  window.addEventListener('click', (e) => { if (e.isTrusted === true) state.at = performance.now() }, true)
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
