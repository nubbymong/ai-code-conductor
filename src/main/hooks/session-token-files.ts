// The token-bearing files a local Claude Code session start writes into
// ~/.claude, protected on their own (2.1.3-beta.35, planning #579).
//
// A local session start writes three files into ~/.claude that carry a
// session's secret: its settings once its hooks are in (the hooks token), its
// MCP config (the MCP token) and its status line's address file (the status
// token). Until beta.34 each writer first made the whole of ~/.claude
// owner-only with icacls, on the main thread. ~/.claude is the user's own
// Claude Code folder, and a large tree: when another tool added a reader to it
// (a sandbox's setup granting its group read on every entry of the user's
// profile), that re-lock rewrote the access list of every file under it, each
// icacls run was killed at its time limit before the tree was done, so the
// folder was never proven, and every start, and every session kept through an
// update at the next start, ran it again: 21 s and multi-minute freezes, and a
// start killed while it held.
//
// Now the app leaves ~/.claude's access list as the user and their other
// tools set it, and fights no entry another tool adds there. Each token file
// has an access list of its own instead: the user and SYSTEM, explicit, and
// protected (nothing passed down from any folder reaches it, now or later; a
// move within the volume keeps it). Such a file cannot be made with Node's own
// calls, so the app makes empty ones AHEAD, off the main thread (a "blank"
// each): in its own folder in ~/.claude (localSessionStagingDir), proven
// owner-only, so a blank inherits that pair; then icacls /inheritance:d makes
// the pair the blank's own, for all of a batch in one run, and one read of
// the batch proves each (account-profiles.ts protectFilesOwnerOnlyOffThread).
// A token is then written into a blank this run proved within the last ten
// minutes, and the blank is moved over the file's path: owner-only from its
// first byte, and staying so wherever ~/.claude's own list goes. Nothing on
// the main thread starts a program.
//
// Review round 2 (planning #579): a start SETS ASIDE every blank its writes
// will take before its spawn (reserveSessionTokenFiles: TOKEN_FILES_PER_START
// and the two of their way back, counted from the code), and its writes take
// those first (by its session id). One that cannot have them all from what
// is to hand waits, off the main thread, for a batch made for it: the batch
// is sized to what every start then waiting still needs, starts asked for
// together share it, and one still short after it waits for the next. So
// tabs started together (a restore, Start the rest) each get every file. A
// start waits until it has them, or until the batch FAILS (proved none: the
// staging folder could not be made owner-only, or the blanks not read back
// as owner-only), bounded by TOKEN_FILES_WAIT_MS; then it starts without
// them, its writes are refused, the log says why and its tab says so
// (pty-handlers.ts: "Started without app tools", Restart).
//
// Review round 3 (planning #579): a tab whose session the update kept sets
// aside a whole start's too, for its take-over can be refused and the start
// then goes on as a fresh launch; a set is given back only at its session's
// own end or at a failed or refused start (never at the kept session's
// cleanup); one failed write drops the store, not other starts' sets, which
// each write checks again; a start is counted among those waiting before its
// first look at the store, so the batch that look starts is sized to it.
//
// Review round 4 (planning #579): what a take-over of a kept session leaves of
// its start's set (it writes one file of the seven) goes back to the store
// as soon as it has written it (giveBackSessionTokenFiles), so a restore
// after an update makes about one blank a tab, not seven; the rest of a
// batch's synchronous file work (the staging folder looked at, expired and
// earlier runs' blanks removed) is noted for freeze tracking too; and a start
// holding its whole set whose own write of its hooks or its MCP config fails
// is marked (markStartWithoutAppFiles) so its tab says it started without the
// app tools, as one whose batch failed does.
//
// With no proven blank to hand (none made yet, the step ahead failed, every
// blank older than ten minutes), a token is NOT written
// (fail closed): the writer gets an error with a fixed reason and logs it with
// the file's name, and the session starts without that file (its status line
// on the status file, without the app's hooks, or without the app's MCP
// server; per-session-settings.ts, session-hooks-writer.ts). A write that
// carries no secret (an empty status line address file, a session's settings
// before its hooks are in, an MCP config with no server in it) still goes
// straight to its path, as before.
//
// Off Windows a file's own mode protects it from its first byte (the shared
// atomic write creates it exclusive, 0600), so the write goes straight to its
// folder, as before, and no folder's mode is changed. On Windows before main
// has armed it (start-off-thread.ts: a unit test that drives a writer alone)
// the same.
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import {
  atomicWriteSecure, credentialDirHardeningStartsIcacls, forgetHardenedDir, hardenCredentialDirOffThread,
  mkdirSecure, protectFilesOwnerOnlyOffThread, realFolderId,
} from '../account-profiles'
import { renameWithRetry } from '../atomic-write'
import { noteMainThreadOp } from '../main-thread-ops'
import { logWarn } from '../debug-logger'
import { startWorkOffThreadOnly } from '../start-off-thread'
import { localSessionStagingDir } from './local-session-files-dir'

