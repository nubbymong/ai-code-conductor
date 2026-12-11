// The token-bearing files a local Claude Code session start writes into
// ~/.claude, protected on their own (2.1.3-beta.35, planning #579).
//
// A local session start writes three files into ~/.claude that carry a
// session's secret: its settings (the hooks token), its MCP config (the MCP
// token) and its status line's address file (the status token). Until beta.34
// each writer first made the whole of ~/.claude owner-only with icacls, on the
// main thread. ~/.claude is the user's own Claude Code folder, and a large
// tree: when another tool added a reader to it (a sandbox's setup granting its
// group read on every entry of the user's profile), that re-lock rewrote the
// access list of every file under it, each icacls run was killed at its time
// limit before the tree was done, so the folder was never proven, and every
// start, and every session kept through an update at the next start, ran it
// again: 21 s and multi-minute freezes, and a start killed while it held.
//
// Now the app leaves ~/.claude's access list as the user and their other
// tools set it, and fights no entry another tool adds there. Each token file
// is protected on its own: its bytes are first written inside the app's own
// folder in ~/.claude (localSessionStagingDir), which the app made and made
// owner-only (the user and SYSTEM, its access list not passed down from
// ~/.claude), and then moved into place. A new file takes the access list its
// folder passes down, and a move within one volume keeps a file's access
// list, so the file is readable by the user and SYSTEM only from its first
// byte, at the path Claude Code and the app's own launch arguments name.
// That folder is small and the app's own, so making it owner-only is a few
// icacls runs once a run, all of them off the main thread
// (prepareSessionStagingDir, which a session start awaits ahead of its
// spawn: spawn-folders-ahead.ts). Nothing here starts a program.
//
// Off Windows a file's own mode protects it from its first byte (the staging
// file is created exclusive, 0600), so the write goes straight to its folder,
// as before, and no folder's mode is changed.
//
// A write while the folder is not proven (the step ahead failed, or is still
// running past the start's wait) goes where it always went, into ~/.claude
// directly, as a write did before when the folder could not be made
// owner-only; the log says so once.
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { atomicWriteSecure, credentialDirHardeningStartsIcacls, hardenCredentialDirOffThread, mkdirSecure, realFolderId } from '../account-profiles'
import { renameWithRetry } from '../atomic-write'
import { logWarn } from '../debug-logger'
import { noteMainThreadOp } from '../main-thread-ops'
import { localSessionStagingDir } from './local-session-files-dir'

const IS_WINDOWS = process.platform === 'win32'
/** A token file's mode off Windows (and its staging file's). */
const TOKEN_FILE_MODE = 0o600
/** More than one name taken in a row: something sits there on purpose. */
const STAGING_NAME_ATTEMPTS = 3
/** `<name>.<uuid>.tmp`, as the staging write names a file. */
const STAGING_RE = /\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/
/** A staging file older than this was left by a run that ended mid-write. */
const STALE_STAGING_MS = 60 * 60 * 1000

/** The staging folder as this run last proved it owner-only: its path and
 *  its file identity then. */
let proven: { dir: string; id: string } | null = null
/** The proof under way off the main thread, which a second call joins. */
let proving: Promise<boolean> | null = null
/** Whether the direct write's line was logged in this process. */
let directLogged = false

/**
 * Whether a token file written now goes through the staging folder: on
 * Windows, once this run proved the folder owner-only and it is still that
 * folder (one lstat, never a program start). Past the ten minutes a proof is
 * remembered for (account-profiles.ts provenOwnerOnlyDirs), the folder is
 * read again off the main thread without waiting for it: it is the app's own
 * folder, and changing its access list takes its owner's or an
 * administrator's right. Off Windows, false: the file's own mode does it.
 * Never throws.
 */
export function sessionStagingReady(): boolean {
  if (!IS_WINDOWS) return false
  try {
    const dir = localSessionStagingDir()
    if (!proven || proven.dir !== dir) return false
    if (realFolderId(dir) !== proven.id) {
      proven = null
      return false
    }
    if (credentialDirHardeningStartsIcacls(dir)) void prepareSessionStagingDir()
    return true
  } catch {
    return false
  }
}

/**
 * Whether a session start should wait for prepareSessionStagingDir before its
 * spawn: on Windows, while the staging folder is not proven owner-only within
 * the last ten minutes. Starts nothing; never throws.
 */
export function sessionStagingWanted(): boolean {
  if (!IS_WINDOWS) return false
  try {
    return credentialDirHardeningStartsIcacls(localSessionStagingDir())
  } catch {
    return false
  }
}

