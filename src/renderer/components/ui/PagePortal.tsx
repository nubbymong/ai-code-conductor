import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PortalOnScreen } from '../../stores/paneOcclusionStore'

/**
 * Draws its children on the page itself (document.body) and not where they
 * stand in the tree. A menu or dialog that is `fixed` must be placed by the
 * window; inside one of the sidebar's size containers (styles.css .views,
 * .dock, a card) a browser that gives such a container layout containment
 * would place it by the container instead. The tree is unchanged: events
 * and context pass through as before. On the page it is outside every tab's
 * box. Inside a page (PageHost) it goes with the page: hidden when the tab is,
 * back when it is shown, its state kept. Outside one (the sidebar, a session)
 * it is drawn as ever, and what it holds (a native pane stepped aside, a key
 * listener) stays held when a tab hides (PortalOnScreen).
 */
export function PagePortal({ children }: { children: ReactNode }) {
  return createPortal(<PortalOnScreen>{children}</PortalOnScreen>, document.body)
}
