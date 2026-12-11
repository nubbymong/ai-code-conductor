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
// the main thread starts a program: a session start waits, bounded, for the
// blanks ahead of its spawn (spawn-folders-ahead.ts), and a write that takes
// one starts the next batch off the thread when few are left.
//
// With no proven blank to hand (none made yet, the step ahead failed or ran
// past its wait, every blank older than ten minutes), a token is NOT written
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
/** Blanks a batch fills the store to. A start takes up to four (the status
 *  line's address, the hooks, the MCP config, its switch to the helper). */
export const BLANKS_TARGET = 16
/** Fewer than this left (fresh, as above): a start waits for the next batch
 *  ahead of its spawn, and a write that takes one starts it off the thread.
 *  Two starts' worth, so tabs started together do not run out between one
 *  start's wait and its writes. */
export const BLANKS_LOW = 8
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

/** Proven blanks, oldest first. */
let blanks: Blank[] = []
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

/** How many blanks will still be within their proof `margin` ms from now. */
function freshBlanks(margin: number): number {
  const now = performance.now()
  return blanks.filter((b) => { const age = now - b.at; return age >= 0 && age < BLANK_PROOF_MS - margin }).length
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
  mkdirSecure(dir)
  dropOld()
  sweep(dir)
  const want = BLANKS_TARGET - freshBlanks(BLANK_WANT_MARGIN_MS)
  if (want <= 0) return true
  await hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
  const folderId = realFolderId(dir)
  // Only in a folder the read proved: what a blank inherits there is the pair.
  if (folderId === null || credentialDirHardeningStartsIcacls(dir)) return freshBlanks(0) > 0
  const batch = randomBytes(8).toString('hex')
  const made: Array<{ file: string; name: string; id: string }> = []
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
  if (made.length === 0) return freshBlanks(0) > 0
  // Dated from before the read that proves them, never after it.
  const at = performance.now()
  const proven = await protectFilesOwnerOnlyOffThread(path.join(dir, `tok-${process.pid}-${batch}-*.blank`))
  const sameFolder = realFolderId(dir) === folderId
  for (const m of made) {
    if (sameFolder && proven.has(m.name) && realFileId(m.file) === m.id) blanks.push({ file: m.file, id: m.id, at })
    else removeQuietly(m.file)
  }
  return freshBlanks(0) > 0
}

/** Blanks past their proof leave the store, and what was dropped is removed. */
function dropOld(): void {
  const now = performance.now()
  const keep: Blank[] = []
  for (const b of blanks) {
    const age = now - b.at
    if (age >= 0 && age < BLANK_PROOF_MS) keep.push(b)
    else dropped.push(b.file)
  }
  blanks = keep
  const gone = dropped
  dropped = []
  for (const f of gone) removeQuietly(f)
}

/** Blanks an earlier run left (the folder is the app's own: anything named
 *  so in it was the app's), older than an hour; a dev build's younger ones
 *  are its own. */
function sweep(dir: string): void {
  const cutoff = Date.now() - STALE_BLANK_MS
  let names: string[]
  try { names = fs.readdirSync(dir) } catch { return }
  for (const name of names) {
    if (!BLANK_RE.test(name)) continue
    const full = path.join(dir, name)
    try {
      const st = fs.lstatSync(full)
      if (st.isFile() && st.mtimeMs < cutoff) fs.unlinkSync(full)
    } catch { /* best-effort */ }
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
    const age = now - b.at
    if (age >= 0 && age < BLANK_PROOF_MS) return b
    dropped.push(b.file)
  }
  return null
}

/** A write into a blank failed before its move: whatever this run proved
 *  about the staging folder and its blanks is not serving it now. Every blank
 *  is dropped and the folder's proof forgotten (forgetHardenedDir), so the
 *  next start waits for a batch made and proven again. */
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
 * with one name), and the blank moved over `file`; with fewer than BLANKS_LOW
 * left the next batch is started off the thread. With none to hand, nothing
 * is written: it throws TOKEN_FILE_NOT_READY (isTokenFileNotReady) and starts
 * the next batch. Otherwise the shared atomic write into the file's own
 * folder, at 0600. Throws as atomicWriteSecure does, having removed the blank
 * it took; starts no program on this thread.
 */
export function writeSessionTokenFile(file: string, data: string, opts: { holdsSecret?: boolean } = {}): void {
  mkdirSecure(path.dirname(file))
  const secret = data.length > 0 && opts.holdsSecret !== false
  if (!IS_WINDOWS || !secret || !startWorkOffThreadOnly()) {
    atomicWriteSecure(file, data, TOKEN_FILE_MODE)
    return
  }
  const blank = takeBlank()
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
}

/** Test seam: the proven blanks' paths, oldest first. */
export function _blanksForTest(): string[] {
  return blanks.map((b) => b.file)
}
