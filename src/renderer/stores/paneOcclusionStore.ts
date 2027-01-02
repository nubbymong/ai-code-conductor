import { createContext, createElement, useContext, useEffect, useInsertionEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { create } from 'zustand'
import type { ViewType } from '../types/views'

/**
 * When may a NATIVE pane paint?
 *
 * The browser pane and the claude.ai account pane are WebContentsViews: the
 * main process paints them above every pixel of HTML, so no CSS stacking can
 * put anything over them -- not a page tab, not a dialog, not a menu. The renderer therefore hides the view (main detaches it)
 * whenever something must sit on top, and this store is the ONE place that
 * says when that is:
 *
 *  - `activeView` is the active tab in the strip. 'sessions' means a session
 *    tab is showing; any page (Settings, Tokenomics, the Feature Guide, ...)
 *    means a native pane must not paint, or it covers the page. That was the
 *    2026-09-05 report: artifacts opened in the pane, then Settings opened as
 *    a tab, and the artifacts view sat in front of it.
 *  - `overlays` counts the window-level overlays mounted right now -- the
 *    shared dialog backdrop, a dialog or drawer with a backdrop of its own --
 *    each held for exactly as long as it is mounted. Zero means nothing is on
 *    top.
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
 *
 * A registration counts only while what it draws can be seen. Page tabs and
 * sessions stay mounted while another tab shows (display: none), so a drawer
 * or popover left open in one is still mounted after a keyboard tab switch
 * (Ctrl+Tab, Ctrl+1-9); App.tsx marks each kept-mounted tab with
 * `<TabOnScreen>`, and a registration inside a hidden one holds nothing (see
 * TabOnScreen). Keys follow the same rule: useDialogEscape, useFocusTrap,
 * useClickOutside and every hand-written key listener of a layer drawn in a
 * tab hear nothing from a hidden one (useSurfaceOnScreen; the architecture
 * guard holds each listener to it). Which session's pane may paint is
 * NOT this store's job: that stays on the pane's `isActive` prop, per session.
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

type CoverInputs = Pick<PaneOcclusionState, 'activeView' | 'overlays' | 'menus'>

/** Pure: what covers the session area (see NativePaneCover). A pane may paint only when it says 'none'. */
export function nativePaneCover(s: CoverInputs): NativePaneCover {
  if (s.activeView !== 'sessions' || s.overlays > 0) return 'full'
  return s.menus > 0 ? 'menu' : 'none'
}

/** What covers the session area right now (see NativePaneCover). */
export function useNativePaneCover(): NativePaneCover {
  return usePaneOcclusionStore((s) => nativePaneCover(s))
}

/**
 * Is the tab this component is drawn in on screen? True outside every tab:
 * the window-level overlays, the sidebar, the tab strip.
 */
const TabOnScreenContext = createContext(true)

/**
 * Marks a kept-mounted tab's content as on screen or not. App.tsx keeps every
 * open page tab and every session mounted while another tab shows, hidden
 * with display: none, so a drawer, dialog or popover left open in one stays
 * mounted after a keyboard tab switch (Ctrl+Tab, Ctrl+1-9) but can no longer
 * be seen. A registration from inside a hidden tab holds nothing: held, it
 * would blank or freeze the pane in the tab that IS on screen, and park a pane
 * opened there, with nothing in sight to say why. It holds again when its tab
 * comes back. Pass the same condition the tab's display uses. Nested ones
 * combine: a session is on screen only while the session area is too.
 */
export function TabOnScreen({ shown, children }: { shown: boolean; children?: ReactNode }): ReactElement {
  const outer = useContext(TabOnScreenContext)
  return createElement(TabOnScreenContext.Provider, { value: outer && shown }, children)
}

/**
 * One part's say-so for usePageKeep: what it holds as it was last drawn. A render
 * writes it, hidden or not, so it is the part's own current answer.
 */
interface PartHold {
  holds: boolean
}

/**
 * What a page host (components/PageHost.tsx) keeps for the page it holds: whether
 * the page is hidden right now, what its hidden parts owe the page's close, and
 * which parts hold unfinished work (usePageKeep).
 */
interface PageCloseHost {
  /** True from the commit in which React hides the page, not before (see PageCloseScope). */
  hidden: boolean
  owed: Set<{ current: () => void }>
  /** The parts whose effect is set up and say they hold unfinished work (a part-filled form, a running sign-in). */
  kept: Set<PartHold>
  /** The parts whose effects are let go until the show, so what they hold is read from them as they were last drawn: the parts that were there when the page was hidden, and the parts that mount while it is hidden. */
  parked: Set<PartHold>
  /** What was last told through onKept: the page holds work, or not. */
  told: boolean
  /** Does the page hold unfinished work right now? A hidden page runs no effect, so this reads each parked part as it was last drawn. */
  holdsNow: () => boolean
  /** Tell onKept when the page started or stopped holding work, once per change. */
  report: () => void
}
const PageCloseContext = createContext<PageCloseHost | null>(null)

/**
 * Where a page's real close is known. The page host wraps each page in one, OUTSIDE
 * its Activity: a hidden page's effects are all cleaned up, but this part stays, so
 * it can say "hidden" while the cleanups of a hide run (its layout effect is set
 * before them) and settle what a hidden part owes when the page really closes.
 *
 * `shown` is whether the page is on the screen as React sees it: the host passes
 * it false only in the commit that hides the page, one step after the tab left the
 * screen. Until then a part that ends its work, or goes, is a part that ended its
 * work (it is let go, not parked), however it came to end in the very step the
 * page left: a question sent, an account added.
 *
 * `onKept` hears whether the page holds unfinished work (usePageKeep): App opens
 * another page by PINNING a page that does, not by closing it. Said when it
 * changes, and false when the page really closes. A hidden page runs no effect, so
 * it tells nothing while hidden; `onKeptReader` gives App a way to ask what the
 * page holds NOW (null when the page is gone), which App asks when another page
 * opens: work that ended while the page was hidden lets the page go.
 */
export function PageCloseScope({ shown, onKept, onKeptReader, children }: { shown: boolean; onKept?: (holds: boolean) => void; onKeptReader?: (read: (() => boolean) | null) => void; children?: ReactNode }): ReactElement {
  const latestOnKept = useRef(onKept)
  latestOnKept.current = onKept
  const latestReader = useRef(onKeptReader)
  latestReader.current = onKeptReader
  const [host] = useState<PageCloseHost>(() => {
    const h: PageCloseHost = {
      hidden: !shown, owed: new Set(), kept: new Set(), parked: new Set(), told: false,
      holdsNow: () => h.kept.size > 0 || [...h.parked].some((part) => part.holds),
      report: () => {
        const now = h.holdsNow()
        if (now === h.told) return
        h.told = now
        latestOnKept.current?.(now)
      },
    }
    return h
  })
  // Outside the Activity, so these run while the page is hidden too: App can ask at any time.
  useEffect(() => {
    latestReader.current?.(host.holdsNow)
    return () => { latestReader.current?.(null) }
  }, [host])
  // At a show every part sets up again, so what the hide parked goes first
  // (silently: the parts that remain say so in their own set-up, and a part that
  // went while the page was hidden is not among them); the report comes after them.
  useLayoutEffect(() => { host.hidden = !shown; if (shown) host.parked.clear() }, [host, shown])
  useEffect(() => { if (shown) host.report() }, [host, shown])
  useEffect(() => () => {
    // The page really closes: what its hidden parts owe happens now, and it holds nothing.
    const owed = [...host.owed]
    host.owed.clear()
    for (const part of owed) part.current()
    host.kept.clear()
    host.parked.clear()
    host.report()
  }, [host])
  return createElement(PageCloseContext.Provider, { value: host }, children)
}

/**
 * `fn` runs when this component goes away for good, never when its page is only
 * hidden. A page that is not on screen has every effect cleaned up (PageHost), so
 * a cleanup that ENDS something the user started (cancels a sign-in, abandons a
 * setup) must not be a plain one: it would end it the moment the user switched to
 * a session tab. It runs:
 *  - when the component unmounts while its page is on screen (a card that leaves,
 *    the page itself closing);
 *  - when the page closes while the component was hidden with it (its cleanup
 *    was let go at the hide, so the page's close settles it).
 * Not at a hide, and not again when shown. Outside a page (the setup flow's use of
 * the same cards, a dialog in a session) it is a plain unmount effect, so those
 * are unchanged. `fn` is read as it is at that moment, not as it was.
 */
export function usePageCloseEffect(fn: () => void): void {
  const host = useContext(PageCloseContext)
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => {
    host?.owed.delete(latest)
    return () => {
      if (host?.hidden) host.owed.add(latest)
      else latest.current()
    }
  }, [host])
}

