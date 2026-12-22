import { writeFileSync, renameSync, unlinkSync, readdirSync, lstatSync, openSync, fsyncSync, closeSync, promises as fsp } from 'fs'
import { join, dirname, basename } from 'path'
import { randomUUID } from 'crypto'
import { noteMainThreadOp } from './main-thread-ops'

/**
 * The one atomic file write for the main process.
 *
 * Everything here was learned the hard way and each property is load-bearing, so
 * none of them are safe to "simplify" away:
 *
 * 1. `flag: 'wx'` -- O_CREAT|O_EXCL|O_WRONLY. `open(2)` with O_CREAT|O_EXCL fails
 *    EEXIST on an existing file AND on a symlink (even a dangling one), so a link
 *    pre-planted at the staging path cannot redirect the write. It is ALSO what
 *    makes `mode` apply: a mode passed to open(2) is honoured only on creation, so
 *    writing into a pre-existing inode silently inherits that inode's permissions.
 *    One flag closes both halves. (GHSA-pwfw-2ggq-569x)
 * 2. A `randomUUID()` staging name, so the path cannot be predicted and
 *    pre-created. A pid plus a counter is guessable; that was the reported bug.
 * 3. A bounded retry of the rename, per-platform by errno -- see
 *    `isTransientRenameError`. On Windows, replacing an existing file fails
 *    EPERM/EACCES/EBUSY while any other process holds a handle on either path,
 *    and Defender, the Search indexer and backup agents all open a file the
 *    instant its write handle closes. The window is milliseconds, so it never
 *    fires idle and is common under load (#213: 2 of 6 unit-suite runs red under
 *    CPU pressure; 0 of 8 after). EBUSY is retried on every platform, because the
 *    resources dir may live on a network drive.
 *
 * Throws on failure, having removed its staging file first, so every call site
 * keeps whatever contract it already had -- config-manager returns false,
 * conductor-mcp-server refuses to fall back, sentinel-state swallows,
 * session-state rethrows.
 */

/** ~155ms of patience, spent only when a rename actually loses the race. */
const RENAME_RETRY_DELAYS_MS = [5, 10, 20, 40, 80]

/**
 * Which rename errors are worth waiting out, per platform.
 *
 * EBUSY is transient EVERYWHERE. The resources directory is user-selectable and
 * documented as able to live on a network drive, and SMB/NFS return EBUSY on a
 * rename that a moment later succeeds. A blanket win32-only gate would drop
 * protection this app already had there.
 *
 * EPERM and EACCES are Windows-only. On Windows they are the scanner race --
 * a handle held without delete-sharing. On POSIX they are a sticky-bit or
 * permission denial that no amount of waiting fixes, so retrying would just burn
 * the whole blocking budget on an error path.
 *
 * `platform` is a parameter rather than a module-load constant so BOTH CI legs
 * exercise both rules; a constant meant whichever runner you were on silently
 * decided which half of this was tested.
 */
export function isTransientRenameError(code: string | undefined, platform: string = process.platform): boolean {
  if (code === 'EBUSY') return true
  return platform === 'win32' && (code === 'EPERM' || code === 'EACCES')
}

/** A UUID collision is a 128-bit coincidence; more than one EEXIST in a row means
 *  something is sitting on the path deliberately, so fail rather than loop. */
const STAGING_NAME_ATTEMPTS = 3

/** `<name>.<uuid>.tmp` -- what this module leaves behind if it is killed mid-write.
 *  Lower-case only: `randomUUID()` never emits upper-case, so a mixed-case GUID in
 *  a filename is somebody else's convention, not ours. */
const STAGING_RE = /\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/
const STALE_STAGING_MS = 60 * 60 * 1000

