// LOGS40 PR 3: the actions on a conversation, in main. Resume (what a new tab needs), Export (Markdown, JSON, Copy text, and
// every conversation to a folder), Rename, Open project folder. Every one names the conversation by its id and nothing else:
// main finds the files, the folder and the config from the index, and writes only where its own dialog says.
// The worker is a fake that answers one macrotask later, as the forked process does; the folders are made up under this test's own temp dir.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, chmodSync, statSync, promises as fsPromises } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { IPC } from '../../../src/shared/ipc-channels'
import { buildPlainLines, plainText, type LogRow } from '../../../src/shared/logs-plain'
import { EXPORT_STEP_ROWS, START_FROM_MAX, exportFileName } from '../../../src/shared/logs-export'

const handlers = new Map<string, (...a: any[]) => any>()
const ui = vi.hoisted(() => ({
  dialog: { showSaveDialog: vi.fn(), showOpenDialog: vi.fn() },
  shell: { openPath: vi.fn(), showItemInFolder: vi.fn() },
  clipboard: { writeText: vi.fn() },
}))
// The app's own data folder: one of this test's own. Only an export on macOS writes in it.
const own = vi.hoisted(() => ({ dir: '', log: [] as string[] }))
vi.mock('../../../src/main/data-paths', () => ({ getDataDirectory: () => own.dir }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: (l: string) => { own.log.push(l) }, logError: () => {} }))
vi.mock('electron', () => ({
  dialog: ui.dialog,
  shell: ui.shell,
  clipboard: ui.clipboard,
}))

// The worker: its answers are made up here; `calls` is what main asked of it.
type Place = {
  conversationId: number; title: string; provider: string; projectCwd: string | null; machineId: string | null; live: boolean
  firstTs: number; lastTs: number; summary: string | null; firstPrompt: string | null; configId: string | null
  files: Array<{ key: string; path: string }>
}
const fake = vi.hoisted(() => ({
  calls: [] as Array<{ kind: string; args: Record<string, any> }>,
  places: new Map<number, any>(),
  rows: new Map<number, any[]>(),
  list: [] as Array<{ conversationId: number; title: string; firstTs: number }>,
  /** run in the middle of a read of messages (a test's own doing, one macrotask later) */
  onRead: null as null | ((args: Record<string, any>) => void),
  /** how the answer comes back: a macrotask later (the forked process), or at once (a microtask) */
  slow: true,
}))
const answer = <T,>(v: T): Promise<T> => (fake.slow ? new Promise((r) => setImmediate(() => r(v))) : Promise.resolve(v))
const fakeQuery = vi.fn(async (kind: string, args: Record<string, any>): Promise<unknown[]> => {
  fake.calls.push({ kind, args })
  switch (kind) {
    case 'conversation-place': {
      const p = fake.places.get(args.conversationId)
      return answer(p ? [p] : [])
    }
    case 'export-list':
      return answer(fake.list)
    case 'rename-conversation':
      return answer([{ title: String(args.name).trim() === '' ? 'First words' : String(args.name).trim() }])
    case 'read-messages': {
      fake.onRead?.(args)
      const all = fake.rows.get(args.conversationId) ?? []
      // a page holds `limit` rows; the dividers a run change makes (idx -1) are on top of them, as the database gives them
      const take = (from: number): any[] => {
        const out: any[] = []
        let real = 0
        for (let i = from; i < all.length && real < args.limit; i++) {
          out.push(all[i])
          if (!(all[i].kind === 'relaunch' && all[i].idx < 0)) real++
        }
        return out
      }
      let out: any[]
      if (args.anchor === 'head') out = take(0)
      else if (args.anchor === 'tail') out = all.slice(-args.limit)
      else out = take(all.findIndex((r) => r.runId === args.anchor.runId && r.idx === args.anchor.idx) + 1)
      return answer(out.map((r) => ({ ...r })))
    }
    default:
      return answer([])
  }
})

// The actions are registered as logs2-handlers.ts registers them (its trusted-sender wrap, which every channel there goes
// through, is pinned for these four channels in logs2-ipc-handlers.test.ts): here each handler is called as the wrap calls it.
import { registerLogs2Actions } from '../../../src/main/ipc/logs2-actions'

const UUID_A = '019dd000-0001-7000-8000-00000000000a'
const UUID_B = '019dd000-0002-7000-8000-00000000000b'
const at = (d: number, h: number, m: number): number => new Date(2026, 11, d, h, m, 0).getTime()
const NAMES = { claude: 'Claude' }
const harnessName = (p: string | undefined): string => (p ? (NAMES as Record<string, string>)[p] ?? p : 'Claude')

let dir: string
let project: string
const win = { isDestroyed: () => false, webContents: { send: vi.fn(), mainFrame: { name: 'main' } } }
/** The actions registered as logs2-handlers.ts does: `carries` says whether a harness's launch keeps the opening text of a Start from this. */
function register(carries: (provider: string) => boolean, reads?: (provider: string, file: string) => Promise<boolean> | undefined): void {
  handlers.clear()
  registerLogs2Actions((ch, fn) => { handlers.set(ch, fn as (...a: any[]) => any) }, fakeQuery as any, () => win as any, carries, reads)
}
const invoke = (ch: string, ...args: any[]) => handlers.get(ch)!({}, ...args)

function rowsOf(count: number, over: (i: number) => Partial<LogRow> = () => ({})): LogRow[] {
  return Array.from({ length: count }, (_, i) => ({
    runId: 1, idx: i, ts: at(1, 9, 0) + i * 30 * 60_000, role: i % 2 === 0 ? 'user' : 'assistant', kind: 'message',
    content: i % 2 === 0 ? `prompt ${i}` : `reply ${i}`, toolName: null, toolMeta: null, provider: 'claude', ...over(i),
  }))
}
function place(over: Partial<Place> = {}): Place {
  return {
    conversationId: 1, title: 'Add a login form', provider: 'claude', projectCwd: project, machineId: null, live: false,
    firstTs: at(14, 9, 0), lastTs: at(14, 10, 0), summary: null, firstPrompt: 'Please add a login form', configId: 'cfg-1',
    files: [{ key: UUID_A, path: join(dir, 'a.jsonl') }], ...over,
  }
}
const reads = (): Array<Record<string, any>> => fake.calls.filter((c) => c.kind === 'read-messages').map((c) => c.args)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'logs2-actions-'))
  project = join(dir, 'project')
  mkdirSync(project)
  own.dir = mkdtempSync(join(tmpdir(), 'logs2-actions-data-'))
  own.log = []
  handlers.clear()
  fake.calls = []
  fake.places = new Map()
  fake.rows = new Map()
  fake.list = []
  fake.onRead = null
  fake.slow = true
  fakeQuery.mockClear()
  ui.dialog.showSaveDialog.mockReset()
  ui.dialog.showOpenDialog.mockReset()
  ui.shell.openPath.mockReset().mockResolvedValue('')
  ui.clipboard.writeText.mockReset()
  register(() => true)
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  rmSync(own.dir, { recursive: true, force: true })
})

