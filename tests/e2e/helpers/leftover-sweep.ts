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
 * or the port, so the sweep ended the browser and its renderers and left them
 * running. Whether they held the app's output was not read, and ending them did
 * not cure the next run. A leftover is now one of those, or any program UNDER
 * one of them when the sweep looks (pickLeftovers).
 *
 * A program of the app's own that no command line names is a leftover too, by
 * its PROCESS GROUP (CI run 50515915012, the same step, once the browser's tree
 * was ended and the step was red again): the app's sign-in check runs
 * '/bin/sh -c claude auth status', and the spec's stand-in for claude waited
 * there with a 'sleep 3600' under it. The test ends the app with SIGKILL, so
 * those two lost their parent to pid 1 and ran on; neither names the data
 * folder, Electron or the port. Both red runs had them in every test, and the
 * run in which the stand-in answers that check is green. Playwright starts
 * the app as a group of its own (the group id is the app's pid, kept by
 * everything the app starts without a group of its own), so the spec notes each
 * start of the app (startIdentity) and the sweep takes what still runs in that
 * group, whether or not the app itself has ended (PickOf.starts).
 *
 * Never taken, whatever its command line or group: this process and everything
 * above it (nor their groups), a program that ran before the test's first start,
 * a zombie. Nor what runs under a program that ran before, unless the sweep knows
 * that one by its own command line: on a local run, a NEW renderer of a
 * developer's own app of this checkout, or of their vision browser on the same
 * port, is taken, with what is under it. A program of a start's group is taken only if it started
 * no earlier than the app (ps rounds a start to the second), and only while the
 * group's leader is that app, not another program that was given its pid. A
 * parent id that loops ends the walk, and a parent listed as started after its
 * child is another program that was given the old id, so it is not the child's
 * parent.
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
import { readdirSync, readlinkSync } from 'fs'
import { hasExited, watchClose, type EndedChild } from './app-end'

/** A running process as `ps` lists it. `pgid` is its program group, `at` its start (ms since 1970, 0 when not known), `stat` its state (Z: a zombie). */
export interface SweepRow { pid: number; ppid: number; pgid: number; at: number; stat: string; args: string }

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

const PS_ROW = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d{4})\s*(.*)$/

/** ps's `pid ppid pgid stat lstart args` lines (lstart in the C locale: `Sat Dec 19 16:39:28 2026`). */
export function parseSweepRows(text: string): SweepRow[] {
  const rows: SweepRow[] = []
  for (const line of text.split('\n')) {
    const m = PS_ROW.exec(line)
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), stat: m[4], at: Date.parse(m[5]) || 0, args: m[6].trimEnd() })
  }
  return rows
}

/** Every process now. A list that cannot be read is none. */
export function readSweepRows(limitMs = 30_000): SweepRow[] {
  const r = spawnSync('/bin/ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'pgid=', '-o', 'stat=', '-o', 'lstart=', '-o', 'args='], {
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }, encoding: 'utf8', timeout: limitMs, maxBuffer: 16 * 1024 * 1024,
  })
  return parseSweepRows(String(r.stdout ?? ''))
}

export interface PickOf {
  /** This test's own process: it, and everything above it, is never taken. */
  self: number
  /** The kinds the sweep knows by their command line. */
  ours: (args: string) => boolean
  /** What ran before the test's first start (identityOf each row of a list read then): never taken, nor what is under it, unless its own command line is one the sweep knows. */
  before: readonly Identity[]
  /**
   * Each start of the app in this test, by its pid and start (startIdentity), noted when the start was made. Playwright starts the app as a group
   * of its own, so the program group of a start is its pid, and what the app started without a group of its own (a shell of its sign-in check,
   * and the sleep under it) is in that group, named by no command line, and stays in it when the app is ended by SIGKILL and its parent becomes
   * pid 1. None when a spec notes no start.
   */
  starts?: readonly Identity[]
}

/** What chooseLeftovers took: all of it, and the part of it taken for the program group of a start of the app and not for its command line. */
export interface Chosen {
  taken: SweepRow[]
  grouped: SweepRow[]
}

