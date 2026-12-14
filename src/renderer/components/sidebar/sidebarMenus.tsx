// The sidebar's menus (2.1.3-beta.38, lane MENU38: one menu). Each is a pure
// function of plain values that returns its entries; the sidebar mounts the
// one menu part (ui/ItemMenu.tsx) with them while the menu is open, and the
// menu pins (tests/unit/renderer/menu-pins.test.tsx) read them by their
// number in the lane's inventory.
import { MENU_WORDS } from '../ui/menuWords'
import type { MenuEntry, MenuItem } from '../ui/ItemMenu'

/** Compact view, the sidebar's one setting of its own, ticked while it is
 *  on. It is on the sidebar's own menu (6) and in Settings (Compact sidebar),
 *  and on no row's menu: a row's menu is about its row. */
export const compactViewItem = (compact: boolean, flip: () => void): MenuItem =>
  ({ id: 'compact', label: MENU_WORDS.compactView, check: compact, run: flip, testId: 'menu-compact-view' })

/** 6 The sidebar's own menu: its empty space, its icon rail and its top strip. */
export const sidebarMenu = (compact: boolean, flip: () => void): MenuEntry[] => [compactViewItem(compact, flip)]
