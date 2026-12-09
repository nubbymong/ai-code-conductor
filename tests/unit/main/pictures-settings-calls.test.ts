/**
 * The Settings line's two calls in main (2.1.3-beta.32, plan D17, D18,
 * section 3.2 L2.4, L2.5; planning #554): pictures:summary and
 * pictures:clear answer the app's own window only (its main frame), and the
 * renderer's start-up clean-up channel is gone, with no caller left: the
 * sweep runs in main.
 *
 * Mutants this must catch: the sender check dropped from either handler (a
 * call from another frame or window then reads or clears the folder); the
 * old channel's handler put back; a caller of it left in the preload, the
 * renderer's types or App.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => unknown) => { handlers.set(channel, fn) } },
  BrowserWindow: class {},
}))
vi.mock('../../../src/main/screenshot-capture', () => ({
  captureRectangle: vi.fn(),
  captureWindow: vi.fn(),
  listWindows: vi.fn(),
  keepNewSnapPicture: vi.fn(),
  keepSnapForPaste: vi.fn(),
}))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/snap/windows-engine', () => ({ snapOnWindows: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { registerScreenshotHandlers } = await import('../../../src/main/ipc/screenshot-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')

const mainFrame = { name: 'main frame' }
const webContents = { mainFrame }
const win = { isDestroyed: () => false, webContents }
const calls = {
  summary: vi.fn(async () => ({ ok: true as const, count: 2, bytes: 30, oldest: 5 })),
  clear: vi.fn(async () => ({ ok: true as const, removed: 2, bytes: 30, left: 0 })),
}
const fromApp = { sender: webContents, senderFrame: mainFrame }

beforeEach(() => {
  handlers.clear()
  calls.summary.mockClear()
  calls.clear.mockClear()
  registerScreenshotHandlers(() => win as never, 'win32', { keep: vi.fn(() => 't') }, calls)
})

describe('pictures:summary and pictures:clear answer the app\'s own window only', () => {
  it('from the app\'s main frame: the summary, and Clear', async () => {
    expect(await handlers.get(IPC.PICTURES_SUMMARY)!(fromApp)).toEqual({ ok: true, count: 2, bytes: 30, oldest: 5 })
    expect(await handlers.get(IPC.PICTURES_CLEAR)!(fromApp)).toEqual({ ok: true, removed: 2, bytes: 30, left: 0 })
    expect(calls.summary).toHaveBeenCalledTimes(1)
    expect(calls.clear).toHaveBeenCalledTimes(1)
  })

  it('from another frame, another page, no frame, or with the window gone: refused, and the folder is not read or touched', async () => {
    const others = [
      { sender: webContents, senderFrame: { name: 'a child frame' } },
      { sender: { mainFrame }, senderFrame: mainFrame },
      { sender: webContents, senderFrame: null },
      {},
    ]
    for (const e of others) {
      expect(await handlers.get(IPC.PICTURES_SUMMARY)!(e), JSON.stringify(e)).toEqual({ ok: false, why: 'not the app window' })
      expect(await handlers.get(IPC.PICTURES_CLEAR)!(e), JSON.stringify(e)).toEqual({ ok: false, why: 'not the app window' })
    }
    handlers.clear()
    registerScreenshotHandlers(() => null, 'win32', { keep: vi.fn(() => 't') }, calls)
    expect(await handlers.get(IPC.PICTURES_CLEAR)!(fromApp)).toEqual({ ok: false, why: 'not the app window' })
    expect(calls.summary).not.toHaveBeenCalled()
    expect(calls.clear).not.toHaveBeenCalled()
  })
})

describe('the renderer\'s start-up clean-up channel is gone, with no caller left', () => {
  // Built from parts so this file is not itself a caller.
  const CHANNEL = ['screenshot', 'cleanup'].join(':')
  const CONSTANT = ['SCREENSHOT', 'CLEANUP'].join('_')

  it('main registers no handler for it', () => {
    expect([...handlers.keys()]).not.toContain(CHANNEL)
    expect([...handlers.keys()].sort()).toEqual([
      IPC.PICTURES_CLEAR,
      IPC.PICTURES_SUMMARY,
      'screenshot:captureRectangle',
      'screenshot:captureWindow',
      'screenshot:listWindows',
    ].sort())
    expect(Object.keys(IPC)).not.toContain(CONSTANT)
  })

  it('no file that once called it names it: the channels, the preload, the renderer\'s types, App, the store and the Settings tab', () => {
    const root = join(__dirname, '..', '..', '..')
    for (const rel of [
      'src/shared/ipc-channels.ts',
      'src/preload/index.ts',
      'src/renderer/types/electron.d.ts',
      'src/renderer/App.tsx',
      'src/main/ipc/screenshot-handlers.ts',
      'src/renderer/stores/magicButtonStore.ts',
      'src/renderer/components/settings/CustomCommandsTab.tsx',
    ]) {
      const text = readFileSync(join(root, rel), 'utf8')
      expect(text, rel).not.toContain(CHANNEL)
      expect(text, rel).not.toContain(CONSTANT)
      // The call as App made it, and its type in the preload and the renderer's types.
      expect(text, rel).not.toMatch(/screenshot\??\.cleanup|maxAgeDays/)
      expect(text, rel).not.toMatch(/\.autoDeleteDays|autoDeleteDays:/)
    }
  })
})
