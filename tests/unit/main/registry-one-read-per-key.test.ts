// 2.1.3-beta.43 (OPT40 PR 5): a key is read from the registry once in a run, and that one read answers every value of
// it, so a start runs reg.exe for the keys it needs and not once for each value. A write is seen by the next read, a
// write that failed leaves nothing kept, and only an export is kept: a key that is not there, what reg.exe printed and
// a read that failed are asked again. reg.exe is never started: child_process is a fake that keeps its keys in memory.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { answerRegExport } from '../../helpers/reg-export'
import indexSource from '../../../src/main/index.ts?raw'

const h = vi.hoisted(() => ({
  keys: new Map<string, Map<string, string>>(),
  calls: [] as string[][],
  exportFails: false,
  addFails: false,
  timesOut: 0,
}))

vi.mock('child_process', () => ({
  execFileSync: (_file: string, args: string[]) => {
    h.calls.push([...args])
    if (h.timesOut > 0) { h.timesOut--; throw Object.assign(new Error('spawnSync reg.exe ETIMEDOUT'), { code: 'ETIMEDOUT' }) }
    const [verb, key] = args
    const values = h.keys.get(key)
    const gone = (): never => { throw new Error('ERROR: The system was unable to find the specified registry key or value.') }
    if (verb === 'export') { if (h.exportFails) gone(); return answerRegExport(args, h.keys) }
    if (verb === 'query') {
      if (!values || values.size === 0) gone()
      return `\r\n${key}\r\n${[...values!].map(([n, v]) => `    ${n}    REG_SZ    ${v}\r\n`).join('')}\r\n`
    }
    if (verb === 'add') {
      if (h.addFails) throw new Error('ERROR: Access is denied.')
      if (!values) h.keys.set(key, new Map())
      h.keys.get(key)!.set(args[args.indexOf('/v') + 1], args[args.indexOf('/d') + 1])
      return 'The operation completed successfully.\r\n'
    }
    if (verb === 'delete') { if (!values) gone(); h.keys.delete(key); return 'The operation completed successfully.\r\n' }
    throw new Error(`unexpected reg.exe call: ${args.join(' ')}`)
  },
}))
vi.mock('../../../src/main/windows-programs', () => ({ systemTool: (rel: string) => `C:\\Windows\\System32\\${rel}` }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { readRegistry, writeRegistry, migrateRegistryKeys, _registryKeyForTest } = await import('../../../src/main/registry')

const ORIGINAL = 'HKCU\\Software\\Claude Conductor'
const INTERMEDIATE = 'HKCU\\Software\\Claude Command Center'
const BRAND = 'HKCU\\Software\\AI Code Conductor'
const hostPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!

const seed = (key: string, values: Record<string, string>): void => { h.keys.set(key, new Map(Object.entries(values))) }
const verbs = (): string[] => h.calls.map((c) => `${c[0]} ${c[1]}`)
/** What a packaged start reads, in its order: the migration, the two folders, the install folder and the updater's setting. */
function start(): Array<string | null> {
  migrateRegistryKeys()
  return [readRegistry('DataDirectory'), readRegistry('ResourcesDirectory'), readRegistry('SourcePath', 'absent'), readRegistry('InstallPath', 'absent'), readRegistry('GitHubRepo')]
}

beforeEach(() => {
  _registryKeyForTest.forgetMissing()
  h.keys.clear()
  h.calls.length = 0
  h.exportFails = false
  h.addFails = false
  h.timesOut = 0
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
})
afterEach(() => { Object.defineProperty(process, 'platform', hostPlatform) })

describe('one read of a registry key in a run', () => {
  it('a start of an install with no earlier key runs reg.exe five times: each earlier key asked for once, the current key read once', () => {
    seed(BRAND, { DataDirectory: 'D:\\data', ResourcesDirectory: 'D:\\res', InstallPath: 'C:\\app' })
    expect(start()).toEqual(['D:\\data', 'D:\\res', null, 'C:\\app', null])
    expect(verbs()).toEqual([`export ${INTERMEDIATE}`, `query ${INTERMEDIATE}`, `export ${ORIGINAL}`, `query ${ORIGINAL}`, `export ${BRAND}`])
  })

  it('every value of the current key, one that is not there too, comes from that one read', () => {
    seed(BRAND, { DataDirectory: 'D:\\data' })
    for (let i = 0; i < 5; i++) { expect(readRegistry('DataDirectory')).toBe('D:\\data'); expect(readRegistry('datadirectory')).toBe('D:\\data') }
    expect(verbs()).toEqual([`export ${BRAND}`])
    expect(readRegistry('SourcePath', 'absent')).toBeNull()
    expect(readRegistry('SourcePath', 'absent')).toBeNull()
    // The two earlier keys are asked for once each, and never again.
    expect(verbs()).toEqual([`export ${BRAND}`, `export ${INTERMEDIATE}`, `query ${INTERMEDIATE}`, `export ${ORIGINAL}`, `query ${ORIGINAL}`])
  })

  it('a write is seen by the next read, with no further reg.exe', () => {
    seed(BRAND, { GitHubRepo: 'old' })
    expect(readRegistry('GitHubRepo')).toBe('old')
    expect(writeRegistry('GitHubRepo', 'new')).toBe(true)
    h.calls.length = 0
    expect(readRegistry('GitHubRepo')).toBe('new')
    expect(writeRegistry('SourcePath', '  D:\\src  ')).toBe(true)
    expect(readRegistry('SourcePath')).toBe('D:\\src')
    expect(verbs()).toEqual([`add ${BRAND}`])
  })

  it('a write that failed leaves nothing kept: the next read asks the registry', () => {
    seed(BRAND, { GitHubRepo: 'old' })
    expect(readRegistry('GitHubRepo')).toBe('old')
    h.addFails = true
    expect(writeRegistry('GitHubRepo', 'new')).toBe(false)
    h.keys.get(BRAND)!.set('GitHubRepo', 'what is there now')
    h.calls.length = 0
    expect(readRegistry('GitHubRepo')).toBe('what is there now')
    expect(verbs()).toEqual([`export ${BRAND}`])
  })

  it('a write that did not answer leaves nothing kept either', () => {
    seed(BRAND, { GitHubRepo: 'old' })
    expect(readRegistry('GitHubRepo')).toBe('old')
    h.timesOut = 1
    expect(writeRegistry('GitHubRepo', 'new')).toBe(false)
    h.calls.length = 0
    expect(readRegistry('GitHubRepo')).toBe('old')
    expect(verbs()).toEqual([`export ${BRAND}`])
  })

  it('what reg.exe printed is not kept: a key whose export failed is asked again', () => {
    seed(BRAND, { DataDirectory: 'D:\\data' })
    h.exportFails = true
    expect(readRegistry('DataDirectory')).toBe('D:\\data')
    expect(readRegistry('DataDirectory')).toBe('D:\\data')
    expect(verbs()).toEqual([`export ${BRAND}`, `query ${BRAND}`, `export ${BRAND}`, `query ${BRAND}`])
  })

  it('a current key that is not there yet is asked again: an install that writes it later is seen', () => {
    expect(readRegistry('DataDirectory')).toBeNull()
    seed(BRAND, { DataDirectory: 'D:\\data' })
    expect(readRegistry('DataDirectory')).toBe('D:\\data')
  })

  it('a read that did not answer is not kept', () => {
    seed(BRAND, { DataDirectory: 'D:\\data' })
    h.timesOut = 1
    expect(readRegistry('DataDirectory', 'absent')).toBeNull()
    expect(readRegistry('DataDirectory', 'absent')).toBe('D:\\data')
  })

  it('a value of an earlier key is still found, copied forward and then answered from what was kept', () => {
    seed(BRAND, { ResourcesDirectory: 'D:\\res' })
    seed(INTERMEDIATE, { DataDirectory: 'D:\\old data' })
    expect(readRegistry('DataDirectory')).toBe('D:\\old data')
    h.calls.length = 0
    expect(readRegistry('DataDirectory')).toBe('D:\\old data')
    expect(h.calls).toEqual([])
  })

  it('the migration leaves what it copied readable, and the deleted original key is not answered from what was kept', () => {
    seed(ORIGINAL, { DataDirectory: 'D:\\oldest' })
    migrateRegistryKeys()
    expect(h.keys.has(ORIGINAL)).toBe(false)
    h.calls.length = 0
    expect(readRegistry('DataDirectory')).toBe('D:\\oldest')
    expect(_registryKeyForTest.read('Software\\Claude Conductor', 'DataDirectory')).toBeNull()
    expect(verbs()).toEqual([`export ${BRAND}`, `export ${ORIGINAL}`, `query ${ORIGINAL}`])
  })
})

describe('a packaged start never asks for the source folder', () => {
  it('main asks for the project root inside its dev branch alone', () => {
    const src = indexSource.replace(/\r\n/g, '\n')
    expect(src.includes('if (!isPackagedApp()) {\n      const projectRoot = getProjectRootPath()\n')).toBe(true)
    expect(src.split('getProjectRootPath()').length - 1).toBe(1)
  })
})
