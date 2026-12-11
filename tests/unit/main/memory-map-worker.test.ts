// The Memory page v2's reading of this computer (2.1.3-beta.34, lane MB): the
// body of its worker thread (src/main/memory-map-worker.cjs, the text
// memory-map.ts runs), run for real on fixture folders made here: the global
// rules, the one project store every account shares, a memory index near and
// over its load limit, notes in and not in the index, AGENTS.md imported,
// not loaded and alone, a project left behind, a folder inside a memory
// folder, a git repository with its worktrees, and a submodule. (A link
// inside the memory folders is memory-map-links.test.ts's: it plants links,
// so it runs in CI only.)
//
// The test isolation guard refuses an eval worker thread, so the body runs on
// this thread with a stand-in for its port. Its file calls are the real ones
// inside the fixture folder; each folder above it lists only the next folder
// down, so walking a key from its drive or root reads nothing else on this
// machine.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { MEMORY_MAP_WORKER_SOURCE } from '../../../src/main/memory-map'
import { mangleCwdToProjectDir } from '../../../src/shared/project-key'
import { MEMORY_WORKTREES_MAX, indexFill, type MemoryMachineRead, type MemoryProject } from '../../../src/shared/memory-map'
import { projectOfSession } from '../../../src/renderer/components/memory/memory-tree'

const nodeRequire = createRequire(import.meta.url)
const WIN = process.platform === 'win32'
const fold = (p: string) => (WIN ? path.resolve(p).toLowerCase() : path.resolve(p))

/** fs.promises with every call outside `root` answered as if the only thing
 *  on the way down to it were the next folder down. */
function fixtureFs(root: string) {
  const real = fs.promises
  const R = fold(root)
  const inside = (p: string) => { const n = fold(p); return n === R || n.startsWith(R.endsWith(path.sep) ? R : R + path.sep) }
  const above = new Map<string, string>()
  for (let child = root, dir = path.dirname(root); ; child = dir, dir = path.dirname(dir)) {
    above.set(fold(dir), path.basename(child))
    if (path.dirname(dir) === dir) break
  }
  const folder = { isDirectory: () => true, isFile: () => false, isSymbolicLink: () => false, size: 0 }
  const none = (p: string) => Object.assign(new Error(`ENOENT: ${p}`), { code: 'ENOENT' })
  const asked: string[] = []
  const fsp = {
    async readdir(p: string, o?: unknown) {
      asked.push(p)
      if (inside(p)) return real.readdir(p, o as never)
      const next = above.get(fold(p))
      if (next === undefined) throw none(p)
      return [{ name: next, ...folder }]
    },
    async lstat(p: string) { if (inside(p)) return real.lstat(p); if (above.has(fold(p))) return folder; throw none(p) },
    async stat(p: string) { if (inside(p)) return real.stat(p); if (above.has(fold(p))) return folder; throw none(p) },
    async open(p: string, flags: string) { if (inside(p)) return real.open(p, flags); throw none(p) },
  }
  return { fsp, asked }
}

/** The worker's body on this thread: its one answer. */
function runWorker(request: unknown, root: string): Promise<any> {
  return new Promise((resolve) => {
    const parentPort = { postMessage: (m: unknown) => resolve(m), close: () => {} }
    const { fsp } = fixtureFs(root)
    const fakeRequire = (id: string) => (id === 'node:worker_threads' ? { workerData: { request }, parentPort } : id === 'node:fs' ? { promises: fsp } : nodeRequire(id))
    new Function('require', MEMORY_MAP_WORKER_SOURCE)(fakeRequire)
  })
}

let root = ''
let claudeDir = ''
const work = (name: string) => path.join(root, 'work', name)
const keyOf = (p: string) => mangleCwdToProjectDir(p)
const put = (p: string, text: string | Buffer) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text) }
const memoryOf = (projectPath: string) => path.join(claudeDir, 'projects', keyOf(projectPath), 'memory')
let read: MemoryMachineRead

