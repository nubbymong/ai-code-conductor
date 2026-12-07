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
// Tab close it; a click outside, a scroll or a resize closes it too. Escape,
// Tab and a choice give the focus back to the line it opened from
// (`restoreFocus`), before the choice runs (so a choice that moves the focus
// on, Rename to the name field, still does).
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMenuOccludesNativePanes } from '../../stores/paneOcclusionStore'

export interface LineMenuItem {
  key: string
  label: string
  onSelect: () => void
}

const GAP = 2

export function LineMenu({ at, items, label, onClose, restoreFocus }: {
  /** The pointer's place, in the window's coordinates. */
  at: { x: number; y: number }
  items: readonly LineMenuItem[]
  label: string
  onClose: () => void
  /** Give the focus back to the line the menu opened from. */
  restoreFocus?: () => void
}) {
  useMenuOccludesNativePanes(true, { onBody: true })
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const left = Math.max(0, Math.min(at.x + GAP, window.innerWidth - r.width - GAP))
    const top = at.y + GAP + r.height <= window.innerHeight ? at.y + GAP : Math.max(0, at.y - GAP - r.height)
    setPos({ left, top })
  }, [at.x, at.y])

  useLayoutEffect(() => {
    if (pos) ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [pos])

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose() }
    const onMove = () => onClose()
    document.addEventListener('mousedown', onDown)
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [onClose])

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
