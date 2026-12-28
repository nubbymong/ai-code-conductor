import React from 'react'
import { DotsButton, type MenuAt } from '../ui/ItemMenu'
import { WaitEdge } from '../ui/Waiting'
import type { DiagnosticsSnapshot, ServiceHealth, WeekTotal } from '../../../shared/service-health'
import {
  SPARK_H, SPARK_W, freezesCopyText, relaunchOf, restartOf, serviceFigures, serviceReason, serviceState, sparkPaths, weekCopyText, weekLengthText,
  type Figure, type ItemState,
} from './servicesModel'

// 2.1.3-beta.32 (plan v3.3 lane L17 step L17.2): the parts of
// the Services overlay (ConductorServicesPanel.tsx), as the approved Services
// v3 draws them. Words: a state is one word, an action one to three;
// a reason line is data and is marked `data-reason`.

/** A state: a dot and its word, in its colour. The dot and word stand in
 *  their own wrapper, the word in its own span (2.1.3-beta.36, v4's pixel
 *  fix), so the pill's colour and the word's change ease apart. */
export function StatePill({ state, testId }: { state: ItemState; testId?: string }) {
  return (
    <span className="svc-st" data-tone={state.tone} role="img" aria-label={state.word} title={state.word} data-testid={testId}>
      <span className="svc-st-in">
        <span className="svc-dot" />
        <span className="svc-st-w">{state.word}</span>
      </span>
    </span>
  )
}

/** A label and its figure, as a counter. */
export function FigureCell({ f }: { f: Figure }) {
  return (
    <span className="svc-kv-i" title={f.title} data-wide={f.wide ? '' : undefined}>
      <span className="svc-k">{f.k}</span>
      <span className="svc-v" data-hot={f.hot ? '' : undefined}>{f.v}</span>
    </span>
  )
}

/** A service: its name, where it listens, its state and its menu; why it is
 *  down with the one action that fixes it; its counters in Advanced. Nothing
 *  opens at a press; its menu is its dots, or a right click on it. */
export function ServiceRow({ s, now, cpus, advanced, menuOpen, onMenu, onRestart, onRelaunch }: {
  s: ServiceHealth
  now: number
  /** This computer's processors, which a measured CPU figure is a share of. */
  cpus?: number
  advanced: boolean
  menuOpen: boolean
  onMenu: (at: MenuAt) => void
  onRestart: () => void
  onRelaunch?: () => void
}) {
  const state = serviceState(s)
  const restart = restartOf(s)
  // The MCP server, down: Relaunch starts it again (2.1.3-beta.34).
  const relaunch = !restart.enabled && !!onRelaunch && relaunchOf(s)
  const reason = serviceReason(s)
  const figures = serviceFigures(s, now, cpus)
  const why = state.tone === 'needs' && (reason !== null || restart.enabled || relaunch)
  return (
    <div
      className="svc-row"
      role="group"
      aria-label={s.label}
      data-service-id={s.id}
      data-tone={state.tone}
      data-menu-open={menuOpen ? '' : undefined}
      onContextMenu={(e) => {
        // The row's own menu, not its card's.
        e.preventDefault()
        e.stopPropagation()
        onMenu({ x: e.clientX, y: e.clientY, from: e.currentTarget })
      }}
    >
      <div className="svc-line">
        <span className="svc-name">{s.label}</span>
        <span className="svc-port svc-meta" title={s.port ? `Port ${s.port}` : undefined}>{s.port ? `:${s.port}` : ''}</span>
        {/* Vision's browser starting for a vision call (2.1.3-beta.42, #787): a real wait, so the line moves along the
            lower edge of this line (the row's, while its counters are shut) and the part's quiet word stands beside the
            pill. The pill says the server's own state, and the Browser figure that also says Starting is in the counters,
            shut in the Simple view: the word is here, seen with them shut. */}
        {s.browser === 'starting' && <span className="svc-wait"><WaitEdge word="Starting" testId="services-browser-starting-wait" /></span>}
        <StatePill state={state} testId={`services-state-${s.id}`} />
        <DotsButton label={`${s.label} actions`} expanded={menuOpen} onOpen={onMenu} />
      </div>
      {/* WAIT42 PR 4: while it restarts the row's own pill is the word; the line is the waiting part's, alone on the lower edge. */}
      {s.state === 'restarting' && <WaitEdge word="restarting" lineOnly appearAfterMs={0} testId="services-restart-wait" />}
      <div className="svc-fold" data-open={why ? 'true' : 'false'} data-fold="why">
        <div>
          <div className="svc-why">
            <span className="svc-why-t svc-meta" data-reason title={reason ?? undefined}>{reason ?? ''}</span>
            {restart.enabled && <button type="button" className="svc-act" onClick={onRestart} tabIndex={why ? 0 : -1}>Restart</button>}
            {relaunch && <button type="button" className="svc-act" onClick={onRelaunch} tabIndex={why ? 0 : -1} data-act="relaunch">Relaunch</button>}
          </div>
        </div>
      </div>
      {figures.length > 0 && (
        <div className="svc-fold" data-open={advanced ? 'true' : 'false'} data-fold="more">
          <div>
            <div className="svc-kv" data-counters>{figures.map((f) => <FigureCell key={f.k} f={f} />)}</div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Half an hour of one figure. */
export function Spark({ series, label, values }: { series: 'cpu' | 'mem'; label: string; values: ReadonlyArray<number | null> }) {
  const { line, area } = sparkPaths(values)
  return (
    <span className="svc-spark" data-series={series}>
      <span className="svc-k">{label}</span>
      <svg viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false" data-testid={`services-spark-${series}`}>
        <path className="sp-area" d={area} />
        <path className="sp-line" d={line} />
      </svg>
    </span>
  )
}

/** The week in one line (2.1.3-beta.43, #850, the approved Services v2): This week, then the total main counted, never
 *  the rows' (Times, and Length in the hot colour when there was one), and one Copy (`onCopyText`, absent: none is
 *  drawn) that puts the week's rows and then each of today's freezes with its report on the clipboard. An empty place
 *  is still being read, a dash was not read. It can be given focus: the panel does when it is opened from Slow. */
export function WeekLine({ snap, onCopyText }: { snap: DiagnosticsSnapshot | null; onCopyText?: (text: string) => void }) {
  const total = snap?.weekTotal
  const text = [weekCopyText(snap?.week ?? []), freezesCopyText(snap?.freezes ?? [])].filter(Boolean).join('\n\n')
  const figure = (value: (t: WeekTotal) => string) => (total === undefined ? '' : total === null ? '-' : value(total))
  return (
    <div className="svc-tray svc-wk" role="group" aria-label="This week" data-testid="services-week" tabIndex={-1}>
      <span className="svc-use-l">This week</span>
      <FigureCell f={{ k: 'Times', v: figure((t) => String(t.times)), title: 'Times' }} />
      <FigureCell f={{ k: 'Length', v: figure((t) => (t.ms > 0 ? weekLengthText(t.ms) : '0s')), title: 'Length', hot: !!total && total.ms > 0 }} />
      {onCopyText && <button type="button" className="svc-act" aria-label="Copy this week" data-testid="services-week-copy" disabled={text === ''} onClick={() => onCopyText(text)}>Copy</button>}
    </div>
  )
}
