/**
 * The terminal watch: main's count of the bytes it read for each terminal and
 * the width it gave it, against what the window says it received. Its two
 * findings are lines of the app log, one when found and one when over: a width
 * that does not match, and bytes missing on the way to the window. Nothing of
 * it is sent to the window (#849).
 */
import type { PtyIntegrityReport } from '../../shared/service-health'

interface SessionRec {
  sessionId: string
  bytesFromPty: number
  lastAppliedCols: number | null
  bytesReceived: number
  /** What main had sent when the window's last report arrived (checkByteGap). */
  sentAtReport: number
  lastRendererCols: number | null
  byteGapFlagged: boolean
  desyncFlagged: boolean
  /** The renderer mount (PtyIntegrityReport.generation) whose counts the
   *  record holds: null until a report names one, and again after a reset. */
  mountGeneration: string | null
  /** P3.16a round 2 (Q5): the mounts a later mount replaced, newest last, at
   *  most RETIRED_GENERATIONS_MAX; their reports are ignored. Kept through a
   *  reset. */
  retiredGenerations: string[]
}

function freshRec(sessionId: string, retiredGenerations: string[] = []): SessionRec {
  return {
    sessionId, bytesFromPty: 0, lastAppliedCols: null, bytesReceived: 0, sentAtReport: 0, lastRendererCols: null,
    byteGapFlagged: false, desyncFlagged: false, mountGeneration: null, retiredGenerations,
  }
}

/** P3.16a round 2 (Q5): how many replaced mounts a record remembers. */
export const RETIRED_GENERATIONS_MAX = 8

/** P3.16 final-head VM finding D3: how many ended sessions the monitor
 *  remembers (the oldest dropped first). */
export const ENDED_SESSIONS_MAX = 256

// A renderer mount's generation as main takes it from a report: 1 to 64 of
// [A-Za-z0-9_-] (TerminalView sends a randomId). Any other value is no
// generation: the report counts against the mount the record already has.
const GENERATION_MAX = 64
const GENERATION_RE = /^[A-Za-z0-9_-]+$/
function mountGenerationOf(v: unknown): string | null {
  return typeof v === 'string' && v.length <= GENERATION_MAX && GENERATION_RE.test(v) ? v : null
}

/** A byte count main takes from a report: a non-negative safe integer. */
function isByteCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
}

export interface PtyIntegrityMonitorOptions {
  byteGapThreshold?: number     // default 4096
  /** Writes a finding's line to the app log (index.ts hands logAt; this module loads nothing). */
  say?: (level: 'info' | 'warn', line: string) => void
}

export class PtyIntegrityMonitor {
  private sessions = new Map<string, SessionRec>()
  /** P3.16 final-head VM finding D3: the sessions whose process ended (oldest
   *  first, at most ENDED_SESSIONS_MAX). The renderer's report about 1 s after
   *  a terminal's last bytes, and a resize of an ended tab's view, reach main
   *  after the end; for these ids they are ignored, so they do not count the
   *  session again (main's count 0, the renderer's N). The id's next process's
   *  first output takes it off: only a live process's bytes reach
   *  recordPtyData. Not cleared by resetSession, which the natural exit runs
   *  right after endSession. */
  private ended = new Set<string>()
  private gapThreshold: number
  private readonly say: (level: 'info' | 'warn', line: string) => void

  constructor(opts: PtyIntegrityMonitorOptions) {
    this.gapThreshold = opts.byteGapThreshold ?? 4096
    this.say = opts.say ?? (() => { /* none */ })
  }

  private rec(sessionId: string): SessionRec {
    let r = this.sessions.get(sessionId)
    if (!r) {
      r = freshRec(sessionId)
      this.sessions.set(sessionId, r)
    }
    return r
  }

  recordPtyData(sessionId: string, byteLength: number): void {
    this.ended.delete(sessionId)
    this.rec(sessionId).bytesFromPty += byteLength
  }

  recordResizeApplied(sessionId: string, cols: number, _rows: number): void {
    if (this.ended.has(sessionId)) return
    // The width is judged at the window's next report, never here (#848): its last report is older than the size just applied.
    this.rec(sessionId).lastAppliedCols = cols
  }

  recordRendererReport(report: PtyIntegrityReport): void {
    if (this.ended.has(report.sessionId)) return
    const r = this.rec(report.sessionId)
    if (!this.noteMount(r, report)) return
    r.bytesReceived = report.bytesReceived
    r.lastRendererCols = report.cols
    this.checkDesync(r)
    this.checkByteGap(r)
  }

