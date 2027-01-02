// The setup's data folder (src/main/first-setup-folder.ts): which folder it is, whether it can be moved, and what a
// choice of another one saves. Real files in folders this file makes; the folders the app would ask for are the ports'.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))

const { firstSetupFolder, chooseSetupFolder, realFolderPorts, computerName, recordFoldersInUse, folderThere, startFolderLine } = await import('../../../src/main/first-setup-folder')
const { FIRST_RUN_MOVE_PENDING } = await import('../../../src/main/first-run-folder')
type Ports = import('../../../src/main/first-setup-folder').FirstSetupFolderPorts

const made: string[] = []
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const UNDER_WAY = { setupPage: 'folder' }

/** A default data folder of the test's own, with the marks of a setup, and the ports that name it. */
function world(meta: unknown = UNDER_WAY, over: Partial<Ports> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ccc-setup-folder-'))
  made.push(root)
  const from = join(root, 'default')
  mkdirSync(join(from, 'resources', 'CONFIG'), { recursive: true })
  if (meta !== null) writeFileSync(join(from, 'resources', 'CONFIG', 'app-meta.json'), typeof meta === 'string' ? meta : JSON.stringify(meta))
  const ports: Ports = {
    ...realFolderPorts,
    devRun: () => false,
    defaultDataDirectory: () => from,
    dataDirectory: () => from,
    resourcesDirectory: () => join(from, 'resources'),
    ...over,
  }
  const note = join(from, FIRST_RUN_MOVE_PENDING)
  return { root, from, ports, note }
}

describe('the folder as the setup shows it', () => {
  it('is the app\'s data folder, and can be moved while the setup is under way', async () => {
    const w = world()
    expect(await firstSetupFolder(w.ports)).toEqual({ dir: w.from, isDefault: true, canChange: true })
  })

  it.each<[string, unknown]>([
    ['no setup was ever started', null],
    ['a setup that finished', { setupPage: 'folder', setupDone: true }],
    ['an install of an earlier setup', { onboardingCompletedVersion: '2.1.2' }],
    ['an install that saw a release\'s notes', { setupPage: 'folder', lastSeenVersion: '2.1.2' }],
    ['marks that do not read', '{ not json'],
    ['a page that names nothing', { setupPage: '' }],
  ])('cannot be moved with %s', async (_what, meta) => {
    expect((await firstSetupFolder(world(meta).ports)).canChange).toBe(false)
  })

  it('cannot be moved when a person chose the folders, or in a dev run', async () => {
    const chosen = world(UNDER_WAY, { defaultDataDirectory: () => join(tmpdir(), 'another-default') })
    expect(await firstSetupFolder(chosen.ports)).toMatchObject({ isDefault: false, canChange: false })
    const apart = world(UNDER_WAY, { resourcesDirectory: () => join(tmpdir(), 'their-resources') })
    expect((await firstSetupFolder(apart.ports)).canChange).toBe(false)
    expect((await firstSetupFolder(world(UNDER_WAY, { devRun: () => true }).ports)).canChange).toBe(false)
  })
})

describe('a choice of folder', () => {
  it('of the folder there is writes nothing and restarts nothing', async () => {
    const w = world()
    expect(await chooseSetupFolder(`${w.from}`, w.ports)).toEqual({ ok: true, restart: false })
    expect(existsSync(w.note)).toBe(false)
  })

  it('of another one is saved for the next start, and nothing else is written', async () => {
    const w = world()
    const to = join(w.root, 'chosen')
    mkdirSync(to)
    const before = readdirSync(w.from)

    expect(await chooseSetupFolder(to, w.ports)).toEqual({ ok: true, restart: true })

    expect(JSON.parse(readFileSync(w.note, 'utf8'))).toEqual({ to })
    expect(readdirSync(w.from).sort()).toEqual([...before, FIRST_RUN_MOVE_PENDING].sort())
    expect(readdirSync(to)).toEqual([])
  })

  it('of a folder that is not there yet is taken', async () => {
    const w = world()
    expect(await chooseSetupFolder(join(w.root, 'new'), w.ports)).toEqual({ ok: true, restart: true })
  })

  it('that is not a full path is refused', async () => {
    const w = world()
    expect(await chooseSetupFolder('data', w.ports)).toEqual({ ok: false, why: 'not-full-path' })
    expect(existsSync(w.note)).toBe(false)
  })

  it('that is a whole drive, a file, or inside the folder there is, is refused', async () => {
    const w = world()
    writeFileSync(join(w.root, 'a-file'), 'x')
    for (const to of [parse(w.root).root, join(w.root, 'a-file'), join(w.from, 'inside')]) {
      expect(await chooseSetupFolder(to, w.ports), to).toEqual({ ok: false, why: 'not-usable' })
    }
    expect(existsSync(w.note)).toBe(false)
  })

  it('that holds something else is refused', async () => {
    const w = world()
    const to = join(w.root, 'used')
    mkdirSync(to)
    writeFileSync(join(to, 'theirs.txt'), 'x')
    expect(await chooseSetupFolder(to, w.ports)).toEqual({ ok: false, why: 'not-empty' })
    expect(existsSync(w.note)).toBe(false)
  })

  it('outside a setup under way is refused', async () => {
    const w = world({ lastSeenVersion: '2.1.2' })
    expect(await chooseSetupFolder(join(w.root, 'chosen'), w.ports)).toEqual({ ok: false, why: 'not-in-setup' })
    expect(existsSync(w.note)).toBe(false)
  })

  it('that cannot be saved says so', async () => {
    const w = world()
    mkdirSync(w.note)
    expect(await chooseSetupFolder(join(w.root, 'chosen'), w.ports)).toEqual({ ok: false, why: 'not-saved' })
  })

  it('of the folder there is takes back one made before', async () => {
    const w = world()
    expect(await chooseSetupFolder(join(w.root, 'chosen'), w.ports)).toEqual({ ok: true, restart: true })
    expect(await chooseSetupFolder(w.from, w.ports)).toEqual({ ok: true, restart: false })
    expect(existsSync(w.note)).toBe(false)
  })

  it('that was made before and cannot be taken back says so', async () => {
    const w = world()
    mkdirSync(w.note)
    expect(await chooseSetupFolder(w.from, w.ports)).toEqual({ ok: false, why: 'not-saved' })
  })
})