describe('Resume: what a new tab needs', () => {
  it('the newest file of the conversation is the one to resume, on the folder and the config it last ran on', async () => {
    writeFileSync(join(dir, 'a.jsonl'), '')
    writeFileSync(join(dir, 'b.jsonl'), '')
    fake.places.set(1, place({ files: [{ key: UUID_B, path: join(dir, 'b.jsonl') }, { key: UUID_A, path: join(dir, 'a.jsonl') }] }))
    expect(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1 })).toEqual({
      uuid: UUID_B, cwd: project, configId: 'cfg-1', provider: 'claude', machineId: null, fileThere: true,
    })
  })

  it('a file that is there reads nothing of the conversation: no start text, and no row asked for', async () => {
    writeFileSync(join(dir, 'a.jsonl'), '')
    fake.places.set(1, place())
    fake.rows.set(1, rowsOf(10))
    const target = await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1 })
    expect(target).not.toHaveProperty('startText')
    expect(reads()).toEqual([])
  })

  it('the press also says whether the conversation last had full access, by the resume list\'s own reading, where its harness reads that', async () => {
    const list = require('../../../scripts/lib/codex-resume-picker-lib.js') as { mayHaveFullAccess(file: string): boolean | Promise<boolean> }
    register(() => true, (provider, file) => (provider === 'codex' ? Promise.resolve(list.mayHaveFullAccess(file)) : undefined))
    const file = join(dir, 'a.jsonl')
    const turn = (sandbox: string) => JSON.stringify({ type: 'turn_context', payload: { sandbox_policy: { type: sandbox } } }) + '\n'
    fake.places.set(1, place({ provider: 'codex' }))
    for (const [written, fullAccess] of [[turn('danger-full-access'), true], [turn('workspace-write'), false], ['{}\n', true]] as const) {
      writeFileSync(file, written)
      expect((await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1, text: true })).fullAccess, written).toBe(fullAccess)
    }
    // the head's own read asks for nothing of it, and a harness that reads none says none
    expect(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1 })).not.toHaveProperty('fullAccess')
    fake.places.set(1, place())
    expect(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1, text: true })).not.toHaveProperty('fullAccess')
  })

  it('nothing that crosses is a path of a file or a folder of the owner but the folder the conversation lives in', async () => {
    writeFileSync(join(dir, 'a.jsonl'), '')
    fake.places.set(1, place())
    const text = JSON.stringify(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1 }))
    expect(text).not.toContain('a.jsonl')
  })

  it('the file gone: not there, and the text a new tab opens with is the summary the harness kept', async () => {
    fake.places.set(1, place({ summary: 'We added the login form and its tests.' }))
    fake.rows.set(1, rowsOf(10))
    const target = await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1, text: true })
    expect(target).toMatchObject({ uuid: UUID_A, cwd: project, configId: 'cfg-1', fileThere: false })
    expect(target.startText).toContain('We added the login form and its tests.')
    expect(target.startText).not.toContain('reply 1')
  })

  it('the file gone and no summary: the first prompt and the last 20 prompts and replies, at most 8,000 characters', async () => {
    fake.places.set(1, place())
    fake.rows.set(1, rowsOf(60, (i) => ({ content: `${i % 2 === 0 ? 'prompt' : 'reply'} ${i} ${'w'.repeat(500)}` })))
    const { startText } = await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1, text: true })
    expect(startText.length).toBeLessThanOrEqual(START_FROM_MAX)
    expect(startText).toContain('Please add a login form')
    expect(startText).toContain('reply 59 ')
    expect(startText).not.toContain('prompt 0 ')
    // the read is one page from the end, not the whole conversation
    expect(reads().every((r) => r.anchor === 'tail' && r.limit <= EXPORT_STEP_ROWS)).toBe(true)
  })

  it('the file gone: a new tab can start from the words only where the harness of the conversation carries them, and the head is told which', async () => {
    fake.places.set(1, place({ summary: 'We added the form.' }))
    expect(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1 })).toMatchObject({ fileThere: false, canStartFrom: true })
    // (the conversation's harness is not among those that carry the words)
    const carriers = new Set<string>(['some-other-harness'])
    register((provider) => carriers.has(provider))
    // not carried: said without reading a row, and with no text even when it is asked for (a tab could not open with it)
    fake.calls = []
    const head = await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1 })
    expect(head).toMatchObject({ fileThere: false, canStartFrom: false })
    const press = await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1, text: true })
    expect(press).toMatchObject({ fileThere: false, canStartFrom: false })
    expect(press).not.toHaveProperty('startText')
    expect(reads()).toEqual([])
  })

  it('the file there says nothing of starting from the words (it is resumed); one of another machine neither', async () => {
    writeFileSync(join(dir, 'a.jsonl'), '')
    fake.places.set(1, place())
    expect(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1 })).not.toHaveProperty('canStartFrom')
    fake.places.set(2, place({ conversationId: 2, machineId: 'machine-1' }))
    expect(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 2 })).not.toHaveProperty('canStartFrom')
  })

  it('the head asks without the text: a file that is gone is told and nothing of the conversation is read (the text is for the press)', async () => {
    fake.places.set(1, place({ summary: null }))
    fake.rows.set(1, rowsOf(60))
    const target = await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1 })
    expect(target).toMatchObject({ uuid: UUID_A, fileThere: false })
    expect(target).not.toHaveProperty('startText')
    expect(reads()).toEqual([])
    const asked = await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1, text: false })
    expect(asked).not.toHaveProperty('startText')
    expect(reads()).toEqual([])
  })

  it('a file that is a folder, or a key that is not a harness id, is not a file to resume', async () => {
    mkdirSync(join(dir, 'a.jsonl'))
    fake.places.set(1, place())
    expect((await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1 })).fileThere).toBe(false)
    writeFileSync(join(dir, 'c.jsonl'), '')
    fake.places.set(2, place({ conversationId: 2, files: [{ key: 'not-an-id', path: join(dir, 'c.jsonl') }] }))
    const t = await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 2, text: true })
    expect(t).toMatchObject({ uuid: null, fileThere: false })
    expect(typeof t.startText).toBe('string')
  })

  it('a conversation that lives on another machine says so (the page turns Resume off); one with no file at all has no id', async () => {
    // Its key is the id Tokenomics stored it by, which is not a UUID: Open in Tokenomics asks by it.
    fake.places.set(1, place({ machineId: 'machine-1', files: [{ key: `${UUID_A}\u001fmachine-1`, path: join(dir, 'a.jsonl') }] }))
    expect(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1 })).toMatchObject({ machineId: 'machine-1', uuid: `${UUID_A}\u001fmachine-1`, fileThere: false })
    fake.places.set(2, place({ conversationId: 2, files: [] }))
    expect(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 2 })).toMatchObject({ uuid: null, fileThere: false })
  })

  it('none for a conversation that is not there; and it takes the id and nothing else', async () => {
    expect(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 9 })).toBeNull()
    await expect(invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1, cwd: dir })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1, uuid: UUID_A })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 0 })).rejects.toThrow()
    // the one thing it may add is whether the text is wanted, and that is a yes or a no
    for (const text of ['true', 1, {}, null]) await expect(invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 1, text })).rejects.toThrow()
  })
})

