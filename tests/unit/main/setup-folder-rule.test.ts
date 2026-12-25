// Which folders setup takes, what a save that did not happen leaves behind,
// and how a saved folder is read.
//
// The rule for a chosen folder is the platform's own: on Windows a drive with
// a folder (or the drive's root) and a share; on macOS and Linux a path from
// /. setDataDirectory and setResourcesDirectory answer false for anything
// else. A folder they could not save is left as it was: what the call made is
// taken away again, and what was there stays with its files.
//
// A saved folder that is not a full path is read where it leads today when the
// app's own data is there, and its full path is saved in its place. One that
// leads to nothing of the app's is not used and not written over: the default
// is taken, and the module says which to its caller.
//
// The REAL data-paths runs here. The registry is a stub that records what it
// was asked to save and says whether it did, so no case reads or writes the
// real one (on macOS and Linux: the real config file). The tables force the
// platform and never touch the disk; the part about a refused save runs on the
// host's own platform with real folders under the test's temp root.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  /** Every save asked for, as [name, value]. */
  saves: [] as string[][],
  /** What the stub answers to a save. */
  saveWorks: true,
  /** Run when a save is asked for, before it is answered. */
  onSave: null as (() => void) | null,
  /** True: folders are not made, only recorded (the forced-platform table). */
  noDisk: false,
  /** What the registry stub answers, by value name. */
  saved: {} as Record<string, string>,
  /** The paths that are there, for the reading table; null: the disk says. */
  there: null as Set<string> | null,
}))

