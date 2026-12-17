// What the main thread was doing when it stalled (ADR-025).
//
// A synchronous program start (Node's spawn and execFile, node-pty's spawn)
// holds the main thread for as long as the start call takes; on Windows the
// first start of a newly written program can take seconds while the OS checks
// it. timedStart times such a start, logs one over SLOW_START_MS by the
// program's base name only ("[spawn] claude.exe took 1907 ms to start"; never
// its folder, arguments or environment), and records it, so the jank detector
// (jank-detector.ts) can name the operation in flight during a stall instead
// of a constant label. Only the starts wrapped here are tracked: a stall with
// none of them in flight is reported as such, which classes it as other work
// (another synchronous call, or the browser side's own work), not as nothing.
//
// 2.1.3-beta.24: the last IPC call the main process began
// is kept too (noteIpcCall; ipc-call-tracking.ts notes each one), by its
// channel's name only, never what it carried, so the detector's line for a
// stall over 5 s names it: a stall with no tracked operation in flight still
// says what the main process last started.
//
// 2.1.3-beta.34 (freeze tracking, the 01:27 stall of 10 Dec): every IPC
// handler's synchronous part is an operation too (ipc-call-tracking.ts), and
// so are every program start, a sync file call or a JSON parse or stringify
// over its bound (main-thread-timing.ts). An operation in flight is kept in
// a set until it ends; an ended one is kept only when it held the thread
// MIN_KEEP_MS or more, so the flood of short sends queued behind a stall
// (the owner's keystrokes) never pushes the stall's own operation out, and is
// never named as it. stallReport says which operations ran during a stall:
// those in flight (each covering at least half of it) and the slowest that
// overlapped it and began in its first half (or before it): the messages
// queued during a stall are handled once it ends, before the detector's tick,
// so an op that began late in the window is, for all the detector can tell,
// one of those, and is never named as the stall's.
//
// 2.1.3-beta.37 (crash recovery phase 1, a hang writes its own record): all
// of the above is read once the loop runs again, and a hang ended from Task
// Manager never gets there. So the main thread also keeps the hang label, a
// small block of shared memory the freeze watchdog's worker reads while main
// is held (freeze-watchdog.ts, freeze-watchdog-worker.cjs): the sync file
// call in flight (its name, the file's base name, its drive), the operations
// around it (the labels below, four deep), and two flags (the app is
// quitting; the app waits on the user). Written before each call and cleared
// after it, under a sequence counter (odd while a write is under way), in
// UTF-16 code units, so a name with a space, an accent or an apostrophe
// needs no encoder. Only a base name and a drive ever go in: never a folder,
// an argument, an environment value or a file's content. driveOf is the
// drive rule, plain string work (no file call, no regular expression).
import { logInfo } from './debug-logger'
import { noteProgramStart } from './sync-call-counts'

/** A start that held the main thread longer than this is logged. */
export const SLOW_START_MS = 500

/** An ended operation shorter than this is not kept: it held the thread too
 *  briefly to explain any stall the detector logs (over 1 s). */
export const MIN_KEEP_MS = 5

/** An operation is "in flight" during a stall when it covered at least this
 *  share of it; one that covered less only overlapped it. */
export const IN_FLIGHT_SHARE = 0.5

/** At most this many operations are named as in flight. */
const IN_FLIGHT_MAX = 3

/** The ended ops kept for the detector's next look (each MIN_KEEP_MS or more). */
const KEEP = 64

interface Op { label: string; startedAt: number; endedAt: number | null }

let clock: () => number = () => performance.now()
const live = new Set<Op>()
const ended: Op[] = []

function keep(op: Op): void {
  if (op.endedAt === null || op.endedAt - op.startedAt < MIN_KEEP_MS) return
  ended.push(op)
  if (ended.length > KEEP) ended.splice(0, ended.length - KEEP)
}

/** The program's last path part (either slash), control characters dropped,
 *  at most 80 characters: a log line names the program, nothing else. */
export function programBaseName(program: string): string {
  const last = String(program ?? '').split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  return last.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 80) || 'a program'
}

