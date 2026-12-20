/**
 * 2.1.3-beta.42 (lane REACH41, PR 2): the one owner of trying a machine again.
 *
 * A machine that does not answer is tried by ONE owner in the main process,
 * however many tabs wait on it. An automatic try only LOOKS (the helper's list
 * mode, one ssh that reads: kept.ts listKept) and then ATTACHES, through the
 * waiter's own attempt, to a session that is there. Nothing in this file can
 * start a program: a waiter hands over an `attempt` that opens a connection to
 * the holder record it already has, and that is all a try ever does.
 *
 * One entry for each machine (by the device id of the machine itself) that is
 * out or being tried. A waiter is KEPT (a tab whose session runs until it is
 * ended: settled by what the machine lists) or NOT KEPT (a container tab and
 * its step, a plain or partner terminal, a tab under tmux, a tab on a machine
 * whose logind ends a login's processes: the list never settles it, so it
 * attaches in its turn once a look says the machine answers, and ends with the
 * words it has always had when its own quick times are spent).
 *
 * THE SCHEDULE, counted from the END of each try: quick (after 1, 2, 4, 8, 16,
 * 32 and 32 s: today's delays, now one set for a machine instead of one for each
 * tab), then 15 tries a minute apart, then one every 5 minutes for as long as
 * something waits. A reading that stays `lost` (no detail: a program of the
 * user's that sits in front of ssh may say anything) doubles its 5 minutes each
 * time, up to 15, so no kind of try goes on at a steady rate for ever. A final
 * answer (sign-in refused, host key, ssh's own configuration) stops at once; a
 * helper that did not run stops at the third in a row; three attaches in a row
 * that fail while the machine answers stop it too. Stopped is Needs Check: only
 * a press or a Check that succeeded starts again, so an account is never
 * locked out by retries.
 *
 * ONE TIMER for the whole app, armed only while some machine is out and
 * something waits on it. It fires at the earliest due time or after 60 s,
 * whichever is first, and on each firing compares this computer's addresses
 * (a signature the caller reads from os.networkInterfaces: no process, nothing
 * sent). Nothing else in this folder may start a try (tests/unit/architecture/
 * remote-starts.test.ts).
 *
 * This file imports nothing of Electron and no timer of its own: the clock, the
 * look, the address reader and the machine's record are passed in.
 */
import { isFinalReach, REACH_WORDS, type ReachState } from '../../shared/machine-reach'
import type { HolderRecord } from '../session-helper/protocol'
import type { KeptListing } from './kept'

/** The clock and the one timer the owner runs on. Production: Date.now and setTimeout (unref'd); a test: a fake. */
export interface ReachClock {
  now(): number
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
}

/** The waits between tries, in ms. */
export interface ReachSchedule {
  /** The quick part: the wait after each of the first tries (the first try is the tab's own attach, at once). */
  quickMs: readonly number[]
  /** After the quick part: this many tries, `minuteMs` apart. */
  minuteTries: number
  minuteMs: number
  /** Then one try this often for as long as something waits. */
  slowMs: number
  /** A reading that stays `lost` doubles `slowMs` each time, up to this. */
  slowLostMaxMs: number
}

export const REACH_SCHEDULE: ReachSchedule = {
  quickMs: [1000, 2000, 4000, 8000, 16000, 32000, 32000],
  minuteTries: 15,
  minuteMs: 60_000,
  slowMs: 300_000,
  slowLostMaxMs: 900_000,
}

/** A look's answer is given again to an asker for this long instead of a new look (never to a press). */
export const REACH_ANSWER_FRESH_MS = 10_000
/** A change of this computer's addresses, a link or a Check that succeeded: one try, at least this long after the last try ended. */
export const REACH_EXTRA_GAP_MS = 10_000
/** The timer fires at least this often while anything is out; a firing later than this after its time is a wake. */
export const REACH_TIMER_MAX_MS = 60_000
/** A link that held for this long starts the quick part afresh at its next drop; one that comes and goes sooner goes on where it was. */
export const REACH_LINK_HELD_MS = 60_000
/** Two wakes within this are one wake (a resume and a late firing together). */
const WAKE_ONE_MS = 30_000
/** A helper that did not run, in a row, this many times is final. */
export const REACH_HELPER_TRIES = 3
/** Attaches that fail in a row while the machine answers: this many stop it. */
export const REACH_ATTACH_TRIES = 3
/** The most machines the owner keeps an entry for. */
const ENTRIES_MAX = 256

/** What a look found: list mode's answer, and what the caller made of it for its own record (the machine's sessions). */
export interface ReachLook {
  listing: KeptListing
  view?: unknown
}

/** What went wrong with a waiter's own attempt, as far as the machine is concerned. */
export type ReachFailure =
  /** The machine answered and no holder runs for the waiter any more. */
  | { kind: 'gone' }
  /** ssh stopped on its own account (a sign-in refused, a host key, its own configuration): no more tries. */
  | { kind: 'final'; how: ReachState }
  /** ssh did not reach the machine, or lost the connection: how far it got. */
  | { kind: 'machine'; how: ReachState }
  /** The machine answered and its helper did not run (missing, changed, its launcher refused). */
  | { kind: 'helper' }
  /** The machine answered and the attach failed for another reason (a hello that did not come). */
  | { kind: 'attach' }