function sleepSync(ms: number): void {
  // These writers are synchronous and called from synchronous code, so the wait
  // has to block rather than yield. It runs on the Electron main thread, which is
  // why the budget is small, bounded, and Windows-only.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * A process killed between the write and the rename strands its staging file, and
 * a random name is never reused, so nothing reclaims it -- unlike the fixed
 * `<file>.tmp` this replaced, which the next write simply overwrote. Left alone
 * these accumulate indefinitely, and for the credential writers each one is a
 * complete token blob.
 *
 * OWNERSHIP is the hard part, and it has been got wrong twice.
 *
 * Keying the memo per directory while filtering per filename cleaned almost
 * nothing: the first write to a directory marked the whole directory done, so
 * every other name's orphans survived forever. Matching the staging pattern
 * ALONE fixed that and broke something worse -- `$HOME` is a live target (the
 * global `.claude.json`), so a bare pattern match reached in and deleted files
 * this app never wrote, including other subsystems' staging files.
 *
 * So: remember which BASE NAMES this process has written to each directory, and
 * only ever reclaim `<knownBase>.<uuid>.tmp`. A new base name triggers one
 * readdir; a repeat costs nothing. Anything we did not write is not ours to
 * delete, however much it looks like ours.
 */
const sweptDirs = new Map<string, Set<string>>()
function sweepStaleStaging(dir: string, name: string): void {
  let known = sweptDirs.get(dir)
  if (known?.has(name)) return // this base name is already accounted for here
  if (!known) { known = new Set<string>(); sweptDirs.set(dir, known) }
  known.add(name)
  try {
    const cutoff = Date.now() - STALE_STAGING_MS
    for (const entry of readdirSync(dir)) {
      const suffix = STAGING_RE.exec(entry)
      if (!suffix) continue
      // Ownership check: strip the `.<uuid>.tmp` and require the remainder to be
      // a file THIS PROCESS writes. `Quicken Backup.<GUID>.tmp` matches the shape
      // and is emphatically not ours.
      if (!known.has(entry.slice(0, entry.length - suffix[0].length))) continue
      const full = join(dir, entry)
      try {
        // lstat, not stat: this must never resolve a link. An entry matching the
        // staging pattern that is a SYMLINK was not left by us -- we only ever
        // create staging files with O_EXCL -- so it is something someone else
        // put there, and following it would turn a tidy-up into an unlink of
        // whatever it points at. Skip it entirely rather than delete the link.
        const st = lstatSync(full)
        if (st.isSymbolicLink()) continue
        // Age-gated so a staging file another process is writing RIGHT NOW is
        // never pulled out from under it.
        if (st.mtimeMs < cutoff) unlinkSync(full)
      } catch { /* best-effort */ }
    }
  } catch { /* the directory may not exist yet; nothing to sweep */ }
}

/**
 * Rename `from` over `to`, waiting out only the errors worth waiting out.
 *
 * `retry !== false`, not `!retry`: retrying is the safe default, so a caller that
 * fumbles the argument (null, 0, '') must keep it rather than silently lose it.
 * Only a literal `false` opts out. Matches `atomicWriteFileSync`'s own check.
 *
 * `stillWanted` is asked right before EACH attempt, the first too: another writer
 * may change the target while a refused rename waits. On no, nothing is renamed
 * and the answer is false.
 */
export function renameWithRetry(from: string, to: string, retry: boolean = true, stillWanted?: () => boolean): boolean {
  for (let attempt = 0; ; attempt++) {
    if (stillWanted && !stillWanted()) return false
    try {
      renameSync(from, to)
      return true
    } catch (err: any) {
      if (retry === false || !isTransientRenameError(err?.code) || attempt >= RENAME_RETRY_DELAYS_MS.length) throw err
      sleepSync(RENAME_RETRY_DELAYS_MS[attempt])
    }
  }
}

/** renameWithRetry for a caller that can wait: the same errors and the same waits, with nothing blocked. */
export async function renameWithRetryAsync(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fsp.rename(from, to)
    } catch (err: any) {
      if (!isTransientRenameError(err?.code) || attempt >= RENAME_RETRY_DELAYS_MS.length) throw err
      await new Promise((r) => setTimeout(r, RENAME_RETRY_DELAYS_MS[attempt]))
    }
  }
}

/**
 * Record which stage failed on the error itself.
 *
 * `defineProperty` inside a try, not a plain assignment: assigning to a frozen
 * or non-extensible Error throws TypeError, which would replace the real errno
 * with a confusing one. If it cannot be tagged, the caller's guard sees no tag
 * and fails closed -- which is the safe direction.
 */
