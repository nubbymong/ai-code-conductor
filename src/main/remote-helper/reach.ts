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
 * helper that did not run stops at the third in a row, and so does a tab the helper refuses three times in a row, whatever the
 * machine's list answered between (a look that lists resets the machine's count of such refusals, never the tab's own). Stopped is
 * Needs Check: only a press, a Check that succeeded, a link that came up or a list that answered starts again, so an account
 * is never locked out by retries. A waiter that `stays` (a kept tab: its terminal is shown, or its start already waited) is not ended by
 * a stop: it is parked, with no tries, and the same four things go on from there; a tab that is not kept ends as it always did. An attach that fails on its own tab's account (its
 * container stopped, its holder said nothing) says nothing of the machine: it
 * counts for that tab alone, and the other tabs go on. A kept tab whose own attach fails three times in a row while the machine
 * answers is parked ALONE (REACH_ATTACH_TRIES): it still waits, nothing is tried for it by itself, the machine is not marked, and
 * that tab alone reads Needs Check (`parked`); a press, a Check that passed or a link that came up goes on from there. A list
 * that answered does not: it lists the session the tab could not attach to.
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
import * as os from 'os'
import { first64, isFinalReach, isIpAddressText, REACH_WORDS, sameAddress, type ReachState } from '../../shared/machine-reach'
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

/** The clock of the app itself: Date.now and a timer that never keeps the process alive. */
export function systemReachClock(): ReachClock {
  return {
    now: () => Date.now(),
    setTimer: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t },
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  }
}

/** This computer's addresses as the owner compares them (addressSignature over os.networkInterfaces: no process, nothing sent). */
export function systemAddresses(): string {
  return addressSignature(os.networkInterfaces())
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
/** A tab its machine keeps whose own attach fails this many times in a row, while the machine answers, is parked alone (it stays, untried). */
export const REACH_ATTACH_TRIES = 3
/** The most machines the owner keeps an entry for. */
const ENTRIES_MAX = 256

/** What a look that listed the machine's sessions saw, and the time it began (the owner's clock). */
export interface ReachSeen {
  listing: Extract<KeptListing, { ok: true }>
  startedAt: number
}

/** This computer's address towards a machine: as it is now, and as the machine's record remembers it from its last success (null: none). */
export interface ReachAddress {
  now: string
  was: string | null
}

/** A holder that runs until it is ended and has launched its program: a session kept for a tab or a card, to attach to (session.ts keptFor's rule). */
export function holderAttachable(r: HolderRecord): boolean {
  return r.lifetime === 'until-ended' && r.child !== 'waiting'
}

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
  /** The machine answered and the attach failed on the tab's own account (a hello that did not come, its container stopped): it says nothing of the machine. */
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
  /**
   * A kept tab whose terminal is shown, or whose start already waited: a final answer (a refused sign-in, a changed host key, ssh's own
   * configuration, a helper that refused three times) does NOT end its wait. It stays, with no tries, until a press, a Check that
   * passed, a link that came up or a list that answered goes on (the machine reads Needs Check meanwhile). Its tab keeps its terminal,
   * and nothing starts. Not set for a tab that is not kept, which ends as it always did.
   */
  readonly stays?: boolean
  /**
   * 2.1.3-beta.42 (lane REACH41, PR 4): a kept waiter that is settled by ANY answer of its machine, a list or a helper that did not
   * run, and not by what the list holds: its attempt runs once the machine answers (a helper update, which a machine whose helper
   * does not run, or whose list no longer names the tab's session, needs all the same). The list never ends it (no `gone`), and a
   * look that reached a helper that did not run does not skip it. It waits as a kept tab does (no quick tries to spend, a press goes
   * on now). Set by the helper update of a tab its machine keeps (helper-update.ts) and by nothing else.
   */
  readonly byAnswer?: boolean
  /**
   * 2.1.3-beta.42 (lane REACH41, PR 5): a kept waiter that only READS the machine's list and has nothing to attach: a left-running card
   * (reach-cards.ts). A look settles it: the session listed and attachable settles it (no attempt, so no link is counted as up);
   * the session not listed, by a look that began after the wait did, ends it (`gone`). It makes no first try of its own (the owner's
   * first look is owed at once), is never told the quick tries are over (`slowed`) and never counts for the Services card (`givenUp`):
   * those belong to a tab that had a link. Set by the cards and by nothing else.
   */
  readonly lookOnly?: boolean
}

