// HOST QUARANTINE: makes real links (junctions on Windows) and second names of files, in folders of its own, and moves a data folder that holds them. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
// The move of the first run's data folder (src/main/first-run-folder.ts) over an account home with the links the app
// itself makes (account-profiles.ts setupProfileLinks). Each leads to a folder OUTSIDE the data folder, made here:
// after a move, after a failed move and after the old folder is gone, that folder holds the same entries, sizes,
// times and bytes, the new place has its links again, and nothing of the outside folder was copied.
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { moveFirstRunFolder, newFolderRefusal, type FirstRunMovePorts } from '../../../src/main/first-run-folder'
import { _setRootsForTest, mirrorsHomeEntry, setupProfileLinks, SHARED_DIR_NAMES } from '../../../src/main/account-profiles'
import { composeProviders } from '../../../src/main/providers/compose'
import { CODEX_THROWAWAY } from '../../../src/main/providers/codex/realm-paths'

const ID = 'profile-move-test01'
const made: string[] = []
beforeAll(() => composeProviders())
afterEach(() => { _setRootsForTest(null); for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const folderLink = (target: string, link: string): void => symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir')
const put = (file: string, text: string): void => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, text) }

/** Every entry below `dir`, links told as links and never gone into. */
function holdsOf(dir: string, rel = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const name of readdirSync(join(dir, rel))) {
    const at = join(rel, name)
    const st = lstatSync(join(dir, at))
    if (st.isSymbolicLink()) out[at] = `link to ${resolve(readlinkSync(join(dir, at)).replace(/^\\\\\?\\/, ''))}`
    else if (st.isDirectory()) Object.assign(out, { [at]: 'folder' }, holdsOf(dir, at))
    else out[at] = `${st.size} ${st.mtimeMs} ${readFileSync(join(dir, at), 'utf8')}`
  }
  return out
}

/** A person's home, a default data folder with an account home the app linked into it, and a place to move to. */
function world(extra: Partial<FirstRunMovePorts> = {}) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'ccc-move-links-')))
  made.push(root)
  const home = join(root, 'home')
  const shared = join(home, '.claude')
  put(join(shared, 'projects', 'p', 'talk.jsonl'), 'a conversation')
  put(join(shared, 'memory', 'MEMORY.md'), 'memory')
  put(join(home, '.ssh', 'key'), 'PRIVATE KEY')
  put(join(home, '.gitconfig'), 'their git settings')
  put(join(home, 'Documents', 'notes.txt'), 'their notes')
  const from = join(root, 'default')
  const to = join(root, 'chosen')
  const roots = (data: string): void => _setRootsForTest({ resourcesDir: join(data, 'resources'), sharedRoot: shared })
  roots(from)
  setupProfileLinks(ID)
  const account = join(from, 'resources', 'account-profiles', ID)
  put(join(account, '.claude', '.credentials.json'), 'the account sign-in')
  put(join(from, 'config', 'settings.json'), '{}')
  // The layout of before the account's own settings folder.
  folderLink(join(shared, 'memory'), join(account, 'memory'))
  const seen = { recorded: '', copied: [] as string[] }
  const ports: FirstRunMovePorts = {
    setupUnderWay: () => true,
    folderRefusal: () => null,
    makePrivate: async (dir) => { mkdirSync(dir, { recursive: true, mode: 0o700 }); return true },
    record: (dir) => { seen.recorded = dir; roots(dir); return true },
    isRecorded: (dir) => seen.recorded === dir,
    links: { realHome: home, sharedRoot: shared, sharedNames: SHARED_DIR_NAMES, mirrored: mirrorsHomeEntry },
    throwaway: [CODEX_THROWAWAY],
    relink: (name) => setupProfileLinks(name),
    copy: async (a, b) => { seen.copied.push(a); await fsp.copyFile(a, b) },
    ...extra,
  }
  return { root, home, shared, from, to, account, ports, seen, move: () => moveFirstRunFolder(from, to, ports) }
}

