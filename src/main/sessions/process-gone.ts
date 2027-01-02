/**
 * The process-gone point (plan S2.5.2).
 *
 * Before it, up to six listeners sat on one process's exit, each added by a
 * different function at a different time, and a kill started up to three 6 s
 * timers. Now what waits on a process's end is written to its end record in
 * the session directory (ProcessEnd), ONE exit listener per process walks the
 * process-gone rows of the release table (release-table.ts) around the
 * session's end, and ONE grace timer per ended run walks the rows that have a
 * grace, once; the exit that comes after the grace finds them done.
 *
 * Every row acts on THAT process's record, never by session id: an old run's
 * exit cannot close the new run's window or let go of its lease.
 *
 * As before, a listener that cannot be added makes each waiter do what it did
 * then (the folder and the run-ended settle settle at once, the lease is let
 * go of at once, the early-exit check is not armed; the session's own exit
 * point and a quit's wait throw to their caller), and a waiter armed after the
 * exit was walked is never reached by it (a listener added to a process that
 * already ended never ran): only the grace reaches what has one. The grace
 * outlives the exit while a waiter with one is still there: a killed run's
 * window closer that the exit did not run (no session's exit point armed)
 * still closes at the grace, as before.
 *
 * The walked exit also tells the session directory (runGone): the run's
 * `ended` is true, and a run that is not its session's any more leaves its
 * record's `ending`. The grace makes the run's `ended` false; the run stays
 * ending until its exit is walked, or until the process table says it is gone
 * (S2.6 H2, below).
 *
 * S2.6 H2: every killed run has a grace, and at it, when its session's exit
 * point is armed and its exit was not walked, the process table is asked
 * (process-alive.ts, signal 0). Gone: the exit point is reached now, with no
 * exit code (the session's end, or a stale or parked exit, as at an exit).
 * Still there: asked again every GONE_RECHECK_MS, GONE_RECHECKS times, then
 * one line names what stays held until its exit. Gone, the run leaves its
 * record's `ending` then (runGone), as at a walked exit. A pid of 0 (a helper tab's
 * terminal) is not asked: its holder reports its end, with its own limit.
 *
 * Names no provider. Imports the release table, the directory, the process
 * table's one question, node-pty's exit call (node-pty-exit-call.ts) and the
 * main log.
 */
import type { IPty } from 'node-pty'
import { logInfo, logWarn } from '../debug-logger'
import { forRun, noteRunOfStart } from '../log-scope'
import { exitCallRan } from '../node-pty-exit-call'
import { processGone } from '../process-alive'
import { heldRows, SESSION_END_BLOCKS, walkGrace, walkKeys, walkProcessGone, type ProcessGoneCalls } from './release-table'
import { allEndingRuns, awaitRunEnd, keysHeldBy, processEnd, runEndSettled, runGone, setRunFolder, settleRunEnded, takeRunKeys, type EndLease, type ProcessEnd, type Run } from './session-directory'

/** A killed process's end is waited for this long when its exit is never
 *  reported (node-pty closes the pseudo-console, then kills its processes; on
 *  Windows that can take seconds). */
export const EXIT_GRACE_MS = 6_000
/** S2.6 H2: after the grace, a killed process still in the process table is asked about again this often, this many
 *  times (five minutes); then one line names what stays held until its exit. */
export const GONE_RECHECK_MS = 30_000
export const GONE_RECHECKS = 10

/** What a walk hands each row: the process's record, and its exit code (none at the grace). */
interface Gone { readonly end: ProcessEnd; readonly exitCode?: number }

/** The process-gone rows of the release table (release-table.ts, where each row's why is written). Each one runs what
 *  it finds and clears it, so a row runs once whichever of the exit and the grace comes first. */
const GONE_ROWS: ProcessGoneCalls<Gone> = {
  earlyExit: ({ end }) => { const check = end.early; end.early = null; check?.() },
  // The exit settles the folder wait even when a wait's bound let go of the folder first (a second wait still holds it).
  runFolder: ({ end }) => {
    if (end.folder !== null) setRunFolder(end, null)
    end.exitedNow()
  },
  // At an exit only once the session's own exit point is armed (it ran in the session's handler, first).
  windowCloser: ({ end }, grace) => {
    if (!grace && !end.sessionExit) return
    const close = end.closer
    end.closer = null
    if (close) { try { close() } catch { /* best-effort */ } }
  },
  lease: ({ end }) => { for (const lease of end.leases.splice(0)) { try { lease.release() } catch { /* idempotent; never breaks a teardown */ } } },
  runEnded: ({ end }, grace) => { const settle = end.carry; end.carry = null; settle?.(!grace) },
  quitWait: ({ end }) => { for (const wait of end.quitWaits.splice(0)) wait() },
}

