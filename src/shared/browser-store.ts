/**
 * What a person is told when this computer's key store gives the built-in
 * browser no key (src/main/browser-store/door.ts). The first sentence stands
 * alone in the Accounts page's rows; where a page would be, the words say what
 * can be done about it. No default export.
 */
export const KEY_STORE_CLOSED = "This computer's key store did not answer, so the page stays closed."
export const SIGN_IN_KEPT = 'Your sign-in is kept.'
export const RESTART_TO_TRY = 'Restart the app to try again.'

/** How the door stands: open; refused, for the run; or waiting, the question still standing. */
export type KeyStoreState = 'open' | 'refused' | 'waiting'

/** The words in the page's place, by how the door stands. */
export const CLOSED_PAGE_WORDS = {
  refused: `${KEY_STORE_CLOSED} ${SIGN_IN_KEPT} ${RESTART_TO_TRY}`,
  waiting: `${KEY_STORE_CLOSED} ${SIGN_IN_KEPT}`,
} as const