/**
 * Runs `fn` when this part itself is taken away, on a hidden page too, and never at a hide: an insertion effect's
 * cleanup, which React runs for a part it deletes (see usePageKeep). For what must not outlive the part on the
 * screen, such as a secret in its field; `fn` touches the part's own nodes only, and sets no state.
 */
export function usePartGoneEffect(fn: () => void): void {
  const latest = useRef(fn)
  latest.current = fn
  useInsertionEffect(() => () => latest.current(), [])
}

/**
 * This part holds UNFINISHED WORK while `holds` is true: a part-filled form, a
 * sign-in that is running. Opening another page does not close a page that
 * holds work (that would lose the form and cancel the sign-in, which several
 * tabs never did): the page is kept as a tab of its own, through the pin, with
 * no dialog (page-tabs.ts, hooks/usePageTabs.ts, PageHost's onKept).
 *
 * Like usePageCloseEffect, it lets go only when the part goes while its page is
 * on screen (or `holds` ends), never at a HIDE: a page the user left for a
 * session is still unfinished. The page's real close lets everything go. Outside
 * a page it does nothing. Say `holds` only for work that would be lost: a field
 * that saves on change, a name that is committed on blur, a search, a filter and
 * a menu hold nothing.
 *
 * A hidden page runs no effect, so work that ends (or begins) while it is hidden
 * is not heard as it happens. The part keeps what it holds as it is drawn, and
 * the page reads that when another page opens (PageCloseScope's onKeptReader),
 * not the value it had when the page was hidden. Two things happen to a part
 * while its page is hidden that no ordinary effect hears, so an insertion
 * effect does (React runs its cleanup when a component is deleted, hidden or
 * not, and does not run it at a hide):
 *  - a part that is REMOVED is let go at once. A part that finishes its work
 *    finishes by being removed (the add panel closes, the dialog goes), so
 *    without this the page it left stayed counted and the next page pinned it;
 *  - a part that MOUNTS is counted at once, as drawn (a sign-in card that begins
 *    while the user looks at a session), and its own effect takes over at the
 *    show.
 */
