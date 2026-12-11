// The Memory page's reading of this computer (2.1.3-beta.34, lane MB):
// Claude Code's global rules, each project memory folder and the project it
// belongs to, read in a worker thread (memory-map-worker.cjs), so no file
// call of it runs on the main thread (freeze tracking, the 01:27 stall of
// 10 Dec). One reading at a time: a second ask while one runs gets the same
// answer, except after a Delete (changed()): a reading that began before it
// may list the note, so the next ask waits for it and reads once more. A
// worker that does not answer within MEMORY_MAP_TIMEOUT_MS is ended and the
// answer is not read. A reading's time (`at`) is when it began.
//
// Open and Reveal act only on a path the last reading listed (a rules file,
// the memory index, a note, a memory folder or a folder in it), never on any
// other path a caller names; Open only on a `.md` file that is still a plain
// file, not a link. Delete keeps its own channel and its own checks
// (memory:delete, validateMemoryPath).
import { Worker } from 'node:worker_threads'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import workerSource from './memory-map-worker.cjs?raw'
import { MEMORY_WORKTREES_MAX, type LocalMemoryAnswer, type MemoryFileSize, type MemoryMachineRead, type MemoryProject } from '../shared/memory-map'

/** The worker's text, run as an eval worker. */
export const MEMORY_MAP_WORKER_SOURCE: string = workerSource
/** The longest a reading may take before it is ended and not read. */
export const MEMORY_MAP_TIMEOUT_MS = 60_000

export interface MemoryMapRequest { claudeDir: string; win: boolean }

export interface MemoryMapDeps {
  /** Runs one request; resolves with the worker's message, or null. */
  runWorker(request: MemoryMapRequest, timeoutMs: number): Promise<unknown>
  claudeDir(): string
  platform: NodeJS.Platform
  now(): number
  lstat(p: string): Promise<{ isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean } | null>
}

/** Starts the worker with `request`; its message, or null on an error, an
 *  exit without one, or the time-out (the worker is then ended). */
export function runMemoryMapWorker(request: MemoryMapRequest, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve) => {
    let done = false
    const worker = new Worker(MEMORY_MAP_WORKER_SOURCE, { eval: true, workerData: { request }, env: {} })
    worker.unref()
    const settle = (v: unknown) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(v)
    }
    const timer = setTimeout(() => { settle(null); void worker.terminate().catch(() => {}) }, timeoutMs)
    worker.once('message', (m) => settle(m))
    worker.once('error', () => settle(null))
    worker.once('exit', () => settle(null))
  })
}

const realDeps: MemoryMapDeps = {
  runWorker: runMemoryMapWorker,
  claudeDir: () => path.join(os.homedir(), '.claude'),
  platform: process.platform,
  now: () => Date.now(),
  lstat: async (p) => { try { return await fs.promises.lstat(p) } catch { return null } },
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const isText = (v: unknown, max = 4096): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f]/.test(v)

function size(v: unknown): MemoryFileSize | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  if (!isCount(o.lines) || !isCount(o.bytes)) return undefined
  return { lines: o.lines, bytes: o.bytes, ...(isText(o.path) ? { path: o.path } : {}) }
}

/** The worker's answer, kept only where every field is what it should be. */
export function readWorkerAnswer(m: unknown, at: number): MemoryMachineRead | null {
  if (!m || typeof m !== 'object' || (m as { ok?: unknown }).ok !== true) return null
  const r = (m as { read?: unknown }).read as Record<string, unknown> | undefined
  if (!r || typeof r !== 'object' || (r.sep !== '/' && r.sep !== '\\') || !isText(r.globalPath) || !Array.isArray(r.projects)) return null
  const projects: MemoryProject[] = []
  for (const x of r.projects as unknown[]) {
    if (!x || typeof x !== 'object') continue
    const p = x as Record<string, unknown>
    if (!isText(p.key, 1024) || !isText(p.path) || !isText(p.name) || !isText(p.memoryDir) || typeof p.gone !== 'boolean') continue
    if (!isCount(p.notes) || !isCount(p.inIndex) || !isCount(p.noteBytes)) continue
    const claude = size(p.claude)
    const agentsSize = size(p.agents)
    const load = (p.agents as { load?: unknown } | undefined)?.load
    const index = size(p.index)
    const noteList = Array.isArray(p.noteList)
      ? (p.noteList as unknown[]).flatMap((n) => {
          const o = (n ?? {}) as Record<string, unknown>
          return isText(o.name, 1024) && !/[\\/]/.test(o.name) && isCount(o.bytes) && typeof o.inIndex === 'boolean' ? [{ name: o.name, bytes: o.bytes, inIndex: o.inIndex }] : []
        })
      : undefined
    const worktrees = p.git === true && Array.isArray(p.worktrees)
      ? (p.worktrees as unknown[]).filter((w): w is string => isText(w)).slice(0, MEMORY_WORKTREES_MAX)
      : []
    const subFolders = Array.isArray(p.subFolders)
      ? (p.subFolders as unknown[]).flatMap((n) => {
          const o = (n ?? {}) as Record<string, unknown>
          return isText(o.name, 1024) && !/[\\/]/.test(o.name) && isCount(o.files) && isCount(o.bytes) ? [{ name: o.name, files: o.files, bytes: o.bytes }] : []
        })
      : undefined
    projects.push({
      key: p.key, path: p.path, name: p.name, gone: p.gone, memoryDir: p.memoryDir,
      ...(claude ? { claude } : {}),
      ...(agentsSize && (load === 'imported' || load === 'only' || load === 'off') ? { agents: { ...agentsSize, load } } : {}),
      ...(p.git === true ? { git: true } : {}),
      ...(worktrees.length > 0 ? { worktrees } : {}),
      ...(index ? { index } : {}),
      notes: p.notes, inIndex: Math.min(p.inIndex, p.notes), noteBytes: p.noteBytes,
      ...(noteList ? { noteList } : {}),
      ...(subFolders ? { subFolders } : {}),
    })
  }
  return { sep: r.sep, globalPath: r.globalPath, global: size(r.global) ?? null, projects, truncated: r.truncated === true, at }
}