/** Every file opened from now on, as `change` makes its handle; what was there is put back by `off`. */
function handles(change: (h: fsPromises.FileHandle, path: string, flags: string) => void): { off: () => void } {
  const real = fsPromises.open
  const spy = vi.spyOn(fsPromises, 'open').mockImplementation((async (...a: Parameters<typeof real>) => {
    const h = await real.apply(fsPromises, a)
    change(h, String(a[0]), String(a[1]))
    return h
  }) as typeof real)
  return { off: () => spy.mockRestore() }
}

describe('an export is whole on the disk before it has its name', () => {
  beforeEach(() => {
    fake.places.set(1, place())
    fake.rows.set(1, rowsOf(6))
    fake.list = [{ conversationId: 1, title: 'Add a login form', firstTs: at(14, 9, 0) }]
    ui.dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: join(dir, 'out.md') })
    ui.dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [project] })
  })
  const ONE = { conversationId: 1, format: 'markdown' }
  const ALL = { all: true, format: 'markdown' }

  // Mutation to prove this can fail: leave out the sync, or put it after the close.
  // (On macOS one conversation gets no name of its own: its order is in the block on macOS below.)
  it.each([...(process.platform === 'darwin' ? [] : [['one conversation', ONE] as const]), ['Export first and Export all', ALL] as const])('%s: synced after its last write, then closed, then named', async (_name, args) => {
    const did: string[] = []
    const h = handles((fh, path) => {
      if (!path.endsWith('.part')) return
      for (const what of ['write', 'sync', 'close'] as const) {
        const real = fh[what].bind(fh) as (...a: unknown[]) => unknown
        ;(fh as unknown as Record<string, unknown>)[what] = (...a: unknown[]) => { did.push(what); return real(...a) }
      }
    })
    const rename = fsPromises.rename
    const named = vi.spyOn(fsPromises, 'rename').mockImplementation((a, b) => { did.push('name'); return rename.call(fsPromises, a, b) })
    try { expect(await invoke(IPC.LOGS2_EXPORT, args)).toEqual({ written: 1 }) } finally { h.off(); named.mockRestore() }
    expect(did.slice(did.lastIndexOf('write') + 1)).toEqual(['sync', 'close', 'name'])
  })

  it('a sync that fails is an export that fails, and leaves nothing', async () => {
    const h = handles((fh) => { fh.sync = async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }) } })
    try { await expect(invoke(IPC.LOGS2_EXPORT, ONE)).rejects.toThrow('full') } finally { h.off() }
    expect(readdirSync(dir).sort()).toEqual(['project'])
  })

  // Mutation to prove this can fail: take a write for done whatever it says it wrote.
  it('a write that takes a part of its bytes is carried on until all of them are there', async () => {
    expect(await invoke(IPC.LOGS2_EXPORT, ONE)).toEqual({ written: 1 })
    const whole = readFileSync(join(dir, 'out.md'), 'utf8')
    const h = handles((fh) => {
      const real = fh.write.bind(fh) as (b: Buffer, o: number, n: number, p: number | null) => Promise<unknown>
      ;(fh as unknown as Record<string, unknown>).write = (data: string | Buffer, from = 0, length = Buffer.byteLength(data) - from, at: number | null = null) => real(Buffer.from(data as string), from, Math.ceil(length / 2), at)
    })
    try { expect(await invoke(IPC.LOGS2_EXPORT, ONE)).toEqual({ written: 1 }) } finally { h.off() }
    expect(readFileSync(join(dir, 'out.md'), 'utf8')).toBe(whole)
  })
})

it('a write that takes nothing at all is an export that fails, not one that never ends', async () => {
  fake.places.set(1, place())
  fake.rows.set(1, rowsOf(6))
  ui.dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: join(dir, 'out.md') })
  let n = 0
  const h = handles((fh) => { (fh as unknown as Record<string, unknown>).write = async () => { if (++n > 50) throw new Error('it never ends'); return { bytesWritten: 0 } } })
  try { await expect(invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'markdown' })).rejects.toThrow('no room') } finally { h.off() }
  expect(readdirSync(dir).sort()).toEqual(['project'])
})

