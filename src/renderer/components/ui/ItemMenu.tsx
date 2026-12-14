// The one menu (2.1.3-beta.38, lane MENU38): every right-click and "..."
// menu of the app is this part, the menu of the approved Services and
// Sentinel v4 design (11 Dec 2026, canvas 2db7e0ab91292cecba6c3577), with one
// set of words (menuWords.ts). Moved here from services/ServicesParts.tsx.
//
// A menu is ONE PURE FUNCTION beside its surface that returns its entries
// from plain values (tests/unit/renderer/menu-pins.test.tsx reads them), and
// the surface mounts this part with them while the menu is open, and only
// then: the open state is the caller's. An entry is one of four shapes: an
// item, a rule, a label (a group's name, or the menu's own) or a block (what
// is not a row: a canvas row with its own buttons, a line that is not an item).
//
// What the part holds for every menu:
//  - its place: on the page itself (a portal), fixed, measured unseen and
//    then shown; from a point by placeMenu, from an element under it (over it
//    with no room) by placeMenuUnder, never nearer than 8 px to an edge, with
//    its own scroll when the window is shorter than it. Placed again when its
//    size changes, on a resize, and on a scroll no user made
//    (hooks/useMenuFollowsAnchor.ts); a user's scroll outside it closes it, as
//    does what it opened from going out of view. One z-index, above dialogs
//    and toasts and below the window-close layer (styles.css .svc-menu);
//  - its keys: the focus on its first item when it opens; Down and Up through
//    every item and a block's controls, wrapping; Home, End; Enter and Space
//    press (the items are buttons); Escape and Tab close it. A refused item
//    is a stop and a press on it does nothing;
//  - its focus: back to where it was when the menu opened (the trigger, or
//    the row) on every close, and before an item runs, so a dialog the item
//    opens gives it back there, and an item that moves it (Rename's field)
//    keeps it where it put it;
//  - its outside press: taken in the capture phase, it closes the menu and
//    reaches nothing under it (the rest of the press is swallowed: no
//    full-window backdrop, so a wheel still scrolls what is under it); a
//    context-menu gesture outside is an inert dismiss and never reaches a
//    terminal, whose right-click pastes. A press on its own trigger is outside
//    it: the menu closes and does not open again;
//  - its tab: it closes when its tab leaves the screen, and holds the native
//    panes aside while it is mounted.
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { PagePortal } from './PagePortal'
import { useMenuOccludesNativePanes, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import { useMenuFollowsAnchor } from '../../hooks/useMenuFollowsAnchor'
import { placeMenu, placeMenuUnder, type MenuPlacement } from '../../utils/menuPlacement'
import { isContextMenuGesture } from '../../lib/pointer'
import { MenuTick } from './MenuTick'

/** An item: a press runs it, unless it is refused (`why`). */
export interface MenuItem {
  kind?: 'item'
  id: string
  label: string
  run?: () => void
  /** In place of `run`, for a press that needs the item's own element (what
   *  a popover it raises points at): handed it. */
  runFrom?: (item: HTMLElement) => void
  /** Refused now: greyed, a press does nothing, and this state (1 to 4
   *  words) is said on a small line under it. */
  why?: string | null
  /** It ends, deletes or removes. */
  red?: boolean
  /** Data or a mark at its end (a count, a state). */
  end?: React.ReactNode
  /** Its shortcut, shown at its end (Ctrl+T). */
  keys?: string
  /** The row's own drawing in place of the label's text (a tab row, a
   *  config row, a canvas row). The label still names it to the pins. */
  content?: React.ReactNode
  /** A press runs it and the menu stays open (the notice's Copy line). */
  keepOpen?: boolean
  /** The one of a set that is chosen now (the canvas history's current
   *  version): ticked at the row's start, in a gutter the menu has only
   *  while an item of it can be ticked. Set (true or false) on each item of
   *  the set. */
  tick?: boolean
  /** A switch, on or off now (Compact view): ticked as `tick` is, and a
   *  press flips it. */
  check?: boolean
  /** Its hover. */
  hover?: string
  testId?: string
  /** data-* attributes the tests read beside the test id (data-config). */
  attrs?: Readonly<Record<string, string>>
}
/** A line between two runs of items. */
export interface MenuRule { kind: 'rule'; id: string }
/** One small muted line: a group's name or the menu's own, with its data. */
export interface MenuLabel { kind: 'label'; id: string; label: string; data?: string; testId?: string }
/** What is not a row (a canvas row with its own buttons, a line that is not
 *  an item): drawn as it is; its controls are stops of the menu's keys. */
export interface MenuBlock { kind: 'block'; id: string; render: () => React.ReactNode }
export type MenuEntry = MenuItem | MenuRule | MenuLabel | MenuBlock

export const menuRule = (id: string): MenuRule => ({ kind: 'rule', id })
export const menuLabel = (id: string, label: string, data?: string, testId?: string): MenuLabel => ({ kind: 'label', id, label, ...(data !== undefined ? { data } : {}), ...(testId !== undefined ? { testId } : {}) })
export const menuBlock = (id: string, render: () => React.ReactNode): MenuBlock => ({ kind: 'block', id, render })
export const isMenuItem = (e: MenuEntry): e is MenuItem => e.kind === undefined || e.kind === 'item'

/** Where a menu opens: from an element (its trigger), or from a point (a
 *  right-click) on the element it belongs to (the row), which it follows. */
export type MenuAt = Element | { x: number; y: number; from: Element }

const MARGIN = 8
/** The stops of the keys: the items, and a block's own controls. */
const STOPS = '[role^="menuitem"], .svc-mb :is(button, input, select, textarea, a[href]):not([disabled])'

// The rest of a press that closed a menu from outside it: swallowed, so it
// reaches nothing under it (its click, its context menu). It ends with the
// press, once the task of its last event is done: its release; for a
// context-menu gesture (the right button; Ctrl + the left on macOS), its
// release and its context menu, which may come either side of the release.
// What is not this press is let through and ends it: the next press, a
// click the keyboard made (detail 0), a context menu after a press that
// makes none. A wait ends it whatever comes, so a release the window never
// saw cannot leave the page deaf.
const PRESS_REST = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'dblclick', 'contextmenu'] as const
const PRESS_WAIT_MS = 2000
let endPress: (() => void) | null = null
function swallowRestOfPress(first: Event): void {
  endPress?.()
  const context = isContextMenuGesture(first as MouseEvent)
  // A press is its pointerdown, then its mousedown: that mousedown is still this press.
  let ownMouseDown = first.type === 'pointerdown'
  let sawUp = false
  let sawContext = false
  let soon: ReturnType<typeof setTimeout> | null = null
  const wait = setTimeout(() => end(), PRESS_WAIT_MS)
  const end = () => {
    clearTimeout(wait)
    if (soon !== null) clearTimeout(soon)
    for (const t of PRESS_REST) window.removeEventListener(t, stop, true)
    if (endPress === end) endPress = null
  }
  const stop = (e: Event) => {
    const type = e.type
    if (type === 'pointerdown' || (type === 'mousedown' && !ownMouseDown) || (type === 'click' && (e as MouseEvent).detail === 0) || (type === 'contextmenu' && !context)) { end(); return }
    if (type === 'mousedown') ownMouseDown = false
    e.stopImmediatePropagation()
    if (e.cancelable) e.preventDefault()
    if (type === 'mouseup') sawUp = true
    if (type === 'contextmenu') sawContext = true
    if (soon === null && sawUp && (sawContext || !context)) soon = setTimeout(end, 0)
  }
  for (const t of PRESS_REST) window.addEventListener(t, stop, true)
  endPress = end
}

