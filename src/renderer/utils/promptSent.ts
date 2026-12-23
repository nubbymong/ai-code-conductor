/**
 * The user's prompt sent to a session, heard once: the session's main agent's
 * UserPromptSubmit hook event (an agent's, with an agent id, is not the user's
 * prompt). The window is sent the event as four small fields
 * (shared/hook-types.ts HookEventSignal), which is all this reads.
 *
 * Each watcher ends its watch when what it holds goes: a paste hint about a
 * picture that may be at the prompt (utils/imagePaste.ts
 * clearHintWhenPromptSent), a picture's press still waiting for its answer
 * (watchForPrompt there) and a tab's Conversation not found toast
 * (lib/conversationNotFoundToast.ts).
 */

/**
 * `onSent` is called once, when session `sessionId`'s prompt is sent, and the
 * watch ends. Returns how to end it earlier (safe to call again), or null when
 * the preload has no hook feed at all (`hooks.onEvent` is not a function), in
 * which case `onSent` is never called. With the hooks switch off the feed is
 * still there and a listener is registered, but nothing is sent on it: the
 * listener hears nothing and ends only when the caller ends it.
 */
export function whenPromptSent(sessionId: string, onSent: () => void): (() => void) | null {
  const hooks = window.electronAPI?.hooks
  if (typeof hooks?.onEvent !== 'function') return null
  let done = false
  let offEvents: (() => void) | undefined
  const stop = (): void => {
    if (done) return
    done = true
    offEvents?.()
  }
  offEvents = hooks.onEvent((e) => {
    if (done || !e || e.sessionId !== sessionId || e.event !== 'UserPromptSubmit') return
    if (typeof e.agentId === 'string' && e.agentId !== '') return
    stop()
    onSent()
  })
  return stop
}
