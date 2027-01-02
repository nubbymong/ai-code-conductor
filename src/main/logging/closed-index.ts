/**
 * closed-index.ts — Size and Delete all with NO log service (LOGSDEL40).
 *
 * When the app starts with Logging off no log service runs: no worker, no database library loaded. What was
 * indexed earlier is still on the disk, and the person who turned Logging off must be able to see its size and
 * empty it. Main does that here with plain file calls, from the one path it owns: four fixed names that sit
 * beside each other (the database and its -wal, -shm and -journal files). Nothing is opened as a database,
 * nothing is started, and nothing the renderer sends is read (the caller passes main's own path).
 *
 * The rules, each pinned by tests/unit/logging/closed-index.test.ts:
 *   - Only those four names are ever touched: never logging-gaps.json (a privacy guard that must stay),
 *     settings, exports, a backup, or the harness's own transcripts.
 *   - Symlinks and junctions are refused, never followed: the data folder and any of the four names (lstat says a
 *     junction is a symlink, on Windows too). So is a hard link (a second name would keep the content), and so is a
 *     directory where a file is expected. Other reparse points (a volume mount point, a cloud-file placeholder) read as
 *     a plain folder to lstat and are NOT refused; they give no more reach, as the log worker opens the same path.
 *     Sizes come from lstat only. `unlink` does not follow a last-component link.
 *   - Anything at or under ~/.claude, by its real path and whatever way it is spelled, and any path that is not named
 *     transcripts.db, is refused. A network path is compared as it is written: another name of the same share is
 *     not seen to be the same folder.
 *   - Every check runs for every name BEFORE the first delete, so a refusal deletes nothing.
 *   - The database goes first. SQLite deletes a -wal or -journal it finds beside an empty or missing database,
 *     so nothing a delete left behind can bring rows back. On Windows SQLite opens a file without delete
 *     sharing, so a file that is in use fails its unlink: the delete stops there and says which names were
 *     removed and which are left (names only). Delete all again finishes it.
 *   - No error carries a path or the system's message.
 *
 * Imports node:fs/promises, node:os and node:path only: never transcripts-db (the native dependency lives only
 * in the log worker) and never electron. No default export (project convention).
 */
import { lstat, realpath, unlink } from 'fs/promises'
import { homedir } from 'os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'path'

/** The index's own file names, in the order they are deleted: the database first, then what belongs to it. */
export const INDEX_NAMES = ['transcripts.db', 'transcripts.db-wal', 'transcripts.db-shm', 'transcripts.db-journal'] as const

/** Why the delete or the read stopped: `refused` (a link, a wrong place, a wrong kind of file: nothing was deleted) or
 *  `in-use` (a file could not be removed, probably because a process holds it). */
export type ClosedIndexReason = 'refused' | 'in-use'

/** A failure that says only what main chose to say: a reason, the system's code, and file NAMES (never paths). */
export class ClosedIndexError extends Error {
  readonly reason: ClosedIndexReason
  readonly code: string | undefined
  readonly removed: string[]
  readonly left: string[]

  constructor(reason: ClosedIndexReason, parts: { code?: string; removed?: string[]; left?: string[] } = {}) {
    super(reason === 'refused' ? 'The index files cannot be deleted from here.' : 'The index files are in use.')
    this.name = 'ClosedIndexError'
    this.reason = reason
    this.code = parts.code
    this.removed = parts.removed ?? []
    this.left = parts.left ?? []
  }
}

/** What the checks read from lstat. */
export interface ClosedIndexStat {
  size: number
  nlink: number
  isFile(): boolean
  isDirectory(): boolean
  isSymbolicLink(): boolean
}

/** The file calls, injectable as logs-wipe.ts injects its own. */
export interface ClosedIndexDeps {
  lstat: (path: string) => Promise<ClosedIndexStat>
  realpath: (path: string) => Promise<string>
  unlink: (path: string) => Promise<void>
  homedir: () => string
}