describe('Export of one conversation', () => {
  const chosen = (name: string) => ui.dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: join(dir, name) })

  beforeEach(() => {
    fake.places.set(1, place())
    fake.rows.set(1, rowsOf(6))
  })

  it('Markdown goes where the save dialog says, under a name of the day and the title', async () => {
    chosen('out.md')
    expect(await invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'markdown', names: NAMES })).toEqual({ written: 1 })
    const text = readFileSync(join(dir, 'out.md'), 'utf8')
    expect(text.startsWith('# Add a login form\n\n')).toBe(true)
    expect(text).toContain('**You** 09:00\n\nprompt 0\n')
    expect(text).toContain('**Claude** 09:30\n\nreply 1\n')
    const [, opts] = ui.dialog.showSaveDialog.mock.calls[0]
    expect(opts.defaultPath).toBe(`${exportFileName(at(14, 9, 0), 'Add a login form')}.md`)
    expect(opts.filters[0].extensions).toEqual(['md'])
  })

  it('JSON is one document of the rows as stored', async () => {
    chosen('out.json')
    expect(await invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'json' })).toEqual({ written: 1 })
    const doc = JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'))
    expect(doc).toMatchObject({ title: 'Add a login form', provider: 'claude' })
    expect(doc.messages.map((m: any) => [m.role, m.kind, m.content])).toEqual(rowsOf(6).map((r) => [r.role, r.kind, r.content]))
    expect(ui.dialog.showSaveDialog.mock.calls[0][1].defaultPath.endsWith('.json')).toBe(true)
  })

  it('a file names the year of every day (it is read years later), and holds no mark the page made up', async () => {
    const rows = rowsOf(6)
    rows.splice(3, 0, { runId: 2, idx: -1, ts: rows[3].ts, role: 'system', kind: 'relaunch', content: '', toolName: null, toolMeta: null, provider: 'claude' })
    fake.rows.set(1, rows)
    chosen('out.md')
    await invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'markdown', names: NAMES })
    expect(readFileSync(join(dir, 'out.md'), 'utf8')).toMatch(/^## [A-Z][a-z]{2} 1 Dec 2026$/m)
    chosen('out.json')
    await invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'json' })
    const doc = JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'))
    expect(doc.messages).toHaveLength(6)
    expect(doc.messages.some((m: any) => m.kind === 'relaunch')).toBe(false)
  })

  it('Copy text puts on the clipboard exactly the lines Plain shows, and asks no dialog', async () => {
    const rows = rowsOf(1300, (i) => (i % 5 === 4 ? { kind: 'tool_call', role: 'assistant', content: '', toolName: 'Bash', toolMeta: JSON.stringify({ command: `ls ${i}` }) } : {}))
    rows.splice(700, 0, { runId: 2, idx: -1, ts: rows[700].ts, role: 'system', kind: 'relaunch', content: '', toolName: null, toolMeta: null, provider: 'claude' })
    fake.rows.set(1, rows)
    expect(await invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'text', names: NAMES })).toEqual({ copied: true })
    expect(ui.dialog.showSaveDialog).not.toHaveBeenCalled()
    expect(ui.clipboard.writeText).toHaveBeenCalledTimes(1)
    expect(ui.clipboard.writeText.mock.calls[0][0]).toBe(plainText(buildPlainLines(rows, { harnessName })))
    // a day is told once, not again at the start of each step
    const days = ui.clipboard.writeText.mock.calls[0][0].split('\n').filter((l: string) => /^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}/.test(l))
    expect(new Set(days).size).toBe(days.length)
    expect(ui.clipboard.writeText.mock.calls[0][0]).toContain('09:00  You  prompt 0\n')
  })

  it('the rows are read in steps of at most 500, from the start, each from the last row of the one before', async () => {
    fake.rows.set(1, rowsOf(1300))
    await invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'text' })
    const r = reads()
    expect(r.length).toBeGreaterThanOrEqual(3)
    expect(r[0]).toMatchObject({ conversationId: 1, anchor: 'head', dir: 'newer' })
    expect(r.every((x) => x.limit <= EXPORT_STEP_ROWS && x.dir === 'newer')).toBe(true)
    expect(r[1].anchor).toEqual({ runId: 1, idx: EXPORT_STEP_ROWS - 1 })
  })

  // Markdown and JSON also wait on the drive at every step; Copy text has nothing but its own pauses to let a read in
  it.each(['text', 'markdown', 'json'] as const)('a page read posted while a %s export runs is answered before the export ends', async (format) => {
    fake.slow = false // the worker answers at once: only the export\'s own pauses let anything else in
    fake.rows.set(1, rowsOf(3000))
    chosen('out.md')
    const order: string[] = []
    let readDone: Promise<unknown> | null = null
    let armed = true
    fake.onRead = () => {
      if (!armed) return
      armed = false
      // the page asks in the middle of the first step (logs2-handlers.ts hands its read to the worker as this does): its turn comes at the next pause
      setImmediate(() => {
        readDone = fakeQuery('read-messages', { conversationId: 1, anchor: 'tail', dir: 'older', limit: 5 }).then(() => order.push('read answered'))
      })
    }
    await invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format }).then(() => order.push('export done'))
    await readDone
    expect(order).toEqual(['read answered', 'export done'])
  })

  it('a save dialog that is cancelled writes nothing and reads nothing', async () => {
    ui.dialog.showSaveDialog.mockResolvedValue({ canceled: true, filePath: undefined })
    expect(await invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'markdown' })).toEqual({ cancelled: true })
    expect(readdirSync(dir).sort()).toEqual(['project'])
    expect(reads()).toEqual([])
  })

  it('an export that fails half way leaves no half file behind', async () => {
    chosen('out.md')
    fake.rows.set(1, rowsOf(1300))
    let n = 0
    fake.onRead = () => { if (++n === 2) throw new Error('worker gone') }
    await expect(invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'markdown' })).rejects.toThrow()
    expect(existsSync(join(dir, 'out.md'))).toBe(false)
    expect(readdirSync(dir).sort()).toEqual(['project'])
  })

  // The file the save dialog answers with is one the user agreed to REPLACE with an export, never to lose to a failed one.
  describe('over a file that is there', () => {
    const old = () => join(dir, 'notes.md')
    const ask = () => invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'markdown' })
    beforeEach(() => { writeFileSync(old(), 'OLD TEXT'); chosen('notes.md') })
    afterEach(() => { try { chmodSync(old(), 0o666) } catch { /* not there */ } })
    const only = () => expect(readdirSync(dir).sort(), 'nothing else is left in the folder').toEqual(['notes.md', 'project'])

    it('an export that finishes takes its place, and is the only file there', async () => {
      expect(await ask()).toEqual({ written: 1 })
      expect(readFileSync(old(), 'utf8').startsWith('# Add a login form')).toBe(true)
      only()
    })

    it('it is untouched until then: the first read failing, a later one, the write and the place itself', async () => {
      fake.rows.set(1, rowsOf(1300))
      for (const failAt of [1, 2]) {
        let n = 0
        fake.onRead = () => { expect(readFileSync(old(), 'utf8'), 'while it is written').toBe('OLD TEXT'); if (++n === failAt) throw new Error('worker gone') }
        await expect(ask()).rejects.toThrow('worker gone')
        expect(readFileSync(old(), 'utf8'), `read ${failAt}`).toBe('OLD TEXT')
        only()
      }
      fake.onRead = null
      if (process.platform === 'darwin') return // (no rename there: the block on macOS below)
      const spy = vi.spyOn(fsPromises, 'rename').mockRejectedValue(Object.assign(new Error('in use'), { code: 'EXDEV' }))
      try { await expect(ask()).rejects.toThrow('in use') } finally { spy.mockRestore() }
      expect(readFileSync(old(), 'utf8')).toBe('OLD TEXT')
      only()
    })

    it.skipIf(process.platform === 'darwin')('a place refused for a moment (a scanner holding the file) is asked again, and one refused for good fails with the old file as it was', async () => {
      const real = fsPromises.rename
      let n = 0
      const spy = vi.spyOn(fsPromises, 'rename').mockImplementation(async (a, b) => { if (++n === 1) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return real.call(fsPromises, a, b) })
      try {
        expect(await ask()).toEqual({ written: 1 })
        expect(n).toBe(2)
        writeFileSync(old(), 'OLD TEXT')
        spy.mockImplementation(async () => { n++; throw Object.assign(new Error('busy'), { code: 'EBUSY' }) })
        await expect(ask()).rejects.toThrow('busy')
      } finally { spy.mockRestore() }
      expect(n, 'a bound on the tries').toBeLessThan(12)
      expect(readFileSync(old(), 'utf8')).toBe('OLD TEXT')
      only()
    })

    it.skipIf(process.getuid?.() === 0)('a read-only file is refused as it was (a rename would go over it on macOS and Linux), and nothing is read for it', async () => {
      chmodSync(old(), 0o444)
      await expect(ask()).rejects.toThrow()
      expect(readFileSync(old(), 'utf8')).toBe('OLD TEXT')
      expect(reads()).toEqual([])
      only()
    })

    // (A file picked that is a link: logs2-actions-links.test.ts, which plants one and so runs in CI only.)
    it.skipIf(process.platform === 'win32')('the new file has the mode of the one it replaces', async () => {
      chmodSync(old(), 0o600)
      expect(await ask()).toEqual({ written: 1 })
      expect(statSync(old()).mode & 0o777).toBe(0o600)
    })
  })

  it('a conversation with no rows is no export: it fails, leaves no file, and the file picked to be replaced stays', async () => {
    for (const rows of [[], rowsOf(0)]) for (const format of ['markdown', 'json'] as const) {
      fake.rows.set(1, rows)
      writeFileSync(join(dir, 'notes.md'), 'OLD TEXT')
      chosen('notes.md')
      await expect(invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format })).rejects.toThrow()
      expect(readFileSync(join(dir, 'notes.md'), 'utf8')).toBe('OLD TEXT')
      expect(readdirSync(dir).sort()).toEqual(['notes.md', 'project'])
    }
  })

  it('a conversation that is not there is not exported', async () => {
    expect(await invoke(IPC.LOGS2_EXPORT, { conversationId: 9, format: 'markdown' })).toEqual({ missing: true })
    expect(ui.dialog.showSaveDialog).not.toHaveBeenCalled()
  })

  it('takes the id, the format and the names of the harnesses, and nothing that is a path', async () => {
    await expect(invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'pdf' })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'markdown', path: join(dir, 'x.md') })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'markdown', folder: dir })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_EXPORT, { all: true, format: 'json' })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_EXPORT, { all: true, conversationId: 1, format: 'markdown' })).rejects.toThrow()
    // LOGS40 PR 4: Export first names one of the three ages of Keep for, and only on Export all
    await expect(invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown', olderThanDays: 45 })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown', olderThanDays: '90' })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown', olderThanDays: 0 })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'markdown', olderThanDays: 90 })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_EXPORT, { conversationId: 1, format: 'text', names: { claude: 'x'.repeat(200) } })).rejects.toThrow()
    expect(ui.dialog.showSaveDialog).not.toHaveBeenCalled()
  })
})

