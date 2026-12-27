// A session card drawn from plain values, for a page that shows the app's own parts (the one short setup). It is the
// card's own markup, classes, state pill and harness pill (components/sidebar/SessionRow.tsx), with no store read and
// nothing to press.
import React, { useEffect } from 'react'
import { CARD_ALERTS, CardHarnessPill, CardStatePill, type CardConn, type CardState, type Harness, harnessName, rgbChannels } from '../components/sidebar/Badges'
import { cardMeterClass } from '../components/sidebar/cardState'
import { meterWidth } from '../lib/meterWidth'
import { injectAttentionStyles } from '../utils/injectAttentionStyles'

export interface SessionCardPartProps {
  name: string
  state: CardState
  conn: CardConn
  /** "Local", or the machine's own name. */
  machine: string
  harness: Harness
  /** The session's own colour, as hex. */
  color: string
  /** What a screen reader hears of the card. */
  label: string
  contextPercent?: number
  account?: { name: string; color: string }
  model?: string
  effort?: string
  uxId?: string
  /** The picture's own words for where it runs, for its state pill. */
  where?: string
  /** The card of the session that is open: lit, as the sidebar lights it. */
  current?: boolean
  /** The session is back, or done: a page that ticks its cards lights this one. */
  ticked?: boolean
}

export default function SessionCardPart({ name, state, conn, machine, harness, color, label, contextPercent, account, model, effort, uxId, where, current, ticked }: SessionCardPartProps) {
  const attention = state === 'waiting'
  useEffect(() => { if (attention) injectAttentionStyles() }, [attention])
  const pct = contextPercent ?? 0
  const shownPct = Math.round(pct)
  return (
    <span
      role="img"
      aria-label={label}
      className="session-card w-full text-left"
      style={{ ['--sc' as string]: rgbChannels(color) } as React.CSSProperties}
      data-kind={harness}
      data-state={state}
      data-attention={attention ? 'true' : undefined}
      data-alert={CARD_ALERTS.has(state) ? 'true' : undefined}
      data-asleep={state === 'sleeping' ? 'true' : undefined}
      data-ux-id={uxId}
      aria-current={current ? 'true' : undefined}
      data-tick={ticked ? '' : undefined}
      data-testid="setup-card-part"
    >
      {attention && <span className="cd-need attention-pulse-bg" aria-hidden="true" data-testid="card-need-glow" />}
      <span className="cd-rows">
        <span className="cd-top">
          <span className="cd-nm"><span className="cd-name">{name}</span></span>
          <CardStatePill conn={conn} state={state} agent={harnessName(harness)} where={where} />
        </span>
        <span className="cd-mach meta"><span className="cd-mach-n">{machine}</span></span>
        {/* A terminal has no context to fill, so no line for it: the sidebar's card has none either. */}
        {harness !== 'shell' && (
          <span className="cd-bar">
            <span className="cd-track"><span className={`meter-fill ${cardMeterClass(shownPct)}`} style={{ width: meterWidth(pct) }} /></span>
            <span className="cd-pct meta">{contextPercent != null ? `${shownPct}%` : ''}</span>
          </span>
        )}
        {account && (
          <span className="cd-acct">
            <span className="cd-acct-dot" style={{ backgroundColor: account.color }} />
            <span className="cd-acct-n meta">{account.name}</span>
          </span>
        )}
        <span className="cd-model"><CardHarnessPill harness={harness} model={model} effort={effort} snap /></span>
      </span>
    </span>
  )
}
