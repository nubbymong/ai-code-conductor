import { useSessionStore } from '../stores/sessionStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { TOAST_MS, waitingFor } from './tab-toast-words'
import { waitingName } from './commandBroadcast'
import { tabRunStamp } from '../components/TabToast'

/** Each tab's notes that wait: its one word stands until the last of them is done. */
export const waitingNotes = new Map<string, Set<string>>()

/** #880: a note held until the session's turn ends says so in its tab at once; `over`, once it was typed or dropped,
 *  takes that word away, unless another note of the tab still waits. */
export function sayNoteWaits(sessionId: string, note: { line: string; canvasId: string | undefined }, over = false): void {
  const notes = waitingNotes.get(sessionId) ?? new Set<string>()
  const key = JSON.stringify([note.canvasId, note.line])
  if (over) {
    notes.delete(key)
    if (notes.size === 0) usePasteHintStore.getState().resolve(sessionId, 'note')
    return
  }
  const session = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
  if (!session) return
  waitingNotes.set(sessionId, notes.add(key))
  usePasteHintStore.getState().notify(sessionId, { text: waitingFor(waitingName([session], [sessionId])), tone: 'info', ms: TOAST_MS.paste, origin: 'note', run: tabRunStamp(session), untilSeen: true })
}
