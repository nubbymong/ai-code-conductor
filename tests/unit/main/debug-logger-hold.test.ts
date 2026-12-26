// The app log while the data folder is moved at a start (src/main/debug-logger.ts holdLogFile, releaseLogFile): nothing
// is written to a file in between, and what was said is written in the folder there is afterwards.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type * as DebugLogger from '../../../src/main/debug-logger'

vi.unmock('../../../src/main/debug-logger')

let folder: string
vi.mock('../../../src/main/data-paths', () => ({ getDataDirectory: () => folder }))

const logOf = (dir: string): string => {
  const file = path.join(dir, 'debug', 'app.log')
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
}
const settled = (): Promise<void> => new Promise((r) => setTimeout(r, 200))

describe('the app log while the data folder is moved', () => {
  let mod: typeof DebugLogger
  let root: string

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-log-hold-'))
    folder = path.join(root, 'from')
    vi.resetModules()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    mod = await import('../../../src/main/debug-logger')
  })
  afterEach(() => {
    mod.closeDebugLogger()
    vi.restoreAllMocks()
    try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* best effort */ }
  })

  it('lets the file go, writes nothing until it is released, and then writes in the folder there is', async () => {
    const old = folder
    mod.logInfo('[setup] before the move')
    await mod.holdLogFile()
    const before = logOf(old)
    expect(before).toContain('before the move')

    mod.logInfo('[setup] during the move')
    await settled()
    expect(logOf(old)).toBe(before)

    folder = path.join(root, 'to')
    mod.releaseLogFile()
    mod.logInfo('[setup] after the move')
    await settled()

    expect(logOf(old)).toBe(before)
    const now = logOf(folder)
    expect(now.indexOf('during the move')).toBeGreaterThanOrEqual(0)
    expect(now.indexOf('after the move')).toBeGreaterThan(now.indexOf('during the move'))
  })

  it('makes no file when nothing had been written before the hold', async () => {
    await mod.holdLogFile()
    mod.logInfo('[setup] during the move')
    await settled()
    expect(fs.existsSync(folder)).toBe(false)
  })
})
