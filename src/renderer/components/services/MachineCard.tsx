import React from 'react'
import { DotsButton, type MenuAt } from '../ui/ItemMenu'
import { MachineMark } from '../MachineMark'
import type { AppUsage } from '../../../shared/service-health'
import {
  HELPER_ACTION, KEEPS_INLINE_MAX, dateText, spanText, usageTimeText,
  type CardSum, type HelperCardModel, type HelperFigures, type UsageGroupModel, type UsageRowModel,
} from './servicesModel'
import { FigureCell, Spark, StatePill } from './ServicesParts'

// 2.1.3-beta.43 (#850, the approved Services v2): one card for each machine,
// with everything that runs there. The same card for this computer and every
// other machine: the only questions it asks are whether there is an app here
// (its own figures) and whether there are services here (handed in, with the
// week, by the panel).

/** What a card's figures block draws. */
export interface CardUsageView {
  /** When the figures were read (the older of the card's reads); null: none yet. */
  at: number | null
  /** A first read is under way. */
  reading: boolean
  groups: UsageGroupModel[]
  /** The app's own read (this computer's card): Up and Started. */
  app: AppUsage | null
  /** The helper's figures: of its last report, or of the last one before the link went. */
  report: HelperFigures | null
}

/** The figures of a card's line, each its own part, with a separator between them that is not seen (so its text and a
 *  screen reader read "2 sessions, 0.3% CPU, 76 MB", never "2 sessions0.3% CPU76 MB"). */
function statParts(c: HelperCardModel, sum: CardSum, advanced: boolean, slug: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [<span key="s" data-part="sessions"><b>{c.sessions}</b> {c.sessions === 1 ? 'session' : 'sessions'}</span>]
  if (sum.cpu !== null) parts.push(<span key="c" data-part="cpu" data-testid={`services-card-cpu-${slug}`} title={sum.cpuTitle}><b>{sum.cpu}</b> CPU</span>)
  if (sum.mem !== null) parts.push(<span key="m" data-part="mem"><b>{sum.mem}</b></span>)
  if (sum.noReport > 0) parts.push(<span key="u" data-part="unreported" data-no-report><b>{sum.noReport}</b> no report</span>)
  // Simple has no Helper block to say it in.
  else if (!advanced && c.running && !c.report) parts.push(<span key="n" data-part="no-report" data-no-report>No report</span>)
  if (c.remote && c.reachable && c.state.tone === 'ok') parts.push(<span key="r" data-part="reachable" className="svc-seen">reachable</span>)
  return parts.flatMap((part, i) => (i === 0 ? [part] : [<span key={`sep${i}`} className="svc-sep">, </span>, part]))
}

/** The tabs a helper keeps running with no window attached: up to three by name, else their number, listed under it
 *  where `list` is asked. */
function Kept({ c, slug, list }: { c: HelperCardModel; slug: string; list?: boolean }) {
  if (c.keepsTotal === 0) return null
  return (
    <>
      <span className="svc-since svc-meta" data-keeps data-testid={`services-card-kept-${slug}`} title={c.keeps.join(', ')}>
        {c.keepsTotal <= KEEPS_INLINE_MAX ? `Kept: ${c.keeps.join(', ')}` : `Kept: ${c.keepsTotal}`}
      </span>
      {list && c.keepsTotal > KEEPS_INLINE_MAX && (
        <ul className="svc-keeps svc-meta" data-keeps-list>
          {c.keeps.map((n, i) => <li key={`${i}-${n}`}>{n}</li>)}
        </ul>
      )}
    </>
  )
}

/** Since when the app runs. */
function AppSince({ app, reading }: { app: AppUsage | null; reading: boolean }) {
  const up = app ? (app.started ? spanText((app.at - app.started) / 1000) : '-') : reading ? '' : '-'
  const started = app ? `Started ${app.started ? dateText(app.started) : '-'}` : reading ? '\u00a0' : 'Started -'
  return (
    <>
      <div className="svc-kv"><FigureCell f={{ k: 'Up', v: up, title: 'Uptime' }} /></div>
      <span className="svc-since svc-meta" data-app-started>{started}</span>
    </>
  )
}

/** A helper's half hour, its uptime, errors, the age of its report and when it started; "No report" where one runs and
 *  gives none. */
function HelperHealth({ slug, report, running }: { slug: string; report: HelperFigures | null; running: boolean }) {
  if (!report) return running ? <span className="svc-since svc-meta" data-no-report>No report</span> : null
  return (
    <>
      <div className="svc-sparks" title="The last 30 minutes" data-history data-testid={`services-card-history-${slug}`}>
        <Spark series="cpu" label="CPU" values={report.history.cpu} />
        <Spark series="mem" label="Memory" values={report.history.mem} />
      </div>
      <div className="svc-kv">
        <FigureCell f={{ k: 'Up', v: report.up ?? '-', title: 'Uptime' }} />
        <FigureCell f={{ k: 'Errors', v: String(report.errors), title: 'Errors since the last report', hot: report.errors > 0 }} />
        <FigureCell f={{ k: 'Report', v: report.age ?? '-', title: 'Since the last report' }} />
      </div>
      {report.started && <span className="svc-since svc-meta" data-started>Started {report.started}</span>}
    </>
  )
}