/** The start a row's program group belongs to, among `starts` (see PickOf). Never what is above the test runner, nor its own group. */
function startOfRow(r: SweepRow, starts: readonly Identity[], byPid: ReadonlyMap<number, SweepRow>, aboveGroups: ReadonlySet<number>): Identity | undefined {
  return starts.find((s) => {
    if (s.pid <= 1 || r.pgid !== s.pid || aboveGroups.has(s.pid)) return false
    // The group's leader is listed: it must be that app (the pid may have been given to another program since); not listed (the app ended): the id cannot be given again while the group has members.
    const leader = byPid.get(s.pid)
    if (leader && !sameProcess(leader, s)) return false
    // Not a program that started before the app did.
    return s.at === 0 || r.at === 0 || r.at >= s.at - START_JITTER_MS
  })
}

/** pickLeftovers, and which of what it took was taken for its program group. */
export function chooseLeftovers(rows: readonly SweepRow[], of: PickOf): Chosen {
  const byPid = new Map(rows.map((r) => [r.pid, r]))
  const above = new Set<number>([of.self])
  for (let at = byPid.get(of.self); at && !above.has(at.ppid);) { above.add(at.ppid); at = byPid.get(at.ppid) }
  // The program groups of this process and of everything above it.
  const aboveGroups = new Set<number>()
  for (const pid of above) { const a = byPid.get(pid); if (a) aboveGroups.add(a.pgid) }
  const usable = (r: SweepRow): boolean => r.pid > 1 && !above.has(r.pid) && !r.stat.startsWith('Z') && !of.before.some((b) => sameProcess(b, r))
  const ofStart = (r: SweepRow): boolean => !!of.starts?.length && startOfRow(r, of.starts, byPid, aboveGroups) !== undefined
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
  const queue = rows.filter((r) => usable(r) && (of.ours(r.args) || ofStart(r)))
  const taken = new Set(queue.map((r) => r.pid))
  for (let i = 0; i < queue.length; i++) {
    for (const kid of under.get(queue[i].pid) ?? []) {
      if (taken.has(kid.pid) || !usable(kid)) continue
      taken.add(kid.pid)
      queue.push(kid)
    }
  }
  const chosen = rows.filter((r) => taken.has(r.pid))
  return { taken: chosen, grouped: chosen.filter((r) => !of.ours(r.args) && ofStart(r)) }
}

/**
 * The programs of a list to end: those whose command line is one the sweep knows, those in the program group of a start of the app (PickOf.starts),
 * and every program under one of them (its parent chain reaches it), in the list's order. Chosen on the whole list, so the order of the end is not a
 * part of it. Never: pid 1 and below, this process and what is above it (nor their groups), a program that ran before the first start (nor what is
 * under it, unless its own command line is one the sweep knows), a program that started before the app of its group did, a group whose leader is
 * another program that was given the id, a zombie. A
 * walk that meets a program it has taken ends there, so a ring in the parent ids ends.
 */
export function pickLeftovers(rows: readonly SweepRow[], of: PickOf): SweepRow[] {
  return chooseLeftovers(rows, of).taken
}

/** A start of the app as a spec notes it when the app is up: its pid and the start the list shows for it (0 when the list does not show it: the pid alone then names it). */
export function startIdentity(pid: number, rows: readonly SweepRow[] = readSweepRows()): Identity {
  return { pid, at: rows.find((r) => r.pid === pid)?.at ?? 0 }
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
  /** Of those, the ones whose own command line is not one the sweep knows, taken for being in the program group of a start of the app (PickOf.starts). */
  grouped: SweepRow[]
  /** Of those, the other ones whose own command line is not one the sweep knows: taken for running under another. */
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
  const inGroup: SweepRow[] = []
  const refused: string[] = []
  const known = (r: SweepRow): boolean => found.some((f) => sameProcess(f, r))
  /** What a look chose that was not known yet, and which of it was chosen for its group. */
  const choose = (look: readonly SweepRow[]): SweepRow[] => {
    const chosen = chooseLeftovers(look, of)
    const fresh = chosen.taken.filter((r) => !known(r))
    for (const r of chosen.grouped) if (!inGroup.some((g) => sameProcess(g, r))) inGroup.push(r)
    return fresh
  }
  let rounds = 0
  try {
    for (let round = 1; round <= SWEEP_ROUNDS; round++) {
      const fresh = choose(io.look())
      if (fresh.length === 0) break
      rounds = round
      // Stopped, not ended: a stopped program starts nothing, and keeps its children under it for the next look.
      for (const r of fresh) { try { io.signal(r.pid, 'SIGSTOP') } catch { /* gone, or refused: the end below says */ } }
      found.push(...fresh)
    }
  } finally {
    // The last look also names what the last round's stops let start (a program under a stopped parent): ended with the rest, though not stopped first.
    const now = io.look()
    found.push(...choose(now))
    for (const r of found) {
      if (!now.some((q) => sameProcess(q, r))) continue
      try { io.signal(r.pid, 'SIGKILL') } catch (e) { if (codeOf(e) !== 'ESRCH') refused.push(`${r.pid} ${codeOf(e)}`) }
    }
  }
  await io.sleep(SWEEP_SETTLE_MS)
  const last = io.look()
  const fresh = new Set(pickLeftovers(last, of).map((r) => r.pid))
  const after = last.filter((r) => fresh.has(r.pid) || (!r.stat.startsWith('Z') && found.some((f) => sameProcess(f, r))))
  const grouped = found.filter((r) => inGroup.some((g) => sameProcess(g, r)))
  return { found, grouped, under: found.filter((r) => !of.ours(r.args) && !grouped.includes(r)), refused, after, rounds }
}

