/**
 * What a person is told when a page of the built-in browser stays closed
 * (src/main/browser-store/door.ts), and whose page a window asks about. The
 * row words stand alone in the Accounts page's rows; where a page would be, the
 * words say what can be done about it. No default export.
 */
export const KEY_STORE_CLOSED = "This computer's key store did not answer, so the page stays closed."
export const SIGN_IN_KEPT = 'Your sign-in is kept.'
export const RESTART_TO_TRY = 'Restart the app to try again.'
export const OTHER_KEY_STORE = 'This page was saved with another key store of this computer, so it stays closed.'
export const START_AGAIN_EMPTIES = 'Start again empties it, and you sign in again.'
export const START_AGAIN_OPENS = 'No sign-in is kept on it, so Start again opens it.'

/**
 * How the door stands for a page: open; refused, for the run (on Linux also a
 * store of a key store that gave this run no key); waiting, the question still
 * standing; or other-kind, its store last used under another kind of key store
 * than this run's (Linux). nothing-kept: an account's page kept closed for its
 * key store with no sign-in on record, so emptying it loses nothing (Linux).
 */
export type KeyStoreState = 'open' | 'refused' | 'waiting' | 'other-kind' | 'nothing-kept'

/** Whose page is asked about: a tab's own browser, or an account's page. */
export type KeptPage = { sessionId: string } | { profileId: string } | { accountId: string }

/** The partition of a tab's own browser. */
export const webviewPartition = (sessionId: string): string => `persist:webview-${sessionId}`

/** The words in the page's place, by how the door stands. */
export const CLOSED_PAGE_WORDS = {
  refused: `${KEY_STORE_CLOSED} ${SIGN_IN_KEPT} ${RESTART_TO_TRY}`,
  waiting: `${KEY_STORE_CLOSED} ${SIGN_IN_KEPT}`,
  'other-kind': `${OTHER_KEY_STORE} ${START_AGAIN_EMPTIES}`,
  'nothing-kept': `${KEY_STORE_CLOSED} ${START_AGAIN_OPENS}`,
} as const

/** The one sentence for a row, or for a call that answers with an error. */
export const closedSentence = (stands: KeyStoreState): string => (stands === 'other-kind' ? OTHER_KEY_STORE : KEY_STORE_CLOSED)

/** Whether an error is the door's own sentence. */
export const isClosedSentence = (error: unknown): boolean => error === KEY_STORE_CLOSED || error === OTHER_KEY_STORE