export function usePageKeep(holds: boolean): void {
  const host = useContext(PageCloseContext)
  const part = useRef<PartHold>({ holds }).current
  part.holds = holds
  useInsertionEffect(() => {
    // Mounted in a page that is hidden: parked, like a part the hide parked, read as it is drawn.
    if (host?.hidden) host.parked.add(part)
    return () => { host?.parked.delete(part) }
  }, [host, part])
  useEffect(() => {
    if (!host) return
    if (holds) host.kept.add(part)
    else host.kept.delete(part)
    host.report()
    return () => {
      host.kept.delete(part)
      // A hide cleans every effect up, but the part is still there, still drawn: it is parked, and read as it is drawn.
      if (host.hidden) host.parked.add(part)
      else host.report()
    }
  }, [host, holds, part])
}

/** Are two lists of keys the same, member by member? */
function sameKeys(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
}

/**
 * An effect that RESETS, FILLS, FOCUSES or SCROLLS when something changes: it
 * runs at the first set-up and whenever a key changes, and never because a
 * hidden page was shown.
 *
 * Why it exists: a page that is not on screen has every effect cleaned up, and
 * showing it sets every effect up again, whatever its deps (PageHost,
 * activity-probe.test.tsx fact 1). A plain `useEffect(() => setName(view.name),
 * [view.id])` therefore puts back what the user had typed, and a focus effect
 * selects a name half written for the next key to replace. This is the one
 * answer; the keys are the effect's own deps, and the same rule holds outside a
 * page, where it behaves as the plain effect does.
 *
 * `effect` returns nothing (no cleanup): what must be let go at a hide is not
 * a reset, and uses a plain effect. What must end only when the page really
 * closes uses usePageCloseEffect. A key that changed while the page was hidden
 * runs at the show, once.
 *
 * The limit: a key is compared with the key of the effect's LAST RUN, and a
 * hidden page runs none, so a key that leaves and comes back while the page is
 * hidden is no change. That is right for a value the effect mirrors (the id of
 * what is shown). It is wrong for an ASK that a parent takes back and hands again
 * with the same value (a link that names a Settings tab: App clears it when the
 * view leaves): the ask carries its own identity, a counter or a new object per
 * ask (SettingsTabRequest.n, GuideCardRequest, the Logs jump's nonce), and the
 * effect is keyed on that, never on the value asked for. tests/unit/architecture/page-effects-run-once.test.ts
 * fails a page effect that sets state, focuses, selects or scrolls and is
 * neither on this hook nor on its short list of reasons.
 */
