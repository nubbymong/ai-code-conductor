// What of an element shows on the page, and what it says. A part can lie
// outside a box above it that clips: the status strip draws a reset time whole
// or leaves it on a second line, which its row clips, with no ellipsis.
'use strict'

/** Run in the page on one element: `box` is where its parts show, taken
 *  together (null where none does), and `cut` whether any of its words do not
 *  all show, by an ellipsis or by a clip. Self-contained: the page gets this
 *  function's text alone. */
function shownOf(el) {
  const NEAR = 1
  const clips = (value) => value !== 'visible'
  /** The part of a box that no box above `from` clips away, or null. */
  const within = (rect, from) => {
    let { left, top, right, bottom } = rect
    for (let n = from; n; n = n.parentElement) {
      const style = getComputedStyle(n)
      // Neither has a box that clips.
      if (style.display === 'contents' || style.display === 'inline') continue
      const r = n.getBoundingClientRect()
      if (clips(style.overflowX)) { left = Math.max(left, r.left); right = Math.min(right, r.right) }
      if (clips(style.overflowY)) { top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom) }
    }
    return right > left && bottom > top ? { left, top, right, bottom } : null
  }
  const all = [el, ...el.querySelectorAll('*')]
  const parts = all.slice(1)
    .map((n) => [n.getBoundingClientRect(), n.parentElement])
    .filter(([r]) => r.width && r.height)
    .map(([r, from]) => within(r, from))
    .filter(Boolean)
  const cutWords = (node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return [...range.getClientRects()].filter((r) => r.width && r.height).some((r) => {
      const seen = within(r, node.parentElement)
      return !seen || seen.left > r.left + NEAR || seen.right < r.right - NEAR || seen.top > r.top + NEAR || seen.bottom < r.bottom - NEAR
    })
  }
  const words = all.flatMap((n) => [...n.childNodes]).filter((n) => n.nodeType === Node.TEXT_NODE && n.data.trim())
  const x = Math.min(...parts.map((r) => r.left))
  const y = Math.min(...parts.map((r) => r.top))
  return {
    box: parts.length ? { x, y, width: Math.max(...parts.map((r) => r.right)) - x, height: Math.max(...parts.map((r) => r.bottom)) - y } : null,
    cut: all.some((n) => getComputedStyle(n).textOverflow === 'ellipsis' && n.scrollWidth > n.clientWidth + NEAR) || words.some(cutWords),
  }
}

/** Run in the page on one element: its name, and what it says under a resting
 *  pointer, each as one line of words. A title of two lines (an account's
 *  address, then what a press does) stays two things: the check for private
 *  text reads a string with its line ends taken out. Self-contained too. */
function saidOf(el) {
  const line = (words, most) => (words || '').replace(/\s+/g, ' ').trim().slice(0, most)
  const titled = el.closest('[title]')
  return {
    name: line(el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('placeholder') || el.textContent, 160),
    title: line(el.getAttribute('title') || (titled && titled.getAttribute('title')), 200),
  }
}

module.exports = { shownOf, saidOf }
