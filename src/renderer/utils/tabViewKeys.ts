import type { Session } from '../stores/sessionStore'

/**
 * The React keys of a tab's views (App.tsx). A new key mounts that view
 * again, with a new terminal and none of the old one's output.
 *
 * The whole tab (`tabViewKey`): the session terminal's view and its partner
 * terminal's view together (PartnerTerminalPane's own key holds createdAt
 * too). A Restart that starts both terminals gives the tab a new createdAt
 * (hooks/useRestartSession.ts remountSession).
 *
 * The session terminal's own view (`sessionViewKey`): mounted again with the
 * tab, or alone when its terminal starts again on its own while the partner
 * terminal runs on (sessionGeneration; 2.1.3-beta.24, the recheck of
 * aicc_planning#473, utils/heldTerminalLost.ts), so the partner's view keeps
 * its output and nothing else in the tab is mounted again.
 */
export function tabViewKey(session: Pick<Session, 'id' | 'createdAt'>): string {
  return session.id + '-' + session.createdAt
}

export function sessionViewKey(session: Pick<Session, 'id' | 'createdAt' | 'sessionGeneration'>): string {
  return session.id + '-main-' + session.createdAt + '-' + (session.sessionGeneration ?? 0)
}