/** The one exit listener: on the process once, at the first thing that waits on its exit. Throws what onExit throws. */
function listen(end: ProcessEnd): void {
  if (end.listening || end.gone) return
  end.proc.onExit(({ exitCode }) => exited(end, exitCode))
  end.listening = true
}

/** Something with a grace still waits on the process (a closer the exit did not run: no session's end armed). */
function gracedWaiting(end: ProcessEnd): boolean { return end.closer !== null || end.leases.length > 0 || end.carry !== null }

/** The process's exit: the head rows, the session's end point (when armed), the tail rows; then the grace is not needed,
 *  unless something with one still waits; then the directory hears the run's exit, even when the walk throws. */
function exited(end: ProcessEnd, exitCode: number): void {
  if (end.gone) return
  end.gone = true
  killedOutside.delete(end)
  if (exitCode === undefined) noteNoCode(end)
  try {
    walkProcessGone(GONE_ROWS, (g) => { if (!end.sessionEnded) end.sessionExit?.(g.exitCode as number) }, { end, exitCode })
    if (end.grace && !gracedWaiting(end)) { clearTimeout(end.grace); end.grace = null }
    if (end.recheck) { clearTimeout(end.recheck); end.recheck = null }
  } finally {
    // Directory state only: each row is its own try in the walk (R1); the run leaves `ending` whatever happens.
    if (end.run) runGone(end.run)
  }
}

/** The one grace timer: started by the first waiter with a grace; it walks the graced rows once, then the run's `ended`
 *  is false when its exit was not walked first. */
function armGrace(end: ProcessEnd): void {
  if (end.grace) return
  const timer = setTimeout(() => {
    end.grace = null
    walkGrace(GONE_ROWS, { end })
    if (end.run) settleRunEnded(end.run, false)
    confirmGone(end, 0)
  }, EXIT_GRACE_MS)
  ;(timer as unknown as { unref?: () => void }).unref?.()
  end.grace = timer
}

/** S2.6 H2: whether a killed process whose exit was not walked is gone, asked at its grace and then `GONE_RECHECKS` times
 *  more. Gone: its session's exit point is reached now, with no exit code, once, and the run leaves its record's
 *  `ending` (its process is gone; an exit reported later walks the process-gone rows only), so the record goes when
 *  nothing else holds it. */
function confirmGone(end: ProcessEnd, asked: number): void {
  end.recheck = null
  if (end.gone || end.sessionEnded || !end.sessionExit || !end.run) return
  const pid = end.proc.pid
  if (!pid) return
  if (processGone(pid)) {
    const run = end.run
    end.sessionEnded = true
    try {
      end.sessionExit(undefined as unknown as number) // an exit code not known, as node-pty can report one
    } finally {
      runGone(run)
    }
    return
  }
  if (asked >= GONE_RECHECKS) {
    // What its exit will let go of. The keys this run holds, never a newer run's (a Restart's old process, with the new
    // run current, holds only what the new run did not take again). Its exit is the session's end only when no newer run
    // and no pending start took the tab on; then what the tab holds under the session's end rows waits on it too. With a
    // start pending and no run yet, its exit parks on that start: a stale exit if the start lands, the session's end if
    // it does not.
    const run = end.run
    const id = run.session.id
    const keys = keysHeldBy(run)
    const sessionEnds = run.session.run === null && run.session.starting === null
    const endRows = sessionEnds && run.session.keysOpen ? heldRows(id, SESSION_END_BLOCKS) : []
    const held = `keys ${keys.length > 0 ? keys.join(', ') : 'none'}${sessionEnds ? `; in its scope ${endRows.length > 0 ? endRows.join(', ') : 'nothing'}` : ''}`
    const pending = run.session.run === null && run.session.starting !== null
    const what = sessionEnds
      ? 'the session\'s end waits for it'
      : pending
        ? 'a start of the tab is pending, so its exit waits on that start (a stale exit if it lands, the session\'s end if not)'
        : 'a newer start of the tab goes on, and its exit is a stale one'
    forRun(run, () => logWarn(`[pty] Session ${id}: its process ${pid} is still there ${Math.round((EXIT_GRACE_MS + asked * GONE_RECHECK_MS) / 60_000)} min after its kill, its exit never reported; ${what}, held until then: ${held}`))
    return
  }
  const timer = setTimeout(() => confirmGone(end, asked + 1), GONE_RECHECK_MS)
  ;(timer as unknown as { unref?: () => void }).unref?.()
  end.recheck = timer
}

/** S2.6 H1: an older run whose process is gone while its session goes on (a stale exit, a parked one whose start
 *  landed): the keys still its own are let go of, each by the release its claim gave, in the table's order. */
