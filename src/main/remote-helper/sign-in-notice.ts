/**
 * 2.1.3-beta.42 (PARI42 PR 5, D8): the account a tab on a machine runs on after a sign-in inside its session.
 * Not built yet: the tests for it (tests/unit/remote-helper/sign-in-notice.test.ts) fail on this.
 */
import type { RemoteSignalDeps } from './signals'

/** At most one read of a machine this often, whatever tab the notice is of. */
export const SIGN_IN_READ_EVERY_MS = 60_000

/** For tests: every machine's last read forgotten. */
export function _resetSignInReadsForTest(): void {
  /* nothing yet */
}

/** The tab's signals, as they are. */
export function watchingSignIn(signals: RemoteSignalDeps, _via: unknown, _tab: unknown, _deps: unknown): RemoteSignalDeps {
  return signals
}
