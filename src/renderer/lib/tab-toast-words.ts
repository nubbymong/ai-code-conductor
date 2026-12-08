/**
 * planning #553 (2.1.3-beta.32, lane L19): the words of a tab's toast, the
 * short notice that rises out of the top-left corner of the tab's status
 * line (components/TabToast.tsx). The words, the tones and the times are the
 * approved "Notices and dialogs" mockup v1's NOTES table (canvas
 * 08b4724ed85379c60447085e, approved 2026-12-08). Every line here is a state
 * and at most three words of action (the owner's rule of planning #565): no
 * sentence, no full stop, nothing over 60 characters
 * (tests/unit/renderer/tab-toast-words.test.ts holds that).
 *
 * A note handed to the paste hint store as a sentence (main's paste answers,
 * the Snap and terminal notes) is read here by its words, so the two the
 * mockup draws take the mockup's words: "Image paste not available here" and
 * "May already be sent" with its hint. Any other is shown as it was given.
 */
import { PASTE_NOTES } from '../../shared/clipboard-paste'

/** A notice's tone: its icon's colour, and whether it waits for an answer. */
export type ToastTone = 'info' | 'ok' | 'needs' | 'error'

/** A hint's parts, in order: plain words, a code word, a key's name. */
export type ToastHintPart = string | { code: string } | { kbd: string }

/** The toast's own words. */
export const TOAST_WORDS = {
  pasteNotAvailable: 'Image paste not available here',
  mayBeSent: 'May already be sent',
  lookFor: 'Look for ',
  imageMark: '[Image #N]',
  orElse: ', else ',
  disconnected: 'Disconnected',
  reconnect: 'Reconnect',
  sendAgain: 'Send again',
  more: 'More',
  copyLine: 'Copy line',
  copied: 'Copied',
  dismiss: 'Dismiss',
  noSession: 'No open agent session',
  menuLabel: 'Notice',
  /** A prompt button's prompt that Send again got through. */
  promptSent: 'Prompt sent',
} as const

/** How long a notice stays, from the mockup's NOTES table. A notice that
 *  needs an answer (tone needs) and Disconnected have no time: they stay
 *  until they are answered or resolved. */
export const TOAST_MS = {
  /** "Image paste not available here", and every note given no time. */
  paste: 5000,
  /** "May already be sent". */
  mayBeSent: 7000,
  /** A send that went: "Review 1 sent", "Sent to 8 sessions". */
  sent: 3200,
} as const

/** The pointer leaves a notice that has a time: it goes this long after. */
export const TOAST_LEAVE_MS = 2200

/** "1 character", "3 characters". */
export const characters = (n: number): string => `${n} character${n === 1 ? '' : 's'}`
const sessionsWord = (n: number): string => `${n} session${n === 1 ? '' : 's'}`

/** A prompt sent without characters its session's prompt could not take
 *  (an emoji, say), as a state (lane L18's hand-over, planning #565). */
export const sentWithout = (n: number): string => `Sent without ${characters(n)}`

/** Every session picked got the text. */
export const sentTo = (n: number): string => `Sent to ${sessionsWord(n)}`
/** Every session picked got it typed and left in its prompt (Type it only). */
export const typedInto = (n: number): string => `Typed into ${sessionsWord(n)}`
/** Both, in one press. */
export const sentAndTyped = (sent: number, typed: number): string => `Sent to ${sent}, typed into ${typed}`

/** "Not delivered to 3 sessions": how many sessions a send to many did not
 *  reach. A count, never a number after the button's label: "Review 3 not
 *  delivered" read as review number 3 (review MAJOR, fix round 1); the
 *  mockup's "Review 1" is a canvas review's own number
 *  (canvasDecisionWords). */
export const notDeliveredTo = (n: number): string => `Not delivered to ${sessionsWord(n)}`

/** Why a session got nothing, one cause for each answer (lib/commandBroadcast
 *  missCauseOf). */
export type MissCause = 'busy' | 'ended' | 'question' | 'not-found' | 'vim-mode' | 'scrolled-back' | 'text-at-prompt' | 'too-tall' | 'not-drawn' | 'refused'

/** Each cause in a hint, after its count: "1 question on screen". In the
 *  order a hint names them. */
export const MISS_WORDS: Readonly<Record<MissCause, string>> = {
  busy: 'busy',
  question: 'question on screen',
  'not-found': 'prompt not found',
  'vim-mode': 'vim mode',
  'scrolled-back': 'scrolled back',
  'text-at-prompt': 'text at prompt',
  'too-tall': 'too tall',
  'not-drawn': 'check prompt',
  refused: 'text refused',
  ended: 'ended',
}

