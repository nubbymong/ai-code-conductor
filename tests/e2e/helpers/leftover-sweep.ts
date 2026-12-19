/**
 * What a test's start leaves running, and how a spec ends it (2.1.3-beta.40,
 * lane INPUTNET40). macOS and Linux; crash-keepers.spec.ts and paste-unix.spec.ts.
 *
 * A start that was closed (closeIsolatedApp) can leave programs of its own
 * running: the app's Electron, and the vision browser it starts at boot, which
 * is detached, so ending the app leaves it. Whatever of them was given the app's
 * output keeps it open, and Playwright waits for that at its worker teardown,
 * past its 30 s ('Worker teardown timeout of 30000ms exceeded').
 *
 * The sweep once knew a leftover by its command line alone: the test's data
 * folder, this checkout's Electron, or the vision browser on this run's debug
 * port. CI run 50511914191 (Paste e2e, ubuntu-latest, the crash resume check's
 * third test): that browser had started a program of its own, '[chrome]', with
 * two 'cat' programs under it. None of the three names the folder, the checkout
 * or the port, so the sweep ended the browser and its renderers and left them,
 * and they held the app's output. So a leftover is now one of those, or any
 * program UNDER one of them when the sweep looks (pickLeftovers).
 *
 * Never taken, whatever its command line: this process and everything above it,
 * a program that ran before the test's first start (and nothing under it), a
 * zombie. A parent id that loops ends the walk, and a parent listed as started
 * after its child is another program that was given the old id, so it is not
 * the child's parent.
 *
 * How it is ended (runSweep), because a program is not still when it is ended:
 *   - Every program is STOPPED (SIGSTOP) before any is ended, so a program the
 *     browser starts in the moment of the sweep is still under a parent that
 *     is alive when the next look is made: an ended parent hands its children
 *     to pid 1, and they would no longer be under anything. Look, stop, look
 *     again, at most SWEEP_ROUNDS rounds, then end every one (SIGKILL, which a
 *     stopped program takes), and say what is left.
 *   - Identity is the pid and the start time (sameProcess), never the command
 *     line: a program may change its command line between the look and the end
 *     (a start script becoming the browser), and a pid may be given to another
 *     program.
 *   - The list is made once for a round, and the choice is made on it as a
 *     whole: ending a parent first drops none of its children from the list.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-leftover-sweep.test.ts, with stand-in tables of processes).
 */
import { spawnSync } from 'child_process'

/** A running process as `ps` lists it. `at` is its start (ms since 1970, 0 when not known), `stat` its state (Z: a zombie). */
export interface SweepRow { pid: number; ppid: number; at: number; stat: string; args: string }

/** What names a program for good: its pid and when it started. */
export interface Identity { pid: number; at: number }

export const identityOf = (r: Identity): Identity => ({ pid: r.pid, at: r.at })

/** ps gives a start in whole seconds, and two lists of one program may differ by one of them. */
export const START_JITTER_MS = 1_000

/** The same program: the same pid, started at the same time (a start that is not known is read by the pid alone). */
export function sameProcess(a: Identity, b: Identity): boolean {
  if (a.pid !== b.pid) return false
  return a.at === 0 || b.at === 0 || Math.abs(a.at - b.at) <= START_JITTER_MS
}

const PS_ROW = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d{4})\s*(.*)$/

/** ps's `pid ppid stat lstart args` lines (lstart in the C locale: `Sat Dec 19 16:39:28 2026`). */
export function parseSweepRows(text: string): SweepRow[] {
  const rows: SweepRow[] = []
  for (const line of text.split('\n')) {
    const m = PS_ROW.exec(line)
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), stat: m[3], at: Date.parse(m[4]) || 0, args: m[5].trimEnd() })
  }
  return rows
}

/** Every process now. A list that cannot be read is none. */
export function readSweepRows(limitMs = 30_000): SweepRow[] {
  const r = spawnSync('/bin/ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'stat=', '-o', 'lstart=', '-o', 'args='], {
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }, encoding: 'utf8', timeout: limitMs, maxBuffer: 16 * 1024 * 1024,
  })
  return parseSweepRows(String(r.stdout ?? ''))
}

export interface PickOf {
  /** This test's own process: it, and everything above it, is never taken. */
  self: number
  /** The kinds the sweep knows by their command line. */
  ours: (args: string) => boolean
  /** What ran before the test's first start (identityOf each row of a list read then): never taken, and nothing under it. */
  before: readonly Identity[]
}

/**
 * The programs of a list to end: those whose command line is one the sweep knows, and every program under one of them (its parent chain reaches
 * it), in the list's order. Chosen on the whole list, so the order of the end is not a part of it. Never: pid 1 and below, this process and what is
 * above it, a program that ran before the first start (and nothing under it), a zombie. A walk that meets a program it has taken ends there, so a
 * ring in the parent ids ends.
 */
