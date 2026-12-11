// The Memory page v2's tree, as data (2.1.3-beta.34, lane MB; the approved
// "Memory page" mockup v2, canvas fd965bf6): each machine, its global rules
// and its project memory folders, the sessions running in each project now
// and the accounts those sessions are on, the order the rows take, and what
// Search finds. No React here: MemoryTree.tsx draws it.
import { indexFill, type IndexFill, type MemoryMachineRead, type MemoryNote, type MemoryProject, type MemorySubFolder } from '../../../shared/memory-map'
import { PROJECT_DIR_NAME_MAX, mangleCwdToProjectDir } from '../../../shared/project-key'
import type { MachineKind } from '../../../shared/machine-kinds'
import { memoryPathWithinBound } from '../../../shared/account-memories'

/** Rows a machine shows before "N more". */
export const PROJECTS_FIRST = 7
/** Notes an opened project shows first, and how many more each press adds. */
export const NOTES_FIRST = 2
export const NOTES_STEP = 20
/** Notes Search draws under a project before "N more". */
export const FOUND_FIRST = 5
/** How long Copy path says Copied, and Delete waits for its Confirm. */
export const COPIED_MS = 1200
export const CONFIRM_MS = 4000

/** Every word the page shows (owner rule #565: a state, and one to three
 *  words for an action; no sentence). */
export const MEMORY_WORDS = Object.freeze({
  title: 'Memory',
  search: 'Search',
  refresh: 'Refresh',
  thisComputer: 'This computer',
  read: 'Read',
  /** A reading a bound cut short: more may be there than it shows. */
  partial: 'Partial',
  notRead: 'Not read',
  helper: 'Session helper',
  notConnected: 'Helper not connected',
  noAnswer: 'No answer',
  lastRead: 'Last read',
  globalRules: 'Global rules',
  none: 'None',
  notLoaded: 'Not loaded',
  leftBehind: 'Left behind',
  inIndex: 'In index',
  notInIndex: 'Not in index',
  noNotes: 'No notes',
  memoryIndex: 'Memory index',
  open: 'Open',
  reveal: 'Reveal',
  copyPath: 'Copy path',
  copied: 'Copied',
  del: 'Delete',
  confirm: 'Confirm',
  failed: 'Failed',
  more: 'more',
  noMatch: 'No match',
  columns: ['Project', 'Rules', 'Notes', 'MEMORY.md', 'Sessions', 'Used by'] as const,
})

/** An account as the Accounts page names and colours it. */
export interface TreeAccount { name: string; colour: string }

/** One running session of this app's tabs, as the tree places it. */
export interface TreeSession {
  id: string
  name: string
  /** Where it runs: `here`, or a machine's device id. */
  machine: string
  /** Its folder there (a tab's working folder, or its remote path). */
  cwd: string
  account?: TreeAccount
  /** That account's id on this computer, where it is one this computer holds. */
  accountId?: string
  /** Its harness pill's harness (the provider's id). */
  harness: string
  /** Its place among the tabs (the first tab is 0). */
  order: number
}

/** A machine's reading: read, not read (its helper not connected, or no
 *  answer), or the first one still on its way. */
export type MachineReadState = 'read' | 'not-connected' | 'no-answer' | 'pending'

/** One machine's card. */
export interface TreeMachine {
  /** `here` for This computer, else the machine's device id. */
  id: string
  name: string
  kind: MachineKind
  here: boolean
  state: MachineReadState
  read: MemoryMachineRead | null
  /** When it was last read (kept across restarts). */
  lastReadAt?: number
  /** The accounts there: every one this computer holds (here), or each one
   *  signed in or in use there. */
  accounts: TreeAccount[]
}

export const HERE = 'here'

/** Bytes as the mockup writes them: KB to one place, MB past 1 MB, and the
 *  bytes themselves under 1 KB (a 44-byte file read 0.0 KB, as if empty). */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`
}

/** A count with thousands marked. */
export function countText(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

export function plural(n: number, word: string): string {
  return `${countText(n)} ${word}${n === 1 ? '' : 's'}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (n: number) => String(n).padStart(2, '0')

/** A time as the card says it: `HH:MM` today, `D Mon HH:MM` before. */
export function clockText(at: number, now: number = Date.now()): string {
  const d = new Date(at)
  const t = `${two(d.getHours())}:${two(d.getMinutes())}`
  return new Date(now).toDateString() === d.toDateString() ? t : `${d.getDate()} ${MONTHS[d.getMonth()]} ${t}`
}

/** The memory index's fill, or null where the project has no MEMORY.md. */
export function fillOf(p: Pick<MemoryProject, 'index'>): IndexFill | null {
  return p.index ? indexFill(p.index) : null
}

