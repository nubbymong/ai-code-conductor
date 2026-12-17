import React, { useEffect, useRef } from 'react'
import { StatusPin } from './StatusPin'
import { useMenuOccludesNativePanes } from '../../stores/paneOcclusionStore'

/** One row of the fly-out: a group, drawn as its cap (its logo and its parts, those that are on the bar shut) and its pin. */
export interface FlyRow {
  id: string
  label: string
  pinned: boolean
  /** What the group says on hover, as the bar's own copy of it does (each part, and when it was read). */
  title?: string
  logo: React.ReactNode
  parts: React.ReactNode
}

/**
 * 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): the fly-out of the Statuses button. One row for
 * each group whose provider is on, each with its pin. A group that is pinned is on the bar: its row keeps its logo and its
 * pin, its parts shut. A part that is out on the bar is shut in its row too, so each part is in one place.
 *
 * Mounted only while it is open and through its closing fade (the title bar keeps it so), never at rest: a bar at rest has
 * nothing of it to render or to wait on. It is a dialog that is not modal: focus goes into it on open; Escape closes it and
 * gives focus back to the button; a press outside it, or focus leaving it, closes it. Everything in it is reachable by Tab.
 */
export function StatusFlyout({ id, open, rows, onTogglePin, onClose, buttonRef }: {
  id: string
  open: boolean
  rows: FlyRow[]
  onTogglePin: (id: string) => void
  /** Closes it; `giveFocusBack` when the press was Escape, which hands focus to the button. */
  onClose: (giveFocusBack: boolean) => void
  buttonRef: React.RefObject<HTMLElement | null>
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const close = useRef(onClose)
  close.current = onClose
  // It stands over the session area: a native pane (the browser, an account view) steps aside for it while it is open.
  useMenuOccludesNativePanes(open)

  // Focus goes in as it opens: the first control that is not shut.
  useEffect(() => {
    if (!open) return
    const first = Array.from(ref.current?.querySelectorAll<HTMLElement>('button') ?? []).find((b) => !b.closest('[inert]'))
    first?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    // A press outside closes it on the way down; the button's own press is left to its click (it toggles).
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node | null
      if (t && (ref.current?.contains(t) || buttonRef.current?.contains(t))) return
      close.current(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, buttonRef])

  return (
    <div
      ref={ref}
      id={id}
      role="dialog"
      aria-label="Statuses"
      aria-modal="false"
      tabIndex={-1}
      className="st-fly titlebar-no-drag"
      data-open={open ? 'true' : 'false'}
      inert={open ? undefined : true}
      data-testid="status-flyout"
      data-ux-id="status-flyout"
      // Escape is heard where the focus is, in the fly-out: focus goes in as it opens and leaving closes it, so a key meant
      // for the terminal in front of a hidden tab is never taken (no listener on the document).
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        e.preventDefault()
        close.current(true)
      }}
      onBlur={(e) => {
        // Focus moving inside it, or to the button (whose own click toggles it), is not leaving.
        const next = e.relatedTarget as Node | null
        if (next && (ref.current?.contains(next) || buttonRef.current?.contains(next))) return
        if (open) close.current(false)
      }}
    >
      {rows.map((r) => (
        <div key={r.id} className="st-row" data-pinned={r.pinned ? '' : undefined} data-testid={`status-row-${r.id}`} data-ux-id={`status-row-${r.id}`}>
          <span className="cap" role="group" aria-label={r.label} title={r.title}>
            {r.logo}
            {r.parts}
          </span>
          <StatusPin id={r.id} label={r.label} pinned={r.pinned} onToggle={() => onTogglePin(r.id)} />
        </div>
      ))}
    </div>
  )
}