function defaultDeps(): ClosedIndexDeps {
  return { lstat, realpath: (p) => realpath(p), unlink, homedir }
}

const codeOf = (err: unknown): string | undefined => {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : undefined
}

/** The path a Windows `\\?\` or `\\.\` spelling names (`\\?\UNC\server\share` is `\\server\share`); any other as it is. */
function plainPath(p: string): string {
  const m = process.platform === 'win32' ? /^[\\/]{2}[?.][\\/](UNC[\\/])?/i.exec(p) : null
  return m ? (m[1] ? '\\\\' : '') + p.slice(m[0].length) : p
}

/** True when `p` is `root` or anything under it. Both are compared in lower case (a case-blind drive or a differently
 *  written folder name must not slip past the rule). */
function isAtOrUnder(p: string, root: string): boolean {
  const rel = relative(resolve(plainPath(root)).toLowerCase(), resolve(plainPath(p)).toLowerCase())
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** The names of the index files that are there, with their sizes, after every check has passed; throws `refused` otherwise. */
async function inspect(dbPath: string, deps: ClosedIndexDeps): Promise<Array<{ name: string; path: string; size: number }>> {
  if (typeof dbPath !== 'string' || !isAbsolute(dbPath) || basename(dbPath) !== INDEX_NAMES[0]) throw new ClosedIndexError('refused')
  const claude = join(deps.homedir(), '.claude')
  if (isAtOrUnder(dbPath, claude)) throw new ClosedIndexError('refused')
  const dir = dirname(dbPath)
  let folder: ClosedIndexStat
  try {
    folder = await deps.lstat(dir)
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return [] // no data folder: nothing is stored
    throw new ClosedIndexError('refused', { code: codeOf(err) })
  }
  if (folder.isSymbolicLink() || !folder.isDirectory()) throw new ClosedIndexError('refused')
  // The same by the real paths: a folder above it can be a link. One whose real path cannot be read (some network and
  // memory drives cannot say it) is compared as it is written, as above.
  const real = (p: string): Promise<string> => deps.realpath(p).catch(() => p)
  if (isAtOrUnder(await real(dir), await real(claude))) throw new ClosedIndexError('refused')
  const found: Array<{ name: string; path: string; size: number }> = []
  for (const name of INDEX_NAMES) {
    const path = join(dir, name)
    let st: ClosedIndexStat
    try {
      st = await deps.lstat(path)
    } catch (err) {
      if (codeOf(err) === 'ENOENT') continue
      throw new ClosedIndexError('refused', { code: codeOf(err) })
    }
    if (st.isSymbolicLink() || !st.isFile() || st.nlink > 1) throw new ClosedIndexError('refused')
    found.push({ name, path, size: st.size })
  }
  return found
}

/** Size: the bytes of the index files that are there (0 when none, or no folder). Throws `refused` (nothing is sized then). */
export async function closedIndexBytes(dbPath: string, deps: ClosedIndexDeps = defaultDeps()): Promise<number> {
  return (await inspect(dbPath, deps)).reduce((sum, f) => sum + f.size, 0)
}

/**
 * Delete all: remove the index files that are there, the database first. Answers the names removed. A file already gone
 * when its turn comes counts as removed (a second click is harmless). Stops at the first file that cannot be removed and
 * throws `in-use` with the names removed and left; throws `refused`, having deleted nothing, when a check fails.
 */
export async function deleteClosedIndex(dbPath: string, deps: ClosedIndexDeps = defaultDeps()): Promise<{ removed: string[] }> {
  const found = await inspect(dbPath, deps)
  const removed: string[] = []
  for (let i = 0; i < found.length; i++) {
    try {
      await deps.unlink(found[i].path)
    } catch (err) {
      if (codeOf(err) !== 'ENOENT') throw new ClosedIndexError('in-use', { code: codeOf(err), removed, left: found.slice(i).map((f) => f.name) })
    }
    removed.push(found[i].name)
  }
  return { removed }
}
