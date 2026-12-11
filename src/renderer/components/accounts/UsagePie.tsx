// The pie (2.1.3-beta.33 lane V2; the approved "Accounts page" mockup v2,
// canvas ba7f756cc922d4c5915f4098, its `.pie`; the owner, 2026-12-09: "WHy
// didnt we just go for a simple pie charts"). One filled pie of a window's
// share used, from 12 o'clock, clockwise, in its band's colour, on a plate
// in the same colour's tint: the one band rule (usage-dots.tsx ragFor, the
// Switch Account pill's states), grey with no share. A card draws one for
// its week; each row of the right bar's Usage section one for its window. A
// change of share or of band eases on the app's motion (styles.css --m and
// --m-ease, which reduced motion sets to none). It replaces v1's rails
// (UsageMeter) and the card's spark.
import React from 'react'
import { RAG_TOKEN, type RagState } from '../usage-dots'
import { PIE_PX } from './layout'

/** A pie's band: the share's, or `none` where it is not known. */
export type PieBand = RagState | 'none'

/** Each band's colour: the share's state, grey when not known. */
export const PIE_COLOUR: Readonly<Record<PieBand, string>> = Object.freeze({ ...RAG_TOKEN, none: 'var(--text-muted)' })

const EASE = 'var(--m) var(--m-ease)'
const tint = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, transparent)`
const clamp = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0)

/** `used`: the share used, 0 to 100 (null: not known, an empty grey plate).
 *  `label`: its words ("Weekly 20% used"), its accessible name; without
 *  one it is a picture only, beside words that say it. `size`: its side in
 *  pixels (2.1.3-beta.34: the Memory page's index meter draws it at 18). */
export function UsagePie({ used, band, label, testId = 'accounts-pie', size = PIE_PX }: { used: number | null; band: PieBand; label?: string; testId?: string; size?: number }) {
  const share = used === null ? 0 : clamp(used)
  const c = PIE_COLOUR[band]
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      focusable="false"
      className="block shrink-0 overflow-visible"
      style={{ transform: 'rotate(-90deg)' }}
      data-testid={testId}
      data-band={band}
      data-used={share}
    >
      <circle cx="16" cy="16" r="15.5" style={{ fill: tint(c, 16), stroke: tint(c, 46), strokeWidth: 1, transition: `fill ${EASE}, stroke ${EASE}` }} data-part="plate" />
      <circle cx="16" cy="16" r="8" pathLength={100} style={{ fill: 'none', stroke: c, strokeWidth: 16, strokeDasharray: `${share} 100`, transition: `stroke-dasharray ${EASE}, stroke ${EASE}` }} data-part="used" />
    </svg>
  )
}

/** A pie's place while the first reading is on its way: a round shimmer the
 *  pie's size, so nothing moves when the pie lands. */
export function PendingPie({ testId = 'accounts-pie-pending' }: { testId?: string }) {
  return <span className="statusline-pending-track bg-surface1 rounded-full shrink-0" style={{ width: PIE_PX, height: PIE_PX }} aria-hidden data-testid={testId} />
}
