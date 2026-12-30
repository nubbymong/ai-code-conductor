// The Accounts page's words (2.1.3-beta.32;
// the approved "Accounts page" mockup v1, canvas
// 583a78fb501131b78882fb78). The words beta.32 gave the cards, the bar, the
// Add account panel and the view editor, and every sentence it cut to a few
// words, so the page reads as a dashboard, never a document
// (a state and one to three words of action, no sentence, no full stop).
// beta.31's inline literals (the Active switch's words, the credits words,
// the bar's row labels and button names) stay where they were.
//
// What a machine is called is never a word here: every place that names one
// takes the machine's own name (utils/hostAccounts.ts machineLabel), never
// a session's or a saved config's.
import { ACCOUNT_ACTION_WORDS, ACCOUNT_STATE_WORDS } from '../../../shared/account-state-words'
import type { AccountView, ProviderId, SignInMethod } from '../../../shared/providers'

/** A card's reset label, over its one big number of hours ("Resets 100 h"). */
export const CARD_RESETS = 'Resets'
/** The unit after the hours. */
export const HOURS_UNIT = 'h'
/** A card's sign-in label, beside its dot. */
export const CARD_SIGN_IN = 'Sign-in'
/** A card whose sign-in has ended: its button in place of the dot (the
 *  mockup's lower-case pill). */
export const CARD_SIGN_IN_NOW = 'sign in'
/** The roles a card names beside the account's name (the mockup: Primary,
 *  and a provider's Default); every role is in the bar's Roles row. */
export const CARD_ROLE_WORDS: readonly string[] = ['Primary', 'Default']
/** A card's accessible name: "Claude, Work, Primary: open details". It leads
 *  with the assistant (the card's harness pill is a picture, and a screen
 *  reader reads this name in place of what is inside the card). */
export function cardLabel(name: string, role: string | null, harness: string): string {
  return `${harness}, ${name}${role ? `, ${role}` : ''}: open details`
}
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
/** The bar's window rows: the head over the hours. */
export const RESETS_IN = 'Resets in'
/** A window past its reset, in place of its hours. */
export const RESET_WORD = 'reset'

/** The Throwaway tick, in the bar and in the Add account panel. */
export const THROWAWAY_ACCOUNT = 'Throwaway account'
/** The throwaway's day row. */
export const DROPS_TO_FREE = 'Drops to free'
/** The day field's own name (its label for assistive technology). */
export const DROPS_TO_FREE_LABEL = 'The date it drops to the free plan'

/** The bar's Machines row (#540, D37, D54). */
export const MACHINES = 'Machines'
/** Its count, the button that opens its list: "2 signed in"; "0 signed in"
 *  while the list holds only machines it is used on (a session there, a
 *  sign-in tab open, a folder used elsewhere); None with nothing to list.
 *  `listed`: the rows the list holds. */
