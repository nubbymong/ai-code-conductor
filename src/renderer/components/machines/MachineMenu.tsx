// The Machines page's "..." menus (2.1.3-beta.32, lane L6; the approved
// mockup v3's kebab and bar menu): a row's, a section's and the bar head's
// other actions. Built as ui/RowMenu.tsx builds its menu (a portal on
// document.body, fixed to the trigger, the native panes held aside while it
// is open, the first item focused, arrows, Home, End, Escape and Tab), with
// the two things the mockup adds: an item in the danger colour (End, Remove),
// and an item that is refused, greyed, with its reason beside it, once ("in
// use", "2 tabs open"). Scrolling and resizing (2.1.3-beta.37): a user's
// scroll outside it closes it; any other scroll and a resize place it again
// from its trigger, closing it only when the trigger is gone or out of view
// (hooks/useMenuFollowsAnchor.ts).
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMenuOccludesNativePanes } from '../../stores/paneOcclusionStore'
import { useMenuFollowsAnchor } from '../../hooks/useMenuFollowsAnchor'

export interface MachineMenuItem {
  key: string
  label: string
  onSelect: () => void
  danger?: boolean
  /** Refused: greyed, and `why` beside it. */
  disabled?: boolean
  why?: string
  /** Its accessible name, where the label alone does not say whose it is. */
  ariaLabel?: string
}

const GAP = 4
const MIN_WIDTH = 188

/** The three dots, the one mark for every row's other actions. */
export function DotsGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
      <circle cx="3" cy="7" r="1.3" /><circle cx="7" cy="7" r="1.3" /><circle cx="11" cy="7" r="1.3" />
    </svg>
  )
}

export function MachineMenu({ items, label, testId }: {
  items: readonly MachineMenuItem[]
  /** Names the trigger and the menu ("App Dev: actions"). */
  label: string
  testId?: string
}) {
  const [open, setOpen] = useState(false)
  useMenuOccludesNativePanes(open, { onBody: true })
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const close = useCallback((refocus: boolean) => {
    setOpen(false)
    setPos(null)
    if (refocus) triggerRef.current?.focus()
  }, [])

  // Placed from the trigger as it is now: below it, or above it when there is
  // no room below. Again whenever a scroll no user made, or a resize, moves it.
  const place = useCallback(() => {
    const t = triggerRef.current?.getBoundingClientRect()
    const h = menuRef.current?.getBoundingClientRect().height ?? 0
    if (!t) return
    const below = t.bottom + GAP
    const top = below + h <= window.innerHeight || t.top - GAP - h < 0 ? below : t.top - GAP - h
    const right = Math.max(0, window.innerWidth - t.right)
    setPos((p) => (p && p.top === top && p.right === right ? p : { top, right }))
  }, [])

  useLayoutEffect(() => { if (open) place() }, [open, place])

  const enabled = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])]

  // The first item that can be pressed takes the focus, once, when the menu
  // is first placed (placed again later, the focus stays where the user put
  // it); a menu whose every item is refused ("2 tabs open") takes it itself,
  // so Escape and Tab still close it from the keyboard.
  const placed = pos !== null
  useLayoutEffect(() => {
    if (!open || !placed) return
    const first = enabled()[0]
    if (first) first.focus()
    else menuRef.current?.focus()
  }, [open, placed])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      close(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, close])

  useMenuFollowsAnchor(open, menuRef, { anchor: () => triggerRef.current, place, close: () => close(false) })

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close(true); return }
    const list = enabled()
    if (list.length === 0) return
    const at = list.indexOf(document.activeElement as HTMLElement)
    let next: number | null = null
    if (e.key === 'ArrowDown') next = at < 0 ? 0 : (at + 1) % list.length
    else if (e.key === 'ArrowUp') next = at < 0 ? list.length - 1 : (at - 1 + list.length) % list.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = list.length - 1
    if (next === null) return
    e.preventDefault()
    list[next].focus()
  }

  if (items.length === 0) return null
  return (
    <span className="relative flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); if (open) close(false); else setOpen(true) }}
        onKeyDown={(e) => {
          // Escape on the trigger closes its open menu; with the menu shut it
          // is the bar's to route (it closes the bar, as from any control in it).
          if (e.key === 'Escape') {
            if (!open) return
            e.preventDefault()
            e.stopPropagation()
            close(true)
            return
          }
          e.stopPropagation()
        }}
        className="w-6 h-[22px] rounded-[6px] inline-grid place-items-center shrink-0 focus-ring transition-colors hover:bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)] hover:text-[var(--text-primary)]"
        style={{ color: open ? 'var(--text-primary)' : 'var(--text-muted)' }}
        data-testid={testId}
      >
        <DotsGlyph />
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          onKeyDown={onKey}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[60] rounded-[9px] border p-1 shadow-xl outline-none"
          style={{
            minWidth: MIN_WIDTH,
            top: pos?.top ?? 0,
            right: pos?.right ?? 0,
            visibility: pos ? 'visible' : 'hidden',
            background: 'var(--surface-overlay)',
            borderColor: 'var(--border-strong)',
          }}
          data-testid={testId ? `${testId}-menu` : undefined}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              aria-disabled={item.disabled || undefined}
              aria-label={item.ariaLabel}
              onClick={() => { if (item.disabled) return; close(true); item.onSelect() }}
              className="w-full flex items-center gap-2 text-left px-2.5 py-1.5 rounded-[6px] text-[12px] font-medium whitespace-nowrap transition-colors enabled:hover:bg-[var(--surface-raised)] focus:bg-[var(--surface-raised)] focus:outline-none disabled:cursor-default"
              style={{ color: item.disabled ? 'var(--text-muted)' : item.danger ? 'var(--status-danger)' : 'var(--text-primary)' }}
              data-testid={testId ? `${testId}-${item.key}` : undefined}
            >
              {item.label}
              {item.disabled && item.why && (
                <span className="ml-auto pl-4 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }} data-testid={testId ? `${testId}-${item.key}-why` : undefined}>{item.why}</span>
              )}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </span>
  )
}
