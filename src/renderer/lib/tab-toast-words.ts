/**
 * 2.1.3-beta.32, lane L19: the words of a tab's toast, the
 * short notice that rises out of the top-left corner of the tab's status
 * line (components/TabToast.tsx). The words, the tones and the times are the
 * approved "Notices and dialogs" mockup v1's NOTES table (canvas
 * 08b4724ed85379c60447085e, approved 2026-12-08). Every line here is a state
 * and at most three words of action (the owner's rule): no
 * sentence, no full stop, nothing over 60 characters
 * (tests/unit/renderer/tab-toast-words.test.ts holds that).
 *
 * A note handed to the paste hint store as a sentence (main's paste answers,
 * the Snap and terminal notes) is read here by its words (NOTE_RULES): a
 * state and at most three words, the sentence itself only on the toast's
 * title. The two the mockup draws take the mockup's words: "Image paste not
 * available here" and "May already be sent" with its hint. A sentence no
 * rule knows is shown as it was given (tab-toast-words.test.ts lists every
 * sentence the app gives, so a new one is caught there).
 */
import { PASTE_NOTES } from '../../shared/clipboard-paste'
import { LEFT_OUT_LEAD } from '../../shared/extra-args-marks'
import { decisionNoticeFailed, decisionNoticeSendable, decisionNoticeText, type CanvasDecisionNotice } from '../../shared/canvas-decision-notice'
import { markerRefOf } from '../../shared/canvas-marker-line'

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
  /** 2.1.3-beta.42 (REACH41 PR 3): a kept tab whose session is over on its machine, or whose launch was never made (the approved "Machine setup and Left running" words). */
  ended: 'Ended',
  launchNotMade: 'Launch not made',
  /** 2.1.3-beta.42 (REACH41 PR 4): a kept tab's start launched its program on the tab's conversation (its session was over): a state, and it goes by itself. */
  conversationResumed: 'Conversation resumed',
  sendAgain: 'Send again',
  more: 'More',
  copyLine: 'Copy line',
  copied: 'Copied',
  noSession: 'No open agent session',
  menuLabel: 'Notice',
  /** A text main did not send, of a prompt button or a start's opening text. */
  textRefused: 'Not sent: text refused',
  /** A prompt button's prompt that Send again got through. */
  promptSent: 'Prompt sent',
  /** The needs-you mark on a tab (TabBar TabNeedsYouMark): its label. */
  needsYou: 'Needs you',
  /** 2.1.3-beta.35 (CXSB): the session's program sets up its sandbox (its
   *  administrator setup, minutes long, with no prompt to type into), and
   *  its one action, which ends the session's run. */
  sandboxSetup: 'Sandbox setup',
  stop: 'Stop',
  /** Its setup failed, or it asks how to set the sandbox up: a Restart
   *  starts it again on a sandbox that needs no setup. */
  sandboxSetupFailed: 'Sandbox setup failed',
  sandboxSetupAsked: 'Sandbox setup asked',
  /** Its sandbox refused to run its commands (MXC, not available on this
   *  computer after all): a Restart starts it on the next sandbox. */
  sandboxUnavailable: 'Sandbox unavailable',
  restart: 'Restart',
  /** 2.1.3-beta.42 (MACU42 pull request 1, #788): a link clicked in a terminal
   *  that did not open, for any reason (main's refusal, a scheme that is neither
   *  http nor https, a marked link whose text shows another address). */
  linkNotOpened: 'Not opened',
  /** The same, for an address of this computer (localhost, 127.0.0.1) printed in
   *  a session on another machine: it is that machine's, so it opens nothing. */
  linkOtherMachine: 'On the other machine',
  /** 2.1.3-beta.42 (#854, ADR-069): a program in a tab on another machine sent
   *  text for the clipboard that the app did not take. Once in a tab; its hover
   *  is COPY_NOT_TAKEN_WHY. */
  copyNotTaken: 'Copy not taken',
  /** #848: the earlier lines of a terminal are being read, and they could not be. */
  loading: 'Loading',
  earlierNotRead: 'Earlier lines not read',
} as const

/** The hover of "Copy not taken": when a program's copy is taken. */
export const COPY_NOT_TAKEN_WHY = 'A program in this tab sent text for the clipboard and the app did not take it. It takes text only, at most 100,000 bytes, from the tab in front, just after a click, right click or copy key of yours that the program gets.'

/** How long a sandbox setup has run, as its toast's hint: "0 min", "36 min". */
export const minutesSince = (since: number, now: number): string => `${Math.max(0, Math.floor((now - since) / 60_000))} min`

