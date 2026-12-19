/**
 * The one word main sends a tab, on its start-note channel (ptyUsualPathNoteChannel),
 * when a Claude Code start was asked to resume a conversation and its transcript
 * is nowhere, so the tab started a new one. A word, not a sentence: the tab draws
 * its own state and its action (renderer/lib/conversationNotFoundToast.ts), and no
 * text of main's reaches the screen.
 *
 * Which of two words says whether main knows that the resume list cannot start
 * on this computer (providers/claude/local-launch.ts decides it once, from the
 * answer the launch line was built from, the same for a restored tab and a
 * restarted one): the toast does not offer Pick one, a Restart that opens that
 * list, where it does. Not known: node.exe still being looked for on Windows,
 * and macOS and Linux, where the session's shell finds node.
 */
/** Nothing known against the resume list here: the toast says it with Pick one. */
export const RESUME_NOT_FOUND_NOTE = 'conversation-not-found'
/** It cannot (its script is missing, or on Windows there is no node.exe to run it): the toast says it with no action. */
export const RESUME_NOT_FOUND_NO_LIST_NOTE = 'conversation-not-found-no-list'

export type ResumeNotFoundNote = typeof RESUME_NOT_FOUND_NOTE | typeof RESUME_NOT_FOUND_NO_LIST_NOTE

/** The word, when `note` is exactly one of the two; anything else (free text included) is none. */
export function readResumeNotFoundNote(note: unknown): ResumeNotFoundNote | null {
  return note === RESUME_NOT_FOUND_NOTE || note === RESUME_NOT_FOUND_NO_LIST_NOTE ? note : null
}
