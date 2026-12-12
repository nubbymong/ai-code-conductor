/**
 * Command buttons v1 (PART 1.5, ADR-040): the one new read. This computer's
 * partner of a session that runs on another machine starts in the home
 * folder, and its header names that folder. The renderer cannot read it, so
 * main answers it: one invoke, no argument, the app's own window only (the
 * sender rule paste-handlers.ts uses). It tells the renderer the account's
 * folder; nothing else.
 */
import { describe, it, expect, vi } from 'vitest'
import { homedir } from 'node:os'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  exposed: {} as Record<string, any>,
  invoke: vi.fn(async () => undefined),
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
  app: { getVersion: () => '9.9.9-test' },
  contextBridge: { exposeInMainWorld: (name: string, api: unknown) => { h.exposed[name] = api } },
  ipcRenderer: { invoke: h.invoke, send: vi.fn(), on: vi.fn(), removeListener: vi.fn(), once: vi.fn(), off: vi.fn(), sendSync: vi.fn() },
}))

const { IPC } = await import('../../../src/shared/ipc-channels')
const { registerAppHomeHandlers } = await import('../../../src/main/ipc/app-home-handlers')

const mainFrame = { id: 'top' }
const webContents = { mainFrame }
const win = { isDestroyed: () => false, webContents }
registerAppHomeHandlers(() => win as never)
const fromApp = { sender: webContents, senderFrame: mainFrame }

describe('app:homeDir', () => {
  it('is its own channel', () => {
    expect(IPC.APP_HOME_DIR).toBe('app:homeDir')
    expect(typeof h.handlers.get(IPC.APP_HOME_DIR)).toBe('function')
  })

  it("answers this computer's home folder to the app's window", async () => {
    expect(await h.handlers.get(IPC.APP_HOME_DIR)!(fromApp)).toBe(homedir())
  })

  it('refuses another sender, a frame inside the window, and a window that is gone', async () => {
    const ask = h.handlers.get(IPC.APP_HOME_DIR)!
    expect(await ask({ sender: {}, senderFrame: mainFrame })).toBeNull()
    expect(await ask({ sender: webContents, senderFrame: { id: 'child' } })).toBeNull()
    const gone = new Map<string, (...a: unknown[]) => unknown>()
    const real = h.handlers
    h.handlers = gone
    registerAppHomeHandlers(() => null)
    expect(await gone.get(IPC.APP_HOME_DIR)!(fromApp)).toBeNull()
    h.handlers = real
  })

  it('takes no argument: a call that sends one is refused', async () => {
    const ask = h.handlers.get(IPC.APP_HOME_DIR)!
    expect(await ask(fromApp, 'C:/elsewhere')).toBeNull()
    expect(await ask(fromApp, undefined)).toBeNull()
  })

  it('the preload bridge invokes exactly that channel, with nothing', async () => {
    await import('../../../src/preload/index')
    const api = h.exposed.electronAPI as { appHomeDir: () => Promise<unknown> }
    h.invoke.mockClear()
    await api.appHomeDir()
    expect(h.invoke).toHaveBeenCalledTimes(1)
    expect(h.invoke).toHaveBeenCalledWith(IPC.APP_HOME_DIR)
  })
})