const linkTarget = (p: string): string => realpathSync.native(p)

describe('the app\'s own links', () => {
  it('are not copied, are taken away as links, and are made again in the new place; the person\'s folders are as they were', async () => {
    const w = world()
    expect(linkTarget(join(w.account, '.claude', 'projects'))).toBe(linkTarget(join(w.shared, 'projects')))
    const before = holdsOf(w.home)
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(holdsOf(w.home)).toEqual(before)
    expect(existsSync(w.from)).toBe(false)
    const moved = join(w.to, 'resources', 'account-profiles', ID)
    for (const [link, target] of [[join('.claude', 'projects'), join(w.shared, 'projects')], [join('.claude', 'memory'), join(w.shared, 'memory')], ['.ssh', join(w.home, '.ssh')]] as const) {
      expect(lstatSync(join(moved, link)).isSymbolicLink(), link).toBe(true)
      expect(linkTarget(join(moved, link)), link).toBe(linkTarget(target))
    }
    expect(lstatSync(join(moved, '.gitconfig')).ino).toBe(lstatSync(join(w.home, '.gitconfig')).ino)
    expect(readFileSync(join(moved, '.claude', '.credentials.json'), 'utf8')).toBe('the account sign-in')
    for (const source of w.seen.copied) {
      expect(source.startsWith(w.from)).toBe(true)
      expect(source).not.toMatch(/[\\/](\.ssh|projects|memory)[\\/]|\.gitconfig$/)
    }
  })

  it('a move that fails leaves the old folder, its links included, and the person\'s folders, as they were', async () => {
    const w = world({ record: () => false })
    const [home, from] = [holdsOf(w.home), holdsOf(w.from)]
    expect(await w.move()).toMatchObject({ moved: false, why: 'record-failed' })
    expect(holdsOf(w.home)).toEqual(home)
    expect(holdsOf(w.from)).toEqual(from)
    expect(existsSync(w.to)).toBe(false)
  })

  it('a folder of the old place swapped for a link while the move ran is not gone through', async () => {
    const w = world()
    put(join(w.home, 'Documents', 'settings.json'), '{}')
    const before = holdsOf(w.home)
    w.ports.checkpoint = (step) => {
      if (step !== 'recorded') return
      rmSync(join(w.from, 'config'), { recursive: true })
      folderLink(join(w.home, 'Documents'), join(w.from, 'config'))
    }
    const done = await w.move()
    expect(done.moved && done.left.length > 0).toBe(true)
    expect(holdsOf(w.home)).toEqual(before)
  })
})

/** Codex's name for this system, in the folder it makes for one run. */
const SYSTEM = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux'
const codexHome = (w: ReturnType<typeof world>): string => join(w.from, 'resources', 'codex-realms', 'realm-1')

/** The folder of one run, with two links whose targets stand outside the data folder, as Codex's own are to its
 *  program (junctions on Windows, which need no right). */
function oneRun(w: ReturnType<typeof world>): string {
  const program = join(w.root, 'tool', 'bin', 'codex')
  const other = join(w.root, 'tool', 'sandbox', 'helper')
  put(program, 'the program')
  put(other, 'its helper')
  const run = join(codexHome(w), 'tmp', `arg0-${SYSTEM}`, 'codex-arg0x1')
  put(join(run, '.lock'), '')
  for (const [name, target] of [['apply_patch', program], ['applypatch', other]] as const) {
    if (process.platform === 'win32') folderLink(dirname(target), join(run, name))
    else symlinkSync(target, join(run, name), 'file')
  }
  return join(w.root, 'tool')
}

