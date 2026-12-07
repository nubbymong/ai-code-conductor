import React from 'react'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { noteTone } from '../lib/commandBroadcast'

/**
 * Transient inline hint shown just above the command bar — Alt+V paste feedback
 * (Unit 5 W2). Renders nothing unless there's an active hint for this session.
 *
 * 2.1.3-beta.31 (aicc_planning#538, open point 11): a clean send to several
 * sessions ("Sent to 3 of 3 sessions.") is confirmed in a neutral tone with a
 * tick; every other note, a session missed among them, keeps the warning
 * tone and its mark (lib/commandBroadcast noteTone).
 */
export default function PasteHint({ sessionId }: { sessionId: string }) {
  const hint = usePasteHintStore((s) => s.hints[sessionId])
  if (!hint) return null
  const ok = noteTone(hint) === 'ok'
  return (
    <div
      className={`px-2 py-1 text-[11px] flex items-center gap-1.5 border-t ${ok ? '' : 'text-yellow'}`}
      style={{ background: 'var(--surface-chrome)', borderColor: 'var(--border-subtle)', ...(ok ? { color: 'var(--text-secondary)' } : {}) }}
      role="status"
      data-testid="paste-hint"
      data-tone={ok ? 'ok' : 'warn'}
    >
      {ok ? (
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="var(--status-success)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden data-testid="paste-hint-tick">
          <path d="M3.5 8.5l3 3 6-7" />
        </svg>
      ) : (
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className="shrink-0" aria-hidden>
          <circle cx="8" cy="8" r="6.5" />
          <path d="M8 5v3.5M8 11h.01" strokeLinecap="round" />
        </svg>
      )}
      <span>{hint}</span>
    </div>
  )
}
