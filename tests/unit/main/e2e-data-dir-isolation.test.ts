/**
 * CCC_E2E_DATA_DIR keeps the debug logger off the machine's real app data: with
 * the variable set, app.log resolves under it and the registry is never read.
 * The end-to-end tests set it, and so did the live SSH matrix's harness until
 * that pack was deleted (2.1.3-beta.40; before the variable, every live run
 * appended to the real `AI Code Conductor/debug/app.log`).
 *
 * This pins the mechanism, with the REAL debug logger and the REAL data-paths:
 * with the variable set, app.log resolves under it and the registry is never
 * read; without it, the logger goes to the installed app's data folder. No file
 * is written and no process is spawned: fs and the registry are stubbed and
 * only record.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { join } from 'path'

vi.unmock('../../../src/main/debug-logger')

const h = vi.hoisted(() => ({ opened: [] as string[], registryReads: [] as string[] }))

vi.mock('fs', async () => {
  const actual = await vi.importActual<typeof import('fs')>('fs')
  return {
    ...actual,
    existsSync: () => true,
    mkdirSync: vi.fn(),
    statSync: () => ({ size: 0 }),
    renameSync: vi.fn(),
    unlinkSync: vi.fn(),
    openSync: (p: unknown) => { h.opened.push(String(p)); return 1 },
    createWriteStream: () => ({ write: () => true, end: vi.fn(), on: vi.fn(), destroyed: false }),
  }
})
vi.mock('../../../src/main/registry', () => ({
  readRegistry: (name: string) => { h.registryReads.push(name); return null },
  writeRegistry: vi.fn(),
  migrateRegistryKeys: vi.fn(),
}))

const E2E_DIR = join(process.platform === 'win32' ? 'C:\\ccc-e2e-data-test' : '/ccc-e2e-data-test', 'run-1')
const OLD_E2E = process.env.CCC_E2E_DATA_DIR
const OLD_DEV = process.env.CCC_DEV_DATA_DIR

afterEach(() => {
  if (OLD_E2E === undefined) delete process.env.CCC_E2E_DATA_DIR
  else process.env.CCC_E2E_DATA_DIR = OLD_E2E
  if (OLD_DEV === undefined) delete process.env.CCC_DEV_DATA_DIR
  else process.env.CCC_DEV_DATA_DIR = OLD_DEV
  h.opened.length = 0
  h.registryReads.length = 0
  vi.resetModules()
})

async function logOneLine(): Promise<void> {
  vi.resetModules()
  const { logInfo, closeDebugLogger } = await import('../../../src/main/debug-logger')
  logInfo('[data-dir-test] one line')
  closeDebugLogger()
}

describe('the data-dir isolation (CCC_E2E_DATA_DIR)', () => {
  it('with the variable set, the real logger opens app.log under it and never reads the registry', async () => {
    delete process.env.CCC_DEV_DATA_DIR
    process.env.CCC_E2E_DATA_DIR = E2E_DIR
    await logOneLine()
    // getDataDirectory logs its own choice, so the first write opens the file
    // from inside that nested call too: every open, however many, is this path.
    expect(h.opened.length).toBeGreaterThan(0)
    for (const p of h.opened) expect(p).toBe(join(E2E_DIR, 'debug', 'app.log'))
    expect(h.registryReads).toEqual([])
  })

  it('without it, the logger resolves the installed app`s data folder (what a run does without the variable)', async () => {
    delete process.env.CCC_DEV_DATA_DIR
    delete process.env.CCC_E2E_DATA_DIR
    await logOneLine()
    expect(h.registryReads).toContain('DataDirectory')
    expect(h.opened.length).toBeGreaterThan(0)
    for (const p of h.opened) {
      expect(p.startsWith(E2E_DIR)).toBe(false)
      expect(p.endsWith(join('debug', 'app.log'))).toBe(true)
    }
  })
})
