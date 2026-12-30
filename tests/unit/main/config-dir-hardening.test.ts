// CONFIG made readable by this user alone (config-manager.ts ensureConfigDir
// and proveConfigDirOffThread): where that does not take, one line of the log
// names the folder, once a run, and everything goes on. The call that sets the
// rights is a stand-in; nothing is changed on this computer.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { MOCK_RESOURCES } from '../../helpers/test-tmp'

const h = vi.hoisted(() => ({ forWrite: true, offThread: true, warned: [] as string[] }))
vi.mock('../../../src/main/account-profiles', () => ({
  atomicWriteSecure: vi.fn(),
  mkdirSecure: vi.fn(),
  hardenCredentialDir: vi.fn(() => true),
  hardenCredentialDirForWrite: vi.fn(() => h.forWrite),
  hardenCredentialDirOffThread: vi.fn(async () => h.offThread),
  hardenCredentialFile: vi.fn(),
}))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: () => {},
  logError: () => {},
  logWarn: (line: string) => { h.warned.push(line) },
}))

const SAID = '[config-manager] the CONFIG folder could not be made readable by this user alone'

async function load() {
  vi.resetModules()
  return import('../../../src/main/config-manager')
}

beforeEach(() => {
  h.forWrite = true
  h.offThread = true
  h.warned.length = 0
  mkdirSync(join(MOCK_RESOURCES, 'CONFIG'), { recursive: true })
})

describe('a CONFIG folder that could not be made this user\'s alone', () => {
  // Mutation to prove this can fail: drop the line, or say it at every call.
  it('is named once, whichever look found it, and the write goes on', async () => {
    h.forWrite = false
    h.offThread = false
    const config = await load()
    expect(() => config.ensureConfigDir()).not.toThrow()
    config.ensureConfigDir()
    await config.proveConfigDirOffThread()
    expect(h.warned).toEqual([SAID])
  })

  it('is named by the look beside the start too', async () => {
    h.offThread = false
    const config = await load()
    expect(await config.proveConfigDirOffThread()).toBe(false)
    expect(h.warned).toEqual([SAID])
  })

  it('says nothing where it took', async () => {
    const config = await load()
    config.ensureConfigDir()
    expect(await config.proveConfigDirOffThread()).toBe(true)
    expect(h.warned).toEqual([])
  })
})
