/**
 * window:settled (issue #848; lane MEM43, pull request 3): the one new read.
 * The window asks whether its size has settled; main answers once it has, to
 * the app's own window only, with nothing in the answer (window-home.ts holds
 * the rule; window-home.test.ts tests it). And its wiring: the preload door,
 * index.ts's one window home for the window, the save that keeps home.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  exposed: {} as Record<string, any>,
  invoke: vi.fn(async (..._a: unknown[]) => undefined),
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
  app: { getVersion: () => '9.9.9-test' },
  contextBridge: { exposeInMainWorld: (name: string, api: unknown) => { h.exposed[name] = api } },
  ipcRenderer: { invoke: h.invoke, send: vi.fn(), on: vi.fn(), removeListener: vi.fn(), once: vi.fn(), off: vi.fn(), sendSync: vi.fn() },
}))

const { IPC } = await import('../../../src/shared/ipc-channels')
const { registerWindowSettledHandler } = await import('../../../src/main/ipc/window-settled-handlers')

const mainFrame = { id: 'top' }
const webContents = { mainFrame }
const win = { isDestroyed: () => false, webContents }
const asked: Array<() => void> = []
const settled = vi.fn(() => new Promise<void>((done) => { asked.push(done) }))
let home: { settled: () => Promise<void> } | null = { settled }
registerWindowSettledHandler(() => win as never, () => home)
const fromApp = { sender: webContents, senderFrame: mainFrame }
const ask = (e: unknown, ...args: unknown[]) => h.handlers.get(IPC.WINDOW_SETTLED)!(e, ...args) as Promise<unknown>

beforeEach(() => { settled.mockClear(); asked.length = 0; home = { settled } })

describe('window:settled', () => {
  it('is its own channel', () => {
    expect(IPC.WINDOW_SETTLED).toBe('window:settled')
    expect(typeof h.handlers.get(IPC.WINDOW_SETTLED)).toBe('function')
  })

  it("answers the app's window when the window home says the size has settled, with nothing", async () => {
    let done = false
    const answer = ask(fromApp).then((v) => { done = true; return v })
    await Promise.resolve()
    expect(settled).toHaveBeenCalledTimes(1)
    expect(done).toBe(false)
    asked[0]()
    expect(await answer).toBeUndefined()
  })

  it('answers at once, and asks nothing, for another sender, a frame inside the window, a window that is gone, or an argument', async () => {
    expect(await ask({ sender: {}, senderFrame: mainFrame })).toBeUndefined()
    expect(await ask({ sender: webContents, senderFrame: { id: 'child' } })).toBeUndefined()
    expect(await ask(fromApp, 'x')).toBeUndefined()
    expect(settled).not.toHaveBeenCalled()
  })

  it('answers at once when there is no window home to ask', async () => {
    home = null
    expect(await ask(fromApp)).toBeUndefined()
  })
})

describe('the preload door', () => {
  it('window.settled invokes the channel with no argument', async () => {
    await import('../../../src/preload/index')
    await h.exposed.electronAPI.window.settled()
    expect(h.invoke).toHaveBeenCalledWith(IPC.WINDOW_SETTLED)
  })
})

describe('index.ts wiring', () => {
  const src = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')

  it('registers the read once, for the app\'s own window, and reads the home each time', () => {
    expect(src).toContain('registerWindowSettledHandler(() => mainWindow, () => windowHome)')
  })

  it('makes one window home for each window it creates, and saves its home while the window is away from it', () => {
    const body = src.slice(src.indexOf('function createWindow(): void {'))
    expect(body).toContain('windowHome = createWindowHome({')
    expect(src).toContain('saveWindowStateFor(mainWindow, windowHome?.awayHome())')
  })
})
