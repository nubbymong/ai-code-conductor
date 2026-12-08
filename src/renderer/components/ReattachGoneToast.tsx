import { useEffect } from 'react'
import { useSessionStore } from '../stores/sessionStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { restartSessionNow } from '../hooks/useRestartSession'
import { tabRunStamp } from './TabToast'

/**
 * 2.1.3-beta.32 (lane L15; planning #566; the approved "Notices and dialogs"
 * mockup v1, and lane L19's tab toast): a tab whose session left running on
 * its host was gone when it re-attached (`sshRemoteReattachGone`), so it
 * started fresh, says so in its own toast, a state and one action, where a
 * panel of sentences over the terminal said it before. Start new restarts it
 * as a new session, as the panel's button did. Renders nothing.
 */
export const REATTACH_GONE_WORDS = Object.freeze({
  ended: 'Remote session ended',
  startNew: 'Start new',
})

/** The toast's own giver. */
export const REATTACH_GONE_ORIGIN = 'reattach-gone'

/** How long it stays: the tab started already, so it needs no answer. */
export const REATTACH_GONE_MS = 8000

/** Each tab told, by its run: the flag stays on the tab (the close dialog
 *  reads it: closeDialogText sshKeepsRunning) until it starts again. A tab
 *  closed since is forgotten (forgetClosed), so it holds only open tabs. */
const told = new Set<string>()

/** The told runs of tabs no longer open, dropped. */
function forgetClosed(isOpen: (id: string) => boolean): void {
  for (const key of told) if (!isOpen(key.slice(0, key.lastIndexOf('|')))) told.delete(key)
}

/** How many tab runs are held as told (tests). */
export function reattachGoneToldCount(): number {
  return told.size
}

export function sayReattachGone(sessionId: string): boolean {
  const store = useSessionStore.getState()
  forgetClosed((id) => store.getSession(id) !== undefined)
  const session = store.getSession(sessionId)
  if (!session?.sshRemoteReattachGone) return false
  const key = `${sessionId}|${tabRunStamp(session)}`
  if (told.has(key)) return false
  told.add(key)
  usePasteHintStore.getState().notify(sessionId, {
    text: REATTACH_GONE_WORDS.ended,
    tone: 'info',
    ms: REATTACH_GONE_MS,
    origin: REATTACH_GONE_ORIGIN,
    run: tabRunStamp(session),
    untilSeen: true,
    action: {
      label: REATTACH_GONE_WORDS.startNew,
      run: () => {
        const live = useSessionStore.getState().getSession(sessionId)
        if (!live) return
        useSessionStore.getState().updateSession(sessionId, { sshReachedClaudeRunning: false })
        restartSessionNow(live, { sshReachedClaudeRunning: false, sshRemoteReattachGone: undefined })
      },
    },
  })
  return true
}

export default function ReattachGoneToast({ sessionId }: { sessionId: string }) {
  const gone = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId)?.sshRemoteReattachGone === true)
  useEffect(() => {
    if (gone) sayReattachGone(sessionId)
  }, [gone, sessionId])
  return null
}
