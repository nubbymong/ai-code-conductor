/**
 * 2.1.3-beta.35 (planning #579, review round 2): a local Claude Code start
 * whose token files could not be made (the batch of owner-only files main
 * makes for them failed: main's hooks/session-token-files.ts, which logs why;
 * or, review round 4, whose own write of its hooks or its MCP config failed)
 * started without the app's hooks and tools, and main says so in the start's
 * answer (`withoutAppTools`, ipc/pty-handlers.ts). The owner's rule: a
 * fallback whose reason sits only in the log is poor UX. So the tab says it,
 * in its toast (stores/pasteHintStore, components/TabToast), as one state and
 * one action (#565: no sentence): Started without app tools, Restart, the
 * tab's own Restart of its session, which tries again. Raised with the tab's
 * run, so that Restart resolves it; it waits behind another note of the start
 * (queue), and its time starts once the tab is on show (untilSeen), as a
 * start's other notes do.
 */
import { restartSessionNow } from '../hooks/useRestartSession'
import { LAUNCH_NOTE_MS } from '../lib/tab-toast-words'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { useSessionStore } from '../stores/sessionStore'
import { tabRunStamp } from '../components/TabToast'

/** The toast's words: the state and its action. */
export const STARTED_WITHOUT_APP_TOOLS_WORDS = Object.freeze({
  state: 'Started without app tools',
  restart: 'Restart',
})

/** The giver of the toast: a newer one of it takes its place. */
export const STARTED_WITHOUT_APP_TOOLS_ORIGIN = 'without-app-tools'

/** Tab `tabId`'s start went without the app's hooks and tools: its toast
 *  says so, with Restart. False when the tab is not open. */
export function sayStartedWithoutAppTools(tabId: string): boolean {
  const tab = useSessionStore.getState().getSession(tabId)
  if (!tab) return false
  usePasteHintStore.getState().notify(tabId, {
    text: STARTED_WITHOUT_APP_TOOLS_WORDS.state,
    tone: 'error',
    ms: LAUNCH_NOTE_MS,
    origin: STARTED_WITHOUT_APP_TOOLS_ORIGIN,
    run: tabRunStamp(tab),
    queue: true,
    untilSeen: true,
    action: {
      label: STARTED_WITHOUT_APP_TOOLS_WORDS.restart,
      run: () => {
        const live = useSessionStore.getState().getSession(tabId)
        if (live) restartSessionNow(live, undefined, { keepPartner: true })
      },
    },
  })
  return true
}

/** Whether a start's answer from main (pty:spawn) says it went without the
 *  app's hooks and tools. */
export function startedWithoutAppTools(result: unknown): boolean {
  return !!result && typeof result === 'object' && (result as { started?: unknown }).started === true
    && (result as { withoutAppTools?: unknown }).withoutAppTools === true
}
