// The status strip drawn from plain values, for a page that shows the app's own parts (the one short setup): the
// strip's own classes (components/session-strip-layout.ts) and usage meters, with no store read and nothing to press.
import React from 'react'
import {
  STRIP_CLASS, STRIP_CONTEXT_PCT_CLASS, STRIP_CONTEXT_TRACK_CLASS, STRIP_CONTROLS_CLASS, STRIP_CONTROL_PILL_CLASS,
  STRIP_METERS_CLASS, STRIP_MIDDLE_ROW_CLASS, STRIP_READINGS_CLASS, STRIP_TELEMETRY_CLASS,
} from '../components/session-strip-layout'
import { RateLimitBar } from '../components/terminal/RateLimitBar'
import { meterWidth } from '../lib/meterWidth'

export interface StatusLinePartProps {
  /** What a screen reader hears of the picture. */
  label: string
  account: { name: string; color: string }
  /** The tokens over the window, as the strip says them. */
  figure: string
  contextPercent: number
  meters: ReadonlyArray<{ label: string; percent: number }>
  /** The controls at the right end, in order. */
  controls: readonly string[]
}

export default function StatusLinePart({ label, account, figure, contextPercent, meters, controls }: StatusLinePartProps) {
  return (
    <div role="img" aria-label={label}>
      <div
        aria-hidden="true"
        className={STRIP_CLASS}
        style={{ background: 'var(--surface-raised)', color: 'var(--text-on-chrome)', borderColor: 'var(--border-subtle)' }}
        data-strip=""
      >
        <span className="flex items-center gap-1 shrink-0" style={{ color: 'var(--text-muted)' }}>
          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: account.color }} />
          <span className="truncate max-w-[14rem]">{account.name}</span>
        </span>
        <div className={STRIP_TELEMETRY_CLASS}>
          <div className={STRIP_READINGS_CLASS}>
            <div className={STRIP_MIDDLE_ROW_CLASS}>
              {figure && <span className="tabular-nums shrink-0">{figure}</span>}
              <span className={STRIP_CONTEXT_TRACK_CLASS} style={{ background: 'var(--surface-sunken)' }}>
                <span className="block h-full rounded-full" style={{ width: meterWidth(contextPercent), background: 'var(--text-muted)' }} />
              </span>
              <span className={STRIP_CONTEXT_PCT_CLASS}>{Math.round(contextPercent)}%</span>
            </div>
            <span className={STRIP_METERS_CLASS}>
              {meters.map((m) => <RateLimitBar key={m.label} label={m.label} pct={m.percent} />)}
            </span>
          </div>
        </div>
        <div className={STRIP_CONTROLS_CLASS}>
          {controls.map((word) => (
            <span key={word} data-setup-pill="" className={STRIP_CONTROL_PILL_CLASS} style={{ background: 'var(--surface-raised)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
              {word}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
