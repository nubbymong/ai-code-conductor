import React, { useCallback, useEffect, useState } from 'react'
import { useSurfaceOnScreen } from '../../stores/paneOcclusionStore'

// The frame of a title-bar overlay (2.1.3-beta.36, lane SVS; the approved
// Services and Sentinel v4, canvas 2db7e0ab91292cecba6c3577: "the same
// frame" for Services and Sentinel). Taken out of ConductorServicesPanel.tsx
// as it was (2.1.3-beta.33, lane V3; the Fable review of beta.32, finding
// 14), so both overlays open, fade and are dismissed the same way:
//  - TitleBar keeps an overlay mounted a moment after `open` turns false, so
//    it fades out as it faded in (`entered`);
//  - opened by a click, focus moves into it once it is shown, so Escape
//    reaches it; Escape closes it (its menu first) and gives focus back to
//    the part it opened from. Escape pressed while focus is still on the
//    page itself, or on that part, closes it too;
//  - a press outside it closes it, except on the parts that toggle it or
//    stand beside it (`keep`: selectors).

export interface OverlayFrame {
  /** Shown (its fade-in has started): false while closed or closing. */
  entered: boolean
  /** Escape: the menu first, else the overlay, focus back to its part. */
  escape: () => void
}

export function useOverlayFrame({ open, onClose, returnFocusTo, panelRef, keep, menuOpen, closeMenu }: {
  open: boolean
  onClose: () => void
  returnFocusTo?: React.RefObject<HTMLElement | null>
  panelRef: React.RefObject<HTMLElement | null>
  /** Selectors of what a press may land on without closing it. */
  keep: readonly string[]
  menuOpen: boolean
  closeMenu: () => void
}): OverlayFrame {
  const [entered, setEntered] = useState(false)

  useEffect(() => {
    if (open) { const t = setTimeout(() => setEntered(true), 0); return () => clearTimeout(t) }
    setEntered(false)
    closeMenu()
  }, [open, closeMenu])

  const escape = useCallback(() => {
    if (menuOpen) { closeMenu(); return }
    onClose()
    returnFocusTo?.current?.focus({ preventScroll: true })
  }, [menuOpen, closeMenu, onClose, returnFocusTo])

  // Once it is shown (a hidden panel cannot take focus), unless focus is
  // already inside it.
  useEffect(() => {
    if (!open || !entered) return
    const el = panelRef.current
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true })
  }, [open, entered, panelRef])

  // The title bar draws it outside every tab, so it is always on screen; asked
  // all the same, as every key listener is (paneOcclusionStore).
  const onScreen = useSurfaceOnScreen()
  useEffect(() => {
    if (!open || !onScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // A key pressed inside the panel is its own handler's.
      if (panelRef.current?.contains(e.target as Node)) return
      const at = document.activeElement
      const here = !at || at === document.body || at === returnFocusTo?.current
      if (!here) return
      e.preventDefault()
      escape()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onScreen, escape, returnFocusTo, panelRef])

  const keepKey = keep.join(',')
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (keepKey && target.closest?.(keepKey)) return
      if (panelRef.current && !panelRef.current.contains(target)) onClose()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [onClose, keepKey, panelRef])

  return { entered, escape }
}