/** One tab (or one step of a tab) that lost its link and waits for its machine. */
export interface ReachWaiter<C> {
  /** The tab's app id: unique, the key of its wait. */
  readonly id: string
  /** The device id of the HOST machine (a container tab's is its host's, never the container's own). */
  readonly did: string
  /** A kept tab: settled by what the machine lists. Not kept: see the file's head. */
  readonly kept: boolean
  /** The helper's session id of the tab (what list mode names), for a kept waiter. */
  readonly sid: string
  /** When its session was launched or last attached, on this owner's clock (`now`). */
  launchedAt(): number
  /** One attach of its own, to the holder record it holds: a connection, or a throw. Never starts a program. */
  attempt(): Promise<C>
  /** What a failed attempt says of the machine. */
  classify(err: unknown): ReachFailure
  /** The error its wait ends with when the machine answered and its session is not there. */
  gone(): Error
  /** The error its wait ends with at a final answer; `cause` is its own last failure, if it had one. */
  final(how: ReachState, cause?: unknown): Error
  /** What a tab that is not kept ends with when its own quick times are spent: its own last error, as it always has. */
  spent?(why: string): Error
  /** A kept tab's quick tries are over (said once): the tab says it waits. */
  slowed?(): void
  /** A connection an attempt made after the wait was over: closed here. */
  discard?(c: C): void
}

/** What a wait ends with when its tab leaves (closed, ended, restarted) or its machine is removed. */
export class ReachLeft extends Error {
  constructor(why = 'the tab stopped waiting for its machine') {
    super(why)
    this.name = 'ReachLeft'
  }
}

export interface ReachDeps {
  clock: ReachClock
  schedule?: ReachSchedule
  /** One look: list mode on machine `did`, or null when this app knows no such machine. Aborted at the end of a wait. */
  look(did: string, signal: AbortSignal): Promise<ReachLook | null>
  /** A signature of this computer's addresses: the non-internal ones only, an IPv6 one by its first 64 bits. */
  addresses(): string
  /** The app id of the tab in front, when main knows it: its wait is settled first. */
  front?(): string | null
  /** How a log line names the machine (the name the log already carries for it). */
  label(did: string): string
  /** A tab's quick tries are over: the Services card keeps the machine's helper lost (helper-health.ts noteLinkGivenUp). */
  givenUp(did: string): void
  /** A look listed the machine's sessions: its record's unreachable mark is stale (machines.ts noteLookAnswered). */
  reached?(did: string): void
  log(message: string): void
}

export interface ReachSnapshot {
  entries: number
  waiters: number
  /** Timers armed: 0 or 1. */
  timers: number
  flights: number
}

export interface ReachMachineState {
  mode: 'up' | 'out' | 'needs-check'
  how: ReachState | null
  step: number
  nextAt: number | null
  waiting: number
}

export interface Reach {
  /** The owner's clock. */
  now(): number
  /**
   * A tab's link dropped. The wait ends with the connection its attempt made, or the error the tab's own wait ends with:
   * its session is gone, a final answer, its tries spent (a tab that is not kept), or ReachLeft. `overBudget`: the tab's own
   * re-attach budget for the minute is spent, so its own attempt is not the machine's next try: it waits for the schedule.
   */
  wait<C>(w: ReachWaiter<C>, o?: { overBudget?: boolean }): Promise<C>
  /** The tab stopped waiting: its wait ends now (ReachLeft); with the last waiter gone the try in flight is aborted and the timer cleared. */
  leave(id: string): void
  /** The machine was removed: every wait on it ends now and its late answer settles nobody. */
  forget(did: string): void
  /** An asker's look: the one in flight, an answer less than 10 s old, or a new one. Null when the machine is not known. */
  ask(did: string): Promise<ReachLook | null>
  /** A link to the machine was made (anywhere): a machine that is out is tried once, after the 10 s limit. */
  linked(did: string): void
  /** A Check on the machine succeeded: as `linked`, and a machine that needed a Check is let go of. */
  checked(did: string): void
  /** A press: now, the quick part afresh, a machine that needed a Check tried again. */
  press(did: string): void
  /** This computer is going to sleep: the tries in flight are aborted and the timer stays. */
  suspend(): void
  /** This computer woke: the quick tries afresh. */
  resume(): void
  /** The app is quitting. */
  stop(): void
  snapshot(): ReachSnapshot
  stateOf(did: string): ReachMachineState | null
}

interface Waiter<C> {
  w: ReachWaiter<C>
  since: number
  order: number
  settled: boolean
  resolve(c: C): void
  reject(e: unknown): void
  /** Failed tries counted for a waiter that is not kept (its own quick times, from its own drop). */
  tries: number
  /** When its own next quick time is. */
  dueAt: number
  lastError: unknown
  slowedSaid: boolean
}

interface Flight {
  ac: AbortController
  startedAt: number
  /** Askers that joined it: it is not aborted while one waits on it. */
  askers: number
  dead: boolean
  done: Promise<void>
}

interface Entry {
  did: string
  waiters: Map<string, Waiter<unknown>>
  mode: 'up' | 'out' | 'needs-check'
  how: ReachState | null
  since: number
  /** The index of the wait the next scheduled try is counted from (0 to 6 quick, then the minute ones, then the slow). */
  step: number
  stepLen: number
  nextAt: number | null
  extraAt: number | null
  flight: Flight | null
  firstTry: boolean
  settling: boolean
  gen: number
  answer: { startedAt: number; endedAt: number; look: ReachLook } | null
  lastTryEnd: number
  helperRun: number
  attachFails: number
  lastUpAt: number | null
  upStep: number
  quickSaid: boolean
  minuteSaid: boolean
  slowSaid: boolean
  givenUpSaid: boolean
  loggedHow: ReachState | null
}

/** Not built yet: the red commit of PR 2 has the tests and the shape of the owner, and no behaviour. */
export function addressSignature(_ifaces: Readonly<Record<string, ReadonlyArray<{ address: string; family: string | number; internal: boolean }> | undefined>>): string {
  return ''
}

export function createReach(_deps: ReachDeps): Reach {
  throw new Error('the owner of the tries is not built yet')
}
