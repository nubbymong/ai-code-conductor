// Which pages of the browser are a session's own: a pure rule over the
// browser's own list of targets (Target.getTargets).

export interface BrowserTarget {
  targetId: string
  type: string
  url: string
  title: string
  browserContextId?: string
  /** The page that opened this one, when the browser names it. */
  openerId?: string
}

export interface SessionPagesOf {
  /** The session's own browser context; none when the browser gave none. */
  contextId?: string
  /** Without a context: the pages the app made for the session, and those seen as opened from them. */
  pageIds: ReadonlySet<string>
}

/**
 * The session's pages, in the order of the list. With a context: every page of
 * it, so a page a link opened in a new window is there. Without one: the pages
 * the app made for the session and every page opened from one of them.
 */
export function sessionPages(targets: readonly BrowserTarget[], own: SessionPagesOf): BrowserTarget[] {
  const pages = targets.filter((t) => t.type === 'page')
  if (own.contextId) return pages.filter((t) => t.browserContextId === own.contextId)
  const mine = new Set(own.pageIds)
  let grew = true
  while (grew) {
    grew = false
    for (const t of pages) {
      if (!mine.has(t.targetId) && t.openerId && mine.has(t.openerId)) {
        mine.add(t.targetId)
        grew = true
      }
    }
  }
  return pages.filter((t) => mine.has(t.targetId))
}