export function pickLeftovers(rows: readonly SweepRow[], of: PickOf): SweepRow[] {
  const byPid = new Map(rows.map((r) => [r.pid, r]))
  const above = new Set<number>([of.self])
  for (let at = byPid.get(of.self); at && !above.has(at.ppid);) { above.add(at.ppid); at = byPid.get(at.ppid) }
  const usable = (r: SweepRow): boolean => r.pid > 1 && !above.has(r.pid) && !r.stat.startsWith('Z') && !of.before.some((b) => sameProcess(b, r))
  const under = new Map<number, SweepRow[]>()
  for (const r of rows) {
    const parent = byPid.get(r.ppid)
    if (!parent || parent.pid === r.pid) continue
    // A parent listed as started after its child is another program that was given the old parent's id.
    if (parent.at > 0 && r.at > 0 && parent.at > r.at) continue
    const kids = under.get(parent.pid)
    if (kids) kids.push(r)
    else under.set(parent.pid, [r])
  }
  const queue = rows.filter((r) => usable(r) && of.ours(r.args))
  const taken = new Set(queue.map((r) => r.pid))
  for (let i = 0; i < queue.length; i++) {
    for (const kid of under.get(queue[i].pid) ?? []) {
      if (taken.has(kid.pid) || !usable(kid)) continue
      taken.add(kid.pid)
      queue.push(kid)
    }
  }
  return rows.filter((r) => taken.has(r.pid))
}

/** What the sweep needs of the system (the specs give hostSweepIo; the unit suite gives a table of stand-in processes). */
export interface SweepIo {
  look(): SweepRow[]
  /** Throws as process.kill does (a `code` of ESRCH when the program is gone). */
  signal(pid: number, signal: 'SIGSTOP' | 'SIGKILL'): void
  sleep(ms: number): Promise<void>
}

export const hostSweepIo: SweepIo = {
  look: () => readSweepRows(),
  signal: (pid, signal) => { process.kill(pid, signal) },
  sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
}

/** How many times the sweep looks, and stops what the look showed, before it ends everything. */
export const SWEEP_ROUNDS = 3
/** How long after the end the last look waits, for the system to have done it (the sweep's own wait before this lane). */
export const SWEEP_SETTLE_MS = 500

export interface SweepResult {
  /** Every program taken, in the order it was found, over all rounds. */
  found: SweepRow[]
  /** Of those, the ones whose own command line is not one the sweep knows: taken for running under another. */
  under: SweepRow[]
  /** An end the system refused, as `<pid> <code>` (an end of a program that was already gone is no refusal). */
  refused: string[]
  /** What of them still runs after the end and the wait, and what is then under a known one. */
  after: SweepRow[]
  /** The rounds in which a look showed something new to stop. */
  rounds: number
}

const codeOf = (e: unknown): string | undefined => (e as NodeJS.ErrnoException | null)?.code

/**
 * Look, stop what the look shows, look again (at most SWEEP_ROUNDS rounds, while a look shows something new), end every program taken that is still
 * the same program, wait, look, and say what is left. Never throws for a program it cannot end: that is in `refused` and in `after`.
 */
export async function runSweep(io: SweepIo, of: PickOf): Promise<SweepResult> {
  const found: SweepRow[] = []
  const refused: string[] = []
  const known = (r: SweepRow): boolean => found.some((f) => sameProcess(f, r))
  let rounds = 0
  try {
    for (let round = 1; round <= SWEEP_ROUNDS; round++) {
      const fresh = pickLeftovers(io.look(), of).filter((r) => !known(r))
      if (fresh.length === 0) break
      rounds = round
      // Stopped, not ended: a stopped program starts nothing, and keeps its children under it for the next look.
      for (const r of fresh) { try { io.signal(r.pid, 'SIGSTOP') } catch { /* gone, or refused: the end below says */ } }
      found.push(...fresh)
    }
  } finally {
    // The last look also names what the last round's stops let start (a program under a stopped parent): ended with the rest, though not stopped first.
    const now = io.look()
    for (const r of pickLeftovers(now, of)) if (!known(r)) found.push(r)
    for (const r of found) {
      if (!now.some((q) => sameProcess(q, r))) continue
      try { io.signal(r.pid, 'SIGKILL') } catch (e) { if (codeOf(e) !== 'ESRCH') refused.push(`${r.pid} ${codeOf(e)}`) }
    }
  }
  await io.sleep(SWEEP_SETTLE_MS)
  const last = io.look()
  const fresh = new Set(pickLeftovers(last, of).map((r) => r.pid))
  const after = last.filter((r) => fresh.has(r.pid) || (!r.stat.startsWith('Z') && found.some((f) => sameProcess(f, r))))
  return { found, under: found.filter((r) => !of.ours(r.args)), refused, after, rounds }
}
