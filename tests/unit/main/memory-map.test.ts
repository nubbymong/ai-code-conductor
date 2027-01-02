// The Memory page v2's reading of this computer on the main side
// (2.1.3-beta.34, lane MB; src/main/memory-map.ts and the memory:map,
// memory:open and memory:reveal channels): the reading is a worker thread's
// (stood in for here: the test isolation guard refuses an eval worker), its
// answer is kept only where each field reads, one reading at a time, and Open
// and Reveal act only on a path the last reading listed (a link is
// memory-map-links.test.ts's, in CI only). No file call of any
// of it is synchronous on the main thread. Files are fixtures in a temp
// folder; nothing reads a real home.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'

const w = vi.hoisted(() => ({
  made: [] as Array<{ src: string; opts: Record<string, unknown> }>,
  answer: null as unknown,
  hang: false,
  terminated: 0,
}))
vi.mock('node:worker_threads', async (orig) => {
  const { EventEmitter: E } = await import('node:events')
  class FakeWorker extends E {
    constructor(src: string, opts: Record<string, unknown>) {
      super()
      w.made.push({ src, opts })
      if (!w.hang) setTimeout(() => this.emit('message', w.answer), 0)
    }
    unref() {}
    terminate() { w.terminated++; return Promise.resolve(0) }
  }
  return { ...(await orig<typeof import('node:worker_threads')>()), Worker: FakeWorker }
})
const handlers = new Map<string, (e: unknown, ...args: unknown[]) => Promise<unknown>>()
vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn((ch: string, fn: (e: unknown, ...a: unknown[]) => Promise<unknown>) => { handlers.set(ch, fn) }) },
  shell: { openPath: vi.fn(async () => 'not here'), showItemInFolder: vi.fn() },
}))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: vi.fn(() => null) }))
// memory:delete's own checks and file call are memory-account-ipc.test.ts's;
// here only whether a Delete tells the reading.
const del = vi.hoisted(() => ({ file: vi.fn(async (_p: string): Promise<void> => {}) }))
vi.mock('../../../src/main/memory-scanner', async (orig) => ({
  ...(await orig<typeof import('../../../src/main/memory-scanner')>()),
  deleteMemoryFile: del.file,
}))
vi.mock('../../../src/main/utils/path-validator', async (orig) => ({
  ...(await orig<typeof import('../../../src/main/utils/path-validator')>()),
  validateMemoryPath: (p: string) => { if (p.includes('refused')) throw new Error('Path traversal denied'); return p },
}))

const { MEMORY_MAP_WORKER_SOURCE, MEMORY_MAP_TIMEOUT_MS, createMemoryMap, listedPaths, readWorkerAnswer, runMemoryMapWorker } = await import('../../../src/main/memory-map')
const { registerMemoryHandlers } = await import('../../../src/main/ipc/memory-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')
const { MEMORY_WORKTREES_MAX } = await import('../../../src/shared/memory-map')
const { shell } = await import('electron')

let root = ''
let mem = ''
let rules = ''
beforeEach(() => {
  w.made = []
  w.hang = false
  w.terminated = 0
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(tmpdir(), 'ccc-memory-main-')))
  mem = path.join(root, 'claude', 'projects', 'k1', 'memory')
  rules = path.join(root, 'proj', 'CLAUDE.md')
  fs.mkdirSync(path.join(mem, 'archive'), { recursive: true })
  fs.mkdirSync(path.dirname(rules), { recursive: true })
  for (const f of ['MEMORY.md', 'alpha.md', 'notes.txt']) fs.writeFileSync(path.join(mem, f), 'x\n')
  fs.writeFileSync(rules, '# r\n')
  fs.writeFileSync(path.join(root, 'claude', 'CLAUDE.md'), '# g\n')
  w.answer = answer()
})
afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

