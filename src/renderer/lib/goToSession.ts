// P3.2 (design 5.3): "Go to <session>" from Settings, Accounts. A refused
// inactivate, archive or removal names the sessions holding the account;
// each one's button brings that session's tab forward. The row dispatches;
// App listens (it owns the view) and does the switch.
import { useSessionStore } from '../stores/sessionStore'

export const GO_TO_SESSION_EVENT = 'app:goToSession'

/** What Go to shows: the tab, or one of its partner terminals. `place`
 *  'here' (Command buttons v1): this computer's partner of a far tab; absent
 *  for the tab's own partner. */
export interface GoToSessionOpts { partner: boolean; place?: 'here' }

export function goToSession(sessionId: string, opts?: { partner?: boolean; place?: 'here' }): void {
  const partner = opts?.partner === true
  window.dispatchEvent(new CustomEvent(GO_TO_SESSION_EVENT, { detail: { sessionId, partner, ...(partner && opts?.place === 'here' ? { place: 'here' } : {}) } }))
}

/** Listen for Go to: select that session and show the sessions view. A
 *  session that is no longer open is a no-op. `partner` (the Machines page's
 *  Re-attach of a partner terminal) asks for that session's partner terminal
 *  to show. Returns the unsubscribe. */
export function listenGoToSession(showSessions: (sessionId: string, opts: GoToSessionOpts) => void): () => void {
  const onGoTo = (e: Event) => {
    const detail = (e as CustomEvent).detail as { sessionId?: unknown; partner?: unknown; place?: unknown } | undefined
    const id = detail?.sessionId
    if (typeof id !== 'string' || !id) return
    const store = useSessionStore.getState()
    if (!store.sessions.some((s) => s.id === id)) return
    store.setActiveSession(id)
    const partner = detail?.partner === true
    showSessions(id, partner && detail?.place === 'here' ? { partner, place: 'here' } : { partner })
  }
  window.addEventListener(GO_TO_SESSION_EVENT, onGoTo)
  return () => window.removeEventListener(GO_TO_SESSION_EVENT, onGoTo)
}