describe('on macOS an export to the file the user picked makes nothing beside it', () => {
  const real = process.platform
  const on = (platform: string) => Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  const OLD = 'OLD TEXT, longer than one export of two short messages is, so a cut would show. '.repeat(40)
  const file = () => join(dir, 'notes.md')
  const parts = () => join(own.dir, 'sessions', 'export-parts')
  const left = () => (existsSync(parts()) ? readdirSync(parts()).sort() : [])
  const ask = (conversationId = 1) => invoke(IPC.LOGS2_EXPORT, { conversationId, format: 'markdown' })
  const full = () => Object.assign(new Error('full'), { code: 'ENOSPC' })
  /** The picked file's writes fail from its `from`th on, after half of the bytes went in, each time it is opened to be written that `which` names (1: the export, 2: the old content put back). */
  const failing = (from: number, which: (open: number) => boolean) => {
    let opens = 0
    return handles((fh, path, flags) => {
      if (path !== file() || flags === 'r') return
      const open = ++opens
      const write = fh.write.bind(fh) as (b: Buffer, o: number, n: number, p: number | null) => Promise<unknown>
      let n = 0
      ;(fh as unknown as Record<string, unknown>).write = async (b: Buffer, o: number, len: number, p: number | null) => {
        if (!which(open) || ++n < from) return write(b, o, len, p)
        await write(b, o, Math.ceil(len / 2), p)
        throw full()
      }
    })
  }
  beforeEach(() => {
    fake.places.set(1, place())
    fake.rows.set(1, rowsOf(6))
    ui.dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: file() })
    on('darwin')
  })
  afterEach(() => on(real))

  // Mutation to prove this can fail: make the new file beside the picked one, or rename it into place.
  it.each([['that is not there', false], ['that is there', true]])('a file %s: only that file is opened in the folder, at every moment, and no name is changed', async (_name, there) => {
    if (there) writeFileSync(file(), OLD)
    const opened: string[] = []
    const seen = new Set<string>()
    const look = () => { for (const n of readdirSync(dir)) seen.add(n) }
    const h = handles((_fh, path) => { opened.push(path); look() })
    const rename = vi.spyOn(fsPromises, 'rename')
    fake.onRead = look
    let renamed = 0
    try { expect(await ask()).toEqual({ written: 1 }) } finally { h.off(); renamed = rename.mock.calls.length; rename.mockRestore() }
    expect(renamed).toBe(0)
    expect(opened.filter((p) => dirname(p) === dir).every((p) => p === file())).toBe(true)
    expect(opened.filter((p) => dirname(p) !== dir).every((p) => dirname(p) === parts())).toBe(true)
    expect([...seen].sort()).toEqual(['notes.md', 'project'])
    const text = readFileSync(file(), 'utf8')
    expect(text.startsWith('# Add a login form\n\n')).toBe(true)
    expect(text.trimEnd().endsWith('reply 5')).toBe(true)
    expect(left()).toEqual([])
  })

  // Mutation to prove this can fail: leave out a sync, or open the picked file before the old content is kept.
  it('the new file, then the old content, then the picked file: each synced and closed before the next is written', async () => {
    writeFileSync(file(), OLD)
    const did: string[] = []
    const h = handles((fh, path, flags) => {
      if (flags === 'r') return
      const name = path === file() ? 'picked' : path.slice(path.lastIndexOf('.') + 1)
      for (const what of ['write', 'sync', 'close'] as const) {
        const call = fh[what].bind(fh) as (...a: unknown[]) => unknown
        ;(fh as unknown as Record<string, unknown>)[what] = (...a: unknown[]) => { if (did[did.length - 1] !== `${name} ${what}`) did.push(`${name} ${what}`); return call(...a) }
      }
    })
    try { expect(await ask()).toEqual({ written: 1 }) } finally { h.off() }
    expect(did).toEqual(['part', 'old', 'picked'].flatMap((n) => [`${n} write`, `${n} sync`, `${n} close`]))
  })

  it('a file that is there stays the same file, with nothing of its old content after the export', async () => {
    writeFileSync(file(), OLD)
    const before = statSync(file(), { bigint: true }).ino
    expect(await ask()).toEqual({ written: 1 })
    expect(statSync(file(), { bigint: true }).ino).toBe(before)
    expect(readFileSync(file(), 'utf8')).not.toContain('OLD TEXT')
  })

  it('it is untouched until the export is whole: a read that fails, or no row, leaves it and the app\'s folder as they were', async () => {
    writeFileSync(file(), OLD)
    fake.rows.set(1, rowsOf(1300))
    let n = 0
    fake.onRead = () => { expect(readFileSync(file(), 'utf8')).toBe(OLD); if (++n === 2) throw new Error('worker gone') }
    await expect(ask()).rejects.toThrow('worker gone')
    fake.onRead = null
    fake.rows.set(1, [])
    await expect(ask()).rejects.toThrow('nothing to export')
    expect(readFileSync(file(), 'utf8')).toBe(OLD)
    expect(left()).toEqual([])
  })

  // Mutation to prove this can fail: do not put the old content back, or not cut what is left after it.
  it.each([['longer', OLD], ['shorter', 'OLD']])('writing over it fails half way: an old content %s than the export is put back, byte for byte', async (_name, old) => {
    writeFileSync(file(), old)
    const h = failing(1, (open) => open === 1)
    try { await expect(ask()).rejects.toThrow('full') } finally { h.off() }
    expect(readFileSync(file(), 'utf8')).toBe(old)
    expect(left()).toEqual([])
  })

  it('an old content that cannot be kept first: the file is not written to', async () => {
    writeFileSync(file(), OLD)
    let wroteTo = 0
    const h = handles((fh, path) => {
      if (path.endsWith('.old')) fh.sync = async () => { throw full() }
      if (path === file()) { const w = fh.write.bind(fh) as (...a: unknown[]) => unknown; (fh as unknown as Record<string, unknown>).write = (...a: unknown[]) => { wroteTo++; return w(...a) } }
    })
    try { await expect(ask()).rejects.toThrow('full') } finally { h.off() }
    expect(wroteTo).toBe(0)
    expect(readFileSync(file(), 'utf8')).toBe(OLD)
    expect(left()).toEqual([])
  })

  it('a new file whose writing fails is left empty, not with a half export in it', async () => {
    const h = failing(1, (open) => open === 1)
    try { await expect(ask()).rejects.toThrow('full') } finally { h.off() }
    expect(readFileSync(file(), 'utf8')).toBe('')
    expect(left()).toEqual([])
  })

  it('an old content that cannot be put back either is not deleted: it stays in the app\'s folder, over the next export too, and the log names it', async () => {
    writeFileSync(file(), OLD)
    const h = failing(1, () => true)
    try { await expect(ask()).rejects.toThrow('full') } finally { h.off() }
    const kept = left()
    expect(kept).toHaveLength(1)
    expect(readFileSync(join(parts(), kept[0]), 'utf8')).toBe(OLD)
    expect(own.log.join('\n')).toContain(kept[0])
    expect(own.log.join('\n')).not.toContain('notes.md')
    expect(await ask()).toEqual({ written: 1 })
    expect(left()).toEqual(kept)
  })

  // Mutation to prove this can fail: remove a left .old as a left .part is removed.
  it('of what a run that ended in the middle left in the app\'s folder, the unfinished export goes; the old content is kept, over the next exports too, and the log names it once', async () => {
    mkdirSync(parts(), { recursive: true })
    for (const n of ['.export-0011223344556677.part', '.export-0011223344556677.old', '.export-8899aabbccddeeff.kept', 'mine.md']) writeFileSync(join(parts(), n), n)
    for (let i = 0; i < 2; i++) {
      expect(await ask()).toEqual({ written: 1 })
      expect(left()).toEqual(['.export-0011223344556677.kept', '.export-8899aabbccddeeff.kept', 'mine.md'])
      expect(readFileSync(join(parts(), '.export-0011223344556677.kept'), 'utf8')).toBe('.export-0011223344556677.old')
      expect(own.log).toHaveLength(1)
      expect(own.log[0]).toContain('sessions/export-parts/.export-0011223344556677.kept')
    }
  })

  it('two exports that start at the same moment both find it: it is kept once and named once', async () => {
    mkdirSync(parts(), { recursive: true })
    writeFileSync(join(parts(), '.export-0011223344556677.old'), OLD)
    expect(await Promise.all([ask(), ask()])).toEqual([{ written: 1 }, { written: 1 }])
    expect(left()).toEqual(['.export-0011223344556677.kept'])
    expect(own.log).toHaveLength(1)
    expect(own.log[0]).toContain('.export-0011223344556677.kept')
  })

  // Mutation to prove this can fail: let the log say the name it wanted.
  it('an old content that cannot get its kept name stays under the one it has, and the log says that one', async () => {
    mkdirSync(parts(), { recursive: true })
    writeFileSync(join(parts(), '.export-0011223344556677.old'), OLD)
    const rename = vi.spyOn(fsPromises, 'rename').mockRejectedValue(Object.assign(new Error('busy'), { code: 'EBUSY' }))
    try { expect(await ask()).toEqual({ written: 1 }) } finally { rename.mockRestore() }
    expect(left()).toEqual(['.export-0011223344556677.old'])
    expect(readFileSync(join(parts(), '.export-0011223344556677.old'), 'utf8')).toBe(OLD)
    expect(own.log).toHaveLength(1)
    expect(own.log[0]).toContain('sessions/export-parts/.export-0011223344556677.old')
    expect(await ask()).toEqual({ written: 1 })
    expect(left()).toEqual(['.export-0011223344556677.kept'])
  })

  it('four at once to one file: it holds one whole export, and none takes another\'s files away', async () => {
    writeFileSync(file(), OLD)
    for (const id of [1, 2, 3, 4]) { fake.places.set(id, place({ conversationId: id, title: `Number ${id}` })); fake.rows.set(id, rowsOf(400, () => ({ content: String(id).repeat(300) }))) }
    expect(await Promise.all([1, 2, 3, 4].map((id) => ask(id)))).toEqual(Array(4).fill({ written: 1 }))
    const text = readFileSync(file(), 'utf8')
    const id = /^# Number (\d)/.exec(text)![1]
    expect(text.split(id.repeat(300)).length - 1).toBe(400)
    expect([1, 2, 3, 4].filter((n) => text.includes(String(n).repeat(300)))).toEqual([Number(id)])
    expect(left()).toEqual([])
  })

  it.skipIf(real === 'win32')('the app\'s folder and its files are for this user only, and the file picked keeps its mode', async () => {
    writeFileSync(file(), OLD)
    chmodSync(file(), 0o640)
    const modes: number[] = []
    const h = handles((_fh, path) => { if (dirname(path) === parts()) modes.push(statSync(path).mode & 0o777) })
    try { expect(await ask()).toEqual({ written: 1 }) } finally { h.off() }
    expect(statSync(parts()).mode & 0o777).toBe(0o700)
    expect(modes.every((m) => m === 0o600)).toBe(true)
    expect(statSync(file()).mode & 0o777).toBe(0o640)
  })

  it('control: an export to a folder the user picked, and one on another system, write beside the file and rename, and nothing in the app\'s folder', async () => {
    const opened: string[] = []
    const rename = vi.spyOn(fsPromises, 'rename')
    const h = handles((_fh, path) => { opened.push(path) })
    let renamed = 0
    try {
      fake.list = [{ conversationId: 1, title: 'Add a login form', firstTs: at(14, 9, 0) }]
      ui.dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [project] })
      expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ written: 1 })
      for (const platform of ['win32', 'linux']) { on(platform); expect(await ask()).toEqual({ written: 1 }) }
    } finally { h.off(); renamed = rename.mock.calls.length; rename.mockRestore() }
    expect(renamed).toBe(3)
    expect(opened.some((p) => p.startsWith(own.dir))).toBe(false)
    expect(existsSync(parts())).toBe(false)
  })
})

