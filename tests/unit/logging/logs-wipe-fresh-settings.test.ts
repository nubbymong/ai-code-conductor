/**
 * FRZ39: the wipe clears two settings keys by reading settings.json, dropping
 * them and writing it back. The main process now answers readConfig('settings')
 * from memory (config-kept.ts), a copy that can be a few seconds behind a change
 * made outside the app; written back, that copy would undo the change. So the
 * clear reads the file itself (`fresh`). The default deps are used, on a folder
 * that has nothing to delete, so nothing real is touched.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'os'
import { mkdtempSync } from 'fs'

const h = vi.hoisted(() => ({ dir: '' }))
vi.mock('../../../src/main/data-paths', () => ({
  getDataDirectory: () => h.dir,
  getResourcesDirectory: () => h.dir,
}))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: vi.fn(),
  writeConfig: vi.fn(() => true),
}))

import { executeWipe } from '../../../src/main/logging/logs-wipe'
import { readConfig, writeConfig } from '../../../src/main/config-manager'

beforeEach(() => {
  h.dir = mkdtempSync(join(tmpdir(), 'wipe-fresh-'))
  vi.mocked(readConfig).mockReset()
  vi.mocked(writeConfig).mockClear()
})

describe('executeWipe with its default deps', () => {
  it('reads the settings file itself before it writes them back without the two keys', () => {
    vi.mocked(readConfig).mockReturnValue({ theme: 'dark', legacyLogsMigrated: true, legacyLogsSurfacingSeen: true })
    const result = executeWipe()
    expect(result.clearedKeys).toEqual(['legacyLogsMigrated', 'legacyLogsSurfacingSeen'])
    // The read that feeds the write is the fresh one.
    const writes = vi.mocked(readConfig).mock.calls.filter((c) => (c[1] as { fresh?: boolean } | undefined)?.fresh === true)
    expect(writes.length).toBe(1)
    expect(vi.mocked(writeConfig)).toHaveBeenCalledWith('settings', { theme: 'dark' })
  })
})
