/**
 * 2.1.3-beta.42 (lane REACH41, PR 1): how far a connection to a machine got.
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

/** What a refused sign-in was, where the machine's key was not the thing it refused: a password it was sent and refused, or a
 *  question of ssh's nobody answered (cancelled, timed out, or never asked). Read from the exec's own sign-in, never from words. */
export type SignInMissed = 'password' | 'not-given'

/** How far a failed Check's try got, as its machine's record keeps it and the Machines page is given it. */
export interface CheckReach { how: ReachState; missed?: SignInMissed }

/** A stored CheckReach, read strictly: a state this build knows, or none. */
export function readCheckReach(v: unknown): CheckReach | undefined {
  const r = v as { how?: unknown; missed?: unknown } | null | undefined
  const how = REACH_STATES.find((s) => s === r?.how)
  return how ? { how, ...(r?.missed === 'password' || r?.missed === 'not-given' ? { missed: r.missed } : {}) } : undefined
}

/** The states that are final as soon as they are read. 'helper' is not one: it is final only at the third in a row. */
export const REACH_FINAL: readonly ReachState[] = ['sign-in', 'host-key', 'this-pc']

export function isFinalReach(state: ReachState): boolean {
  return REACH_FINAL.includes(state)
}

/** The states where the machine was not reached at all: nothing of it answered (or ssh could not start here). */
const REACH_NOT_REACHED: readonly ReachState[] = ['name', 'silent', 'ping', 'lost', 'this-pc']

/**
 * How a start that started nothing reads in the tab's header dot (2.1.3-beta.42, REACH41 PR 3): `unreached` (red) where the
 * machine was not reached; `refused` (a ring) where it answered and refused (a connection refused, a refused sign-in, a changed
 * host key, a launcher's own refusal, no session of the tab held there) and where nothing says how far a try got. Never green.
 * This reads how a start ENDED. A tab that waits for its machine (a kept tab) reads `unreached` for as long as it waits, whatever
 * word the last try had, a connection refused included: nothing of the machine has answered, and the app is still trying.
 */
export function startedNothingAs(state: ReachState | undefined): 'unreached' | 'refused' {
  return state !== undefined && REACH_NOT_REACHED.includes(state) ? 'unreached' : 'refused'
}

/**
 * The word for how far a try got, where one is said (the Machines page's row,
 * the hover elsewhere). `lost` has none: it says Unreachable alone. The final
 * states have none here either: they are Needs Check, a state of their own, and
 * their words are REACH_FINAL_WORDS below.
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

/**
 * 2.1.3-beta.42 (lane REACH41, PR 7): the owner's own word for what it stopped at, where a machine reads Needs Check. The Machines
 * page's bar names it in place of the record's last Check's reason, so the page, a tab and a card that say Needs Check say it for the
 * same cause. A state that is not final has no word here (it is REACH_WORDS's), and a Needs Check whose `how` is not one of these
 * (an older view, a state this build does not know) leaves the record's reason as it is. Each is one to three words, no full stop.
 * Like REACH_WORDS these say how far it got and what stopped it, never why: the app does not claim to know the cause.
 */
export const REACH_FINAL_WORDS: Readonly<Partial<Record<ReachState, string>>> = Object.freeze({
  'sign-in': 'Sign-in refused',
  'host-key': 'Host key changed',
  'this-pc': 'SSH on this computer',
  helper: 'Helper refused',
})

/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): the words of the hint that this computer's address towards a machine that is out is not the one
 * its record remembers. A second table beside REACH_WORDS in this module (that one is keyed by a try's state, and these are not
 * states), so the PR that puts the mockup's final words on screen changes every word of this lane in this one file and nowhere else. `cause` is worded as POSSIBLE: the app does not know why the machine does not answer, and a firewall rule for the
 * old address is one thing it could be.
 */
export const REACH_HINT_WORDS = Object.freeze({
  changed: 'Address changed',
  was: 'Was',
  now: 'Now',
  cause: 'Possible cause: a firewall rule that allows only the old address',
})

/**
 * 2.1.3-beta.42 (lane REACH41, PR 7): the words the approved mockup (Machine setup and Left running v1) gives the group of sessions left
 * running and its cards, in the one table that holds the lane's words (this module): the group's name, the card's word when its session
 * is there, what a press on a card does (Open, Continue, Try now: the cap and the menu's first item say the same word) and the line that
 * says when the next try is, in whole minutes. The other four states a card says are the app's words already (Checking, Unreachable and
 * Needs Check are lib/linkRetry.ts MACHINE_STATE_WORDS, Ended is lib/tab-toast-words.ts TOAST_WORDS) and are not copied here.
 */