export function letGoOfRunKeys(run: Run): void {
  walkKeys(takeRunKeys(run))
}

/** S2.6 H2: a killed run's end, confirmed at its grace (the kill row; one grace per ended run, shared with its waiters). */
export function confirmEndAtGrace(run: Run): void {
  run.end.killedAt ??= Date.now()
  if (!run.end.gone && !run.end.sessionEnded) armGrace(run.end)
}

/** The session's own exit point (pty-manager.ts, right after the adoption: S2.6 H3): its exit reaches `exited` between
 *  the head and the tail rows. A listener that cannot be added throws to the caller, as the session's own onExit did. */
export function armSessionExit(run: Run, onExit: (exitCode: number) => void): void {
  // #849: the run is told which start it came from, and its exit, whenever it comes, is that run's work.
  noteRunOfStart(run)
  listen(run.end)
  run.end.sessionExit = (exitCode) => forRun(run, () => onExit(exitCode))
}

/** The session's end was walked for this run before its exit was (S2.6: a launch that failed after its adoption, H3; a
 *  grace that found its process gone, H2). Its exit, if it comes, walks the process-gone rows only; a process whose exit
 *  can never be heard (no listener) leaves its record's `ending` now. */
export function sessionEndedBeforeExit(run: Run): void {
  run.end.sessionEnded = true
  if (!run.end.listening) { settleRunEnded(run, false); runGone(run) }
}

/** The bundled console host's early-exit check, run once at the exit. False when no listener could be added. */
export function checkWhenGone(proc: IPty, sessionId: string, check: () => void): boolean {
  const end = processEnd(proc)
  end.sessionId ??= sessionId
  try { listen(end) } catch { return false }
  end.early = check
  return true
}

/** An agent run's folder, held until its exit is reported (the help folder's rebuild waits for it). Let go of at once
 *  when no listener can be added. */
export function holdRunFolder(proc: IPty, sessionId: string, folder: string): void {
  const end = processEnd(proc)
  end.sessionId ??= sessionId
  setRunFolder(end, folder)
  try {
    listen(end)
  } catch {
    setRunFolder(end, null)
    end.exitedNow()
  }
}

/** A killed run's not-indexed window closes when its process has ended, or at the grace. A closer already waiting on
 *  this process (a second kill) closes now. */
export function closeWhenGone(proc: IPty, close: () => void): void {
  const end = processEnd(proc)
  const waiting = end.closer
  end.closer = null
  armGrace(end)
  if (waiting) { try { waiting() } catch { /* best-effort */ } }
  end.closer = close
}

/** An account lease kept until the process has ended, or its grace passed. Let go of at once when no listener can be
 *  added. */
export function releaseLeaseWhenGone(proc: IPty, lease: EndLease): void {
  const end = processEnd(proc)
  try {
    listen(end)
  } catch {
    try { lease.release() } catch { /* idempotent; never breaks a teardown */ }
    return
  }
  end.leases.push(lease)
  armGrace(end)
}

/** A killed run's end, for a carry to wait on (its record's `awaitedEnd`, made at the kill): true at its exit, false at
 *  the grace, closing `close` (its not-indexed window) either way. The newest kill's is the one waited for. Settled at
 *  once (true) when no listener can be added. */
export function awaitRunEnded(run: Run, close: (() => void) | null): void {
  const end = run.end
  let settleWith!: (reported: boolean) => void
  const ended = new Promise<boolean>((resolve) => { settleWith = resolve })
  awaitRunEnd(run, ended)
  const before = end.carry
  end.carry = (reported) => {
    before?.(reported)
    settleWith(reported)
    runEndSettled(run)
    if (close) { try { close() } catch { /* best-effort */ } }
  }
  armGrace(end)
  try {
    listen(end)
  } catch {
    const settle = end.carry
    end.carry = null
    settle?.(true)
  }
}

/** A quit's wait for the process's exit. A listener that cannot be added throws to the caller. */
export function onQuitGone(proc: IPty, wait: () => void): void {
  const end = processEnd(proc)
  listen(end)
  end.quitWaits.push(wait)
}

/** 2.1.3-beta.40 (QSTALL40): how long the will-quit hold waits at most for node-pty's exit calls of the terminals the quit killed. A program node-pty
 *  never reports must not hold a quit, so the hold lets go at this bound, the session helper's own wait (1.5 s) being the longer. Measured in CI (run
 *  50449139111, 11 held closes): the calls came 43-322 ms after their kills, and no quit was held longer than 224 ms. */
export const KILLED_END_WAIT_MS = 1_000
/** How often the hold looks whether those calls have run (nothing tells it: node-pty says only its exit event, which is another moment). */
export const KILLED_END_LOOK_MS = 10