const sep = path.sep as '/' | '\\'
function answer(over: Record<string, unknown> = {}) {
  return {
    ok: true,
    read: {
      sep,
      globalPath: path.join(root, 'claude', 'CLAUDE.md'),
      global: { lines: 1, bytes: 4 },
      projects: [{
        key: 'k1', path: path.join(root, 'proj'), name: 'proj', gone: false, memoryDir: mem,
        claude: { lines: 1, bytes: 4, path: rules },
        index: { lines: 1, bytes: 2 }, notes: 1, inIndex: 1, noteBytes: 2,
        noteList: [{ name: 'alpha.md', bytes: 2, inIndex: true }],
        subFolders: [{ name: 'archive', files: 0, bytes: 0 }],
      }],
      truncated: false,
      ...over,
    },
  }
}
const mapWith = () => createMemoryMap({
  runWorker: runMemoryMapWorker, claudeDir: () => path.join(root, 'claude'), platform: process.platform, now: () => 42,
  lstat: async (p) => { try { return await fs.promises.lstat(p) } catch { return null } },
})

describe('the worker thread', () => {
  it('the reading is a worker thread\'s: the worker text, run as eval, with no environment, given only the folder and the system', async () => {
    const m = mapWith()
    const r = await m.read()
    expect(r.ok).toBe(true)
    expect(w.made).toHaveLength(1)
    expect(w.made[0].src).toBe(MEMORY_MAP_WORKER_SOURCE)
    expect(w.made[0].opts).toEqual({ eval: true, workerData: { request: { claudeDir: path.join(root, 'claude'), win: process.platform === 'win32' } }, env: {} })
  })

  it('a worker that does not answer in time is ended and not read', async () => {
    vi.useFakeTimers()
    try {
      w.hang = true
      const p = runMemoryMapWorker({ claudeDir: 'x', win: false }, MEMORY_MAP_TIMEOUT_MS)
      await vi.advanceTimersByTimeAsync(MEMORY_MAP_TIMEOUT_MS - 1)
      expect(w.terminated).toBe(0)
      await vi.advanceTimersByTimeAsync(1)
      expect(await p).toBeNull()
      expect(w.terminated).toBe(1)
    } finally { vi.useRealTimers() }
  })

  it('one reading at a time: a second ask while one runs gets the same answer; the next ask reads again', async () => {
    const m = mapWith()
    const [a, b] = await Promise.all([m.read(), m.read()])
    expect(a).toBe(b)
    expect(w.made).toHaveLength(1)
    await m.read()
    expect(w.made).toHaveLength(2)
  })

  it('after a Delete the next ask does not share the reading already running: one more starts when it ends, still one at a time; a reading\'s time is when it began', async () => {
    const gates: Array<(v: unknown) => void> = []
    let t = 100
    const m = createMemoryMap({
      runWorker: () => new Promise((r) => { gates.push(r) }),
      claudeDir: () => 'x', platform: 'linux', now: () => t, lstat: async () => null,
    })
    const first = m.read()
    t = 200
    m.changed()
    const second = m.read()
    expect(second).not.toBe(first)
    expect(m.read()).toBe(second)
    expect(gates).toHaveLength(1)
    gates[0](answer())
    const a = await first
    expect(a.ok && a.read.at).toBe(100)
    await vi.waitFor(() => expect(gates).toHaveLength(2))
    t = 300
    gates[1](answer())
    const b = await second
    expect(b.ok && b.read.at).toBe(200)
    // Nothing changed since: the next ask shares the running one again.
    const third = m.read()
    expect(m.read()).toBe(third)
    expect(gates).toHaveLength(3)
  })

  it('a reading that fails at once does not stop the next one', async () => {
    let calls = 0
    const m = createMemoryMap({
      runWorker: () => { calls++; if (calls === 1) throw new Error('no thread'); return Promise.resolve(answer()) },
      claudeDir: () => 'x', platform: 'linux', now: () => 1, lstat: async () => null,
    })
    expect(await m.read()).toEqual({ ok: false })
    expect((await m.read()).ok).toBe(true)
    expect(calls).toBe(2)
  })
})