beforeAll(async () => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(tmpdir(), 'ccc-memory-map-')))
  claudeDir = path.join(root, 'claude')
  put(path.join(claudeDir, 'CLAUDE.md'), '# Rules\nbe brief\n')
  // A project whose CLAUDE.md imports AGENTS.md; its notes, one of them only
  // inside a longer name in the index; a folder inside its memory folder.
  const app = work('app_dev')
  put(path.join(app, 'CLAUDE.md'), '# App\n@AGENTS.md\n')
  put(path.join(app, 'AGENTS.md'), 'one\ntwo\nthree\n')
  const mem = memoryOf(app)
  put(path.join(mem, 'MEMORY.md'), '- [Alpha](alpha.md)\n- see old-gamma.md\n- [Beta](beta.md)')
  put(path.join(mem, 'alpha.md'), 'a'.repeat(10))
  put(path.join(mem, 'beta.md'), 'b'.repeat(20))
  put(path.join(mem, 'gamma.md'), 'c'.repeat(30))
  put(path.join(mem, 'notes.txt'), 'not a note')
  put(path.join(mem, 'archive', 'one.md'), '1')
  put(path.join(mem, 'archive', 'deep', 'two.md'), '22')
  // An index near its limit (by lines) and one over it (by bytes).
  put(path.join(memoryOf(work('near')), 'MEMORY.md'), 'x\n'.repeat(185))
  fs.mkdirSync(work('near'), { recursive: true })
  put(path.join(memoryOf(work('over')), 'MEMORY.md'), 'y'.repeat(30 * 1024))
  fs.mkdirSync(work('over'), { recursive: true })
  // AGENTS.md beside a CLAUDE.md that does not import it; AGENTS.md alone.
  put(path.join(work('off'), 'CLAUDE.md'), '# Off\nread AGENTS.md yourself\n')
  put(path.join(work('off'), 'AGENTS.md'), 'agents\n')
  fs.mkdirSync(memoryOf(work('off')), { recursive: true })
  put(path.join(work('only'), 'AGENTS.md'), 'agents\n')
  fs.mkdirSync(memoryOf(work('only')), { recursive: true })
  // A project that moved away: its memory is left behind.
  put(path.join(memoryOf(work('moved-away')), 'MEMORY.md'), 'kept\n')
  // A projects folder with no memory folder, and a memory "folder" that is a file.
  fs.mkdirSync(path.join(claudeDir, 'projects', 'no-memory-here'), { recursive: true })
  put(path.join(claudeDir, 'projects', 'a-file-instead', 'memory'), 'not a folder')
  // A git repository with another worktree outside its folder (git writes
  // the gitdir path with `/`, on Windows too), its CLAUDE.md in .claude; a
  // worktree's own folder, whose .git is a file.
  const repo = work('repo')
  put(path.join(repo, '.claude', 'CLAUDE.md'), 'inner\n')
  put(path.join(repo, '.git', 'worktrees', 'feature', 'gitdir'), `${path.join(root, 'trees', 'feature', '.git').replace(/\\/g, '/')}\n`)
  put(path.join(repo, '.git', 'worktrees', 'odd', 'gitdir'), 'not a path\n')
  fs.mkdirSync(memoryOf(repo), { recursive: true })
  put(path.join(work('tree'), '.git'), 'gitdir: elsewhere\n')
  fs.mkdirSync(memoryOf(work('tree')), { recursive: true })
  // A repository with a submodule (its .git a file naming a git folder of its
  // own, with HEAD and no commondir, written relative as git writes it) that
  // has a worktree of its own; a worktree of the repository (its .git file
  // names a git folder that holds commondir); a .git file naming a folder
  // that is no git folder (no HEAD).
  const outer = work('outer')
  const modules = path.join(outer, '.git', 'modules', 'inner')
  put(path.join(modules, 'HEAD'), 'ref: refs/heads/main\n')
  put(path.join(modules, 'worktrees', 'fix', 'gitdir'), `${path.join(root, 'trees', 'inner-fix', '.git').replace(/\\/g, '/')}\n`)
  put(path.join(outer, 'inner', '.git'), 'gitdir: ../.git/modules/inner\n')
  const linked = path.join(outer, '.git', 'worktrees', 'wt')
  put(path.join(linked, 'HEAD'), 'ref: refs/heads/wt\n')
  put(path.join(linked, 'commondir'), '../..\n')
  put(path.join(linked, 'gitdir'), `${path.join(work('outer-wt'), '.git').replace(/\\/g, '/')}\n`)
  put(path.join(work('outer-wt'), '.git'), `gitdir: ${linked.replace(/\\/g, '/')}\n`)
  put(path.join(work('hollow'), '.git'), 'gitdir: not-git\n')
  fs.mkdirSync(path.join(work('hollow'), 'not-git'), { recursive: true })
  for (const p of [outer, path.join(outer, 'inner'), work('outer-wt'), work('hollow')]) fs.mkdirSync(memoryOf(p), { recursive: true })
  for (const p of ['app_dev', 'near', 'over', 'off', 'only', 'moved-away', 'repo', 'tree', 'outer', 'outer-wt', 'hollow']) expect(keyOf(work(p)).length).toBeLessThan(200)
  expect(keyOf(path.join(outer, 'inner')).length).toBeLessThan(200)
  const a = await runWorker({ claudeDir, win: WIN }, root)
  expect(a.ok).toBe(true)
  read = a.read
})
afterAll(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })

const projectAt = (folder: string, from: MemoryMachineRead = read): MemoryProject => {
  const p = from.projects.find((x) => x.key === keyOf(folder))
  if (!p) throw new Error(`no project ${folder}`)
  return p
}
const project = (name: string): MemoryProject => projectAt(work(name))

describe('the worker reads this computer from fixture folders', () => {
  it('the global rules: one file, its lines and bytes, and where it is', () => {
    expect(read.sep).toBe(WIN ? '\\' : '/')
    expect(read.globalPath).toBe(path.join(claudeDir, 'CLAUDE.md'))
    expect(read.global).toEqual({ lines: 2, bytes: Buffer.byteLength('# Rules\nbe brief\n') })
  })

  it('the one project store: each memory folder once, by its key; a key with no memory folder, or a file for one, is not a project', () => {
    const keys = read.projects.map((p) => p.key)
    expect(keys).toEqual([...keys].sort())
    for (const n of ['app_dev', 'near', 'over', 'off', 'only', 'moved-away']) expect(keys).toContain(keyOf(work(n)))
    expect(keys).not.toContain('no-memory-here')
    expect(keys).not.toContain('a-file-instead')
    expect(read.truncated).toBe(false)
  })

  it('a project found from its key: its folder, its rules files and how AGENTS.md is taken', () => {
    const p = project('app_dev')
    expect(p.gone).toBe(false)
    expect(fold(p.path)).toBe(fold(work('app_dev')))
    expect(p.name.toLowerCase()).toBe('app_dev')
    expect(p.memoryDir).toBe(memoryOf(work('app_dev')))
    expect(p.claude).toMatchObject({ lines: 2 })
    expect(fold(p.claude!.path!)).toBe(fold(path.join(work('app_dev'), 'CLAUDE.md')))
    expect(p.agents).toMatchObject({ lines: 3, load: 'imported' })
    expect(project('off').agents?.load).toBe('off')
    expect(project('off').claude).toBeDefined()
    expect(project('only').agents?.load).toBe('only')
    expect(project('only').claude).toBeUndefined()
  })

  it('a git repository: its other worktrees\' folders and a CLAUDE.md in .claude; a worktree\'s own folder (its .git a file) is none', () => {
    const repo = project('repo')
    expect(repo.git).toBe(true)
    expect(repo.worktrees!.map(fold)).toEqual([fold(path.join(root, 'trees', 'feature'))])
    expect(fold(repo.claude!.path!)).toBe(fold(path.join(work('repo'), '.claude', 'CLAUDE.md')))
    expect(project('tree').git).toBeUndefined()
    expect(project('tree').worktrees).toBeUndefined()
    expect(project('app_dev').git).toBeUndefined()
  })

  it('a submodule is a repository of its own, with its own worktrees; a worktree\'s .git file, or one naming no git folder, is none', () => {
    const inner = projectAt(path.join(work('outer'), 'inner'))
    expect(project('outer').git).toBe(true)
    expect(project('outer').worktrees!.map(fold)).toEqual([fold(work('outer-wt'))])
    expect(inner.git).toBe(true)
    expect(inner.worktrees!.map(fold)).toEqual([fold(path.join(root, 'trees', 'inner-fix'))])
    for (const name of ['outer-wt', 'hollow']) {
      expect(project(name).git).toBeUndefined()
      expect(project(name).worktrees).toBeUndefined()
    }
  })

  it('a session in a submodule is placed on the submodule\'s row, one in the repository\'s other folders on the repository\'s', () => {
    const own = (folder: string) => projectOfSession(read, folder)?.key
    expect(own(path.join(work('outer'), 'inner', 'src'))).toBe(keyOf(path.join(work('outer'), 'inner')))
    expect(own(path.join(root, 'trees', 'inner-fix'))).toBe(keyOf(path.join(work('outer'), 'inner')))
    expect(own(path.join(work('outer'), 'other'))).toBe(keyOf(work('outer')))
    // The repository's worktree goes to the repository, though it has a memory folder of its own.
    expect(own(work('outer-wt'))).toBe(keyOf(work('outer')))
    // A folder whose .git names no git folder is no repository: its exact key decides.
    expect(own(work('hollow'))).toBe(keyOf(work('hollow')))
  })

  it('notes: the *.md files at the top, MEMORY.md aside; In index only by a whole name; a folder inside counted', () => {
    const p = project('app_dev')
    expect(p.index).toEqual({ lines: 3, bytes: Buffer.byteLength('- [Alpha](alpha.md)\n- see old-gamma.md\n- [Beta](beta.md)') })
    expect(p.noteList).toEqual([
      { name: 'alpha.md', bytes: 10, inIndex: true },
      { name: 'beta.md', bytes: 20, inIndex: true },
      { name: 'gamma.md', bytes: 30, inIndex: false },
    ])
    expect(p.notes).toBe(3)
    expect(p.inIndex).toBe(2)
    expect(p.noteBytes).toBe(60)
    expect(p.subFolders).toEqual([{ name: 'archive', files: 2, bytes: 3 }])
  })

  it('the memory index against its load limit: near by lines, over by bytes', () => {
    expect(project('near').index).toEqual({ lines: 185, bytes: 370 })
    expect(indexFill(project('near').index!)).toEqual({ pct: 93, band: 'red', word: 'Near limit' })
    expect(indexFill(project('over').index!)).toMatchObject({ band: 'red', word: 'Over limit' })
    expect(project('off').index).toBeUndefined()
  })

  it('a project whose folder is gone is left behind: where it was, by name, with no rules files', () => {
    const p = project('moved-away')
    expect(p.gone).toBe(true)
    expect(fold(p.path)).toBe(fold(work('moved-away')))
    expect(p.name).toBe('moved-away')
    expect(p.claude).toBeUndefined()
    expect(p.agents).toBeUndefined()
    expect(p.index).toEqual({ lines: 1, bytes: 5 })
  })

  it('a key too long to walk, or of another shape, is neither found nor left behind', async () => {
    const odd = path.join(claudeDir, 'projects', 'not-a-path-key', 'memory')
    fs.mkdirSync(odd, { recursive: true })
    const long = path.join(claudeDir, 'projects', `${WIN ? 'C--' : '-'}${'x'.repeat(WIN ? 198 : 200)}`, 'memory')
    fs.mkdirSync(long, { recursive: true })
    try {
      const again = (await runWorker({ claudeDir, win: WIN }, root)).read as MemoryMachineRead
      for (const k of ['not-a-path-key', path.basename(path.dirname(long))]) {
        const p = again.projects.find((x) => x.key === k)!
        expect(p).toMatchObject({ path: k, name: k, gone: false })
      }
    } finally {
      fs.rmSync(path.dirname(odd), { recursive: true, force: true })
      fs.rmSync(path.dirname(long), { recursive: true, force: true })
    }
  })

  it('worktrees past the old cap of 32 are all named, and a repository with more than the cap is cut without the reading being partial', async () => {
    // Stale entries (their folders gone, never pruned) count like any other.
    const many = path.join(root, 'many-claude')
    const repo = path.join(root, 'work', 'busy')
    put(path.join(many, 'CLAUDE.md'), '# Rules\n')
    const entries = (n: number) => { for (let i = 0; i < n; i++) put(path.join(repo, '.git', 'worktrees', `t${String(i).padStart(4, '0')}`, 'gitdir'), `${path.join(root, 'gone', `t${i}`, '.git').replace(/\\/g, '/')}\n`) }
    fs.mkdirSync(path.join(many, 'projects', keyOf(repo), 'memory'), { recursive: true })
    try {
      entries(33)
      const some = (await runWorker({ claudeDir: many, win: WIN }, root)).read as MemoryMachineRead
      expect(projectAt(repo, some).worktrees).toHaveLength(33)
      expect(some.truncated).toBe(false)
      entries(MEMORY_WORKTREES_MAX + 20)
      const over = (await runWorker({ claudeDir: many, win: WIN }, root)).read as MemoryMachineRead
      expect(projectAt(repo, over).worktrees).toHaveLength(MEMORY_WORKTREES_MAX)
      expect(over.truncated).toBe(false)
    } finally {
      fs.rmSync(many, { recursive: true, force: true })
      fs.rmSync(repo, { recursive: true, force: true })
    }
  })

  it('a request that is not one answers ok: false', async () => {
    expect(await runWorker({}, root)).toEqual({ ok: false })
    expect(await runWorker({ claudeDir: '' }, root)).toEqual({ ok: false })
  })

  it('every file call is asynchronous: the text holds no synchronous one', () => {
    expect(MEMORY_MAP_WORKER_SOURCE).not.toMatch(/\b\w+Sync\s*\(/)
  })
})