describe('the folder an assistant makes for one run', () => {
  it('is not copied; the old one is emptied without going through a link, and what its links lead to is whole', async () => {
    const w = world()
    const tool = oneRun(w)
    const before = holdsOf(tool)
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(existsSync(w.from)).toBe(false)
    expect(holdsOf(tool)).toEqual(before)
    expect(readdirSync(join(w.to, 'resources', 'codex-realms', 'realm-1', 'tmp'))).toEqual([])
    expect(w.seen.copied.filter((source) => /arg0|tool/.test(source.slice(w.root.length)))).toEqual([])
  })

  it('a move that fails leaves it, and what its links lead to, as they were', async () => {
    const w = world({ record: () => false })
    const tool = oneRun(w)
    const [outside, from] = [holdsOf(tool), holdsOf(w.from)]
    expect(await w.move()).toMatchObject({ moved: false, why: 'record-failed' })
    expect(holdsOf(tool)).toEqual(outside)
    expect(holdsOf(w.from)).toEqual(from)
  })
})

describe('second names inside the data folder', () => {
  it('two names of one file inside the folder are two files in the new place', async () => {
    const w = world()
    linkSync(join(w.from, 'config', 'settings.json'), join(w.from, 'config', 'again.json'))
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(readFileSync(join(w.to, 'config', 'again.json'), 'utf8')).toBe('{}')
  })
})

describe('a folder chosen for the next start', () => {
  it('that is a link to another folder is refused as it is chosen', async () => {
    const w = world()
    const behind = `${w.to}-behind`
    mkdirSync(behind)
    symlinkSync(behind, w.to, 'junction')
    expect(await newFolderRefusal(w.from, w.to, () => null)).toBe('folder-refused')
    expect(readdirSync(behind)).toEqual([])
    unlinkSync(w.to)
  })
})

describe('any other link stops the move, and nothing is touched', () => {
  const stopped = async (w: ReturnType<typeof world>): Promise<void> => {
    const [home, from] = [holdsOf(w.home), holdsOf(w.from)]
    expect(await w.move()).toMatchObject({ moved: false, why: 'unknown-entry' })
    expect(holdsOf(w.home)).toEqual(home)
    expect(holdsOf(w.from)).toEqual(from)
    expect([existsSync(w.to), w.seen.copied]).toEqual([false, []])
  }

  it('a folder link at a place the app makes none', async () => {
    const w = world()
    folderLink(join(w.home, 'Documents'), join(w.account, 'Documents'))
    await stopped(w)
  })

  it('a folder link outside every account home', async () => {
    const w = world()
    folderLink(join(w.home, 'Documents'), join(w.from, 'config', 'docs'))
    await stopped(w)
  })

  it('a link at one of the app\'s places that leads somewhere else', async () => {
    const w = world()
    try { rmdirSync(join(w.account, '.ssh')) } catch { unlinkSync(join(w.account, '.ssh')) }
    folderLink(join(w.home, 'Documents'), join(w.account, '.ssh'))
    await stopped(w)
  })

  it('the folder made for one run is itself a link', async () => {
    const w = world()
    put(join(codexHome(w), 'auth.json'), 'sign-in')
    mkdirSync(join(codexHome(w), 'tmp'))
    folderLink(join(w.home, 'Documents'), join(codexHome(w), 'tmp', `arg0-${SYSTEM}`))
    await stopped(w)
  })

  it('a link one level beside the folder made for one run', async () => {
    const w = world()
    mkdirSync(join(codexHome(w), 'tmp'), { recursive: true })
    folderLink(join(w.home, 'Documents'), join(codexHome(w), 'tmp', 'other'))
    await stopped(w)
  })

  it('a second name of a person\'s file at a place the app makes none', async () => {
    const w = world()
    linkSync(join(w.home, 'Documents', 'notes.txt'), join(w.from, 'config', 'notes.txt'))
    await stopped(w)
  })

  it('a link in the new folder: it holds something else', async () => {
    const w = world()
    mkdirSync(w.to)
    folderLink(join(w.home, 'Documents'), join(w.to, 'there'))
    const before = holdsOf(w.home)
    expect(await w.move()).toMatchObject({ moved: false, why: 'not-empty' })
    expect(holdsOf(w.home)).toEqual(before)
  })
})