const IS_WINDOWS = process.platform === 'win32'
/** A token file's mode off Windows (and a blank's). */
const TOKEN_FILE_MODE = 0o600
/** How long a blank's proof holds, as a folder's does (account-profiles.ts
 *  HARDENED_DIR_TTL_MS): an older blank is not written into. */
export const BLANK_PROOF_MS = 10 * 60 * 1000
/** A start wants the next batch made ahead when fewer blanks than this would
 *  still be within their ten minutes a minute from now: a start's writes
 *  come within seconds of its wait, never a minute. */
const BLANK_WANT_MARGIN_MS = 60 * 1000
/**
 * The token files one local Claude Code start writes, counted from the code
 * (review round 2, planning #579; pinned, writer by writer, by
 * tests/unit/main/session-token-files-per-start.test.ts, which fails when a
 * writer is added):
 *   1. its status line's address (per-session-settings.ts
 *      writeLocalSessionStatusUrl, from writeLocalSessionSettings);
 *   2. the hooks in its settings file (session-hooks-writer.ts injectHooks);
 *   3. its MCP config with the app's server in it (per-session-settings.ts
 *      writeLocalSessionMcpConfig);
 * and, for a session whose terminal its helper holds, at its holder's launch
 * (session-helper/manager.ts beforeLaunch):
 *   4. its hooks switched to the helper (switchHooksToHelper);
 *   5. its MCP config switched to the helper's relay (switchMcpConfigToHelper).
 * Its settings file before its hooks, and an MCP config with no server in
 * it, carry no token and take no blank.
 */
export const TOKEN_FILES_PER_START = 5
/** When the holder then refuses that launch, both switches are put back
 *  (each one's way back, in the same writers) before the usual start reads
 *  the files. */
export const TOKEN_FILES_WAY_BACK = 2
/** What a start sets aside ahead of its spawn: every one of them, so its
 *  last write finds a blank as its first did. */
export const TOKEN_FILES_RESERVED_PER_START = TOKEN_FILES_PER_START + TOKEN_FILES_WAY_BACK
/** A start that takes over a session an update kept for its tab writes one:
 *  its status line's address, again (providers/claude/lifecycle.ts
 *  claudeTakeOver); its other files are the ones its launch wrote. It sets
 *  aside a whole start's all the same (TOKEN_FILES_RESERVED_PER_START): the
 *  take-over can be refused (the kept session runs on another account, or its
 *  helper is updating or quitting), and the start then goes on as a fresh
 *  launch, which writes the rest. Once a take-over has succeeded, the other
 *  six go back to the store at once (giveBackSessionTokenFiles,
 *  sessions/launch-bindings.ts takeOverKeptLaunch), not at the blanks' ten
 *  minutes. */
export const TOKEN_FILES_PER_TAKE_OVER = 1

/** A batch fills the store to at least this many: two starts' worth and two
 *  more. */
export const BLANKS_TARGET = 16
/** Fewer than this left in the store (fresh, as above, not set aside): a
 *  write or a start that takes one starts the next batch off the thread, so
 *  the next start finds its set to hand. One start's worth and one more. */
export const BLANKS_LOW = 8
/** The most one batch makes: nine starts' worth and one more. More starts
 *  waiting at once are served by the batch after it. */
