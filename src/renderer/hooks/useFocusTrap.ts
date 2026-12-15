import { useEffect, useRef } from 'react'
import { useSurfaceOnScreen, type OcclusionOptions } from '../stores/paneOcclusionStore'

/** Where the trapped surface is drawn (OcclusionOptions), and when focus goes back. */
export interface FocusTrapOptions extends OcclusionOptions {
  /**
   * Give focus back once, when the component unmounts, to the element that had
   * it when the trap first armed: the button that opened the dialog. Without
   * this, focus goes back each time `active` goes off, and each arming takes
   * a new element to go back to. A dialog that switches its trap off while a
   * surface of its own shows in its place (AddProfileModal, while its GitHub
   * sign-in card is up) needs this. Otherwise switching off puts focus on the
   * opener, behind that surface. And switching back on, after the surface
   * has gone with focus inside it, takes the page body as the place to return
   * to, so closing the dialog left focus on the body, not the opener.
   */
  returnFocusOnUnmount?: boolean
}

// A disabled control cannot take focus, so it is never the first or last
// stop: counting one there meant Tab from the last ENABLED control never
// wrapped and focus left the modal.
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Traps Tab / Shift+Tab focus inside `containerRef` while `active` is true,
 * auto-focuses the first focusable element on mount, and restores focus to
 * the previously-focused element when the trap releases. Optional
 * `onEscape` fires on Escape keypress — callers typically use it to close
 * their dialog. A new `onEscape` on a re-render does not re-arm the trap,
 * so it moves no focus; Escape calls the one passed last.
 *
 * Only focusable elements inside the container are considered
 * (enabled button, input, select and textarea; a[href]; [tabindex]:not([tabindex="-1"])).
 * If the container has no focusable children the hook is a no-op.
 *
 * Use on any modal-style surface (role="dialog" aria-modal="true") so
 * keyboard users can't tab out of the overlay while it's visible.
 *
 * Keys count only while the surface can be seen: a modal left open in a
 * kept-mounted tab that is hidden (TabOnScreen) takes no Escape and traps no
 * Tab, so the key reaches the terminal or page in front. Read at the key, so
 * hiding the tab moves no focus. A modal that portals onto document.body is
 * outside its tab's box: its component passes `{ onBody: true }` (the hook
 * runs in that component's body, outside the portal). A page's own modal goes
 * with its page when the tab hides (PortalOnScreen's layer); one of the
 * sessions or the sidebar stays. A trap set up again when a hidden page is
 * shown takes focus back where it was in the surface, and keeps the element it
 * first came from.
 *
 * A dialog that switches its trap off while a surface of its own shows in
 * its place, and back on when that surface goes, passes
 * `{ returnFocusOnUnmount: true }` (FocusTrapOptions).
 */
export function useFocusTrap(
  containerRef: React.RefObject<HTMLElement | null>,
  active: boolean,
  onEscape?: () => void,
  opts?: FocusTrapOptions,
): void {
  const previouslyFocused = useRef<HTMLElement | null>(null)
  // The same arming set up again: a hidden page shown (PageHost sets every effect
  // up again at a show). Not a fresh one (active off, then on), which takes the
  // element in focus as the place to go back to.
  const armed = useRef(false)
  // Where focus was inside the surface when it was left, to take it back there.
  const lastInside = useRef<HTMLElement | null>(null)
  const onScreen = useSurfaceOnScreen(opts)
  const onScreenRef = useRef(onScreen)
  onScreenRef.current = onScreen
  // The latest onEscape, read at the key. Callers pass a new inline arrow on
  // every render (`onClose={() => setAdding(false)}`), and the trap used to
  // re-arm on each one: a parent re-render (the session list changing on a
  // statusline update) took focus out of the field the user was typing in and
  // put it on the dialog's first control, its Close button. So the trap arms
  // only when `active` or the container changes, and Escape calls whatever
  // was passed last.
  const onEscapeRef = useRef(onEscape)
  onEscapeRef.current = onEscape
  const returnOnUnmount = opts?.returnFocusOnUnmount === true

  useEffect(() => {
    if (!active) { armed.current = false; return }
    const again = armed.current
    armed.current = true
    // The element focus goes back to. Kept from the first arming when focus
    // goes back only at unmount, and when this arming is the same one set up
    // again at a show: re-arming then must not replace it (a hide put focus on
    // the opener or the body, which is not where the dialog came from).
    if (!again && (!returnOnUnmount || previouslyFocused.current === null)) {
      previouslyFocused.current = document.activeElement as HTMLElement | null
    }
    const container = containerRef.current
    if (!container) return

    // Shown again: focus goes back where it was in the surface, not to its first
    // control (the field being typed in would lose it).
    const was = again ? lastInside.current : null
    const target = was && container.contains(was) ? was : container.querySelector<HTMLElement>(FOCUSABLE)
    target?.focus()
    const onFocusIn = (e: FocusEvent) => { if (e.target instanceof HTMLElement) lastInside.current = e.target }
    container.addEventListener('focusin', onFocusIn)

    const onKey = (e: KeyboardEvent) => {
      if (!onScreenRef.current) return
      if (e.key === 'Escape') {
        const close = onEscapeRef.current
        if (close) {
          e.preventDefault()
          close()
        }
        return
      }
      if (e.key !== 'Tab') return
      const focusables = container.querySelectorAll<HTMLElement>(
        FOCUSABLE,
      )
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      container.removeEventListener('focusin', onFocusIn)
      if (!returnOnUnmount) giveFocusBack(previouslyFocused.current)
    }
  }, [active, containerRef, returnOnUnmount])

  useEffect(() => {
    if (!returnOnUnmount) return
    return () => giveFocusBack(previouslyFocused.current)
  }, [returnOnUnmount])
}

/** Focus the element the trap took focus from, if it is still in the document
 *  (the owning dialog's own teardown may have removed it). */
function giveFocusBack(prev: HTMLElement | null): void {
  if (prev && document.contains(prev)) {
    try {
      prev.focus()
    } catch {
      /* element may no longer be focusable — silent no-op */
    }
  }
}
