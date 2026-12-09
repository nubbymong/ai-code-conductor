import React, { useRef } from 'react'
import { createPortal } from 'react-dom'
import { useClickOutside } from '../../hooks/useClickOutside'
import { useMenuOccludesNativePanes } from '../../stores/paneOcclusionStore'
import { CompactViewItem } from './CompactView'

/**
 * The right-click menu of a header that has actions of its own (2.1.3-beta.33
 * lane SB; the approved "Sidebar and title bar" mockup v8, headMenu): Quick
 * Start's (Start all) and a Running group's (Rename, Close). Compact view is
 * its last item, under a line, as it is on every sidebar menu. A header with
 * no actions ("Ungrouped") has none: the sidebar's own menu answers there.
 * Drawn on the page itself (a portal), as it is opened from inside the
 * panels' size containers (styles.css .views, .dock), and a fixed box must
 * be placed by the window and never by one of them.
 */
export interface HeadMenuItem {
  label: string
  testId: string
  onPress: () => void
  /** Drawn, and does nothing (v8's aria-disabled): nothing for it to act on. */
  disabled?: boolean
}

const MENU_W = 168

export default function HeadMenu({ x, y, label, items, onClose }: {
  x: number
  y: number
  /** The menu's name for assistive technology. */
  label: string
  items: readonly HeadMenuItem[]
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  // A click outside or Escape closes it (the hook asks whether its surface is on screen).
  useClickOutside(ref, onClose, onClose)
  // Native panes (browser, artifacts) paint above HTML: step them aside while this menu is open.
  useMenuOccludesNativePanes(true, { onBody: true })
  const left = Math.max(4, Math.min(x, window.innerWidth - MENU_W - 4))
  const top = Math.max(4, Math.min(y, window.innerHeight - (items.length * 28 + 48) - 4))
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      data-testid="head-menu"
      className="fixed z-50 rounded-lg shadow-xl py-1"
      style={{ left, top, minWidth: MENU_W, background: 'var(--surface-raised)', border: '1px solid var(--border-subtle)' }}
    >
      {items.map((it) => (
        <button
          key={it.testId}
          type="button"
          role="menuitem"
          aria-disabled={it.disabled ? true : undefined}
          onClick={() => { if (it.disabled) return; onClose(); it.onPress() }}
          className={`w-full text-left px-3 py-1.5 text-xs transition-colors ${it.disabled ? 'cursor-not-allowed opacity-45' : 'hover:bg-[var(--surface-overlay)]'}`}
          style={{ color: 'var(--text-primary)' }}
          data-testid={it.testId}
        >
          {it.label}
        </button>
      ))}
      <CompactViewItem onDone={onClose} separated />
    </div>,
    document.body,
  )
}