export const BLANKS_BATCH_MAX = 64
/**
 * The most a start waits for its token files, in all: the batches it waits
 * for each start their runs off the main thread, every run ended by its own
 * time limit (account-profiles.ts ICACLS_TIMEOUT_MS, 5 s), and a batch on the
 * staging folder, a small folder of the app's own, takes well under a second
 * (two runs, or seven at the first of a run: the folder read, made owner-only
 * and read back, then the blanks' lists made their own and read). Six run
 * limits: past it the batches are not answering, which is counted as their
 * failure (the start goes without its files, and says so), not waited out.
 */
export const TOKEN_FILES_WAIT_MS = 30 * 1000
/** After a batch that proved none, how long before another is tried: a start
 *  meanwhile does not wait for it, and its token files are not written. */
export const RETRY_AFTER_FAILURE_MS = 2 * 60 * 1000
/** A blank's name: this process's id, its batch, its number. */
const BLANK_RE = /^tok-\d+-[0-9a-f]{16}-\d+\.blank$/
/** A blank older than this on disk was left by a run that ended (this run's
 *  own are dropped at ten minutes, and the folder is shared with another
 *  copy of the app, such as a dev build, whose own are younger). */
const STALE_BLANK_MS = 60 * 60 * 1000

/** A blank this run made and proved: its path, its file identity then, and
 *  when the read that proved it began (performance.now()). */
interface Blank { file: string; id: string; at: number }

/** Proven blanks, oldest first, set aside for no start. */
let blanks: Blank[] = []
/** Blanks set aside for a session's start, by its id, oldest first: its
 *  writes take these first (writeSessionTokenFile's `sessionId`). */
const reserved = new Map<string, Blank[]>()
/** What each start waiting for a batch asked for in all, by its id: the
 *  next batch is sized to what they still need. */
const waiting = new Map<string, number>()
/** Sessions whose start could not have its token files: the batch failed.
 *  Their token writes are refused, so the tab's word that the session started
 *  without the app's tools is true. Cleared by the next start of the id. */
const startedWithout = new Set<string>()
/** Sessions whose start held its whole set but whose own write of the hooks or
 *  of the MCP config (the two files the app's hooks and tools come from)
 *  failed or was refused (review round 4, planning #579): they started
 *  without those, and their tab says so. Separate from startedWithout, so the
 *  rest of the session's writes still go. Cleared at the session's end and at
 *  the next start of the id. */
const writeFailed = new Set<string>()
/** Blanks proven and kept, in all, this run: whether a batch added any. */
let blanksMade = 0
/** Blanks dropped from the store (too old, or after a failure), removed by
 *  the next batch, off the write's path. */
let dropped: string[] = []
/** The batch under way off the main thread, which a second call joins. */
let proving: Promise<boolean> | null = null
/** When the last batch left no proven blank to hand (performance.now()), or null. */
let failedAt: number | null = null

/** The message of the error a refused token write throws: fixed words, no path. */
export const TOKEN_FILE_NOT_READY = 'the app\'s owner-only files for a session were not ready, so this file was not written'
const NOT_READY_CODE = 'ETOKENFILENOTREADY'

/** Whether `err` is a token write refused for want of a proven blank. */
export function isTokenFileNotReady(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === NOT_READY_CODE
}

/** A file's identity when it is a real file (never a link), else null. */
function realFileId(file: string): string | null {
  try {
    const st = fs.lstatSync(file, { bigint: true })
    return !st.isSymbolicLink() && st.isFile() ? `${st.dev}:${st.ino}` : null
  } catch { return null }
}

/** Whether `b` will still be within its proof `margin` ms after `now`. */
function isFresh(b: Blank, now: number, margin = 0): boolean {
  const age = now - b.at
  return age >= 0 && age < BLANK_PROOF_MS - margin
}

/** How many blanks in the store (set aside for no start) will still be
 *  within their proof `margin` ms from now. */
function freshBlanks(margin: number): number {
  const now = performance.now()
  return blanks.filter((b) => isFresh(b, now, margin)).length
}

function recentlyFailed(): boolean {
  if (failedAt === null) return false
  const age = performance.now() - failedAt
  if (age >= 0 && age < RETRY_AFTER_FAILURE_MS) return true
  failedAt = null
  return false
}

