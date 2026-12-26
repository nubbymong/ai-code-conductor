// What lies over the picture (2.1.3-beta.45, GUIDE45): the rings round what a
// step is about, the pointer and the ripple of its press. All stand in the
// recorded window's pixels and keep their size on screen whatever the view's.
import React from 'react'
import { pointerAt, pressAt, ringsAt, type StepPlan } from './player'

export function Pointer({ plan, x, scale }: { plan: StepPlan; x: number; scale: number }) {
  const at = pointerAt(plan, x)
  const press = pressAt(plan, x)
  const size = 1 / scale
  return (
    <>
      <div className="fg-rings" data-testid="guide-rings">
        {ringsAt(plan, x).map((r, i) => (
          <span key={i} className="fg-ring" data-testid="guide-ring" style={{ left: r.box[0] - 3, top: r.box[1] - 3, width: r.box[2] + 6, height: r.box[3] + 6, opacity: r.opacity }} />
        ))}
      </div>
      {at && press.ripple > 0 && (
        <span className="fg-rip" data-testid="guide-ripple" style={{ opacity: (1 - press.ripple) * 0.9, transform: `translate(${at[0]}px, ${at[1]}px) scale(${(0.35 + press.ripple * 1.1) * size})` }} />
      )}
      {at && (
        <span className="fg-ptr" data-testid="guide-pointer" style={{ opacity: at[2], transform: `translate(${at[0]}px, ${at[1]}px) scale(${(press.down ? 0.86 : 1) * size}) translate(-3px, -2px)` }}>
          <svg viewBox="0 0 22 22" aria-hidden="true" focusable="false">
            <path d="M3 2.2 L3 17.6 L7.3 13.9 L10.2 20.2 L13 19 L10.1 12.8 L15.8 12.6 Z" />
          </svg>
        </span>
      )}
    </>
  )
}
