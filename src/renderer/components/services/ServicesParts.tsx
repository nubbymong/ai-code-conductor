import React from 'react'
import { DotsButton, type MenuAt } from '../ui/ItemMenu'
import { MachineMark } from '../MachineMark'
import { WaitEdge } from '../ui/Waiting'
import { SLOW_WORD } from '../../lib/week-raise'
import type { DiagnosticsSnapshot, ServiceHealth } from '../../../shared/service-health'
import {
  HELPER_ACTION, KEEPS_INLINE_MAX, SPARK_H, SPARK_W, bytesText, clockText, freezeLengthText, freezesCopyText, relaunchOf, restartOf, serviceFigures, serviceReason, serviceState, sparkPaths, spanText, weekCopyText, weekLengthText,
  type Figure, type HelperCardModel, type ItemState, type LogLine, type UsageGroupModel,
} from './servicesModel'
import { UsageBlock, UsageChevron } from './UsageBlock'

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

/** Was the click on one of the item's own buttons (its dots, its action)? */
function onAButton(e: React.SyntheticEvent): boolean {
  const t = e.target as HTMLElement
  const b = t.closest?.('button')
  return !!b && b !== e.currentTarget && (e.currentTarget as HTMLElement).contains(b)
}

interface ItemProps {
  open: boolean
  advanced: boolean
  menuOpen: boolean
  onToggle: () => void
  onMenu: (at: MenuAt) => void
}

function itemHandlers(p: ItemProps) {
  return {
    onClick: (e: React.MouseEvent) => { if (!onAButton(e)) p.onToggle() },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
      e.preventDefault()
      p.onToggle()
    },
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); p.onMenu({ x: e.clientX, y: e.clientY, from: e.currentTarget }) },
  }
}

/** A service: its name, where it listens, its state and its menu; why it is
 *  down with the one action that fixes it; its counters while it is open. */