export const LEFT_RUNNING_WORDS = Object.freeze({
  group: 'Left running',
  ready: 'Ready',
  open: 'Open',
  continue: 'Continue',
  tryNow: 'Try now',
  /** "Next try 4 min": `minutes` is a whole number, 1 or more. */
  nextTry: (minutes: number): string => `Next try ${minutes} min`,
})

/**
 * The hover of a tab's notice or a left-running card for a machine that is out: how far the last try got (REACH_WORDS), then
 * Address changed when it did. Words only: the addresses are on the Machines page's hover alone (reachChangedHover). undefined: nothing to say.
 */
export function reachHover(how: ReachState | undefined, addressChanged: boolean): string | undefined {
  const word = how !== undefined ? REACH_WORDS[how] : null
  const parts = [word, addressChanged ? REACH_HINT_WORDS.changed : null].filter((p): p is string => typeof p === 'string' && p !== '')
  return parts.length > 0 ? parts.join(' \u00b7 ') : undefined
}

/** The Machines page's hover of the hint: both addresses and the possible cause, one to a line. */
export function reachChangedHover(c: { was: string; now: string }): string {
  return [`${REACH_HINT_WORDS.was} ${c.was}`, `${REACH_HINT_WORDS.now} ${c.now}`, REACH_HINT_WORDS.cause].join('\n')
}

// ── this computer's address (2.1.3-beta.42, lane REACH41, PR 6) ─────────────────────────────────────────────────────────

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/

function isIpv6Text(s: string): boolean {
  if (!/^[0-9A-Fa-f:.]+$/.test(s) || !s.includes(':')) return false
  let t = s
  // A dotted IPv4 at the very end stands for the last two groups.
  if (t.includes('.')) {
    const cut = t.lastIndexOf(':')
    if (!IPV4_RE.test(t.slice(cut + 1))) return false
    t = `${t.slice(0, cut + 1)}0:0`
  }
  const dbl = t.indexOf('::')
  if (dbl !== t.lastIndexOf('::')) return false
  const groups = (p: string): string[] => (p === '' ? [] : p.split(':'))
  const ok = (g: string[]): boolean => g.every((x) => /^[0-9A-Fa-f]{1,4}$/.test(x))
  if (dbl < 0) {
    const g = groups(t)
    return g.length === 8 && ok(g)
  }
  const left = groups(t.slice(0, dbl))
  const right = groups(t.slice(dbl + 2))
  return left.length + right.length <= 7 && ok(left) && ok(right)
}

/**
 * An IP address as text, as the machine's record and the window's view may hold one: IPv4 dotted with no leading zero, or IPv6
 * (hex groups, one `::`, a dotted IPv4 at the end), at most 45 characters (the longest an address has). No scope (`%eth0`), no
 * brackets, no port, no prefix length, no host name, no space: a value that is anything else is not an address and is not kept.
 */
export function isIpAddressText(v: unknown): v is string {
  if (typeof v !== 'string' || v.length === 0 || v.length > 45) return false
  return IPV4_RE.test(v) || isIpv6Text(v)
}

/** The first four groups of an IPv6 address, written in full: the part of it that names the network (the rest rotates by itself). */
export function first64(address: string): string {
  const [head, tail] = address.split('::')
  const groups = (s: string): string[] => (s === '' ? [] : s.split(':'))
  const left = groups(head)
  const right = tail === undefined ? [] : groups(tail)
  const zeros = tail === undefined ? [] : Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0')
  const full = [...left, ...zeros, ...right].slice(0, 4)
  return full.map((g) => g.toLowerCase().padStart(4, '0')).join(':')
}

/**
 * Do two addresses name the same place on the network? IPv4: only when equal. IPv6: when their first 64 bits are, so the privacy
 * address that rotates by itself is no change. An IPv4 and an IPv6 address are never the same, and a value that is not an address
 * is the same as nothing.
 */
export function sameAddress(a: string, b: string): boolean {
  if (!isIpAddressText(a) || !isIpAddressText(b)) return false
  const six = a.includes(':')
  if (six !== b.includes(':')) return false
  return six ? first64(a) === first64(b) : a === b
}
