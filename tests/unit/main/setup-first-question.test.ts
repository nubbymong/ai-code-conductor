/**
 * The page's first question (setup:windowHears) waits for the check that its window hears keys (window-hears.ts, issue 816), and only the app's own page
 * is held. The REAL handler; the check's window is a stand-in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

vi.unmock('../../../src/main/ipc/setup-handlers')

const handlers = vi.hoisted(() => new Map<string, (...a: unknown[]) => unknown>())
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
  dialog: { showOpenDialog: vi.fn() },
  app: { getPath: () => '' },
}))
vi.mock('node-pty', () => ({ spawn: vi.fn() }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/pty-manager', () => ({ resolveClaudeForPty: () => ({ cmd: 'claude', args: [] }) }))
vi.mock('../../../src/main/update-watcher', () => ({ getInstallPath: () => '', getProjectRootPath: () => '' }))
vi.mock('../../../src/main/login-shell', () => ({ defaultLoginShell: () => '/bin/zsh', programAShellNamed: () => null }))
vi.mock('../../../src/main/pty-input-guard', () => ({ guardPtyIo: vi.fn() }))
vi.mock('../../../src/main/data-paths', () => ({
  getDataDirectory: () => '', getResourcesDirectory: () => '', isDataDirFromRegistry: () => true, setDataDirectory: vi.fn(), setResourcesDirectory: vi.fn(),
}))
vi.mock('../../../src/main/platform-config-store', () => ({ platformConfigUnreadable: () => false }))
vi.mock('../../../src/main/claude-cli-probe', () => ({ probeClaudeCli: vi.fn(async () => ({ installed: false, probe: 'PATH walk' })) }))
vi.mock('../../../src/main/windows-path-refresh', () => ({ afterPathRefresh: vi.fn(async (check: () => Promise<unknown>) => check()) }))
vi.mock('../../../src/main/install-folder-path', () => ({ pathHintFor: vi.fn(async () => undefined) }))

import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { registerSetupHandlers } from '../../../src/main/ipc/setup-handlers'
import { windowHearing } from '../../../src/main/window-hears'

const hostPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

/** The app's window, whose page says it heard a key once `hear` is called. */
function appWindow() {
  const mainFrame = {}
  let hear: () => void = () => {}
  const heard = new Promise<{ heard: boolean; drawn: boolean }>((resolve) => { hear = () => resolve({ heard: true, drawn: true }) })
  const webContents = { mainFrame, isDestroyed: () => false, executeJavaScriptInIsolatedWorld: vi.fn(() => heard), sendInputEvent: vi.fn(), reload: vi.fn() }
  const win = { isDestroyed: () => false, isVisible: () => true, webContents } as unknown as BrowserWindow
  return { win, webContents, event: { sender: webContents, senderFrame: mainFrame } as unknown as IpcMainInvokeEvent, hear: () => hear() }
}

const ask = (event: IpcMainInvokeEvent): { answer: unknown } => {
  const got: { answer: unknown } = { answer: 'none yet' }
  void Promise.resolve(handlers.get('setup:windowHears')!(event)).then(() => { got.answer = 'answered' })
  return got
}

describe('the page\'s first question', () => {
  beforeEach(() => { handlers.clear(); Object.defineProperty(process, 'platform', { value: 'win32', configurable: true }) })
  afterEach(() => { Object.defineProperty(process, 'platform', hostPlatform) })

  it('is answered once the window has heard a key, not before', async () => {
    const w = appWindow()
    registerSetupHandlers(windowHearing(() => w.win))
    const got = ask(w.event)
    await tick()
    expect(got.answer).toBe('none yet')
    w.hear()
    await tick()
    expect(got.answer).toBe('answered')
  })

  it('of a frame inside the page, or of another window, is not held and touches nothing', async () => {
    const w = appWindow()
    registerSetupHandlers(windowHearing(() => w.win))
    for (const event of [{ sender: w.webContents, senderFrame: {} }, { sender: {}, senderFrame: w.webContents.mainFrame }]) {
      const got = ask(event as unknown as IpcMainInvokeEvent)
      await tick()
      expect(got.answer).toBe('answered')
    }
    expect(w.webContents.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
  })

  it('is answered at once where no check was handed in', async () => {
    registerSetupHandlers()
    const got = ask({} as IpcMainInvokeEvent)
    await tick()
    expect(got.answer).toBe('answered')
  })

  it('has the check in the app itself, for the app\'s own window', () => {
    const index = fs.readFileSync(path.resolve(__dirname, '../../../src/main/index.ts'), 'utf8')
    expect(index).toContain('registerSetupHandlers(windowHearing(() => mainWindow))')
  })

  it('comes before the page reads its config: the one place the config is loaded waits for the answer', () => {
    const app = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(app).toContain('void window.electronAPI.setup.windowHears().catch(() => undefined).then(() => loadAndHydrateConfig())')
    // Its declaration and that one call: nothing else reads the config.
    expect(app.match(/loadAndHydrateConfig\(\)/g)!.length).toBe(2)
  })
})
