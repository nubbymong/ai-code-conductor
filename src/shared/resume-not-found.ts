/**
 * The one word main sends a tab, on its start-note channel (ptyUsualPathNoteChannel),
 * when a Claude Code start was asked to resume a conversation and its transcript
 * is nowhere, so the tab started a new one. A word, not a sentence: the tab draws
 * its own state and its one action (renderer/lib/conversationNotFoundToast.ts),
 * and no text of main's reaches the screen.
 */
export const RESUME_NOT_FOUND_NOTE = 'conversation-not-found'