/** "All N accounts", "1 account", or nothing with none. */
export function shareText(n: number): string {
  return n > 1 ? `All ${countText(n)} accounts` : n === 1 ? '1 account' : ''
}

const trimEnd = (p: string) => p.replace(/[\\/]+$/, '')
const sameForm = (p: string, win: boolean) => (win ? trimEnd(p).replace(/\//g, '\\').toLowerCase() : trimEnd(p))
/** Claude Code's rule for a name, without the cut of a long one. */
const encode = (s: string) => s.replace(/[^A-Za-z0-9]/g, '-')

/**
 * Another machine writes the folders under its home folder from `~`. Its
 * home folder's name as Claude Code writes it (encoded, case aside on
 * Windows), read from a project whose key is its `~` path with the home
 * folder spelled out; null where none says (This computer's paths are full).
 */
export function homeKeyOf(read: Pick<MemoryMachineRead, 'sep' | 'projects'>): string | null {
  for (const p of read.projects) {
    if (!p.path.startsWith('~') || p.key.length > PROJECT_DIR_NAME_MAX) continue
    const rest = encode(trimEnd(p.path.slice(1)))
    if (p.key.length > rest.length && p.key.endsWith(rest)) return read.sep === '\\' ? p.key.slice(0, p.key.length - rest.length).toLowerCase() : p.key.slice(0, p.key.length - rest.length)
  }
  return null
}

/** A session's folder in the reading's own form: case aside on Windows, and
 *  on a machine whose folders are written from `~`, its home folder as `~`. */
function inReadForm(cwd: string, win: boolean, sep: string, homeKey: string | null): string {
  const c = sameForm(cwd, win)
  if (homeKey === null || c.startsWith('~')) return c
  for (let i = 0; i <= c.length; i++) {
    if (i < c.length && c[i] !== sep) continue
    const head = c.slice(0, i)
    if (head && (win ? encode(head).toLowerCase() : encode(head)) === homeKey) return `~${c.slice(i)}`
  }
  return c
}

/**
 * The project whose memory a session loads, on a machine's reading, as
 * Claude Code keys it: a git repository's own folder for every folder in
 * it and for its other worktrees (the deepest such project holding the
 * session's folder), else the project whose key is the session's own folder
 * (outside git, Claude Code keys the memory by the folder it started in).
 * A folder above the session's that is no repository (the home folder, a
 * drive) does not hold it. A project left behind holds no session.
 */
export function projectOfSession(read: Pick<MemoryMachineRead, 'sep' | 'projects'>, cwd: string): MemoryProject | undefined {
  if (!cwd) return undefined
  const win = read.sep === '\\'
  const homeKey = homeKeyOf(read)
  const c = inReadForm(cwd, win, read.sep, homeKey)
  const holds = (folder: string): number => {
    const f = sameForm(folder, win)
    return f !== '' && (c === f || c.startsWith(f + read.sep)) ? f.length : -1
  }
  let best: MemoryProject | undefined
  let bestLen = -1
  for (const p of read.projects) {
    if (p.gone || !p.git) continue
    for (const folder of [p.path, ...(p.worktrees ?? [])]) {
      const n = holds(folder)
      if (n > bestLen) {
        best = p
        bestLen = n
      }
    }
  }
  if (best) return best
  const key = c.startsWith('~') ? (homeKey === null ? null : `${homeKey}${encode(c.slice(1))}`) : mangleCwdToProjectDir(trimEnd(cwd))
  if (key === null) return undefined
  return read.projects.find((p) => !p.gone && (win ? p.key.toLowerCase() === key.toLowerCase() : p.key === key))
}

/** Each project's running sessions on one machine, by its key, in tab order. */
export function sessionsByProject(read: Pick<MemoryMachineRead, 'sep' | 'projects'>, machine: string, sessions: readonly TreeSession[]): Map<string, TreeSession[]> {
  const out = new Map<string, TreeSession[]>()
  for (const s of [...sessions].sort((a, b) => a.order - b.order)) {
    if (s.machine !== machine) continue
    const p = projectOfSession(read, s.cwd)
    if (!p) continue
    const list = out.get(p.key) ?? []
    list.push(s)
    out.set(p.key, list)
  }
  return out
}

/** Used by: the account each running session is on, once each, in tab
 *  order. A project with no running session is used by none shown. */
export function usedBy(running: readonly TreeSession[]): TreeAccount[] {
  const out: TreeAccount[] = []
  for (const s of running) {
    if (s.account && !out.some((a) => a.name === s.account!.name && a.colour === s.account!.colour)) out.push(s.account)
  }
  return out
}

/** A machine's projects in the tree's order: those with a running session
 *  first, by their first session's tab; then the fullest memory index; then
 *  as read. */
export function projectOrder(projects: readonly MemoryProject[], running: ReadonlyMap<string, readonly TreeSession[]>): MemoryProject[] {
  const rank = (p: MemoryProject) => running.get(p.key)?.[0]?.order ?? Number.MAX_SAFE_INTEGER
  const fill = (p: MemoryProject) => fillOf(p)?.pct ?? -1
  return projects
    .map((p, i) => [p, i] as const)
    .sort((a, b) => rank(a[0]) - rank(b[0]) || fill(b[0]) - fill(a[0]) || a[1] - b[1])
    .map(([p]) => p)
}

/** The notes of all a machine's projects. */
export function notesOn(read: MemoryMachineRead | null): number {
  return read ? read.projects.reduce((n, p) => n + p.notes, 0) : 0
}

/** One file row of an opened project. */
export interface FileRow {
  kind: 'rules' | 'agents' | 'index' | 'note' | 'folder'
  name: string
  path: string
  note?: MemoryNote
  folder?: MemorySubFolder
}

/** The path of a file in a project's memory folder. */
export const inMemoryDir = (read: Pick<MemoryMachineRead, 'sep'>, p: Pick<MemoryProject, 'memoryDir'>, name: string): string => `${p.memoryDir}${read.sep}${name}`

/** A rules file's path: the reading's own, else beside the project. */
function rulesPath(read: Pick<MemoryMachineRead, 'sep'>, p: MemoryProject, name: 'CLAUDE.md' | 'AGENTS.md'): string {
  const own = name === 'CLAUDE.md' ? p.claude?.path : p.agents?.path
  return own ?? `${trimEnd(p.path)}${read.sep}${name}`
}

/** An opened project's rows after its summary: its rules files, MEMORY.md,
 *  its notes (This computer) and the folders in its memory folder. */
export function fileRows(read: Pick<MemoryMachineRead, 'sep'>, p: MemoryProject): FileRow[] {
  const rows: FileRow[] = []
  if (!p.gone && p.claude) rows.push({ kind: 'rules', name: 'CLAUDE.md', path: rulesPath(read, p, 'CLAUDE.md') })
  if (!p.gone && p.agents) rows.push({ kind: 'agents', name: 'AGENTS.md', path: rulesPath(read, p, 'AGENTS.md') })
  if (p.index) rows.push({ kind: 'index', name: 'MEMORY.md', path: inMemoryDir(read, p, 'MEMORY.md') })
  for (const n of p.noteList ?? []) rows.push({ kind: 'note', name: n.name, path: inMemoryDir(read, p, n.name), note: n })
  for (const f of p.subFolders ?? []) rows.push({ kind: 'folder', name: `${f.name}${read.sep}`, path: inMemoryDir(read, p, f.name), folder: f })
  return rows
}

/** What Search shows on one machine. */
export interface MachineFound {
  /** The card is shown. */
  shown: boolean
  global: boolean
  /** Each shown project's key, and for one found only by a file in it the
   *  names of the rows found (lower case); null: found by its own name, or
   *  by the machine's, so drawn whole. */
  projects: Map<string, Set<string> | null>
}

/**
 * What Search finds on a machine: by name, the machine, a project (its
 * folder's name, or a running session's name there), and every file under
 * a project (its rules files, MEMORY.md, a folder in its memory folder and
 * each note, This computer only: another machine gives no note names). An
 * empty query finds everything.
 */
export function searchMachine(m: TreeMachine, q: string, running: ReadonlyMap<string, readonly TreeSession[]>): MachineFound {
  const query = q.trim().toLowerCase()
  const projects = new Map<string, Set<string> | null>()
  const has = (s: string) => s.toLowerCase().includes(query)
  const machineHit = !query || has(m.name)
  if (!m.read) return { shown: machineHit, global: false, projects }
  for (const p of m.read.projects) {
    if (machineHit || has(p.name) || (running.get(p.key) ?? []).some((s) => has(s.name))) {
      projects.set(p.key, null)
      continue
    }
    const found = new Set(fileRows(m.read, p).filter((r) => has(r.name)).map((r) => r.name.toLowerCase()))
    if (found.size > 0) projects.set(p.key, found)
  }
  const global = machineHit || has('global rules claude.md')
  return { shown: machineHit || global || projects.size > 0, global, projects }
}

/** Delete is offered on a note of This computer only, as today's page
 *  offers it, and only within the memory channels' path bound
 *  (memoryPathWithinBound; memory:delete checks the path again). */
export function mayDelete(m: Pick<TreeMachine, 'here'>, row: Pick<FileRow, 'kind' | 'path'>): boolean {
  return m.here && row.kind === 'note' && memoryPathWithinBound(row.path)
}
