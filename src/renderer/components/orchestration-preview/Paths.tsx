import { useLayoutEffect, useRef, useState } from 'react'
import { createStage } from './scene'
import { INACTIVE_WIRE, layout, type Wire, type Layout } from './layout'

function Packet({ wire }: { wire: Wire }) {
  const dot = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = dot.current
    if (!el?.animate || window.matchMedia?.('(prefers-reduced-motion:reduce)').matches) return
    let length = 0
    const frames = wire.points.map((p, i) => {
      const prev = wire.points[i - 1]
      if (prev) length += Math.hypot(p.x - prev.x, p.y - prev.y)
      return { transform: 'translate(' + p.x + 'px,' + p.y + 'px)', offset: length }
    })
    if (length === 0) return
    for (const frame of frames) frame.offset /= length
    const animation = el.animate(
      frames.map((f) => ({ ...f, opacity: 1 })),
      {
        duration: length < 90 ? 520 : 1060,
        delay: wire.id === 'evidence-approval' ? 1510 : wire.id === 'request-checks' ? 1030 : 0,
        easing: 'ease-in-out',
      },
    )
    return () => animation.cancel()
  }, [wire])
  return <i ref={dot} className="nc-packet" />
}
// A visible diagram owns one canvas. A new canvas on resume also handles StrictMode remounts.
function Surface({ drawing }: { drawing: Layout }) {
  const holder = useRef<HTMLSpanElement>(null)
  const [ready, setReady] = useState(false)
  const redraw = useRef<(() => void) | null>(null)
  const latest = useRef(drawing)
  useLayoutEffect(() => {
    latest.current = drawing
    redraw.current?.()
  }, [drawing])
  useLayoutEffect(() => {
    const parent = holder.current!
    if (!window.WebGL2RenderingContext) return
    const el = document.createElement('canvas')
    el.className = 'nc-wires'
    el.hidden = true
    parent.appendChild(el)
    const stage = (() => {
      try {
        return createStage(el)
      } catch {
        return null
      }
    })()
    if (!stage) {
      el.remove()
      return
    }
    let lost = false
    function fallback() {
      el.hidden = true
      setReady(false)
    }
    function paint() {
      if (lost || document.hidden) return
      try {
        stage!.draw(latest.current)
        // The theme this draw read from the document root: the one hook the tests and the page check watch.
        el.dataset.drawnTheme = document.documentElement.dataset.theme ?? ''
        el.hidden = false
        setReady(true)
      } catch {
        fallback()
      }
    }
    function onLoss(e: Event) {
      e.preventDefault()
      lost = true
      fallback()
    }
    // Three restores its internal resources first, then this listener resubmits our mesh.
    function onRestore() {
      lost = false
      paint()
    }
    el.addEventListener('webglcontextlost', onLoss)
    el.addEventListener('webglcontextrestored', onRestore)
    const theme = new MutationObserver(paint)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const preference = window.matchMedia?.('(prefers-color-scheme: dark)')
    preference?.addEventListener('change', paint)
    redraw.current = paint
    paint()
    return () => {
      redraw.current = null
      theme.disconnect()
      preference?.removeEventListener('change', paint)
      el.removeEventListener('webglcontextlost', onLoss)
      el.removeEventListener('webglcontextrestored', onRestore)
      stage.dispose()
      el.remove()
    }
  }, [])
  return (
    <>
      <span ref={holder} aria-hidden="true" className="nc-graphics" />
      {!ready && (
        <svg aria-hidden="true" className="nc-wires" fill="none">
          {drawing.wires.map((w) => (
            <g
              key={w.id}
              stroke={w.active ? 'var(--brand)' : 'var(--' + INACTIVE_WIRE + ')'}
              strokeWidth={w.active ? 2 : 1.5}
            >
              <path d={w.path} />
              {[w.points[0], w.points.at(-1)!].map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={2} />
              ))}
            </g>
          ))}
        </svg>
      )}
    </>
  )
}

export function Paths({ step }: { step: number }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [drawing, setDrawing] = useState<Layout>({ w: 0, h: 0, wires: [] })
  const [visible, setVisible] = useState(false)
  const previous = useRef(step)
  const [moving, setMoving] = useState(false)
  // Whether the board was in view when last seen. It outlives a hide: the page host lets every effect go at a
  // hide and sets them up again at a show, and a pane that began each show as 'not in view' would drop the
  // stage the surface had just built and make a second one when the observer's first report came.
  const seen = useRef(!window.IntersectionObserver)
  useLayoutEffect(() => {
    const board = anchor.current!.parentElement!
    let onPage = true
    const update = () =>
      setVisible(
        onPage &&
          seen.current &&
          !document.hidden &&
          (!board.checkVisibility ||
            board.checkVisibility({ visibilityProperty: true, opacityProperty: true })),
      )
    const hide = () => {
      onPage = false
      update()
    }
    const show = () => {
      onPage = true
      update()
    }
    const view = window.IntersectionObserver
      ? new IntersectionObserver((entries) => {
          seen.current = entries[entries.length - 1].isIntersecting
          update()
        })
      : null
    view?.observe(board)
    const ancestors = new MutationObserver(update)
    for (let node: HTMLElement | null = board; node; node = node.parentElement) {
      ancestors.observe(node, {
        attributes: true,
        attributeFilter: ['hidden', 'style', 'class', 'data-state', 'aria-hidden'],
      })
    }
    // A class mutation can start a fade while the pane is still fully visible.
    // Re-sample the end state without polling or listening to child card effects.
    const effects = ['transitionend', 'transitioncancel', 'animationend', 'animationcancel']
    const settled = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.contains(board)) return
      if (event instanceof TransitionEvent && !['opacity', 'visibility'].includes(event.propertyName)) return
      update()
    }
    for (const type of effects) document.addEventListener(type, settled, true)
    document.addEventListener('visibilitychange', update)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    update()
    return () => {
      view?.disconnect()
      ancestors.disconnect()
      for (const type of effects) document.removeEventListener(type, settled, true)
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
    }
  }, [])
  useLayoutEffect(() => {
    const board = anchor.current!.parentElement!
    const animate = previous.current !== step
    previous.current = step
    if (!visible) {
      setDrawing((prev) => (prev.wires.length ? { w: 0, h: 0, wires: [] } : prev))
      setMoving(false)
      return
    }
    if (!window.ResizeObserver) return
    let lastSize = ''
    function measure() {
      const size = board.clientWidth + 'x' + board.clientHeight
      if (lastSize === size) return
      setMoving(!lastSize && animate)
      lastSize = size
      setDrawing(layout(board, step))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(board)
    return () => observer.disconnect()
  }, [step, visible])
  return (
    <>
      <span ref={anchor} hidden />
      {visible && drawing.wires.length > 0 && <Surface drawing={drawing} />}
      {visible &&
        moving &&
        drawing.wires.filter((w) => w.active).map((w) => <Packet key={step + w.id} wire={w} />)}
    </>
  )
}
