import { useSessionStore } from '../stores/sessionStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { TOAST_MS, waitingFor } from './tab-toast-words'
import { waitingName } from './commandBroadcast'
import { tabRunStamp } from '../components/TabToast'

/** #880: a note held until the session's turn ends says so in its tab at once. */
export function sayNoteWaits(sessionId: string): void {
  const session = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
  if (!session) return
  usePasteHintStore.getState().notify(sessionId, { text: waitingFor(waitingName([session], [sessionId])), tone: 'info', ms: TOAST_MS.paste, origin: 'note', run: tabRunStamp(session), untilSeen: true })
}
