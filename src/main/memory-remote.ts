// Another machine's reading for the Memory page (2.1.3-beta.34, lane MB):
// the line its session helper's `memory` mode prints (helper/src/memory.rs;
// docs/remote/helper-protocol.md section 4, "The memory mode"), read
// strictly. Counts, sizes and the project folders only: a line with any
// field this version does not name is not read, so nothing more than those
// crosses to the page, whatever a helper there prints.
import { MEMORY_WORKTREES_MAX, type MemoryAgentsLoad, type MemoryFileSize, type MemoryMachineRead, type MemoryProject } from '../shared/memory-map'

/** The line's version. */
export const MEMORY_LINE_VERSION = 1
/** The longest line read (the helper keeps its own under 256 KiB). */
export const MEMORY_LINE_MAX = 300 * 1024
/** How long the ssh of one reading may take. */
export const REMOTE_MEMORY_TIMEOUT_MS = 30_000
/** The line's fields, and each project's, in the helper's order. */
export const MEMORY_LINE_FIELDS = ['v', 'sep', 'global', 'projects', 'truncated'] as const
export const MEMORY_PROJECT_FIELDS = ['key', 'path', 'gone', 'claude', 'agents', 'git', 'worktrees', 'index', 'notes', 'in_index', 'note_bytes'] as const

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const isText = (v: unknown, max = 4096): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v)
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const onlyFields = (o: Record<string, unknown>, known: readonly string[]): boolean => Object.keys(o).every((k) => known.includes(k))

function size(v: unknown, withLoad = false): (MemoryFileSize & { load?: MemoryAgentsLoad }) | null {
  if (!isObject(v) || !onlyFields(v, withLoad ? ['lines', 'bytes', 'load'] : ['lines', 'bytes'])) return null
  if (!isCount(v.lines) || !isCount(v.bytes)) return null
  if (!withLoad) return { lines: v.lines, bytes: v.bytes }
  if (v.load !== 'imported' && v.load !== 'only' && v.load !== 'off') return null
  return { lines: v.lines, bytes: v.bytes, load: v.load }
}

/** The project's CLAUDE.md: its size, and `in_dot_claude` (only ever true)
 *  where the helper found it in the project's .claude folder. */
function claudeSize(v: unknown): { lines: number; bytes: number; inDotClaude: boolean } | null {
  if (!isObject(v) || !onlyFields(v, ['lines', 'bytes', 'in_dot_claude'])) return null
  if (!isCount(v.lines) || !isCount(v.bytes) || (v.in_dot_claude !== undefined && v.in_dot_claude !== true)) return null
  return { lines: v.lines, bytes: v.bytes, inDotClaude: v.in_dot_claude === true }
}

/** The project folder's own name: the last part of its path. */
export function projectName(p: string): string {
  const parts = p.split(/[\\/]/).filter((s) => s !== '')
  return parts[parts.length - 1] ?? p
}

/**
 * The helper's memory line, as the page's reading, or null where it does
 * not read: another version, a field this version does not name (in the
 * line or in a project), a count that is not one, a key with a separator in
 * it, a line past MEMORY_LINE_MAX. `at`: when it was read. The machine's
 * own folders are written from its home folder (`~`), as the helper writes
 * a project's path.
 */
export function readMemoryLine(line: string, at: number): MemoryMachineRead | null {
  if (line.length > MEMORY_LINE_MAX) return null
  let v: unknown
  try {
    v = JSON.parse(line)
  } catch {
    return null
  }
  if (!isObject(v) || !onlyFields(v, MEMORY_LINE_FIELDS) || v.v !== MEMORY_LINE_VERSION) return null
  if ((v.sep !== '/' && v.sep !== '\\') || typeof v.truncated !== 'boolean' || !Array.isArray(v.projects)) return null
  const sep = v.sep
  const global = v.global === null ? null : size(v.global)
  if (v.global !== null && !global) return null
  const claudeDir = `~${sep}.claude`
  const projects: MemoryProject[] = []
  for (const x of v.projects as unknown[]) {
    if (!isObject(x) || !onlyFields(x, MEMORY_PROJECT_FIELDS)) return null
    if (!isText(x.key, 1024) || /[\\/]/.test(x.key) || x.key === '.' || x.key === '..' || !isText(x.path) || typeof x.gone !== 'boolean') return null
    if (!isCount(x.notes) || !isCount(x.in_index) || !isCount(x.note_bytes)) return null
    if (x.git !== undefined && x.git !== true) return null
    if (x.worktrees !== undefined && (!Array.isArray(x.worktrees) || x.worktrees.length > MEMORY_WORKTREES_MAX || !x.worktrees.every((w) => isText(w)))) return null
    const claude = x.claude === undefined ? undefined : claudeSize(x.claude)
    const agents = x.agents === undefined ? undefined : size(x.agents, true)
    const index = x.index === undefined ? undefined : size(x.index)
    if (claude === null || agents === null || index === null) return null
    const worktrees = x.git === true && Array.isArray(x.worktrees) && x.worktrees.length > 0 ? (x.worktrees as string[]) : undefined
    projects.push({
      key: x.key,
      path: x.path,
      name: projectName(x.path),
      gone: x.gone,
      memoryDir: `${claudeDir}${sep}projects${sep}${x.key}${sep}memory`,
      // Where the helper found CLAUDE.md: the project folder, or its .claude.
      ...(claude ? { claude: { lines: claude.lines, bytes: claude.bytes, path: claude.inDotClaude ? `${x.path}${sep}.claude${sep}CLAUDE.md` : `${x.path}${sep}CLAUDE.md` } } : {}),
      ...(agents && agents.load ? { agents: { lines: agents.lines, bytes: agents.bytes, load: agents.load } } : {}),
      ...(x.git === true ? { git: true } : {}),
      ...(worktrees ? { worktrees } : {}),
      ...(index ? { index } : {}),
      notes: x.notes,
      inIndex: Math.min(x.in_index, x.notes),
      noteBytes: x.note_bytes,
    })
  }
  return { sep, globalPath: `${claudeDir}${sep}CLAUDE.md`, global, projects, truncated: v.truncated, at }
}
