// The words of the rows a picture into a tab on another machine adds (lane MACP41, stage 2 of the
// first lane of 2.1.3-beta.42, issue 813; the design's section 7, "Words on screen"). A closed
// list of codes, each with the state a user sees, the one or two words of action beside it, and the
// sentence behind it for the hover. They are read by code, never by matching a sentence (the
// sentence rules of renderer/lib/tab-toast-words.ts stay for the rows that exist; stage 10 moves
// the rest here). No row names a system, and none carries a word from the machine: a machine's
// answer is one of a closed list (docs/remote/helper-protocol.md section 15), and the words are the
// app's own.
//
// Not here, because they exist and their words do not change: "Not pasted: not connected" (also for a
// link that changed before the key), "Image too large", "Image not pasted" and "Image paste not
// available here" (a `no-reader` answer, an old holder).

/** 2.1.3-beta.31 (lane L7f; the owner's report of 2026-12-08):
 *  the word a clipboard paste's door answers with its `no-placeholder` when no
 *  new placeholder was seen but the session's prompt may have been sent after
 *  the key, so the picture may have gone with it: the prompt's pictures fell
 *  below the count it started from (a prompt sent reads empty), the
 *  session's UserPromptSubmit hook sent a prompt after the key (its text is
 *  not known to carry the placeholder), or the count it started from, read
 *  only after the key, already held a picture that may be the new one, or
 *  the prompt could not be read for part of the wait after the key (a turn's
 *  output under it, a failed read, never a question up) and was read again
 *  before the wait ended with no new picture, so a send inside that blind
 *  run was not seen. A plain word, as the door's `why` is (providers/types.ts
 *  RunScreenClipboardResult); not one of the screen's why words. Here, where
 *  every assistant's package may import it (shared/clipboard-paste.ts gives it
 *  to the hint). */
export const PASTE_MAY_BE_SENT_WHY = 'may-be-sent'

/** One row: its state, the action beside it, and the hover's sentence. */
export interface PictureRow {
  readonly text: string
  readonly hint: string
  readonly note: string
}

export const PICTURE_ROWS = {
  /** Nobody is signed in at that machine's own screen: a Mac's clipboard is the signed-in user's. */
  'signed-out': { text: 'Nobody signed in there', hint: 'sign in there', note: 'Image paste needs this account signed in on that machine\'s own screen.' },
  /** The machine's one turn for a picture was taken by another image for 10 s. */
  'machine-busy': { text: 'Not pasted: machine busy', hint: 'try again', note: 'Another image is being pasted on that machine.' },
} as const satisfies Record<string, PictureRow>

export type PictureRowReason = keyof typeof PICTURE_ROWS

/** The row for a not-pasted reason, or null when the reason is not one of these. */
export function pictureRow(reason: string): PictureRow | null {
  return Object.prototype.hasOwnProperty.call(PICTURE_ROWS, reason) ? PICTURE_ROWS[reason as PictureRowReason] : null
}
