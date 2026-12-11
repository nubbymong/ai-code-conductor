// The Memory page v2 (2.1.3-beta.34, lane MB; the approved "Memory page"
// mockup v2, canvas fd965bf6): one tree of what Claude Code's memory and
// rules are on each machine. A machine holds the global rules every account
// there loads, then one row per project memory folder: the project's rules
// files, its notes, its memory index (MEMORY.md) against the load limit, and
// the sessions running there now.
//
// This computer is read by main in a worker thread (memory-map-worker.cjs);
// another machine through its session helper's `memory` mode (counts, sizes
// and the project folders only, never a note's name or any file's text;
// helper/src/memory.rs, protocol section 4). Both answer this one shape.

/** Claude Code loads the first 200 lines or 25 KB of MEMORY.md at a
 *  session's start, whichever comes first; the rest is dropped. */
export const MEMORY_INDEX_LINE_LIMIT = 200
export const MEMORY_INDEX_BYTE_LIMIT = 25 * 1024
/** A repository's other worktrees a reading names, at most (the worker's
 *  and the helper's MAX_WORKTREES). They only place a running session, so a
 *  repository with more is not a Partial reading: everything the page lists
 *  is read in full. */
export const MEMORY_WORKTREES_MAX = 256

/** A rules file or the memory index: its lines and its bytes. `path` where
 *  the reading names the file (This computer). */
export interface MemoryFileSize {
  lines: number
  bytes: number
  path?: string
}

/** AGENTS.md as Claude Code takes it: imported by the project's CLAUDE.md,
 *  read where there is no CLAUDE.md, or not loaded beside a CLAUDE.md that
 *  does not import it. */
export type MemoryAgentsLoad = 'imported' | 'only' | 'off'

/** One note (This computer only): its file name, its bytes, and whether the
 *  memory index names it. */
export interface MemoryNote {
  name: string
  bytes: number
  inIndex: boolean
}

/** A folder inside a memory folder (This computer only): its name, and its
 *  files and bytes, counted. */
export interface MemorySubFolder {
  name: string
  files: number
  bytes: number
}

/** One project memory folder and the project it belongs to. */
export interface MemoryProject {
  /** The memory folder's name under projects/ (the project's path, mangled). */
  key: string
  /** The project folder; for one left behind, where it was. */
  path: string
  name: string
  /** Left behind: no folder answers to the key any more (moved or deleted). */
  gone: boolean
  memoryDir: string
  claude?: MemoryFileSize
  agents?: MemoryFileSize & { load: MemoryAgentsLoad }
  /** The project folder is a git repository's own folder (its .git is a
   *  folder, or a file naming a repository's own git folder, as a submodule's
   *  does; not a worktree's): Claude Code keys the memory of every folder in a
   *  repository, and of its other worktrees, by this folder. */
  git?: boolean
  /** That repository's other worktrees' folders (its git folder's worktrees). */
  worktrees?: string[]
  /** MEMORY.md; absent where the folder has none. */
  index?: MemoryFileSize
  notes: number
  inIndex: number
  noteBytes: number
  /** This computer only. */
  noteList?: MemoryNote[]
  subFolders?: MemorySubFolder[]
}

/** One machine's reading. */
export interface MemoryMachineRead {
  /** The machine's path separator. */
  sep: '/' | '\\'
  globalPath: string
  /** The global rules (CLAUDE.md in Claude Code's own folder); null: none. */
  global: MemoryFileSize | null
  projects: MemoryProject[]
  /** A bound cut the reading short somewhere: more may be there. */
  truncated: boolean
  /** When it was read (ms since the epoch). */
  at: number
}

/** This computer's reading: null where it could not be read. */
export type LocalMemoryAnswer = { ok: true; read: MemoryMachineRead } | { ok: false }

/** Another machine's reading through its session helper: not read where
 *  its helper is not connected (no passing Check with this build's helper)
 *  or the read did not answer. */
export type RemoteMemoryAnswer = { ok: true; read: MemoryMachineRead } | { ok: false; why: 'not-connected' | 'not-read' }

/** The memory index against its limits: the fuller of its two shares (lines
 *  of 200, bytes of 25 KB), rounded; its band (green under 50, amber 50 to
 *  89, red from 90); and its word: Over limit past either limit, Near limit
 *  from 90, none below. */
export interface IndexFill {
  pct: number
  band: 'green' | 'amber' | 'red'
  word: '' | 'Near limit' | 'Over limit'
}

export function indexFill(index: Pick<MemoryFileSize, 'lines' | 'bytes'>): IndexFill {
  const lp = Math.round((index.lines / MEMORY_INDEX_LINE_LIMIT) * 100)
  const bp = Math.round((index.bytes / MEMORY_INDEX_BYTE_LIMIT) * 100)
  const pct = Math.max(lp, bp)
  const over = index.lines > MEMORY_INDEX_LINE_LIMIT || index.bytes > MEMORY_INDEX_BYTE_LIMIT
  return {
    pct,
    band: pct >= 90 ? 'red' : pct >= 50 ? 'amber' : 'green',
    word: over ? 'Over limit' : pct >= 90 ? 'Near limit' : '',
  }
}
