import type { ViewType } from './types/views'

/**
 * The page tab and its pins (2.1.3-beta.40, One page tab).
 *
 * The non-session pages (Insights, Tokenomics, Machines, Agent tools, Memory,
 * Accounts, Logs, Settings, the Feature Guide, the Orchestration preview)
 * share ONE tab, at the right end of the tab strip. Opening another page
 * replaces what it shows, and the page it showed closes. A pin keeps a page as
 * a tab of its own, left of the page tab. Nothing closes by itself: no timer,
 * no idle rule, no count of how long a page has been open. This file is pure
 * (no clock, no store, nothing saved); App keeps the state through the one
 * reducer below, and `view` (what is on screen) beside it.
 *
 * The state is in memory only. It is not in the saved session state or in the
 * settings, so a start opens with no page tab and no pin, as every start did
 * when pages opened as several tabs (page-tabs-not-saved.test.ts).
 */

/** A view that is a page: every ViewType but the sessions. */
export type PageView = Exclude<ViewType, 'sessions'>

export interface PageTabs {
  /** The page the page tab shows; null while it has none. */
  page: PageView | null
  /** The pinned pages, in the order they were pinned. */
  pinned: readonly PageView[]
}

export const NO_PAGE_TABS: PageTabs = { page: null, pinned: [] }

export type PageTabsAction =
  /** Show a page: its own tab if it is pinned, otherwise the page tab. */
  | { type: 'open'; page: PageView }
  /** Keep the page tab's page as a tab of its own. */
  | { type: 'pin'; page: PageView }
  /** `shown`: the pinned page is on screen, so it moves into the page tab; else it closes. */
  | { type: 'unpin'; page: PageView; shown: boolean }
  | { type: 'close'; page: PageView }

/** The page tabs left to right as the strip draws them: the pins in pin order, then the page tab. */
export function tabs(s: PageTabs): PageView[] {
  return s.page ? [...s.pinned, s.page] : [...s.pinned]
}

/** A reducer that hands back the very state it was given when nothing changes, so nothing is drawn again. */
export function pageTabsReducer(s: PageTabs, a: PageTabsAction): PageTabs {
  // The sessions are no page (App never asks, so this is a guard only).
  if ((a.page as ViewType) === 'sessions') return s
  switch (a.type) {
    case 'open':
      return s.pinned.includes(a.page) || s.page === a.page ? s : { ...s, page: a.page }
    case 'pin':
      return s.page === a.page ? { page: null, pinned: [...s.pinned, a.page] } : s
    case 'unpin': {
      if (!s.pinned.includes(a.page)) return s
      const pinned = s.pinned.filter((p) => p !== a.page)
      // On screen, it stays on screen as the page tab (the page that tab held closes); off screen, it closes.
      return { page: a.shown ? a.page : s.page, pinned }
    }
    case 'close':
      if (s.pinned.includes(a.page)) return { ...s, pinned: s.pinned.filter((p) => p !== a.page) }
      return s.page === a.page ? { ...s, page: null } : s
  }
}

/** The view after `closed` closes: the sessions when it was on screen, else as it was. */
export function viewAfterClose(view: ViewType, closed: ViewType): ViewType {
  return view === closed ? 'sessions' : view
}