/** 2.1.3-beta.33 (lane V1; the approved "Notices and dialogs" mockup v1, its
 *  re-attaching and Restart): a tab's link while it is not live
 *  (stores/tabLinkStore.ts). Nothing is drawn as these words but the
 *  status line's Restart: the lamps are rings and the card's pill the grey
 *  dots, and these are what a reader hears of them, and their hover. */
export const LINK_WORDS = {
  /** A kept tab attaching to its session again. */
  attaching: 're-attaching',
  /** The tab's CLI restarting (its Restart, or the app's own). */
  restarting: 'restarting',
  /** Its link is off (its helper update failed): the mockup's mark for it. */
  off: 'disconnected',
  /** The status line's Restart, and the same button while it restarts. */
  restart: 'Restart',
  restartingButton: 'Restarting',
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

/** Lane L19 recheck MINOR 2: how long a start's note stays once it is seen
 *  (pasteHintStore untilSeen): as long as the table's longest info note,
 *  "May already be sent", whose hint also has to be read. */
export const LAUNCH_NOTE_MS = TOAST_MS.mayBeSent

/** "1 character", "3 characters". */
export const characters = (n: number): string => `${n} character${n === 1 ? '' : 's'}`
export const sessionsWord = (n: number): string => `${n} session${n === 1 ? '' : 's'}`

/** 2.1.3-beta.42 (#853): a text that waits for a session's turn to end,
 *  by the name of its assistant; and the same for more than one session. */
export const waitingFor = (name: string): string => `Waiting for ${name}`
export const waitingForMany = (n: number, name: string): string => `${n} waiting for ${name}`

/** A prompt sent without characters its session's prompt could not take
 *  (an emoji, say), as a state (lane L18's hand-over). */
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
export type MissCause = 'busy' | 'working' | 'ended' | 'question' | 'not-found' | 'starting' | 'vim-mode' | 'scrolled-back' | 'text-at-prompt' | 'too-tall' | 'not-drawn' | 'refused' | 'maybe-sent'

/** Each cause in a hint, after its count: "1 question on screen". In the
 *  order a hint names them. */
export const MISS_WORDS: Readonly<Record<MissCause, string>> = {
  busy: 'busy',
  working: 'working',
  question: 'question on screen',
  'not-found': 'prompt not found',
  starting: 'starting',
  'vim-mode': 'vim mode',
  'scrolled-back': 'scrolled back',
  'text-at-prompt': 'text at prompt',
  'too-tall': 'too tall',
  'not-drawn': 'check prompt',
  refused: 'text refused',
  ended: 'ended',
  /** #853: written before the answer: never offered again. */
  'maybe-sent': 'may be sent',
}

/** The causes an answer on the session's screen can change, so Send again
 *  can help: the agent busy, a question or a picker up, its prompt not
 *  found, vim mode, the view scrolled back, text left at the prompt. Not an
 *  ended session, a text main refused, a text too tall for the prompt, or a
 *  prompt the app could not read back (`not-drawn`: the text may still be in
 *  it, so sending again could type it twice). A single press keeps the same
 *  rule (CommandBar NOT_SENT_AGAIN). */
export const RESENDABLE_CAUSES: ReadonlySet<MissCause> = new Set<MissCause>(['busy', 'working', 'question', 'not-found', 'starting', 'vim-mode', 'scrolled-back', 'text-at-prompt'])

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
  /** The toast's title (the pointer's tooltip), when it is not the words
   *  themselves: the sentence a note was given as. */
  title?: string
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

/** The words a sentence's "Image paste is not available in this tab: <why>."
 *  begins with (src/main/remote-helper/session.ts pasteNotAvailable). */
const NOT_AVAILABLE_IN_TAB = 'Image paste is not available in this tab'

/** "press Alt+V": the key a note names, as a key. */
const pressKey = (note: string): ToastHintPart[] => ['press ', { kbd: pasteKeyIn(note) }]

/**
 * Review MAJOR (fix round 1): every sentence the paste hint store is handed
 * (main's paste answers, this computer's and the session helper's; Snap's;
 * the terminal's) as a state and at most three words. The first rule that
 * matches gives the words; the sentence goes on the title. Matched by the
 * sentence's start or its own words, so a why the paste module adds after
 * it (shared/clipboard-paste.ts withNotSeenWhy) and a Mac's Option+V keep
 * their words.
 */
const NOTE_RULES: ReadonlyArray<{ test: (note: string) => boolean; words: (note: string) => Omit<ToastWords, 'title'> }> = [
  // "May already be sent" first: its sentence also says the picture is not
  // at the prompt, which the rules after it read.
  { test: (n) => n.includes(MAY_BE_SENT_MARK), words: (n) => ({ text: TOAST_WORDS.mayBeSent, hint: [TOAST_WORDS.lookFor, { code: TOAST_WORDS.imageMark }, TOAST_WORDS.orElse, { kbd: pasteKeyIn(n) }] }) },
  { test: (n) => n === PASTE_NOTES['not-available'], words: () => ({ text: TOAST_WORDS.pasteNotAvailable }) },
  {
    test: (n) => n.startsWith(NOT_AVAILABLE_IN_TAB),
    words: (n) => ({
      text: TOAST_WORDS.pasteNotAvailable,
      ...(/Press Check on the Machines page/.test(n) ? { hint: ['update helper'] } : /start this tab again/.test(n) ? { hint: ['restart tab'] } : {}),
    }),
  },
  { test: (n) => n.startsWith('No image in clipboard'), words: () => ({ text: 'No image in clipboard', hint: ['copy an image'] }) },
  { test: (n) => n.startsWith('Image too large'), words: (n) => { const max = /\(max (\d+) MB\)/.exec(n); return { text: 'Image too large', ...(max ? { hint: [`max ${max[1]} MB`] } : {}) } } },
  { test: (n) => /did not show it/.test(n), words: (n) => ({ text: 'Image not shown', hint: pressKey(n) }) },
  { test: (n) => n.startsWith('The picture is at the prompt and was not sent'), words: () => ({ text: 'Image not sent', hint: ['press ', { kbd: 'Enter' }] }) },
  { test: (n) => n.startsWith('The session is asking a question'), words: () => ({ text: 'Image not sent', hint: ['question on screen'] }) },
  { test: (n) => n.startsWith('The session was busy, so nothing was pasted'), words: (n) => ({ text: 'Not pasted: session busy', hint: pressKey(n) }) },
  { test: (n) => /image paste key in the session/.test(n), words: () => ({ text: 'Image ready', hint: ['press paste key'] }) },
  { test: (n) => /reads the clipboard with xclip/.test(n), words: () => ({ text: 'Clipboard tool missing', hint: ['install ', { code: 'xclip' }, ' / ', { code: 'wl-clipboard' }] }) },
  { test: (n) => n.startsWith('This tab is not connected to its machine'), words: () => ({ text: 'Not pasted: not connected', hint: ['retry once back'] }) },
  { test: (n) => /^The picture could not be/.test(n), words: () => ({ text: 'Image not pasted', hint: ['try again'] }) },
  { test: (n) => n.startsWith('This session is not running'), words: () => ({ text: 'Not pasted: session not running' }) },
  { test: (n) => n.startsWith('This terminal is not running'), words: () => ({ text: 'Terminal not running' }) },
  { test: (n) => n.startsWith('Snap could not capture: there is no desktop'), words: () => ({ text: 'Snap: no desktop' }) },
  { test: (n) => n.startsWith('Nothing to paste') && n !== 'Nothing to paste', words: () => ({ text: 'Nothing to paste', hint: ['no text copied'] }) },
  // Lane L19 recheck MINOR 2: a start's notes, once a bar of sentences above
  // the terminal (TerminalView): a Switch account whose conversation did not
  // come along whole (utils/launchNote.ts carryNote), saved arguments a start
  // left out (shared/extra-args-marks.ts LEFT_OUT_LEAD) and Plan mode not on
  // (its composer's planModeNote). 2.1.3-beta.38 (the remote cutover,
  // ADR-046): a route's note is read by its reason key (lib/routeStateToast.ts),
  // not by its sentence. A terminal the session helper
  // lost and the app started again says nothing when it worked (lane L15), so
  // no rule reads those sentences; one lost again is the Disconnected toast.
  {
    test: (n) => n.startsWith('Switched to '),
    words: (n) => ({
      text: LAUNCH_WORDS.notCarried,
      hint: [/went on differently there/.test(n) ? 'account copy resumed' : /carries on from the copy/.test(n) ? 'older copy resumed' : 'new conversation'],
    }),
  },
  { test: (n) => n.startsWith(LEFT_OUT_LEAD), words: () => ({ text: LAUNCH_WORDS.argsLeftOut, hint: ['edit the config'] }) },
  { test: (n) => n.startsWith('Plan mode is not on:'), words: () => ({ text: LAUNCH_WORDS.planModeOff, hint: ['read-only, type ', { code: '/plan' }] }) },
]

/** The states of a start's notes (NOTE_RULES). */
export const LAUNCH_WORDS = {
  notCarried: 'Conversation not carried',
  argsLeftOut: 'CLI arguments left out',
  planModeOff: 'Plan mode not on',
} as const

/** A note given as a sentence, in the toast's words, with the sentence as
 *  its title (NOTE_RULES); a note no rule reads is its own text. */
export function wordsOfNote(note: string): ToastWords {
  for (const rule of NOTE_RULES) {
    if (rule.test(note)) {
      const words = rule.words(note)
      return words.text === note ? words : { ...words, title: note }
    }
  }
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
  /** Command buttons v1 (ADR-040, PR 2): a partner on this computer (a
   *  tab's on this computer, or this computer's of a session on another
   *  machine) that had not started by the press's cap; it has no connection
   *  to wait for, and is most likely up by now. */
  notUp: { text: 'Not typed: partner not up', hint: 'press again' },
} as const satisfies Record<string, ToastWordsPlain>

/** The notice of a partner button that typed nothing: its words, and, on a
 *  tab whose session runs on another machine (two partners: Command buttons
 *  v1, ADR-040, PR 2), the partner it was for as the toast's where chip: the
 *  machine by its given name, or This computer. A tab on this computer has
 *  one partner and no chip. */
export function partnerNotTyped(words: ToastWordsPlain, where?: string): { text: string; hint: readonly ToastHintPart[]; where?: string } {
  const at = where?.trim()
  return at ? { text: words.text, hint: [words.hint], where: at } : { text: words.text, hint: [words.hint] }
}

/** Words with a plain hint, as the bar's own notes give them. */
export interface ToastWordsPlain {
  text: string
  hint: string
}

/**
 * Review MAJOR (fix round 1): a canvas decision that did not reach the
 * session's agent is the tab's toast, as the approved mockup's NOTES table
 * draws it ("Review 1 not delivered", "agent busy", Send again, More).
 * Each reason the app's record keeps (shared/canvas-decision-notice.ts), in
 * at most three words. The full sentence (decisionNoticeText) is the title.
 */
export const DECISION_HINTS: Readonly<Record<string, string>> = {
  // Did not get through (DECISION_FAILURE_REASONS).
  'busy-timeout': 'agent busy',
  'prompt-on-screen': 'question on screen',
  'too-tall': 'too tall',
  'not-drawn': 'check prompt',
  'refused-text': 'text refused',
  'no-turn-events': 'prompt not free',
  'busy-turn-end': 'input box busy',
  'question-turn-end': 'question on screen',
  'queue-full': 'too many waiting',
  'session-gone': 'session ended',
  'app-restarted': 'app restarted',
  // On its way (DECISION_WAITING_REASONS): never raised as a toast, but
  // named here so a reason moved between the two lists keeps its words.
  'gateway-off': 'at idle prompt',
  'gateway-no-reply': 'at idle prompt',
  'no-gateway-hooks': 'at idle prompt',
  'restart-once': 'at idle prompt',
  'holder-no-inbox': 'at idle prompt',
  'holder-put-failed': 'at idle prompt',
  composer: 'when session free',
  'holder-unconfirmed': 'helper not answered',
}

/** "Review 1" for the line `Review R1 · 2 notes · canvas <id>`, "Approval
 *  v3" for `Approved v3 · canvas <id>`, "Decision" for any other. */
export function decisionName(line: string): string {
  const ref = markerRefOf(line)
  if (ref?.reviewId) return `Review ${ref.reviewId.slice(1)}`
  if (ref?.versionId) return `Approval ${ref.versionId}`
  return 'Decision'
}

/** "Review 1 sent": a Send again of it that main took. */
export const decisionSent = (line: string): string => `${decisionName(line)} sent`
/** Send again of a decision that main did not take; Dismiss it refused. */
export const DECISION_WORDS = {
  notSentAgain: 'Not sent again',
  notSentAgainHint: 'copy it',
  notDismissed: 'Not dismissed',
  notDismissedHint: 'on its way',
} as const

/** A decision as the toast draws it, or null for one on its way: that needs
 *  nothing of the user (the tab's mark says it waits, and the canvas says
 *  why), and a toast with no time would sit over the terminal for a whole
 *  turn. */
export function decisionToastWords(n: CanvasDecisionNotice): (ToastWords & { title: string; sendable: boolean }) | null {
  if (!decisionNoticeFailed(n)) return null
  const why = n.reason !== undefined && Object.prototype.hasOwnProperty.call(DECISION_HINTS, n.reason) ? DECISION_HINTS[n.reason] : n.ended ? DECISION_HINTS['session-gone'] : undefined
  return {
    text: `${decisionName(n.line)} not delivered`,
    ...(why ? { hint: [why] } : {}),
    title: decisionNoticeText(n),
    sendable: decisionNoticeSendable(n),
  }
}
