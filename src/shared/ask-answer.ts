// What a question answered in place ends as (2.1.3-beta.45, GUIDE45): main's
// reply to ask:answer (ask-conductor/answer.ts), and the words the box says for
// it (components/ask/AskBox.tsx).

/** The longest a run may take before it is ended and no answer came. */
export const ASK_RUN_MS = 60_000
/** The most of an answer the box takes. */
export const ASK_ANSWER_MAX = 6000

/** Why no answer came. */
export type AskFail =
  | 'not-signed-in'
  | 'limit-reached'
  | 'not-installed'
  /** The assistant's program is older than this app runs. */
  | 'update-needed'
  /** The program was found, or could not be checked, and cannot be run now. */
  | 'program-unavailable'
  /** A sign-in this app cannot check: a session asks the person at each launch; the box cannot. */
  | 'unverified'
  | 'no-answer'
  | 'cancelled'
  /** Another question was being answered. */
  | 'busy'
  /** No assistant is switched on. */
  | 'no-assistant'

export type AskAnswer =
  | { ok: true; answer: string }
  /** `resetsAt`: when the limit is over, on `limit-reached` alone and only where the app already holds it. */
  | { ok: false; reason: AskFail; resetsAt?: string }

/** Said in place of the two words where that time is known: the account is the one that was asked. */
export const ASK_LIMIT_OWN = 'This account\'s limit is reached.'

/** The drawn answer to a question nothing in the guide matches: no run is made. */
export const ASK_NOT_FOUND = 'I could not find that in the app\'s guide. Ask in other words, or open the Feature Guide: press the ? at the top of the sidebar.'

/** The words the box says for a reason. */
export const ASK_FAIL_WORDS: Readonly<Record<AskFail, string>> = Object.freeze({
  'not-signed-in': 'Not signed in',
  'limit-reached': 'Limit reached',
  'not-installed': 'Not installed',
  'update-needed': 'Update needed',
  'program-unavailable': 'The assistant could not be started. Check it in Settings, Accounts.',
  unverified: 'This sign-in needs your confirmation each time.',
  'no-answer': 'No answer came',
  cancelled: '',
  busy: 'No answer came',
  'no-assistant': 'No answer came',
})
