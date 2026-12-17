import { useLayoutEffect, useRef, useState } from 'react'
import { useOnChangeLayout } from '../../stores/paneOcclusionStore'
import { chapters, type Selection } from './scenario'

export function usePreviewState() {
  const root = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  const [trail, setTrail] = useState<Selection[]>(['project'])
  const [overlay, setOverlay] = useState(false)
  const origin = useRef<HTMLElement | Selection | null>(null)
  const restore = useRef(false)
  const selection = trail.at(-1)!

  // The dev shell and the Electron host can give the pane very different widths.
  useLayoutEffect(() => {
    const el = root.current
    if (!el || !window.ResizeObserver) return
    const update = () => setOverlay(el.clientWidth < 1060)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  function go(next: number) {
    if (next < 0 || next >= chapters.length) return
    origin.current = null
    setTrail(['project'])
    setStep(next)
  }
  // The board goes back to the top for another chapter, not at each show of the page.
  useOnChangeLayout(() => {
    const board = root.current?.querySelector<HTMLElement>('.nc-scroll')
    if (board) board.scrollTop = 0
  }, [step])
  // The chapter strip is centred on the chapter again at each show: a hidden strip loses its scroll.
  useLayoutEffect(() => {
    const pane = root.current
    if (!pane) return
    const nav = pane.querySelector<HTMLElement>('.nc-chapters')
    const active = nav?.querySelector<HTMLElement>('[aria-current=step]')
    if (!nav || !active) return
    const centre = () => {
      nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2
    }
    centre()
    if (!window.ResizeObserver) return
    const observer = new ResizeObserver(centre)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [step])

  function select(id: Selection) {
    const active = document.activeElement
    const nested = active instanceof HTMLElement && active.closest('aside') && root.current?.contains(active)
    if (!nested) origin.current = active instanceof HTMLElement ? active : null
    else if (selection === 'project') origin.current = id
    const base = nested ? trail : (['project'] as Selection[])
    const match = base.indexOf(id)
    setTrail(match >= 0 ? base.slice(0, match + 1) : [...base, id])
  }
  function close() {
    restore.current = true
    setTrail(['project'])
  }
  function back() {
    if (trail.length > 2) setTrail(trail.slice(0, -1))
    else close()
  }
  // Once per selection, not again each time the page is shown.
  useOnChangeLayout(() => {
    if (selection !== 'project' || !restore.current) return
    restore.current = false
    const saved = origin.current
    origin.current = null
    const el =
      typeof saved === 'string'
        ? root.current?.querySelector<HTMLButtonElement>('aside [data-origin="' + saved + '"]')
        : saved
    if (el?.isConnected) el.focus()
    if (!el || document.activeElement !== el)
      root.current?.querySelector<HTMLButtonElement>('[aria-current=step]')?.focus()
  }, [selection])
  return { root, step, go, overlay, selection, select, close, back, nested: trail.length > 2 }
}
