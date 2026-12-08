/**
 * 2.1.3-beta.32 (plan v3.2 D54; planning #540, #534, #550): an account's
 * state on a machine, in one set of words with one action, held here once and
 * read in three places: the Switch Account dialog (D46), the Accounts bar's
 * "Sign in on" list (D37) and the Machines bar's Accounts rows. Lanes L6, L7
 * and L8 read this file and do not edit it; only step L0.1 changes its words,
 * where the approved mockup's words differ (D4).
 *
 * The owner's rule for UI text (8 Dec 2026, planning #565): no explanatory
 * sentences; a state plus one to three word actions. Every word and line here
 * is at most 60 characters and has no full stop at its end
 * (tests/unit/shared/account-state-words.test.ts).
 */
import type { HostSignInState } from './host-accounts'

/**
 * The seven states of D54. Five are a machine's own reading
 * (host-accounts.ts HostSignInState). Two are a not-signed-in account whose
 * folder there blocks a sign-in from here (renderer utils/hostAccounts.ts,
 * HostLineOptions): `earlier-install`, a folder that may be this computer's
 * own from an earlier install, and `used-elsewhere`, a folder the app on
 * another computer uses.
 */
export type AccountMachineState = HostSignInState | 'earlier-install' | 'used-elsewhere'

/** Every state, in the order D54's table lists them. */
export const ACCOUNT_MACHINE_STATES: readonly AccountMachineState[] = Object.freeze([
  'signed-in-here',
  'machine-own',
  'not-signed-in',
  'someone-else',
  'earlier-install',
  'used-elsewhere',
  'not-read',
] as const)

/** The three places that draw a state: the Switch Account dialog (D46), the
 *  Accounts bar's "Sign in on" list (D37), the Machines bar's Accounts rows. */
export type AccountStatePlace = 'dialog' | 'accounts' | 'machines'

export const ACCOUNT_STATE_PLACES: readonly AccountStatePlace[] = Object.freeze(['dialog', 'accounts', 'machines'] as const)

/** What a state's one action does. `switch` is a press of the row itself (the
 *  dialog moves the tab to that account); the others are a button. */
export type AccountStateAction = 'switch' | 'sign-in' | 'sign-out' | 'adopt'

/** Each action's words. `switch` has no button: its words name the row's
 *  press, for a screen reader. */
export const ACCOUNT_ACTION_WORDS: Readonly<Record<AccountStateAction, string>> = Object.freeze({
  switch: 'Switch',
  'sign-in': 'Sign in',
  'sign-out': 'Sign out',
  adopt: 'Adopt',
})

export interface AccountStateWords {
  /** The word a row shows beside the account. Null for `not-signed-in`: its
   *  row shows no word, only its action (D54). */
  readonly word: string | null
  /** The state said on its own, where no row stands beside it: a sign-in tab
   *  that stays open (D49), a hover. Never null. */
  readonly label: string
  /** The one action in each place, or null where that place offers none. */
  readonly action: Readonly<Record<AccountStatePlace, AccountStateAction | null>>
  /** The hover's one reason line, where D54 gives one. */
  readonly reason?: string
}

/** Freezes each entry and its action record, then the table: three places
 *  read the same words, and none of them can change them for the others. */
function frozenTable<K extends string>(table: Record<K, AccountStateWords>): Readonly<Record<K, AccountStateWords>> {
  for (const w of Object.values(table) as AccountStateWords[]) {
    Object.freeze(w.action)
    Object.freeze(w)
  }
  return Object.freeze(table)
}

/**
 * D54's table. Where a place cannot show a state (the Machines bar shows only
 * the accounts signed in or in use there, by the owner's amendment of 8 Dec
 * 2026), its action is null.
 */
export const ACCOUNT_STATE_WORDS: Readonly<Record<AccountMachineState, AccountStateWords>> = frozenTable<AccountMachineState>({
  'signed-in-here': {
    word: 'Signed in',
    label: 'Signed in',
    action: { dialog: 'switch', accounts: null, machines: 'sign-out' },
  },
  'machine-own': {
    word: 'Machine\'s own',
    label: 'Machine\'s own',
    action: { dialog: 'switch', accounts: null, machines: 'sign-out' },
  },
  'not-signed-in': {
    word: null,
    label: 'Not signed in',
    action: { dialog: 'sign-in', accounts: 'sign-in', machines: null },
  },
  'someone-else': {
    word: 'Other account',
    label: 'Other account',
    action: { dialog: 'sign-in', accounts: 'sign-in', machines: 'sign-out' },
  },
  'earlier-install': {
    word: 'Earlier install',
    label: 'Earlier install',
    action: { dialog: 'adopt', accounts: 'adopt', machines: null },
  },
  'used-elsewhere': {
    word: 'Used elsewhere',
    label: 'Used elsewhere',
    action: { dialog: null, accounts: null, machines: null },
    reason: 'Used by the app on another computer',
  },
  'not-read': {
    word: 'Not read',
    label: 'Not read',
    action: { dialog: null, accounts: null, machines: null },
  },
})

/** What else a machine's reading says of an account's folder there (the
 *  renderer's HostLineOptions, by the same two names). */
export interface AccountFolderMarks {
  /** Its folder there is the app's on another computer, or may be. */
  elsewhere?: boolean
  /** That folder may be this computer's own from an earlier install. */
  earlierInstall?: boolean
}

/**
 * The D54 state of an account on a machine. A folder there blocks a sign-in
 * from here only while the account is not signed in there (the machine's own
 * sign-in as the account still starts it). No reading at all is `not-read`.
 */
export function accountMachineState(state: HostSignInState | undefined, marks: AccountFolderMarks = {}): AccountMachineState {
  if (state === undefined) return 'not-read'
  if (state === 'not-signed-in' && marks.elsewhere === true) return marks.earlierInstall === true ? 'earlier-install' : 'used-elsewhere'
  return state
}

/** The words of one state in one place: its word, and its action's words
 *  (null where that place offers none). */
export function accountStateIn(state: AccountMachineState, place: AccountStatePlace): { word: string | null; action: AccountStateAction | null; actionWords: string | null } {
  const w = ACCOUNT_STATE_WORDS[state]
  const action = w.action[place]
  return { word: w.word, action, actionWords: action === null ? null : ACCOUNT_ACTION_WORDS[action] }
}

/** D54: Adopt asks first. Its question, then its two actions. */
export function adoptQuestion(account: string): string {
  return `Adopt ${account}?`
}
export const ADOPT_QUESTION_ACTIONS: readonly string[] = Object.freeze(['Adopt', 'Cancel'])
/** The word after an Adopt that worked (section 3.8); one that did not shows
 *  its one reason line. */
export const ADOPT_DONE = 'Adopted'
