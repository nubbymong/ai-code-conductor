/**
 * The saveTo wiring in main (2.1.3-beta.32, plan v3.3 D19, D20, section 3.2
 * L2.3; planning #554): where `vision_screenshot`'s `saveTo` gets its facts
 * about the bound session (conductor-mcp-server realSaveToSession). The rule
 * itself is picture-save.test.ts and takes these facts as given; this file
 * pins the facts: a tab that runs through SSH or through a remote helper is
 * "remote" and refused (D19), a session that is not running is "gone", the
 * session's own folders come from the canvas's roots, every OTHER live
 * session's folders (and not this session's own) feed the other-session rule,
 * and the temp folder is the real path of the system's.
 *
 * What the paste module and the canvas answer is faked (this file does not
 * start a session); the real rule and the real disk (a temp folder of this
 * file's own) run behind the tool's default dependencies.
 *
 * Mutants this must catch (each red here, see the lane's journal): every
 * session that is running mapped to "local" (a remote tab writes on this
 * computer); a session that is not running or whose reading throws mapped to
 * anything but "gone"; the session's own folders left out; other sessions'
 * folders left out (a tab saves into another tab's project); the session's
 * own id left in the others; the temp folder left out.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  where: {} as Record<string, 'local' | 'ssh' | 'helper' | undefined>,
  whereThrows: false,
  sessions: [] as string[],
  roots: {} as Record<string, { project: string | null; worktree: string | null; worktreePending: boolean }>,
  resources: '',
}))
vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => '.', getPath: () => h.resources, getVersion: () => '0.0.0', on: () => {} },
  BrowserWindow: class { static getAllWindows() { return [] } },
  nativeImage: { createFromBuffer: (buf: Buffer) => ({ toPNG: () => Buffer.concat([Buffer.from('png:'), buf]) }) },
  ipcMain: { handle: () => {}, on: () => {}, removeHandler: () => {} },
  WebContentsView: class {},
  net: {},
  session: {},
  dialog: {},
}))
vi.mock('../../../src/main/data-paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/data-paths')>()),
  getResourcesDirectory: () => h.resources,
}))
vi.mock('../../../src/main/ipc/setup-handlers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ipc/setup-handlers')>()),
  getResourcesDirectory: () => h.resources,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }))
// The paste module's own reading of where a session's CLI runs.
vi.mock('../../../src/main/ipc/paste-handlers', () => ({
  sessionWhere: (id: string) => {
    if (h.whereThrows) throw new Error('the PTY manager is not loaded')
    return h.where[id] ?? null
  },
}))
vi.mock('../../../src/main/session-registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-registry')>()),
  allSessionMeta: () => h.sessions.map((id) => ({ id })),
}))
vi.mock('../../../src/main/canvas/canvas-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/canvas/canvas-store')>()),
  canvasRootsForSession: (id: string) => h.roots[id] ?? { project: null, worktree: null, worktreePending: false },
}))

const { realSaveToSession, visionScreenshotResult } = await import('../../../src/main/conductor-mcp-server')
const { SAVE_TO_LINES } = await import('../../../src/main/picture-save')

const TEST_PREFIX = 'b32-vision-save-session-'
const ROOT = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), TEST_PREFIX)))
h.resources = path.join(ROOT, 'resources')
fs.mkdirSync(h.resources, { recursive: true })
afterAll(() => {
  // TEST CLEANUP GUARD: only the folder this file made, by its own prefix, directly in the temp folder.
  if (path.basename(ROOT).startsWith(TEST_PREFIX) && path.dirname(ROOT) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(ROOT, { recursive: true, force: true })
})

const dir = (...parts: string[]) => { const d = path.join(ROOT, ...parts); fs.mkdirSync(d, { recursive: true }); return d }
const MINE = dir('mine')
const MINE_WORKTREE = dir('mine-worktree')
const THEIRS = dir('theirs')
const THEIRS_WORKTREE = dir('theirs-worktree')
const LOOSE = dir('loose')
const roots = (project: string | null, worktree: string | null = null) => ({ project, worktree, worktreePending: false })

beforeEach(() => {
  h.where = { 'tab-me': 'local', 'tab-them': 'local' }
  h.whereThrows = false
  h.sessions = ['tab-me', 'tab-them']
  h.roots = { 'tab-me': roots(MINE, MINE_WORKTREE), 'tab-them': roots(THEIRS, THEIRS_WORKTREE) }
  for (const d of [MINE, MINE_WORKTREE, THEIRS, THEIRS_WORKTREE, LOOSE]) for (const f of fs.readdirSync(d)) fs.rmSync(path.join(d, f), { force: true })
})

describe('where the bound session runs: only a session on this computer may save (D19)', () => {
  it.each([
    ['local', 'local'],
    ['ssh', 'remote'],
    ['helper', 'remote'],
    [undefined, 'gone'],
  ] as const)('the paste module says %s: saveTo sees %s', async (reading, where) => {
    h.where['tab-me'] = reading
    expect((await realSaveToSession('tab-me')).where).toBe(where)
  })

  it('the paste module cannot be read: gone, never local', async () => {
    h.whereThrows = true
    expect((await realSaveToSession('tab-me')).where).toBe('gone')
  })

  it('no session on the connection: gone, with no folders', async () => {
    expect(await realSaveToSession(null)).toEqual({ sessionId: null, where: 'gone', ownFolders: [], otherFolders: [], tempFolder: null })
  })
})

describe('the folders it hands the rule', () => {
  it('its own: the project folder and the worktree; a missing one is left out', async () => {
    expect((await realSaveToSession('tab-me')).ownFolders).toEqual([MINE, MINE_WORKTREE])
    h.roots['tab-me'] = roots(MINE, null)
    expect((await realSaveToSession('tab-me')).ownFolders).toEqual([MINE])
    h.roots['tab-me'] = roots(null, null)
    expect((await realSaveToSession('tab-me')).ownFolders).toEqual([])
  })

  it('every other live session\'s, and never its own', async () => {
    h.sessions = ['tab-me', 'tab-them', 'tab-third']
    h.roots['tab-third'] = roots(dir('third'), null)
    const s = await realSaveToSession('tab-me')
    expect(s.otherFolders).toEqual([THEIRS, THEIRS_WORKTREE, path.join(ROOT, 'third')])
    expect(s.otherFolders).not.toContain(MINE)
    expect(s.otherFolders).not.toContain(MINE_WORKTREE)
  })

  it('the temp folder: the real path of the system\'s', async () => {
    expect((await realSaveToSession('tab-me')).tempFolder).toBe(fs.realpathSync.native(os.tmpdir()))
  })
})

describe('through the tool, on the real disk behind its default dependencies', () => {
  const jpeg = Buffer.from('jpeg-bytes')
  const shot = { ok: true, image: { base64: jpeg.toString('base64'), mimeType: 'image/jpeg' as const } }
  const answer = async (saveTo: string, session: string | null = 'tab-me') => {
    const r = await visionScreenshotResult(shot, saveTo, session)
    return JSON.parse((r.content[1] as { text: string }).text) as { saved: string | false; why?: string }
  }

  it('a tab that runs through SSH, or through a remote helper: the picture comes back, nothing is written, the reason says so', async () => {
    for (const reading of ['ssh', 'helper'] as const) {
      h.where['tab-me'] = reading
      const file = path.join(MINE, `${reading}.png`)
      expect(await answer(file)).toEqual({ saved: false, why: SAVE_TO_LINES.remote })
      expect(fs.existsSync(file)).toBe(false)
    }
  })

  it('a session that is not running: not saved, and no file', async () => {
    h.where['tab-me'] = undefined
    expect(await answer(path.join(MINE, 'gone.png'))).toEqual({ saved: false, why: SAVE_TO_LINES['no-session'] })
    expect(fs.existsSync(path.join(MINE, 'gone.png'))).toBe(false)
  })

  it('a session on this computer: its project, its worktree and the temp folder are written', async () => {
    for (const where of [MINE, MINE_WORKTREE, LOOSE]) {
      const file = path.join(where, 'page.png')
      expect(await answer(file)).toEqual({ saved: file })
      expect(fs.readFileSync(file, 'utf8')).toBe('png:jpeg-bytes')
    }
  })

  it('another live session\'s folder, though it lies in the temp folder too: refused as theirs, and no file', async () => {
    for (const where of [THEIRS, THEIRS_WORKTREE]) {
      const file = path.join(where, 'page.jpg')
      expect(await answer(file)).toEqual({ saved: false, why: SAVE_TO_LINES['other-session'] })
      expect(fs.existsSync(file)).toBe(false)
    }
  })

  it('that other session gone, its folder is only the temp folder\'s: written', async () => {
    h.sessions = ['tab-me']
    const file = path.join(THEIRS, 'page.jpg')
    expect(await answer(file)).toEqual({ saved: file })
  })
})
