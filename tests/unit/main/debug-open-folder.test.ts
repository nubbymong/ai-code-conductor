// Settings, App log, "Open logs folder": debug:openFolder answers the app's own window, takes no
// argument and opens the folder main names. Electron's ipcMain and shell are mocked.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = new Map<string, (e: unknown, ...args: unknown[]) => Promise<unknown>>()
const openPath = vi.fn(async (_path: string) => '')
vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn((channel: string, fn: (e: unknown, ...a: unknown[]) => Promise<unknown>) => { handlers.set(channel, fn) }), on: vi.fn() },
  shell: { openPath: (path: string) => openPath(path) },
}))
vi.mock('../../../src/main/debug-logger', () => ({ getLogDir: () => 'the-logs-folder', logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { registerDebugHandlers } = await import('../../../src/main/ipc/debug-handlers')

const mainFrame = { id: 'top' }
const webContents = { mainFrame }
let destroyed = false
registerDebugHandlers(() => ({ isDestroyed: () => destroyed, webContents }) as never)
const open = (e: unknown, ...args: unknown[]) => handlers.get('debug:openFolder')!(e, ...args)

beforeEach(() => { openPath.mockClear(); destroyed = false })

describe('debug:openFolder', () => {
  it('registers the one channel', () => {
    expect([...handlers.keys()]).toEqual(['debug:openFolder'])
  })

  it('the app\'s window: the logs folder is opened, whatever else is sent', async () => {
    await expect(open({ sender: webContents, senderFrame: mainFrame }, 'C:/elsewhere')).resolves.toBe('the-logs-folder')
    expect(openPath.mock.calls).toEqual([['the-logs-folder']])
  })

  it('anyone else is refused, and nothing is opened', async () => {
    await expect(open({ sender: { mainFrame }, senderFrame: mainFrame })).rejects.toThrow('not accepted')
    await expect(open({ sender: webContents, senderFrame: { id: 'child' } })).rejects.toThrow('not accepted')
    await expect(open({ sender: webContents, senderFrame: null })).rejects.toThrow('not accepted')
    destroyed = true
    await expect(open({ sender: webContents, senderFrame: mainFrame })).rejects.toThrow('not accepted')
    expect(openPath).not.toHaveBeenCalled()
  })
})
