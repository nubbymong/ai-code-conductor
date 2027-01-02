// The answers of the pre-spawn account gate that are not an account.
//
// Its own file, apart from the store, for one reason: GATE_CANCELLED lives in
// the store and many views' tests replace that module with a stand-in that
// names only what they used before. A new constant read from a stand-in that
// lacks it would be undefined, and an undefined answer is the Default account.

/** 2.1.3-beta.42 (lane ASKS41, #820): the third answer of a RESUMED session's
 *  dialog, Not now. Nothing is started: the tab stays, not started, with its
 *  conversation, its saved account and its place, and it asks again when it
 *  is started (a Restart) or the app starts again. Distinct from
 *  GATE_CANCELLED (a new tab's Cancel, which closes the tab) and from an
 *  account (a profile id, or undefined for the default account). */
export const GATE_NOT_NOW = '__account-gate-not-now__' as const

/** The line the tab writes where the session would have started. */
export const NOT_NOW_LINE = 'Not started: not now. Restart the session to be asked again.'
