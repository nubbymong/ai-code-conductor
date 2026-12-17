// The Chat / Plain switch of a conversation's messages (LOGS40): the sidebar's own two-way
// switch (.t-switch, a tablist of two tabs), so it looks and works like the one the reader
// knows. The Logs page's head and a tab's conversation pane both draw it, and both save the
// choice through useLogsView.
import { useRef } from 'react'
import type { LogsView } from './ChatTranscriptView'

const VIEWS: ReadonlyArray<{ id: LogsView; label: string }> = [
  { id: 'chat', label: 'Chat' },
  { id: 'plain', label: 'Plain' },
]

export default function ViewSwitch({ view, onView }: { view: LogsView; onView: (view: LogsView) => void }) {
  const tabs = useRef<Partial<Record<LogsView, HTMLButtonElement | null>>>({})
  return (
    <div
      className="t-switch lg-vsw"
      role="tablist"
      aria-label="View"
      data-testid="logs-view"
      data-ux-id="logs-view"
      onKeyDown={(e) => {
        // Roving tabs: Left and Right move the choice and the focus together.
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        const next = e.key === 'ArrowLeft' ? 'chat' : 'plain'
        onView(next)
        tabs.current[next]?.focus()
      }}
    >
      {VIEWS.map((v) => (
        <button
          key={v.id}
          ref={(el) => { tabs.current[v.id] = el }}
          type="button"
          role="tab"
          className="t-seg"
          aria-selected={view === v.id}
          tabIndex={view === v.id ? 0 : -1}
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
