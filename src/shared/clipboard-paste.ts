/**
 * Clipboard image paste (ADR-032; plan 2.1.3-beta.21 phase 2): what the
 * renderer reports when the image paste key is pressed in a session, what
 * main answers, and the words the paste hint shows. Shared by main and the
 * renderer; pure.
 *
 * Every picture goes in through the CLI's own clipboard paste: main writes
 * the picture to this computer's clipboard only when the clipboard does not
 * already hold what the CLI reads, then sends the CLI's own paste key as one
 * write. No file path is typed or pasted into any session (ADR-032 decision
 * 1). The path route 2.1.3-beta.21 kept behind a test switch for its proof
 * was deleted in 2.1.3-beta.22, with its answers.
 */
import { CLAUDE_NOT_READY_WORDS, type ClaudeNotReadyWhy } from './claude-screen'
import { PICTURE_ROWS } from './picture-words'

/** The renderer's report of one press (paste:imageKey). It carries no
 *  clipboard content and no path: main reads the clipboard itself. */
export interface PasteKeyPress {
  sessionId: string
  /** `image`: the image paste shortcut (Alt+V by default). `text`: the text
   *  paste chord (Ctrl+V, Cmd+V) pressed while the clipboard held no text,
   *  so main pastes a picture only when the clipboard holds one (ADR-032
   *  decision 4; plan Q2). */
  chord: 'image' | 'text' | 'snap'
  /** Whether the session's terminal had the keyboard focus. A press in the
   *  terminal types nothing after the key (the user is writing); a press
   *  from outside it types the sentence and Enter once the CLI shows its
   *  placeholder (ADR-032 decision 3). Snap is always from outside. */
  focused: boolean
  /** Snap only (plan 2.1.5): the token Snap's capture answered for the
   *  picture main keeps (never a path), and which item took it. */
  snap?: { token: string; item: SnapItem }
}

/** Which of Snap's two items took a picture (its sentence). */
export type SnapItem = 'rectangle' | 'window'

/** Why a picture was not pasted. */
export type PasteNotPastedReason =
  /** No picture on the clipboard, nor a copied image file. */
  | 'no-picture'
  /** A copied image file over the cap. */
  | 'too-large'
  /** The CLI showed no placeholder within the wait. */
  | 'no-placeholder'
  /** The sentence after the placeholder was not sent (the picture is at the prompt). */
  | 'sentence-not-sent'
  /** A prompt came up after the key, before the placeholder or the
   *  sentence's Enter, for a press from outside the terminal or in it (review
   *  rounds 2 and 3, R2-1 and R3-1): Enter or the key again could act on the
   *  prompt, so the hint asks for neither. */
  | 'prompt-on-screen'
  /** The CLI was not at a composer that takes a paste within the wait. */
  | 'busy'
  /** The session's key cannot be sent (an account binding the app cannot express). */
  | 'no-key'
  /** The program the CLI reads the clipboard with is not on this computer
   *  (Claude Code on Linux: xclip under X11, wl-paste under Wayland; plan
   *  2.1.3-beta.21 phase 3). */
  | 'no-clipboard-tool'
  /** This computer's clipboard could not be written. */
  | 'not-written'
  /** The route for this kind of session is not in this beta. */
  | 'not-available'
  /** The session has no terminal, or its run ended. */
  | 'session-gone'
  /** Lane MACP41: nobody is signed in at the machine's own screen (a picture needs the account's pasteboard). */
  | 'signed-out'
  /** Lane MACP41: another image held the machine's one turn for a picture for the whole wait. */
  | 'machine-busy'

/** Main's answer to one press, and to Snap's capture. */
export type PasteKeyResult =
  /** The key went and the CLI showed its placeholder; nothing more was typed
   *  (a press in the terminal). */
  | { outcome: 'pasted' }
  /** The key went, the placeholder showed, then the sentence and Enter. */
  | { outcome: 'sent' }
  /** Nothing was pasted, or the picture is at the prompt and was not sent:
   *  `note` is the paste hint's line. */
  | { outcome: 'not-pasted'; reason: PasteNotPastedReason; note: string }

