/**
 * The pictures folder in main (2.1.3-beta.32, plan v3.3 D17, D18, D21, D22,
 * section 3.2 L2.2, L2.4 and L2.5).
 *
 * `<resources folder>/screenshots` held every Snap, every paste on the old
 * SSH path and every vision screenshot an earlier build took, kept for good.
 * From 2.1.3-beta.32 the app kept none, but the old SSH path's fetch files; the
 * app writes nothing there now (2.1.3-beta.40 deleted that path and its
 * host fetch tool), and what is left in it is an earlier build's. Three
 * things live here:
 *
 * 1. THE SWEEP (D22). At start, 10 minutes after start, and every hour, the
 *    files of the folder itself (never a sub-folder, never through a link)
 *    whose name carries the mark a build with this change puts on every name
 *    it writes (shared/pictures.ts TEMP_PICTURE_MARK), dated on or after the
 *    day the mark came in (TEMP_PICTURE_SINCE_MS), and older than the 10
 *    minutes above: a fetch file an earlier run of the app could not delete
 *    because it ended first (the old SSH path's, deleted in 2.1.3-beta.40). That earlier run may have been an OLDER build
 *    (an update restarts the app), so the date is a fixed one and not this
 *    build's own. A picture an earlier build kept carries no mark and is
 *    never swept, whatever its date. The 10-minute pass is for a file that was
 *    younger than that when this run started.
 * 2. THE SUMMARY (D18): the app's pictures in the folder (the three name
 *    prefixes), their count, their size and the oldest one's date.
 * 3. CLEAR (D17, D18): those pictures removed, on the user's press only.
 *
 * Nothing here follows a link: a name is taken only when the folder's own
 * entry for it is a plain file, and removing a link would remove the link.
 * No log line names a picture or a path; the lines carry counts.
 */
import * as fs from 'fs'
import * as path from 'path'

import { getResourcesDirectory } from './data-paths'
import { logInfo, logWarn } from './debug-logger'
import {
  isAppPictureName, isTempPictureName, TEMP_PICTURE_SINCE_MS,
  type PicturesClearResult, type PicturesSummaryAnswer,
} from '../shared/pictures'

/** A marked file younger than this is left to the pass after it (a fetch file
 *  an older build wrote lives that long). */
export const TEMP_PICTURE_MAX_MS = 10 * 60_000
/** The sweep's period (L2.4). */
export const PICTURES_SWEEP_EVERY_MS = 60 * 60_000

/** The folder, `<resources folder>/screenshots`. */
export function picturesFolder(): string {
  return path.join(getResourcesDirectory(), 'screenshots')
}

// ---------------------------------------------------------------------------
// The folder's own entries, never through a link
// ---------------------------------------------------------------------------

interface PictureEntry { name: string; file: string; size: number; mtimeMs: number }

/** How many files one batch reads or removes at once. Each batch is a set of
 *  asynchronous calls and then a return to main's loop, so a folder of
 *  thousands of files never holds main's input or its calls. */
const BATCH = 64

/** The plain files directly in `folder` that `keep` takes, each read without
 *  following a link. A missing folder holds none. Asynchronous: the folder
 *  can hold thousands of files (the owner's held 3,255), and main also runs
 *  every window's input. */
async function plainFiles(folder: string, keep: (name: string) => boolean): Promise<PictureEntry[]> {
  let entries: fs.Dirent[]
  try {
    entries = await fs.promises.readdir(folder, { withFileTypes: true })
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') return []
    throw err
  }
  const wanted = entries.filter((e) => e.isFile() && keep(e.name))
  const out: PictureEntry[] = []
  for (let i = 0; i < wanted.length; i += BATCH) {
    const got = await Promise.all(wanted.slice(i, i + BATCH).map(async (e): Promise<PictureEntry | null> => {
      const file = path.join(folder, e.name)
      try {
        const st = await fs.promises.lstat(file)
        return st.isFile() ? { name: e.name, file, size: st.size, mtimeMs: st.mtimeMs } : null
      } catch { return null /* gone meanwhile */ }
    }))
    for (const g of got) if (g) out.push(g)
  }
  return out
}

/** The files a pass is removing right now, by path. On Windows two removals
 *  of one file at once can both succeed (each opens the file and marks it for
 *  deletion before either closes it), so a pass that reaches a file another
 *  pass is already removing (a double press of Clear, or Clear during the
 *  sweep) leaves it to that pass, which counts it and does its bookkeeping:
 *  never twice. */
const removing = new Set<string>()

/** Remove each of `files` (never following a link: an unlink takes the entry
 *  itself), a batch at a time. Answers the ones removed, and how many are
 *  still there. A file already gone is neither (another pass took it), and so
 *  is one another pass is taking now. */