// The hang label (shared memory the watchdog's worker reads)
//
// The layout, in Int32 slots then UTF-16 units. freeze-watchdog-worker.cjs
// reads the same layout (HANG_LABEL there); a test pins the two equal.
export const HANG_LABEL = Object.freeze({
  /** Int32 slots before the text. */
  ints: 32,
  beat: 0,
  seq: 1,
  depth: 2,
  flags: 3,
  /** Written by the worker: how many drives do not answer now. */
  stuck: 4,
  /** Written by the worker: 1 while the log folder's drive does not answer. */
  logStuck: 5,
  /** Written by the worker: how many drives answer, but have a job in flight
   *  for LATE_MS or more (a drive that may be stopping: the quit guard counts
   *  them with the stuck ones). */
  late: 17,
  /** The sync file call in flight: its index in the timed list, plus one (0: none). */
  call: 6,
  callFileLen: 7,
  callDriveLen: 8,
  /** The operation slots' label lengths, then their drives' lengths. */
  opLen: 9,
  opDriveLen: 13,
  opSlots: 4,
  fileUnits: 80,
  driveUnits: 40,
  opUnits: 96,
  /** UTF-16 offsets after the Int32 slots. */
  callFileAt: 0,
  callDriveAt: 80,
  opsAt: 120,
  /** Units per operation slot: its label, then its drive. */
  opStride: 136,
  units: 664,
  /** Flag bits. */
  quitting: 1,
  userWait: 2,
})

/** The bytes the hang label takes. */
export const HANG_LABEL_BYTES = HANG_LABEL.ints * 4 + HANG_LABEL.units * 2

let hl: { i32: Int32Array; u16: Uint16Array } | null = null
/** How deep in noteMainThreadOp the thread is (whether or not a label is attached). */
let opDepth = 0
/** How many waits on the user are open (an error box). */
let userWaits = 0
/** The spans the main thread waited on the user (Date.now() times). */
let userWaitSpans: Array<{ fromMs: number; toMs: number | null }> = []
const USER_WAIT_SPANS_MAX = 16

/** Attach the hang label to `shared` (the watchdog's start), or detach it (null). */
export function attachHangLabel(shared: SharedArrayBuffer | null): void {
  if (!shared || shared.byteLength < HANG_LABEL_BYTES) { hl = null; return }
  hl = { i32: new Int32Array(shared, 0, HANG_LABEL.ints), u16: new Uint16Array(shared, HANG_LABEL.ints * 4, HANG_LABEL.units) }
  Atomics.store(hl.i32, HANG_LABEL.depth, Math.min(opDepth, 1_000))
}

/** Write `s` at `at`, at most `max` units, control characters dropped: the
 *  length written. */
function putText(u16: Uint16Array, at: number, max: number, s: string): number {
  let n = 0
  for (let i = 0; i < s.length && n < max; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x20 || c === 0x7f) continue
    u16[at + n] = c
    n++
  }
  return n
}

/** The sync file call in flight: `index` in the timed list, the file's base
 *  name and its drive. Called before the call. */
export function setHangCall(index: number, file: string, drive: string): void {
  const h = hl
  if (!h) return
  const { i32, u16 } = h
  Atomics.add(i32, HANG_LABEL.seq, 1)
  i32[HANG_LABEL.callFileLen] = putText(u16, HANG_LABEL.callFileAt, HANG_LABEL.fileUnits, file)
  i32[HANG_LABEL.callDriveLen] = putText(u16, HANG_LABEL.callDriveAt, HANG_LABEL.driveUnits, drive)
  i32[HANG_LABEL.call] = index + 1
  Atomics.add(i32, HANG_LABEL.seq, 1)
}

/** The call has returned (or thrown). */
export function clearHangCall(): void {
  const h = hl
  if (!h) return
  Atomics.add(h.i32, HANG_LABEL.seq, 1)
  h.i32[HANG_LABEL.call] = 0
  Atomics.add(h.i32, HANG_LABEL.seq, 1)
}

/** The app is quitting (stopFreezeWatchdog): one store, no file call. */
export function setQuittingFlag(): void {
  if (hl) Atomics.or(hl.i32, HANG_LABEL.flags, HANG_LABEL.quitting)
}

/** The main thread waits on the user (an error box is open), or no longer does. */
export function setUserWaitFlag(on: boolean, nowMs: number = Date.now()): void {
  if (on) {
    userWaits++
    if (userWaits === 1) {
      userWaitSpans.push({ fromMs: nowMs, toMs: null })
      if (userWaitSpans.length > USER_WAIT_SPANS_MAX) userWaitSpans = userWaitSpans.slice(-USER_WAIT_SPANS_MAX)
    }
  } else if (userWaits > 0) {
    userWaits--
    if (userWaits === 0) { const open = userWaitSpans[userWaitSpans.length - 1]; if (open && open.toMs === null) open.toMs = nowMs }
  }
  if (!hl) return
  if (userWaits > 0) Atomics.or(hl.i32, HANG_LABEL.flags, HANG_LABEL.userWait)
  else Atomics.and(hl.i32, HANG_LABEL.flags, ~HANG_LABEL.userWait)
}