/**
 * Make the staging folder (as a credential folder is made: no link below
 * ~/.claude), take what a run that ended mid-write left in it, and make it
 * owner-only off the main thread (hardenCredentialDirOffThread, with the read
 * that proves it once written). True once it is proven. A second call while
 * one runs joins it: the same icacls runs are never started twice side by
 * side. Never rejects.
 */
export function prepareSessionStagingDir(): Promise<boolean> {
  if (proving) return proving
  const run = (async (): Promise<boolean> => {
    let dir = ''
    try {
      dir = localSessionStagingDir()
      mkdirSecure(dir)
      sweepStaleStaging(dir)
      const hardened = await hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
      const id = realFolderId(dir)
      if (hardened && id !== null && !credentialDirHardeningStartsIcacls(dir)) {
        proven = { dir, id }
        return true
      }
    } catch { /* not proven: the writes go where they always went */ }
    if (proven?.dir === dir) proven = null
    return false
  })()
  proving = run
  void run.then(() => { if (proving === run) proving = null })
  return run
}

/** A staging file a run that ended between its write and its move left
 *  (the folder is the app's own: anything shaped so in it was the app's). */
function sweepStaleStaging(dir: string): void {
  const cutoff = Date.now() - STALE_STAGING_MS
  let names: string[]
  try { names = fs.readdirSync(dir) } catch { return }
  for (const name of names) {
    if (!STAGING_RE.test(name)) continue
    const full = path.join(dir, name)
    try {
      const st = fs.lstatSync(full)
      if (st.isFile() && st.mtimeMs < cutoff) fs.unlinkSync(full)
    } catch { /* best-effort */ }
  }
}

/**
 * Write a session's token-bearing file at `file` (in ~/.claude), replacing
 * what is there in one move. Its folder is made as a credential folder is
 * (mkdirSecure: no link below ~/.claude); its access list is not touched.
 * Then, on Windows with the staging folder proven and `file` directly in
 * ~/.claude: the bytes are written to a new file in that folder (exclusive
 * create) and moved over `file`. Otherwise
 * the shared atomic write into the file's own folder, at 0600 (off Windows,
 * owner-only from the first byte; on Windows, as before when the folder could
 * not be made owner-only). Throws as atomicWriteSecure does, having removed
 * its staging file; starts no program.
 */
export function writeSessionTokenFile(file: string, data: string): void {
  mkdirSecure(path.dirname(file))
  const beside = besideStaging(file)
  if (beside && sessionStagingReady()) {
    // One main-thread operation by the file's name, as the shared atomic
    // write is (2.1.3-beta.34 freeze tracking), so a stall it held is named.
    const end = noteMainThreadOp(`write of ${path.basename(file)}`)
    try {
      writeThroughStaging(file, data)
    } finally {
      end()
    }
    return
  }
  if (IS_WINDOWS && beside && !directLogged) {
    directLogged = true
    logWarn('[per-session] a session file was written straight into the Claude Code folder: the app\'s own owner-only folder for it was not ready')
  }
  atomicWriteSecure(file, data, TOKEN_FILE_MODE)
}

/** Whether `file` is directly in the folder the staging folder is in
 *  (~/.claude), compared as Windows compares names: only there is the move
 *  from it one within a folder tree, on one volume. */
function besideStaging(file: string): boolean {
  try {
    return path.resolve(path.dirname(file)).toLowerCase() === path.resolve(path.dirname(localSessionStagingDir())).toLowerCase()
  } catch {
    return false
  }
}

function writeThroughStaging(file: string, data: string): void {
  const staging = localSessionStagingDir()
  for (let attempt = 0; ; attempt++) {
    const tmp = path.join(staging, `${path.basename(file)}.${randomUUID()}.tmp`)
    try {
      fs.writeFileSync(tmp, data, { flag: 'wx', encoding: 'utf-8', mode: TOKEN_FILE_MODE })
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code
      if (code === 'EEXIST' && attempt < STAGING_NAME_ATTEMPTS) continue
      if (code !== 'EEXIST') { try { fs.unlinkSync(tmp) } catch { /* best-effort */ } }
      proven = null
      throw err
    }
    try {
      renameWithRetry(tmp, file)
    } catch (err) {
      try { fs.unlinkSync(tmp) } catch { /* best-effort */ }
      throw err
    }
    return
  }
}

/** Test seam: as at the start of a run. */
export function _resetSessionTokenFilesForTest(): void {
  proven = null
  proving = null
  directLogged = false
}
