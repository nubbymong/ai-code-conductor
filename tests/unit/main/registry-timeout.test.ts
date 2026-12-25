// reg.exe runs with a time limit, and a reg.exe that did not answer in it is
// told apart from a value that is not there (2.1.3-beta.36, lane REGTO).
//
// The app's start runs the registry key migration at module scope, before app
// ready, and reg.exe ran with no time limit: a stalled reg.exe (an antivirus
// scan, a locked hive) held the start for good and no window ever showed.
// And every caller read any reg.exe failure as "not there". Read that way, a
// timeout would show first-run setup over a user whose data is elsewhere, put
// CONFIG in another folder, or copy an older value over the current one.
//
// reg.exe is never started: child_process is a fake that keeps its keys in
// memory and answers query, export, add and delete as reg.exe does. A call the case
// stalls fails the way execFileSync does when its time limit is reached (an
// error with code ETIMEDOUT, from spawnSync), after waiting out that limit on
// a fake clock; with no limit given it fails with a plain error, the
// "not there" every caller read before. The fake clock moves by each call's
// time, so the slow-call log is read without waiting. The platform is forced
// to Windows so the registry branch runs.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { answerRegExport } from '../../helpers/reg-export'

const h = vi.hoisted(() => ({
  keys: new Map<string, Map<string, string>>(),
  calls: [] as Array<{ args: string[]; timeout: unknown }>,
  /** Whether the nth call (from 1) stalls: reg.exe does not answer in its limit. */
  stall: (() => false) as (args: string[], n: number) => boolean,
  /** Whether an `export` fails though its key is there (no temp folder, a full
   *  disk): the query of the key is then asked. */
  exportFails: (() => false) as (args: string[]) => boolean,
  /** The fake clock, in ms; performance.now answers it. */
  now: 0,
  /** How long an answered call takes, in ms. */
  callMs: 40,
}))

