import { useEffect, RefObject } from 'react'
import { useSurfaceOnScreen } from '../stores/paneOcclusionStore'

/**
 * Hook that calls `onClose` when a click outside the ref element occurs,
 * or when Escape is pressed (unless `onEscape` is provided for custom handling).
 *
 * Escape counts only while the caller's tab is on screen (TabOnScreen): a
 * menu or confirm left open on a page the user switched away from cannot be
 * seen, and the key belongs to what is in front.
 */
export function useClickOutside(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  onEscape?: () => void
) {
  const onScreen = useSurfaceOnScreen()
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose()
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (onEscape) onEscape()
        else onClose()
      }
    }
    document.addEventListener('mousedown', handleClick)
    if (onScreen) document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleKey)
    }
  }, [ref, onClose, onEscape, onScreen])
}
