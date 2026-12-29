// The app bringing a page forward by itself: the sign-in tab on this computer,
// which closes once its account is signed in, takes the user back to the page
// the sign-in was started from (useReauthAccount). A window event, as the app's
// other "open that page" links are; App.tsx hears it and shows the page by the
// same call the rail uses. The switch is drawn before openPage returns, so what
// the caller does next (closing the tab in front) happens behind the page: no
// other tab's terminal comes on screen or takes the keyboard.
import { flushSync } from 'react-dom'
import { PAGE_ORDER, type PageView } from '../page-tabs'

/** The event App.tsx hears. Its detail: `{ page: <a page view> }`. */
export const OPEN_PAGE_EVENT = 'app:openPage'

/** Shows the page `page` (its own tab if it is pinned, else the page tab). */
export function openPage(page: PageView): void {
  window.dispatchEvent(new CustomEvent(OPEN_PAGE_EVENT, { detail: { page } }))
}

/** App's listener: `show` is the rail's own call. Returns the unsubscribe. */
export function listenOpenPage(show: (page: PageView) => void): () => void {
  const onOpen = (e: Event) => {
    const page = (e as CustomEvent).detail?.page as unknown
    if (typeof page !== 'string' || !(PAGE_ORDER as readonly string[]).includes(page)) return
    flushSync(() => show(page as PageView))
  }
  window.addEventListener(OPEN_PAGE_EVENT, onOpen)
  return () => window.removeEventListener(OPEN_PAGE_EVENT, onOpen)
}
