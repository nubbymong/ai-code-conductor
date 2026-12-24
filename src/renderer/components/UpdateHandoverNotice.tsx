import React from 'react'
import { useSessionStore } from '../stores/sessionStore'
import { useSessionsBesidesFigures } from '../lib/sessionsOn'
import { DialogButton } from './ui/Dialog'
import { HANDOVER_WORDS, handoverNotice, useHandoverNoticeStore, type HandoverNoticeModel, type HandoverRow } from '../lib/update-handover'

/**
 * 2.1.3-beta.34 (lane UH; the approved update hand-over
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
 * takes the focus. Dismiss puts it away.
 *
 * 2.1.3-beta.42 (#825): it says only what ENDED (a session the update kept that
 * stopped, and why): every other tab comes back behind the Restoring cover, which
 * says in its own words what did not, so the lines that said a tab waits for a
 * click, and Start the rest, are gone. One at a time, in the tab that is shown,
 * so it stays through a Go to.
 */

const WARNING = 'var(--status-warning)'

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

/** The notice's parts after its title: why they stopped, then each stopped session. */
function parts(n: HandoverNoticeModel): React.ReactNode[] {
  return [
    <p key="reason" style={{ color: 'var(--text-secondary)' }} data-testid="update-handover-reason">{n.reason}</p>,
    <Rows key="stopped" rows={n.stopped} testId="update-handover-stopped" />,
  ]
}

export default function UpdateHandoverNotice() {
  const report = useHandoverNoticeStore((s) => s.report)
  const sessions = useSessionsBesidesFigures()
  if (!report) return null
  const n = handoverNotice(report.outcomes, sessions, report.afterCrash === true)
  if (!n) return null
  const tone = WARNING
  const dismiss = () => useHandoverNoticeStore.getState().dismiss()
  return (
    <div
      role="status"
      data-testid="update-handover-notice"
      data-tone="warning"
      className="w-[320px] max-w-full rounded-lg shadow-xl backdrop-blur-sm px-3 py-2.5 text-xs leading-5"
      style={{ background: 'color-mix(in srgb, var(--surface-raised) 96%, transparent)', border: `1px solid color-mix(in srgb, ${tone} 40%, transparent)`, color: 'var(--text-primary)' }}
    >
      <p className="mb-1 font-medium" style={{ color: tone }} data-testid="update-handover-title">{n.title}</p>
      {parts(n).map((p, i) => (i === 0 ? p : <div key={`part-${i}`} className="mt-2">{p}</div>))}
      <div className="flex items-center justify-end gap-1.5 mt-2">
        <DialogButton variant="ghost" testId="update-handover-dismiss" onClick={dismiss}>{HANDOVER_WORDS.dismiss}</DialogButton>
      </div>
    </div>
  )
}