export function ServiceRow({ s, now, onRestart, onRelaunch, ...p }: ItemProps & { s: ServiceHealth; now: number; onRestart: () => void; onRelaunch?: () => void }) {
  const state = serviceState(s)
  const restart = restartOf(s)
  // The MCP server, down: Relaunch starts it again (2.1.3-beta.34).
  const relaunch = !restart.enabled && !!onRelaunch && relaunchOf(s)
  const reason = serviceReason(s)
  const figures = serviceFigures(s, now)
  const unfolded = p.open || p.advanced
  const why = state.tone === 'needs' && (reason !== null || restart.enabled || relaunch)
  return (
    <div
      className="svc-row"
      role="button"
      tabIndex={0}
      aria-expanded={figures.length > 0 ? unfolded : undefined}
      aria-current={p.open ? 'true' : undefined}
      data-service-id={s.id}
      data-tone={state.tone}
      data-menu-open={p.menuOpen ? '' : undefined}
      {...itemHandlers(p)}
    >
      <div className="svc-line">
        <span className="svc-name">{s.label}</span>
        <span className="svc-port svc-meta" title={s.port ? `Port ${s.port}` : undefined}>{s.port ? `:${s.port}` : ''}</span>
        {/* Vision's browser starting for a vision call (2.1.3-beta.42, #787): a real wait, so the line moves along the
            lower edge of this line (the row's, while it is folded) and the part's quiet word stands beside the pill. The
            pill says the server's own state, and the Browser figure that also says Starting is in the counters fold,
            shut in the Simple view: the word is here, seen with the fold shut. */}
        {s.browser === 'starting' && <span className="svc-wait"><WaitEdge word="Starting" testId="services-browser-starting-wait" /></span>}
        <StatePill state={state} testId={`services-state-${s.id}`} />
        <DotsButton label={`${s.label} actions`} expanded={p.menuOpen} onOpen={(b) => p.onMenu(b)} />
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
        <div className="svc-fold" data-open={unfolded ? 'true' : 'false'} data-fold="more">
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

/** The figures of a card's line, each its own part as drawn, with a
 *  separator between them that is not seen (so its text and a screen reader
 *  read "2 sessions, 0.3% CPU, 76 MB", never "2 sessions0.3% CPU76 MB"). */
function statParts(c: HelperCardModel, who: React.ReactNode | null, advanced: boolean): React.ReactNode[] {
  const r = c.report
  const parts: React.ReactNode[] = [<span key="s" data-part="sessions"><b>{c.sessions}</b> {c.sessions === 1 ? 'session' : 'sessions'}</span>]
  if (r) {
    if (r.cpu !== null) parts.push(<span key="c" data-part="cpu"><b>{r.cpu}</b> CPU</span>)
    if (r.mem !== null) parts.push(<span key="m" data-part="mem"><b>{r.mem}</b></span>)
    // Holders with no report beside those that gave one: the figures are not theirs.
    if (c.unreported > 0) parts.push(<span key="u" data-part="unreported" data-no-report><b>{c.unreported}</b> no report</span>)
  } else if (c.running) {
    parts.push(<span key="n" data-part="no-report" data-no-report>No report</span>)
  }
  if (c.remote && c.reachable && c.state.tone === 'ok') parts.push(<span key="r" data-part="reachable" className="svc-seen">reachable</span>)
  const joined = parts.flatMap((part, i) => (i === 0 ? [part] : [<span key={`sep${i}`} className="svc-sep">, </span>, part]))
  // Whose figures they are, first (2.1.3-beta.36, v4): there always, and seen in Advanced only (its
  // separator, which only the text reads, is there with it).
  return who ? [who, ...(advanced ? [<span key="who-sep" className="svc-sep">: </span>] : []), ...joined] : joined
}

/** A machine card's usage read (2.1.3-beta.36, lane SVB): shown in Advanced only. */
export interface HelperCardUsage {
  open: boolean
  /** When the answer was read; null while under way. */
  at: number | null
  groups: UsageGroupModel[]
  /** The machine cannot be read now (its state is not ok). */
  off: boolean
  onToggle: () => void
  /** Its ids' part: "this-computer". */
  slug: string
}

/** A machine's session helper: its mark, its name, its state and menu, its
 *  system line, then its sessions, CPU and memory (or why it needs you, with
 *  the one action); open, its half hour, its uptime, errors and the age of
 *  its report, and when it started. */
export function HelperCard({ c, busy, onAct, usage, ...p }: ItemProps & { c: HelperCardModel; busy: boolean; onAct: () => void; usage?: HelperCardUsage }) {
  const unfolded = p.open || p.advanced
  const r = c.report
  const needs = c.state.tone === 'needs'
  // The usage chevron after the name, and whose figures the line's are: always there, and out of sight
  // and reach in Simple (the panel's styles ease them in and out with the view).
  const use = usage
  const who = use ? <span key="who" className="svc-who" data-testid={`svc-helper-${use.slug}-stats-who`}>Helper</span> : null
  return (
    <div
      className="svc-card"
      role="button"
      tabIndex={0}
      aria-expanded={unfolded}
      aria-current={p.open ? 'true' : undefined}
      data-helper={c.key}
      data-tone={c.state.tone}
      data-menu-open={p.menuOpen ? '' : undefined}
      data-testid={`services-helper-${c.remote ? 'machine' : 'local'}`}
      data-usage-open={use?.open ? '' : undefined}
      {...itemHandlers(p)}
    >
      <span className="svc-mark" aria-hidden="true"><MachineMark kind={c.kind} dim={c.dim} /></span>
      <div className="svc-c">
        <div className="svc-top">
          <span className="svc-name" title={c.name}>{c.name}</span>
          {use && <UsageChevron open={use.open} controls={`svc-use-${use.slug}`} label={`${c.name} usage`} off={use.off} onToggle={use.onToggle} testId={`svc-helper-${use.slug}-expand`} />}
          <StatePill state={c.state} />
          <DotsButton label={`${c.name} actions`} expanded={p.menuOpen} onOpen={(b) => p.onMenu(b)} />
        </div>
        <span className="svc-sub svc-meta" data-system>{c.system}</span>
        {c.keepsTotal > 0 && (
          <span className="svc-since svc-meta" data-keeps title={c.keeps.join(', ')}>
            {c.keepsTotal <= KEEPS_INLINE_MAX ? `Kept: ${c.keeps.join(', ')}` : `Kept: ${c.keepsTotal}`}
          </span>
        )}
        <div className="svc-foot">
          <div className="svc-stats svc-meta" data-stats>{statParts(c, who, p.advanced)}</div>
          <div className="svc-why">
            <span className="svc-why-t svc-meta" data-reason title={c.reason ?? undefined}>{c.reason ?? ''}</span>
            {c.action && <button type="button" className="svc-act" data-action={c.action} onClick={onAct} disabled={busy} tabIndex={needs ? 0 : -1}>{HELPER_ACTION[c.action].label}</button>}
          </div>
        </div>
        <div className="svc-fold" data-open={unfolded ? 'true' : 'false'} data-fold="more">
          <div>
            <div className="svc-more">
              {c.keepsTotal > KEEPS_INLINE_MAX && (
                <ul className="svc-keeps svc-meta" data-keeps-list>
                  {c.keeps.map((n, i) => <li key={`${i}-${n}`}>{n}</li>)}
                </ul>
              )}
              {r ? (
                <>
                  <div className="svc-sparks" title="The last 30 minutes" data-history>
                    <Spark series="cpu" label="CPU" values={r.history.cpu} />
                    <Spark series="mem" label="Memory" values={r.history.mem} />
                  </div>
                  <div className="svc-kv">
                    <FigureCell f={{ k: 'Up', v: r.up ?? '-', title: 'Uptime' }} />
                    <FigureCell f={{ k: 'Errors', v: String(r.errors), title: 'Errors since the last report', hot: r.errors > 0 }} />
                    <FigureCell f={{ k: 'Report', v: r.age ?? '-', title: 'Since the last report' }} />
                  </div>
                  {r.started && <span className="svc-since svc-meta" data-started>Started {r.started}</span>}
                </>
              ) : (
                <span className="svc-since svc-meta" data-no-report>No report</span>
              )}
            </div>
          </div>
        </div>
        {use && <UsageBlock id={`svc-use-${use.slug}`} testId={`svc-helper-${use.slug}-usage`} open={use.open} at={use.at} groups={use.groups} />}
      </div>
    </div>
  )
}

/** Advanced's second column: PTY integrity, the Watchdog's list, today's
 *  freezes (every build, with one Copy report for the list) and the week's causes
 *  (betas: main sends them only there) and the event log (for the open item
 *  alone while one is open).
 *
 *  2.1.3-beta.40 (FRZ40 PR 4): This week, under Freezes today: the same table
 *  (Cause, Times, Length), a New mark on a cause the week before did not have,
 *  and one Copy (`onCopyText`, absent: none is drawn) that puts the rows on the
 *  clipboard and nothing else. A cause that raised the title bar is in the hot
 *  colour the table already has; no colour of its own and no sentence.
 *
 *  2.1.3-beta.42 (#827): the row of a raised cause is marked as the title bar's part is: a dot in the amber of the part's
 *  word and tint (--status-warning; data-raised-mark, named Slow to assistive technology for whoever cannot tell the
 *  colour; no title, which would be a hover site the feature map counts) beside the cause, and data-raised on the row,
 *  holding the cause, which the panel scrolls to when it is opened from the part (the row Slow was said for first). The
 *  mark stays for as long as the cause is in the snapshot's raise, seen or not: it is the one list, `raise`, compared by
 *  cause. */
export function AdvancedColumn({ snap, lines, scope, sessionName, onCopyText }: { snap: DiagnosticsSnapshot | null; lines: LogLine[]; scope: { key: string; name: string } | null; sessionName: (id: string) => string; onCopyText?: (text: string) => void }) {
  const pty = snap?.pty
  const dog = snap?.watchdog
  const freezes = snap?.freezes ?? []
  const week = snap?.week ?? []
  const raised = new Set(snap?.raise ?? [])
  const shown = (scope ? lines.filter((l) => l.item === scope.key) : lines).slice(0, 200)
  return (
    <div className="svc-b" data-testid="services-advanced">
      {pty && (
        <section className="svc-sec" aria-label="PTY integrity">
          <div className="svc-label"><span className="svc-label-t">PTY integrity</span></div>
          <div className="svc-tray">
            <div className="svc-kv">
              <FigureCell f={{ k: 'Sessions', v: String(pty.totals.activeSessions), title: 'Active sessions' }} />
              <FigureCell f={{ k: 'In', v: bytesText(pty.totals.bytesFromPty), title: 'Bytes read from the shells' }} />
              <FigureCell f={{ k: 'Resizes', v: String(pty.totals.resizes), title: 'Terminal size changes' }} />
              <FigureCell f={{ k: 'Desyncs', v: String(pty.totals.desyncs), title: 'Times the app and a shell disagreed on the width', hot: pty.totals.desyncs > 0 }} />
            </div>
            {pty.sessions.length > 0 ? (
              <div className="svc-tbl svc-tbl--pty" role="table" aria-label="PTY integrity by session">
                <div className="svc-tr svc-th" role="row"><span className="svc-td-n">Session</span><span title="Bytes in">In</span><span title="Bytes unaccounted">Gap</span><span title="Columns: app / shell">Cols</span><span title="Width desyncs">Dsy</span></div>
                {pty.sessions.map((s) => {
                  const cols = `${s.appliedCols ?? '-'}/${s.rendererCols ?? '-'}`
                  const off = s.appliedCols != null && s.rendererCols != null && s.appliedCols !== s.rendererCols
                  return (
                    <div className="svc-tr" role="row" key={s.sessionId} data-session={s.sessionId}>
                      <span className="svc-td-n" title={sessionName(s.sessionId)}>{sessionName(s.sessionId)}</span>
                      <span>{bytesText(s.bytesFromPty)}</span>
                      <span data-quiet={s.byteGap === 0 ? '' : undefined} data-hot={s.byteGap !== 0 ? '' : undefined}>{s.byteGap}</span>
                      <span data-hot={off ? '' : undefined}>{cols}</span>
                      <span data-quiet={s.widthDesyncCount === 0 ? '' : undefined} data-hot={s.widthDesyncCount > 0 ? '' : undefined}>{s.widthDesyncCount}</span>
                    </div>
                  )
                })}
              </div>
            ) : <div className="svc-none svc-meta">No sessions</div>}
          </div>
        </section>
      )}
      {dog && (
        <section className="svc-sec" aria-label="Session Watchdog">
          <div className="svc-label"><span className="svc-label-t">Session Watchdog</span></div>
          <div className="svc-tray">
            <div className="svc-kv">
              <FigureCell f={{ k: 'Watched', v: String(dog.activeSessions), title: 'Sessions watched' }} />
              <FigureCell f={{ k: 'Waiting', v: String(dog.waitingSessions), title: 'Sessions waiting out a retry' }} />
              <FigureCell f={{ k: 'Silent', v: String(dog.silentSessions), title: 'Sessions with no output' }} />
              <FigureCell f={{ k: 'Tick', v: `${Math.round(dog.throttle.tickMs / 1000)}s`, title: 'How often it looks' }} />
            </div>
            {dog.sessions.length > 0 ? (
              <div className="svc-tbl svc-tbl--dog" role="table" aria-label="Watchdog by session">
                <div className="svc-tr svc-th" role="row"><span className="svc-td-n">Session</span><span>Status</span><span>Idle</span></div>
                {dog.sessions.map((s) => {
                  const word = s.gaveUp ? 'gave up' : s.silent ? 'silent' : (s.status || 'watching')
                  return (
                    <div className="svc-tr" role="row" key={s.sessionId} data-session={s.sessionId}>
                      <span className="svc-td-n" title={sessionName(s.sessionId)}>{sessionName(s.sessionId)}</span>
                      <span data-quiet={!s.gaveUp && !s.silent ? '' : undefined} data-hot={s.gaveUp ? '' : undefined}>{word}</span>
                      <span>{spanText(s.idleMs / 1000)}</span>
                    </div>
                  )
                })}
              </div>
            ) : <div className="svc-none svc-meta">No sessions</div>}
          </div>
        </section>
      )}
      {freezes.length > 0 && (
        <section className="svc-sec" aria-label="Freezes today" data-testid="services-freezes">
          <div className="svc-label">
            <span className="svc-label-t">Freezes today</span>
            {onCopyText && <button type="button" className="svc-act" aria-label="Copy freeze report" data-testid="services-freezes-copy" onClick={() => onCopyText(freezesCopyText(freezes))}>Copy report</button>}
          </div>
          <div className="svc-tray">
            <div className="svc-tbl svc-tbl--frz" role="table" aria-label="Freezes today">
              <div className="svc-tr svc-th" role="row"><span>Time</span><span>Length</span><span className="svc-td-n">In flight</span></div>
              {[...freezes].reverse().map((f) => (
                <div className="svc-tr" role="row" key={`${f.kind}-${f.at}`} data-freeze={f.kind}>
                  <span>{clockText(f.at)}</span>
                  <span data-hot={f.ms >= 5_000 ? '' : undefined}>{freezeLengthText(f.ms)}</span>
                  <span className="svc-td-n" title={f.what} data-reason>{f.kind === 'window' ? 'Window' : (f.short || 'Not tracked')}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
      {week.length > 0 && (
        <section className="svc-sec" aria-label="This week" data-testid="services-week">
          <div className="svc-label">
            <span className="svc-label-t">This week</span>
            {onCopyText && <button type="button" className="svc-act" aria-label="Copy this week" onClick={() => onCopyText(weekCopyText(week))}>Copy</button>}
          </div>
          <div className="svc-tray">
            <div className="svc-tbl svc-tbl--wk" role="table" aria-label="This week">
              <div className="svc-tr svc-th" role="row"><span className="svc-td-n">Cause</span><span>Times</span><span>Length</span></div>
              {week.map((w) => (
                <div className="svc-tr" role="row" key={w.cause} data-new={w.isNew ? '' : undefined} data-raised={raised.has(w.cause) ? w.cause : undefined}>
                  <span className="svc-td-n svc-wk-c">
                    <span data-cell title={w.cause} data-reason>{w.cause}</span>
                    {raised.has(w.cause) && <span data-raised-mark role="img" aria-label={SLOW_WORD} />}
                    {w.isNew && <span data-new-mark>New</span>}
                  </span>
                  <span data-cell>{w.times}</span>
                  <span data-cell data-hot={raised.has(w.cause) ? '' : undefined}>{weekLengthText(w.ms)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
      <section className="svc-sec svc-sec--log" aria-label="Event log">
        <div className="svc-label"><span className="svc-label-t">Event log</span><span className="svc-label-n" data-log-scope>{scope ? scope.name : ''}</span></div>
        <div className="svc-tray" role="log" data-testid="services-log">
          {shown.length === 0 ? <div className="svc-none svc-meta">No entries</div> : shown.map((l, i) => (
            <div className="svc-ev" data-level={l.level} data-item={l.item} key={`${l.ts}-${i}`}>
              <div className="svc-ev-r">
                <span className="svc-ev-t">{clockText(l.ts)}</span>
                <span className="svc-ev-m" data-reason><span className="svc-ev-c">{l.code} </span>{l.message}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
