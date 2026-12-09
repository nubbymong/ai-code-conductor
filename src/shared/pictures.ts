/**
 * 2.1.3-beta.32 (plan v3.3 D17, D18, D21, D22; planning #554): the pictures
 * folder, `<resources folder>/screenshots`. Until this beta the app kept every
 * Snap, every paste on the old SSH path and every vision screenshot there.
 * From this beta it keeps none: Snap and vision hold their picture in memory,
 * and the one file the app still writes is the old SSH path's fetch file,
 * deleted soon after (src/main/pictures-sweep.ts).
 *
 * This file holds what both sides read: the names the app's pictures carry,
 * the two answers of the Settings line's calls (pictures:summary,
 * pictures:clear), and that line's text. The line shows only while the
 * folder holds pictures: the count and the size, and Clear. Nothing is ever
 * deleted without that press.
 */

/** What the folder holds: how many pictures, their size in bytes, and the
 *  oldest one's date (ms since the epoch; absent when it holds none). */
export interface PicturesSummary {
  ok: true
  count: number
  bytes: number
  oldest?: number
}

/** The summary, or a folder that could not be read (its reason for the log). */
export type PicturesSummaryAnswer = PicturesSummary | { ok: false; why: string }

/** What one Clear did: how many pictures it removed and how many bytes that
 *  freed, and how many it could not remove; or why it removed nothing. */
export type PicturesClearResult =
  | { ok: true; removed: number; bytes: number; left: number }
  | { ok: false; why: string }

/** The three name prefixes the app's pictures carry: Snap's, the old SSH
 *  path's paste, and vision's. Summary, Clear and the sweep take only these. */
export const PICTURE_PREFIXES = ['screenshot-', 'clipboard-', 'vision-'] as const

/** The picture extensions the app ever wrote there (a copied image file kept
 *  its own). */
export const PICTURE_EXTENSIONS: readonly string[] = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']

/** The extension of a bare name, lower case, or '' when it has none. */
function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i < 0 ? '' : name.slice(i).toLowerCase()
}

/** True for a bare name in the folder that is one of the app's pictures: one
 *  of the three prefixes and a picture extension, and no folder in it. */
export function isAppPictureName(name: string): boolean {
  if (typeof name !== 'string' || name.length === 0 || /[\\/\0]/.test(name)) return false
  return PICTURE_PREFIXES.some((p) => name.startsWith(p)) && PICTURE_EXTENSIONS.includes(extOf(name))
}

/**
 * The mark on the name of every picture this build or a later one writes
 * there, just before its extension (D22). No earlier build wrote a name that
 * ends so (their names end in a time, or in a few hex characters), so the
 * sweep, which takes only marked names, never takes a picture an earlier
 * build kept, whatever its date. Those wait for the user's Clear.
 */
export const TEMP_PICTURE_MARK = '-temp'

/**
 * The earliest time a marked name can have been written: the day the mark
 * came in (2026-12-08, as ms since the epoch). The sweep (D22) takes nothing
 * dated before it. It is a fixed date and not the time the running build was
 * made: a fetch file the previous run left when an update restarted the app
 * was written by an OLDER build than the one now running, and a per-build
 * stamp would leave it for good. The mark alone already says "a build with
 * the mark wrote this"; this date only keeps a sweep from reading a marked
 * name's date as older than any build that could have written it.
 */
export const TEMP_PICTURE_SINCE_MS = Date.UTC(2026, 11, 8)

/** A name for a picture this build writes: its prefix, the time it was
 *  written, a random tag, the mark and the extension (`.jpg`, or a copied
 *  file's own). */
export function tempPictureName(kind: 'screenshot' | 'clipboard', ext: string, at: number, tag: string): string {
  return `${kind}-${Math.trunc(at)}-${tag}${TEMP_PICTURE_MARK}${ext.toLowerCase()}`
}

/** True for a picture this build or a later one wrote (tempPictureName). */
export function isTempPictureName(name: string): boolean {
  if (!isAppPictureName(name)) return false
  const ext = extOf(name)
  return name.slice(0, name.length - ext.length).endsWith(TEMP_PICTURE_MARK)
}

/** A size in bytes, short: `512 B`, `3.4 KB`, `160 MB`, `1.2 GB`. */
export function formatPictureBytes(bytes: number): string {
  const n = Number.isFinite(bytes) && bytes > 0 ? bytes : 0
  if (n < 1024) return `${Math.round(n)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let u = 0
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++ }
  return `${v >= 100 ? Math.round(v) : Math.round(v * 10) / 10} ${units[u]}`
}

/** The Settings line's state: the count and the size (`3,255 pictures ·
 *  160 MB`), or null when the folder holds none and the line is not shown. */
export function picturesStateText(summary: PicturesSummaryAnswer | null | undefined): string | null {
  if (!summary || summary.ok !== true || !(summary.count > 0)) return null
  const count = Math.trunc(summary.count)
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'picture' : 'pictures'} · ${formatPictureBytes(summary.bytes)}`
}