/** What a wait ends with when its tab leaves (closed, ended, restarted) or its machine is removed. */
export class ReachLeft extends Error {
  constructor(why = 'the tab stopped waiting for its machine', readonly removed = false /* the machine was removed: the tab says that, alone */) {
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
  /**
   * 2.1.3-beta.42 (lane REACH41, PR 6): ONE echo to the machine's host, asked for after an outage's first silent try and after a
   * change of this computer's network, never on a timed try (host-ping.ts `pingOnce`). true: a reply with its TTL came back (a silent
   * try then reads Ping only); false: the ping ran and none did; null: nothing was decided (an IPv6 host, a ping that could not run,
   * a cut). Aborted when the outage ends, the tab leaves, the machine is removed, the app quits or this computer sleeps.
   */
  ping?(did: string, signal: AbortSignal): Promise<boolean | null>
  /**
   * PR 6: this computer's address towards the machine now (a UDP socket connected to it, which sends nothing: reach-address.ts) and
   * the one the machine's record remembers from its last success. Read at the same two moments as the ping, after a silent or refused try.
   * null: it could not be read. The addresses go to the app's own window and nowhere else: never into the log.
   */
  address?(did: string, signal: AbortSignal): Promise<ReachAddress | null>
  /**
   * PR 6: a try of the machine succeeded (a look listed its sessions, a link came up, a Check passed): this computer's address towards
   * it is remembered (the record's `seenFrom`, main/remote-helper/index.ts), when it differs. Told for every success, whether or
   * not the machine was out; the caller keeps it cheap.
   */
  succeeded?(did: string): void
  /** How a log line names the machine (the name the log already carries for it). */
  label(did: string): string
  /** A tab's quick tries are over: the Services card keeps the machine's helper lost (helper-health.ts noteLinkGivenUp). */
  givenUp(did: string): void
  /**
   * A look listed the machine's sessions: its record's unreachable mark is stale (machines.ts noteLookAnswered). `seen` is what it
   * listed and when it began: the cards that are Ready (reach-cards.ts) are read against it, whoever asked for the look.
   */
  reached?(did: string, seen?: ReachSeen): void
  /** Something the window reads of a machine changed (a try opened or ended, a state, a wait began or ended): called after the owner re-armed. Cheap; the one that listens compares. */
  changed?(): void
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
  busy: boolean // a look or an attach of this machine is open now
  dueAt: number | null // when something is next due for the tabs that wait (the schedule, a look owed, a tab's own quick time)
}

/** One machine as the window will read it (src/main/remote-helper/reach-push.ts makes the words of it). */
export interface ReachMachineView {
  did: string
  mode: 'up' | 'out' | 'needs-check'
  how: ReachState | null
  /** The quick tries are still running (the first of the schedule), not the minute ones or the slow ones. */
  quick: boolean
  nextAt: number | null
  waiting: number
  /** A look or an attach of this machine is open now. */
  busy: boolean
  /**
   * PR 6: this computer's address towards the machine differs from the one its record remembers from its last success, while the
   * machine is out as silent, refused or ping. Both addresses go to the app's own window and nowhere else. Absent: none remembered,
   * the same place, not read, or the machine answered.
   */
  changed?: { was: string; now: string }
}

export interface Reach {
  /** The owner's clock. */
  now(): number
  /** The machines with a wait on them or that are not up, for the window's words (read-only). */
  machines(): ReachMachineView[]
  /**
   * A tab's link dropped. The wait ends with the connection its attempt made, or the error the tab's own wait ends with:
   * its session is gone, a final answer, its tries spent (a tab that is not kept), or ReachLeft. `overBudget`: the tab's own
   * re-attach budget for the minute is spent, so its own attempt is not the machine's next try: it waits for the schedule.
   * `pressed` (a look-only wait the user's own press made): an answer kept for askers is not given to a press, so the look is made now.
   */
  wait<C>(w: ReachWaiter<C>, o?: { overBudget?: boolean; pressed?: boolean }): Promise<C>
  /** The tab stopped waiting: its wait ends now (ReachLeft); with the last waiter gone the try in flight is aborted and the timer cleared. */
  leave(id: string): void
  /** The machine was removed: every wait on it ends now and its late answer settles nobody. */
  forget(did: string): void
  /** The tabs parked alone (their own attach failed REACH_ATTACH_TRIES times in a row while their machine answered): they still wait. */
  parked(): string[]
  /** An asker's look: the one in flight, an answer less than 10 s old, or a new one. A look cut by a sleep reads "not reached"; null: the machine is not known. */
  ask(did: string): Promise<ReachLook | null>
  /**
   * What this app did to the machine (a session ended, a Check ran, a session started) makes the answer kept for askers old: it is
   * let go of, and a look in flight (made before) is not given to an asker that comes after. The next ask is a new look.
   */
  stale(did: string): void
  /** A link to the machine was made (anywhere): a machine that is out is tried once, after the 10 s limit, and one that needed a Check is let go of. */
  linked(did: string): void
  /** A Check on the machine succeeded: the same, and the log says so. */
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
  /** Attaches in a row that failed on this tab's own account while the machine answered (a kept tab: the third parks it). */
  own: number
  /** A kept tab that stays, parked alone at its third own failure in a row: it waits, and nothing is tried for it by itself. */
  parked: boolean
  /** Attaches in a row the helper refused for this tab, whatever its machine's list said between (a look that lists resets the machine's count, never this one): the third stops it. */
  refused: number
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
  /** The machine was changed while it ran (stale): its answer is not kept, and an asker that comes after makes a look of its own. */
  stale: boolean
  /** What it saw, once it has: the answer of every asker that joined it, whatever became of the entry meanwhile. */
  look: ReachLook | null
  done: Promise<void>
}

interface Entry {
  did: string
  waiters: Map<string, Waiter<unknown>>
  mode: 'up' | 'out' | 'needs-check'
  how: ReachState | null
  /** The index of the wait the next scheduled try is counted from (0 to 6 quick, then the minute ones, then the slow). */
  step: number
  stepLen: number
  nextAt: number | null
  extraAt: number | null
  flight: Flight | null
  attaching: boolean // a run of attaches is open (attachRun): a tab's first attach, or the tabs of an answered look attaching in turn; at most one
  answer: { startedAt: number; endedAt: number; look: ReachLook } | null
  lastTryEnd: number
  /**
   * When the machine's last look of any kind began, or ended or was cut (whichever is later). A look that was aborted answers nobody and
   * is no `lastTryEnd`, but the machine was asked: a card that joins (a look-only wait) is owed a look no sooner than REACH_EXTRA_GAP_MS
   * after it, so a save that takes a card away and puts it back again and again makes no look for each.
   */
  lastLookAt: number
  helperRun: number
  lastUpAt: number | null
  upStep: number
  /** Looks in a row that had to be made again (a session a look could not say was gone yet). */
  repeats: number
  quickSaid: boolean
  minuteSaid: boolean
  givenUpSaid: boolean
  loggedHow: ReachState | null
  /** PR 6: a ping is owed after the next silent try (the outage's first, and the first after each change of this computer's network). */
  pingOwed: boolean
  /** PR 6: this computer's address towards the machine is owed a read after the next silent or refused try (the same two moments). */
  addrOwed: boolean
  /** PR 6: the outage's last ping: answered (a silent try reads Ping only), not answered, or none yet. */
  pinged: boolean | null
  /** PR 6: the address read in this outage, with the one the record remembers. */
  from: ReachAddress | null
  /** PR 6: the ping and the address read in flight share one signal; `aroundGen` moves on when they must settle nothing. */
  around: AbortController | null
  aroundGen: number
}

/**
 * A signature of the addresses of this computer that matter to a try: every non-internal one, an IPv6 one by its first 64
 * bits (the rest rotates by itself and means nothing). Sorted, so only a real change changes it.
 */
export function addressSignature(ifaces: Readonly<Record<string, ReadonlyArray<{ address: string; family: string | number; internal: boolean }> | undefined>>): string {
  const out = new Set<string>()
  for (const list of Object.values(ifaces)) {
    for (const a of list ?? []) {
      if (a.internal) continue
      const v6 = a.family === 'IPv6' || a.family === 6
      if (v6) {
        const bare = a.address.split('%')[0]
        // A link-local address says nothing of the route the machine is reached by.
        if (/^fe80:/i.test(bare)) continue
        out.add(`6:${first64(bare)}`)
      } else out.add(`4:${a.address}`)
    }
  }
  return [...out].sort().join(',')
}

export function createReach(deps: ReachDeps): Reach {
  const clock = deps.clock
  const sched = deps.schedule ?? REACH_SCHEDULE
  const entries = new Map<string, Entry>()
  /** Waiter id to its machine's entry, so a tab leaves by its id alone. */
  const byWaiter = new Map<string, string>()
  let seq = 0
  let timer: unknown
  let timerAt = 0
  let lastSig: string | null = null
  let lastWake = -Infinity
  let stopped = false
  /** This computer is going to sleep (suspend) and has not woken (resume, or the timer's next firing): no try is made, the timer stays. */
  let sleeping = false

  /**
   * The owner's own time: the clock's, but never set back. A clock that is set back (the user, a time service) would make every
   * look "older" than the wait it was made for, and every answer "less than 10 s old" for as long as the step is; so a step back
   * is read as no time passing, from then on time runs on at the clock's rate, and the answers kept are let go of (their age is no
   * longer known). A wait is still bounded by its step's own length (onFire), and the timers are durations.
   */
  let lastRaw = clock.now()
  let skew = 0
  const now = (): number => {
    const raw = clock.now()
    if (raw < lastRaw) {
      skew += lastRaw - raw
      for (const e of entries.values()) e.answer = null
    }
    lastRaw = raw
    return raw + skew
  }
  const log = (m: string): void => { try { deps.log(m) } catch { /* the log is not the owner's */ } }

  function entryOf(did: string): Entry {
    let e = entries.get(did)
    if (!e) {
      sweep()
      e = {
        did, waiters: new Map(), mode: 'up', how: null, step: 0, stepLen: 0, nextAt: null, extraAt: null, flight: null,
        attaching: false, answer: null, lastTryEnd: -Infinity, lastLookAt: -Infinity, helperRun: 0, lastUpAt: null, upStep: 0, repeats: 0,
        quickSaid: false, minuteSaid: false, givenUpSaid: false, loggedHow: null,
        pingOwed: false, addrOwed: false, pinged: null, from: null, around: null, aroundGen: 0,
      }
      entries.set(did, e)
    }
    return e
  }

  /** Entries of machines that are up and have nothing waiting go once they have no news to keep. */
  function sweep(): void {
    const t = now()
    for (const [did, e] of entries) {
      if (e.mode === 'up' && e.waiters.size === 0 && !e.flight && !e.attaching && (e.lastUpAt === null || t - e.lastUpAt >= REACH_LINK_HELD_MS) && (e.answer === null || t - e.answer.endedAt >= REACH_ANSWER_FRESH_MS) && t - e.lastLookAt >= REACH_EXTRA_GAP_MS) entries.delete(did)
    }
    // Room is made from the machines nothing waits on, oldest first: a wait is never ended to make room (its tab would stand in no
    // list, with no proof its session is over). Entries with a wait are as many as the tabs that wait, so none past that is kept.
    while (entries.size >= ENTRIES_MAX) {
      let first: string | undefined
      for (const [did, x] of entries) if (x.waiters.size === 0) { first = did; break }
      if (first === undefined) break
      forgetEntry(entries.get(first)!, new ReachLeft('the machine is no longer tracked'))
      entries.delete(first)
    }
  }

  function delayOf(step: number, e: Entry): number {
    const q = sched.quickMs.length
    if (step < q) return sched.quickMs[step]
    if (step < q + sched.minuteTries) return sched.minuteMs
    if (e.how === 'lost') return Math.min(sched.slowMs * 2 ** Math.min(step - q - sched.minuteTries, 10), sched.slowLostMaxMs)
    return sched.slowMs
  }

  const ordered = (e: Entry): Array<Waiter<unknown>> => {
    const front = deps.front?.() ?? null
    return [...e.waiters.values()].filter((x) => !x.settled && !x.parked).sort((a, b) => (a.w.id === front ? -1 : b.w.id === front ? 1 : a.order - b.order))
  }

  /** Something waits that the owner tries for: a wait that is not parked alone. A machine whose only waits are parked is tried for nobody. */
  const hasLive = (e: Entry): boolean => {
    for (const x of e.waiters.values()) if (!x.settled && !x.parked) return true
    return false
  }

  // ── settling a wait ────────────────────────────────────────────────────────

  function drop(e: Entry, wt: Waiter<unknown>): void {
    wt.settled = true
    if (e.waiters.get(wt.w.id) === wt) e.waiters.delete(wt.w.id)
    if (byWaiter.get(wt.w.id) === e.did) byWaiter.delete(wt.w.id)
    // The last wait the owner tries for is over, however it ended (a tab that left, a round that settled it, a final answer): a look owed
    // to waits is owed to nobody, and the next tab to drop on this machine does not find one due. A wait parked alone is owed none.
    if (!hasLive(e)) e.extraAt = null
  }
  function resolveWait(e: Entry, wt: Waiter<unknown>, c: unknown): void {
    if (wt.settled) { try { wt.w.discard?.(c as never) } catch { /* closed */ } return }
    drop(e, wt)
    wt.resolve(c)
  }
  function rejectWait(e: Entry, wt: Waiter<unknown>, err: unknown): void {
    if (wt.settled) return
    drop(e, wt)
    wt.reject(err)
  }

  // ── the entry's state ──────────────────────────────────────────────────────

  /** A try of the machine succeeded: this computer's address towards it is remembered by the caller (PR 6), when it differs. */
  function up(did: string): void {
    try { deps.succeeded?.(did) } catch { /* the record's own */ }
  }

  /** The ping and the address read of this outage settle nothing from now on (it ended, the wait left, the machine was removed, the app quits). */
  function endAround(e: Entry): void {
    e.aroundGen += 1
    if (e.around) {
      try { e.around.abort() } catch { /* settled */ }
      e.around = null
    }
  }

  /** The outage is over (the machine answered, or nothing waits for it): what its ping and its address read found goes with it. */
  function endOutage(e: Entry): void {
    endAround(e)
    e.pinged = null
    e.from = null
    e.pingOwed = false
    e.addrOwed = false
  }

  /** The outage's first silent try, and the first after a change of this computer's network, ask for one ping and one read of this computer's address. */
  function askAround(e: Entry, how: ReachState): void {
    if (stopped || sleeping) return
    const readAddress = e.addrOwed && (how === 'silent' || how === 'refused') && deps.address !== undefined
    const echo = e.pingOwed && how === 'silent' && deps.ping !== undefined
    if (!readAddress && !echo) return
    const ac = e.around ?? new AbortController()
    e.around = ac
    const gen = e.aroundGen
    const settled = (): boolean => gen !== e.aroundGen || ac.signal.aborted || stopped
    if (readAddress) {
      e.addrOwed = false
      void Promise.resolve().then(() => deps.address!(e.did, ac.signal)).then((a) => {
        if (settled()) return
        // What the hook gives is read strictly: a value that is no address is no reading, and says nothing.
        e.from = a && isIpAddressText(a.now) && (a.was === null || isIpAddressText(a.was)) ? { now: a.now, was: a.was } : null
        notify()
      }).catch(() => { if (!settled()) { e.from = null; notify() } })
    }
    if (echo) {
      e.pingOwed = false
      void Promise.resolve().then(() => deps.ping!(e.did, ac.signal)).then((answer) => {
        // null: nothing was decided (a ping that could not run, a cut): the word the try had stays.
        if (settled() || answer === null || typeof answer !== 'boolean') return
        e.pinged = answer
        if (e.how === 'silent' || e.how === 'ping') {
          e.how = answer ? 'ping' : 'silent'
          sayHow(e)
        }
        notify()
      }).catch(() => { /* a ping that failed to start decides nothing */ })
    }
  }

  /** The log says how far the last try got once for each change (the machine's name only, never an address). */
  function sayHow(e: Entry): void {
    const how = e.how
    if (how === null || e.loggedHow === how) return
    e.loggedHow = how
    log(`[remote-helper] ${deps.label(e.did)}: not reached${REACH_WORDS[how] ? ` (${REACH_WORDS[how]})` : ''}; ${e.waiters.size} waiting`)
  }

  /**
   * A new outage begins (the machine was up, or the tries had stopped at Needs Check and a press starts them again): it is owed one ping and
   * one read of this computer's address at its first silent try; what the last outage found is let go of.
   */
  function beginOutage(e: Entry): void {
    endAround(e)
    e.pinged = null
    e.from = null
    e.pingOwed = true
    e.addrOwed = true
  }

  function enterOut(e: Entry, how: ReachState): void {
    const t = now()
    if (e.mode !== 'out') {
      beginOutage(e)
      // The quick part starts afresh only when the last link there had held for a minute; one that comes and goes goes on where it was.
      const recent = e.lastUpAt !== null && t - e.lastUpAt < REACH_LINK_HELD_MS
      e.mode = 'out'
      e.step = recent ? e.upStep : 0
      e.quickSaid = e.step >= sched.quickMs.length
      e.minuteSaid = e.step >= sched.quickMs.length + sched.minuteTries
      e.givenUpSaid = false
      e.loggedHow = null
      if (e.nextAt === null) e.nextAt = t
    }
    // A try that heard nothing, in an outage whose one ping was answered, reads Ping only still: the ping is not asked again on a timed try.
    e.how = how === 'silent' && e.pinged === true ? 'ping' : how
    sayHow(e)
    // An outage that carries on from an earlier one (a link that came and went) is past its quick part from its first miss: the tabs
    // that wait are told, as one that drops into an outage that is on is (wait). The log has said it for this machine already.
    if (e.quickSaid) sayQuickEnded(e)
  }

  /** A link to the machine is up: when the last one had held for a minute, the next drop starts the quick part afresh. */
  function noteLinkUp(e: Entry, t: number): void {
    if (e.mode !== 'out' && (e.lastUpAt === null || t - e.lastUpAt >= REACH_LINK_HELD_MS)) e.upStep = 0
    e.lastUpAt = t
  }

  function recover(e: Entry): void {
    const t = now()
    const was = e.mode
    e.mode = 'up'
    e.how = null
    e.loggedHow = null
    e.lastUpAt = t
    e.upStep = e.step
    e.nextAt = null
    endOutage(e)
    // A look owed to a wait that no look could settle yet (one that began too early) stays owed.
    if (!hasLive(e)) e.extraAt = null
    e.helperRun = 0
    if (was === 'out') log(`[remote-helper] ${deps.label(e.did)}: reached again`)
    rearm()
  }

  /** After a try that did not reach: the next scheduled try is counted from now; the quick part ending is said once. */
  function advance(e: Entry): void {
    const d = delayOf(e.step, e)
    e.stepLen = d
    e.nextAt = e.lastTryEnd + d
    const q = sched.quickMs.length
    if (e.step >= q && !e.quickSaid) {
      e.quickSaid = true
      log(`[remote-helper] ${deps.label(e.did)}: still not reached after its quick tries; tried every minute from now`)
      sayQuickEnded(e)
    }
    if (e.step >= q + sched.minuteTries && !e.minuteSaid) {
      e.minuteSaid = true
      log(`[remote-helper] ${deps.label(e.did)}: still not reached; tried every ${Math.round(sched.slowMs / 60_000)} minutes from now`)
    }
    e.step += 1
  }

  /** The quick tries are over: a kept tab says it waits, and the Services card is told once. */
  function sayQuickEnded(e: Entry): void {
    let kept = false
    for (const wt of e.waiters.values()) {
      if (!wt.w.kept || wt.settled || wt.slowedSaid || wt.w.lookOnly === true) continue
      kept = true
      wt.slowedSaid = true
      try { wt.w.slowed?.() } catch { /* the tab's own */ }
    }
    if (kept && !e.givenUpSaid) {
      e.givenUpSaid = true
      try { deps.givenUp(e.did) } catch { /* the card's own */ }
    }
  }

  /** Not-kept waiters count a failed try each; one whose quick times are spent ends as it always has. */
  function countTry(e: Entry, why: string): void {
    for (const wt of [...e.waiters.values()]) {
      if (wt.w.kept || wt.settled) continue
      // A try that ended before the tab's own time came (the machine's own schedule, an asker's look) is not one of its tries.
      if (wt.dueAt > e.lastTryEnd) continue
      wt.tries += 1
      if (wt.tries > sched.quickMs.length) {
        try { deps.givenUp(e.did) } catch { /* the card's own */ }
        rejectWait(e, wt, wt.w.spent?.(why) ?? (wt.lastError instanceof Error ? wt.lastError : new Error(why)))
      } else wt.dueAt = e.lastTryEnd + sched.quickMs[wt.tries - 1] // from the end of the try, as the machine's own step is
    }
  }

  function finalAnswer(e: Entry, how: ReachState, cause?: unknown): void {
    e.mode = 'needs-check'
    e.how = how
    e.nextAt = null
    e.extraAt = null
    log(`[remote-helper] ${deps.label(e.did)}: stopped trying (${how === 'helper' ? 'its session helper did not run' : 'a final answer'}); it needs a Check`)
    // A wait that stays is parked: no more tries by itself, and a press, a Check that passed, a link or a list that answered goes on.
    for (const wt of [...e.waiters.values()]) if (wt.w.stays !== true) rejectWait(e, wt, wt.w.final(how, cause ?? wt.lastError))
    rearm()
  }

  /** An entry the timer serves: something waits that is tried for, and the machine is out or a look is owed. */
  function active(e: Entry): boolean {
    return hasLive(e) && (e.mode === 'out' || e.extraAt !== null) && !busy(e)
  }

  /** A try is under way for it: it arms the timer again itself when it ends, so the timer has nothing to wake it for. */
  function busy(e: Entry): boolean {
    return e.flight !== null || e.attaching
  }

  function dueOf(e: Entry): number {
    let due = Math.min(e.nextAt ?? Infinity, e.extraAt ?? Infinity)
    for (const wt of e.waiters.values()) if (!wt.w.kept && !wt.settled) due = Math.min(due, wt.dueAt)
    return due
  }

  // ── the one timer ──────────────────────────────────────────────────────────

  function rearm(): void {
    if (stopped) return
    let due = Infinity
    for (const e of entries.values()) {
      // THE RULE, held here for every entry: a tab that waits has a try open, a look owed or a time on the clock; one left with none is owed a look now.
      if (hasLive(e) && e.mode === 'up' && !busy(e) && e.extraAt === null) owe(e, now())
      if (active(e)) due = Math.min(due, dueOf(e))
    }
    if (due === Infinity) {
      if (timer !== undefined) { clock.clearTimer(timer); timer = undefined }
      notify()
      return
    }
    const t = now()
    // While the PC goes to sleep nothing is tried (a try opened now would be cut as it sleeps); the timer stays, a minute off.
    const at = sleeping ? t + REACH_TIMER_MAX_MS : Math.min(due, t + REACH_TIMER_MAX_MS)
    if (timer !== undefined) clock.clearTimer(timer)
    if (lastSig === null) lastSig = safeAddresses()
    timerAt = Math.max(at, t)
    timer = clock.setTimer(onFire, Math.max(0, at - t))
    notify()
  }

  /** The window's words may have changed: told after every re-arm, and the one that listens compares (reach-push.ts). */
  function notify(): void {
    try { deps.changed?.() } catch { /* the window's own */ }
  }

  function safeAddresses(): string {
    try { return deps.addresses() } catch { return '' }
  }

  function onFire(): void {
    timer = undefined
    if (stopped) return
    // The first firing after a suspend ends the sleep, whether or not a resume came: nothing can stop for good in silence.
    sleeping = false
    const t = now()
    // A firing more than a minute late is a wake: this computer slept (or the clock jumped).
    if (t - timerAt > REACH_TIMER_MAX_MS) wake(t)
    const sig = safeAddresses()
    const changed = lastSig !== null && sig !== lastSig
    lastSig = sig
    for (const e of [...entries.values()]) {
      if (!active(e)) continue
      // A remaining wait is never longer than its step's own length, so a clock set back cannot stretch it.
      if (e.nextAt !== null && e.nextAt - t > e.stepLen) e.nextAt = t + e.stepLen
      if (changed) {
        requestExtra(e)
        // A change of this computer's network is one more ping and one more read of its address, at the next try that hears nothing.
        if (e.mode === 'out') { e.pingOwed = true; e.addrOwed = true }
      }
      if (dueOf(e) <= t && !busy(e)) void runTry(e)
    }
    rearm()
  }

  function wake(t: number): void {
    if (t - lastWake < WAKE_ONE_MS) return
    lastWake = t
    for (const e of entries.values()) {
      if (e.mode !== 'out') continue
      e.step = 0
      e.stepLen = sched.quickMs[0]
      e.nextAt = t
      e.extraAt = null
      e.quickSaid = false
      e.minuteSaid = false
      e.givenUpSaid = false
      for (const wt of e.waiters.values()) { wt.slowedSaid = false; wt.own = 0; wt.refused = 0; if (!wt.w.kept) wt.tries = 0; wt.dueAt = t }
    }
  }

  /** A change of addresses, a link or a Check that succeeded: one try, the schedule unmoved, at least 10 s after the last try ended. */
  function requestExtra(e: Entry): void {
    const t = now()
    const at = Math.max(t, e.lastTryEnd + REACH_EXTRA_GAP_MS)
    // A try due by the schedule before that serves as this one.
    if (e.nextAt !== null && e.nextAt <= at) return
    if (e.extraAt === null || at < e.extraAt) e.extraAt = at
  }

  // ── one try: a look, then the attaches it allows ───────────────────────────

  /** One look and what follows. A caller makes sure none is in flight first (the timer by busy(), ask by its own check). */
  function runTry(e: Entry, askers = 0): Promise<void> {
    const startedAt = now()
    const scheduled = e.nextAt !== null && startedAt >= e.nextAt
    if (e.extraAt !== null && e.extraAt <= startedAt) e.extraAt = null
    const ac = new AbortController()
    const flight: Flight = { ac, startedAt, askers, dead: false, stale: false, look: null, done: Promise.resolve() }
    e.flight = flight
    e.lastLookAt = startedAt
    flight.done = (async () => {
      let look: ReachLook | null
      try {
        look = await deps.look(e.did, ac.signal)
      } catch (err) {
        look = { listing: { ok: false, why: (err as Error).message } }
      }
      e.lastLookAt = now() // a look that was cut counts as one that was made: the machine was asked
      if (e.flight === flight) e.flight = null
      if (flight.dead || stopped) return
      flight.look = look // every asker that joined is answered by it, whatever became of the entry meanwhile
      if (!look) { forgetEntry(e, new ReachLeft('the machine is no longer known', true)); return }
      e.lastTryEnd = now()
      // A list that answered proves the sign-in works, as a link that came up does (linked): a machine that needed a Check is let go of.
      // One that failed, or was cut (a dead look returns above), lets go of nothing.
      if (look.listing.ok && e.mode === 'needs-check') releaseCheck(e, 'a list answered')
      e.answer = flight.stale ? null : { startedAt, endedAt: e.lastTryEnd, look }
      // A run of attaches is open: it settles the waits. A look made beside it answers its askers only, and no second run starts.
      if (e.attaching) {
        if (look.listing.ok) { try { deps.reached?.(e.did, { listing: look.listing, startedAt }) } catch { /* the record's own */ } up(e.did) }
        return
      }
      await afterLook(e, look, startedAt, scheduled)
    })().catch((err: unknown) => { log(`[remote-helper] ${deps.label(e.did)}: a try failed inside the owner (${(err as Error).message})`) }).then(() => { rearm() })
    return flight.done
  }

  async function afterLook(e: Entry, look: ReachLook, startedAt: number, scheduled: boolean): Promise<void> {
    const l = look.listing
    // Asked about and nothing waits that is tried for (a wait parked alone is not): the answer is the asker's, and the entry keeps the news only.
    if (!hasLive(e)) {
      if (l.ok) { try { deps.reached?.(e.did, { listing: l, startedAt }) } catch { /* the record's own */ } up(e.did) }
      return
    }
    if (l.ok) {
      try { deps.reached?.(e.did, { listing: l, startedAt }) } catch { /* the record's own */ }
      up(e.did)
      e.helperRun = 0
      endOfRound(e, await attachRun(e, () => settleRound(e, l, startedAt)))
      return
    }
    if (l.how !== undefined) {
      // With the look's own word of what a sign-in was not given (kept.ts), as an attempt's error carries it.
      if (isFinalReach(l.how)) { finalAnswer(e, l.how, Object.assign(new Error(l.why), { missed: l.missed })); return }
      missed(e, l.how, l.why, scheduled)
      return
    }
    // The machine answered and its helper did not run.
    e.helperRun += 1
    if (e.helperRun >= REACH_HELPER_TRIES) { finalAnswer(e, 'helper', new Error(l.why)); return }
    missed(e, 'helper', l.why, scheduled, false)
    // For a tab that is not kept a look says one thing: the machine answers.
    await attachRun(e, () => settleRound(e, null, startedAt, true))
    if (!hasLive(e) && e.mode === 'out') recover(e)
    else rearm()
  }

  /**
   * A try that did not reach, or reached a helper that did not run. `countNotKept`: the try is one of the quick tries of each tab
   * that is not kept; false when the machine answered (a helper that did not run), so those tabs make their own attach first and
   * count it only if that fails.
   */
  function missed(e: Entry, how: ReachState, why: string, scheduled: boolean, countNotKept = true): void {
    enterOut(e, how)
    askAround(e, how)
    if (countNotKept) {
      for (const wt of e.waiters.values()) wt.own = 0 // not reached: a tab's failures of its own in a row (counted while it answers) start again
      countTry(e, why)
    }
    // Every wait that was out ended with its own tries spent (tabs that are not kept), or is parked alone: nothing is tried.
    if (!hasLive(e)) { quiet(e); return }
    if (scheduled || e.nextAt === null || e.nextAt <= e.lastTryEnd) advance(e)
    rearm()
  }

  /** The machine is out and nothing waits for it any more: no tries, no timer. */
  function quiet(e: Entry): void {
    e.mode = 'up'
    e.how = null
    e.loggedHow = null
    e.nextAt = null
    e.extraAt = null
    e.lastUpAt = null
    endOutage(e)
    rearm()
  }

  /** What follows a round that listed: the machine is up unless a failed attach said otherwise (it scheduled the next try itself). */
  function endOfRound(e: Entry, result: 'ok' | 'failed' | 'aborted'): void {
    if (result === 'aborted') return
    if (result === 'failed') { rearm(); return }
    if (e.mode === 'out') recover(e)
    else rearm()
  }

  /**
   * The machine's one run of attaches: at most one at a time, whatever asked for it, and never let go of while its attach is open. A tab
   * that leaves, a machine removed or a Restart end the WAIT at once; the attach they had open ends on its own, and the next tab is
   * attached after it. Its end arms the timer.
   */
  async function attachRun<T>(e: Entry, body: () => Promise<T>): Promise<T> {
    e.attaching = true
    try { return await body() } finally { e.attaching = false; rearm() }
  }

  /**
   * The waiters of a machine that answered, in order (the tab in front first, then as they dropped), one attach at a time (a
   * machine's sshd limits logins at once), inside a run (attachRun). `listing` null: no list to read (an attempt of the first waiter
   * succeeded, or the look reached a helper that did not run): kept waiters attach by their own attempt, or wait for the next look.
   */
  async function settleRound(e: Entry, listing: Extract<KeptListing, { ok: true }> | null, startedAt: number, notKeptOnly = false): Promise<'ok' | 'failed' | 'aborted'> {
    const tried = new Set<Waiter<unknown>>()
    let lookAgain = false
    for (;;) {
      if (stopped) return 'aborted'
      const wt = ordered(e).find((x) => !tried.has(x) && (!notKeptOnly || !x.w.kept || x.w.byAnswer === true))
      if (!wt) break
      tried.add(wt)
      // A look-only wait has nothing to attach: with no list to read it is owed a look, and it is never handed to its own attempt.
      if (wt.w.lookOnly === true && !listing) { lookAgain = true; continue }
      if (wt.w.kept && wt.w.byAnswer !== true && listing) {
        const rec = listing.sessions.find((s) => s.session === wt.w.sid)
        if (!rec || !attachable(rec)) {
          // Not listed settles a wait only when the look began after the wait did and after its session was launched or last attached.
          if (startedAt >= Math.max(wt.since, wt.w.launchedAt())) rejectWait(e, wt, wt.w.gone())
          else lookAgain = true
          continue
        }
        // Listed: that is all a look-only wait asks. No attach, so no link is counted as having come up.
        if (wt.w.lookOnly === true) { resolveWait(e, wt, undefined); continue }
      }
      const r = await attemptFor(e, wt)
      if (r === 'stop') return stopped ? 'aborted' : 'failed'
    }
    if (lookAgain && hasLive(e)) {
      // The owner looks again at once; one that is needed again and again waits REACH_EXTRA_GAP_MS between, so no reading of the
      // clock can make it a loop.
      e.repeats += 1
      owe(e, e.repeats === 1 ? now() : now() + REACH_EXTRA_GAP_MS)
    } else e.repeats = 0
    return 'ok'
  }

  const attachable = holderAttachable

  /** A look is owed at `at` (or sooner, if one is owed already). */
  function owe(e: Entry, at: number): void {
    if (e.extraAt === null || at < e.extraAt) e.extraAt = at
  }

  /**
   * An attach that failed on the tab's own account (its container stopped, its holder said no hello) says nothing of the machine:
   * the machine answered. It counts for that tab alone, and the round goes on with the others. A tab its machine keeps is parked
   * alone at the third in a row (REACH_ATTACH_TRIES): it stays (its wait is not ended, so its terminal neither exits nor stands in
   * no list), nothing is tried for it by itself, and the machine is not marked; a press, a Check that passed or a link that came
   * up goes on from there (unpark). One that does not stay ends with its own final answer. A tab that is not kept counts one of its
   * own quick tries and ends as it always did when they are spent. The tab's next attach is owed a look at its own quick time. An
   * attempt made before that time came (a round for the others) is not one of the tab's tries.
   */
  function ownFailure(e: Entry, wt: Waiter<unknown>, err: unknown, began: number): void {
    if (wt.dueAt <= began) {
      if (wt.w.kept) {
        wt.own += 1
        if (wt.own >= REACH_ATTACH_TRIES) {
          if (wt.w.stays === true) { park(e, wt); return }
          rejectWait(e, wt, wt.w.final('helper', err))
          return
        }
      } else {
        wt.tries += 1
        if (wt.tries > sched.quickMs.length) {
          try { deps.givenUp(e.did) } catch { /* the card's own */ }
          rejectWait(e, wt, wt.w.spent?.((err as Error).message) ?? (err instanceof Error ? err : new Error(String(err))))
          return
        }
      }
      const n = wt.w.kept ? wt.own : wt.tries
      wt.dueAt = now() + sched.quickMs[Math.min(n, sched.quickMs.length) - 1]
    }
    owe(e, wt.dueAt)
  }

  /**
   * One waiter's own attempt. 'ok', 'gone', 'own' and 'left' go on with the round; 'stop' ends it (the machine was lost again, a final
   * answer, or the entry's waits are all over). 'left': the wait was left while its attempt was open, and the entry has other
   * waits: what the attempt answered settles nobody, and the others are owed a look.
   */
  async function attemptFor(e: Entry, wt: Waiter<unknown>): Promise<'ok' | 'gone' | 'own' | 'left' | 'stop'> {
    let c: unknown
    const began = now()
    try {
      c = await wt.w.attempt()
    } catch (err) {
      // A late failure of a wait that was left, or of a machine forgotten, settles nobody.
      if (wt.settled || stopped) return wt.settled && !stopped ? 'left' : 'stop'
      wt.lastError = err
      const f = wt.w.classify(err)
      e.lastTryEnd = now()
      switch (f.kind) {
        case 'gone':
          rejectWait(e, wt, err)
          return 'gone'
        case 'final':
          finalAnswer(e, f.how, err)
          return 'stop'
        case 'machine':
          // A link that drops again during a round is a failed try and ends the round.
          missed(e, f.how, (err as Error).message, true)
          return 'stop'
        case 'helper':
          wt.refused += 1
          e.helperRun += 1
          // The third refusal in a row for this tab stops it, whatever the machine's list answered between: a look that lists resets the
          // machine's count (helperRun), never the tab's own.
          if (e.helperRun >= REACH_HELPER_TRIES || wt.refused >= REACH_HELPER_TRIES) { finalAnswer(e, 'helper', err); return 'stop' }
          missed(e, 'helper', (err as Error).message, true)
          return 'stop'
        case 'attach':
          // The tab's own account: the machine answered. It is counted for the tab alone and the round goes on with the others.
          ownFailure(e, wt, err, began)
          return 'own'
      }
    }
    if (wt.settled || stopped) {
      try { wt.w.discard?.(c as never) } catch { /* closed */ }
      return wt.settled && !stopped ? 'left' : 'stop'
    }
    e.helperRun = 0
    noteLinkUp(e, now())
    resolveWait(e, wt, c)
    if (e.mode === 'out' && !hasLive(e)) recover(e)
    return 'ok'
  }

  /** A kept tab that stays is parked alone: it waits on, untried, and its machine is not marked. Said once in the log. */
  function park(e: Entry, wt: Waiter<unknown>): void {
    wt.parked = true
    log(`[remote-helper] ${deps.label(e.did)}: a tab's attach failed ${wt.own} times in a row while the machine answers; it is not tried by itself until a press, a Check or a link`)
    rearm()
  }

  /** The tabs of a machine parked alone go on: a press, a Check that passed or a link that came up. Their own count starts again. */
  function unpark(e: Entry, t: number): boolean {
    let any = false
    for (const wt of e.waiters.values()) {
      if (!wt.parked) continue
      wt.parked = false
      wt.own = 0
      wt.dueAt = t
      any = true
    }
    return any
  }

  /** The first dropped tab's own attempt is the machine's first try; the tabs that drop meanwhile wait for its result. */
  function firstTry(e: Entry, wt: Waiter<unknown>): void {
    void attachRun(e, async () => {
      const r = await attemptFor(e, wt)
      if (r === 'stop') return // the machine was lost (the waiters counted it a try), a final answer, or the app is quitting
      // The machine answered: the tabs that waited for this result attach in their turn. After a refusal, a failure that says nothing
      // of the machine, or a tab that left while its attach was open (no result), they are owed a look.
      if (r === 'gone' || r === 'own' || r === 'left') { if (hasLive(e)) owe(e, now()) } else await settleRound(e, null, now())
    }).catch((err: unknown) => { log(`[remote-helper] ${deps.label(e.did)}: a first try failed inside the owner (${(err as Error).message})`) })
  }

  // ── the API ────────────────────────────────────────────────────────────────

  function wait<C>(w: ReachWaiter<C>, o: { overBudget?: boolean; pressed?: boolean } = {}): Promise<C> {
    if (stopped) return Promise.reject(new ReachLeft('the app is quitting'))
    const e = entryOf(w.did)
    return new Promise<C>((resolve, reject) => {
      const before = byWaiter.get(w.id)
      const was = before === undefined ? undefined : entries.get(before)
      const stale = was?.waiters.get(w.id)
      if (was && stale) { rejectWait(was, stale, new ReachLeft('a newer wait of the tab took its place')); if (was !== e) leftOver(was) }
      const wt: Waiter<unknown> = { w: w as ReachWaiter<unknown>, since: now(), order: ++seq, settled: false, resolve: resolve as (c: unknown) => void, reject, tries: 0, own: 0, parked: false, refused: 0, dueAt: now(), lastError: undefined, slowedSaid: false }
      e.waiters.set(w.id, wt)
      byWaiter.set(w.id, e.did)
      if (e.mode === 'needs-check') {
        // A wait that stays is parked at once (no tries); any other ends with the final answer it would have got.
        if (w.stays === true) { rearm(); return }
        rejectWait(e, wt, w.final(e.how ?? 'lost'))
        return
      }
      if (e.mode === 'out') {
        // A tab that drops into an outage that is on: the quick part has been said already, or is still to come.
        if (e.quickSaid) { wt.slowedSaid = true; if (w.kept) { try { w.slowed?.() } catch { /* the tab's own */ } } }
        if (!w.kept) { wt.dueAt = now(); e.extraAt = Math.min(e.extraAt ?? Infinity, now()) }
        rearm()
        return
      }
      if (o.overBudget === true) {
        // The tab's own budget for the minute is spent: it waits for the schedule, at the minute step at the soonest.
        enterOut(e, 'lost')
        e.step = Math.max(e.step, sched.quickMs.length)
        e.lastTryEnd = now()
        advance(e)
        sayQuickEnded(e)
        rearm()
        return
      }
      if (e.attaching) return // the run in flight comes to this tab in its turn, or owes it a look as it ends
      // A look-only wait (a card) has no attempt to make first, and it joins the machine's one look: an answer under 10 s old that lists its
      // session settles it Ready (a card is never Ended from an old answer: only a look that began after the wait can say that); else a
      // look is owed, but never sooner than 10 s after the machine's last look (one in flight now settles it itself, or owes the next).
      if (w.lookOnly === true) {
        if (o.pressed === true) { owe(e, now()); rearm(); return }
        const a = e.answer
        const l = a !== null && now() - a.endedAt < REACH_ANSWER_FRESH_MS ? a.look.listing : null
        const rec = l !== null && l.ok ? l.sessions.find((s) => s.session === w.sid) : undefined
        if (rec !== undefined && attachable(rec)) { resolveWait(e, wt, undefined); rearm(); return }
        if (e.flight === null) owe(e, Math.max(now(), e.lastLookAt + REACH_EXTRA_GAP_MS))
        rearm()
        return
      }
      firstTry(e, wt)
    })
  }

  function leave(id: string): void {
    const did = byWaiter.get(id)
    const e = did === undefined ? undefined : entries.get(did)
    if (!e) return
    const wt = e.waiters.get(id)
    if (!wt) { byWaiter.delete(id); return }
    rejectWait(e, wt, new ReachLeft())
    leftOver(e)
  }

  /** With the last waiter gone (or parked alone) the look in flight is aborted (unless an asker shares it), the entry's news is let go of and the timer cleared. */
  function leftOver(e: Entry): void {
    if (hasLive(e)) return
    if (e.flight && e.flight.askers === 0) { e.flight.dead = true; e.flight.ac.abort(); e.flight = null }
    e.extraAt = null // a look owed to a wait that is over is owed to nobody, whatever the machine's mode
    if (e.mode === 'out') {
      log(`[remote-helper] ${deps.label(e.did)}: nothing waits for it any more; its tries stopped`)
      Object.assign(e, { mode: 'up', how: null, loggedHow: null, nextAt: null, lastUpAt: null })
      endOutage(e)
    }
    rearm()
  }

  function forgetEntry(e: Entry, why: Error): void {
    endAround(e)
    for (const wt of [...e.waiters.values()]) rejectWait(e, wt, why)
    if (e.flight) { e.flight.dead = true; e.flight.ac.abort(); e.flight = null }
    // An attach is open: the entry stays, as a machine nothing is known of, until it ends (no second attach opens beside it).
    if (e.attaching && !stopped) Object.assign(e, { mode: 'up', how: null, nextAt: null, extraAt: null, answer: null, lastUpAt: null, helperRun: 0, repeats: 0 })
    else entries.delete(e.did)
    rearm()
  }

  function forget(did: string): void {
    const e = entries.get(did)
    if (e) forgetEntry(e, new ReachLeft('the machine was removed', true))
  }

  async function ask(did: string): Promise<ReachLook | null> {
    if (stopped) return null
    const e = entryOf(did)
    const t0 = now()
    // A look made before the machine was changed is not this asker's: it waits for it to end, and looks itself.
    while (e.flight?.stale) await e.flight.done
    if (e.flight) {
      const f = e.flight
      f.askers += 1
      await f.done
      return f.look
    }
    if (e.answer && t0 - e.answer.endedAt < REACH_ANSWER_FRESH_MS) return e.answer.look
    const own = runTry(e, 1)
    // The look it just made (runTry sets it before it returns).
    const f = e.flight as Flight | null
    await own
    return f ? f.look : null
  }

  function stale(did: string): void {
    const e = entries.get(did)
    if (!e) return
    e.answer = null
    if (e.flight) e.flight.stale = true
  }

  /** A machine that needed a Check is let go of: something proved that it answers and signs in (a link, a Check, a list). */
  function releaseCheck(e: Entry, how: string): void {
    e.mode = 'up'
    e.how = null
    e.loggedHow = null
    e.helperRun = 0
    log(`[remote-helper] ${deps.label(e.did)}: ${how}; its tries are let go of`)
  }

  function linked(did: string, how = 'a link came up'): void {
    // A success whether or not the machine was out: this computer's address towards it is remembered (PR 6).
    up(did)
    const e = entries.get(did)
    if (!e) return
    // A link that came up is proof that the machine answers and signs in: what stopped the tries is old, a Check or not.
    if (e.mode === 'needs-check') releaseCheck(e, how)
    // So is a tab parked alone: it is tried again, from a count of its own that starts afresh.
    unpark(e, now())
    noteLinkUp(e, now())
    if (e.mode === 'out' && hasLive(e) && !e.attaching) requestExtra(e)
    rearm()
  }

  function checked(did: string): void {
    linked(did, 'a Check passed')
  }

  function press(did: string): void {
    const e = entries.get(did)
    if (!e) return
    const t = now()
    // A tab parked alone goes on now: a machine that answers is owed a look at once (rearm), one that is out is tried now (below).
    const unparked = unpark(e, t)
    if (e.mode === 'needs-check') {
      e.mode = e.waiters.size > 0 ? 'out' : 'up'
      e.helperRun = 0
      // The tries it starts again are a new outage's: they are owed their one ping and one read, as enterOut's are (a press never reaches enterOut's new-outage branch).
      if (e.mode === 'out') beginOutage(e)
      // With nothing waiting the machine is not held as out any more: the word of the final answer that stopped it goes with the stop (how is the sign that a machine is out).
      else { e.how = null; e.loggedHow = null }
    }
    if (e.mode !== 'out') { if (unparked) rearm(); return }
    e.step = 0
    e.stepLen = sched.quickMs[0]
    e.nextAt = t
    e.quickSaid = false
    e.minuteSaid = false
    e.extraAt = null
    for (const wt of e.waiters.values()) { wt.slowedSaid = false; wt.own = 0; wt.refused = 0; if (!wt.w.kept) wt.tries = 0; wt.dueAt = t }
    rearm()
  }

  function suspend(): void {
    sleeping = true
    // The askers that joined a look cut now are answered "not reached", never left to look for themselves.
    // A ping or an address read in flight is cut as well, and decides nothing: what an earlier one found stays.
    for (const e of entries.values()) endAround(e)
    for (const e of entries.values()) if (e.flight) { e.flight.look = { listing: { ok: false, why: 'the look was cut as this computer went to sleep', how: 'lost' } }; e.flight.dead = true; e.flight.ac.abort(); e.flight = null }
    rearm()
  }

  function resume(): void {
    sleeping = false
    wake(now())
    rearm()
  }

  function stop(): void {
    stopped = true
    for (const e of [...entries.values()]) forgetEntry(e, new ReachLeft('the app is quitting'))
    if (timer !== undefined) { clock.clearTimer(timer); timer = undefined }
  }

  return {
    now,
    wait,
    leave,
    forget,
    parked: () => {
      const out: string[] = []
      for (const e of entries.values()) for (const wt of e.waiters.values()) if (wt.parked && !wt.settled) out.push(wt.w.id)
      return out
    },
    ask,
    stale,
    linked,
    checked,
    press,
    suspend,
    resume,
    stop,
    snapshot: () => {
      let waiters = 0
      let flights = 0
      for (const e of entries.values()) { waiters += e.waiters.size; if (e.flight) flights += 1 }
      return { entries: entries.size, waiters, timers: timer === undefined ? 0 : 1, flights }
    },
    machines: () => {
      const out: ReachMachineView[] = []
      for (const e of entries.values()) {
        if (e.waiters.size === 0 && e.mode === 'up') continue
        const f = e.from
        const hint = e.mode === 'out' && (e.how === 'silent' || e.how === 'refused' || e.how === 'ping') && f !== null && f.was !== null && !sameAddress(f.was, f.now)
        out.push({ did: e.did, mode: e.mode, how: e.how, quick: e.step < sched.quickMs.length, nextAt: e.nextAt, waiting: e.waiters.size, busy: busy(e), ...(hint ? { changed: { was: f.was as string, now: f.now } } : {}) })
      }
      return out
    },
    stateOf: (did) => {
      const e = entries.get(did)
      if (!e) return null
      const due = dueOf(e)
      return { mode: e.mode, how: e.how, step: e.step, nextAt: e.nextAt, waiting: e.waiters.size, busy: busy(e), dueAt: due === Infinity ? null : due }
    },
  }
}