export function machinesCount(n: number, listed = n): string {
  return n > 0 || listed > 0 ? `${n} signed in` : NONE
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

// Review F3 (lane L7 fix round): the answers and the in-flight states the
// page drew as sentences, each cut to a state and one to three words. The
// whole sentence, where it says more, is the line's hover.

/** Saved views are capped: "10 views at most". */
export function maxViews(n: number): string {
  return `${n} views at most`
}
/** A failed add's line, before the reason the system gave (drawn as data). */
export function notAddedBecause(reason: string): string {
  return reason ? `${NOT_ADDED}: ${reason}` : NOT_ADDED
}
/** Remove's failure with no reason of its own. */
export const NOT_REMOVED = 'Not removed'
/** The throwaway mark cannot be written by this build. */
export const NO_THROWAWAY_HERE = 'Not supported here'
/** An account with no identity yet: nothing to rename or recolour. */
export const NO_NAME_YET = 'No name yet'
export const NO_COLOUR_YET = 'No colour yet'
/** A web sign-in that ended with no reason of its own. */
export const SIGN_IN_FAILED = 'Sign-in failed'
/** A change refused while tabs use the account; each tab follows, with Go to. */
export const IN_USE_BY = 'In use by'
/** Its hover: "Work can't be made inactive while these use it". */
export function inUseTitle(name: string, verb: string): string {
  return `${name} can’t be ${verb} while these use it`
}
/** Remove's question (the browser's own confirm). */
export function removeAsk(name: string): string {
  return `Remove ${name}?`
}

/** A claude.ai sign-in opened in a session's browser pane, or in the window
 *  because no session on that account could host the pane. */
export const PANE_OPENED = 'Opened in pane'
export const PANE_OPENED_TITLE = 'The sign-in opened in the browser pane of a session on this account. A pane opened for it closes by itself once you are signed in as this account, and this line updates itself.'
export const WINDOW_OPENED = 'Opened in window'
export const WINDOW_OPENED_TITLE = 'No open session runs on this account, so the sign-in window was used instead of the browser pane.'
/** A claude.ai sign-in in flight, by the phase main reports, and its hover. */
export const WEB_OPENING = 'Opening window'
export const WEB_OPENING_TITLE = 'Opening the sign-in window'
export const WEB_WAITING = 'Signing in'
export const WEB_WAITING_TITLE = 'Finish signing in, in the sign-in window that just opened'
export const WEB_COLLECTING = 'Collecting session'
export const WEB_COLLECTING_TITLE = 'Signed in. Collecting the session'
/** A chatgpt.com sign-in in flight: its hover. */
export const WEB_SIGNING_IN_TITLE = 'Finish the sign-in in its window. It closes by itself once you are signed in.'
/** An account's own pane choice from before #439, and its hover. */
export const OPENS_IN_PANE = 'Opens in pane'
export const OPENS_IN_PANE_TITLE = 'Opens in the in-app browser pane (a choice saved before; Settings, Accounts sets it for every account)'
/** A blocked account's way back: its button, and the button's hover. */
export const KEEP_ACCOUNT = 'Still my account'
export const KEEP_ACCOUNT_TITLE = 'This is still my account'

/** The yes before signing out of, or archiving, this computer's own sign-in
 *  of a provider: its one line, and the whole reason as the line's hover. */
export const ACK_SIGN_OUT_LINE = 'Signs out other apps'
export function ackSignOutTitle(provider: string): string {
  return `This sign-in is shared with other apps on this computer, including the ${provider} CLI itself. Signing out here signs them out too.`
}
export const ACK_ARCHIVE_LINE = 'Cannot be restored'
export function ackArchiveTitle(provider: string): string {
  return `Archiving is final: this account cannot be restored, because this app no longer uses the ${provider} sign-in already on this computer. Archiving only forgets that sign-in in this app: it is shared with other apps on this computer, including the ${provider} CLI, and it stays signed in for them.`
}

// Review F7 (lane L7 fix round): the usage words the cards and the bar
// drew from their own files, here with the rest.

/** In place of a figure: why there is none, in a word or two (the reason is
 *  the hover). */
export const INACTIVE_WORD = 'Inactive'
export const FIGURE_OFF = 'Off'
export const FIGURE_SIGNED_OUT = 'Signed out'
export const FIGURE_NO_READING = 'No reading'
export const FIGURE_NO_LIMITS = 'No limits'
export const FIGURE_WAITING = 'Waiting'
export const FIGURE_UNAVAILABLE = 'Unavailable'
export const FIGURE_NO_SESSION = 'No session'
export const FIGURE_PER_TOKEN = 'Per token'
/** Their hovers. */
export const NO_LIMITS_WHY = 'No usage limits reported.'
export const OFF_WHY = 'Claude Code is off: nothing is read for this account.'
export function unavailableWhy(detail: string): string {
  return `Couldn’t load usage (${detail}).`
}
/** An inactive account's usage in the bar: it is not read. The bar's Active
 *  switch, just above, is the one control that changes it. The sentence is
 *  the hover. */
export const INACTIVE_USAGE_WORD = ACCOUNT_STATE_WORDS['not-read'].label
export const INACTIVE_USAGE_LINE = 'Inactive: not read.'
/** The rate-limited row's words before its countdown. */
export const NEXT_CHECK_LEAD = 'Next check in'
/** A duplicate's Sign-in row, and a sign-in on another account than its
 *  label's (the Sign-in row, and the line under a profile's sign-in): the
 *  note is the hover. */
export const SAME_ACCOUNT_WORD = 'Same account'
export const OTHER_ACCOUNT_WORD = 'Other account'
/** The note under a profile's sign-in on another account: its hover. */
export function otherAccountTitle(label: string | undefined, signedInAs: string | undefined): string {
  return `Labelled ${label ?? ''} but signed in as ${signedInAs ?? ''}.`
}

/** The sign-in guard (owner, 12 Dec 2026): a sign-in link opened in the
 *  normal browser, not a private window; its one short reason follows
 *  (main's private-window.ts PRIVATE_WINDOW_REASONS). */
export const NORMAL_WINDOW_WORD = 'Normal window'

// Review F3, second round (lane L7): the beta.31 rows the mockup does not
// draw that still said a sentence, each cut to a state and one to three
// words; the sentence (the store's own, where it has one) is the hover.

/** A name or colour changed both here and in the provider: the state, the
 *  two values beside it as data, and the banner's Keep / Use buttons. */
export const NAME_DIFFERS = 'Name differs'
export const COLOUR_DIFFERS = 'Colour differs'
/** The banner's hover: the whole sentence. */
export function conflictTitle(field: 'friendlyName' | 'colourKey', provider: string, here: string, there: string): string {
  return field === 'friendlyName'
    ? `An account’s name was changed both here and in ${provider}. This app has “${here}”; ${provider} has “${there}”.`
    : `An account’s colour was changed both here and in ${provider}. This app has ${here}; ${provider} has ${there}.`
}
/** The Reviews row: the account cannot run code reviews (why is the hover).
 *  The Feature Guide names the row by these words. */
export const CANNOT_REVIEW = 'Cannot run reviews'
/** This computer's own sign-in, signed out: the provider's CLI signs it in
 *  again (the command is the hover). */
export const SIGN_IN_VIA_CLI = 'Sign in via CLI'
/** This computer's own sign-in is being retired (what to do is the hover). */
export const BEING_RETIRED = 'Being retired'
/** A sign in again left the old sign-in behind (why is the hover). */
export const OLD_SIGN_IN_LEFT = 'Old sign-in left'
/** A registry account's sign-in its provider blocked, or that left its old
 *  sign-in behind: the bar's Sign-in line (the store's words, the hover). */
export const NEEDS_ATTENTION = 'Needs attention'
/** A sign-in this computer cannot check (the store's words, the hover). */
export const CANNOT_CHECK_HERE = 'Can’t check here'
/** Check sign-in's answer, by what main read: a state in a word or three
 *  (the store's sentence, "Checked just now: signed in.", is the hover). */
export function checkedWords(state: string): string {
  switch (state) {
    case 'signed-in': return 'Checked: signed in'
    case 'signed-out': return 'Checked: signed out'
    case 'expired': return 'Checked: expired'
    case 'unsupported': return CANNOT_CHECK_HERE
    case 'error': return 'Check failed'
    default: return 'No clear answer'
  }
}
/** The page's line while the background check is rate limited: its lead
 *  before the countdown, and its hover. */
export const RATE_LIMITED_PAGE_LEAD = 'Rate limited · retries in'
export const RATE_LIMITED_PAGE_TITLE = 'Background check rate limited'

// 2.1.3-beta.33 (the approved "Switch Account
// menu and dialog" mockup v3, canvas 3cf08e6dd503d4b516a60166): the words of
// the session menu's Switch account list, the dialog behind "Other
// accounts..." and the question before a switch carries a conversation.
// Each account reads as the cards do: its name, its share used of the window
// it is judged by (#564) and the hours to that window's reset (CARD_RESETS'
// rule: one number, rounded up). No state words, no sentence: a hover holds
// the one reason line where a row offers nothing.

/** The menu item that opens the list, and the list's name. */
export const SWITCH_ACCOUNT = 'Switch account'
/** 2.1.3-beta.44: the question before a switch ends running work, and the
 *  card's menu while a switch waits for that work to end. */
export const WORK_RUNNING = 'Work is still running'
/** That question's title where the assistant's open question is the only sign. */
export const QUESTION_OPEN = 'A question is open'
export const WAIT_FOR_IT = 'Wait for it'
/** The chip of the one panel for what a session keeps running behind. */
export const backgroundTasksChip = (n: number): string => `${n} background ${n === 1 ? 'task' : 'tasks'}`
export const SWITCH_NOW = 'Switch now'
export const SWITCH_WAITING = 'Switch waiting'
/** 2.1.3-beta.44 (the approved drawing "Switch account" v4): what the list's
 *  two columns of figures are, and its chevrons' names. */
export const COL_USED_WEEK = 'Used this week'
export const COL_RESETS_IN = 'Resets in'
export const SHOW_ACCOUNTS_ABOVE = 'Show the accounts above'
export const SHOW_ACCOUNTS_BELOW = 'Show the accounts below'
/** A row read out: its figures and, for the tab's own account, that it is. */
export const usedWeekSpoken = (percent: number): string => `${percent}% used this week`
export const resetsInSpoken = (hours: number): string => `resets in ${hours} hours`
export const THIS_SESSION_SPOKEN = 'this session'
/** The two groups, the accounts not in use first. */
export const NOT_IN_USE = 'Not in use'
export const IN_USE = 'In use'
/** A row's action where the account is not signed in on the tab's machine,
 *  and its state while the sign-in tab runs (SIGNING_IN). D54's one table
 *  holds the word. */
export const SIGN_IN = ACCOUNT_ACTION_WORDS['sign-in']
/** In place of a share or of the hours, where there is none. */
export const NO_FIGURE = '-'
/** The pill's figure: "20%", "~20%" for an estimate. */
export function sharePill(used: number, approx: boolean): string {
  return `${approx ? '~' : ''}${used}%`
}
/** The pill's hover: "Weekly 20% used". */
export function shareTitle(label: string, used: number, approx: boolean): string {
  return `${label} ${approx ? '~' : ''}${used}% used`
}

// F2 (owner, 12 Dec 2026): a window past its reset with no newer reading is
// not known, never 0%. Its state, in these words and nowhere else, with the
// age of its last reading; the one action it offers, Refresh, reads that one
// account now.

/** The state, in place of a figure (the card, the bar, the Switch hover). */
export const NO_READING_SINCE_RESET = 'No reading since reset'
/** The hover of the state: the words, then the age of the last reading
 *  ("No reading since reset · 4 days ago"); the words alone with no age. */
export function noReadingSinceResetTitle(ago: string): string {
  return ago ? `${NO_READING_SINCE_RESET} · ${ago}` : NO_READING_SINCE_RESET
}
/** A window past its reset in a list of windows (the card pie's hover):
 *  "Weekly: No reading since reset", the state's own words. */
export function pastWindowTitle(label: string): string {
  return `${label}: ${NO_READING_SINCE_RESET}`
}
/** The state's one action: read that one account now. */
export const REFRESH = 'Refresh'
/** Refresh's answer when the account's stored sign-in has lapsed: nothing
 *  was read, and Sign in is offered in its place. */
export const SIGN_IN_LAPSED = 'Sign-in lapsed'
/** Refresh's answer when a read of the account went out under a minute ago. */
export const REFRESH_TOO_SOON = 'Tried just now'
/** Refresh's answer while a rate limit pauses the account's host. */
export const REFRESH_PAUSED = 'Reads paused'
/** A row with no action: why, as its hover (D54's words, from its one table). */
export const NOT_READ = ACCOUNT_STATE_WORDS['not-read'].label
/** A row whose folder on the tab's machine carries another install's mark
 *  (it may be this computer's own from an earlier install, which the app
 *  cannot tell), so there is no sign-in from here: a line that is true
 *  either way. The owner's rule of 2026-12-09: no earlier-install or
 *  migration word is drawn here (adoption is part of the first install).
 *  A folder known to be the app's on another computer keeps D54's own line. */
export const USED_BY_ANOTHER_INSTALL = 'Used by another install'
/** The question before a switch of a tab on a conversation (D48): its
 *  title, "Switch to Work?", with the account drawn with its dot, and its
 *  three actions. */
export const SWITCH_TO = 'Switch to'
export const CARRY_CONVERSATION = 'Carry conversation'
export const NEW_CONVERSATION = 'New conversation'
export const CANCEL = 'Cancel'

// 2.1.3-beta.33 lane V2 (the approved "Accounts page" mockup v2, canvas
// ba7f756cc922d4c5915f4098): the words of a card's week and of its 5h mark.

/** The unit after a card's big number ("53%"): v2 drops " used". */
export const USED_PERCENT = '%'
/** The unit after a card's big number when its figure is the account's
 *  credits count ("1,250 credits"; CXF38 part 2, 2.1.3-beta.38). */
export const CREDITS_WORD = 'credits'
/** The 5h window's mark after the week's figure, while it blocks. */
export const FIVE_HOUR_MARK = '5h'

// 2.1.3-beta.44: the setup token's row, its two windows and the machines' ticks.
export const SETUP_TOKEN = 'Setup token'
export const SETUP_TOKEN_WHY = 'Signs in other machines from here'
export const SETUP_TOKEN_MAKE_TITLE = 'One approval in your browser signs in Claude Code on other machines as this account, for a year.'
export const approveInBrowser = (email: string | null): string => (email ? `Approve in your browser as ${email}` : 'Approve in your browser')
export const SETUP_TOKEN_NO_KEY_STORE = 'No key store on this computer'
export const validUntil = (date: string): string => `Valid until ${date}`
/** What the row says of a token no start takes. */
export const tokenLapsed = (stands: 'ended' | 'other-account' | 'unreadable', date: string): string =>
  stands === 'ended' ? `Ended on ${date}` : stands === 'other-account' ? 'Made for another account' : 'Could not be read on this computer'
export const SETUP_TOKEN_KEPT_TITLE = 'Kept in this computer\'s own key store'
export const SETUP_TOKEN_KEPT = 'Kept encrypted on this computer, never saved on a machine.'
export const SETUP_TOKEN_UNCHECKED = 'Not checked'
/** Why nothing was made or kept; a cancel says nothing. */
export const SETUP_TOKEN_REFUSALS: Readonly<Record<string, string>> = {
  'no-key-store': SETUP_TOKEN_NO_KEY_STORE, busy: 'Another one is being made', 'not-saved': 'Not saved', refused: 'Refused',
  'no-token': 'No token came', broken: 'The token could not be read', 'other-account': 'Other account', timeout: 'Timed out',
}
export const TICK_HINT = 'Tick the machines the token signs in'
export const TICK_HOVER = 'Remote Control and the claude.ai connectors do not work in a session that uses the token.'
export const USES_THE_TOKEN = 'Uses the token'
export const IN_THE_MACS_KEYCHAIN = 'In the Mac\'s keychain'
export const useTheTokenOn = (machine: string): string => `Use the setup token on ${machine}`
export const setupTokenFor = (name: string): string => `Setup token for ${name}`
export const SHOWN_ONLY_NOW = 'Shown only now. Machines you tick get it, so copy it for elsewhere.'
export const DELETE_TOKEN_ASK = 'Delete the setup token?'
export const noLongerSignsIn = (machines: readonly string[]): string =>
  machines.length === 0 ? 'No machine uses it.'
    : machines.length <= 2 ? `It no longer signs in ${machines.join(' and ')}.`
      : `It no longer signs in the ${machines.length} ticked machines.`

// ---------------------------------------------------------------------------
// Signing in an account of a provider with its own sign-in (Codex): the words
// of the right panel and of the window (the approved "Codex sign-in" drawing).
// The page's rule holds here too: a line says a state and one to four words of
// action, no sentence. Allowed beside it: the one question, the failure
// sentences the app's own answers carry, the two no-method sentences and the
// late word of a wait.
// ---------------------------------------------------------------------------

/** What a browser sign-in is signed in with, where it has a name of its own. */
const BROWSER_ACCOUNT_NAMES: Partial<Record<ProviderId, string>> = { codex: 'ChatGPT' }

export interface SignInWayWords { title: string; sub: string }

/** A way as the list names it. */
export function signInWayWords(providerId: ProviderId, method: SignInMethod): SignInWayWords {
  switch (method) {
    case 'browser': return { title: BROWSER_ACCOUNT_NAMES[providerId] ?? 'Your browser', sub: 'Opens your browser' }
    case 'device': return { title: 'Device code', sub: 'For another device' }
    case 'apiKey': return { title: 'API key', sub: 'Never stored here' }
  }
}

/** A way as a button that does it names it (setup's rows). */
export function signInWayTitle(providerId: ProviderId, method: SignInMethod): string {
  switch (method) {
    case 'browser': return `Sign in with ${BROWSER_ACCOUNT_NAMES[providerId] ?? 'your browser'}`
    case 'device': return 'Use a device code'
    case 'apiKey': return 'Use an API key'
  }
}

export const SIGN_IN_ADD_TITLE = 'Add account'
export const SIGN_IN_AGAIN_TITLE = 'Sign in again'
export const SIGN_IN_WITH = 'Sign in with'
export const EXPERIMENTAL_WAY = 'Experimental'
export const USED_BEFORE = 'Used before'
export const noWayHere = (provider: string): string => `No sign-in method is available for ${provider} here.`
export const NO_WAY_FOR_ACCOUNT = 'No sign-in method for this account is available here.'
export const CONTINUE_WORD = 'Continue'
export const CHOOSE_ACCOUNT_FIRST = 'Choose an account first'
export const SHOW_WORD = 'Show'
export const isSigningIn = (name: string): string => `${name} is signing in`
export const isStopping = (name: string): string => `${name} is stopping`
export const isWaitingForKey = (name: string): string => `${name} is waiting for key`

export const API_KEY_LABEL = 'API key'
export const KEY_PLACEHOLDER = 'Paste the key'
export const keyGoesOnlyTo = (provider: string): string => `Goes to ${provider} only`
export const ENTER_KEY_AGAIN = 'Enter the key again.'
/** A refusal of the key, then the one thing to do, not said twice. */
export function keyRefused(sentence: string, keyGone: boolean): string {
  return keyGone && !sentence.endsWith(ENTER_KEY_AGAIN) && !sentence.endsWith('enter it again.') ? `${sentence} ${ENTER_KEY_AGAIN}` : sentence
}

export const startingProvider = (provider: string): string => `Starting ${provider}`
export const FINISH_IN_BROWSER = 'Finish in your browser'
export const ENTER_IT_AT = 'Enter it at'
export const GETTING_CODE = 'Getting a code'
export const COPY_WORD = 'Copy'
export const CODE_LASTS = 'Lasts 15 minutes'
export const OPEN_PAGE_AGAIN = 'Open the page again'
export const OPEN_PAGE_HERE = 'Open the page here'
export const opensPrivately = (host: string): string => (host ? `Opens ${host} in a private window` : 'Opens in a private window')
/** Once the browser took it to a normal window: only where it goes. */
export const opensAt = (host: string): string => `Opens ${host}`
export const OPENED_NORMAL = 'Opened a normal window'
export const DETAILS_WORD = 'Details'
export const COPY_ADDRESS = 'Copy address'
export const CHECKING_KEY = 'Checking the key'
export const ADDING_ACCOUNT = 'Adding the account'
export const STILL_WAITING = 'Still waiting for you'
export const STOPPING_WORD = 'Stopping'
export const SIGNED_IN_WORD = 'Signed in'
export const MOVING_CONVERSATIONS = 'Bringing your conversations over'
export const filesLeftBehind = (n: number): string => `${n} ${n === 1 ? 'file' : 'files'} left behind`
export const CLOSE_WORD = 'Close'
export const TRY_AGAIN = 'Try again'
export const SIGN_IN_ANOTHER_WAY = 'Sign in another way'
export const SIGN_IN_DID_NOT_FINISH = 'Sign-in did not finish'
export const STILL_NOT_SIGNED_IN = 'Still not signed in'

export const WHICH_ACCOUNT = 'Which account are you signing in to?'
export const THE_SAME_ACCOUNT = 'The same account'
export const THE_SAME_ACCOUNT_SUB = 'Keeps name and conversations'
export const A_DIFFERENT_ACCOUNT = 'A different account'
export const A_DIFFERENT_ACCOUNT_SUB = 'Adds a new account'
export const staysAsItIs = (name: string): string => `${name} stays as it is.`
/** The hover of The same account, by what main can tell of who signs in. */
export function sameAccountHint(account: Pick<AccountView, 'authMethod' | 'lastKnownAuthState' | 'personOnRecord'>): string {
  if (account.authMethod === 'apiKey') return 'Another key is taken as this account.'
  const signedIn = account.lastKnownAuthState === 'signed-in'
  if (!account.personOnRecord) {
    return signedIn
      ? 'The app first reads who it is signed in as. If it can, another account is added as a new one; if not, whoever signs in is taken as this account. One already listed here is refused.'
      : 'Nobody is on record for it yet: whoever signs in is taken as this account, unless already listed here.'
  }
  return signedIn
    ? 'If you sign in to another account, it is added as a new one. One already listed here is refused.'
    : 'If you sign in to another account, this one is held until you confirm it. One already listed here cannot be confirmed.'
}
export const ANOTHER_ACCOUNT = 'This is another account'
export const ADD_ACCOUNT_GO = 'Add account'
export const DISCARD_WORD = 'Discard'
export const NAME_LABEL = 'Name'
export const COLOUR_LABEL = 'Colour'

// The card of an account being added (2.2.0): its state at the end of the
// second row; "Finish" and "sign in" are its button.
export const CARD_SIGNING_IN = 'Signing in'
export const CARD_WAITING_KEY = 'Waiting for key'
export const CARD_FINISH = 'Finish'
/** A pending card's name to a reader. */
export const pendingCardLabel = (name: string, harness: string, state: string): string => `${harness}, ${name}: ${state}`
/** The page's line when a new account was added without its throwaway mark. */
export const THROWAWAY_NOT_MARKED = 'Throwaway mark not saved'