const dataAttrs = (attrs: Readonly<Record<string, string>> | undefined) => Object.fromEntries(Object.entries(attrs ?? {}).map(([k, v]) => [`data-${k}`, v]))

export function ItemMenu({ label, items, at, onClose, testId, attrs }: {
  /** Names the menu for assistive technology. */
  label: string
  items: readonly MenuEntry[]
  at: MenuAt
  onClose: () => void
  testId?: string
  /** data-* attributes the tests read beside the test id (data-ux-id), as an item's. */
  attrs?: Readonly<Record<string, string>>
}) {
  useMenuOccludesNativePanes()
  const onScreen = useSurfaceOnScreen()
  const ref = useRef<HTMLDivElement>(null)
  const uid = useId()
  const [pos, setPos] = useState<MenuPlacement | null>(null)
  // Where the focus goes back to: the trigger; from a point, the row it
  // opened on where the row takes the focus, else what held it.
  const [back] = useState<HTMLElement | null>(() => {
    if (at instanceof HTMLElement) return at
    if (!(at instanceof Element) && at.from instanceof HTMLElement && at.from.tabIndex >= 0) return at.from
    return document.activeElement instanceof HTMLElement ? document.activeElement : null
  })
  const latest = useRef({ at, onClose })
  useLayoutEffect(() => { latest.current = { at, onClose } })

  const closed = useRef(false)
  const giveFocusBack = useCallback(() => { if (back?.isConnected) back.focus({ preventScroll: true }) }, [back])
  const close = useCallback(() => {
    if (closed.current) return
    closed.current = true
    giveFocusBack()
    latest.current.onClose()
  }, [giveFocusBack])
  // Closed from outside (its caller, a hidden tab) while it held the focus: the focus goes back too.
  useLayoutEffect(() => () => { if (ref.current?.contains(document.activeElement)) giveFocusBack() }, [giveFocusBack])

  // A point's offset from its row when the menu opened: a scroll no user made moves the menu with its row.
  const offset = useRef<{ dx: number; dy: number } | null>(null)
  const place = useCallback(() => {
    const el = ref.current
    if (!el) return
    const a = latest.current.at
    const box = el.getBoundingClientRect()
    const size = { width: box.width, height: el.scrollHeight + Math.max(0, box.height - el.clientHeight), viewportWidth: window.innerWidth, viewportHeight: window.innerHeight, margin: MARGIN }
    let p: MenuPlacement
    if (a instanceof Element) {
      p = placeMenuUnder({ anchor: a.getBoundingClientRect(), ...size })
    } else {
      const r = a.from.getBoundingClientRect()
      if (!offset.current) offset.current = { dx: a.x - r.left, dy: a.y - r.top }
      p = placeMenu({ x: r.left + offset.current.dx, y: r.top + offset.current.dy, ...size })
    }
    setPos((q) => (q && q.left === p.left && q.top === p.top && q.maxHeight === p.maxHeight ? q : p))
  }, [])
  // Placed when it opens, when what it opens from changes and when its entries do.
  const lastAt = useRef<MenuAt | null>(null)
  useLayoutEffect(() => {
    if (lastAt.current !== at) { offset.current = null; lastAt.current = at }
    place()
  }, [at, items, place])
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => place())
    ro.observe(el)
    return () => ro.disconnect()
  }, [place])
  useMenuFollowsAnchor(true, ref, {
    anchor: () => { const a = latest.current.at; return a instanceof Element ? a : a.from },
    place,
    close,
  })

  const stops = () => Array.from(ref.current?.querySelectorAll<HTMLElement>(STOPS) ?? [])
  // The first item takes the focus once the placed, visible menu is drawn (a hidden one cannot take it).
  const placed = pos !== null
  useLayoutEffect(() => {
    if (!placed) return
    const first = stops()[0]
    if (first) first.focus({ preventScroll: true })
    else ref.current?.focus({ preventScroll: true })
  }, [placed])
  // A press that keeps it open can take its own item away (Show withdrawn):
  // the focus, left on nothing, comes back to its first item.
  useLayoutEffect(() => {
    if (!placed || (document.activeElement && document.activeElement !== document.body)) return
    const first = stops()[0]
    if (first) first.focus({ preventScroll: true })
    else ref.current?.focus({ preventScroll: true })
  })

  // Its tab left the screen: it closes.
  useEffect(() => { if (!onScreen) close() }, [onScreen, close])

  // A press outside it: closes it, and reaches nothing under it. A context
  // menu outside it, however it came (a press, a key), is an inert dismiss:
  // it never reaches a terminal, whose right-click pastes.
  useEffect(() => {
    const onDown = (e: Event) => {
      if (ref.current?.contains(e.target as Node)) return
      e.stopImmediatePropagation()
      if (e.cancelable) e.preventDefault()
      swallowRestOfPress(e)
      close()
    }
    const onContext = (e: Event) => {
      if (ref.current?.contains(e.target as Node)) return
      e.stopImmediatePropagation()
      e.preventDefault()
      close()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('contextmenu', onContext, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('contextmenu', onContext, true)
    }
  }, [close])

  // Escape while the focus is somewhere else (moved off it without a press): the menu first.
  useEffect(() => {
    if (!onScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || ref.current?.contains(e.target as Node)) return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onScreen, close])

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const list = stops()
    const i = list.indexOf(document.activeElement as HTMLElement)
    const go = (to: number) => {
      e.preventDefault()
      e.stopPropagation()
      if (list.length > 0) list[(to + list.length) % list.length].focus({ preventScroll: true })
    }
    if (e.key === 'ArrowDown') go(i < 0 ? 0 : i + 1)
    else if (e.key === 'ArrowUp') go(i < 0 ? list.length - 1 : i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(list.length - 1)
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close() }
    else if (e.key === 'Enter' || e.key === ' ') e.stopPropagation()
  }

  const press = (it: MenuItem, el: HTMLElement) => {
    // Refused, or the menu is already closing (a second press before its caller took it away): nothing runs.
    if (it.why || closed.current) return
    const go = () => (it.runFrom ? it.runFrom(el) : it.run?.())
    if (it.keepOpen) { go(); return }
    close()
    go()
  }

  // The last item of the run of refused items `i` is in: their reason is said once, under it.
  const runEnd = (i: number): number => {
    let j = i
    for (let k = i + 1; k < items.length; k++) {
      const n = items[k]
      if (!isMenuItem(n) || !n.why || n.why !== (items[i] as MenuItem).why) break
      j = k
    }
    return j
  }
  const whyId = (i: number) => `${uid}-why-${i}`
  // The tick's gutter: only while an item of the menu can be ticked.
  const ticks = items.some((e) => isMenuItem(e) && (e.tick !== undefined || e.check !== undefined))

  const stopHere = (e: React.SyntheticEvent) => e.stopPropagation()
  return (
    <PagePortal>
      <div
        ref={ref}
        role="menu"
        aria-label={label}
        tabIndex={-1}
        className="svc-menu"
        data-item-menu=""
        data-ticks={ticks ? '' : undefined}
        data-testid={testId}
        {...dataAttrs(attrs)}
        style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, maxHeight: pos?.maxHeight, visibility: pos ? undefined : 'hidden' }}
        onKeyDown={onKeyDown}
        onPointerDown={stopHere}
        onMouseDown={stopHere}
        onClick={stopHere}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation() }}
      >
        {items.map((e, i) => {
          if (e.kind === 'rule') return <div key={e.id} role="separator" className="svc-mr" />
          if (e.kind === 'label') {
            return (
              <div key={e.id} className="svc-ml" data-testid={e.testId}>
                <span>{e.label}</span>
                {e.data !== undefined && <span className="svc-ml-d">{e.data}</span>}
              </div>
            )
          }
          if (e.kind === 'block') return <div key={e.id} className="svc-mb">{e.render()}</div>
          const off = !!e.why
          const last = off ? runEnd(i) : i
          const ticked = e.check ?? e.tick
          return (
            <React.Fragment key={e.id}>
              <button
                type="button"
                role={e.check !== undefined ? 'menuitemcheckbox' : e.tick !== undefined ? 'menuitemradio' : 'menuitem'}
                aria-checked={ticked}
                tabIndex={-1}
                className="svc-mi"
                aria-disabled={off ? 'true' : undefined}
                aria-describedby={off ? whyId(last) : undefined}
                data-red={e.red ? '' : undefined}
                data-content={e.content ? '' : undefined}
                title={e.hover}
                data-testid={e.testId}
                {...dataAttrs(e.attrs)}
                onClick={(ev) => press(e, ev.currentTarget)}
              >
                {ticks && <MenuTick on={!!ticked} className="svc-mi-tick" />}
                {e.content ?? <span className="svc-mi-l">{e.label}</span>}
                {e.end != null && <span className="svc-mi-end">{e.end}</span>}
                {e.keys && <span className="svc-mi-keys">{e.keys}</span>}
              </button>
              {off && last === i && <div id={whyId(i)} className="svc-mi-why" data-testid={e.testId ? `${e.testId}-why` : undefined}>{e.why}</div>}
            </React.Fragment>
          )
        })}
      </div>
    </PagePortal>
  )
}