export function useOnChange(effect: () => void, keys: readonly unknown[]): void {
  const ran = useRef<readonly unknown[] | null>(null)
  useEffect(() => {
    if (ran.current !== null && sameKeys(ran.current, keys)) return
    ran.current = keys
    effect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, keys)
}

/** useOnChange as a layout effect: it runs before paint (a focus, a scroll, a measure). */
export function useOnChangeLayout(effect: () => void, keys: readonly unknown[]): void {
  const ran = useRef<readonly unknown[] | null>(null)
  useLayoutEffect(() => {
    if (ran.current !== null && sameKeys(ran.current, keys)) return
    ran.current = keys
    effect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, keys)
}

/**
 * Wraps the content of a portal onto document.body. A portal leaves its tab's
 * box, so hiding the tab does not hide it: a session's or the sidebar's stays
 * on screen (an account dialog opened from the sidebar still covers the window
 * after Ctrl+Tab), and a registration inside it keeps holding whatever its tab
 * does, as it did before tabs were taken into account. A component that
 * registers itself and portals what it draws says so with `{ onBody: true }`
 * instead (the Restart warning, components/RestartControl.tsx).
 *
 * A PAGE's is different: it leaves with the page (PageLayer). A page that is
 * not on screen has every effect let go (PageHost), so a dialog left on the
 * body would stay there hearing nothing: no Escape, no focus trap, the native
 * panes free to paint over it.
 */
export function PortalOnScreen({ children }: { children?: ReactNode }): ReactElement {
  const page = useContext(PageCloseContext)
  return createElement(TabOnScreenContext.Provider, { value: true }, page ? createElement(PageLayer, null, children) : children)
}

/**
 * What a page drew on the body, in a box of its own that goes with the page: it
 * is hidden when the page is (a layout effect's cleanup runs in the commit that
 * hides the page, before the browser paints) and shown when the page is. Its
 * state is the page's, so what was typed in a dialog is there when the page
 * comes back. `display: contents` leaves its children placed as they always
 * were (a fixed layer is placed by the window). The box starts hidden and the
 * layout effect shows it (before the first paint), so a layer is never on
 * screen without its page being there to hide it.
 */
function PageLayer({ children }: { children?: ReactNode }): ReactElement {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.display = 'contents'
    return () => { el.style.display = 'none' }
  }, [])
  return createElement('div', { ref: box, style: { display: 'none' } }, children)
}

/** Where the surface that registers is drawn. */
export interface OcclusionOptions {
  /**
   * In a portal on document.body, outside every tab's box: the hold does not
   * follow the tab, because hiding the tab does not hide the surface. Absent:
   * drawn in its tab, and held only while that tab is on screen.
   */
  onBody?: boolean
}

/**
 * Can the surface this component draws be seen right now? It can unless it is
 * drawn inside a hidden tab (TabOnScreen) and does not portal out of it
 * (`{ onBody: true }`). Everything that acts for a surface that may be left
 * open in a kept-mounted tab asks this: the pane flags below, and every key
 * listener (useDialogEscape, useFocusTrap, useClickOutside, the menus' and
 * pickers' own), which a hidden layer must not take: an Escape meant for the
 * terminal in front, or a 1 typed into a page's field that the Switch account
 * picker read as "switch to account 1".
 */
export function useSurfaceOnScreen(opts?: OcclusionOptions): boolean {
  const tabOnScreen = useContext(TabOnScreenContext)
  return opts?.onBody === true || tabOnScreen
}

/** Whether a registration holds right now: asked for, and drawn where it can be seen. */
function useHolds(active: boolean, opts: OcclusionOptions | undefined): boolean {
  const onScreen = useSurfaceOnScreen(opts)
  return active && onScreen
}

/**
 * Hold the "something is on top of the session area" flag for as long as this
 * component is mounted, `active` is true and its tab is on screen
 * (TabOnScreen). Register from the overlay's own component so the flag can
 * never outlive it.
 */
export function useOccludesNativePanes(active = true, opts?: OcclusionOptions): void {
  const holds = useHolds(active, opts)
  useEffect(() => {
    if (!holds) return
    return usePaneOcclusionStore.getState().acquireOverlay()
  }, [holds])
}

/**
 * The lighter variant for a menu, context menu or popover: hold the menu flag
 * for as long as this component is mounted, `active` is true (pass the menu's
 * own open state when the component stays mounted while closed) and its tab
 * is on screen (TabOnScreen). The native panes step aside for it with a still
 * image in their place, not a blank. Register from the menu's own component so
 * the flag can never outlive it.
 */
export function useMenuOccludesNativePanes(active = true, opts?: OcclusionOptions): void {
  const holds = useHolds(active, opts)
  useEffect(() => {
    if (!holds) return
    return usePaneOcclusionStore.getState().acquireMenu()
  }, [holds])
}