describe('Export first (Export all of the conversations a Keep for would delete)', () => {
  let target: string
  beforeEach(() => {
    target = join(dir, 'exports-first')
    mkdirSync(target)
    fake.list = [{ conversationId: 1, title: 'Old one', firstTs: at(14, 9, 0) }]
    fake.places.set(1, place({ conversationId: 1, title: 'Old one' }))
    fake.rows.set(1, rowsOf(4))
    ui.dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [target] })
  })

  it('asks the worker for the list older than the age, and only that', async () => {
    fake.calls.length = 0
    expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown', olderThanDays: 90 })).toEqual({ written: 1 })
    expect(fake.calls.find((c) => c.kind === 'export-list')).toEqual({ kind: 'export-list', args: { olderThanDays: 90 } })
  })

  it('control: Export all with no age asks for the whole list, as before', async () => {
    fake.calls.length = 0
    await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })
    expect(fake.calls.find((c) => c.kind === 'export-list')).toEqual({ kind: 'export-list', args: {} })
  })
})

describe('Export all', () => {
  const TITLES = ['Plain title', '../../escape', '..\\..\\escape', 'con', ':', 'a'.repeat(200), 'Same', 'Same']
  let target: string
  /** The folder this export made inside the one the dialog picked (named of the day it was made). */
  const made = (): string[] => readdirSync(target)
  const inside = (): string => join(target, made()[0])

  beforeEach(() => {
    target = join(dir, 'exports')
    mkdirSync(target)
    fake.list = TITLES.map((title, i) => ({ conversationId: i + 1, title, firstTs: at(14, 9, 0) }))
    TITLES.forEach((title, i) => {
      fake.places.set(i + 1, place({ conversationId: i + 1, title }))
      fake.rows.set(i + 1, rowsOf(4))
    })
    ui.dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [target] })
  })

  it('writes one Markdown file a conversation into a new folder of its own inside the folder the dialog picked, and nothing outside it', async () => {
    const before = readdirSync(dir).sort()
    expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ written: TITLES.length })
    expect(readdirSync(dir).sort()).toEqual(before)
    // the picked folder holds that one folder, named of the day the export was made, and the files are in it
    expect(made()).toHaveLength(1)
    expect(made()[0]).toMatch(/^Transcripts \d{4}-\d{2}-\d{2}$/)
    const files = readdirSync(inside())
    expect(files).toHaveLength(TITLES.length)
    for (const f of files) {
      expect(f.endsWith('.md')).toBe(true)
      expect(f.startsWith('2026-12-14 ')).toBe(true)
      expect(readFileSync(join(inside(), f), 'utf8').startsWith('# ')).toBe(true)
    }
    expect(dirname(join(inside(), files[0]))).toBe(inside())
  })

  it('a second export into the same folder gets a folder of its own: nothing is doubled with a number, nothing written over', async () => {
    await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })
    const first = made()[0]
    writeFileSync(join(target, first, '2026-12-14 Plain title.md'), 'mine')
    expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ written: TITLES.length })
    expect(made()).toHaveLength(2)
    const second = made().find((f) => f !== first)!
    expect(second).toMatch(/^Transcripts \d{4}-\d{2}-\d{2} \(2\)$/)
    // the same names as the first: none of them is numbered again for the files that are already in the picked folder
    expect(readdirSync(join(target, second)).sort()).toEqual(readdirSync(join(target, first)).sort())
    expect(readFileSync(join(target, first, '2026-12-14 Plain title.md'), 'utf8')).toBe('mine')
  })

  it('the name is the day and the title cleaned; a name that is taken gets a number', async () => {
    await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })
    const files = readdirSync(inside())
    expect(files).toContain('2026-12-14 Plain title.md')
    expect(files).toContain('2026-12-14 con.md')
    expect(files).toContain('2026-12-14 Conversation.md')
    expect(files).toContain('2026-12-14 Same.md')
    expect(files).toContain('2026-12-14 Same (2).md')
    expect(files.every((f) => f.length <= 80 + ' (2).md'.length)).toBe(true)
  })

  it('a file that appears between the check for its name and its write is not written over: the next number is taken, by construction', async () => {
    const real = fsPromises.open
    const escaped = `${exportFileName(at(14, 9, 0), '../../escape')}.md`
    let planted = false
    const spy = vi.spyOn(fsPromises, 'open').mockImplementation(((path: any, flags?: any, mode?: any) => {
      if (!planted && String(path).endsWith(escaped)) { planted = true; writeFileSync(path, 'mine') }
      return real.call(fsPromises, path, flags, mode)
    }) as any)
    try {
      expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ written: TITLES.length })
    } finally {
      spy.mockRestore()
    }
    expect(planted).toBe(true)
    expect(readFileSync(join(inside(), escaped), 'utf8')).toBe('mine')
    expect(readdirSync(inside())).toContain(escaped.replace(/\.md$/, ' (2).md'))
  })

  it('a conversation that cannot be written is skipped and counted: the rest are written, and no half file is left', async () => {
    fake.onRead = (a) => { if (a.conversationId === 3) throw new Error('worker gone') }
    expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ written: TITLES.length - 1, failed: 1 })
    expect(readdirSync(inside())).toHaveLength(TITLES.length - 1)
    expect(readdirSync(inside()).every((f) => readFileSync(join(inside(), f), 'utf8').startsWith('# '))).toBe(true)
  })

  it('one that went after the list was read has no rows: it is counted as failed and leaves no file', async () => {
    fake.rows.set(3, [])
    fake.rows.delete(5)
    expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ written: TITLES.length - 2, failed: 2 })
    expect(readdirSync(inside())).toHaveLength(TITLES.length - 2)
  })

  it('no name is given to a file before it is whole, and one that cannot get its name leaves nothing', async () => {
    const names: string[][] = []
    fake.onRead = () => { names.push(readdirSync(inside()).filter((f) => f.endsWith('.md'))) }
    const real = fsPromises.rename
    const spy = vi.spyOn(fsPromises, 'rename').mockImplementation(async (a, b) => { if (String(b).endsWith('con.md')) throw Object.assign(new Error('no'), { code: 'EXDEV' }); return real.call(fsPromises, a, b) })
    try {
      expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ written: TITLES.length - 1, failed: 1 })
    } finally { spy.mockRestore() }
    expect(names[0], 'while the first is written').toEqual([])
    expect(names.map((l) => l.length)).toEqual([0, 1, 2, 3, 3, 4, 5, 6])
    expect(readdirSync(inside())).toHaveLength(TITLES.length - 1)
    expect(readdirSync(inside()).every((f) => f.endsWith('.md') && readFileSync(join(inside(), f), 'utf8').startsWith('# '))).toBe(true)
  })

  it('one Export all at a time: a second while one runs is told so and starts nothing; the next after it is let in', async () => {
    const one = invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })
    const two = await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })
    expect(two).toEqual({ busy: true })
    expect(await one).toEqual({ written: TITLES.length })
    expect(ui.dialog.showOpenDialog).toHaveBeenCalledTimes(1)
    expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ written: TITLES.length })
  })

  it('the flag is let go by a cancel and by a failure too', async () => {
    ui.dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
    expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ cancelled: true })
    ui.dialog.showOpenDialog.mockRejectedValueOnce(new Error('no dialog'))
    await expect(invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).rejects.toThrow()
    expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ written: TITLES.length })
  })

  it('a folder that is cancelled writes nothing and reads nothing', async () => {
    ui.dialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
    expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ cancelled: true })
    expect(readdirSync(target)).toEqual([])
    expect(reads()).toEqual([])
  })

  it('asks for a folder to be picked, and only that', async () => {
    await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })
    const [, opts] = ui.dialog.showOpenDialog.mock.calls[0]
    expect(opts.properties).toContain('openDirectory')
    expect(opts.properties).not.toContain('openFile')
  })

  it('no conversation to export is no dialog', async () => {
    fake.list = []
    expect(await invoke(IPC.LOGS2_EXPORT, { all: true, format: 'markdown' })).toEqual({ written: 0 })
    expect(ui.dialog.showOpenDialog).not.toHaveBeenCalled()
  })
})

