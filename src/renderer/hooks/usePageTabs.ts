import { useCallback, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { ViewType } from '../types/views'
import { NO_PAGE_TABS, pageTabsReducer, paneOrder, tabs, viewAfterClose, type PageTabs, type PageView } from '../page-tabs'

/**
 * The page tabs (2.1.3-beta.40, One page tab): what is on screen, the page tab
 * and its pins, and the four things done with them. The one place App (and the
 * strip's test) turns the page tab model into state: in memory only, never
 * saved, and nothing here closes a page by itself (no timer, no idle rule).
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
  /** Show a view: a page opens (its own tab when pinned, else the page tab, replacing the page it showed); the sessions show the session area. */
  show: (v: ViewType) => void
  /** Close a page tab (the page tab, or a pinned one). The page on screen closing shows the sessions; closing another leaves the view as it is. */
  close: (v: PageView) => void
  /** Keep the page tab's page as a tab of its own. */
  pin: (v: PageView) => void
  /** A pinned page goes into the page tab (the page that tab held closes) and shows. */
  unpin: (v: PageView) => void
}

export function usePageTabs(): UsePageTabs {
  const [view, setView] = useState<ViewType>('sessions')
  const [pages, dispatch] = useReducer(pageTabsReducer, NO_PAGE_TABS)
  const openPageTabs = useMemo(() => tabs(pages), [pages])
  const panes = useMemo(() => paneOrder(pages), [pages])
  const show = useCallback((v: ViewType) => {
    setView(v)
    if (v !== 'sessions') dispatch({ type: 'open', page: v })
  }, [])
  const close = useCallback((v: PageView) => {
    dispatch({ type: 'close', page: v })
    setView((cur) => viewAfterClose(cur, v))
  }, [])
  const pin = useCallback((v: PageView) => dispatch({ type: 'pin', page: v }), [])
  // The pins as the last render drew them, for the one callback that must know whether it has a pin to let go.
  const latest = useRef(pages)
  useLayoutEffect(() => { latest.current = pages }, [pages])
  const unpin = useCallback((v: PageView) => {
    // A page that is not pinned changes nothing, and the view stays.
    if (!latest.current.pinned.includes(v)) return
    dispatch({ type: 'unpin', page: v })
    // It is the page tab's now, and shown, from wherever its tab was pressed.
    setView(v)
  }, [])
  return { view, pages, openPageTabs, panes, show, close, pin, unpin }
}