  /**
   * A report names the TerminalView mount its counts are from, and each mount
   * counts from 0. A change of mount while the PTY runs on (a re-key with no
   * respawn: a Restart pressed from the partner view re-keys the main view)
   * restarts main's count there: the bytes main read are set to the mount's
   * count, so the gap is measured from this report on, and checkByteGap then
   * finds none (a gap it had said is said over, and nothing else). The mount it
   * replaced is retired (round 2, Q5): a late report of it is ignored whole,
   * so reports of two mounts that keep coming cannot keep re-basing the count
   * and hide a real gap of the live one. A record with no mount yet (a new
   * one, or one reset: the next process and its mount start from 0 together)
   * takes the mount as it is. A report without a valid generation or byte
   * count changes nothing here. False: the report is a retired mount's.
   */
  private noteMount(r: SessionRec, report: PtyIntegrityReport): boolean {
    const generation = mountGenerationOf(report.generation)
    if (generation !== null && r.retiredGenerations.includes(generation)) return false
    if (generation === null || generation === r.mountGeneration || !isByteCount(report.bytesReceived)) return true
    if (r.mountGeneration !== null) {
      r.bytesFromPty = report.bytesReceived
      r.retiredGenerations.push(r.mountGeneration)
      if (r.retiredGenerations.length > RETIRED_GENERATIONS_MAX) r.retiredGenerations.splice(0, r.retiredGenerations.length - RETIRED_GENERATIONS_MAX)
    }
    r.mountGeneration = generation
    return true
  }

  /**
   * The session's PTY process ended and its id may spawn again (pty-manager's
   * per-spawn teardown, which a Restart and every respawn run). The record's
   * counts and mount start again from 0, quietly; the mounts it retired stay
   * retired. endSession is the session's end (the record goes). A session with
   * no record has nothing to reset.
   */
  resetSession(sessionId: string): void {
    const r = this.sessions.get(sessionId)
    if (!r) return
    this.sessions.set(sessionId, freshRec(sessionId, r.retiredGenerations))
  }

  endSession(sessionId: string): void {
    // D3: marked ended (the newest), whether or not it has a record.
    this.ended.delete(sessionId)
    this.ended.add(sessionId)
    if (this.ended.size > ENDED_SESSIONS_MAX) this.ended.delete(this.ended.values().next().value as string)
    this.sessions.delete(sessionId)
  }

  /** The width finding: one line when a report of the window's shows the two apart, one when a report shows them agree.
   *  A size change in order reaches main first and the window's next report carries it, so it writes nothing. A window
   *  that has not said a size yet (0) is no finding. */
  private checkDesync(r: SessionRec): void {
    const apart = r.lastAppliedCols != null && !!r.lastRendererCols && r.lastAppliedCols !== r.lastRendererCols
    if (apart === r.desyncFlagged) return
    r.desyncFlagged = apart
    if (apart) this.say('warn', `[pty] ${r.sessionId}: the width does not match: cols main=${r.lastAppliedCols} renderer=${r.lastRendererCols}`)
    else this.say('info', `[pty] ${r.sessionId}: the width matches again: cols ${r.lastAppliedCols}`)
  }

  private checkByteGap(r: SessionRec): void {
    const gap = r.bytesFromPty - r.bytesReceived
    // A loss is what main had sent by the last report and the window still has not: later bytes may be on their way.
    // (A new mount's count starts main's again, below what was sent by the last report: never more than is sent now.)
    const lost = Math.min(r.sentAtReport, r.bytesFromPty) - r.bytesReceived
    r.sentAtReport = r.bytesFromPty
    if (lost > this.gapThreshold && !r.byteGapFlagged) {
      r.byteGapFlagged = true
      this.say('warn', `[pty] ${r.sessionId}: ${gap} bytes unaccounted (sent ${r.bytesFromPty}, received ${r.bytesReceived})`)
    } else if (gap <= 0 && r.byteGapFlagged) {
      r.byteGapFlagged = false
      this.say('info', `[pty] ${r.sessionId}: no bytes unaccounted any more (sent ${r.bytesFromPty}, received ${r.bytesReceived})`)
    }
  }

  /** beta.34 S2.1.2: whether each per-session store
   *  holds `sessionId`, and whether its count read any byte, for the teardown
   *  ledger only. Reads; never writes. */
  storesForTest(sessionId: string): Readonly<Record<string, boolean>> {
    return { sessions: this.sessions.has(sessionId), counted: (this.sessions.get(sessionId)?.bytesFromPty ?? 0) > 0, ended: this.ended.has(sessionId) }
  }

  /** A record's counts as they stand, for tests only; undefined with no record. */
  countsForTest(sessionId: string): { bytesFromPty: number; bytesReceived: number; byteGap: number; appliedCols: number | null } | undefined {
    const r = this.sessions.get(sessionId)
    return r && { bytesFromPty: r.bytesFromPty, bytesReceived: r.bytesReceived, byteGap: r.bytesReceived > 0 ? r.bytesFromPty - r.bytesReceived : 0, appliedCols: r.lastAppliedCols }
  }
}

// Module singleton so pty-manager (a separate module) can record without an
// import cycle through index.ts.
let _monitor: PtyIntegrityMonitor | null = null
export function setPtyIntegrityMonitor(m: PtyIntegrityMonitor | null): void { _monitor = m }
export function getPtyIntegrityMonitor(): PtyIntegrityMonitor | null { return _monitor }
