// The Accounts page's words (2.1.3-beta.32, nubbymong/aicc_planning#534 and
// #540; the approved "Accounts page" mockup v1, canvas
// 583a78fb501131b78882fb78). One place for every word the cards, the bar,
// the Add account panel and the view editor draw, so the page reads as a
// dashboard, never a document (planning #565: a state and one to three
// words of action, no sentence, no full stop).
//
// What a machine is called is never a word here: every place that names one
// takes the machine's own name (utils/hostAccounts.ts machineLabel), never
// a session's or a saved config's.

/** A card's reset label, over its one big number of hours ("Resets 100 h"). */
export const CARD_RESETS = 'Resets'
/** The unit after the hours. */
export const HOURS_UNIT = 'h'
/** A card whose window has reset: "Reset 22h ago". */
export function resetAgo(ago: string): string {
  return `Reset ${ago}`
}
/** A card's sign-in label, beside its dot. */
export const CARD_SIGN_IN = 'Sign-in'
/** A card's sessions pill: "1 session", "3 sessions". */
export function sessionsWord(n: number): string {
  return `${n} ${n === 1 ? 'session' : 'sessions'}`
}

/** The bar's Active row for the primary account, which is never inactive. */
export const ALWAYS_ACTIVE = 'Always active'
/** The Usage heading's aside, for a reading from an open session. */
export function liveAgo(ago: string): string {
  return `Live · ${ago}`
}
/** The Usage heading's aside, for any other reading. */
export function lastReadingAgo(ago: string): string {
  return `Last reading ${ago}`
}
/** A list with nothing in it (Running, Links, Machines). */
export const NONE = 'None'

/** The Throwaway tick, in the bar and in the Add account panel. */
export const THROWAWAY_ACCOUNT = 'Throwaway account'
/** The throwaway's day row. */
export const DROPS_TO_FREE = 'Drops to free'
/** The day field's own name (its label for assistive technology). */
export const DROPS_TO_FREE_LABEL = 'The date it drops to the free plan'

/** The bar's Machines row (#540, D37, D54). */
export const MACHINES = 'Machines'
/** Its count, the button that opens its list: "2 signed in", or None. */
export function machinesCount(n: number): string {
  return n > 0 ? `${n} signed in` : NONE
}
/** The menu beside the count. */
export const SIGN_IN_ON_ANOTHER = 'Sign in on another machine'
/** A menu item: "Sign in on mac-studio". */
export function signInOn(machine: string): string {
  return `Sign in on ${machine}`
}
/** A menu item for an account folder an earlier install left: "Adopt on mac-studio". */
export function adoptOn(machine: string): string {
  return `Adopt on ${machine}`
}
/** A machine row whose sign-in tab is open now. */
export const SIGNING_IN = 'Signing in'
/** A machine row's button title: it opens the machine on the Machines page. */
export const OPEN_MACHINE_TITLE = 'Open this machine'
/** This computer, as a machine row names it. */
export const THIS_COMPUTER = 'This computer'
/** Sign in on a machine refused (D57: the short line; the whole reason is
 *  its hover): no saved SSH config reaches the machine. */
export function noSshConfigFor(machine: string): string {
  return `No SSH config for ${machine}`
}

/** A change that failed with no reason of its own. */
export const DID_NOT_WORK = 'Did not work'
/** The Add account panel's failure with no reason of its own. */
export const NOT_ADDED = 'Not added'
/** The view editor's failures. */
export const VIEW_NOT_SAVED = 'Not saved'
export const VIEW_NOT_DELETED = 'Not deleted'
/** The page with no account yet. */
export const NO_ACCOUNTS = 'No accounts yet'
/** Claude Code is switched off: its accounts are not shown (the sentence
 *  that says where to turn it on is the tooltip). */
export const CLAUDE_CODE_OFF = 'Claude Code off'
/** The list could not be read. */
export const NOT_LOADED = 'Accounts not loaded'
/** A name field's placeholder. */
export const NAME_PLACEHOLDER = 'Name'
