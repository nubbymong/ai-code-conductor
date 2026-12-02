import { useEffect } from 'react'
import { create } from 'zustand'
import type { ViewType } from '../types/views'

/**
 * When may a NATIVE pane paint?
 *
 * The browser pane and the claude.ai account pane are WebContentsViews: the
 * main process paints them above every pixel of HTML, so no CSS stacking can
 * put anything over them -- not a page tab, not a dialog, not the guided tour,
 * not a menu. The renderer therefore hides the view (main detaches it)
 * whenever something must sit on top, and this store is the ONE place that
 * says when that is:
 *
 *  - `activeView` is the active tab in the strip. 'sessions' means a session
 *    tab is showing; any page (Settings, Tokenomics, the Feature Guide, ...)
 *    means a native pane must not paint, or it covers the page. That was the
 *    2026-09-05 report: artifacts opened in the pane, then Settings opened as
 *    a tab, and the artifacts view sat in front of it.
 *  - `overlays` counts the window-level overlays mounted right now -- the
 *    shared dialog backdrop, the guided tour -- each held for exactly as long
 *    as it is mounted. Zero means nothing is on top.
 *  - `menus` counts the menus, context menus and popovers open right now (the
 *    sidebar's session menu with Switch Account on it, the command bar's
 *    popovers, every "..." row menu). The 2026-12-02 report: the session menu
 *    opened beside the artifacts pane was cut off at the pane's edge.
 *
 * A pane is OCCLUDED when any of them says so. They differ in how the pane
 * steps aside (`nativePaneCover`): under a page tab or a dialog it simply
 * hides, as it always has; under a menu alone it puts a still image of itself
 * in its place first, so opening a menu does not blank the page beside it.
 *
 * WebviewPane reads the answer through `useNativePaneCover()` and folds it
 * into the visibility it sends main, the same flag that parks an open until
 * the pane may show. Anything new that takes the whole window registers with
 * `useOccludesNativePanes()`; any menu or popover registers with
 * `useMenuOccludesNativePanes()`, from its own component, for as long as it is
 * open. tests/unit/architecture/menus-register-over-native-panes.test.ts fails
 * a component that draws a menu, popover or backdrop without registering.
 * Session-switching is NOT this store's job: that stays on the `isActive`
 * prop, per session.
 */
interface PaneOcclusionState {
  activeView: ViewType
  overlays: number
  menus: number
  setActiveView: (view: ViewType) => void
  /** Hold the overlay count up by one; returns the release. Releasing twice is a no-op. */
  acquireOverlay: () => () => void
  /** Hold the menu count up by one; returns the release. Releasing twice is a no-op. */
  acquireMenu: () => () => void
}

export const usePaneOcclusionStore = create<PaneOcclusionState>((set) => ({
  activeView: 'sessions',
  overlays: 0,
  menus: 0,
  setActiveView: (activeView) => set({ activeView }),
  acquireOverlay: () => {
    let released = false
    set((s) => ({ overlays: s.overlays + 1 }))
    return () => {
      if (released) return
      released = true
      set((s) => ({ overlays: Math.max(0, s.overlays - 1) }))
    }
  },
  acquireMenu: () => {
    let released = false
    set((s) => ({ menus: s.menus + 1 }))
    return () => {
      if (released) return
      released = true
      set((s) => ({ menus: Math.max(0, s.menus - 1) }))
    }
  },
}))

/**
 * What is on top of the session area right now:
 *  - 'none': nothing; a native pane may paint.
 *  - 'menu': only menus or popovers; the pane shows a still image of itself
 *    while its native view is hidden.
 *  - 'full': a page tab or a window-level overlay; the pane simply hides.
 */
export type NativePaneCover = 'none' | 'menu' | 'full'

type CoverInputs = Pick<PaneOcclusionState, 'activeView' | 'overlays'> & { menus?: number }

/** Pure: what covers the session area (see NativePaneCover). */
export function nativePaneCover(s: CoverInputs): NativePaneCover {
  if (s.activeView !== 'sessions' || s.overlays > 0) return 'full'
  return (s.menus ?? 0) > 0 ? 'menu' : 'none'
}

/** Pure: true when a native pane must not paint. */
export function isNativePaneOccluded(s: CoverInputs): boolean {
  return nativePaneCover(s) !== 'none'
}

/** True while a native pane must not paint (a page tab is active, or an overlay or a menu is up). */
export function useNativePanesOccluded(): boolean {
  return usePaneOcclusionStore((s) => isNativePaneOccluded(s))
}

/** What covers the session area right now (see NativePaneCover). */
export function useNativePaneCover(): NativePaneCover {
  return usePaneOcclusionStore((s) => nativePaneCover(s))
}

/**
 * Hold the "something is on top of the session area" flag for as long as this
 * component is mounted and `active` is true. Register from the overlay's own
 * component so the flag can never outlive it.
 */
export function useOccludesNativePanes(active = true): void {
  useEffect(() => {
    if (!active) return
    return usePaneOcclusionStore.getState().acquireOverlay()
  }, [active])
}

/**
 * The lighter variant for a menu, context menu or popover: hold the menu flag
 * for as long as this component is mounted and `active` is true (pass the
 * menu's own open state when the component stays mounted while closed). The
 * native panes step aside for it with a still image in their place, not a
 * blank. Register from the menu's own component so the flag can never outlive
 * it.
 */
export function useMenuOccludesNativePanes(active = true): void {
  useEffect(() => {
    if (!active) return
    return usePaneOcclusionStore.getState().acquireMenu()
  }, [active])
}
