/**
 * THE REMOVAL of files that were left behind (2.1.3-beta.43, SWEP43): by the app, or by a program it runs in a home it made.
 *
 * One folder at a time, by the whole name and an age. Nothing below the folder is read or removed, a link is never followed, and a
 * link or a folder is never removed as a file. Every call is off the main thread's synchronous file calls. It imports nothing of the
 * app: the places and their rules are their owners' (leftover-sweep.ts, channel-ledger.ts, channel-attachments.ts).
 */
import { lstat, readdir, rmdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'

export interface LeftoverRule {
  /** The whole name of a file of this kind: anchored at both ends, with no flags. */
  readonly name: RegExp
  /** It is left over once it is older than this. */
  readonly olderThanMs: number
  /** When a file of this name was left, where the name says it (null: it says no time, so the file is never old). Absent: the newer
   *  of the file's own times of writing and of creation. */
  readonly leftAt?: (name: string) => number | null
}

export interface LeftoverResult {
  removed: number
  /** Old files that could not be removed. */
  failed: number
}

const isGone = (err: unknown): boolean => (err as NodeJS.ErrnoException | null)?.code === 'ENOENT'

/** True for a real directory (not a link or junction to one). Nothing is removed from a folder of the app that has become a link. */
export async function isRealFolder(dir: string): Promise<boolean> {
  try {
    return (await lstat(dir)).isDirectory()
  } catch {
    return false
  }
}

/** When the file was left, or null when nothing says it is one to remove. */
async function leftAt(rule: LeftoverRule, name: string, file: string): Promise<number | null> {
  if (rule.leftAt) return rule.leftAt(name)
  const st = await lstat(file)
  return st.isFile() ? Math.max(st.mtimeMs, st.birthtimeMs) : null
}

/** Remove the files of `folder` that a rule names and that are old enough at `now`. A folder that cannot be listed throws. */
export async function removeLeftoverFiles(folder: string, rules: readonly LeftoverRule[], now: number = Date.now()): Promise<LeftoverResult> {
  const result: LeftoverResult = { removed: 0, failed: 0 }
  if (!(await isRealFolder(folder))) return result
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    // A link or a folder is not a file, whatever it is named.
    const rule = entry.isFile() ? rules.find((r) => r.name.test(entry.name)) : undefined
    if (!rule) continue
    const file = join(folder, entry.name)
    try {
      const at = await leftAt(rule, entry.name, file)
      if (at === null || !(now - at > rule.olderThanMs)) continue
      await unlink(file)
      result.removed++
    } catch (err) {
      // Gone already is not a failure: another copy of the app, or its writer, took it.
      if (!isGone(err)) result.failed++
    }
  }
  return result
}

/** Remove a folder of the app's only when nothing is in it. 'kept': it holds something, is not there, or is not a real folder. */
export async function removeEmptyFolder(dir: string): Promise<'removed' | 'kept' | 'failed'> {
  if (!(await isRealFolder(dir))) return 'kept'
  try {
    await rmdir(dir)
    return 'removed'
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code
    return code === 'ENOTEMPTY' || code === 'EEXIST' || code === 'ENOENT' ? 'kept' : 'failed'
  }
}
