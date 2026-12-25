// Which folders setup takes, and what a save that did not happen leaves behind.
//
// The rule for a chosen folder is the platform's own: on Windows a drive with
// a folder (or the drive's root) and a share; on macOS and Linux a path from
// /. setDataDirectory and setResourcesDirectory answer false for anything
// else. A folder they could not save is left as it was: what the call made is
// taken away again, and what was there stays with its files.
//
// The REAL data-paths runs here. The registry is a stub that records what it
// was asked to save and says whether it did, so no case reads or writes the
// real one (on macOS and Linux: the real config file). The first table forces
// the platform and never touches the disk; the second part runs on the host's
// own platform with real folders under the test's temp root.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  /** Every save asked for, as [name, value]. */
  saves: [] as string[][],
  /** What the stub answers to a save. */
  saveWorks: true,
  /** True: folders are not made, only recorded (the forced-platform table). */
  noDisk: false,
}))

vi.mock('../../../src/main/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/registry')>()),
  readRegistry: () => null,
  writeRegistry: (name: string, value: string) => { h.saves.push([name, value]); return h.saveWorks },
}))
vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const missing = () => { throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }) }
  const stub = {
    mkdirSync: ((p: never, o: never) => (h.noDisk ? undefined : real.mkdirSync(p, o))) as typeof real.mkdirSync,
    lstatSync: ((p: never, o: never) => (h.noDisk ? missing() : real.lstatSync(p, o))) as typeof real.lstatSync,
    existsSync: ((p: never) => (h.noDisk ? false : real.existsSync(p))) as typeof real.existsSync,
    rmdirSync: ((p: never) => (h.noDisk ? missing() : real.rmdirSync(p))) as typeof real.rmdirSync,
  }
  return { ...real, ...stub, default: { ...real, ...stub } }
})
vi.unmock('../../../src/main/data-paths')

const hostPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!

async function load(platform?: NodeJS.Platform) {
  if (platform) Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  vi.resetModules()
  return import('../../../src/main/data-paths')
}

beforeEach(() => {
  h.saves.length = 0
  h.saveWorks = true
  h.noDisk = false
})
afterEach(() => {
  Object.defineProperty(process, 'platform', hostPlatform)
  vi.resetModules()
})

const POSIX = {
  taken: ['/ccc-test/data', '/ccc-test/data/', '/', '//server/share'],
  refused: ['', '   ', 'ccc-data', './ccc-data', '../ccc-data', '~/ccc-data', 'C:\\ccc-data'],
}
const TABLE: Record<'win32' | 'darwin' | 'linux', { taken: string[]; refused: string[] }> = {
  win32: {
    taken: [
      'C:\\ccc-test\\data', 'C:\\ccc-test\\data\\', 'D:\\', 'd:/ccc test/data',
      '\\\\server\\share\\x', '\\\\server\\share', '//server/share/x',
    ],
    refused: ['', '   ', '\\data', '/data', 'C:data', 'C:', 'data', '.\\data', '..\\data'],
  },
  darwin: POSIX,
  linux: POSIX,
}

describe('the folders setup takes and refuses, on each system', () => {
  for (const platform of ['win32', 'darwin', 'linux'] as const) {
    it(`${platform}: takes`, async () => {
      h.noDisk = true
      const paths = await load(platform)
      for (const chosen of TABLE[platform].taken) {
        expect(paths.setDataDirectory(chosen), JSON.stringify(chosen)).toBe(true)
        expect(paths.setResourcesDirectory(chosen), JSON.stringify(chosen)).toBe(true)
      }
      expect(h.saves).toHaveLength(TABLE[platform].taken.length * 2)
    })

    it(`${platform}: refuses, and saves nothing`, async () => {
      h.noDisk = true
      const paths = await load(platform)
      for (const chosen of TABLE[platform].refused) {
        expect(paths.setDataDirectory(chosen), JSON.stringify(chosen)).toBe(false)
        expect(paths.setResourcesDirectory(chosen), JSON.stringify(chosen)).toBe(false)
      }
      expect(h.saves).toEqual([])
    })
  }
})

/** Every file and folder under `root`, as sorted relative names. */
function tree(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name)
      out.push(path.relative(root, at).split(path.sep).join('/') + (entry.isDirectory() ? '/' : ''))
      if (entry.isDirectory()) walk(at)
    }
  }
  walk(root)
  return out.sort()
}

const SETTERS = ['setDataDirectory', 'setResourcesDirectory'] as const

describe('a save that is refused leaves the disk as it was', () => {
  let root = ''
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-setup-folder-')) })

  for (const set of SETTERS) {
    it(`${set}: a folder that was not there, several levels down, is not left`, async () => {
      const paths = await load()
      h.saveWorks = false
      expect(paths[set](path.join(root, 'new', 'deeper', 'chosen'))).toBe(false)
      expect(h.saves).toHaveLength(1)
      expect(tree(root)).toEqual([])
    })

    it(`${set}: a folder that was there stays, with its files and nothing more`, async () => {
      const chosen = path.join(root, 'mine')
      fs.mkdirSync(path.join(chosen, 'sessions'), { recursive: true })
      fs.writeFileSync(path.join(chosen, 'notes.txt'), 'kept')
      fs.writeFileSync(path.join(chosen, 'sessions', 'one.json'), 'kept')
      const before = tree(root)
      const paths = await load()
      h.saveWorks = false
      expect(paths[set](chosen)).toBe(false)
      expect(tree(root)).toEqual(before)
    })

    it(`${set}: a save that works leaves the folders made`, async () => {
      const chosen = path.join(root, 'chosen')
      const paths = await load()
      expect(paths[set](chosen)).toBe(true)
      expect(tree(root).length).toBeGreaterThan(1)
    })
  }

  it('a folder that cannot be made whole is not saved, and what was made of it is not left', async () => {
    const chosen = path.join(root, 'mine')
    fs.mkdirSync(chosen)
    // A file where one of the folders goes, for each of the two.
    fs.writeFileSync(path.join(chosen, 'logs'), 'kept')
    fs.writeFileSync(path.join(chosen, 'screenshots'), 'kept')
    const before = tree(root)
    const paths = await load()
    for (const set of SETTERS) expect(paths[set](chosen), set).toBe(false)
    expect(h.saves).toEqual([])
    expect(tree(root)).toEqual(before)
  })
})
