/**
 * A Claude Code tab asked to resume a conversation whose transcript is nowhere
 * starts a new one (main: providers/claude/local-launch.ts) and says so in its
 * toast, the way every start note does: a state and one action of one to three
 * words, no sentence on screen (the sentence is only the hover, as the route
 * toasts' is).
 *
 *   Conversation not found   [Pick one]
 *
 * Pick one is the tab's existing "Pick a conversation": a Restart that opens
 * the resume list. Raised on the start note's own giver (`start:<tab>`), so a
 * newer start note of the tab takes its place, and with the tab's run, so a
 * Restart of the tab resolves it.
 */
import { usePasteHintStore, type TabNoticeInput } from '../stores/pasteHintStore'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { restartSessionNow } from '../hooks/useRestartSession'
import { tabRunStamp } from '../components/TabToast'
import { LAUNCH_NOTE_MS } from './tab-toast-words'

/** The toast's words. */
export const CONVERSATION_NOT_FOUND_WORDS = {
  state: 'Conversation not found',
  action: 'Pick one',
  /** The hover: why the tab is on a new conversation. */
  why: 'Its transcript could not be found, so this tab started a new conversation',
} as const

/** What the toast reaches, given by the app (and by tests). */
export interface ConversationNotFoundDeps {
  getSession: (id: string) => Session | undefined
  notify: (tabId: string, notice: TabNoticeInput) => void
  /** The tab starts again with its resume list open; false when it could not. */
  pick: (tab: Session) => boolean
}

export function appConversationNotFoundDeps(): ConversationNotFoundDeps {
  return {
    getSession: (id) => useSessionStore.getState().getSession(id),
    notify: (tabId, notice) => { usePasteHintStore.getState().notify(tabId, notice) },
    pick: (tab) => restartSessionNow(tab, undefined, { pickConversation: true, keepPartner: true }),
  }
}

/** Tab `tabId`'s toast: its conversation was not found. Nothing for a tab that is gone. */
export function sayConversationNotFound(tabId: string, deps: ConversationNotFoundDeps = appConversationNotFoundDeps()): void {
  const tab = deps.getSession(tabId)
  if (!tab) return
  deps.notify(tabId, {
    text: CONVERSATION_NOT_FOUND_WORDS.state,
    title: CONVERSATION_NOT_FOUND_WORDS.why,
    tone: 'info',
    ms: LAUNCH_NOTE_MS,
    origin: `start:${tabId}`,
    run: tabRunStamp(tab),
    queue: true,
    untilSeen: true,
    action: {
      label: CONVERSATION_NOT_FOUND_WORDS.action,
      run: () => {
        const now = deps.getSession(tabId)
        if (now) deps.pick(now)
      },
    },
  })
}