vi.mock('child_process', () => ({
  execFileSync: (file: string, args: string[], opts?: { timeout?: unknown }) => {
    h.calls.push({ args: [...args], timeout: opts?.timeout })
    if (h.stall(args, h.calls.length)) {
      if (typeof opts?.timeout !== 'number') throw new Error('reg.exe did not answer, and no time limit was set')
      h.now += opts.timeout
      // What execFileSync throws when its timeout option is reached: spawnSync's
      // error (code ETIMEDOUT), with the run's own fields put on it.
      throw Object.assign(new Error(`spawnSync ${file} ETIMEDOUT`), {
        code: 'ETIMEDOUT', errno: -4039, syscall: `spawnSync ${file}`, path: file, spawnargs: args, signal: 'SIGTERM', status: null,
      })
    }
    h.now += h.callMs
    const [verb, key] = args
    const values = h.keys.get(key)
    if (verb === 'export') {
      if (h.exportFails(args)) throw new Error('ERROR: Cannot write to the file.')
      return answerRegExport(args, h.keys)
    }
    if (verb === 'query') {
      if (!values || values.size === 0) throw new Error('ERROR: The system was unable to find the specified registry key or value.')
      if (args[2] === '/v') {
        const v = values.get(args[3])
        if (v === undefined) throw new Error('ERROR: The system was unable to find the specified registry key or value.')
        return `\r\n${key}\r\n    ${args[3]}    REG_SZ    ${v}\r\n\r\n`
      }
      return `\r\n${key}\r\n${[...values].map(([n, v]) => `    ${n}    REG_SZ    ${v}\r\n`).join('')}\r\n`
    }
    if (verb === 'add') {
      if (!values) h.keys.set(key, new Map())
      h.keys.get(key)!.set(args[args.indexOf('/v') + 1], args[args.indexOf('/d') + 1])
      return 'The operation completed successfully.\r\n'
    }
    if (verb === 'delete') {
      if (!values) throw new Error('ERROR: The system was unable to find the specified registry key or value.')
      h.keys.delete(key)
      return 'The operation completed successfully.\r\n'
    }
    throw new Error(`unexpected reg.exe call: ${args.join(' ')}`)
  },
}))
vi.mock('../../../src/main/windows-programs', () => ({ systemTool: (rel: string) => `C:\\Windows\\System32\\${rel}` }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

/** A full Windows path that is not there (no file is read or made in it).
 *  Written out as a string, never built with the runner's path module: the
 *  registry branch runs as on Windows on every runner, and on a Linux or
 *  macOS runner path.join gave a value that starts with `/`, which
 *  writeRegValue rightly refuses (reg.exe would read it as an option), so
 *  the migration copied nothing and never reached its delete. */
const full = (name: string) => `C:\\ccc-test-no-such-folder\\${name}`
// An installed app (the update watcher reads its source folder from the
// registry only then), with a userData folder that is not there.
vi.mock('electron', () => ({
  app: { isPackaged: true, getPath: () => full('userData'), getAppPath: () => full('app') },
  BrowserWindow: vi.fn(),
}))
vi.unmock('../../../src/main/data-paths')

const BRAND = 'HKCU\\Software\\AI Code Conductor'
const INTERMEDIATE = 'HKCU\\Software\\Claude Command Center'
const ORIGINAL = 'HKCU\\Software\\Claude Conductor'
const REG_DATA = full('registry-data')
const REG_RES = full('registry-resources')
/** The limit of a call's first try, and of a read's second, in ms. */
const FIRST = 5_000
const SECOND = 15_000

const hostPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
const VARS = ['CCC_E2E_DATA_DIR', 'CCC_DEV_DATA_DIR'] as const
const saved: Record<string, string | undefined> = {}
let clock: { mockRestore: () => void } | null = null

function seed(key: string, values: Record<string, string>): void {
  h.keys.set(key, new Map(Object.entries(values)))
}
const adds = () => h.calls.filter((c) => c.args[0] === 'add')
const deletes = () => h.calls.filter((c) => c.args[0] === 'delete')
/** The key and limit of each call, in order. */
const queried = () => h.calls.map((c) => [c.args[1], c.timeout])
/** A call that reads a key: its export, or the query made when that fails. */
const reading = (args: string[]) => args[0] === 'export' || args[0] === 'query'

async function load() {
  vi.resetModules()
  const registry = await import('../../../src/main/registry')
  const paths = await import('../../../src/main/data-paths')
  const watcher = await import('../../../src/main/update-watcher')
  const logger = await import('../../../src/main/debug-logger')
  const logged = () => [...vi.mocked(logger.logInfo).mock.calls, ...vi.mocked(logger.logWarn).mock.calls].map((c) => String(c[0]))
  return { registry, paths, watcher, logger, logged }
}

/** What `fn` threw, or undefined when it returned. */
function thrown(fn: () => unknown): Error | undefined {
  try { fn() } catch (err) { return err as Error }
  return undefined
}

beforeEach(async () => {
  h.keys.clear()
  h.calls.length = 0
  h.stall = () => false
  h.exportFails = () => false
  h.now = 0
  h.callMs = 40
  for (const v of VARS) saved[v] = process.env[v]
  // The test home guard pins CCC_E2E_DATA_DIR before every test, and it
  // outranks the registry: each case starts without it, so the data folders
  // come from the registry as on an installed app.
  delete process.env.CCC_E2E_DATA_DIR
  delete process.env.CCC_DEV_DATA_DIR
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
  clock = vi.spyOn(performance, 'now').mockImplementation(() => h.now)
  const logger = await import('../../../src/main/debug-logger')
  vi.mocked(logger.logInfo).mockReset()
  vi.mocked(logger.logWarn).mockReset()
})
afterEach(() => {
  for (const v of VARS) {
    if (saved[v] === undefined) delete process.env[v]
    else process.env[v] = saved[v]
  }
  Object.defineProperty(process, 'platform', hostPlatform)
  clock?.mockRestore()
  clock = null
  vi.resetModules()
})

describe('reg.exe runs with a time limit', () => {
  it('every reg.exe call is given one: 5 s, about a hundred times what reg.exe takes to answer', async () => {
    seed(BRAND, { DataDirectory: REG_DATA })
    seed(INTERMEDIATE, { Theme: 'dark' })
    seed(ORIGINAL, { ResourcesDirectory: REG_RES })
    const { registry } = await load()
    expect(registry.readRegistry('DataDirectory')).toBe(REG_DATA)
    expect(registry.writeRegistry('SourcePath', full('src'))).toBe(true)
    registry.migrateRegistryKeys()
    expect(adds().length).toBeGreaterThan(0)
    expect(deletes()).toHaveLength(1)
    expect(h.calls.map((c) => c.timeout)).toEqual(h.calls.map(() => FIRST))
  })
})

describe('a reg.exe that did not answer is told apart from a value that is not there', () => {
  it('not there: null; no answer: RegistryTimeoutError, after a second try with a longer limit', async () => {
    const { registry } = await load()
    expect(registry.readRegistry('DataDirectory')).toBeNull()

    seed(BRAND, { DataDirectory: REG_DATA })
    h.calls.length = 0
    h.stall = reading
    const err = thrown(() => registry.readRegistry('DataDirectory'))
    expect(err?.name).toBe('RegistryTimeoutError')
    expect(err).toBeInstanceOf(registry.RegistryTimeoutError)
    // The current key twice, the second time with the longer limit, and no
    // legacy key: what the current key holds is not known.
    expect(queried()).toEqual([[BRAND, FIRST], [BRAND, SECOND]])
  })

  it('a first try that does not answer and a second that does: the value', async () => {
    seed(BRAND, { DataDirectory: REG_DATA })
    h.stall = (_args, n) => n === 1
    const { registry } = await load()
    expect(registry.readRegistry('DataDirectory')).toBe(REG_DATA)
    expect(queried()).toEqual([[BRAND, FIRST], [BRAND, SECOND]])
  })

  it('a current key that does not answer is never filled from a legacy key: nothing is written over it', async () => {
    seed(BRAND, { DataDirectory: REG_DATA })
    seed(INTERMEDIATE, { DataDirectory: full('older') })
    h.stall = (args) => reading(args) && args[1] === BRAND
    const { registry } = await load()
    expect(thrown(() => registry.readRegistry('DataDirectory'))?.name).toBe('RegistryTimeoutError')
    expect(adds()).toEqual([])
    expect(h.keys.get(BRAND)?.get('DataDirectory')).toBe(REG_DATA)
  })

  // The export can fail with the key there, and the query that follows is then
  // the call that does not answer.
  // Mutation to prove this can fail: take the RegistryTimeoutError rethrow out
  // of queryKey.
  it('an export that fails and a query that does not answer: never "not set", and no earlier key is taken', async () => {
    seed(BRAND, { DataDirectory: REG_DATA })
    seed(INTERMEDIATE, { DataDirectory: full('older') })
    h.exportFails = (args) => args[1] === BRAND
    h.stall = (args) => args[0] === 'query' && args[1] === BRAND
    const { registry } = await load()
    expect(thrown(() => registry.readRegistry('DataDirectory'))?.name).toBe('RegistryTimeoutError')
    expect(h.calls.map((c) => [c.args[0], c.args[1], c.timeout])).toEqual([
      ['export', BRAND, FIRST], ['query', BRAND, FIRST], ['export', BRAND, SECOND], ['query', BRAND, SECOND],
    ])
    expect(adds()).toEqual([])
    expect(h.keys.get(BRAND)?.get('DataDirectory')).toBe(REG_DATA)
  })

  it("a read that may answer 'absent': one try, and no answer reads as not set, with nothing else asked or written", async () => {
    seed(INTERMEDIATE, { InstallPath: full('older') })
    h.stall = reading
    const { registry, logged } = await load()
    expect(registry.readRegistry('InstallPath', 'absent')).toBeNull()
    expect(queried()).toEqual([[BRAND, FIRST]])
    expect(adds()).toEqual([])
    expect(logged().filter((l) => /InstallPath/.test(l) && /did not answer/.test(l))).toHaveLength(1)
  })

  it('a write that does not answer is not saved (false), and says so', async () => {
    h.stall = (args) => args[0] === 'add'
    const { registry, logged } = await load()
    expect(registry.writeRegistry('SourcePath', full('src'))).toBe(false)
    expect(h.calls).toHaveLength(1)
    expect(logged().filter((l) => /SourcePath/.test(l) && /did not answer/.test(l))).toHaveLength(1)
  })
})

describe('the start-up key migration, on a timeout, writes nothing more, deletes nothing and keeps the original key', () => {
  const stalls: Array<[string, (args: string[]) => boolean]> = [
    ['the first legacy key list', (args) => reading(args) && args[1] === INTERMEDIATE],
    // Read as "not there", this one copied the legacy value over the current one.
    ['the current key check of a value it holds', (args) => reading(args) && args[1] === BRAND],
    ['a copy into the current key', (args) => args[0] === 'add'],
    ['the original key read', (args) => reading(args) && args[1] === ORIGINAL],
  ]
  it.each(stalls)('%s', async (_what, stall) => {
    seed(BRAND, { DataDirectory: REG_DATA })
    seed(INTERMEDIATE, { DataDirectory: full('intermediate'), Theme: 'dark' })
    seed(ORIGINAL, { DataDirectory: full('original'), ResourcesDirectory: REG_RES })
    let stalledAt = 0
    h.stall = (args, n) => {
      if (stalledAt || !stall(args)) return false
      stalledAt = n
      return true
    }
    const { registry, logged } = await load()
    expect(() => registry.migrateRegistryKeys()).not.toThrow()
    expect(stalledAt).toBeGreaterThan(0)
    // The migration stops at the call that did not answer.
    expect(h.calls).toHaveLength(stalledAt)
    expect(deletes()).toEqual([])
    expect(h.keys.get(ORIGINAL)).toEqual(new Map([['DataDirectory', full('original')], ['ResourcesDirectory', REG_RES]]))
    expect(h.keys.get(BRAND)?.get('DataDirectory')).toBe(REG_DATA)
    const skipped = logged().filter((l) => /migration skipped/i.test(l))
    expect(skipped).toHaveLength(1)
    expect(skipped[0]).toMatch(/the original key is kept/)
    expect(logged().filter((l) => /Deleted the original/.test(l))).toEqual([])
  })

  // Read as "not there", the current key would have had the earlier values
  // copied over it and the original key deleted.
  // Mutation to prove this can fail: take the RegistryTimeoutError rethrow out
  // of queryKey.
  it('the current key: an export that fails and a query that does not answer', async () => {
    seed(BRAND, { DataDirectory: REG_DATA })
    seed(INTERMEDIATE, { DataDirectory: full('intermediate'), Theme: 'dark' })
    seed(ORIGINAL, { DataDirectory: full('original'), ResourcesDirectory: REG_RES })
    h.exportFails = (args) => args[1] === BRAND
    h.stall = (args) => args[0] === 'query' && args[1] === BRAND
    const { registry, logged } = await load()
    expect(() => registry.migrateRegistryKeys()).not.toThrow()
    expect(adds()).toEqual([])
    expect(deletes()).toEqual([])
    expect(h.keys.get(BRAND)).toEqual(new Map([['DataDirectory', REG_DATA]]))
    expect(logged().filter((l) => /migration skipped/i.test(l))).toHaveLength(1)
  })

  it('the delete itself: reg.exe may have finished it before it was stopped, so the line does not say the key is kept', async () => {
    seed(BRAND, { DataDirectory: REG_DATA })
    seed(ORIGINAL, { ResourcesDirectory: REG_RES })
    h.stall = (args) => args[0] === 'delete'
    const { registry, logged } = await load()
    expect(() => registry.migrateRegistryKeys()).not.toThrow()
    // Every value was copied before the delete was asked.
    expect(h.keys.get(BRAND)).toEqual(new Map([['DataDirectory', REG_DATA], ['ResourcesDirectory', REG_RES]]))
    expect(deletes()).toHaveLength(1)
    const skipped = logged().filter((l) => /migration skipped/i.test(l))
    expect(skipped).toHaveLength(1)
    expect(skipped[0]).toMatch(/whether the original key was deleted is not known/)
    expect(skipped[0]).not.toMatch(/the original key is kept/)
  })
})

describe('the data and resources folders: a registry that does not answer is never read as "not set"', () => {
  it('the data folder: no default folder, no first-run setup, and the start is told why', async () => {
    seed(BRAND, { DataDirectory: REG_DATA, ResourcesDirectory: REG_RES })
    h.stall = reading
    const { paths, registry } = await load()
    const err = thrown(() => paths.getDataDirectory())
    expect(err?.name).toBe('RegistryTimeoutError')
    expect(err).toBeInstanceOf(registry.RegistryTimeoutError)
    expect(queried()).toEqual([[BRAND, FIRST], [BRAND, SECOND]])
    // isSetupComplete (src/main/ipc/setup-handlers.ts) is getDataDirectory(),
    // then isDataDirFromRegistry(): it throws here, and never answers the
    // false that shows first-run setup.
    expect(thrown(() => { paths.getDataDirectory(); return paths.isDataDirFromRegistry() })?.name).toBe('RegistryTimeoutError')
    // The resources folder is not read as the data folder's either.
    expect(thrown(() => paths.getResourcesDirectory())?.name).toBe('RegistryTimeoutError')
    // The start's check names the registry.
    expect(paths.dataFoldersUnreadable()).toMatch(/registry/i)
    // Kept for the run: no later ask waits on reg.exe again.
    expect(h.calls).toHaveLength(2)
    expect(adds()).toEqual([])
    expect(deletes()).toEqual([])
  })

  // 2.1.3-beta.43: both folders are values of one key, answered by its one read, so a registry that stops answering
  // after it changes neither.
  it('the resources folder alone: its own value from the one read, never the data folder\'s', async () => {
    seed(BRAND, { DataDirectory: REG_DATA, ResourcesDirectory: REG_RES })
    // The key is read once; every call after it does not answer.
    h.stall = (_args, n) => n >= 2
    const { paths } = await load()
    expect(paths.getDataDirectory()).toBe(REG_DATA)
    expect(paths.getResourcesDirectory()).toBe(REG_RES)
    expect(paths.dataFoldersUnreadable()).toBeNull()
    expect(h.calls).toHaveLength(1)
  })

  it('a second try that answers: the registry\'s folders, and the start goes on', async () => {
    seed(BRAND, { DataDirectory: REG_DATA, ResourcesDirectory: REG_RES })
    h.stall = (_args, n) => n === 1
    const { paths } = await load()
    expect(paths.dataFoldersUnreadable()).toBeNull()
    expect(paths.getDataDirectory()).toBe(REG_DATA)
    expect(paths.isDataDirFromRegistry()).toBe(true)
    expect(paths.getResourcesDirectory()).toBe(REG_RES)
  })

  // The app log finds its own folder through getDataDirectory (debug-logger.ts
  // getStream: a throw there is console-only for that line), and registry.ts
  // writes a line when a call does not answer: so a log line can be asked for
  // from inside the very folder read that is waiting on reg.exe.
  const logAsksForFolder = (logger: typeof import('../../../src/main/debug-logger'), paths: typeof import('../../../src/main/data-paths')) => {
    const line = () => { try { paths.getDataDirectory() } catch { /* console only, as the logger does */ } }
    vi.mocked(logger.logWarn).mockImplementation(line)
    vi.mocked(logger.logInfo).mockImplementation(line)
  }

  it('a log line asked for while the folder read waits does not read the folder again: 5 s and 15 s, once', async () => {
    seed(BRAND, { DataDirectory: REG_DATA, ResourcesDirectory: REG_RES })
    h.stall = reading
    const { paths, logger } = await load()
    logAsksForFolder(logger, paths)
    expect(thrown(() => paths.getDataDirectory())?.name).toBe('RegistryTimeoutError')
    // Not 5 + 20 + 15 s: the line's own read of the folder is not made.
    expect(queried()).toEqual([[BRAND, FIRST], [BRAND, SECOND]])
    expect(paths.dataFoldersUnreadable()).toMatch(/registry/i)
    expect(h.calls).toHaveLength(2)
  })

  it('a first try that does not answer, a log line, and a second that does: the folders resolve, none left unreadable', async () => {
    seed(BRAND, { DataDirectory: REG_DATA, ResourcesDirectory: REG_RES })
    h.stall = (_args, n) => n === 1
    const { paths, logger } = await load()
    logAsksForFolder(logger, paths)
    expect(paths.getDataDirectory()).toBe(REG_DATA)
    expect(queried()).toEqual([[BRAND, FIRST], [BRAND, SECOND]])
    expect(paths.getResourcesDirectory()).toBe(REG_RES)
    expect(paths.dataFoldersUnreadable()).toBeNull()
  })

  it('a registry that answers "not there" still gives first-run setup, as on a new install', async () => {
    const { paths } = await load()
    expect(paths.dataFoldersUnreadable()).toBeNull()
    expect(typeof paths.getDataDirectory()).toBe('string')
    expect(paths.isDataDirFromRegistry()).toBe(false)
  })
})

describe('the update watcher\'s source and install folders: no answer reads as not set, after one try', () => {
  it('the source and install folders read as not set, and nothing throws', async () => {
    h.stall = reading
    const { watcher } = await load()
    expect(watcher.getInstallPath()).toBe('')
    expect(watcher.getProjectRootPath()).toBe('')
    expect(queried()).toEqual([[BRAND, FIRST], [BRAND, FIRST]])
    expect(adds()).toEqual([])
  })

  it('its data folder read stays strict: no answer is never "not set"', async () => {
    h.stall = reading
    const { watcher } = await load()
    expect(thrown(() => watcher.getDataDirectoryFromRegistry())?.name).toBe('RegistryTimeoutError')
  })
})

describe('a slow reg.exe call is logged with its time', () => {
  it('over 1 s: one line with the call and its time; never a value written', async () => {
    seed(BRAND, { DataDirectory: REG_DATA })
    h.callMs = 1_500
    const { registry, logged } = await load()
    expect(registry.readRegistry('DataDirectory')).toBe(REG_DATA)
    expect(registry.writeRegistry('SourcePath', full('a-private-folder'))).toBe(true)
    const slow = logged().filter((l) => /took \d+ ms/.test(l))
    expect(slow).toHaveLength(2)
    expect(slow[0]).toContain(`reg.exe export ${BRAND} took 1500 ms`)
    expect(slow[1]).toContain(`reg.exe add ${BRAND} /v SourcePath took 1500 ms`)
    expect(logged().filter((l) => l.includes('a-private-folder'))).toEqual([])
  })

  it('at 1 s or under: no line', async () => {
    seed(BRAND, { DataDirectory: REG_DATA })
    h.callMs = 1_000
    const { registry, logged } = await load()
    expect(registry.readRegistry('DataDirectory')).toBe(REG_DATA)
    expect(logged().filter((l) => /took \d+ ms/.test(l))).toEqual([])
  })

  it('a log line that reads the registry again (the app log finds its folder there) logs no line of its own', async () => {
    seed(BRAND, { DataDirectory: REG_DATA })
    h.callMs = 1_500
    const { registry, logger } = await load()
    vi.mocked(logger.logWarn).mockImplementation(() => { registry.readRegistry('DataDirectory') })
    vi.mocked(logger.logInfo).mockImplementation(() => { registry.readRegistry('DataDirectory') })
    expect(registry.readRegistry('GitHubRepo')).toBeNull()
    // The read of GitHubRepo: the current key's export, then an export and a
    // query of each legacy key that is not there, each slow and logged once;
    // each log line reads the data folder once (one export), slow too, not
    // logged.
    expect(h.calls.length).toBeLessThanOrEqual(10)
  })
})
