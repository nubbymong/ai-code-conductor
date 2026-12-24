/**
 * What a tab's toast shows for one of the paste module's notes (2.1.3-beta.32):
 * the e2e specs that raise a paste note read it by these
 * words, never by the note's sentence. The sentence (PASTE_NOTES) is only the
 * toast's title; its text and its hint are the words the toast draws, the row
 * of the reason's code (src/shared/picture-words.ts), so the words are read
 * from that table and a new wording cannot leave a spec behind.
 *
 * tests/unit/renderer/paste-e2e-toast-words.test.tsx runs both functions
 * against the real toast, as the specs use them.
 */
import { PASTE_NOTES, type PasteNotPastedReason } from '../../../src/shared/clipboard-paste'
import { PICTURE_ROWS } from '../../../src/shared/picture-words'

/** What the toast is expected to show for the paste module's note on `reason`
 *  (Windows and Linux spelling of its key, as the note is written). */
export function pasteToastShown(reason: PasteNotPastedReason): { note: string; text: string; hint: string } {
  const row = PICTURE_ROWS[reason]
  const hint = (row.hint ?? []).map((p) => (typeof p === 'string' ? p : 'code' in p ? p.code : 'kbd' in p ? p.kbd : 'Alt+V')).join('')
  return { note: PASTE_NOTES[reason], text: row.text, hint }
}

/** The reading of a drawn toast: all its text, its words, its hint, and its
 *  title (the sentence the note was given as). It is run in the page by
 *  Playwright's evaluate (the function's source is sent there), so it holds
 *  nothing but its argument. */
export function readToast(el: Element): { all: string; text: string | null; hint: string | null; title: string | null } {
  const text = el.querySelector('[data-testid="tab-toast-text"]')
  const hint = el.querySelector('[data-testid="tab-toast-hint"]')
  return { all: el.textContent || '', text: text ? text.textContent : null, hint: hint ? hint.textContent : null, title: el.getAttribute('title') }
}
