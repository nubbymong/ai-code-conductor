// The Feature Guide's keys (2.1.3-beta.45, GUIDE45), as the approved page has
// them: Left and Right a step, Up and Down a feature, Space plays or pauses,
// and / goes to the field. None while the page is not the one shown, a dialog
// or menu is open, or another field has the focus.
import { useEffect, useRef } from 'react'
import { usePaneOcclusionStore, useSurfaceOnScreen } from '../stores/paneOcclusionStore'

export interface GuideKeys {
  step: (by: 1 | -1) => void
  feature: (by: 1 | -1) => void
  toggle: () => void
  field: () => void
}

/** A part that takes typing or the arrows itself. */
const FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .xterm'

export function useGuideKeys(keys: GuideKeys): void {
  const onScreen = useSurfaceOnScreen()
  const latest = useRef(keys)
  latest.current = keys
  useEffect(() => {
    if (!onScreen) return
    const heard = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return
      const { overlays, menus } = usePaneOcclusionStore.getState()
      if (overlays > 0 || menus > 0) return
      const at = e.target instanceof Element ? e.target : null
      if (at?.closest(FIELDS)) return
      const k = latest.current
      if (e.key === 'ArrowRight') k.step(1)
      else if (e.key === 'ArrowLeft') k.step(-1)
      else if (e.key === 'ArrowDown') k.feature(1)
      else if (e.key === 'ArrowUp') k.feature(-1)
      // Space on a button presses the button.
      else if (e.key === ' ' && !at?.closest('button, a, [role="button"]')) k.toggle()
      else if (e.key === '/') k.field()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', heard)
    return () => window.removeEventListener('keydown', heard)
  }, [onScreen])
}
