// How an open menu, portalled onto document.body and fixed beside what it
// opened from (its anchor: a "..." trigger, a line), meets scrolling and
// resizing (2.1.3-beta.37, lane MENU).
//
// The menus closed on ANY scroll anywhere in the window (a capture listener on
// window that never looked at what scrolled) and on any resize. A press on
// "..." while something else in the window scrolled -- the tab strip's smooth
// reveal, the sidebar bringing a row into view, a layout clamp -- flashed the
// menu and lost it. The rule now is the one the account identity editor
// (settings/accounts/IdentityEditor.tsx) already kept:
//  - a user's scroll outside the menu (the wheel, a touch drag) closes it: the
//    user has moved on;
//  - any other scroll, and a resize, place it again from its anchor, and close
//    it only when the anchor is gone or out of view;
//  - a scroll inside the menu is its own.
// Escape, Tab, an outside mousedown and unmount stay each menu's own.
//
// The looking (the anchor's box and its clipping ancestors' boxes: a layout
// read) runs once per animation frame however many scrolls and resizes came
// in it. A terminal streaming output scrolls its viewport about once a frame,
// and each of those scrolls reaches this window listener; the frame callback
// runs after the frame's scroll events and before it is painted, so a menu
// never shows a frame late.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

const clips = (overflow: string) => overflow === 'hidden' || overflow === 'auto' || overflow === 'scroll' || overflow === 'clip' || overflow === 'overlay'

/**
 * Whether `el` can still be seen: in the document, with a box, and not wholly
 * outside the window or outside the visible part of a box that clips it (an
 * ancestor whose overflow is not visible, up to a fixed box, which only the
 * window clips).
 */
export function anchorInView(el: Element | null | undefined): boolean {
  if (!el || !el.isConnected) return false
  const r = el.getBoundingClientRect()
  if (r.width <= 0 && r.height <= 0) return false
  let top = 0
  let left = 0
  let bottom = window.innerHeight
  let right = window.innerWidth
  let style = getComputedStyle(el)
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement && style.position !== 'fixed'; p = p.parentElement) {
    style = getComputedStyle(p)
    const x = clips(style.overflowX)
    const y = clips(style.overflowY)
    if (!x && !y) continue
    const b = p.getBoundingClientRect()
    if (x) { left = Math.max(left, b.left); right = Math.min(right, b.right) }
    if (y) { top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom) }
  }
  return r.bottom > top && r.top < bottom && r.right > left && r.left < right
}

/**
 * Hold an open menu to its anchor while it is open (the rule above). `place`
 * puts it again from the anchor as it is now; `close` closes it. Both, and
 * `anchor`, are read when an event comes, so they need not be stable.
 */
export function useMenuFollowsAnchor(
  open: boolean,
  menuRef: RefObject<HTMLElement | null>,
  follow: { anchor: () => Element | null | undefined; place: () => void; close: () => void },
): void {
  const latest = useRef(follow)
  useLayoutEffect(() => { latest.current = follow })
  useEffect(() => {
    if (!open) return
    const inMenu = (e: Event) => e.target instanceof Node && !!menuRef.current?.contains(e.target)
    const onUserScroll = (e: Event) => { if (!inMenu(e)) latest.current.close() }
    // One look per frame: the events of a frame only ask for it.
    let frame: number | null = null
    const look = () => {
      frame = null
      const { anchor, place, close } = latest.current
      if (!anchorInView(anchor())) { close(); return }
      place()
    }
    const onLayout = (e: Event) => {
      if (frame !== null || inMenu(e)) return
      frame = requestAnimationFrame(look)
    }
    window.addEventListener('scroll', onLayout, true)
    window.addEventListener('resize', onLayout)
    document.addEventListener('wheel', onUserScroll, { capture: true, passive: true })
    document.addEventListener('touchmove', onUserScroll, { capture: true, passive: true })
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onLayout, true)
      window.removeEventListener('resize', onLayout)
      document.removeEventListener('wheel', onUserScroll, { capture: true })
      document.removeEventListener('touchmove', onUserScroll, { capture: true })
    }
  }, [open, menuRef])
}
