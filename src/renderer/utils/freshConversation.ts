// planning #533 (plan 3.3, L5.2; plan D32): sessions whose next spawn starts a
// new conversation. A one-shot mark, as the resume picker's is
// (utils/resumePicker.ts): a Restart with `freshConversation`
// (hooks/useRestartSession.ts) sets it, any other Restart or a Recover lets
// go of it, and the terminal view's launch spends it, sending the spawn option
// `freshConversation` and no `resume`. Main then drops every resume target it
// would have used (src/main/fresh-conversation.ts), so the mark can only
// remove a resume, never add one.
//
// Its own module, not the restart hook's: the terminal view reads it, and
// the view's tests replace the restart hook with a stub.

const freshNext = new Set<string>()

/** The session's next spawn starts a new conversation. */
export function markFreshConversation(sessionId: string): void {
  freshNext.add(sessionId)
}

/** Lets go of a mark no spawn spent (a later Restart that carries on, a Recover). */
export function forgetFreshConversation(sessionId: string): void {
  freshNext.delete(sessionId)
}

/** Whether the session's spawn starts a new conversation, spending the mark. */
export function takeFreshConversation(sessionId: string): boolean {
  return freshNext.delete(sessionId)
}