// ── Who holds the app's pipes ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A reading only (2.1.3-beta.40), for the run that is still red after the sweep. Playwright starts the app with five stdio entries (ignore, then
// four pipes: coreBundle.js launchProcess), and a start counts as closed ('close') only when every program that was given a copy has closed it. When
// the start has not closed 5 s after the sweep, this names the programs that hold the app's end of one of those pipes: it ends nothing.
//
// Node makes those pipes as unix socket pairs, so the two ends of a pipe have two ids, and the test runner knows only its own: the other end's id
// is the one `ss -x` pairs with it (a pipe of the other kind has one id for both ends, and is read as such). Each program's /proc/<pid>/fd is then
// read for it. Linux only (no /proc elsewhere); no program is started but `ss`.

/** The start's own process, as Playwright's app.process() gives it. */
export type HeldStart = EndedChild

/** How long after the sweep the start's `close` is waited for before the holders are read. */
export const PIPE_WAIT_MS = 5_000
/** The stdio entries that are pipes: stdout, stderr, and the two the app's debugging pipe uses. */
const PIPE_STDIO = [1, 2, 3, 4] as const

/** What the reading needs of the system (the specs give hostPipeIo; the unit suite gives stand-ins). */
export interface PipeIo {
  /** Whether the start closed within `ms`. */
  closedWithin(child: HeldStart, ms: number): Promise<boolean>
  /** This process's own descriptor `fd` as /proc/self/fd names it (`socket:[123]`), or undefined. */
  selfLink(fd: number): string | undefined
  /** `ss -x -n -a` as text, or why it could not be read. */
  sockets(): { text: string } | { error: string }
  /** Each running process with the links of its descriptors (/proc/<pid>/fd/<fd>); a program that cannot be read is left out. */
  descriptors(): Array<{ pid: number; links: Array<{ fd: number; link: string }> }>
  /** Every process as ps lists it. */
  rows(): SweepRow[]
  /** This process's own pid. */
  self: number
}

export interface PipeHolders {
  /** The app's own process, and whether it has exited. */
  pid: number | null
  exited: boolean
  /** The test runner's own end of each pipe: the stdio entry, the runner's descriptor and what it is (`socket:[123]`). */
  ends: Array<{ stdio: number; fd: number; link: string }>
  /** What the other end of each of those is (`socket:[124]`), as `ss -x` pairs them; a pipe of one id is its own other end. */
  others: string[]
  /** The programs that hold one of the others: pid, group, which descriptors, and the command line cut. */
  holders: Array<{ pid: number; pgid: number; fds: number[]; args: string }>
  /** Why a part could not be read, if so. */
  notes: string[]
}

const idOf = (link: string): { kind: 'socket' | 'pipe'; id: string } | undefined => {
  const m = /^(socket|pipe):\[(\d+)\]$/.exec(link)
  return m ? { kind: m[1] as 'socket' | 'pipe', id: m[2] } : undefined
}

/** `ss -x` lines (`u_str ESTAB 0 0 * 24593 * 24594`): each socket's id, and the id of the socket at its other end. */
export function parseSocketPairs(text: string): Map<string, string> {
  const pairs = new Map<string, string>()
  for (const line of text.split('\n')) {
    const m = /^\s*(\S+)\s+(\S+)\s+\d+\s+\d+\s+(\S+)\s+(\d+)\s+(\S+)\s+(\d+)\b/.exec(line)
    if (!m || !m[1].startsWith('u_')) continue
    if (m[6] !== '0') { pairs.set(m[4], m[6]); pairs.set(m[6], m[4]) }
  }
  return pairs
}