/** The terminals whose exit was heard with no known code, for KILLED_END_WAIT_MS after it: node-pty's exit call may still be to come. Their runs have left
 *  `ending` (or were never killed), so a quit finds them here. */
const noCodeYet = new Set<ProcessEnd>()
function noteNoCode(end: ProcessEnd): void {
  noCodeYet.add(end)
  const timer = setTimeout(() => { noCodeYet.delete(end) }, KILLED_END_WAIT_MS)
  ;(timer as unknown as { unref?: () => void }).unref?.()
}

/** The terminals of the app's own outside the session directory (the Claude Code setup terminal, an Insights report's), killed, their exit not heard yet. */
const killedOutside = new Set<ProcessEnd>()
/** One of them is about to be killed: the will-quit hold waits for its end as for a session's. Never throws. */
export function noteKilledOutside(proc: IPty): void {
  const end = processEnd(proc)
  end.killedAt ??= Date.now()
  try { listen(end) } catch { /* its exit cannot be heard: killedEndsWait asks the same again */ }
  if (!end.gone) killedOutside.add(end)
}

/** Whether node-pty has no exit call left to make for the process: its call has run; where that cannot be read, its exit was heard, with a code or
 *  KILLED_END_WAIT_MS ago. */
function exitCallOver(end: ProcessEnd): boolean { return exitCallRan(end.proc) ?? (end.gone && !noCodeYet.has(end)) }

/**
 * What the will-quit hold waits on, and the update install before it starts the new version: node-pty's exit calls still to come, of the terminals just killed (their
 * runs are `ending`, or they are the app's own outside the directory) and of those that reported an exit with no known code a moment ago. Null when none
 * is left, so a quit with nothing to wait for is not held. Otherwise a promise that settles when every call has run, or `limitMs` from now, never
 * rejecting.
 *
 * Why: node-pty reports a Windows process's end from a thread of its own, queued as a call into JS. A shell that ends just as the app quits has its
 * call run while Node frees its environment, when JS can no longer run; the call fails, node-addon-api's rethrow fails too, and the process aborts
 * (exit code c0000409; the same stack in two dumps of one Snap run and a third close of the next). The app cannot change node-pty's C++, so it keeps
 * Node's teardown from starting while such a call is still to come. The exit EVENT does not say that (node-pty-exit-call.ts): it can come
 * before the call or long after it. So a terminal is over when its call has run, whatever its event did.
 *
 * Not waited for: a terminal that runs through the session helper (`throughHelper`, or process id 0 for a remote machine's): its holder reports its end,
 * within the session helper's own wait, and node-pty has no call of its own for it; and one whose code cannot be read and whose exit cannot be heard (no
 * listener could be added), which would only run to the bound. Two lines at most are written, at a quit: that it holds, and how it ended.
 */
export function killedEndsWait(limitMs: number = KILLED_END_WAIT_MS): Promise<void> | null {
  let look = (): void => {}
  const waited = [...new Set([...allEndingRuns().map((run) => run.end), ...killedOutside, ...noCodeYet])].filter((end) => {
    if (!end.proc.pid || (end.proc as { throughHelper?: boolean }).throughHelper === true || exitCallOver(end)) return false
    // Its exit, when it comes, is looked at then; one that cannot be heard is waited for only when its code can be read.
    try { onQuitGone(end.proc, () => look()) } catch { return exitCallRan(end.proc) !== null }
    return true
  })
  if (waited.length === 0) return null
  const began = Date.now()
  logInfo(`[quit] holding the quit for ${waited.length} killed terminal(s) to report their ends (at most ${limitMs} ms)`)
  return new Promise<void>((resolve) => {
    let left = waited
    const afterKill: number[] = []
    const over = (): void => {
      look = () => {}
      clearInterval(looks)
      clearTimeout(bound)
      const range = afterKill.length > 0 ? ` (${Math.min(...afterKill)} to ${Math.max(...afterKill)} ms after their kills)` : ''
      logInfo(left.length === 0
        ? `[quit] all ${waited.length} reported their ends after ${Date.now() - began} ms${range}`
        : `[quit] ${left.length} of ${waited.length} had not reported their ends after ${Date.now() - began} ms${range}`)
      resolve()
    }
    look = () => {
      left = left.filter((end) => {
        if (!exitCallOver(end)) return true
        if (end.killedAt !== null) afterKill.push(Date.now() - end.killedAt)
        return false
      })
      if (left.length === 0) over()
    }
    const looks = setInterval(() => look(), KILLED_END_LOOK_MS)
    const bound = setTimeout(over, limitMs)
  })
}
