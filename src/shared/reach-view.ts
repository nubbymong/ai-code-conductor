/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): what main tells the app's window of the tabs that wait for a machine and of the machines
 * they wait for (channel remote:reach, and one read for a window that reloaded). One list of machines (how each stands) and four
 * lists of tab ids (waiting for their machine, taken by another connection, ended there, launch not made), and of the tabs that
 * wait, those that need a Check alone (`check`). Only ids and words cross: nothing from a terminal, no name. The one exception is
 * PR 6's `changed` (this computer's address towards a machine that is out, now and as its record remembers it): two addresses of
 * THIS computer, shown in the app's own window and nowhere else (never the log, never a machine). A tab that is not kept is never in
 * these lists.
 *
 * `reconnecting`: the quick tries of a machine that stopped answering are running; `checking`: a try is open now (main holds
 * it for at least a second, so it can be seen); `unreachable`: the quick tries are over and it keeps trying; `needs-check`: ssh
 * stopped on its own account (a refused sign-in, a changed host key, this computer's ssh settings): nothing is tried by itself
 * any more, and a press or a Check on the Machines page starts it again. `how`: how far ssh got, for the hover (machine-reach.ts).
 */

import { isIpAddressText, REACH_STATES, type ReachState } from './machine-reach'

export const REACH_VIEW_STATES = ['reconnecting', 'checking', 'unreachable', 'needs-check'] as const
export type ReachViewState = (typeof REACH_VIEW_STATES)[number]

export interface ReachViewMachine {
  did: string
  state: ReachViewState
  /** How far ssh got at the last try that failed, when it is known. */
  how?: ReachState
  /** When the machine began to stand as it does (the app's clock, ms). */
  since: number
  /** When the next try is due (ms), while one is. */
  nextAt?: number
  /**
   * 2.1.3-beta.42 (PR 6): this computer's address towards the machine differs from the one its record remembers from its last success,
   * while the machine is out as silent, refused or ping. Both addresses, as text. Absent: none remembered, the same place, not read.
   */
  changed?: { was: string; now: string }
}

export interface ReachView {
  machines: ReachViewMachine[]
  /** Tabs whose link dropped, or whose start did not reach the machine, and that wait for it. */
  waiting: string[]
  /** Tabs whose session another connection took: they stay, and a press attaches them to that same holder. */
  taken: string[]
  /** Tabs whose session is over on the machine (a proof that one ran there, and the machine no longer holds it). */
  ended: string[]
  /** Tabs that never ran a session there: their launch was not made. */
  notMade: string[]
  /**
   * Of the tabs that wait, those whose own attach failed three times in a row while their machine answered (it lists their session):
   * nothing is tried for them by itself, and each reads Needs Check alone; its machine is not marked. Absent: none.
   */
  check?: string[]
  /**
   * 2.1.3-beta.42 (lane REACH41, PR 5): the left-running cards (a session the machine's helper keeps, shown in Remote Resumable) that
   * the owner's look settled: `ready` (the machine lists the session) and `ended` (the machine answered and does not). Card ids
   * only (the session id the window knows the card by). Absent: no card is settled, so a view with none reads as it always did.
   */
  cards?: ReachViewCards
}

export interface ReachViewCards {
  ready: string[]
  ended: string[]
}

/** A tab's standing as the app's window reads it; a tab that stands in none of them is in no list. */
export type TabStanding = 'waiting' | 'taken' | 'ended' | 'notMade'

export const EMPTY_REACH_VIEW: ReachView = { machines: [], waiting: [], taken: [], ended: [], notMade: [] }

const MACHINES_MAX = 256
const TABS_MAX = 4000
const ID_MAX = 200

function idList(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > TABS_MAX) return null
  const out: string[] = []
  for (const x of raw) {
    if (typeof x !== 'string' || x.length === 0 || x.length > ID_MAX) return null
    out.push(x)
  }
  return out
}

/** What main sent, as it is, or null for anything else (the preload's one check of it). */
export function readReachView(raw: unknown): ReachView | null {
  if (!raw || typeof raw !== 'object') return null
  const v = raw as Record<string, unknown>
  if (!Array.isArray(v.machines) || v.machines.length > MACHINES_MAX) return null
  const machines: ReachViewMachine[] = []
  for (const m of v.machines) {
    if (!m || typeof m !== 'object') return null
    const r = m as Record<string, unknown>
    if (typeof r.did !== 'string' || r.did.length === 0 || r.did.length > ID_MAX) return null
    if (typeof r.state !== 'string' || !(REACH_VIEW_STATES as readonly string[]).includes(r.state)) return null
    if (typeof r.since !== 'number' || !Number.isFinite(r.since)) return null
    if (r.how !== undefined && (typeof r.how !== 'string' || !(REACH_STATES as readonly string[]).includes(r.how))) return null
    if (r.nextAt !== undefined && (typeof r.nextAt !== 'number' || !Number.isFinite(r.nextAt))) return null
    const changed = r.changed === undefined ? undefined : readChanged(r.changed)
    if (changed === null) return null
    machines.push({
      did: r.did,
      state: r.state as ReachViewState,
      ...(r.how !== undefined ? { how: r.how as ReachState } : {}),
      since: r.since,
      ...(r.nextAt !== undefined ? { nextAt: r.nextAt } : {}),
      ...(changed ? { changed } : {}),
    })
  }
  const waiting = idList(v.waiting)
  const taken = idList(v.taken)
  const ended = idList(v.ended)
  const notMade = idList(v.notMade)
  if (!waiting || !taken || !ended || !notMade) return null
  const out: ReachView = { machines, waiting, taken, ended, notMade }
  if (v.check !== undefined) {
    const check = idList(v.check)
    if (!check) return null
    out.check = check
  }
  if (v.cards !== undefined) {
    const cards = readCards(v.cards)
    if (!cards) return null
    out.cards = cards
  }
  return out
}

/** Two addresses as text and nothing else (the same reading as a record's `seenFrom`), or null. */
function readChanged(raw: unknown): { was: string; now: string } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const c = raw as Record<string, unknown>
  return isIpAddressText(c.was) && isIpAddressText(c.now) ? { was: c.was, now: c.now } : null
}

function readCards(raw: unknown): ReachViewCards | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const c = raw as Record<string, unknown>
  const ready = idList(c.ready)
  const ended = idList(c.ended)
  if (!ready || !ended) return null
  return { ready, ended }
}

/** The view as main keeps it: tab ids sorted, so a change is a change of who stands where and nothing else. */
export function sameReachView(a: ReachView, b: ReachView): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
