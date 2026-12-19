/**
 * 2.1.3-beta.41 (lane REACH41, PR 1): how far a connection to a machine got.
 *
 * One closed list, read by one function (reachOf, src/main/remote-helper/
 * ssh-exec.ts) from what ssh said, so that the words of a start that failed,
 * of a look at a machine's sessions, of a Check and of the window's dot all
 * say the same thing. Nothing here imports Node or Electron: the window reads
 * the same list.
 *
 * A state is how far the LAST try got, never why: the app does not claim that
 * a firewall is the cause, that the machine is off or asleep, or that SSH is
 * blocked.
 *
 * NOT FINAL (the app tries again, by its own schedule):
 *  - name     ssh could not turn the machine's name into an address.
 *  - silent   nothing answered: the connect timed out, no route, a network
 *             that is unreachable, a connect this computer's own firewall or a
 *             forbidden route refused, or ssh's banner wait ran out (the
 *             machine took the connection and said nothing).
 *  - refused  something answered and said no, before any sign-in: a port with
 *             no listener (connection refused), or a connection closed or
 *             reset before the key exchange ended.
 *  - ping     silent, and the one ping was answered (PR 6 only).
 *  - lost     a link that was up and dropped, a jump host that was reached
 *             while the machine behind it was not, and anything else ssh said
 *             with 255: no detail.
 * FINAL (the app stops, and only a Check or a press starts again):
 *  - sign-in  the machine refused the sign-in (or a password question was
 *             cancelled).
 *  - host-key the host key is not the one known for the machine.
 *  - this-pc  ssh did not start, or stopped at one of its own configuration
 *             files: the machine and the network are not to blame.
 * And one that is final only when it repeats:
 *  - helper   the launcher's own words: its helper is missing, changed or
 *             refused. Final at the third in a row (counted by the one owner
 *             of the tries, PR 2); this reading never produces it.
 */

export const REACH_STATES = ['name', 'silent', 'refused', 'ping', 'lost', 'sign-in', 'host-key', 'this-pc', 'helper'] as const

export type ReachState = (typeof REACH_STATES)[number]

/** The states that are final as soon as they are read. 'helper' is not one: it is final only at the third in a row. */
export const REACH_FINAL: readonly ReachState[] = ['sign-in', 'host-key', 'this-pc']

export function isFinalReach(state: ReachState): boolean {
  return REACH_FINAL.includes(state)
}

/**
 * The word for how far a try got, where one is said (the Machines page's row,
 * the hover elsewhere). `lost` has none: it says Unreachable alone. The final
 * states have none either: they are Needs Check, a state of their own, and a
 * word for each is for the PR that puts them on screen. Nothing reads this on
 * screen before then.
 */
export const REACH_WORDS: Readonly<Record<ReachState, string | null>> = {
  name: 'Name not found',
  silent: 'No answer',
  refused: 'SSH refused',
  ping: 'Ping only',
  lost: null,
  'sign-in': null,
  'host-key': null,
  'this-pc': null,
  helper: null,
}

/** Whether `s` is one of the states (a value read from a store or a message is not trusted). */
export function isReachState(s: unknown): s is ReachState {
  return typeof s === 'string' && (REACH_STATES as readonly string[]).includes(s)
}
