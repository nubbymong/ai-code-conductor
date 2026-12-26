// The Feature Guide's stage (2.1.3-beta.45, GUIDE45): the recorded window seen
// through a step's view, as one picture whose words are the step's title and
// sentence. It holds the layers of the step it shows, and of the next once this
// one rests; a page that is not shown is given no plan and holds none. A build
// without pictures says so in the same box.
import React, { useEffect, useMemo, useRef } from 'react'
import { Pointer } from './Pointer'
import { layerRange, neededLayers, stateAt, viewAt, type GuidePack, type StepPlan } from './player'
import { pictureUrl } from './pictures'
import type { Stage as Size } from './view'

export const NO_PICTURES = 'The pictures come with the installed app.'

export interface StageProps {
  /** The words of the step shown: what the picture is. */
  label: string
  pack: GuidePack | null
  plan: StepPlan | null
  /** The next step's, whose pictures are put in before it shows. */
  next: StepPlan | null
  /** Milliseconds into the step. */
  x: number
  size: Size | null
  onSize: (size: Size) => void
  /** This build has no picture of this feature. */
  missing: boolean
}

export function Stage({ label, pack, plan, next, x, size, onSize, missing }: StageProps) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver((entries) => {
      const r = entries[entries.length - 1].contentRect
      if (r.width > 0 && r.height > 0) onSize({ w: r.width, h: r.height })
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [onSize])

  const resting = !!plan && x >= plan.h0
  const ahead = resting ? next : null
  const held = useMemo(() => {
    if (!pack || !plan) return []
    const all = new Set(neededLayers(plan, pack.layers))
    if (ahead) for (const i of neededLayers(ahead, pack.layers)) all.add(i)
    return [...all].sort((a, b) => a - b)
  }, [pack, plan, ahead])

  const drawn = pack && plan && size
  let screen: React.ReactNode = null
  if (drawn) {
    const view = viewAt(plan, x, size)
    const [from, to] = layerRange(pack.layers, stateAt(plan, x))
    screen = (
      <div className="fg-screen" data-testid="guide-screen" style={{ width: pack.window.width, height: pack.window.height, transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`, ['--u' as string]: String(1 / view.s) }}>
        <div className="fg-lay">
          {held.map((i) => {
            const l = pack.layers[i]
            return <img key={i} alt="" decoding="async" data-layer={i} src={pictureUrl(pack.images[l.i].name)} style={{ left: l.x, top: l.y, width: l.w, height: l.h, display: i >= from && i < to ? 'block' : 'none' }} />
          })}
        </div>
        <Pointer plan={plan} x={x} scale={view.s} />
      </div>
    )
  }
  return (
    <div ref={box} className="fg-stage" data-testid="guide-stage" {...(missing ? {} : { role: 'img', 'aria-label': label })}>
      {missing ? <p className="fg-nopic" data-testid="guide-no-pictures">{NO_PICTURES}</p> : screen}
    </div>
  )
}