/** What Snap's capture answers once it has a picture (plan 2.1.5): a token
 *  for the picture main keeps, never its path. The renderer then reports the
 *  Snap on the one paste channel with that token (chord 'snap'), so the Snap
 *  button is usable again as soon as the capture ends, while the paste runs. */
export interface SnapPasteAnswer {
  snapToken: string
}

/** Whether a capture answer is Snap's token for its picture. */
export function isSnapPasteAnswer(answer: unknown): answer is SnapPasteAnswer {
  if (!answer || typeof answer !== 'object') return false
  const token = (answer as { snapToken?: unknown }).snapToken
  return typeof token === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(token)
}

/** The sentence a press from outside the terminal sends after the picture. */
export const PASTE_SENTENCE = 'I just pasted an image, please view it.'
/** Snap's sentences, Rectangle's and Window's. */
export const SNAP_RECTANGLE_SENTENCE = 'I just snapped a region of my screen, please view it.'
export const SNAP_WINDOW_SENTENCE = 'I just captured a window from my screen, please view it.'

/** The most a copied image file may be, in bytes (a format-preserving copy skips the bitmap path's clamp): 10 MB,
 *  for a paste into any tab. A picture into a tab on another machine may be 20 MB (session-helper/protocol.ts
 *  PASTE_PICTURE_MAX), whichever it is: the "too large" row's hint reads its limit from the sentence, and each
 *  sentence reads its limit from its own constant. */
export const PASTE_COPIED_IMAGE_MAX_BYTES = 10 * 1024 * 1024

/** The paste hint's lines (ADR-032 decision 6: what a CLI does not take is
 *  reported, never typed; no path), as Windows and Linux name the image paste
 *  key (Alt+V); noteForPlatform gives a Mac's spelling. */
export const PASTE_NOTES: Readonly<Record<PasteNotPastedReason, string>> = {
  'no-picture': 'No image in clipboard: copy an image or an image file, then press Alt+V.',
  'too-large': `Image too large to paste (max ${PASTE_COPIED_IMAGE_MAX_BYTES / (1024 * 1024)} MB).`,
  'no-placeholder': 'The picture is on the clipboard, but the session did not show it. Press Alt+V in the session to paste it.',
  'sentence-not-sent': 'The picture is at the prompt and was not sent. Press Enter in the session to send it.',
  'prompt-on-screen': 'The session is asking a question, so the picture was not sent. Answer the question in the session first; the picture may still be at its prompt.',
  busy: 'The session was busy, so nothing was pasted. The picture is on the clipboard: press Alt+V in the session.',
  'no-key': 'The picture is on the clipboard. Press Claude Code\'s image paste key in the session to paste it.',
  'no-clipboard-tool': 'The picture is on the clipboard, but Claude Code cannot read it here: on Linux it reads the clipboard with xclip (X11) or wl-paste (Wayland), and the one this desktop needs is not installed. Install xclip (on Wayland, wl-clipboard), then press Alt+V in the session.',
  'not-written': 'The picture could not be put on the clipboard, so nothing was pasted.',
  'not-available': 'Image paste into this session is not available yet.',
  'session-gone': 'This session is not running, so nothing was pasted.',
  'signed-out': PICTURE_ROWS['signed-out'].note,
  'machine-busy': PICTURE_ROWS['machine-busy'].note,
}

/** The image paste key as the paste hint names it on `platform`: Option+V on
 *  a Mac (plan 2.1.3-beta.21 phase 3: Option is its Alt, as the changelog and
 *  the Feature Guide say), Alt+V everywhere else. */
export function imagePasteKeyName(platform: string | undefined): 'Option+V' | 'Alt+V' {
  return platform === 'darwin' ? 'Option+V' : 'Alt+V'
}

/** A paste hint line as `platform` names the image paste key (2.1.3-beta.21
 *  final read, F-4). The lines are written with Alt+V: PASTE_NOTES and the
 *  helper route's own. */