async function unlinkAll(files: PictureEntry[]): Promise<{ removed: PictureEntry[]; left: number }> {
  const removed: PictureEntry[] = []
  let left = 0
  for (let i = 0; i < files.length; i += BATCH) {
    const got = await Promise.all(files.slice(i, i + BATCH).map(async (f): Promise<'removed' | 'gone' | 'left' | 'taken'> => {
      if (removing.has(f.file)) return 'taken'
      removing.add(f.file)
      try {
        await fs.promises.unlink(f.file)
        return 'removed'
      } catch (err) {
        return (err as NodeJS.ErrnoException | null)?.code === 'ENOENT' ? 'gone' : 'left'
      } finally {
        removing.delete(f.file)
      }
    }))
    got.forEach((r, j) => {
      const f = files[i + j]
      if (r === 'removed') removed.push(f)
      else if (r === 'left') left++
    })
  }
  return { removed, left }
}

// ---------------------------------------------------------------------------
// 2. The sweep (D22)
// ---------------------------------------------------------------------------

/**
 * One pass of the sweep over `folder`: each plain file directly in it whose
 * name carries the mark, dated at or after `since` (TEMP_PICTURE_SINCE_MS in
 * the app) and at least TEMP_PICTURE_MAX_MS before `now`. Answers how many it
 * removed. A `since` that is not a number sweeps nothing. Never throws.
 */
export async function sweepPictures(folder: string, now: number, since: number): Promise<number> {
  if (!Number.isFinite(since)) return 0
  try {
    const due = (await plainFiles(folder, isTempPictureName)).filter((f) => f.mtimeMs >= since && now - f.mtimeMs >= TEMP_PICTURE_MAX_MS)
    return (await unlinkAll(due)).removed.length
  } catch (err) {
    logWarn(`[pictures] the sweep could not read the folder (${(err as NodeJS.ErrnoException | null)?.code ?? 'error'})`)
    return 0
  }
}

/** One pass of the sweep on the app's own folder, as of `now`. */
export async function picturesSweepPass(now: number = Date.now()): Promise<number> {
  const removed = await sweepPictures(picturesFolder(), now, TEMP_PICTURE_SINCE_MS)
  if (removed > 0) logInfo(`[pictures] the sweep removed ${removed} fetch file${removed === 1 ? '' : 's'} an earlier run left`)
  return removed
}

let sweepTimer: ReturnType<typeof setInterval> | null = null
let followUpTimer: ReturnType<typeof setTimeout> | null = null

/**
 * The sweep in main (L2.4): once now, once more 10 minutes after the start
 * (for a fetch file the previous run left that was still younger than 10
 * minutes), then every hour, on the folder as it is at each pass. Started
 * once at the app's start (src/main/index.ts); a second call starts nothing
 * more. `pass` is the pass to run (a test's own). Answers a stop for tests.
 */
export function startPicturesSweep(pass: (now: number) => Promise<number> = picturesSweepPass): () => void {
  const run = (): void => {
    try { void Promise.resolve(pass(Date.now())).catch(() => { /* the next pass */ }) } catch { /* the next pass */ }
  }
  if (!sweepTimer) {
    run()
    followUpTimer = setTimeout(() => { followUpTimer = null; run() }, TEMP_PICTURE_MAX_MS + 1_000)
    followUpTimer.unref?.()
    sweepTimer = setInterval(run, PICTURES_SWEEP_EVERY_MS)
    sweepTimer.unref?.()
  }
  return () => {
    if (sweepTimer) clearInterval(sweepTimer)
    if (followUpTimer) clearTimeout(followUpTimer)
    sweepTimer = null
    followUpTimer = null
  }
}

// ---------------------------------------------------------------------------
// 3 and 4. The summary and Clear (D17, D18)
// ---------------------------------------------------------------------------

/** The app's pictures in `folder` (the three prefixes, directly in it):
 *  their count, size and the oldest one's date. Asynchronous. */
export async function summarizePictures(folder: string = picturesFolder()): Promise<PicturesSummaryAnswer> {
  try {
    const files = await plainFiles(folder, isAppPictureName)
    let bytes = 0
    let oldest: number | undefined
    for (const f of files) {
      bytes += f.size
      if (oldest === undefined || f.mtimeMs < oldest) oldest = f.mtimeMs
    }
    return oldest === undefined ? { ok: true, count: 0, bytes: 0 } : { ok: true, count: files.length, bytes, oldest: Math.trunc(oldest) }
  } catch (err) {
    return { ok: false, why: `the folder could not be read (${(err as NodeJS.ErrnoException | null)?.code ?? 'error'})` }
  }
}

/** Clear (on the user's press only): every app picture directly in `folder`
 *  removed, a batch at a time; how many went, the bytes freed, and how many
 *  could not go. Asynchronous: on a folder of thousands of files the removal
 *  takes seconds and must not hold main's loop. */
export async function clearPictures(folder: string = picturesFolder()): Promise<PicturesClearResult> {
  let files: PictureEntry[]
  try {
    files = await plainFiles(folder, isAppPictureName)
  } catch (err) {
    return { ok: false, why: `the folder could not be read (${(err as NodeJS.ErrnoException | null)?.code ?? 'error'})` }
  }
  const { removed, left } = await unlinkAll(files)
  const bytes = removed.reduce((sum, f) => sum + f.size, 0)
  logInfo(`[pictures] Clear removed ${removed.length} picture${removed.length === 1 ? '' : 's'}${left ? `; ${left} could not be removed` : ''}`)
  return { ok: true, removed: removed.length, bytes, left }
}
