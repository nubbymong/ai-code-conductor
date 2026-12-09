import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Draws its children on the page itself (document.body) and not where they
 * stand in the tree. A menu or dialog that is `fixed` must be placed by the
 * window; inside one of the sidebar's size containers (styles.css .views,
 * .dock, a card) a browser that gives such a container layout containment
 * would place it by the container instead. The tree is unchanged: events
 * and context pass through as before.
 */
export function PagePortal({ children }: { children: ReactNode }) {
  return createPortal(children, document.body)
}
