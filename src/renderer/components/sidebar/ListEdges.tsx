// The edges of a list with no scrollbar (2.1.3-beta.44, lane SIDE44). The left panel's lists draw no bar; a chevron lies
// over the bottom edge while there is more below, one over the top edge while there is more above. A press moves the list by
// a page less a card, and holding it goes on. It reads the list's own three numbers on scroll and on a size change of the
// list or of what is in it, and listens to its own list only. The wheel, the trackpad and the keys move a list as they did,
// with the pointer on a chevron too: the chevrons are for the hand that wants to press, so they are out of the tab order.
import React, { useCallback, useEffect, useRef, useState } from 'react'

/** A press waits this long before it goes on, and then moves again at every step. */
export const HOLD_DELAY_MS = 400
export const HOLD_STEP_MS = 200

export interface Edges { above: boolean; below: boolean }

/** What of a list is out of sight, from its own three numbers. A pixel of rounding is not more. */
export function listEdges(el: Pick<HTMLElement, 'scrollTop' | 'clientHeight' | 'scrollHeight'> | null): Edges {
  if (!el) return { above: false, below: false }
  return { above: el.scrollTop > 1, below: el.scrollTop + el.clientHeight < el.scrollHeight - 1 }
}

/** One press moves a page less a card, so one card stays to read on from; never less than half a page. */
export function pageStep(page: number, card: number): number {
  return Math.max(page - card, Math.ceil(page / 2))
}

/** The cards of the lists: a config row, a session card. */
const CARD = '.q2-row, .session-card'

type Way = keyof Edges

export function ListEdges({ listRef, onOverflow, card = CARD, names = { above: 'Scroll up', below: 'Scroll down' } }: {
  listRef: React.RefObject<HTMLElement | null>
  /** What one line of the list is (a page's move keeps one to read on from). */
  card?: string
  /** The two chevrons' names. */
  names?: Readonly<Record<Way, string>>
  /** Whether the list holds more than it shows, told as it is read. */
  onOverflow?: (overflowing: boolean) => void
}) {
  const [edges, setEdges] = useState<Edges>({ above: false, below: false })
  // A row, a card or a group of the list is being dragged: the chevrons then take no pointer events.
  const [dragged, setDragged] = useState(false)
  const report = useRef(onOverflow)
  report.current = onOverflow
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // The chevron a pointer pressed: the press has moved the list at its start, so the click the browser makes of it moves
  // nothing more.
  const pressed = useRef<Way | null>(null)
  const down = useRef(false)

  const read = useCallback((): Edges => {
    const next = listEdges(listRef.current)
    // A chevron that goes takes its press with it: no release and no click will reach it.
    if (pressed.current && !next[pressed.current]) pressed.current = null
    setEdges((was) => (was.above === next.above && was.below === next.below ? was : next))
    report.current?.(next.above || next.below)
    return next
  }, [listRef])

  const letGo = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
  }, [])

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const onScroll = () => { read() }
    list.addEventListener('scroll', onScroll, { passive: true })
    // The list's own box, and the boxes of what is in it: one of them changes whenever what it holds changes height.
    const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(onScroll)
    sizes?.observe(list)
    for (const child of Array.from(list.children)) sizes?.observe(child)
    const rows = new MutationObserver((changes) => {
      for (const change of changes) {
        change.addedNodes.forEach((n) => { if (n instanceof Element) sizes?.observe(n) })
        change.removedNodes.forEach((n) => { if (n instanceof Element) sizes?.unobserve(n) })
      }
      read()
    })
    rows.observe(list, { childList: true })
    read()
    // While something of the list is dragged the whole edge is the list's: it scrolls, and it takes the drop. A drop can
    // draw the dragged row anew, so no dragend comes: the drop ends it, and so does the first pointer move (none comes
    // while a drag is under way).
    const lifted = () => setDragged(true)
    const set = () => setDragged(false)
    list.addEventListener('dragstart', lifted)
    for (const over of ['dragend', 'drop', 'pointermove']) list.addEventListener(over, set)
    return () => {
      list.removeEventListener('scroll', onScroll)
      list.removeEventListener('dragstart', lifted)
      for (const over of ['dragend', 'drop', 'pointermove']) list.removeEventListener(over, set)
      sizes?.disconnect()
      rows.disconnect()
      letGo()
    }
  }, [listRef, read, letGo])

  /** One press's move, at once. False when there is no more that way. */
  const move = (way: Way): boolean => {
    const list = listRef.current
    if (!list) return false
    const step = pageStep(list.clientHeight, list.querySelector<HTMLElement>(card)?.offsetHeight ?? 0)
    list.scrollTop += way === 'below' ? step : -step
    return read()[way]
  }

  /** A press: move, and go on while it is held and there is more. */
  const press = (way: Way) => {
    letGo()
    if (!move(way)) return
    timer.current = setTimeout(function again() {
      if (move(way)) timer.current = setTimeout(again, HOLD_STEP_MS)
    }, HOLD_DELAY_MS)
  }

  const handlers = (way: Way) => ({
    // The focus stays where it was, so the list's keys still reach it. A press that takes its chevron away removes the
    // button before its mousedown, so the main button's pointerdown is cancelled too.
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      down.current = true
      pressed.current = way
      press(way)
    },
    onPointerUp: () => { down.current = false; letGo() },
    onPointerCancel: () => { down.current = false; pressed.current = null; letGo() },
    onPointerLeave: () => {
      // Dragged off while held: no click follows. A touch leaves after its release, and its click still comes.
      if (down.current) { down.current = false; pressed.current = null }
      letGo()
    },
    // With no press before it (a screen reader, a key) a click moves once.
    onClick: () => { if (!pressed.current) move(way); pressed.current = null },
    // The chevron lies over the list, not inside it: its wheel is handed to the list, as over a card. Ctrl zooms.
    onWheel: (e: React.WheelEvent) => { if (!e.ctrlKey && listRef.current) listRef.current.scrollTop += e.deltaY },
  })

  const style: React.CSSProperties | undefined = dragged ? { pointerEvents: 'none' } : undefined

  return (
    <>
      {edges.above && <span className="ledge-fade" data-edge="above" data-testid="list-fade-up" aria-hidden="true" />}
      {edges.above && (
        <button type="button" tabIndex={-1} className="ledge" data-edge="above" data-testid="list-edge-up" aria-label={names.above} style={style} {...handlers('above')}>
          <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 7.5 6 4.5 9 7.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      )}
      {edges.below && <span className="ledge-fade" data-edge="below" data-testid="list-fade-down" aria-hidden="true" />}
      {edges.below && (
        <button type="button" tabIndex={-1} className="ledge" data-edge="below" data-testid="list-edge-down" aria-label={names.below} style={style} {...handlers('below')}>
          <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      )}
    </>
  )
}
