import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 2.1.3-beta.43 (lane WEBS43): the window asks for this computer's key store
 * before it shows a page of the built-in browser. The channel answers the app's
 * own window, its main frame only, and anyone else is told no without the key
 * store being asked.
 */

const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (e: unknown, ...args: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  BrowserWindow: class {},
  shell: {},
}))
vi.mock('../../src/main/webview-manager', () => ({ sweepLeftoverWebviewProfiles: async () => 0 }))
vi.mock('../../src/main/session-state', () => ({ readSavedTabIds: async () => [] }))
vi.mock('../../src/main/account-web/account-pane', () => ({ closeAccountPane: vi.fn(), closeAllAccountPanes: vi.fn() }))
vi.mock('../../src/main/ipc/terminal-link-handlers', () => ({ ownAddressOfAnotherMachine: () => false }))
const door = vi.hoisted(() => ({ open: true, asked: 0 }))
vi.mock('../../src/main/browser-store/door', () => ({ openKeyDoor: async () => { door.asked++; return door.open }, keyDoorOpen: () => false }))

const { registerWebviewHandlers } = await import('../../src/main/ipc/webview-handlers')
const { IPC } = await import('../../src/shared/ipc-channels')

const mainFrame = {}
const webContents = { mainFrame }
const win = { isDestroyed: () => false, webContents }
const ask = (event: unknown) => handlers.get(IPC.BROWSER_STORE_ASK)!(event)

beforeEach(() => {
  handlers.clear()
  Object.assign(door, { open: true, asked: 0 })
  registerWebviewHandlers(() => win as never)
})

describe('browserStore:ask', () => {
  it("answers the app window with the door's answer", async () => {
    expect(await ask({ sender: webContents, senderFrame: mainFrame })).toBe(true)
    door.open = false
    expect(await ask({ sender: webContents, senderFrame: mainFrame })).toBe(false)
    expect(door.asked).toBe(2)
  })

  it('answers no to anyone else, and asks nothing', async () => {
    expect(await ask({ sender: {}, senderFrame: mainFrame })).toBe(false)
    expect(await ask({ sender: webContents, senderFrame: {} })).toBe(false)
    expect(door.asked).toBe(0)
  })
})