/** Whether the main thread waited on the user at any time from `fromMs` to
 *  `toMs` (Date.now() times): such a stall is the user's, not a freeze. */
export function userWaitedDuring(fromMs: number, toMs: number, nowMs: number = Date.now()): boolean {
  return userWaitSpans.some((s) => s.fromMs <= toMs && (s.toMs ?? nowMs) >= fromMs)
}

/** Drives not answering now, as the worker counts them (0 without a label). */
export function hangStuckDrives(): number {
  return hl ? Atomics.load(hl.i32, HANG_LABEL.stuck) : 0
}

/** Drives that answer but have held a job a quarter second or more, as the
 *  worker counts them (0 without a label). */
export function hangLateDrives(): number {
  return hl ? Atomics.load(hl.i32, HANG_LABEL.late) : 0
}

/** Whether the log folder's drive does not answer now, as the worker sees it. */
export function hangLogDriveStuck(): boolean {
  return hl ? Atomics.load(hl.i32, HANG_LABEL.logStuck) === 1 : false
}

const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
/** 'A:' to 'Z:', made once: a drive letter on a path is a table read, never a new string. */
const DRIVE_LETTERS: readonly string[] = Array.from({ length: 26 }, (_, i) => `${String.fromCharCode(65 + i)}:`)
const letterDrive = (c: number): string => DRIVE_LETTERS[(c | 32) - 97]
const isSep = (c: number) => c === 47 || c === 92

/** The drive of the folder the app started in, read once. */
let startDrive: { platform: string; drive: string } | null = null
function startDriveOf(platform: string): string {
  if (startDrive && startDrive.platform === platform) return startDrive.drive
  let cwd = ''
  try { cwd = process.cwd() } catch { /* none */ }
  const drive = cwd ? driveOfFull(cwd, platform) : ''
  startDrive = { platform, drive: drive || (platform === 'win32' ? '' : '/') }
  return startDrive.drive
}

/** A drive name at most 40 units. */
const capDrive = (s: string) => (s.length > HANG_LABEL.driveUnits ? s.slice(0, HANG_LABEL.driveUnits) : s)

/** The drive of a full path, or '' when it is not one. */
function driveOfFull(p: string, platform: string): string {
  if (platform === 'win32') {
    let s = p
    // The long-path prefixes: \\?\C:\..., \\?\UNC\server\share\...
    if (s.length >= 4 && isSep(s.charCodeAt(0)) && isSep(s.charCodeAt(1)) && s.charCodeAt(2) === 63 && isSep(s.charCodeAt(3))) {
      s = s.slice(4)
      if (s.length >= 4 && (s.charCodeAt(0) | 32) === 117 && (s.charCodeAt(1) | 32) === 110 && (s.charCodeAt(2) | 32) === 99 && isSep(s.charCodeAt(3))) s = `\\\\${s.slice(4)}`
    }
    if (s.length >= 2 && s.charCodeAt(1) === 58 && isLetter(s.charCodeAt(0))) return letterDrive(s.charCodeAt(0))
    // A file URL's path: /C:/...
    if (s.length >= 3 && isSep(s.charCodeAt(0)) && s.charCodeAt(2) === 58 && isLetter(s.charCodeAt(1))) return letterDrive(s.charCodeAt(1))
    if (s.length >= 3 && isSep(s.charCodeAt(0)) && isSep(s.charCodeAt(1))) {
      // A share: \\server\share
      let i = 2
      while (i < s.length && !isSep(s.charCodeAt(i))) i++
      const server = s.slice(2, i)
      let j = i + 1
      while (j < s.length && !isSep(s.charCodeAt(j))) j++
      const share = i < s.length ? s.slice(i + 1, j) : ''
      return capDrive(share ? `\\\\${server}\\${share}` : `\\\\${server}`)
    }
    return ''
  }
  if (s0(p) !== 47) return ''
  for (const pre of ['/Volumes/', '/mnt/', '/net/']) {
    if (p.startsWith(pre)) return capDrive(pre + segment(p, pre.length))
  }
  for (const pre of ['/run/media/', '/media/']) {
    if (p.startsWith(pre)) {
      const user = segment(p, pre.length)
      const name = segment(p, pre.length + user.length + 1)
      return capDrive(name ? `${pre}${user}/${name}` : `${pre}${user}`)
    }
  }
  return '/'
}