/** The descriptor number of one of a ChildProcess's stdio streams (libuv's Pipe handle has it), or undefined. */
export const fdOfStream = (stream: unknown): number | undefined => {
  const fd = (stream as { _handle?: { fd?: unknown } } | null | undefined)?._handle?.fd
  return typeof fd === 'number' && fd >= 0 ? fd : undefined
}

/**
 * Null when the start closed within PIPE_WAIT_MS (nothing to say). Otherwise the programs that hold the app's end of each pipe it was given, read
 * from `io`: `cut` makes a command line shown (the spec's scrub, then its cut), as the other readings show them.
 */
export async function readPipeHolders(child: HeldStart, io: PipeIo, cut: (args: string) => string = (s) => s.slice(0, 160)): Promise<PipeHolders | null> {
  if (await io.closedWithin(child, PIPE_WAIT_MS)) return null
  const notes: string[] = []
  const ends: PipeHolders['ends'] = []
  for (const stdio of PIPE_STDIO) {
    const fd = fdOfStream(child.stdio?.[stdio])
    if (fd === undefined) { notes.push(`stdio ${stdio}: no descriptor (its stream is closed)`); continue }
    const link = io.selfLink(fd)
    if (link === undefined) { notes.push(`stdio ${stdio}: descriptor ${fd} is not readable under /proc/self/fd`); continue }
    ends.push({ stdio, fd, link })
  }
  const sockets = ends.some((e) => idOf(e.link)?.kind === 'socket') ? io.sockets() : { text: '' }
  const pairs = 'text' in sockets ? parseSocketPairs(sockets.text) : new Map<string, string>()
  if ('error' in sockets) notes.push(`ss: ${sockets.error}`)
  const others: string[] = []
  for (const e of ends) {
    const own = idOf(e.link)
    if (!own) { notes.push(`stdio ${e.stdio}: ${e.link} is neither a socket nor a pipe`); continue }
    if (own.kind === 'pipe') { others.push(e.link); continue }
    const peer = pairs.get(own.id)
    if (peer) others.push(`socket:[${peer}]`)
    else if (!('error' in sockets)) notes.push(`stdio ${e.stdio}: ss shows no socket paired with ${e.link}`)
  }
  const wanted = new Set(others)
  const rows = io.rows()
  const holders: PipeHolders['holders'] = []
  for (const p of io.descriptors()) {
    // The runner's own ends are not the others (a pipe has one id for both ends: the runner is not a holder).
    if (p.pid === io.self) continue
    const fds = p.links.filter((l) => wanted.has(l.link)).map((l) => l.fd)
    if (fds.length === 0) continue
    const row = rows.find((r) => r.pid === p.pid)
    holders.push({ pid: p.pid, pgid: row?.pgid ?? 0, fds, args: cut(row?.args ?? '(not listed by ps)') })
  }
  holders.sort((a, b) => a.pid - b.pid)
  return { pid: child.pid ?? null, exited: hasExited(child), ends, others, holders, notes }
}

export const hostPipeIo: PipeIo = {
  closedWithin: (child, ms) => watchClose(child).wait(ms),
  selfLink: (fd) => { try { return readlinkSync(`/proc/self/fd/${fd}`) } catch { return undefined } },
  sockets: () => {
    const r = spawnSync('ss', ['-x', '-n', '-a'], { env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin' }, encoding: 'utf8', timeout: 10_000, maxBuffer: 16 * 1024 * 1024 })
    return r.status === 0 ? { text: String(r.stdout ?? '') } : { error: String(r.error?.message ?? `exit ${r.status}`) }
  },
  descriptors: () => {
    const out: ReturnType<PipeIo['descriptors']> = []
    let pids: string[] = []
    try { pids = readdirSync('/proc').filter((n) => /^\d+$/.test(n)) } catch { return out }
    for (const n of pids) {
      const links: Array<{ fd: number; link: string }> = []
      try {
        for (const fd of readdirSync(`/proc/${n}/fd`)) {
          try { links.push({ fd: Number(fd), link: readlinkSync(`/proc/${n}/fd/${fd}`) }) } catch { /* closed meanwhile */ }
        }
      } catch { continue }
      out.push({ pid: Number(n), links })
    }
    return out
  },
  rows: () => readSweepRows(),
  self: process.pid,
}
