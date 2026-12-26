// The setup's data folder (src/main/first-setup-folder.ts): which folder it is, whether it can be moved, and what a
// choice of another one saves. Real files in folders this file makes; the folders the app would ask for are the ports'.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))

const { firstSetupFolder, chooseSetupFolder, realFolderPorts } = await import('../../../src/main/first-setup-folder')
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
  it('is the app\'s data folder, and can be moved while the setup is under way', () => {
    const w = world()
    expect(firstSetupFolder(w.ports)).toEqual({ dir: w.from, isDefault: true, canChange: true })
  })

  it.each<[string, unknown]>([
    ['no setup was ever started', null],
    ['a setup that finished', { setupPage: 'folder', setupDone: true }],
    ['an install of an earlier setup', { onboardingCompletedVersion: '2.1.2' }],
    ['an install that saw a release\'s notes', { setupPage: 'folder', lastSeenVersion: '2.1.2' }],
    ['marks that do not read', '{ not json'],
    ['a page that names nothing', { setupPage: '' }],
  ])('cannot be moved with %s', (_what, meta) => {
    expect(firstSetupFolder(world(meta).ports).canChange).toBe(false)
  })

  it('cannot be moved when a person chose the folders, or in a dev run', () => {
    const chosen = world(UNDER_WAY, { defaultDataDirectory: () => join(tmpdir(), 'another-default') })
    expect(firstSetupFolder(chosen.ports)).toMatchObject({ isDefault: false, canChange: false })
    const apart = world(UNDER_WAY, { resourcesDirectory: () => join(tmpdir(), 'their-resources') })
    expect(firstSetupFolder(apart.ports).canChange).toBe(false)
    expect(firstSetupFolder(world(UNDER_WAY, { devRun: () => true }).ports).canChange).toBe(false)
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

  it('that is a whole drive, inside the folder there is, or a link, is refused', async () => {
    const w = world()
    expect(await chooseSetupFolder(parse(w.root).root, w.ports)).toEqual({ ok: false, why: 'not-usable' })
    expect(await chooseSetupFolder(join(w.from, 'inside'), w.ports)).toEqual({ ok: false, why: 'not-usable' })
    mkdirSync(join(w.root, 'behind'))
    symlinkSync(join(w.root, 'behind'), join(w.root, 'link'), 'junction')
    expect(await chooseSetupFolder(join(w.root, 'link'), w.ports)).toEqual({ ok: false, why: 'not-usable' })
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
})
