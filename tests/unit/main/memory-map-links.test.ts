// HOST QUARANTINE: plants symbolic links and junctions in a temp folder. [CI] [VM] only -- never run on the owner's machine.
//
// The Memory page v2's reading of this computer (2.1.3-beta.34, lane MB) and
// links: the worker (src/main/memory-map-worker.cjs) follows no link inside
// the memory folders, so a note that is a link is not counted, a MEMORY.md
// that is a link is not read, and a memory folder that is a link is no
// project; main's Open and Reveal (memory-map.ts) act on no link, even where
// a path the last reading listed is replaced by one. The worker's body runs on
// this thread with a stand-in for its port (the test isolation guard refuses
// an eval worker); its file calls inside the fixture folder are the real ones.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { MEMORY_MAP_WORKER_SOURCE, createMemoryMap } from '../../../src/main/memory-map'
import type { MemoryMachineRead } from '../../../src/shared/memory-map'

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
  return {
    async readdir(p: string, o?: unknown) {
      if (inside(p)) return real.readdir(p, o as never)
      const next = above.get(fold(p))
      if (next === undefined) throw none(p)
      return [{ name: next, ...folder }]
    },
    async lstat(p: string) { if (inside(p)) return real.lstat(p); if (above.has(fold(p))) return folder; throw none(p) },
    async stat(p: string) { if (inside(p)) return real.stat(p); if (above.has(fold(p))) return folder; throw none(p) },
    async open(p: string, flags: string) { if (inside(p)) return real.open(p, flags); throw none(p) },
  }
}

function runWorker(request: unknown, root: string): Promise<any> {
  return new Promise((resolve) => {
    const parentPort = { postMessage: (m: unknown) => resolve(m), close: () => {} }
    const fsp = fixtureFs(root)
    const fakeRequire = (id: string) => (id === 'node:worker_threads' ? { workerData: { request }, parentPort } : id === 'node:fs' ? { promises: fsp } : nodeRequire(id))
    new Function('require', MEMORY_MAP_WORKER_SOURCE)(fakeRequire)
  })
}

let root = ''
let claudeDir = ''
let mem = ''
let elsewhere = ''
const put = (p: string, text: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text) }
const linkFile = (target: string, at: string) => fs.symlinkSync(target, at, 'file')
const linkDir = (target: string, at: string) => fs.symlinkSync(target, at, WIN ? 'junction' : 'dir')

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(tmpdir(), 'ccc-memory-links-')))
  claudeDir = path.join(root, 'claude')
  elsewhere = path.join(root, 'elsewhere')
  put(path.join(elsewhere, 'secret.md'), 'kept elsewhere\n')
  put(path.join(elsewhere, 'MEMORY.md'), '- [secret](secret.md)\n- one\n- two\n')
  put(path.join(elsewhere, 'memory', 'note.md'), 'x')
  // A project whose memory folder holds a plain note, a note that is a link
  // and a MEMORY.md that is a link.
  mem = path.join(claudeDir, 'projects', 'plain-key', 'memory')
  put(path.join(mem, 'own.md'), 'own')
  linkFile(path.join(elsewhere, 'secret.md'), path.join(mem, 'linked.md'))
  linkFile(path.join(elsewhere, 'MEMORY.md'), path.join(mem, 'MEMORY.md'))
  // A project whose memory folder is a link.
  fs.mkdirSync(path.join(claudeDir, 'projects', 'linked-key'), { recursive: true })
  linkDir(path.join(elsewhere, 'memory'), path.join(claudeDir, 'projects', 'linked-key', 'memory'))
})
afterAll(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })

describe('the worker follows no link inside the memory folders', () => {
  it('a note that is a link is not counted, a MEMORY.md that is a link is not read, a memory folder that is a link is no project', async () => {
    const a = await runWorker({ claudeDir, win: WIN }, root)
    expect(a.ok).toBe(true)
    const read = a.read as MemoryMachineRead
    expect(read.projects.map((p) => p.key)).toEqual(['plain-key'])
    const p = read.projects[0]
    expect(p.noteList).toEqual([{ name: 'own.md', bytes: 3, inIndex: false }])
    expect(p.notes).toBe(1)
    expect(p.index).toBeUndefined()
  })
})

describe('Open and Reveal act on no link', () => {
  it('a listed note replaced by a link is not opened, and a listed folder replaced by a link is not revealed', async () => {
    const note = path.join(mem, 'own.md')
    const answer = {
      ok: true,
      read: {
        sep: path.sep, globalPath: path.join(claudeDir, 'CLAUDE.md'), global: null, truncated: false,
        projects: [{ key: 'plain-key', path: 'plain-key', name: 'plain-key', gone: false, memoryDir: mem, notes: 1, inIndex: 0, noteBytes: 3, noteList: [{ name: 'own.md', bytes: 3, inIndex: false }], subFolders: [{ name: 'sub', files: 0, bytes: 0 }] }],
      },
    }
    const sub = path.join(mem, 'sub')
    fs.mkdirSync(sub)
    const map = createMemoryMap({
      runWorker: async () => answer, claudeDir: () => claudeDir, platform: process.platform, now: () => 1,
      lstat: async (p) => { try { return await fs.promises.lstat(p) } catch { return null } },
    })
    expect((await map.read()).ok).toBe(true)
    expect(await map.mayOpen(note)).toBe(note)
    expect(await map.mayReveal(sub)).toBe(sub)
    fs.rmSync(note)
    linkFile(path.join(elsewhere, 'secret.md'), note)
    fs.rmdirSync(sub)
    linkDir(path.join(elsewhere, 'memory'), sub)
    expect(await map.mayOpen(note)).toBeNull()
    expect(await map.mayReveal(note)).toBeNull()
    expect(await map.mayReveal(sub)).toBeNull()
  })
})
