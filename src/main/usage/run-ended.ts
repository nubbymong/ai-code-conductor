// 2.1.3-beta.45 (#904): a run of the app's own that used an account with no
// session open (a code review, another headless run) uses that account's
// allowance, and nothing else reads the figure after it. The places where such
// a run ends say it here; main hands it to the background check, which reads
// the account by its own rules (usage-checker.ts markRan). Nothing here reads
// or starts anything, so any runner can say it.

/** The account a run used: the registry's id, the program's own id for one
 *  its own list mirrors, or both. */
export interface RunAccount {
  accountId?: string
  profileId?: string | null
  /** No run: the user signed the account in, or added it (#929). */
  signedIn?: true
}

let heard: ((account: RunAccount) => void) | null = null

/** Main: who hears of a run that ended (null: no one). */
export function setRunEndedListener(listener: ((account: RunAccount) => void) | null): void {
  heard = listener
}

/** A run on the account ended, however it ended. Never throws; nothing for no account. */
export function noteRunEnded(account: RunAccount): void {
  if (!account.accountId && !account.profileId) return
  try { heard?.(account) } catch { /* a listener never breaks a run's end */ }
}

/** The user signed a registry account in again, or added it (#929): the same
 *  listener, since it makes the account due for a read as a run does. */
export function noteSignedIn(accountId: string): void {
  noteRunEnded({ accountId, signedIn: true })
}
