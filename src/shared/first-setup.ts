// What the one short setup asks of main, and what main answers (2.1.3-beta.45). Types only: no rule lives here.

/** Who an assistant's first sign-in on this computer signed in, as read after it. A browser the program opens by itself
 *  can hold another account's sign-in, so the answer names the account, or says that it was not read. */
export type SignedInAs = { checked: true; name: string } | { checked: false }

/** How the first sign-in on this computer ended. */
export type FirstSignInAnswer =
  | { outcome: 'signed-in'; who: SignedInAs }
  | { outcome: 'given-up' }
  | { outcome: 'failed' }
