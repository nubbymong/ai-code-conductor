/**
 * The one sender of a start note: the exact words main tells a tab about how its start went, on the tab's own
 * start-note channel (shared/ipc-channels.ts ptyUsualPathNoteChannel). A tab on this computer is told
 * "Conversation not found" and "started without its opening text" this way (providers/claude/local-launch.ts); since
 * 2.1.3-beta.42 (PARI42 PR 4, D4) a tab on a machine is told the first one the same way (remote-helper/index.ts), so
 * what a start says is said once, in one place, on one channel.
 *
 * A word, never a sentence: the tab draws its own state and action from it (renderer/lib/conversationNotFoundToast.ts),
 * and no text of main's reaches the screen.
 */
import { ptyUsualPathNoteChannel } from '../shared/ipc-channels'
import { sendAfterOutput } from './session-output'

/** What a start note needs of a window: whether it is gone, and the send. */
export interface StartNoteWindow {
  isDestroyed(): boolean
  webContents: { send(channel: string, ...args: unknown[]): void }
}

/** Tell tab `sessionId` the word `note`. Nothing to a window that is gone, and nothing thrown out of one that is going. */
export function sendStartNote(win: StartNoteWindow, sessionId: string, note: string): void {
  try {
    if (!win.isDestroyed()) sendAfterOutput(win, sessionId, ptyUsualPathNoteChannel(sessionId), note)
  } catch { /* the window is going */ }
}