/**
 * Whether a token file written now can be: on Windows, armed, a blank this
 * run proved within the last ten minutes is to hand. One look at the store,
 * never a program start. Off Windows or unarmed, false (the write goes
 * straight to its path). Never throws.
 */
export function sessionStagingReady(): boolean {
  return IS_WINDOWS && startWorkOffThreadOnly() && freshBlanks(0) > 0
}

/**
 * Whether a session start should wait for prepareSessionStagingDir before its
 * spawn: on Windows, armed, while fewer than BLANKS_LOW blanks will still be
 * fresh a minute from now, unless a batch left none within the last two
 * minutes (RETRY_AFTER_FAILURE_MS). Starts nothing; never throws.
 */
export function sessionStagingWanted(): boolean {
  if (!IS_WINDOWS || !startWorkOffThreadOnly()) return false
  try {
    return freshBlanks(BLANK_WANT_MARGIN_MS) < BLANKS_LOW && !recentlyFailed()
  } catch {
    return false
  }
}

/**
 * Make the next batch of blanks, off the main thread: the staging folder made
 * (as a credential folder is made: no link below ~/.claude) and proven
 * owner-only (hardenCredentialDirOffThread with its proving read: nothing
 * when the memo already has it), what was dropped removed, then empty files
 * made in it (exclusive, 0600) to fill the store to BLANKS_TARGET, given a list
 * of their own and read back (protectFilesOwnerOnlyOffThread), each proven one
 * kept only if it is still the file made and the folder still the one
 * proven. True when a proven blank is to hand once it is done; false (and no
 * start waits for another for two minutes) otherwise. A second call while
 * one runs joins it: the same icacls runs are never started twice side by
 * side. Off Windows, false and nothing done. Never rejects.
 */
export function prepareSessionStagingDir(): Promise<boolean> {
  if (!IS_WINDOWS) return Promise.resolve(false)
  if (proving) return proving
  const run = (async (): Promise<boolean> => {
    let ok = false
    try { ok = await makeBlanks() } catch { ok = false }
    failedAt = ok ? null : performance.now()
    return ok
  })()
  proving = run
  void run.then(() => { if (proving === run) proving = null })
  return run
}

async function makeBlanks(): Promise<boolean> {
  const dir = localSessionStagingDir()
  tidyStagingDir(dir, lookAtStagingDir(dir))
  // Review round 2 (planning #579): sized to what every start waiting still
  // needs, and the store's margin after them; at most BLANKS_BATCH_MAX.
  const want = Math.min(BLANKS_BATCH_MAX, Math.max(BLANKS_TARGET, stillNeeded() + BLANKS_LOW) - freshBlanks(BLANK_WANT_MARGIN_MS))
  if (want <= 0) return true
  await hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
  const folderId = realFolderId(dir)
  // Only in a folder the read proved: what a blank inherits there is the pair.
  if (folderId === null || credentialDirHardeningStartsIcacls(dir)) return freshBlanks(0) > 0
  const batch = randomBytes(8).toString('hex')
  const made: Array<{ file: string; name: string; id: string }> = []
  // Up to BLANKS_BATCH_MAX synchronous creates in one turn of the main
  // thread: noted, by their number alone, so freeze tracking names a stall in
  // them (review round 3, planning #579).
  const endMake = noteMainThreadOp(`make of ${want} blanks`)
  try {
    for (let i = 0; i < want; i++) {
      const name = `tok-${process.pid}-${batch}-${i}.blank`
      const file = path.join(dir, name)
      try {
        fs.writeFileSync(file, '', { flag: 'wx', mode: TOKEN_FILE_MODE })
      } catch {
        break
      }
      const id = realFileId(file)
      if (id === null) { removeQuietly(file); continue }
      made.push({ file, name: name.toLowerCase(), id })
    }
  } finally {
    endMake()
  }
  if (made.length === 0) return freshBlanks(0) > 0
  // Dated from before the read that proves them, never after it.
  const at = performance.now()
  const proven = await protectFilesOwnerOnlyOffThread(path.join(dir, `tok-${process.pid}-${batch}-*.blank`))
  const sameFolder = realFolderId(dir) === folderId
  const endCheck = noteMainThreadOp(`check of ${made.length} blanks`)
  try {
    for (const m of made) {
      if (sameFolder && proven.has(m.name) && realFileId(m.file) === m.id) { blanks.push({ file: m.file, id: m.id, at }); blanksMade++ }
      else removeQuietly(m.file)
    }
  } finally {
    endCheck()
  }
  return freshBlanks(0) > 0
}