function tagStage(err: unknown, stage: 'write' | 'rename'): void {
  if (!err || typeof err !== 'object') return
  try {
    Object.defineProperty(err, 'atomicWriteStage', {
      value: stage, configurable: true, writable: true, enumerable: false
    })
  } catch { /* frozen: leave it untagged, callers fail closed */ }
}

/**
 * True only when THIS error carries an own `atomicWriteStage` of 'rename'.
 *
 * `err.atomicWriteStage === 'rename'` would read through the prototype chain, so
 * a polluted `Object.prototype` could authorise the truncating fallback on a
 * staging-write failure. Own-property only, and false for anything untagged.
 */
export function isRenameStageFailure(err: unknown): boolean {
  return !!err && typeof err === 'object'
    && Object.hasOwn(err as object, 'atomicWriteStage')
    && (err as { atomicWriteStage?: unknown }).atomicWriteStage === 'rename'
}

export interface AtomicWriteOptions {
  /** POSIX mode for the staged file. Ignored on win32, as `writeFileSync` does. */
  mode?: number
  encoding?: BufferEncoding
  /**
   * Set false for a best-effort writer called in a LOOP. The retry blocks the
   * Electron main thread for up to ~155ms, which is fine once and not fine
   * twenty-five times in a row at boot (sentinel-state persists once per
   * finding). A writer that already swallows its own failures gains nothing
   * from waiting anyway.
   */
  retry?: boolean
  /**
   * Flush the staged file to the disk (fsync) before the
   * rename, so a power loss or OS crash just after the write cannot leave the
   * target replaced by an empty or partial file. Off by default: it costs a
   * disk flush per write, so only a file that must survive a hard stop asks
   * for it (session-state.json). Opened with the same exclusive create
   * (`wx`) and `mode` as the default path.
   */
  fsync?: boolean
  /**
   * Asked right before each attempt to put the staged file in place: a writer that composed from what a file held
   * answers whether it still holds that. On no, the staged file is removed and the write answers false.
   */
  stillWanted?: () => boolean
}

/** Write the staging file: exclusive create (`wx`), and with `fsync` flushed
 *  to the disk before it is closed. Throws as writeFileSync does. */
function writeStaged(tmp: string, data: string | Uint8Array, opts?: AtomicWriteOptions): void {
  const encoding = opts?.encoding ?? 'utf-8'
  if (opts?.fsync !== true) {
    writeFileSync(tmp, data, {
      flag: 'wx',
      encoding,
      ...(opts?.mode != null ? { mode: opts.mode } : {})
    })
    return
  }
  const fd = opts?.mode != null ? openSync(tmp, 'wx', opts.mode) : openSync(tmp, 'wx')
  let done = false
  try {
    writeFileSync(fd, data, { encoding })
    fsyncSync(fd)
    done = true
  } finally {
    // A close that fails after a failed write must not hide the write's error.
    if (done) closeSync(fd)
    else { try { closeSync(fd) } catch { /* the write's error is the one thrown */ } }
  }
}

/**
 * Write `data` to `file` atomically. Throws if the write or the rename fails,
 * having first removed the staging file so the next writer never trips over it.
 *
 * Does NOT create the parent directory. Callers own that, and the credential
 * writers must use `mkdirSecure` rather than a bare mkdir -- this guards the
 * staging FILE, and nothing here can see a link planted on a DIRECTORY above it.
 */
export function atomicWriteFileSync(file: string, data: string | Uint8Array, opts?: AtomicWriteOptions): boolean {
  // 2.1.3-beta.34 (freeze tracking): the whole write is one main-thread
  // operation, by the file's base name, so a stall it held is named by it.
  const end = noteMainThreadOp(`write of ${basename(file)}`)
  try {
    return writeAtomicallyHere(file, data, opts)
  } finally {
    end()
  }
}