vi.mock('../../../src/main/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/registry')>()),
  readRegistry: (name: string) => h.saved[name] ?? null,
  writeRegistry: (name: string, value: string) => { h.saves.push([name, value]); h.onSave?.(); return h.saveWorks },
}))
vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const missing = () => { throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }) }
  const stub = {
    mkdirSync: ((p: never, o: never) => (h.noDisk ? undefined : real.mkdirSync(p, o))) as typeof real.mkdirSync,
    lstatSync: ((p: never, o: never) => (h.noDisk ? missing() : real.lstatSync(p, o))) as typeof real.lstatSync,
    existsSync: ((p: never) => (h.there ? h.there.has(String(p)) : h.noDisk ? false : real.existsSync(p))) as typeof real.existsSync,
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
  h.onSave = null
  h.noDisk = false
  h.saved = {}
  h.there = null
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

    it(`${set}: a folder it made that holds a file when the save fails stays with it; the empty ones go`, async () => {
      const chosen = path.join(root, 'new', 'chosen')
      const inside = set === 'setDataDirectory' ? 'sessions' : 'screenshots'
      const paths = await load()
      h.saveWorks = false
      h.onSave = () => fs.writeFileSync(path.join(chosen, inside, 'one.txt'), 'kept')
      expect(paths[set](chosen)).toBe(false)
      expect(tree(root)).toEqual(['new/', 'new/chosen/', `new/chosen/${inside}/`, `new/chosen/${inside}/one.txt`])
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

/** A saved value that is not a full path and where it leads from the folder
 *  the app was started in: the folder `join` with a name of the app's read
 *  there. A third entry is a start in another folder than `from`. */
const READ: Record<'win32' | 'darwin' | 'linux', { from: string; values: ReadonlyArray<readonly [string, string, string?]> }> = {
  win32: { from: 'C:\\ccc-app', values: [
    ['old-data', 'C:\\ccc-app\\old-data'],
    ['.\\old-data', 'C:\\ccc-app\\old-data'],
    ['\\old-data', 'C:\\old-data'],
    ['/old-data', 'C:\\old-data'],
    ['C:old-data', 'C:\\ccc-app\\old-data'],
    // A drive with no folder leads to the drive's root, from anywhere.
    ['C:', 'C:\\'],
    ['D:', 'D:\\', 'D:\\apps\\ccc-app'],
    ['D:', 'D:\\'],
  ] },
  darwin: { from: '/ccc-app', values: [['old-data', '/ccc-app/old-data'], ['../old-data', '/old-data'], ['~/old-data', '/ccc-app/~/old-data']] },
  linux: { from: '/ccc-app', values: [['old-data', '/ccc-app/old-data'], ['./old-data', '/ccc-app/old-data'], ['~/old-data', '/ccc-app/~/old-data']] },
}

const SETTINGS = [
  { name: 'DataDirectory', get: 'getDataDirectory', ours: ['sessions', 'config', 'debug', 'logs', 'transcripts.db', 'logs.db', 'tokenomics.db'] },
  { name: 'ResourcesDirectory', get: 'getResourcesDirectory', ours: ['CONFIG', 'insights', 'screenshots', 'scripts', 'status'] },
] as const

describe('a saved folder that is not a full path, read on each system', () => {
  const VARS = ['CCC_E2E_DATA_DIR', 'CCC_DEV_DATA_DIR'] as const
  const kept: Record<string, string | undefined> = {}
  beforeEach(() => {
    // The test home guard names a data folder before each test, which would
    // be used instead of the saved one.
    for (const v of VARS) { kept[v] = process.env[v]; delete process.env[v] }
    h.noDisk = true
    h.there = new Set()
  })
  afterEach(() => {
    for (const v of VARS) if (kept[v] !== undefined) process.env[v] = kept[v]
    vi.restoreAllMocks()
  })

  async function start(platform: keyof typeof READ, from = READ[platform].from) {
    vi.spyOn(process, 'cwd').mockReturnValue(from)
    return load(platform)
  }

  for (const platform of ['win32', 'darwin', 'linux'] as const) {
    const rules = platform === 'win32' ? path.win32 : path.posix

    for (const setting of SETTINGS) {
      it(`${platform} ${setting.name}: read where it leads when the app's own data is there, and saved as that full path`, async () => {
        for (const [value, leadsTo, from] of READ[platform].values) {
          for (const mine of setting.ours) {
            h.saves.length = 0
            h.saved = { [setting.name]: value }
            h.there = new Set([rules.join(leadsTo, mine)])
            const paths = await start(platform, from)
            // The table's folder is the one the joined name is read in.
            expect(rules.resolve(rules.join(value, mine)), `${value} ${mine}`).toBe(rules.join(leadsTo, mine))
            expect(paths[setting.get](), `${value} ${mine}`).toBe(leadsTo)
            expect(h.saves, `${value} ${mine}`).toEqual([[setting.name, leadsTo]])
            expect(paths.savedFoldersNotUsed()).toEqual([])
          }
        }
      })

      it(`${platform} ${setting.name}: not used and not written over when nothing of the app's is there; the default is taken and said`, async () => {
        const nothingSaved = (await start(platform))[setting.get]()
        for (const [value, leadsTo, from] of READ[platform].values) {
          h.saves.length = 0
          h.saved = { [setting.name]: value }
          // Something is there, but nothing of the app's.
          h.there = new Set([leadsTo, rules.join(leadsTo, 'resources'), rules.join(leadsTo, 'notes.txt')])
          const paths = await start(platform, from)
          expect(paths[setting.get](), value).toBe(nothingSaved)
          expect(h.saves, value).toEqual([])
          expect(paths.savedFoldersNotUsed(), value).toEqual([{ setting: setting.name, using: nothingSaved }])
        }
      })
    }

    it(`${platform}: a saved full path is read as it is, and nothing is saved`, async () => {
      const full = platform === 'win32' ? 'D:\\ccc-test\\data' : '/ccc-test/data'
      h.saved = { DataDirectory: full, ResourcesDirectory: full }
      const paths = await start(platform)
      expect(paths.getDataDirectory()).toBe(full)
      expect(paths.getResourcesDirectory()).toBe(full)
      expect(h.saves).toEqual([])
      expect(paths.savedFoldersNotUsed()).toEqual([])
      expect(paths.isDataDirFromRegistry()).toBe(true)
    })

    it(`${platform}: when the full path cannot be saved, the folder is still used`, async () => {
      const [value, leadsTo] = READ[platform].values[0]
      h.saveWorks = false
      h.saved = { DataDirectory: value }
      h.there = new Set([rules.join(leadsTo, 'sessions')])
      const paths = await start(platform)
      expect(paths.getDataDirectory()).toBe(leadsTo)
      expect(paths.isDataDirFromRegistry()).toBe(true)
    })

    it(`${platform}: a saved value still counts as set up when its folder is not used`, async () => {
      h.saved = { DataDirectory: READ[platform].values[0][0] }
      const paths = await start(platform)
      paths.getDataDirectory()
      expect(paths.isDataDirFromRegistry()).toBe(true)
    })

    it(`${platform}: a development run with a folder of its own saves nothing`, async () => {
      const [value, leadsTo] = READ[platform].values[0]
      process.env.CCC_DEV_DATA_DIR = 'not-full'
      h.saved = { DataDirectory: value }
      h.there = new Set([rules.join(leadsTo, 'sessions')])
      const paths = await start(platform)
      expect(paths.getDataDirectory()).toBe(path.join(leadsTo, 'dev'))
      expect(h.saves).toEqual([])
      delete process.env.CCC_DEV_DATA_DIR
    })
  }
})