export function noteForPlatform(note: string, platform: string | undefined): string {
  return note.replace(/\bAlt\+V\b/g, imagePasteKeyName(platform))
}

/** 2.1.3-beta.31 (plan S28): a hint line for a picture the
 *  session did not show, with why in plain words after it when the last
 *  reading of the session's prompt said (shared/claude-screen.ts). Only a
 *  word CLAUDE_NOT_READY_WORDS lists adds words; any other adds nothing. */
export function withNotSeenWhy(note: string, why: string | undefined): string {
  if (!why || !Object.prototype.hasOwnProperty.call(CLAUDE_NOT_READY_WORDS, why)) return note
  return `${note} The app could not see it because ${CLAUDE_NOT_READY_WORDS[why as keyof typeof CLAUDE_NOT_READY_WORDS]}.`
}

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
 *  RunScreenClipboardResult); not one of the screen's why words. */
export const PASTE_MAY_BE_SENT_WHY = 'may-be-sent'

/** 2.1.3-beta.31 (lane L7f): the paste hint's line for a picture the app
 *  cannot tell was not shown (its prompt may have been sent, or could not be
 *  read): never "did not show it", which sent the user to paste a picture
 *  already sent. Alt+V as PASTE_NOTES spell it (noteForPlatform gives a
 *  Mac's); kept out of PASTE_NOTES, whose lines are one per reason. */
export const PASTE_MAY_BE_SENT_NOTE = 'The picture is on the clipboard, and it may already be at the session\'s prompt or sent with it: check the prompt or the conversation for [Image #N]. If it is not there, press Alt+V in the session to paste it.'

/** The screen's why words that mean the key went to something other than the
 *  prompt (a question or a picker up), so the picture was not shown there.
 *  Every other why word is a prompt the app could not see, where the picture
 *  may be. */
const KEY_TAKEN_WHYS: ReadonlySet<string> = new Set<ClaudeNotReadyWhy>(['blocking-words', 'blocking-row'])

/** 2.1.3-beta.31 (lane L7f, review round 2, finding 1): whether a reading's
 *  why word says the key went to a question or a picker (so the picture was
 *  not shown at the prompt). An unknown word, or none, is not: that reading
 *  simply could not see the prompt, where the picture may be (the paste's
 *  watch counts such a reading as blind). */
export function pasteKeyTakenWhy(why: string | undefined): boolean {
  return why !== undefined && KEY_TAKEN_WHYS.has(why)
}

/**
 * 2.1.3-beta.31 (lane L7f): the hint line for a paste whose door answered
 * `no-placeholder` with `why` (or none), from the route's two lines:
 * `notShown`, the session did not show the picture; `maySent`, it may
 * already be at the prompt or sent (PASTE_MAY_BE_SENT_NOTE, or a route's own).
 *  - PASTE_MAY_BE_SENT_WHY: `maySent`.
 *  - A screen's why word (withNotSeenWhy adds it in plain words): a question
 *    or a picker up took the key, `notShown`; any other is a prompt the app
 *    could not see (a running turn's footer under it, the history on screen,
 *    a read that failed), `maySent`.
 *  - None, or a word neither knows: `notShown` alone (the prompt was read and
 *    showed no new picture).
 */
export function notSeenNote(notShown: string, maySent: string, why: string | undefined): string {
  if (why === PASTE_MAY_BE_SENT_WHY) return maySent
  if (!why || !Object.prototype.hasOwnProperty.call(CLAUDE_NOT_READY_WORDS, why)) return notShown
  return withNotSeenWhy(pasteKeyTakenWhy(why) ? notShown : maySent, why)
}

/** A result that pasted nothing, with its hint line; for a picture not
 *  shown, why, when the door said (notSeenNote). */
export function notPasted(reason: PasteNotPastedReason, why?: string): PasteKeyResult {
  return { outcome: 'not-pasted', reason, note: reason === 'no-placeholder' ? notSeenNote(PASTE_NOTES[reason], PASTE_MAY_BE_SENT_NOTE, why) : PASTE_NOTES[reason] }
}