describe('Rename', () => {
  it('sends the name for the worker to keep, and answers the title the conversation has now', async () => {
    expect(await invoke(IPC.LOGS2_RENAME_CONVERSATION, { conversationId: 3, name: ' My own name ' })).toEqual({ title: 'My own name' })
    expect(fake.calls).toContainEqual({ kind: 'rename-conversation', args: { conversationId: 3, name: ' My own name ' } })
  })

  it('an empty name is sent as it is (it clears the name); one over 200 is refused', async () => {
    expect(await invoke(IPC.LOGS2_RENAME_CONVERSATION, { conversationId: 3, name: '' })).toEqual({ title: 'First words' })
    expect(fake.calls).toContainEqual({ kind: 'rename-conversation', args: { conversationId: 3, name: '' } })
    await expect(invoke(IPC.LOGS2_RENAME_CONVERSATION, { conversationId: 3, name: 'x'.repeat(201) })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_RENAME_CONVERSATION, { conversationId: 3, name: 'x', extra: 1 })).rejects.toThrow()
  })
})

describe('Open project folder', () => {
  it('opens the folder the index holds, when it is still a folder', async () => {
    fake.places.set(1, place())
    expect(await invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 1 })).toEqual({ opened: true })
    expect(ui.shell.openPath).toHaveBeenCalledTimes(1)
    expect(ui.shell.openPath).toHaveBeenCalledWith(project)
  })

  describe('on macOS, where a folder can be a bundle', () => {
    const real = process.platform
    const on = (platform: string) => Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    afterEach(() => on(real))
    /** The whole path as macOS writes one, so the check for a path of this computer holds on a Windows test run too. */
    const posix = (p: string) => (real === 'win32' ? p.slice(2).replace(/\\/g, '/') : p)
    const open = async (cwd: string, platform = 'darwin') => {
      ui.shell.openPath.mockClear(); ui.shell.showItemInFolder.mockClear()
      fake.places.set(1, place({ projectCwd: posix(cwd) }))
      const was = process.cwd()
      process.chdir(dir) // (on Windows a path with no drive is the current drive's)
      on(platform)
      try { return await invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 1 }) } finally { on(real); process.chdir(was) }
    }

    it('one whose name has an extension, in any case, or that holds what a bundle holds, is shown in Finder and never opened', async () => {
      for (const name of ['Thing.app', 'Thing.APP', 'a b.workflow', 'x.prefPane']) mkdirSync(join(dir, name), { recursive: true })
      mkdirSync(join(dir, 'plain-name', 'Contents'), { recursive: true })
      writeFileSync(join(dir, 'plain-name', 'Contents', 'Info.plist'), '')
      mkdirSync(join(dir, 'old-one', 'Contents'), { recursive: true })
      writeFileSync(join(dir, 'old-one', 'Contents', 'PkgInfo'), 'APPL')
      for (const name of ['Thing.app', 'Thing.APP', 'a b.workflow', 'x.prefPane', 'plain-name', 'old-one', 'Thing.app/', 'Thing.app/.', 'project/../Thing.app']) {
        expect(await open(`${dir}/${name}`), name).toEqual({ opened: true })
        expect(ui.shell.openPath, name).not.toHaveBeenCalled()
        expect(ui.shell.showItemInFolder, name).toHaveBeenCalledTimes(1)
      }
    })

    // (With a REAL link: logs2-actions-links.test.ts, which runs in CI only.)
    it('one whose real name has an extension is shown too, whatever name it is reached by', async () => {
      mkdirSync(join(dir, 'innocent'))
      const spy = vi.spyOn(fsPromises, 'realpath').mockResolvedValue(join(dir, 'Thing.app'))
      try { expect(await open(join(dir, 'innocent'))).toEqual({ opened: true }) } finally { spy.mockRestore() }
      expect(ui.shell.openPath).not.toHaveBeenCalled()
      expect(ui.shell.showItemInFolder).toHaveBeenCalledTimes(1)
    })

    it('control: any other folder opens as before, one in a bundle and a dot folder among them; and other systems have no bundles', async () => {
      mkdirSync(join(dir, 'Thing.app', 'src'), { recursive: true })
      mkdirSync(join(dir, '.config'))
      for (const name of ['project', join('Thing.app', 'src'), '.config']) {
        expect(await open(join(dir, name)), name).toEqual({ opened: true })
        expect(ui.shell.openPath, name).toHaveBeenCalledTimes(1)
        expect(ui.shell.showItemInFolder, name).not.toHaveBeenCalled()
      }
      if (real !== 'darwin') {
        fake.places.set(1, place({ projectCwd: join(dir, 'Thing.app') }))
        ui.shell.openPath.mockClear()
        expect(await invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 1 })).toEqual({ opened: true })
        expect(ui.shell.openPath).toHaveBeenCalledTimes(1)
      }
    })
  })

  it('a folder that is gone, or is a file, is missing: nothing is opened', async () => {
    fake.places.set(1, place({ projectCwd: join(dir, 'gone') }))
    expect(await invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 1 })).toEqual({ missing: true })
    writeFileSync(join(dir, 'a-file'), '')
    fake.places.set(2, place({ conversationId: 2, projectCwd: join(dir, 'a-file') }))
    expect(await invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 2 })).toEqual({ missing: true })
    fake.places.set(3, place({ conversationId: 3, projectCwd: null }))
    expect(await invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 3 })).toEqual({ missing: true })
    expect(ui.shell.openPath).not.toHaveBeenCalled()
  })

  it('a conversation of another machine is never opened here, even where a folder of that name is on this one', async () => {
    fake.places.set(1, place({ machineId: 'machine-1' }))
    // told apart from a folder that is gone: the folder is not gone, it is not on this computer
    expect(await invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 1 })).toEqual({ otherMachine: true })
    expect(ui.shell.openPath).not.toHaveBeenCalled()
  })

  it('a path that is not a whole path on this computer, or is one on the network, is not opened', async () => {
    for (const cwd of ['project', '.', '..', '\\\\server\\share\\x', '//server/share/x']) {
      fake.places.set(1, place({ projectCwd: cwd }))
      expect(await invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 1 }), cwd).toEqual({ missing: true })
    }
    expect(ui.shell.openPath).not.toHaveBeenCalled()
  })

  it('the shell failing to open it is not an open', async () => {
    fake.places.set(1, place())
    ui.shell.openPath.mockResolvedValue('could not open')
    expect(await invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 1 })).toEqual({ missing: true })
  })

  it('takes the id and nothing else: a folder from the page is never read', async () => {
    fake.places.set(1, place())
    await expect(invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 1, path: dir })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { conversationId: 1, cwd: dir })).rejects.toThrow()
    await expect(invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, { path: dir })).rejects.toThrow()
    expect(ui.shell.openPath).not.toHaveBeenCalled()
  })
})
