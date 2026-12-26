// The words for a picture that was not pasted (lane MACP41, the design's section 7, "Words on screen"; lane MACP43):
// one row a reason code, for a tab on this computer and for one on another machine. Each row holds the state a user
// sees, the one or two words of action beside it, and the sentence behind it for the hover; a sentence that reads
// differently in a tab on another machine has its own, and the image paste key is a part of a hint, never a system's
// name. The rows are read by code, never by matching a sentence, and no word from a machine is in them: a machine's
// answer is one of a closed list (docs/remote/helper-protocol.md section 15), and the words are the app's own.
import type { PasteNotPastedReason } from './clipboard-paste'

/** The most a copied image file may be (a format-preserving copy skips the bitmap path's clamp), for a paste into any tab. */
export const PASTE_COPIED_IMAGE_MAX_BYTES = 10 * 1024 * 1024
/** The most a picture into a tab on another machine may be (session-helper/protocol.ts). */
export const PASTE_PICTURE_MAX = 20 * 1024 * 1024
const mb = (bytes: number): number => bytes / (1024 * 1024)

/** A part of a hint: words, a code word, a key's name, or the image paste key as this computer names it. */
export type PictureHintPart = string | { code: string } | { kbd: string } | { pasteKey: true }

/** One row: its state, the action beside it, and the hover's sentence (the key written Alt+V). */
export interface PictureRow {
  readonly text: string
  readonly hint?: readonly PictureHintPart[]
  readonly note: string
  /** The sentence in a tab on another machine, where it is not `note`. */
  readonly noteThere?: string
}

const PRESS_KEY: readonly PictureHintPart[] = ['press ', { pasteKey: true }]
const NOT_AVAILABLE = 'Image paste into this session is not available yet.'

/** 2.1.3-beta.44: said after "not shown" for a tab on a Mac whose macOS asks, as something to check (the app reads neither). */
export const PICTURE_MAC_ASK_NOTE = 'If macOS asked on that Mac, accept it there. The setting is in System Settings, Privacy and Security, Paste from Other Apps.'

export const PICTURE_ROWS: Readonly<Record<PasteNotPastedReason, PictureRow>> = {
  'no-picture': { text: 'No image in clipboard', hint: ['copy an image'], note: 'No image in clipboard: copy an image or an image file, then press Alt+V.' },
  'too-large': { text: 'Image too large', hint: [`max ${mb(PASTE_COPIED_IMAGE_MAX_BYTES)} MB`], note: `Image too large to paste (max ${mb(PASTE_COPIED_IMAGE_MAX_BYTES)} MB).` },
  'too-large-to-send': { text: 'Image too large', hint: [`max ${mb(PASTE_PICTURE_MAX)} MB`], note: `Image too large to send to the session's machine (max ${mb(PASTE_PICTURE_MAX)} MB).` },
  'no-placeholder': {
    text: 'Image not shown', hint: PRESS_KEY,
    note: 'The picture is on the clipboard, but the session did not show it. Press Alt+V in the session to paste it.',
    noteThere: 'The picture was sent to the session\'s machine, but the session did not show it. Press Alt+V in the session to paste it.',
  },
  'sentence-not-sent': { text: 'Image not sent', hint: ['press ', { kbd: 'Enter' }], note: 'The picture is at the prompt and was not sent. Press Enter in the session to send it.' },
  'prompt-on-screen': { text: 'Image not sent', hint: ['question on screen'], note: 'The session is asking a question, so the picture was not sent. Answer the question in the session first; the picture may still be at its prompt.' },
  busy: {
    text: 'Not pasted: session busy', hint: PRESS_KEY,
    note: 'The session was busy, so nothing was pasted. The picture is on the clipboard: press Alt+V in the session.',
    noteThere: 'The session was busy, so nothing was pasted. Press Alt+V in the session to try again.',
  },
  'no-key': {
    text: 'Image ready', hint: ['press paste key'],
    note: 'The picture is on the clipboard. Press Claude Code\'s image paste key in the session to paste it.',
    noteThere: 'The picture was sent to the session\'s machine. Press Claude Code\'s image paste key in the session to paste it.',
  },
  'no-clipboard-tool': {
    text: 'Clipboard tool missing', hint: ['install ', { code: 'xclip' }, ' / ', { code: 'wl-clipboard' }],
    note: 'The picture is on the clipboard, but Claude Code cannot read it here: on Linux it reads the clipboard with xclip (X11) or wl-paste (Wayland), and the one this desktop needs is not installed. Install xclip (on Wayland, wl-clipboard), then press Alt+V in the session.',
  },
  'not-written': {
    text: 'Image not pasted', hint: ['try again'],
    note: 'The picture could not be put on the clipboard, so nothing was pasted.',
    noteThere: 'The picture could not be sent to the session\'s machine, so nothing was pasted.',
  },
  'not-connected': { text: 'Not pasted: not connected', hint: ['retry once back'], note: 'This tab is not connected to its machine right now, so nothing was pasted. Try again once it is back.' },
  'not-available': { text: 'Image paste not available here', note: NOT_AVAILABLE },
  /** A holder kept from before the update: the sentence is the tab's own (session.ts PICTURE_OLD_HOLDER). */
  'old-holder': { text: 'Image paste not available here', hint: ['restart tab'], note: NOT_AVAILABLE },
  'session-gone': { text: 'Not pasted: session not running', note: 'This session is not running, so nothing was pasted.' },
  /** Nobody is signed in at that machine's own screen: a Mac's clipboard is the signed-in user's. */
  'signed-out': { text: 'Nobody signed in there', hint: ['sign in there'], note: 'Image paste needs this account signed in on that machine\'s own screen.' },
  /** The machine's one turn for a picture was taken by another image for 10 s. */
  'machine-busy': { text: 'Not pasted: machine busy', hint: ['try again'], note: 'Another image is being pasted on that machine.' },
}
