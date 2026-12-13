import React from 'react'
import { useSessionStore } from '../stores/sessionStore'
import { DialogButton } from './ui/Dialog'
import { useStartNowStore } from './terminal/coveredPane'
import { HANDOVER_WORDS, handoverNotice, useHandoverNoticeStore, type HandoverNoticeModel, type HandoverRow } from '../lib/update-handover'

/**
 * 2.1.3-beta.34 (lane UH; planning #532, the approved update hand-over
 * mockup v1, frames b and c): the restore notice after an app update the
 * user chose Keep running for (lib/update-handover.ts says what it says, and
 * when). Drawn as the mockup draws it, over the shown tab's terminal at its
 * top right (App.tsx puts it inside that tab's main terminal pane, so it
 * never sits over the GitHub rail, and is out of sight whenever the Logs
 * pane, the partner terminal, the browser or the canvas is in front, whose
 * Close or way back button sits in that corner), in the pane's corner column
 * (PaneCornerStack) under any Switch Account card up on that tab, so neither
 * hides the other: the 96% raised fill, a
 * border in its tone at 40% (blue, or the warning colour while a session
 * stopped during the update, whose title is drawn in that colour too),
 * 12 px on a 20 px line, one left edge for every line, 4 px under the title
 * and 8 px between parts and before the buttons. A tab's name is the app's
 * link and goes to its tab. Announced politely (role="status"); it never
 * takes the focus. Dismiss puts it away; Start the rest starts every tab it
 * says starts when opened, each in its own tab and without showing it
 * (terminal/coveredPane.ts useStartNowStore), and puts it away. Start the
 * rest is drawn only while some tab still waits to start: a notice that says
 * only that a session stopped has Dismiss alone. One at a time, in the tab
 * that is shown, so it stays through a Go to; a tab that starts, by Go to,
 * the tab bar or Start the rest, drops out of its lines at once.
 */

const TONE = { info: 'var(--status-info)', warning: 'var(--status-warning)' } as const

function Rows({ rows, testId }: { rows: HandoverRow[]; testId: string }) {
  return (
    <div className="grid" style={{ gridTemplateColumns: '96px minmax(0, 1fr)', columnGap: 12 }} data-testid={testId}>
      {rows.map((r) => (
        <React.Fragment key={r.id}>
          <button
            type="button"
            className="justify-self-start max-w-full text-left truncate rounded hover:underline focus-ring"
            style={{ color: 'var(--color-blue)' }}
            title={HANDOVER_WORDS.goTo(r.name)}
            data-testid={`update-handover-go-${r.id}`}
            onClick={() => useSessionStore.getState().setActiveSession(r.id)}
          >
            {r.name}
          </button>
          <span className="truncate" style={{ color: 'var(--text-muted)' }}>{r.state}</span>
        </React.Fragment>
      ))}
    </div>
  )
}

/** The notice's parts after its title, in the mockup's order. */
function parts(n: HandoverNoticeModel): React.ReactNode[] {
  const text = (key: string, words: string) => <p key={key} style={{ color: 'var(--text-secondary)' }} data-testid={`update-handover-${key}`}>{words}</p>
  const out: React.ReactNode[] = []
  if (n.reason) out.push(text('reason', n.reason))
  if (n.stopped.length > 0) out.push(<Rows key="stopped" rows={n.stopped} testId="update-handover-stopped" />)
  if (n.kept > 0) out.push(text('kept', HANDOVER_WORDS.kept(n.kept)))
  if (n.ssh.length > 0) {
    out.push(
      <div key="ssh">
        {text('ssh-line', HANDOVER_WORDS.ssh(n.ssh.length))}
        <Rows rows={n.ssh} testId="update-handover-ssh" />
      </div>,
    )
  }
  if (n.terminals > 0) out.push(text('terminals', HANDOVER_WORDS.terminals(n.terminals)))
  if (n.resume > 0) out.push(text('resume', HANDOVER_WORDS.resume(n.resume)))
  return out
}

export default function UpdateHandoverNotice() {
  const report = useHandoverNoticeStore((s) => s.report)
  const sessions = useSessionStore((s) => s.sessions)
  if (!report) return null
  const n = handoverNotice(report.outcomes, sessions, report.started, report.afterCrash === true)
  if (!n) return null
  const tone = TONE[n.tone]
  const dismiss = () => useHandoverNoticeStore.getState().dismiss()
  const startRest = () => {
    useStartNowStore.getState().start(n.rest)
    dismiss()
  }
  return (
    <div
      role="status"
      data-testid="update-handover-notice"
      data-tone={n.tone}
      className="w-[320px] max-w-full rounded-lg shadow-xl backdrop-blur-sm px-3 py-2.5 text-xs leading-5"
      style={{ background: 'color-mix(in srgb, var(--surface-raised) 96%, transparent)', border: `1px solid color-mix(in srgb, ${tone} 40%, transparent)`, color: 'var(--text-primary)' }}
    >
      <p className="mb-1 font-medium" style={{ color: n.tone === 'warning' ? tone : 'var(--text-primary)' }} data-testid="update-handover-title">{n.title}</p>
      {parts(n).map((p, i) => (i === 0 ? p : <div key={`part-${i}`} className="mt-2">{p}</div>))}
      <div className="flex items-center justify-end gap-1.5 mt-2">
        <DialogButton variant="ghost" testId="update-handover-dismiss" onClick={dismiss}>{HANDOVER_WORDS.dismiss}</DialogButton>
        {n.rest.length > 0 && (
          <DialogButton variant="primary" testId="update-handover-start-rest" onClick={startRest}>{HANDOVER_WORDS.startRest}</DialogButton>
        )}
      </div>
    </div>
  )
}