/** The one "..." (an item's, a head's): opens its menu. One glyph, drawn at
 *  14 px, so a surface whose class does not size it is not left at the full
 *  button; a surface's class may still resize it (default svc-dots,
 *  styles.css). `disabled` is the one disabled way: aria-disabled, dimmed,
 *  a press does nothing. */
export function DotsButton({ label, expanded, onOpen, testId, className = 'svc-dots', title, disabled, tabIndex, ref }: {
  label: string
  expanded: boolean
  onOpen: (button: HTMLElement) => void
  testId?: string
  className?: string
  /** Its hover, where it is not its label. */
  title?: string
  /** Nothing to open now: it stays drawn, greyed. */
  disabled?: boolean
  /** -1 on a row that takes the focus itself (its menu opens from the row's keys too). */
  tabIndex?: number
  /** Its button, for a surface that gives the focus back to it. */
  ref?: React.Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={ref}
      type="button"
      className={className}
      aria-haspopup="menu"
      aria-expanded={expanded}
      aria-disabled={disabled ? 'true' : undefined}
      aria-label={label}
      title={title ?? label}
      tabIndex={tabIndex}
      data-testid={testId}
      style={disabled ? { opacity: 0.4, cursor: 'default' } : undefined}
      onClick={(e) => { e.stopPropagation(); if (!disabled) onOpen(e.currentTarget) }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="19" cy="12" r="1.6" fill="currentColor" /></svg>
    </button>
  )
}
