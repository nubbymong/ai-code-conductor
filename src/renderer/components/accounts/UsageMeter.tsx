// The usage mark (2.1.3-beta.32, the approved "Accounts page" mockup v1,
// its `.um`; review F2 on lane L7): thin rails, each a window's share used.
// A card draws two, the 5h window over the week, in place of beta.31's dot;
// a window's row in the right bar draws one. A rail is neutral, and red from
// METER_OUT_AT used. No motion: a rail is drawn at its share.
import React from 'react'
import { METER_MAX_PX, METER_MIN_PX } from './layout'

/** A rail turns red from this share used (the mockup's `data-out`). */
export const METER_OUT_AT = 90

const clamp = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0)

/** The mark: `rails` top to bottom (a card: the 5h window's share, then the
 *  week's; a bar row: its window's). `label` names every window it stands
 *  for ("5h 3% used · Weekly 76% used"): its accessible name. */
export function UsageMeter({ rails, label, wide = false, testId = 'accounts-meter' }: { rails: readonly number[]; label: string; wide?: boolean; testId?: string }) {
  const one = rails.length === 1
  const h = one ? 4 : 3
  return (
    <span
      role="img"
      aria-label={label}
      className={`inline-grid ${wide ? 'w-full' : 'shrink grow-0'}`}
      style={{
        gridTemplateRows: rails.map(() => `${h}px`).join(' '),
        rowGap: one ? 0 : 2,
        ...(wide ? {} : { flexBasis: METER_MAX_PX, minWidth: METER_MIN_PX }),
      }}
      data-testid={testId}
    >
      {rails.map((u, i) => {
        const used = clamp(u)
        const out = used >= METER_OUT_AT
        return (
          <span
            key={i}
            className="relative block overflow-hidden rounded-full"
            style={{ height: h, background: 'var(--surface-sunken)' }}
            data-testid="accounts-meter-rail"
            data-used={used}
            {...(out ? { 'data-out': '' } : {})}
          >
            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${used}%`, background: out ? 'var(--status-danger)' : 'var(--text-muted)' }} />
          </span>
        )
      })}
    </span>
  )
}