/** The staging folder made (as a credential folder is: no link below
 *  ~/.claude) and listed, for the blanks another run left: the names in it
 *  that are blanks' and not this run's own (which are tracked here: a blank
 *  of this run is in the store, in a start's set, or in `dropped`, and is
 *  never looked at again by the sweep). One noted main-thread operation
 *  (review round 4, planning #579). */
function lookAtStagingDir(dir: string): string[] {
  const end = noteMainThreadOp('look at the staging folder')
  try {
    mkdirSecure(dir)
    let names: string[]
    try { names = fs.readdirSync(dir) } catch { return [] }
    const own = `tok-${process.pid}-`
    return names.filter((name) => BLANK_RE.test(name) && !name.startsWith(own))
  } finally {
    end()
  }
}

/** Blanks past their proof leave the store and every start's set; what was
 *  dropped is returned, for the tidy to remove. In memory only. */
function expireBlanks(): string[] {
  const now = performance.now()
  const keep: Blank[] = []
  for (const b of blanks) {
    if (isFresh(b, now)) keep.push(b)
    else dropped.push(b.file)
  }
  blanks = keep
  for (const sid of [...reserved.keys()]) freshSetOf(sid)
  const gone = dropped
  dropped = []
  return gone
}

/** The blanks that expired removed, and those an earlier run left (`earlier`:
 *  the folder is the app's own, so anything named so in it was the app's)
 *  removed when older than an hour; a dev build's younger ones are its own.
 *  An lstat and an unlink a blank, on the main thread under real-time
 *  scanning, as one noted operation by their number alone (review round 4,
 *  planning #579). */
function tidyStagingDir(dir: string, earlier: string[]): void {
  const gone = expireBlanks()
  const n = gone.length + earlier.length
  if (n === 0) return
  const end = noteMainThreadOp(`tidy of ${n} blanks`)
  try {
    for (const f of gone) removeQuietly(f)
    const cutoff = Date.now() - STALE_BLANK_MS
    for (const name of earlier) {
      const full = path.join(dir, name)
      try {
        const st = fs.lstatSync(full)
        if (st.isFile() && st.mtimeMs < cutoff) fs.unlinkSync(full)
      } catch { /* best-effort */ }
    }
  } finally {
    end()
  }
}

function removeQuietly(file: string): void {
  try { fs.unlinkSync(file) } catch { /* gone already */ }
}

/** The oldest blank still within its proof, out of the store; older ones are
 *  dropped (removed by the next batch). */
function takeBlank(): Blank | null {
  const now = performance.now()
  while (blanks.length > 0) {
    const b = blanks.shift() as Blank
    if (isFresh(b, now)) return b
    dropped.push(b.file)
  }
  return null
}

/** The blanks set aside for `sessionId` still within their proof (older ones
 *  dropped, removed by the next batch); the set is forgotten once empty. */
function freshSetOf(sessionId: string): Blank[] {
  const set = reserved.get(sessionId)
  if (!set) return []
  const now = performance.now()
  const keep: Blank[] = []
  for (const b of set) {
    if (isFresh(b, now)) keep.push(b)
    else dropped.push(b.file)
  }
  if (keep.length > 0) reserved.set(sessionId, keep)
  else reserved.delete(sessionId)
  return keep
}

/** What the starts waiting for a batch still need, in all. */
function stillNeeded(): number {
  let n = 0
  for (const [sid, need] of waiting) n += Math.max(0, need - freshSetOf(sid).length)
  return n
}

/** Top up `sessionId`'s set from the store to `need` blanks; true once it
 *  holds them all. What it took stays set aside for it either way (a start
 *  waiting for a batch then needs only the rest), and a store left low starts
 *  the next batch off the thread. */
