import React from 'react'
import type { Session } from '../stores/sessionStore'
import { unavailableAssistantMessage, unavailableAssistantOf, UNAVAILABLE_ASSISTANT_TAG } from '../../shared/providers/ids'

/** The pane of a tab whose assistant this version does not have (2.1.3-beta.43): its own name and the one sentence, in place of a terminal.
 *  Nothing is started for it, and nothing is wrong with the saved work, so no colour of alarm. */
export function UnavailableAssistantPane({ session }: { session: Session }) {
  const missing = unavailableAssistantOf(session)
  if (missing === undefined) return null
  return (
    <div className="flex-1 flex items-center justify-center" data-testid="unavailable-assistant-pane">
      <div className="text-center max-w-md px-6">
        <h2 className="text-base font-semibold text-text mb-1 break-words">{session.customName?.trim() || session.label}</h2>
        <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>{UNAVAILABLE_ASSISTANT_TAG}</p>
        <p className="text-sm text-subtext0">{unavailableAssistantMessage(missing)}</p>
      </div>
    </div>
  )
}

/** What App draws for such a tab in the place of its terminal, shown when it is the one in front; null for every other tab. */
export function unavailableTabPane(session: Session, key: string, shown: boolean): React.ReactElement | null {
  if (unavailableAssistantOf(session) === undefined) return null
  return (
    <div key={key} className="flex-1 flex flex-col" style={{ display: shown ? 'flex' : 'none', minHeight: 0 }}>
      <UnavailableAssistantPane session={session} />
    </div>
  )
}
