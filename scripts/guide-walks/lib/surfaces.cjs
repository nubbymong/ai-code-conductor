// The window's picture holds its own page only. Two things the screen shows
// over it are pages of their own, each a target of the same debugging port: the
// web page in a session (a native view laid over the pane) and Snap's page over
// the whole screen. The recorder photographs each at its own target and puts it
// where the screen has it, reads its text like the window's, and gives a walk's
// pointer and keys to Snap's page where the walk says so.
'use strict'

/** Snap's own page (src/renderer/snap-overlay.html), one for each display. */
const OVERLAY_PAGE = /\/snap-overlay\.html(?:[?#]|$)/
/** A web page of a session is the only page here loaded over http(s). */
const WEB_PAGE = /^https?:/
/** The box of the browser pane that the web page is laid over (WebviewPane.tsx). */
const VIEWPORT = '[data-testid="browser-viewport"]'

/** Every page of the app but `page`. */
const others = (page) => (page.context && page.context().pages ? page.context().pages().filter((p) => p !== page) : [])

/** Snap's page while it covers the screen with its picture up, else null. */
async function overlayOf(page) {
  for (const p of others(page)) {
    if (!OVERLAY_PAGE.test(p.url())) continue
    if (await p.evaluate(() => document.visibilityState === 'visible' && document.body.classList.contains('pictured')).catch(() => false)) return p
  }
  return null
}

/** The web page a session shows now and the box it stands in, or null: a page
 *  that is hidden, or shrunk away behind a window of the app, is not on the
 *  screen. */
async function webPageOf(page) {
  const web = others(page).filter((p) => WEB_PAGE.test(p.url()))
  if (!web.length) return null
  const box = await page.evaluate((css) => {
    const el = document.querySelector(css)
    if (!el || !el.checkVisibility()) return null
    const r = el.getBoundingClientRect()
    // Anything of the app's over the pane takes the view away under it (the
    // view would paint over it otherwise), so what is on top there is the screen.
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    if (top && !el.contains(top)) return null
    return r.width > 1 && r.height > 1 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null
  }, VIEWPORT)
  if (!box) return null
  for (const p of web) {
    const size = await p.evaluate(() => (document.visibilityState === 'visible' ? { width: innerWidth, height: innerHeight } : null)).catch(() => null)
    // The view is the pane's width; a line of the app's own can cut its foot.
    if (size && Math.abs(size.width - box.width) <= 1 && size.height > 1 && size.height <= box.height + 1) return { page: p, box }
  }
  return null
}

/** The text the web page on screen shows, or '' where none is. */
async function webTextOf(page) {
  const web = await webPageOf(page)
  if (!web) return ''
  return web.page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '')
}

/** One picture of another page of the same app as `window`, as base64. Its
 *  debugger session is kept. */
const sessions = new WeakMap()
async function shotOf(window, page, how) {
  let session = sessions.get(page)
  if (!session) {
    session = await window.context().newCDPSession(page)
    sessions.set(page, session)
  }
  return (await session.send('Page.captureScreenshot', how)).data
}

/** `layers` ({ data as base64, x, y }, in the picture's own pixels) drawn over
 *  the picture `base`, as one picture of the kind `mime`. It is drawn in the
 *  window's page, as the recorder's other pictures are worked on. */
async function laid(page, base, layers, mime) {
  const data = await page.evaluate(async ([under, over, kind]) => {
    const image = (b64) => createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]))
    const bitmap = await image(under)
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const g = canvas.getContext('2d')
    g.drawImage(bitmap, 0, 0)
    for (const layer of over) g.drawImage(await image(layer.data), layer.x, layer.y)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: kind, quality: kind === 'image/webp' ? 0.8 : 0.92 })).arrayBuffer())
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
    return btoa(s)
  }, [base, layers, mime])
  return Buffer.from(data, 'base64')
}

module.exports = { others, overlayOf, webPageOf, webTextOf, shotOf, laid }
