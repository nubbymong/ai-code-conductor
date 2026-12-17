import { useCallback, useMemo, useReducer, useRef, useState } from 'react'
import type { ViewType } from '../types/views'
import { NO_PAGE_TABS, pageTabsReducer, paneOrder, tabs, viewAfterClose, type PageTabs, type PageView } from '../page-tabs'

/**
 * The page tabs (2.1.3-beta.40, One page tab): what is on screen, the page tab
 * and its pins, and what is done with them. The one place App (and the
 * strip's test) turns the page tab model into state: in memory only, never
 * saved, and nothing here closes a page by itself (no timer, no idle rule).
 *
 * A page that holds unfinished work (a part-filled form, a running sign-in) is
 * not replaced when another page opens: it is pinned. The pages tell the hook
 * through `keep`, from the page pane (PageHost's onKept), and the hook sends
 * the pages that hold work with the open action, so the reducer stays pure.
 * The hold lives in a ref: it changes no drawing, only what the next open does.
 * A hidden page runs no effect and tells nothing, so work that ends (or begins)
 * while it is hidden is not heard: each pane also hands over, through
 * `keepReader`, a way to ask what the page holds NOW, and an open asks it.
 *
 * Every function is made once for the life of the window: App hands them to
 * the page body, which must not be given new ones on every render.
 */
export interface UsePageTabs {
  /** What is on screen: 'sessions' means a session tab is active, any other value is that page's tab. */
  view: ViewType
  pages: PageTabs
  /** The page tabs left to right as the strip draws them and the keys walk them (tabs()). */
  openPageTabs: PageView[]
  /** The pages that have a pane, in the pages' own order (paneOrder()), not the strip's. */
  panes: PageView[]
  /** Show a view: a page opens (its own tab when pinned, else the page tab, replacing the page it showed unless that holds unfinished work, then it is pinned); the sessions show the session area. */
  show: (v: ViewType) => void
  /** Close a page tab (the page tab, or a pinned one), kept or not. The page on screen closing shows the sessions; closing another leaves the view as it is. */
  close: (v: PageView) => void
  /** Keep the page tab's page as a tab of its own. */
  pin: (v: PageView) => void
  /** Say whether a page holds unfinished work now (a part-filled form, a running sign-in): the page pane tells it, as it changes. */
  keep: (v: PageView, holds: boolean) => void
  /** Hand over a way to ask whether a page holds unfinished work right now (null: the page is gone). It is asked when another page opens, and its answer is the page's: a page that says nothing is trusted as `keep` said. */
  keepReader: (v: PageView, read: (() => boolean) | null) => void
}

export function usePageTabs(): UsePageTabs {
  const [view, setView] = useState<ViewType>('sessions')
  const [pages, dispatch] = useReducer(pageTabsReducer, NO_PAGE_TABS)
  const openPageTabs = useMemo(() => tabs(pages), [pages])
  const panes = useMemo(() => paneOrder(pages), [pages])
  // The pages that hold unfinished work now, as their panes last said.
  const holding = useRef(new Set<PageView>())
  const keep = useCallback((v: PageView, holds: boolean) => {
    if (holds) holding.current.add(v)
    else holding.current.delete(v)
  }, [])
  // What each page pane lets the hook ask: does the page hold work right now.
  const readers = useRef(new Map<PageView, () => boolean>())
  const keepReader = useCallback((v: PageView, read: (() => boolean) | null) => {
    if (read) readers.current.set(v, read)
    else readers.current.delete(v)
  }, [])
  const show = useCallback((v: ViewType) => {
    setView(v)
    if (v === 'sessions') return
    // The pages that hold unfinished work now: a page that can be asked answers for itself, any other is as `keep` last said.
    const kept: PageView[] = []
    for (const p of new Set<PageView>([...holding.current, ...readers.current.keys()])) {
      const holds = readers.current.get(p)?.() ?? holding.current.has(p)
      if (holds) kept.push(p)
      else holding.current.delete(p)
    }
    dispatch({ type: 'open', page: v, kept })
  }, [])
  const close = useCallback((v: PageView) => {
    // A page closed by its tab is closed: what it held goes with it.
    holding.current.delete(v)
    dispatch({ type: 'close', page: v })
    setView((cur) => viewAfterClose(cur, v))
  }, [])
  const pin = useCallback((v: PageView) => dispatch({ type: 'pin', page: v }), [])
  return { view, pages, openPageTabs, panes, show, close, pin, keep, keepReader }
}
