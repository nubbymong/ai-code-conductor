// An account line's right-click menu (2.1.3-beta.31,
// nubbymong/aicc_planning#534, point 9): Open details, Rename, Make inactive
// or Make active, Mark as throwaway (or Not a throwaway), each only where
// the details bar has it (AccountDetails accountAbilities). The rarer
// actions stay in the "..." of the right bar's head.
//
// The page mounts it only while it is open, at the pointer: it holds the
// native panes aside for as long as it is mounted, and portals onto
// document.body with that hold (RowMenu's pattern), so no line's overflow
// clips it. Keyboard: the first item takes focus, arrows move, Escape and
// Tab close it; a click outside closes it too. Escape, Tab and a choice give
// the focus back to the line it opened from (`restoreFocus`), before the
// choice runs (so a choice that moves the focus on, Rename to the name
// field, still does). Scrolling and resizing (2.1.3-beta.37): a user's scroll
// outside it (the wheel, a touch drag) closes it; any other scroll and a
// resize move it with its line (`anchor`), by as far as the line has moved,
// and close it only when the line is gone or out of view
// (hooks/useMenuFollowsAnchor.ts). Before, any scroll anywhere closed it.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMenuOccludesNativePanes } from '../../stores/paneOcclusionStore'
import { useMenuFollowsAnchor } from '../../hooks/useMenuFollowsAnchor'

export interface LineMenuItem {
  key: string
  label: string
  onSelect: () => void
}

const GAP = 2

export function LineMenu({ at, items, label, onClose, restoreFocus, anchor }: {
  /** The pointer's place, in the window's coordinates. */
  at: { x: number; y: number }
  items: readonly LineMenuItem[]
  label: string
  onClose: () => void
  /** Give the focus back to the line the menu opened from. */
  restoreFocus?: () => void
  /** The line it opened from: a scroll no user made moves the menu with it,
   *  and the menu closes when it is gone or out of view. */
  anchor: () => HTMLElement | null
}) {
  useMenuOccludesNativePanes(true, { onBody: true })
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const anchorRef = useRef(anchor)
  useLayoutEffect(() => { anchorRef.current = anchor })

  // How far the line has moved since the menu opened at the pointer, summed
  // a step at a time (a line drawn anew adds nothing, so the menu never jumps).
  const moved = useRef({ x: 0, y: 0 })
  const last = useRef<{ el: Element; left: number; top: number } | null>(null)
  const track = useCallback(() => {
    const el = anchorRef.current()
    if (!el) { last.current = null; return }
    const r = el.getBoundingClientRect()
    if (last.current && last.current.el === el) {
      moved.current.x += r.left - last.current.left
      moved.current.y += r.top - last.current.top
    }
    last.current = { el, left: r.left, top: r.top }
  }, [])

  const place = useCallback(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const x = at.x + moved.current.x
    const y = at.y + moved.current.y
    const left = Math.max(0, Math.min(x + GAP, window.innerWidth - r.width - GAP))
    const top = y + GAP + r.height <= window.innerHeight ? y + GAP : Math.max(0, y - GAP - r.height)
    setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }))
  }, [at.x, at.y])

  // Opened (or opened again elsewhere): at the pointer, the line's place noted.
  useLayoutEffect(() => {
    moved.current = { x: 0, y: 0 }
    last.current = null
    track()
    place()
  }, [place, track])

  // The first item takes the focus when the menu is first placed, and again
  // when it opens at another pointer place; moved with its line, the focus
  // stays where the user put it.
  const opened = pos !== null
  useLayoutEffect(() => {
    if (opened) ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [opened, at.x, at.y])

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose() }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [onClose])

  useMenuFollowsAnchor(true, ref, { anchor: () => anchorRef.current(), place: () => { track(); place() }, close: onClose })

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const list = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const i = list.indexOf(document.activeElement as HTMLElement)
    let next: number | null = null
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); onClose(); restoreFocus?.(); return }
    if (e.key === 'ArrowDown') next = i < 0 ? 0 : (i + 1) % list.length
    else if (e.key === 'ArrowUp') next = i < 0 ? list.length - 1 : (i - 1 + list.length) % list.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = list.length - 1
    if (next === null || list.length === 0) return
    e.preventDefault()
    list[next].focus()
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      onKeyDown={onKey}
      className="fixed z-[60] rounded-[9px] border p-1 shadow-xl min-w-[188px]"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden', background: 'var(--surface-overlay)', borderColor: 'var(--border-strong)' }}
      data-testid="accounts-line-menu"
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="menuitem"
          tabIndex={-1}
          onClick={() => { onClose(); restoreFocus?.(); item.onSelect() }}
          className="w-full text-left px-2.5 py-1.5 rounded-[6px] text-[12.5px] transition-colors hover:bg-[var(--surface-raised)] focus:bg-[var(--surface-raised)] focus:outline-none"
          style={{ color: 'var(--text-primary)' }}
          data-testid={`accounts-line-menu-${item.key}`}
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body,
  )
}