describe('the two reads of the setup', () => {
  it("answers the computer's own name, without its domain", () => {
    expect(computerName(() => 'studio-pc.example.test')).toBe('studio-pc')
    expect(computerName(() => 'studio-pc')).toBe('studio-pc')
    expect(computerName(() => { throw new Error('no name') })).toBe('')
  })

  it('answers whether a typed folder is there and is a folder, and nothing else', async () => {
    const w = world()
    writeFileSync(join(w.root, 'a-file'), 'x')
    expect(await folderThere(w.from)).toBe(true)
    for (const typed of [join(w.root, 'nothing'), join(w.root, 'a-file'), 'relative', '']) {
      expect(await folderThere(typed), typed).toBe(false)
    }
  })
})

describe('the line at start for a saved folder that cannot be used', () => {
  it('says which folder is used instead, for each of the two, and nothing when both were used', () => {
    expect(startFolderLine([])).toBeNull()
    expect(startFolderLine([{ setting: 'DataDirectory', using: '/home/u/data' }]))
      .toBe('The saved data folder cannot be used, so this one is used instead: /home/u/data')
    expect(startFolderLine([{ setting: 'DataDirectory', using: '/d' }, { setting: 'ResourcesDirectory', using: '/d/resources' }])!.split('\n'))
      .toEqual(['The saved data folder cannot be used, so this one is used instead: /d', 'The saved resources folder cannot be used, so this one is used instead: /d/resources'])
  })

  it('is shown by the app at its start, in a box with no sound of its own', () => {
    const index = readFileSync(join(__dirname, '..', '..', '..', 'src', 'main', 'index.ts'), 'utf8')
    expect(index).toMatch(/startFolderLine\(savedFoldersNotUsed\(\)\)/)
    expect(index).toMatch(/showMessageBox\(mainWindow, \{ type: 'none', title: APP_NAME, message: folderLine \}\)/)
  })
})

describe('the folders in use, written down at the end of the setup', () => {
  const ports = (over: Partial<Record<'devRun' | 'recorded' | 'saveData' | 'saveResources', boolean>> = {}) => {
    const written: string[] = []
    return {
      written,
      ports: {
        devRun: () => over.devRun ?? false,
        recorded: () => over.recorded ?? false,
        dataDirectory: () => '/data',
        resourcesDirectory: () => '/data/resources',
        saveData: (dir: string) => { written.push(`data ${dir}`); return over.saveData ?? true },
        saveResources: (dir: string) => { written.push(`resources ${dir}`); return over.saveResources ?? true },
      },
    }
  }

  it('saves both where none is saved yet', () => {
    const p = ports()
    expect(recordFoldersInUse(p.ports)).toBe(true)
    expect(p.written).toEqual(['data /data', 'resources /data/resources'])
  })

  it('saves nothing where one is saved already, or in a development or end-to-end run', () => {
    for (const over of [{ recorded: true }, { devRun: true }]) {
      const p = ports(over)
      expect(recordFoldersInUse(p.ports)).toBe(false)
      expect(p.written).toEqual([])
    }
  })

  it('answers no where a folder was not saved', () => {
    expect(recordFoldersInUse(ports({ saveData: false }).ports)).toBe(false)
    expect(recordFoldersInUse(ports({ saveResources: false }).ports)).toBe(false)
  })
})
