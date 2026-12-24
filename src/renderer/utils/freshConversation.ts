// Plan 3.3, L5.2; plan D32: sessions whose next spawn starts a
// new conversation. A one-shot mark, as the resume picker's is
// (utils/resumePicker.ts): a Restart with `freshConversation`
// (hooks/useRestartSession.ts) sets it, any other Restart or a Recover lets
// go of it, and the terminal view's launch spends it, sending the spawn option
// `freshConversation` and no `resume`. Main then drops every resume target it
// would have used (src/main/fresh-conversation.ts), so the mark can only
// remove a resume, never add one.
//
// A config's New conversation each time marks 'when-started' instead: the
// launch sends the saved conversation along and forgets nothing, and main lets
// go of it only once a new session really starts, so a session the app only
// attaches to keeps its conversation.
//
// Its own module, not the restart hook's: the terminal view reads it, and
// the view's tests replace the restart hook with a stub.

import { useConfigStore } from '../stores/configStore'

/** Whether the session's config starts a new conversation each time: the
 *  config as it is now, else (a config since removed) as the tab was
 *  launched. A plain terminal has no conversation. */
export function startsNewConversation(s: { configId?: string; shellOnly?: boolean; alwaysNewConversation?: boolean }): boolean {
  if (s.shellOnly) return false
  const config = s.configId ? useConfigStore.getState().configs.find((c) => c.id === s.configId) : undefined
  return (config ? config.alwaysNewConversation : s.alwaysNewConversation) === true
}

/** How a spawn starts a new conversation: at once, or once the start is real. */
export type FreshStart = true | 'when-started'

const freshNext = new Map<string, FreshStart>()

/** The session's next spawn starts a new conversation. */
export function markFreshConversation(sessionId: string, how: FreshStart = true): void {
  freshNext.set(sessionId, how)
}

/** Lets go of a mark no spawn spent (a later Restart that carries on, a Recover). */
export function forgetFreshConversation(sessionId: string): void {
  freshNext.delete(sessionId)
}

/** Whether the session's spawn starts a new conversation, and how, spending the mark. */
export function takeFreshConversation(sessionId: string): FreshStart | false {
  const how = freshNext.get(sessionId) ?? false
  freshNext.delete(sessionId)
  return how
}