function UsageRow({ r, testId }: { r: UsageRowModel; testId: string }) {
  return (
    <div
      className="svc-use-r"
      data-total={r.kind === 'total' ? '' : undefined}
      data-part={r.kind === 'part' ? '' : undefined}
      data-session={r.kind === 'session' ? '' : undefined}
      style={r.color ? ({ '--own': r.color } as React.CSSProperties) : undefined}
      data-testid={testId}
    >
      <span className={r.kind === 'total' ? 'svc-use-l' : 'svc-use-n'} data-testid={`services-usage-name-${testId}`} title={r.kind === 'session' ? r.name : r.tip}>
        {r.kind === 'session' && <span className="svc-use-dot" aria-hidden="true" />}
        {r.name}
      </span>
      <span className="svc-v" data-cell="cpu" data-testid={`services-usage-cpu-${testId}`} title={r.cpuTitle}>{r.cpu}</span>
      <span className="svc-v" data-cell="mem">{r.mem}</span>
    </div>
  )
}

/** What the machine uses, block by block: the app (this computer), the helper, then the sessions. The head says when it
 *  was read; while the first read is under way every line stands with no figure, and a figure not read is a dash. */
function UsageColumn({ c, slug, advanced, usage }: { c: HelperCardModel; slug: string; advanced: boolean; usage: CardUsageView }) {
  // The column's own id is also written out on its element below: the feature map reads an id from the attribute as
  // it is written, and a variable there names nothing to it.
  const testId = `svc-helper-${slug}-usage`
  return (
    <div className="svc-use" data-testid={`svc-helper-${slug}-usage`} data-reading={usage.reading ? '' : undefined}>
      <div className="svc-use-head" data-testid={`${testId}-head`}>
        <span className="svc-kv-i" data-testid={`services-usage-read-${slug}`} title="Read at">
          <span className="svc-k">Read</span>
          <span className="svc-v svc-use-at" data-testid={`${testId}-time`}>{usage.at !== null ? usageTimeText(usage.at) : usage.reading ? '' : '-'}</span>
        </span>
        <span className="svc-k svc-use-h">CPU</span>
        <span className="svc-k svc-use-h">Memory</span>
      </div>
      <div className="svc-use-groups" data-testid={`${testId}-rows`}>
        {usage.groups.map((g) => (
          <div key={g.key} className="svc-use-g" role="group" aria-label={g.label} data-testid={`${testId}-${g.key}`}>
            {g.rows.map((r) => <UsageRow key={r.key} r={r} testId={`${testId}-${g.key}-${r.key}`} />)}
            {g.key === 'app' && <AppSince app={usage.app} reading={usage.reading} />}
            {g.key === 'helper' && <HelperHealth slug={slug} report={usage.report} running={c.running} />}
            {g.key === 'sessions' && advanced && <Kept c={c} slug={slug} list />}
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * A machine's card: its mark, its name, its state and menu, its system line,
 * then what it spends on the app's work in one line (or why it needs you, with
 * the one action). In Advanced, its figures stand open under that, beside this
 * computer's services, with the week at its foot. In Simple the card is the
 * head alone, unless a service here needs you: then its row is shown.
 */
export function MachineCard({ c, slug, advanced, sum, usage, menuOpen, busy, onAct, onMenu, services, showServices, week }: {
  c: HelperCardModel
  /** Its ids' part: "this-computer". */
  slug: string
  advanced: boolean
  sum: CardSum
  usage: CardUsageView
  menuOpen: boolean
  busy: boolean
  onAct: () => void
  onMenu: (at: MenuAt) => void
  /** The app's services, on the card of the computer they run on. */
  services?: React.ReactNode
  /** In Simple: a service needs the user, so its row is shown. */
  showServices?: boolean
  week?: React.ReactNode
}) {
  const needs = c.state.tone === 'needs'
  const why = needs && (!!c.reason || !!c.action)
  const open = advanced || !!showServices
  // Its figures give way to a service that needs the user, in Simple, where nothing else is drawn under the head.
  const figures = advanced || !showServices
  return (
    <div
      className="svc-card"
      role="group"
      aria-label={c.name}
      data-helper={c.key}
      data-local={c.remote ? undefined : ''}
      data-tone={c.state.tone}
      data-why={why ? '' : undefined}
      data-menu-open={menuOpen ? '' : undefined}
      data-testid={`services-helper-${c.remote ? 'machine' : 'local'}`}
      onContextMenu={(e) => {
        if (e.defaultPrevented) return
        e.preventDefault()
        onMenu({ x: e.clientX, y: e.clientY, from: e.currentTarget })
      }}
    >
      <span className="svc-mark" aria-hidden="true"><MachineMark kind={c.kind} dim={c.dim} /></span>
      <div className="svc-c">
        <div className="svc-top">
          <span className="svc-name" data-testid={`services-card-name-${slug}`} title={c.name}>{c.name}</span>
          <StatePill state={c.state} />
          <DotsButton label={`${c.name} actions`} expanded={menuOpen} onOpen={onMenu} testId={`services-card-menu-${slug}`} />
        </div>
        <span className="svc-sub svc-meta" data-system data-testid={`services-card-system-${slug}`} title={c.system}>{c.system}</span>
        {!advanced && <Kept c={c} slug={slug} />}
        <div className="svc-foot">
          <div className="svc-stats svc-meta" data-stats>{statParts(c, sum, advanced, slug)}</div>
          <div className="svc-why">
            <span className="svc-why-t svc-meta" data-reason data-testid={`services-card-reason-${slug}`} title={c.reason ?? undefined}>{c.reason ?? ''}</span>
            {c.action && <button type="button" className="svc-act" data-testid={`services-card-action-${slug}`} data-action={c.action} onClick={onAct} disabled={busy} tabIndex={needs ? 0 : -1}>{HELPER_ACTION[c.action].label}</button>}
          </div>
        </div>
      </div>
      <div className="svc-fold" data-open={open ? 'true' : 'false'} data-fold="more">
        <div>
          <div className="svc-body">
            {figures && <UsageColumn c={c} slug={slug} advanced={advanced} usage={usage} />}
            {services}
          </div>
        </div>
      </div>
      {week}
    </div>
  )
}
