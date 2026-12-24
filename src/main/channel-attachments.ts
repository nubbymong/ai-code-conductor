// src/main/channel-attachments.ts
import { writeFileSync, mkdirSync, existsSync } from 'fs'
import { lstat, readdir, unlink } from 'fs/promises'
import { join } from 'path'
import { channelsDir } from './channel-storage'

// 2 MB decoded cap -- allows base64 overhead over the spec's 1 MB post-encode image limit.
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024

// Matches channel-ledger.ts's own retention window, so an attachment never
// outlives (or is reaped much before) the ledger record that references it.
const ATTACHMENT_RETENTION_DAYS = 30

function attachmentsDir(): string {
  return join(channelsDir(), 'attachments')
}

// Persists a data URL (or raw base64) to conductor-channels/attachments/<id>.<ext>
// and returns the absolute path. CC reads files reliably; we never embed base64.
export function persistAttachment(dataUrl: string, ext: 'png' | 'txt'): string {
  const dir = attachmentsDir()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl
  const buffer = Buffer.from(base64, 'base64')
  if (buffer.length > MAX_ATTACHMENT_BYTES) throw new Error('attachment exceeds size cap')
  const path = join(dir, `${Date.now().toString(36)}.${ext}`)
  writeFileSync(path, buffer)
  return path
}

/** True for a folder that is there and is not a link: nothing is deleted
 *  through a link. */
export async function isRealFolder(dir: string): Promise<boolean> {
  try {
    return (await lstat(dir)).isDirectory()
  } catch {
    return false
  }
}

/** Delete one file, best effort: true when it went. */
export async function removeFile(file: string): Promise<boolean> {
  try {
    await unlink(file)
    return true
  } catch {
    return false
  }
}

/**
 * Deletes attachments older than `retentionDays`, so screenshot-heavy channel
 * traffic does not grow `attachments/` without bound (#487 audit). The name IS
 * a base-36 `Date.now()` (persistAttachment above), so the age is read from the
 * name, with no stat for each file. A name that is not exactly one the app
 * writes is left alone, never guessed at.
 */
const MIN_PLAUSIBLE_TIMESTAMP_MS = Date.UTC(2020, 0, 1)

/** The name persistAttachment writes: its time in base 36, lowercase, and one of its two kinds. */
const ATTACHMENT_RE = /^([0-9a-z]+)\.(?:png|txt)$/

export async function reapAttachments(now: Date = new Date(), retentionDays: number = ATTACHMENT_RETENTION_DAYS): Promise<number> {
  const dir = attachmentsDir()
  if (!(await isRealFolder(dir))) return 0
  const cutoff = now.getTime() - retentionDays * 86_400_000
  let removed = 0
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    // A link or a folder is not a file, and another name is not ours.
    const stem = entry.isFile() ? ATTACHMENT_RE.exec(entry.name)?.[1] : undefined
    if (!stem) continue
    const ts = parseInt(stem, 36)
    // Round-trip: the stem must be exactly how `ts` is written (no leading zeros),
    // and `ts` a time this app could have written, or a word like "logo" reads
    // as a few days after 1970 and is deleted.
    if (ts.toString(36) !== stem) continue
    if (ts < MIN_PLAUSIBLE_TIMESTAMP_MS || ts > now.getTime() || ts >= cutoff) continue
    if (await removeFile(join(dir, entry.name))) removed++
  }
  return removed
}
