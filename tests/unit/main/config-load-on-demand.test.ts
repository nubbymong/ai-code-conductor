/**
 * 2.1.3-beta.43: the saved drawings (excalidraw.json) are not part of the start's bulk load. `config:load` reads one of the keys read on
 * demand, and only those, and says when the file could not be read, as the bulk load did.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const h = vi.hoisted(() => ({ dir: '', handlers: {} as Record<string, (e: unknown, ...args: unknown[]) => unknown> }))
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, fn: (e: unknown, ...args: unknown[]) => unknown) => { h.handlers[channel] = fn } } }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.dir }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/tokenomics/tokenomics-service', () => ({ refreshTokenomicsConfigs: vi.fn() }))
vi.mock('../../../src/main/credential-store', () => ({ deleteCredential: vi.fn() }))
// The folder hardening changes access lists (a host's own folders): stood in for, so this runs anywhere.
vi.mock('../../../src/main/account-profiles', () => ({
  atomicWriteSecure: vi.fn(),
  mkdirSecure: (d: string) => mkdirSync(d, { recursive: true }),
  hardenCredentialDir: vi.fn(),
  hardenCredentialDirForWrite: vi.fn(() => true),
  hardenCredentialDirOffThread: vi.fn(async () => true),
  hardenCredentialFile: vi.fn(),
}))

const { loadAllConfig } = await import('../../../src/main/config-manager')
const { registerConfigHandlers } = await import('../../../src/main/ipc/config-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')

const SCENE = { bySessionId: { s1: { drawings: [{ id: 'd1', name: 'Untitled 1' }], activeDrawingId: 'd1' } } }
const made: string[] = []
beforeEach(() => {
  h.dir = mkdtempSync(join(tmpdir(), 'cfg-on-demand-'))
  made.push(h.dir)
  mkdirSync(join(h.dir, 'CONFIG'), { recursive: true })
  h.handlers = {}
  registerConfigHandlers()
})
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })

const write = (name: string, text: string): void => writeFileSync(join(h.dir, 'CONFIG', name), text)
const load = (key: unknown): Promise<unknown> => Promise.resolve(h.handlers[IPC.CONFIG_LOAD]({}, key))

describe('the drawings are read on demand', () => {
  it('the start\'s bulk load leaves them out, whatever the file holds', () => {
    write('excalidraw.json', '{ not json')
    const loaded = loadAllConfig()
    expect(loaded.data).not.toHaveProperty('excalidraw')
    expect(loaded.failedKeys).not.toContain('excalidraw')
    expect(loaded.needsMigration).toBe(false)
  })

  it('config:load reads them', async () => {
    write('excalidraw.json', JSON.stringify(SCENE))
    expect(await load('excalidraw')).toEqual({ value: SCENE, failed: false })
  })

  it('a file that is not there is no drawings, and not a failed read', async () => {
    expect(await load('excalidraw')).toEqual({ value: null, failed: false })
  })

  it('a file that will not parse is a failed read, and is left where it is', async () => {
    write('excalidraw.json', '{ not json')
    expect(await load('excalidraw')).toEqual({ value: null, failed: true })
    expect(await load('excalidraw')).toEqual({ value: null, failed: true })
  })

  it('config:load answers no other key, secret or not', async () => {
    write('commands.json', '[]')
    write('conductor-secret.json', '{"secret":"x"}')
    for (const key of ['commands', 'conductorSecret', 'sshCredentials', 'excalidraw.json', '../x', 42, undefined]) {
      expect(await load(key), String(key)).toEqual({ value: null, failed: true })
    }
  })
})