function writeAtomicallyHere(file: string, data: string | Uint8Array, opts?: AtomicWriteOptions): boolean {
  sweepStaleStaging(dirname(file), basename(file))

  for (let attempt = 0; ; attempt++) {
    const tmp = `${file}.${randomUUID()}.tmp`
    try {
      writeStaged(tmp, data, opts)
    } catch (err: any) {
      if (err?.code === 'EEXIST' && attempt < STAGING_NAME_ATTEMPTS) continue
      // O_CREAT means a failure AFTER the open (ENOSPC, EIO, EDQUOT) still
      // leaves a partial file behind, under a random name nothing will reuse.
      if (err?.code !== 'EEXIST') { try { unlinkSync(tmp) } catch { /* best-effort */ } }
      // Tag which stage failed. conductor-mcp-server and codex-review-usage
      // use this only to pick a log word. script-deploy is the one caller that
      // uses it to authorise a direct write over the real target (its Windows
      // in-place write after a refused rename), and it gates on
      // `isRenameStageFailure`. Any caller that does so MUST gate on it
      // (own-property only): a staging failure that fell back would open the
      // target with O_TRUNC and destroy a file the write never got near,
      // which is strictly worse than the original failure. Keeping the tag
      // accurate now keeps that guard honest later.
      tagStage(err, 'write')
      throw err
    }
    let placed = false
    try {
      placed = renameWithRetry(tmp, file, opts?.retry !== false, opts?.stillWanted)
    } catch (err: any) {
      tagStage(err, 'rename')
      throw err
    } finally {
      // Refused, or no longer wanted: the staged file goes.
      if (!placed) { try { unlinkSync(tmp) } catch { /* best-effort */ } }
    }
    return placed
  }
}

/**
 * 2.1.3-beta.34 (freeze tracking, stall fix): the durable write with its disk
 * flush OFF the main thread. The staging file is written and flushed (fsync)
 * on the threadpool (fs.promises: open `wx` with `mode`, write, sync, close),
 * so a slow disk holds no frame and no IPC call; then, back on the main
 * thread, `stillWanted()` is asked and the rename made in the same run (and
 * asked again before a retried rename), so no other write can come between the two: a write begun later, or a clear,
 * that made this one stale is never overwritten by it. Resolves true once the
 * file is in place (written, flushed and renamed: success is never said
 * before), false when it was no longer wanted (the staging file removed);
 * rejects as atomicWriteFileSync throws, with the same stage tags, having
 * removed its staging file.
 */
export async function atomicWriteFileDurable(
  file: string,
  data: string | Uint8Array,
  opts: Omit<AtomicWriteOptions, 'fsync'> = {},
): Promise<boolean> {
  sweepStaleStaging(dirname(file), basename(file))
  const encoding = opts.encoding ?? 'utf-8'
  for (let attempt = 0; ; attempt++) {
    const tmp = `${file}.${randomUUID()}.tmp`
    let fh: Awaited<ReturnType<typeof fsp.open>> | null = null
    try {
      fh = opts.mode != null ? await fsp.open(tmp, 'wx', opts.mode) : await fsp.open(tmp, 'wx')
      await fh.writeFile(data, typeof data === 'string' ? { encoding } : {})
      await fh.sync()
      const closing = fh
      fh = null
      await closing.close()
    } catch (err: any) {
      if (fh) { try { await fh.close() } catch { /* the write's error is the one thrown */ } }
      if (err?.code === 'EEXIST' && attempt < STAGING_NAME_ATTEMPTS) continue
      if (err?.code !== 'EEXIST') { try { await fsp.unlink(tmp) } catch { /* best-effort */ } }
      tagStage(err, 'write')
      throw err
    }
    // Back on the main thread: each check and its rename in one run.
    let placed: boolean
    const end = noteMainThreadOp(`rename of ${basename(file)}`)
    try {
      placed = renameWithRetry(tmp, file, opts.retry !== false, opts.stillWanted)
    } catch (err: any) {
      try { unlinkSync(tmp) } catch { /* best-effort */ }
      tagStage(err, 'rename')
      throw err
    } finally {
      end()
    }
    if (!placed) { try { await fsp.unlink(tmp) } catch { /* best-effort */ } }
    return placed
  }
}