function reserveNow(sessionId: string, need: number): boolean {
  // A start's look at the store comes before any write of its own: a mark of
  // a write that failed is the last start's of this id, not this one's.
  writeFailed.delete(sessionId)
  const set = freshSetOf(sessionId)
  while (set.length < need) {
    const b = takeBlank()
    if (!b) break
    set.push(b)
  }
  if (set.length > 0) reserved.set(sessionId, set)
  if (sessionStagingWanted()) void prepareSessionStagingDir()
  if (set.length < need) return false
  startedWithout.delete(sessionId)
  return true
}

/**
 * Set aside, now, `need` proven blanks for the start of `sessionId` (its
 * writes take them first: writeSessionTokenFile's `sessionId`), from what the
 * store holds. True once its set holds them all, or when nothing is needed
 * (off Windows, before main has armed it, or `need` 0). One look at the store,
 * never a program start; what it takes stays set aside for that start. A
 * store left low starts the next batch off the thread. Never throws.
 */
export function reserveSessionTokenFilesNow(sessionId: string, need: number): boolean {
  if (!IS_WINDOWS || !startWorkOffThreadOnly() || need <= 0) return true
  try {
    return reserveNow(sessionId, need)
  } catch {
    return false
  }
}

/** `p`, or 'late' once `ms` have passed first; no timer left behind. */
async function settledWithin<T>(p: Promise<T>, ms: number): Promise<T | 'late'> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), ms)
    ;(timer as { unref?: () => void }).unref?.()
  })
  try {
    return await Promise.race([p, late])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * The start of `sessionId` given its `need` token files ahead of its spawn
 * (review round 2, planning #579): set aside from the store when it holds
 * them, or else waited for, off the main thread: the start counts among those
 * waiting, so the batch it waits for (prepareSessionStagingDir, which a
 * start asked for meanwhile joins) is sized to what all of them still need;
 * one still short after a batch (it joined one already sized, or a start
 * before it took the last) waits for the next. True once its set holds them
 * all. False when a batch FAILED (proved none, or added none while this start
 * was still short) or none settled within `waitMs` (TOKEN_FILES_WAIT_MS:
 * counted as a failure, not waited out): then what it holds goes back to the
 * store, the start goes without its token files (its writes are refused, so
 * sessionStartsWithoutTokenFiles is true until its id starts again), and the
 * log says why. Off Windows or unarmed, true at once. Never rejects.
 */
export async function reserveSessionTokenFiles(sessionId: string, need: number, waitMs: number = TOKEN_FILES_WAIT_MS): Promise<boolean> {
  if (!IS_WINDOWS || !startWorkOffThreadOnly() || need <= 0) return true
  startedWithout.delete(sessionId)
  writeFailed.delete(sessionId)
  let why = 'its token files could not be set aside'
  try {
    // Counted among those waiting before its first look at the store, so a
    // batch that look starts is sized to it (review round 3, planning #579).
    waiting.set(sessionId, Math.max(need, waiting.get(sessionId) ?? 0))
    if (reserveNow(sessionId, need)) return true
    const began = performance.now()
    for (;;) {
      const left = waitMs - (performance.now() - began)
      if (left <= 0) { why = `no batch of owner-only files was ready within ${Math.round(waitMs / 1000)} s`; break }
      const madeBefore = blanksMade
      const batch = await settledWithin(prepareSessionStagingDir(), left)
      if (reserveNow(sessionId, need)) return true
      if (batch === 'late') { why = `no batch of owner-only files was ready within ${Math.round(waitMs / 1000)} s`; break }
      if (batch === false) { why = 'the batch of owner-only files failed (none was made and proven owner-only)'; break }
      if (blanksMade === madeBefore) { why = 'the batch of owner-only files added none'; break }
    }
  } catch {
    why = 'its token files could not be set aside'
  } finally {
    waiting.delete(sessionId)
  }
  try { goesWithout(sessionId, why) } catch { /* refused all the same */ }
  return false
}

/** The start of `sessionId` goes without its token files: what it holds goes
 *  back to the store, its writes are refused from now on, and the log says why. */
function goesWithout(sessionId: string, why: string): void {
  giveBack(sessionId)
  startedWithout.add(sessionId)
  logWarn(`[spawn] Session ${sessionId} starts without the app's hooks and tools: ${why}; a Restart of the tab tries again`)
}

/** What is set aside for `sessionId` and still fresh, back into the store,
 *  oldest first. */
function giveBack(sessionId: string): void {
  const set = freshSetOf(sessionId)
  reserved.delete(sessionId)
  if (set.length === 0) return
  blanks = [...blanks, ...set].sort((a, b) => a.at - b.at)
}

/** Whether the last start of `sessionId` went without its token files (its
 *  batch failed) or without its hooks or its MCP config (its own write of one
 *  failed, markStartWithoutAppFiles): the tab says so. Never throws. */
export function sessionStartsWithoutTokenFiles(sessionId: string): boolean {
  return startedWithout.has(sessionId) || writeFailed.has(sessionId)
}

/**
 * The start of `sessionId` held its whole set, but its own write of its hooks
 * or of its MCP config failed or was refused (hooks/session-hooks-writer.ts
 * injectHooks; hooks/per-session-settings.ts, when no MCP config is there
 * after its write): it goes on without those files, and its tab says so
 * (sessionStartsWithoutTokenFiles, read once the spawn has run:
 * ipc/pty-handlers.ts). A mark apart from the batch's: the rest of its writes
 * still go. Not made for a write that fails safe: a status line's address
 * falls back to file delivery, and a switch to the helper (and its way back)
 * leaves the file as it was, so the session stays on the gateway's hooks and
 * the loopback MCP server and loses nothing; those are written after the
 * spawn has answered, and so could not be said on it. Never throws.
 */
export function markStartWithoutAppFiles(sessionId: string): void {
  try { writeFailed.add(sessionId) } catch { /* the tab is not told; the log said why */ }
}

/**
 * The session `sessionId` has ended (its own exit, or the unwinding of a
 * launch that failed: sessions/launch-bindings.ts unbindLaunchFiles and
 * removeFailedLaunchFiles), or its start was refused after the set was set
 * aside (spawn-folders-ahead.ts giveBackStartTokenFiles): what is still set
 * aside for it goes back to the store, and its mark of a start without its
 * files is forgotten. Not called from a kept session's cleanup: that session
 * shares its id with its tab's start, which may be going on as a fresh launch
 * (review round 3, planning #579). Never throws.
 */
export function forgetSessionTokenFiles(sessionId: string): void {
  try {
    giveBack(sessionId)
    startedWithout.delete(sessionId)
    writeFailed.delete(sessionId)
  } catch { /* nothing set aside */ }
}

/**
 * What is still set aside for `sessionId` goes back to the store at once, and
 * the session's marks of a start without its files are KEPT (its tab still
 * says it). Called once a take-over of a session an update kept has written
 * its one file (sessions/launch-bindings.ts takeOverKeptLaunch): the tab set
 * a whole start's aside, since the take-over can be refused, and a take-over
 * that succeeded needs one; the other six would wait for their ten minutes
 * and be made again by the next batch, seven blanks a kept tab in a restore.
 * Never throws.
 */
export function giveBackSessionTokenFiles(sessionId: string): void {
  try { giveBack(sessionId) } catch { /* nothing set aside */ }
}

/** A token write's blank: the oldest still fresh of its session's set, else
 *  the store's; none for a session that went without its files. */
function takeBlankFor(sessionId: string | undefined): Blank | null {
  if (sessionId === undefined) return takeBlank()
  if (startedWithout.has(sessionId)) return null
  const set = freshSetOf(sessionId)
  const b = set.shift()
  if (b) {
    if (set.length > 0) reserved.set(sessionId, set)
    else reserved.delete(sessionId)
    return b
  }
  return takeBlank()
}

/** A write into a blank failed before its move (the blank itself is removed
 *  already): whatever this run proved about the staging folder is not serving
 *  it now. The store is dropped and the folder's proof forgotten
 *  (forgetHardenedDir), so the next start waits for a batch made and proven
 *  again. What other starts set aside is kept (review round 3, planning #579):
 *  each of those blanks is checked again at its own write (a real file, size 0,
 *  one name, its identity, ten minutes), so a start past its hold is not left
 *  without its files, with nothing on its tab, by a write that was not its own. */
function stagingFailed(): void {
  for (const b of blanks) dropped.push(b.file)
  blanks = []
  try { forgetHardenedDir(localSessionStagingDir()) } catch { /* nothing remembered */ }
}

/**
 * Write a session's token-bearing file at `file` (in ~/.claude), replacing
 * what is there in one move. Its folder is made as a credential folder is
 * (mkdirSecure: no link below ~/.claude); its access list is not touched.
 *
 * On Windows, armed, when `data` carries a secret (it is not empty, and the
 * caller did not say `holdsSecret: false`): written into a blank this run
 * proved owner-only within the last ten minutes (still the file proven, empty,
 * with one name), and the blank moved over `file`. The blank is the oldest of
 * those set aside for the start of `sessionId` (reserveSessionTokenFiles),
 * else the store's; with fewer than BLANKS_LOW left in the store the next
 * batch is started off the thread. With none to hand, or for a session whose
 * start went without its files (sessionStartsWithoutTokenFiles), nothing is
 * written: it throws TOKEN_FILE_NOT_READY (isTokenFileNotReady) and starts
 * the next batch. Otherwise the shared atomic write into the file's own
 * folder, at 0600. Throws as atomicWriteSecure does, having removed the blank
 * it took; starts no program on this thread.
 */
export function writeSessionTokenFile(file: string, data: string, opts: { holdsSecret?: boolean; sessionId?: string } = {}): void {
  mkdirSecure(path.dirname(file))
  const secret = data.length > 0 && opts.holdsSecret !== false
  if (!IS_WINDOWS || !secret || !startWorkOffThreadOnly()) {
    atomicWriteSecure(file, data, TOKEN_FILE_MODE)
    return
  }
  const blank = takeBlankFor(opts.sessionId)
  if (sessionStagingWanted()) void prepareSessionStagingDir()
  if (!blank) throw Object.assign(new Error(TOKEN_FILE_NOT_READY), { code: NOT_READY_CODE })
  // One main-thread operation by the file's name, as the shared atomic write
  // is (2.1.3-beta.34 freeze tracking), so a stall it held is named.
  const end = noteMainThreadOp(`write of ${path.basename(file)}`)
  try {
    writeIntoBlank(blank, data)
    try {
      renameWithRetry(blank.file, file)
    } catch (err) {
      removeQuietly(blank.file)
      throw err
    }
  } finally {
    end()
  }
}

/** `data` written into `blank`, which must still be the empty file proven
 *  (one name, the same identity, before and once it is opened); anything
 *  else removes it, drops the store (stagingFailed) and throws. */
function writeIntoBlank(blank: Blank, data: string): void {
  let fd: number | null = null
  try {
    const st = fs.lstatSync(blank.file, { bigint: true })
    if (st.isSymbolicLink() || !st.isFile() || st.nlink !== 1n || st.size !== 0n || `${st.dev}:${st.ino}` !== blank.id) {
      throw new Error('a blank was not the file this run proved')
    }
    // Opened, not made: it keeps the list it was proven with.
    fd = fs.openSync(blank.file, 'r+')
    const opened = fs.fstatSync(fd, { bigint: true })
    if (`${opened.dev}:${opened.ino}` !== blank.id || opened.size !== 0n) throw new Error('a blank was not the file this run proved')
    fs.writeFileSync(fd, data, { encoding: 'utf-8' })
    const shut = fd
    fd = null
    fs.closeSync(shut)
  } catch (err) {
    if (fd !== null) { try { fs.closeSync(fd) } catch { /* the first error is the one thrown */ } }
    removeQuietly(blank.file)
    stagingFailed()
    throw err
  }
}

/** Test seam: as at the start of a run. */
export function _resetSessionTokenFilesForTest(): void {
  blanks = []
  dropped = []
  proving = null
  failedAt = null
  reserved.clear()
  waiting.clear()
  startedWithout.clear()
  writeFailed.clear()
  blanksMade = 0
}

/** Test seam: the blanks set aside for `sessionId`'s start, oldest first. */
export function _reservedForTest(sessionId: string): string[] {
  return (reserved.get(sessionId) ?? []).map((b) => b.file)
}

/** Test seam: the proven blanks' paths, oldest first. */
export function _blanksForTest(): string[] {
  return blanks.map((b) => b.file)
}
