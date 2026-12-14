// The sidebar's menus (2.1.3-beta.38, lane MENU38: one menu). Each is a pure
// function of plain values that returns its entries; the sidebar mounts the
// one menu part (ui/ItemMenu.tsx) with them while the menu is open, and the
// menu pins (tests/unit/renderer/menu-pins.test.tsx) read them by their
// number in the lane's inventory.
import { asks, MENU_WORDS } from '../ui/menuWords'
import type { MenuEntry, MenuItem } from '../ui/ItemMenu'

/** Compact view, the sidebar's one setting of its own, ticked while it is
 *  on. It is on the sidebar's own menu (6) and in Settings (Compact sidebar),
 *  and on no row's menu: a row's menu is about its row. */
export const compactViewItem = (compact: boolean, flip: () => void): MenuItem =>
  ({ id: 'compact', label: MENU_WORDS.compactView, check: compact, run: flip, testId: 'menu-compact-view' })

/** 6 The sidebar's own menu: its empty space, its icon rail and its top strip. */
export const sidebarMenu = (compact: boolean, flip: () => void): MenuEntry[] => [compactViewItem(compact, flip)]

/** 4 The Quick Start heading's: Start all, the action its heading has under
 *  the pointer. Refused while no pin can start, and while rows are ticked
 *  (the one Start for those is the Select button's). */
export const quickStartMenu = (v: { startable: number; picking: boolean; onStartAll?: () => void }): MenuEntry[] => [
  {
    id: 'start-all', label: 'Start all', run: v.onStartAll, testId: 'quick-start-menu-start-all',
    why: !v.onStartAll || v.startable === 0 ? 'Nothing to start' : v.picking ? 'Rows ticked' : null,
  },
]

/** 5 A Running group's heading: Rename… (its name opens for typing) and
 *  Close all (the group's sessions). "Ungrouped" has none: the sidebar's own
 *  answers there. */
export const runningHeadMenu = (v: { onRename: () => void; onCloseAll: () => void }): MenuEntry[] => [
  { id: 'rename', label: asks(MENU_WORDS.rename), run: v.onRename, testId: 'head-menu-rename' },
  { id: 'close', label: 'Close all', red: true, run: v.onCloseAll, testId: 'head-menu-close' },
]

/** 7 A dock row's (Ask Conductor's, the tip's): Hide …, which asks first. */
export const dockRowMenu = (v: { name: string; onHide: () => void }): MenuEntry[] => [
  { id: 'hide', label: asks(`Hide ${v.name}`), run: v.onHide, attrs: { 'ux-id': 'dock-row-menu-hide' } },
]

/** 9 New: what to create, each asking for more (the new config dialog, the
 *  new section's name). */
export const newMenu = (v: { onConfig: () => void; onSection: () => void }): MenuEntry[] => [
  { id: 'config', label: asks('Config'), keys: 'Ctrl+T', run: v.onConfig, testId: 'new-menu-config' },
  { id: 'section', label: asks('Section'), run: v.onSection, testId: 'new-menu-section' },
]