/** Every path a reading lists: the files Open may open (`files`) and every
 *  path Reveal may show (`all`, the folders too). */
export function listedPaths(read: MemoryMachineRead): { files: Set<string>; all: Set<string> } {
  const files = new Set<string>()
  const all = new Set<string>()
  const file = (p: string | undefined) => { if (p) { files.add(p); all.add(p) } }
  if (read.global) file(read.globalPath)
  for (const p of read.projects) {
    all.add(p.memoryDir)
    file(p.claude?.path)
    file(p.agents?.path)
    if (p.index) file(`${p.memoryDir}${read.sep}MEMORY.md`)
    for (const n of p.noteList ?? []) file(`${p.memoryDir}${read.sep}${n.name}`)
    for (const s of p.subFolders ?? []) all.add(`${p.memoryDir}${read.sep}${s.name}`)
  }
  return { files, all }
}

export interface MemoryMapService {
  /** This computer's reading, at most one at a time. */
  read(): Promise<LocalMemoryAnswer>
  /** A memory file was deleted: a reading running now began before that,
   *  so the next ask reads again once it ends, rather than sharing it. */
  changed(): void
  /** May Open act on `p`: a `.md` file the last reading listed, a plain file now. */
  mayOpen(p: unknown): Promise<string | null>
  /** May Reveal act on `p`: a path the last reading listed that is there now. */
  mayReveal(p: unknown): Promise<string | null>
}

export function createMemoryMap(deps: MemoryMapDeps = realDeps): MemoryMapService {
  let running: Promise<LocalMemoryAnswer> | null = null
  /** The running reading began before a change. */
  let stale = false
  /** The reading to come once the stale one ends, shared by every ask. */
  let next: Promise<LocalMemoryAnswer> | null = null
  let listed: { files: Set<string>; all: Set<string> } = { files: new Set(), all: new Set() }
  const start = (): Promise<LocalMemoryAnswer> => {
    stale = false
    const at = deps.now()
    const mine = (async (): Promise<LocalMemoryAnswer> => {
      try {
        const m = await deps.runWorker({ claudeDir: deps.claudeDir(), win: deps.platform === 'win32' }, MEMORY_MAP_TIMEOUT_MS)
        const r = readWorkerAnswer(m, at)
        if (!r) return { ok: false }
        listed = listedPaths(r)
        return { ok: true, read: r }
      } catch {
        return { ok: false }
      }
    })()
    running = mine
    // Cleared once it has answered (never before it is kept: a call that
    // fails at once still lets the next ask read again).
    void mine.then(() => { if (running === mine) running = null })
    return mine
  }
  const read = (): Promise<LocalMemoryAnswer> => {
    if (next) return next
    if (!running) return start()
    if (!stale) return running
    // Still one at a time: the fresh reading starts when the stale one ends.
    const after = running.then(() => { next = null; return start() })
    next = after
    return after
  }
  return {
    read,
    changed() { if (running) stale = true },
    async mayOpen(p) {
      if (typeof p !== 'string' || !listed.files.has(p) || !p.toLowerCase().endsWith('.md')) return null
      const st = await deps.lstat(p)
      return st && st.isFile() && !st.isSymbolicLink() ? p : null
    },
    async mayReveal(p) {
      if (typeof p !== 'string' || !listed.all.has(p)) return null
      const st = await deps.lstat(p)
      return st && (st.isFile() || st.isDirectory()) && !st.isSymbolicLink() ? p : null
    },
  }
}