describe('the answer is read strictly', () => {
  it('keeps each field that reads, with the time it was read', () => {
    const r = readWorkerAnswer(answer(), 7)!
    expect(r.at).toBe(7)
    expect(r.projects[0]).toMatchObject({ key: 'k1', notes: 1, inIndex: 1, claude: { path: rules } })
  })

  it('no answer, a failed one, a wrong separator or no global path: not read', () => {
    for (const m of [null, { ok: false }, answer({ sep: ':' }), answer({ globalPath: '' }), answer({ projects: 'x' })]) expect(readWorkerAnswer(m, 1)).toBeNull()
  })

  it('a project with a field that does not read is left out; a note or folder name with a separator is dropped; In index is never past the notes', () => {
    const base = answer().read.projects[0]
    const r = readWorkerAnswer(answer({
      projects: [
        { ...base, notes: -1 },
        { ...base, key: 'k2', gone: 'no' },
        { ...base, key: 'k3', inIndex: 9, noteList: [{ name: '../x.md', bytes: 1, inIndex: true }, { name: 'ok.md', bytes: 1, inIndex: false }], subFolders: [{ name: 'a/b', files: 1, bytes: 1 }], agents: { lines: 1, bytes: 1, load: 'maybe' } },
      ],
    }), 1)!
    expect(r.projects.map((p) => p.key)).toEqual(['k3'])
    expect(r.projects[0].inIndex).toBe(1)
    expect(r.projects[0].noteList).toEqual([{ name: 'ok.md', bytes: 1, inIndex: false }])
    expect(r.projects[0].subFolders).toEqual([])
    expect(r.projects[0].agents).toBeUndefined()
  })

  it('a repository and its worktrees\' folders read; worktrees without git, or a name that is not text, are not kept', () => {
    const base = answer().read.projects[0]
    const r = readWorkerAnswer(answer({
      projects: [
        { ...base, key: 'r1', git: true, worktrees: [path.join(root, 'tree'), 7, '', 'a\u0000b'] },
        { ...base, key: 'r2', git: 'yes', worktrees: [path.join(root, 'tree')] },
        { ...base, key: 'r3', git: true, worktrees: Array.from({ length: MEMORY_WORKTREES_MAX + 8 }, (_, i) => path.join(root, `t${i}`)) },
      ],
    }), 1)!
    expect(r.projects[0]).toMatchObject({ git: true, worktrees: [path.join(root, 'tree')] })
    expect(r.projects[1]).not.toHaveProperty('git')
    expect(r.projects[1]).not.toHaveProperty('worktrees')
    expect(r.projects[2].worktrees).toHaveLength(MEMORY_WORKTREES_MAX)
    // The cap places a session only: it is no reason to call the reading partial.
    expect(r.truncated).toBe(false)
  })

  it('the listed paths: files Open may open, and every path Reveal may show', () => {
    const l = listedPaths(readWorkerAnswer(answer(), 1)!)
    expect([...l.files].sort()).toEqual([path.join(root, 'claude', 'CLAUDE.md'), path.join(mem, 'MEMORY.md'), path.join(mem, 'alpha.md'), rules].sort())
    expect(l.all.has(mem)).toBe(true)
    expect(l.all.has(path.join(mem, 'archive'))).toBe(true)
    expect(l.files.has(path.join(mem, 'archive'))).toBe(false)
  })
})

