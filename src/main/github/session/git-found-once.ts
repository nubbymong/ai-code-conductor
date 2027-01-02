// Where git is, found ONCE per process and off the main thread (2.1.3-beta.40, FRZ40 pull request 2).
//
// Why: defaultGitRun looked git up with a synchronous stat down PATH, and the GitHub handlers make a
// fresh runner for each call, so a machine with 86 PATH folders paid up to 86 stats on the main
// thread per run, each a wait for the drive when one does not answer.
//
// The rules are findGit's (review-diff.ts, the reviewer's own lookup), not a copy of them: the
// candidates are the ones findGit would test, in its order, taken by calling findGit itself with a
// file test that only records. So a relative or empty PATH folder, a "%" entry and the working folder
// are left out here exactly as they are there, whatever findGit learns later.
//
// What is kept, and until when:
//  - the git found, for the PATH it was found with (the PATH string is part of the key: another PATH
//    is another lookup, and so is a back-and-forth);
//  - "none", for NONE_KEPT_MS only, so a git installed while the app runs is found soon;
//  - a lookup under way is shared: two first uses at the same moment wait for the same one;
//  - a start that says ENOENT drops what was kept for that PATH and looks again, once per run
//    (repo-detector.ts), and starts again only when the new lookup found another path.
import { stat } from 'node:fs/promises'
import { findGit } from '../../review-diff'

/** How long "no git" is kept. */
export const NONE_KEPT_MS = 30_000

type FileTest = (p: string) => boolean | Promise<boolean>

/**
 * The first of findGit's candidates for which `isFile` says yes, or null. A file test that throws or
 * rejects reads as "not there", as in findGit. One candidate at a time, in order.
 */
export async function lookUpGit(pathVar: string | undefined, platform: NodeJS.Platform, isFile: FileTest): Promise<string | null> {
  const candidates: string[] = []
  findGit(pathVar, platform, (p) => { candidates.push(p); return false })
  for (const candidate of candidates) {
    try { if (await isFile(candidate)) return candidate } catch { /* not there */ }
  }
  return null
}

const isFileOnDisk: FileTest = async (p) => (await stat(p)).isFile()

interface Kept {
  key: string
  found: Promise<string | null>
  /** When "none" was answered (null while the lookup is out, or when a git was found). */
  noneAt: number | null
}

let kept: Kept | null = null

const keyOf = (pathVar: string | undefined, platform: NodeJS.Platform): string => `${platform}\u0000${pathVar ?? ''}`

/** The process's git for this PATH: kept, shared while in flight, looked up again when the PATH is another. */
export function keptGitPath(pathVar: string | undefined, platform: NodeJS.Platform): Promise<string | null> {
  const key = keyOf(pathVar, platform)
  if (kept && kept.key === key && !(kept.noneAt !== null && Date.now() - kept.noneAt >= NONE_KEPT_MS)) return kept.found
  const entry: Kept = { key, found: Promise.resolve(null), noneAt: null }
  entry.found = lookUpGit(pathVar, platform, isFileOnDisk).then((git) => {
    if (git === null) entry.noneAt = Date.now()
    return git
  }, () => {
    entry.noneAt = Date.now()
    return null
  })
  kept = entry
  return entry.found
}

/** A start with the kept git said ENOENT: forget what was kept for this PATH (only if it is still the one that failed). */
export function forgetGitPath(pathVar: string | undefined, platform: NodeJS.Platform): void {
  if (kept && kept.key === keyOf(pathVar, platform)) kept = null
}

/** Test seam. */
export function _resetGitFoundForTest(): void {
  kept = null
}
