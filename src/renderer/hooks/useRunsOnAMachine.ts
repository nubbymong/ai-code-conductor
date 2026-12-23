import { useSessionStore } from '../stores/sessionStore'

/**
 * Does this tab run on another machine? (PARI42 pull request 1, #828 and #829.)
 *
 * The window knows a tab's type from its first draw. Main's own records do not: a tab
 * that was just opened on a machine is in the saved sessions only about a second later
 * (the save is debounced) and in the helper's record only once its terminal has started.
 * Asked in that gap, main would read a folder of the same name on THIS computer. So the
 * three places that ask main about a session's git (the banner above a session, the
 * repository field of its GitHub settings, and the panel's read of its local changes) do
 * not ask at all for a tab whose own type says it runs on a machine.
 *
 * This only holds a question back. Main's guard (github/session/runs-elsewhere.ts) stays
 * as it is and never trusts the window to serve anything: a window that claims a session
 * is local is still answered from main's records. A tab the store does not hold is not on
 * a machine here, and main decides for it.
 */
export function useRunsOnAMachine(sessionId: string): boolean {
  return useSessionStore((s) => onAMachine(s.sessions, sessionId))
}

/**
 * The same question, asked once and not followed (2.1.3-beta.42, PARI42 PR 7, D11): for the code that decides at a click or a call (the browser
 * pane's address bar and navigate, a page button) and is not a component. One rule for both, so the hook and this cannot read a tab two ways.
 * A tab the store does not hold is not on a machine here.
 */
export function tabRunsOnAMachine(sessionId: string): boolean {
  return onAMachine(useSessionStore.getState().sessions, sessionId)
}

/** The window's own question: the type of the tab in the store. */
function onAMachine(sessions: ReadonlyArray<{ id: string; sessionType?: string }>, sessionId: string): boolean {
  return sessions.find((x) => x.id === sessionId)?.sessionType === 'ssh'
}
