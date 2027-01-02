/**
 * Viewport-aware placement for the `position: fixed` context menus.
 *
 * Those menus render at the raw pointer coordinates. That is fine until the
 * menu is taller than the space below the click -- then its lower items sit off
 * the bottom of the window and are simply unreachable, with nothing to scroll.
 * The session menu hit this first because it is the tallest and keeps growing
 * (#605 added a Watchdog auto-retry block, and the Switch Account list expands
 * inline to one row per account).
 *
 * Two things have to happen, and BOTH are needed: reposition so the menu fits
 * where it can, and cap its height so that when it cannot fit anywhere it
 * scrolls instead of overflowing. Repositioning alone still loses items on a
 * short window; a cap alone leaves the menu pinned to a click near the bottom
 * with only a sliver of room.
 */

export interface MenuPlacementInput {
  /** Pointer coordinates the menu was opened at. */
  x: number
  y: number
  /** The menu's natural size. Height should be scrollHeight -- the FULL content
   *  height -- so a menu already capped by a previous pass is not measured at
   *  its capped size and then progressively shrunk. */
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
  /** Gap kept between the menu and the window edge. */
  margin?: number
  /** A menu opened with almost no room below is LIFTED so at least this much
   *  fits, rather than capped to a sliver. Gives way on a window shorter than
   *  itself -- a floor that can overflow the screen would be this module's own
   *  bug. */
  minHeight?: number
}

export interface MenuPlacement {
  left: number
  top: number
  /** Room from `top` down to the bottom margin. Apply with `overflow-y: auto`:
   *  where the menu is shorter than this it simply does not scroll. */
  maxHeight: number
}

export function placeMenu({
  x,
  y,
  width,
  height,
  viewportWidth,
  viewportHeight,
  margin = 8,
  minHeight = 120,
}: MenuPlacementInput): MenuPlacement {
  // --- horizontal: prefer the click point, flip to its left, then clamp ---
  let left = x
  if (x + width > viewportWidth - margin) {
    const flipped = x - width
    left = flipped >= margin ? flipped : viewportWidth - margin - width
  }
  if (left < margin) left = margin

  // --- vertical: choose `top` first; the cap then follows from it ---
  const spaceBelow = viewportHeight - margin - y
  const spaceAbove = y - margin

  let top: number
  if (height <= spaceBelow) top = y // fits below the pointer
  else if (height <= spaceAbove) top = y - height // fits above, bottom edge on the pointer
  else if (spaceBelow >= spaceAbove) top = y // fits neither: take the roomier side
  else top = margin

  // Room from `top` to the bottom margin IS the cap, so `top + maxHeight` can
  // never leave the window whatever the branch above chose.
  const roomFrom = (t: number) => viewportHeight - margin - t
  // Too little room to be usable? Lift the menu instead of capping it to a
  // sliver -- but never above the top margin, and never past what the window
  // can hold at all.
  const floor = Math.min(minHeight, Math.max(0, viewportHeight - margin * 2))
  if (roomFrom(top) < floor) top = viewportHeight - margin - floor
  top = Math.max(margin, top)

  return { left, top, maxHeight: Math.max(0, roomFrom(top)) }
}

export interface MenuUnderInput {
  /** The box of what the menu opens from (its trigger), in the window. */
  anchor: { left: number; top: number; right: number; bottom: number }
  /** The menu's natural size (height: its scrollHeight, as placeMenu). */
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
  /** Gap kept between the menu and the window edge. */
  margin?: number
  /** Gap kept between the menu and its anchor. */
  gap?: number
  /** As placeMenu's: a menu left almost no room is lifted, not capped to a sliver. */
  minHeight?: number
}

/**
 * A menu opened from an element (2.1.3-beta.38, the one menu part,
 * ui/ItemMenu.tsx): under it, its left edge on the element's (or its right
 * edge on the element's right, where it would run off the right side); over
 * it when there is no room below and there is room above; where it fits on
 * neither side, on the roomier one with a height cap, so it scrolls. Then
 * the same clamp as placeMenu: never closer than `margin` to an edge, at any
 * window size.
 */
export function placeMenuUnder({ anchor, width, height, viewportWidth, viewportHeight, margin = 8, gap = 4, minHeight = 120 }: MenuUnderInput): MenuPlacement {
  let left = anchor.left
  if (left + width > viewportWidth - margin) left = anchor.right - width
  left = Math.max(margin, Math.min(left, viewportWidth - margin - width))

  const below = anchor.bottom + gap
  const spaceBelow = viewportHeight - margin - below
  const spaceAbove = anchor.top - gap - margin
  let top: number
  let room: number
  if (height <= spaceBelow) { top = below; room = spaceBelow }
  else if (height <= spaceAbove) { top = anchor.top - gap - height; room = height }
  else if (spaceBelow >= spaceAbove) { top = below; room = spaceBelow }
  else { top = margin; room = spaceAbove }
  // Too little room to be usable: lifted, as placeMenu lifts. An anchor near
  // or past an edge leaves no room on either side: the menu stays inside the
  // window all the same.
  const floor = Math.min(minHeight, height, Math.max(0, viewportHeight - margin * 2))
  if (room < floor) { top = viewportHeight - margin - floor; room = floor }
  top = Math.max(margin, Math.min(top, viewportHeight - margin))
  return { left, top, maxHeight: Math.max(0, Math.min(room, viewportHeight - margin - top)) }
}

export interface MenuSideInput {
  /** The box of the item the layer opens from, and of the menu it is in. */
  item: { top: number }
  menu: { left: number; right: number }
  /** The layer's natural size (height: its scrollHeight, as placeMenu). */
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
  /** Gap kept between the layer and the window edge. */
  margin?: number
  /** Gap kept between the layer and the menu. */
  gap?: number
}

/**
 * A menu's layer to the side (2.1.3-beta.38, ui/ItemMenu.tsx: Switch
 * account's accounts): beside the menu, on its right where it fits, else on
 * its left, else against the window's edge; its top on its item's, lifted
 * so it ends inside the window; capped, so it scrolls, where the window is
 * shorter than it. Never nearer than `margin` to an edge.
 */
export function placeMenuSide({ item, menu, width, height, viewportWidth, viewportHeight, margin = 8, gap = 2 }: MenuSideInput): MenuPlacement {
  let left = menu.right + gap
  if (left + width > viewportWidth - margin) {
    const flipped = menu.left - gap - width
    left = flipped >= margin ? flipped : viewportWidth - margin - width
  }
  left = Math.max(margin, left)
  let top = Math.min(item.top, viewportHeight - margin - height)
  top = Math.max(margin, top)
  return { left, top, maxHeight: Math.max(0, viewportHeight - margin - top) }
}
