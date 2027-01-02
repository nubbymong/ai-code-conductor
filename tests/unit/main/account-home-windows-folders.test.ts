// [host] An account home has the standard Windows folders from the start:
// AppData/Roaming and AppData/Local, real folders made only when missing, when
// the home is made and when the app brings an existing one up to date at its
// start. Nothing is copied or linked into them; a file standing at that place
// is left as it is, one log line with the error's code says so, and nothing
// stops. Not on macOS or Linux.
//
// Host-safe: every program start is refused, no link is made (the link calls
// do nothing), no access list is read or changed, and every folder is a temp
// folder of the test's own.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const no = (file: unknown) => { throw new Error(`no process in this test: ${String(file)}`) }
  const stubs = { execFileSync: vi.fn(no), execFile: vi.fn(no), spawn: vi.fn(no), spawnSync: vi.fn(no), execSync: vi.fn(no), exec: vi.fn(no), fork: vi.fn(no) }
  return { ...real, ...stubs, default: { ...real, ...stubs } }
})

const warned = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  return { ...real, logWarn: (line: string) => { warned.push(line) }, logInfo: () => {}, logError: () => {} }
})

import { _setRootsForTest, createProfile, getProfileConfigDir, makeStandardProfileFolders, repairSharedProjectJunctions, upsertProfile } from '../../../src/main/account-profiles'
import { composeProviders } from '../../../src/main/providers/compose'

composeProviders()

const PREFIX = 'ccc-home-folders-'
const FOLDERS = [path.join('AppData', 'Roaming'), path.join('AppData', 'Local')] as const
let base = ''

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX))
  fs.mkdirSync(path.join(base, 'resources'))
  fs.mkdirSync(path.join(base, 'shared'))
  _setRootsForTest({ resourcesDir: path.join(base, 'resources'), sharedRoot: path.join(base, 'shared') })
  // No link is made: what an account home shares is not this file's subject.
  vi.spyOn(fs, 'symlinkSync').mockImplementation(() => {})
  vi.spyOn(fs, 'linkSync').mockImplementation(() => {})
  warned.length = 0
})
afterEach(() => {
  vi.restoreAllMocks()
  _setRootsForTest(null)
  // Only this test's own folder under the temp folder.
  if (path.basename(base).startsWith(PREFIX)) fs.rmSync(base, { recursive: true, force: true })
})

const home = (): string => { const h = path.join(base, 'home'); fs.mkdirSync(h, { recursive: true }); return h }
const isRealFolder = (p: string): boolean => fs.existsSync(p) && fs.lstatSync(p).isDirectory()
/** Every entry under a folder, with each file's text. */
const listing = (dir: string): string[] => fs.existsSync(dir)
  ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory()
    ? [`${e.name}/`, ...listing(path.join(dir, e.name)).map((n) => `${e.name}/${n}`)]
    : [`${e.name}=${fs.readFileSync(path.join(dir, e.name), 'utf8')}`]).sort()
  : []
const folderWarnings = (): string[] => warned.filter((l) => l.includes('standard folder'))

describe('the standard Windows folders of an account home', () => {
  it('are made in a home without them, empty', () => {
    const h = home()
    makeStandardProfileFolders(h, 'win32')
    for (const f of FOLDERS) expect(isRealFolder(path.join(h, f))).toBe(true)
    expect(listing(h)).toEqual(['AppData/', 'AppData/Local/', 'AppData/Roaming/'])
    expect(warned).toEqual([])
  })

  it('the missing one of the two is made, and the other keeps what it holds', () => {
    const h = home()
    fs.mkdirSync(path.join(h, FOLDERS[0]), { recursive: true })
    fs.writeFileSync(path.join(h, FOLDERS[0], 'kept.txt'), 'kept')
    makeStandardProfileFolders(h, 'win32')
    expect(listing(h)).toEqual(['AppData/', 'AppData/Local/', 'AppData/Roaming/', 'AppData/Roaming/kept.txt=kept'])
    expect(warned).toEqual([])
  })

  it('nothing changes in a home that has both, with files in them', () => {
    const h = home()
    for (const f of FOLDERS) {
      fs.mkdirSync(path.join(h, f), { recursive: true })
      fs.writeFileSync(path.join(h, f, 'kept.txt'), f)
    }
    const before = listing(h)
    makeStandardProfileFolders(h, 'win32')
    expect(listing(h)).toEqual(before)
    expect(warned).toEqual([])
  })

  it('a file standing at one of them is left as it is, the other is made, and one line says the error\'s code', () => {
    const h = home()
    fs.mkdirSync(path.join(h, 'AppData'))
    fs.writeFileSync(path.join(h, FOLDERS[0]), 'a file')
    expect(() => makeStandardProfileFolders(h, 'win32')).not.toThrow()
    expect(fs.readFileSync(path.join(h, FOLDERS[0]), 'utf8')).toBe('a file')
    expect(isRealFolder(path.join(h, FOLDERS[1]))).toBe(true)
    expect(folderWarnings()).toHaveLength(1)
    expect(folderWarnings()[0]).toMatch(/\(E[A-Z]+\)$/)
    expect(folderWarnings()[0]).not.toContain(base)
  })

  it('a file standing where both would be is one line', () => {
    const h = home()
    fs.writeFileSync(path.join(h, 'AppData'), 'a file')
    expect(() => makeStandardProfileFolders(h, 'win32')).not.toThrow()
    expect(fs.readFileSync(path.join(h, 'AppData'), 'utf8')).toBe('a file')
    expect(folderWarnings()).toHaveLength(1)
  })

  it.each(['linux', 'darwin'] as const)('are not made on %s', (platform) => {
    const h = home()
    makeStandardProfileFolders(h, platform)
    expect(listing(h)).toEqual([])
  })
})

describe('an account home of the app', () => {
  const onWindows = process.platform === 'win32'

  it('has them from the start', () => {
    const p = createProfile('Made up')
    const h = getProfileConfigDir(p.id)
    for (const f of FOLDERS) expect(isRealFolder(path.join(h, f))).toBe(onWindows)
  })

  it('gets the ones it is missing when the app starts, and a home that is not there is not made', () => {
    const p = createProfile('Made up')
    const h = getProfileConfigDir(p.id)
    fs.rmSync(path.join(h, 'AppData'), { recursive: true, force: true })
    const gone = { id: 'profile-mabc123-a1b2c3', name: 'Gone', accountEmail: 'gone@example.com', createdAt: 1 }
    upsertProfile(gone)
    repairSharedProjectJunctions()
    for (const f of FOLDERS) expect(isRealFolder(path.join(h, f))).toBe(onWindows)
    expect(fs.existsSync(getProfileConfigDir(gone.id))).toBe(false)
  })
})
