// The Chat / Plain switch of a conversation's messages (LOGS40): the sidebar's own two-way
// switch look (.t-switch), but a group named View of two buttons, one of them pressed, both
// reached by Tab: a choice of how the same rows are drawn, not a set of tabs with panels. The Logs
// page's head and a tab's conversation pane both draw it, and both save the choice through useLogsView.
import type { LogsView } from './ChatTranscriptView'

const VIEWS: ReadonlyArray<{ id: LogsView; label: string }> = [
  { id: 'chat', label: 'Chat' },
  { id: 'plain', label: 'Plain' },
]

export default function ViewSwitch({ view, onView }: { view: LogsView; onView: (view: LogsView) => void }) {
  return (
    <div className="t-switch lg-vsw" role="group" aria-label="View" data-testid="logs-view" data-ux-id="logs-view">
      {VIEWS.map((v) => (
        <button
          key={v.id}
          type="button"
          className="t-seg"
          aria-pressed={view === v.id}
          data-testid={`logs-view-${v.id}`}
          data-ux-id={`logs-view-${v.id}`}
          onClick={() => onView(v.id)}
        >
          {v.label}
        </button>
      ))}
    </div>
  )
}
