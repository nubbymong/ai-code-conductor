// An assistant's program where its own installer puts it (src/main/assistant-install-folder.ts): the folder a package
// declares, asked after the login shell, never before it, and what a session and Codex's lookup then run.
//
// Stand-ins only: the disk answers from the case and no shell starts. assistant-found-in-its-folder.test.ts runs the
// same lookups against a real login shell and a real link, on macOS and Linux.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { promises as fsPromises } from 'node:fs'

const h = vi.hoisted(() => ({
  platform: 'linux' as NodeJS.Platform,
  shell: { file: null as string | null, answered: true },
}))
vi.mock('os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('os')>()),
  platform: () => h.platform,
}))
vi.mock('../../../src/main/login-shell', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/login-shell')>()),
  findProgramForLoginShell: async () => h.shell,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }))

const {
  findInInstallFolder, declareInstallFolder, installFolderOf, keepInstallFolderAnswer, programToRun, _resetInstallFoldersForTest,
} = await import('../../../src/main/assistant-install-folder')
const { resolveClaudeBinary } = await import('../../../src/main/providers/claude/spawn')
const { resolveCodexBinary, resolveCodexBinaryAsync } = await import('../../../src/main/providers/codex/spawn')

const HOME = '/ccc-none/home'
const WHERE = { program: 'tool', folders: { darwin: ['.local', 'bin'], linux: ['.local', 'bin'] } }
const FILE = `${HOME}/.local/bin/tool`

/** A disk that holds `files` (path to owner), each a plain file the user may run unless listed otherwise. */
function disk(files: Record<string, { owner?: number; plain?: boolean; runnable?: boolean }>, uid: number | null = 1000) {
  const asked: string[] = []
  return {
    asked,
    ports: {
      stat: async (file: string) => {
        asked.push(file)
        const entry = files[file]
        if (!entry) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
        return { isFile: () => entry.plain !== false, uid: entry.owner ?? 1000 }
      },
      access: async (file: string) => { if (files[file]?.runnable === false) throw Object.assign(new Error('EACCES'), { code: 'EACCES' }) },
      uid: () => uid ?? undefined,
    },
  }
}

beforeEach(() => {
  h.platform = 'linux'
  h.shell = { file: null, answered: true }
  _resetInstallFoldersForTest()
})
afterEach(() => { vi.restoreAllMocks() })

describe('the installer\'s own folder below the home', () => {
  it.each(['darwin', 'linux'] as const)('%s: a plain file of the user\'s that can be run is found, by its full path', async (platform) => {
    expect(await findInInstallFolder(WHERE, platform, { HOME }, disk({ [FILE]: {} }).ports)).toBe(FILE)
  })

  it('win32: nothing is looked at; Windows finds programs by PATH', async () => {
    const d = disk({ [FILE]: {} })
    expect(await findInInstallFolder(WHERE, 'win32', { HOME }, d.ports)).toBeNull()
    expect(d.asked).toEqual([])
  })

  it('no folder declared for this system, or none at all: nothing is looked at', async () => {
    const d = disk({ [FILE]: {} })
    expect(await findInInstallFolder({ program: 'tool', folders: { darwin: ['bin'] } }, 'linux', { HOME }, d.ports)).toBeNull()
    expect(await findInInstallFolder(undefined, 'linux', { HOME }, d.ports)).toBeNull()
    expect(d.asked).toEqual([])
  })

  it('not found: nothing there, not a plain file, not one this user may run, or another person\'s', async () => {
    for (const files of [{}, { [FILE]: { plain: false } }, { [FILE]: { runnable: false } }, { [FILE]: { owner: 1001 } }]) {
      expect(await findInInstallFolder(WHERE, 'linux', { HOME }, disk(files).ports), JSON.stringify(files)).toBeNull()
    }
  })

  it('a file of root\'s is taken, and where the system keeps no user no owner is asked', async () => {
    expect(await findInInstallFolder(WHERE, 'linux', { HOME }, disk({ [FILE]: { owner: 0 } }).ports)).toBe(FILE)
    expect(await findInInstallFolder(WHERE, 'linux', { HOME }, disk({ [FILE]: { owner: 1001 } }, null).ports)).toBe(FILE)
  })

  it('a home that is not a full path, and a part that is not a plain name, look at nothing', async () => {
    const d = disk({ [FILE]: {} })
    expect(await findInInstallFolder(WHERE, 'linux', { HOME: 'home' }, d.ports)).toBeNull()
    for (const where of [{ program: '../tool', folders: { linux: ['.local', 'bin'] } }, { program: 'tool', folders: { linux: ['..'] } }, { program: 'tool', folders: { linux: ['a/b'] } }]) {
      expect(await findInInstallFolder(where, 'linux', { HOME }, d.ports), JSON.stringify(where)).toBeNull()
    }
    expect(d.asked).toEqual([])
  })

  it('a package\'s folder is kept by its program\'s name, and the program to run is the file last found there', () => {
    expect(installFolderOf('tool')).toBeUndefined()
    declareInstallFolder(WHERE)
    expect(installFolderOf('tool')).toEqual(WHERE)
    expect(programToRun('tool')).toBe('tool')
    keepInstallFolderAnswer('tool', FILE)
    expect(programToRun('tool')).toBe(FILE)
    keepInstallFolderAnswer('tool', null)
    expect(programToRun('tool')).toBe('tool')
  })
})

describe('a session off Windows', () => {
  it('runs the full path the installer\'s folder gave, and the bare name when it gave none', () => {
    const env = { HOME, SHELL: '/bin/bash', PATH: '/usr/bin' }
    expect(resolveClaudeBinary(undefined, env).cmd).toBe('claude')
    keepInstallFolderAnswer('claude', `${HOME}/.local/bin/claude`)
    expect(resolveClaudeBinary(undefined, env).cmd).toBe(`${HOME}/.local/bin/claude`)
  })
})

describe('Codex\'s lookup off Windows', () => {
  const IN_FOLDER = `${HOME}/.local/bin/codex`
  const env = { HOME, SHELL: '/bin/bash', PATH: '/usr/bin' }
  /** The disk holds Codex in its installer's folder, and nothing else is read. */
  const holdsCodex = (): void => {
    vi.spyOn(fsPromises, 'stat').mockImplementation((async (p: unknown) => {
      if (p === IN_FOLDER) return { isFile: () => true, uid: 0 }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    }) as never)
    vi.spyOn(fsPromises, 'access').mockImplementation(async () => {})
  }

  it.each(['darwin', 'linux'] as const)('%s: the login shell names none: the installer\'s folder is asked, and the answer is kept for a session', async (platform) => {
    holdsCodex()
    expect(await resolveCodexBinaryAsync({ platform, env })).toEqual({ cmd: IN_FOLDER, args: [] })
    expect(resolveCodexBinary({ platform, env })).toEqual({ cmd: IN_FOLDER, args: [] })
  })

  it('the login shell names one: it wins, and the folder is not read', async () => {
    holdsCodex()
    h.shell = { file: '/usr/local/bin/codex', answered: true }
    expect(await resolveCodexBinaryAsync({ platform: 'linux', env })).toEqual({ cmd: '/usr/local/bin/codex', args: [] })
    expect(fsPromises.stat).not.toHaveBeenCalled()
  })

  it('the login shell gave no answer: it may name another, so the folder is not asked', async () => {
    holdsCodex()
    h.shell = { file: null, answered: false }
    expect(await resolveCodexBinaryAsync({ platform: 'linux', env })).toBeNull()
    expect(fsPromises.stat).not.toHaveBeenCalled()
  })
})