const s0 = (p: string) => (p.length > 0 ? p.charCodeAt(0) : -1)
/** The path part that starts at `from`, up to the next slash. */
function segment(p: string, from: number): string {
  const end = p.indexOf('/', from)
  return p.slice(from, end < 0 ? p.length : end)
}

/** The drive a path is on: on Windows the drive letter ('F:') or the share
 *  ('\\server\share'); on macOS and Linux '/Volumes/<name>', '/mnt/<name>',
 *  '/media/<user>/<name>', '/run/media/<user>/<name>' or '/net/<name>' when
 *  the path starts with one, else '/'. A relative path is on the drive of the
 *  folder the app started in. Plain string work, at most 40 units. */
export function driveOf(p: string, platform: string = process.platform): string {
  const s = String(p ?? '')
  return driveOfFull(s, platform) || startDriveOf(platform)
}

/** Whether `p` is a full path (a drive or share on Windows; from / elsewhere). */
export function isFullPath(p: string, platform: string = process.platform): boolean {
  if (platform === 'win32') {
    return (p.length >= 3 && p.charCodeAt(1) === 58 && isLetter(p.charCodeAt(0)) && isSep(p.charCodeAt(2))) ||
      (p.length >= 3 && isSep(p.charCodeAt(0)) && isSep(p.charCodeAt(1)))
  }
  return s0(p) === 47
}

/** A file's base name (either slash), as programBaseName cuts it, without
 *  its 'a program' default: plain string work for the hot path (the label
 *  writer drops control characters and keeps 80 units). */
export function baseNameOf(p: string): string {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  return i >= 0 ? p.slice(i + 1) : p
}

/** Marks a main-thread operation as begun; the returned function ends it.
 *  `drive`: the drive it works on, when it has one (a program run's). */
export function noteMainThreadOp(label: string, drive = ''): () => void {
  const op: Op = { label, startedAt: clock(), endedAt: null }
  live.add(op)
  const at = opDepth
  opDepth++
  const h = hl
  if (h) {
    Atomics.add(h.i32, HANG_LABEL.seq, 1)
    if (at < HANG_LABEL.opSlots) {
      const base = HANG_LABEL.opsAt + at * HANG_LABEL.opStride
      h.i32[HANG_LABEL.opLen + at] = putText(h.u16, base, HANG_LABEL.opUnits, label)
      h.i32[HANG_LABEL.opDriveLen + at] = putText(h.u16, base + HANG_LABEL.opUnits, HANG_LABEL.driveUnits, drive)
    }
    h.i32[HANG_LABEL.depth] = opDepth
    Atomics.add(h.i32, HANG_LABEL.seq, 1)
  }
  let done = false
  return () => {
    if (done) return
    done = true
    op.endedAt = clock()
    live.delete(op)
    keep(op)
    // Off the stack at its own level: one that ends out of order only takes
    // the ones above it with it, and never brings an ended one back.
    opDepth = Math.min(opDepth, at)
    const h2 = hl
    if (h2) {
      Atomics.add(h2.i32, HANG_LABEL.seq, 1)
      h2.i32[HANG_LABEL.depth] = opDepth
      Atomics.add(h2.i32, HANG_LABEL.seq, 1)
    }
  }
}

/** An operation that already ran, from `startedAt` to `endedAt` (the
 *  detector's clock): one timed after the fact, as a sync file call is. */
export function noteFinishedOp(label: string, startedAt: number, endedAt: number): void {
  keep({ label, startedAt, endedAt })
}

/** The detector's clock (performance.now(), or a test's). */
export function mainThreadClock(): number {
  return clock()
}

/** Every op kept, each with its end (now, for one still in flight). */
function opsWithEnds(): Array<{ op: Op; end: number }> {
  const now = clock()
  const out: Array<{ op: Op; end: number }> = []
  for (const op of ended) out.push({ op, end: op.endedAt ?? now })
  for (const op of live) out.push({ op, end: now })
  return out
}

/** The tracked operation that ran on the main thread at any time after
 *  `since` (still running, or ended after it), the longest if several did;
 *  null when none did. On the detector's clock (performance.now()).
 *  A TEST-ONLY SEAM since 2.1.3-beta.34: the jank detector reads stallReport,
 *  and nothing in the app calls this; kept for the tests that pin what an
 *  op covers. */
export function mainThreadOpSince(since: number): string | null {
  let best: Op | null = null
  let bestMs = -1
  for (const { op, end } of opsWithEnds()) {
    if (end <= since) continue
    const ms = end - Math.max(op.startedAt, since)
    if (ms > bestMs) { best = op; bestMs = ms }
  }
  return best ? best.label : null
}

