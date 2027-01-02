/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): a kept tab whose start LAUNCHED on its conversation says so.
 *
 * A tab its machine keeps (the kept mark) whose session was over when it started (a restored tab whose session ended while the app was
 * closed, a start with reconnect (a Restart after the CLI ran, for example once the tab reads Ended)) starts a new session that carries on
 * the tab's conversation.
 * That used to happen without a word. Main says it once, in one flow-state push of its own (`resumed: true`, remote-helper/index.ts,
 * at the tab's first attach, never in the catch-up answer), and the window shows it as a state in the toast's own words (no sentence):
 * a short toast that goes by itself, raised with the tab's run so a Restart resolves it. Nothing here starts anything.
 */
import { useSessionStore } from '../stores/sessionStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { LAUNCH_NOTE_MS, TOAST_WORDS } from '../lib/tab-toast-words'
import { tabRunStamp } from '../components/TabToast'

/** The giver of the notice (a Restart, or a newer word of the same giver, takes it). */
export const CONVERSATION_RESUMED_ORIGIN = 'resumed'

/** Tab `tabId`'s toast says Conversation resumed: once for the start, and it goes by itself. */
export function sayConversationResumed(tabId: string): void {
  const tab = useSessionStore.getState().getSession(tabId)
  if (!tab) return
  usePasteHintStore.getState().notify(tabId, {
    text: TOAST_WORDS.conversationResumed,
    tone: 'info',
    ms: LAUNCH_NOTE_MS,
    origin: CONVERSATION_RESUMED_ORIGIN,
    run: tabRunStamp(tab),
    queue: true,
    untilSeen: true,
  })
}