describe('memory:map, memory:open and memory:reveal', () => {
  const frame = { id: 'main' }
  const win = { isDestroyed: () => false, webContents: { mainFrame: frame } }
  const fromApp = { sender: win.webContents, senderFrame: frame }
  const fromElsewhere = { sender: {}, senderFrame: frame }
  let opened: string[]
  let shown: string[]
  const register = (map = mapWith()) => {
    handlers.clear()
    opened = []
    shown = []
    registerMemoryHandlers({ getWindow: () => win as never, platform: process.platform, memoryMap: map, openPath: async (p) => { opened.push(p); return '' }, showItemInFolder: (p) => { shown.push(p) } })
  }
  const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!(fromApp, ...a)

  it('Open and Reveal act on a path the last reading listed, and on nothing before a reading', async () => {
    register()
    expect(await call(IPC.MEMORY_OPEN, rules)).toBe(false)
    expect(((await call(IPC.MEMORY_MAP)) as { ok: boolean }).ok).toBe(true)
    expect(await call(IPC.MEMORY_OPEN, rules)).toBe(true)
    expect(await call(IPC.MEMORY_OPEN, path.join(mem, 'alpha.md'))).toBe(true)
    expect(await call(IPC.MEMORY_REVEAL, path.join(mem, 'archive'))).toBe(true)
    expect(await call(IPC.MEMORY_REVEAL, mem)).toBe(true)
    expect(opened).toEqual([rules, path.join(mem, 'alpha.md')])
    expect(shown).toEqual([path.join(mem, 'archive'), mem])
  })

  it('refused: a path not listed, a file that is not a note, a folder to Open, a name that is not text, a file gone since, a stranger', async () => {
    register()
    await call(IPC.MEMORY_MAP)
    const refused = [path.join(mem, 'notes.txt'), `${mem}${path.sep}..${path.sep}memory${path.sep}alpha.md`, path.join(mem, 'archive'), 42, null, path.join(root, 'proj', 'secret.md')]
    for (const p of refused) expect(await call(IPC.MEMORY_OPEN, p)).toBe(false)
    expect(await call(IPC.MEMORY_REVEAL, path.join(root, 'proj'))).toBe(false)
    fs.rmSync(path.join(mem, 'alpha.md'))
    expect(await call(IPC.MEMORY_OPEN, path.join(mem, 'alpha.md'))).toBe(false)
    await expect(handlers.get(IPC.MEMORY_OPEN)!(fromElsewhere, rules)).rejects.toThrow()
    await expect(handlers.get(IPC.MEMORY_MAP)!(fromElsewhere)).rejects.toThrow()
    expect(opened).toEqual([])
    expect(shown).toEqual([])
  })

  it('a Delete done tells the reading, so the page\'s next ask reads again; a refused or failed one does not', async () => {
    const map = { read: vi.fn(), changed: vi.fn(), mayOpen: vi.fn(), mayReveal: vi.fn() }
    register(map as never)
    const note = path.join(mem, 'alpha.md')
    await expect(call('memory:delete', path.join(mem, 'refused.md'))).rejects.toThrow()
    del.file.mockRejectedValueOnce(new Error('EPERM'))
    await expect(call('memory:delete', note)).rejects.toThrow()
    expect(map.changed).not.toHaveBeenCalled()
    await call('memory:delete', note)
    expect(del.file).toHaveBeenLastCalledWith(note)
    expect(map.changed).toHaveBeenCalledTimes(1)
  })

  it('Open answers false when the system could not open it; the default calls are the shell\'s', async () => {
    handlers.clear()
    registerMemoryHandlers({ getWindow: () => win as never, platform: process.platform, memoryMap: mapWith() })
    await call(IPC.MEMORY_MAP)
    expect(await call(IPC.MEMORY_OPEN, rules)).toBe(false)
    expect(shell.openPath).toHaveBeenCalledWith(rules)
    expect(await call(IPC.MEMORY_REVEAL, rules)).toBe(true)
    expect(shell.showItemInFolder).toHaveBeenCalledWith(rules)
  })

  it('no file call of a reading, an Open or a Reveal is synchronous on the main thread', async () => {
    register()
    const SYNC = ['readdirSync', 'statSync', 'lstatSync', 'readFileSync', 'existsSync', 'opendirSync', 'openSync', 'readSync', 'accessSync'] as const
    const spies = SYNC.map((n) => vi.spyOn(fs, n as never))
    await call(IPC.MEMORY_MAP)
    await call(IPC.MEMORY_OPEN, rules)
    await call(IPC.MEMORY_REVEAL, mem)
    const touched = spies.flatMap((s) => s.mock.calls).filter((c) => typeof c[0] === 'string' && (c[0] as string).toLowerCase().startsWith(root.toLowerCase()))
    expect(touched).toEqual([])
    expect(opened).toEqual([rules])
  })

  it('the main side holds no synchronous file call at all', () => {
    for (const f of ['src/main/memory-map.ts', 'src/main/memory-remote.ts']) {
      expect(fs.readFileSync(path.resolve(__dirname, '../../..', f), 'utf8')).not.toMatch(/\b\w+Sync\s*\(/)
    }
  })
})