/** One operation as a stall report names it: its own length so far, and how
 *  much of the stall it covered. */
export interface StallOp { label: string; ms: number; overlapMs: number }

/** What ran during a stall from `since` to `until`. */
export interface StallReport {
  /** The operations that covered at least IN_FLIGHT_SHARE of it, most first. */
  inFlight: StallOp[]
  /** Of the operations that overlapped it and began in its first half (or
   *  before it), the one that ran longest. */
  slowest: StallOp | null
}

/** The operations that ran during the stall from `since` to `until` (the
 *  detector's clock). */
export function stallReport(since: number, until: number = clock()): StallReport {
  const gap = Math.max(0, until - since)
  const middle = since + gap / 2
  const overlapping: Array<{ o: StallOp; early: boolean }> = []
  for (const { op, end } of opsWithEnds()) {
    const overlapMs = Math.min(end, until) - Math.max(op.startedAt, since)
    if (overlapMs <= 0) continue
    overlapping.push({ o: { label: op.label, ms: Math.round(end - op.startedAt), overlapMs: Math.round(overlapMs) }, early: op.startedAt < middle })
  }
  const inFlight = overlapping
    .map((x) => x.o)
    .filter((o) => gap > 0 && o.overlapMs >= gap * IN_FLIGHT_SHARE)
    .sort((a, b) => b.overlapMs - a.overlapMs)
    .slice(0, IN_FLIGHT_MAX)
  let slowest: StallOp | null = null
  for (const { o, early } of overlapping) if (early && (!slowest || o.ms > slowest.ms)) slowest = o
  return { inFlight, slowest }
}

/** How deep in timedStart calls the thread is: a start inside another (an
 *  app wrapper around a timed Node call) is timed once, by the outer one. */
let startDepth = 0

/** Runs `start` (a synchronous program start), timing it on the main thread.
 *  Returns what it returns; an error it throws goes on to the caller. With
 *  `how` 'run', the call ran the program to its end (spawnSync, execFileSync),
 *  and its label and log line say so. `drive`: the drive the program is on
 *  (main-thread-timing.ts finds it), for the hang label; never a folder. */
export function timedStart<T>(program: string, start: () => T, how: 'start' | 'run' = 'start', drive = ''): T {
  if (startDepth > 0) return start()
  const name = programBaseName(program)
  const end = noteMainThreadOp(`${how} of ${name}`, drive)
  const t0 = clock()
  startDepth++
  try {
    return start()
  } finally {
    startDepth--
    const ms = clock() - t0
    end()
    // Counted for the hour's line (betas; a no-op otherwise): which programs, how often, how long.
    noteProgramStart(name, ms)
    if (ms > SLOW_START_MS) {
      const line = how === 'run'
        ? `[spawn] ${name} ran ${Math.round(ms)} ms on the main thread`
        : `[spawn] ${name} took ${Math.round(ms)} ms to start`
      try { logInfo(line) } catch { /* logging never breaks a start */ }
    }
  }
}

/** The last IPC call the main process began: its channel, and when. */
let lastIpc: { channel: string; at: number } | null = null

/** A channel's name as a log line may carry it: letters, digits and `:._-`
 *  only, at most 80 characters. Channel names are the app's own constants;
 *  this keeps anything else out of the log all the same. */
export function ipcChannelName(channel: unknown): string {
  return String(channel ?? '').replace(/[^A-Za-z0-9:._-]/g, '').slice(0, 80) || 'an unnamed channel'
}

/** An IPC call began on `channel` (ipc-call-tracking.ts): noted by name only. */
export function noteIpcCall(channel: unknown): void {
  lastIpc = { channel: ipcChannelName(channel), at: clock() }
}

/** The last IPC call the main process began, and when (the detector's
 *  clock); null when none has. */
export function lastIpcCall(): { channel: string; at: number } | null {
  return lastIpc
}

/** Test-only: the clock the detector and the ops share. */
export function _setMainThreadClockForTest(now: () => number): void {
  clock = now
}

/** Test-only: forget every op and the last IPC call, restore the real clock,
 *  and detach the hang label. */
export function _resetMainThreadOpsForTest(): void {
  live.clear()
  ended.length = 0
  lastIpc = null
  startDepth = 0
  clock = () => performance.now()
  hl = null
  opDepth = 0
  userWaits = 0
  userWaitSpans = []
  startDrive = null
}