/** The causes an answer on the session's screen can change, so Send again
 *  can help: the agent busy, a question or a picker up, its prompt not
 *  found, vim mode, the view scrolled back, text left at the prompt. Not an
 *  ended session, a text main refused, a text too tall for the prompt, or a
 *  prompt the app could not read back (`not-drawn`: the text may still be in
 *  it, so sending again could type it twice). A single press keeps the same
 *  rule (CommandBar NOT_SENT_AGAIN). */
export const RESENDABLE_CAUSES: ReadonlySet<MissCause> = new Set<MissCause>(['busy', 'question', 'not-found', 'vim-mode', 'scrolled-back', 'text-at-prompt'])

/** A count of each cause, as one hint: "1 busy, 2 question on screen". */
export function missHint(missed: Readonly<Partial<Record<MissCause, number>>>): string {
  const parts: string[] = []
  for (const cause of Object.keys(MISS_WORDS) as MissCause[]) {
    const n = missed[cause] ?? 0
    if (n > 0) parts.push(`${n} ${MISS_WORDS[cause]}`)
  }
  return parts.join(', ')
}

/** "1 sent without 2 characters": a hint beside a send to many sessions. */
export const someSentWithout = (sessions: number, chars: number): string => `${sessions} sent without ${characters(chars)}`
/** "2 already sent": sessions that had just been sent the same text. */
export const alreadySent = (n: number): string => `${n} already sent`

/** What a notice shows, from its words. */
export interface ToastWords {
  text: string
  hint?: readonly ToastHintPart[]
}

/** The words every route's "may already be sent" note carries: this
 *  computer's (PASTE_MAY_BE_SENT_NOTE) and the session helper's, which
 *  names the session's machine instead of this clipboard
 *  (src/main/paste/helper-route.ts HELPER_MAY_BE_SENT_NOTE). */
export const MAY_BE_SENT_MARK = 'it may already be at the session\'s prompt or sent with it'

/** The image paste key a note names: Option+V on a Mac's notes, Alt+V on
 *  every other (shared/clipboard-paste.ts noteForPlatform). */
function pasteKeyIn(note: string): 'Option+V' | 'Alt+V' {
  return /\bOption\+V\b/.test(note) ? 'Option+V' : 'Alt+V'
}

/** A note given as a sentence, in the toast's words: the two the mockup
 *  draws take its words; any other is its own text. */
export function wordsOfNote(note: string): ToastWords {
  if (note.includes(MAY_BE_SENT_MARK)) {
    return {
      text: TOAST_WORDS.mayBeSent,
      hint: [TOAST_WORDS.lookFor, { code: TOAST_WORDS.imageMark }, TOAST_WORDS.orElse, { kbd: pasteKeyIn(note) }],
    }
  }
  if (note === PASTE_NOTES['not-available']) return { text: TOAST_WORDS.pasteNotAvailable }
  return { text: note }
}

/** How long a note given as a sentence stays, when its giver set no time. */
export function noteMs(note: string): number {
  return note.includes(MAY_BE_SENT_MARK) ? TOAST_MS.mayBeSent : TOAST_MS.paste
}

/** The plain text of a hint, for its title and the line Copy takes. */
export function hintText(hint: readonly ToastHintPart[] | undefined): string {
  if (!hint) return ''
  return hint.map((p) => (typeof p === 'string' ? p : 'code' in p ? p.code : p.kbd)).join('')
}

/** #86: a partner button pressed while the SSH partner shell is not at its
 *  own prompt types nothing; the toast says why by the partner's state, and
 *  what to do in a few words. */
export const PARTNER_NOT_TYPED = {
  /** Its connection failed: only a Restart opens it again. */
  failed: { text: 'Not typed: partner not connected', hint: 'Restart partner' },
  /** It skipped its setup. */
  skipped: { text: 'Not typed: partner setup skipped', hint: 'Restart partner' },
  /** It has not reported its shell prompt. */
  notAtPrompt: { text: 'Not typed: partner prompt not up', hint: 'type it there' },
  /** It did not start through the session helper; its view says why. */
  nothingStarted: { text: 'Not typed: partner not started', hint: 'see partner view' },
  /** Still connecting: sign in there if it asks, then press again. */
  connecting: { text: 'Not typed: partner connecting', hint: 'sign in, retry' },
} as const satisfies Record<string, ToastWordsPlain>

/** Words with a plain hint, as the bar's own notes give them. */
export interface ToastWordsPlain {
  text: string
  hint: string
}
