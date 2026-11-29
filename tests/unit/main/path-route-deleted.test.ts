// [host] 2.1.3-beta.22 (ADR-032, its consequences' deletion line;
// aicc_planning#459): the typed-path image paste route that 2.1.3-beta.21
// kept for one beta behind a test switch is deleted, and stays deleted. The
// switch read an unpackaged app with CCC_E2E_PATH_ROUTE=1; every case here
// runs under exactly those conditions, so the route put back at any of its
// doors turns a case red:
//  - pty:submitPrompt refuses a payload naming an image path, types nothing
//    and asks no image door; a prompt with no image still goes to the prompt
//    door (the channel itself stays);
//  - no clipboard:saveImage handler is registered (it answered a saved
//    picture's path to the renderer);
//  - Snap's capture answers only its one-shot token, never the saved file;
//  - Alt+V in a Claude Code session on this computer goes the clipboard
//    route (the CLI's key to the door), never a path-route answer;
//  - the preload bridges no pty.submitImage and no clipboard.saveImage;
//  - no file under src/ names the switch or a provider's path line, the
//    switch's module is gone, neither CLI's run screen holds a bracketed
//    paste (the path paste) or Codex's Ctrl+U take-back, and the renderer
//    defines none of the typed "sentence path" lines or the plain
//    terminal's typed path;
//  - what only the route read is gone with it: Codex's draft placeholder
//    reading (its take-back's), the image door's own waits in session-input,
//    and the fetch request's helper-tab branch (a helper tab is answered by
//    main's remote route, never `fetch`; Snap on the path route was the
//    branch's last caller).
// Not part of the deletion, and covered where it lives: the old SSH path's
// tool route (paste-module.test.ts, the fetch answer;
// image-transfer-fetch-request.test.ts, the request the renderer types
// naming the saved file).
// Red on 34417bb1 (2.1.3-beta.21, the route still there), each case.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  prompts: [] as Array<{ sessionId: string; text: string; mode: string }>,
  /** An image door asked (the deleted session-input submitImage, if it came back). */
  images: [] as unknown[],
  exposed: {} as Record<string, any>,
  invoke: vi.fn(async () => undefined),
  kept: [] as Array<{ file: string; sessionId: string }>,
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
  // The switch's conditions: an unpackaged app (with CCC_E2E_PATH_ROUTE=1, below).
  app: { getVersion: () => '9.9.9-test', isPackaged: false },
  contextBridge: { exposeInMainWorld: (name: string, api: unknown) => { h.exposed[name] = api } },
  ipcRenderer: { invoke: h.invoke, send: vi.fn(), on: vi.fn(), removeListener: vi.fn(), once: vi.fn(), off: vi.fn(), sendSync: vi.fn() },
  clipboard: {},
  ClipboardItem: class {},
  nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
}))
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn(), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(), endSshRemote: vi.fn(),
  beginSpawnPreparation: vi.fn(), holdsCodexLaunchLease: () => false, codexLaunchLeaseTaken: () => false,
  isSessionLiveOrStarting: () => false, getKeptCodexConversationSource: () => undefined, getKeptCodexConversation: () => undefined,
  codexRunEnded: async () => true, endAgentRunsInFolder: vi.fn(async () => true),
}))
vi.mock('../../../src/main/session-input', () => ({
  handOffAskQuestion: vi.fn(async () => ({ delivered: true })),
  submitPrompt: vi.fn(async (sessionId: string, text: string, mode: string) => { h.prompts.push({ sessionId, text, mode }); return { outcome: 'sent' } }),
  // The image door the route had; a route put back would ask it here.
  submitImage: vi.fn(async (...a: unknown[]) => { h.images.push(a); return { outcome: 'sent' } }),
  pasteFromClipboard: vi.fn(async () => ({ outcome: 'sent' })),
  providerOfSession: () => 'claude',
}))
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: () => undefined }))
vi.mock('../../../src/main/screenshot-capture', () => ({
  captureRectangle: vi.fn(async () => 'C:\\res\\screenshots\\screenshot-2026-11-29-101500.jpg'),
  captureWindow: vi.fn(async () => 'C:\\res\\screenshots\\screenshot-2026-11-29-101501.jpg'),
  listWindows: vi.fn(),
  cleanupOldScreenshots: vi.fn(),
  saveSnapPicture: vi.fn(),
  keepSnapForPaste: (file: string, sessionId: string) => { h.kept.push({ file, sessionId }); return 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6' },
  takeSnapForPaste: () => null,
}))
vi.mock('../../../src/main/snap/windows-engine', () => ({ snapOnWindows: vi.fn(async () => ({ kind: 'cancelled' as const })) }))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: vi.fn(), helpWorkspaceDir: (dir: string) => `${dir}/help` }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => 'C:/res' }))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => true }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ prepareLaunch: async () => ({ ok: false }), snapshot: () => ({ providers: [], accounts: [] }), remoteLaunchRefusal: () => null }),
}))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))

const { IPC } = await import('../../../src/shared/ipc-channels')
const { PASTE_SENTENCE } = await import('../../../src/shared/clipboard-paste')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { registerClipboardHandlers } = await import('../../../src/main/ipc/clipboard-handlers')
const { registerScreenshotHandlers } = await import('../../../src/main/ipc/screenshot-handlers')
const paste = await import('../../../src/main/paste')
const ptyManager = await import('../../../src/main/pty-manager')

const ROOT = resolve(__dirname, '..', '..', '..')
const mainFrame = { id: 'top' }
const webContents = { mainFrame }
const win = { isDestroyed: () => false, webContents }
const fromApp = { sender: webContents, senderFrame: mainFrame }
const SID = 'sess2222sess2222sess2222'
const PATH = 'C:\\Users\\me\\AppData\\Local\\AI Code Conductor\\resources\\screenshots\\screenshot-2026-11-29-101500.jpg'
const ESC_V = '\u001bv'

beforeEach(() => {
  // The switch's other condition.
  vi.stubEnv('CCC_E2E_PATH_ROUTE', '1')
  h.handlers.clear()
  h.prompts = []
  h.images = []
  h.kept = []
  vi.mocked(ptyManager.writePty).mockClear()
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('pty:submitPrompt takes no image path, on an unpackaged run with CCC_E2E_PATH_ROUTE=1', () => {
  it('[host] a payload naming an image is refused (nothing typed, no image door asked, no prompt sent); one with no image still goes to the prompt door', async () => {
    registerPtyHandlers(() => win as never)
    const submit = h.handlers.get(IPC.PTY_SUBMIT_PROMPT)!
    expect(await submit(fromApp, { sessionId: SID, text: 'please view it.', image: PATH })).toEqual({ outcome: 'not-sent', reason: 'refused-text' })
    expect(h.images).toEqual([])
    expect(h.prompts).toEqual([])
    expect(ptyManager.writePty).not.toHaveBeenCalled()
    await submit(fromApp, { sessionId: SID, text: 'explain this' })
    expect(h.prompts).toEqual([{ sessionId: SID, text: 'explain this', mode: 'send' }])
    expect(h.images).toEqual([])
  })
})

describe('no channel hands the renderer a saved picture\'s path', () => {
  it('[host] clipboard:saveImage is not registered; the clipboard text read still is', () => {
    registerClipboardHandlers()
    expect(h.handlers.has('clipboard:saveImage')).toBe(false)
    expect(h.handlers.has(IPC.CLIPBOARD_READ_TEXT)).toBe(true)
    expect(Object.values(IPC)).not.toContain('clipboard:saveImage')
  })

  it('[host] Snap\'s Rectangle and Window answer only their token, never the saved file', async () => {
    registerScreenshotHandlers(() => win as never, 'linux')
    const rectangle = await h.handlers.get('screenshot:captureRectangle')!({}, 'tab-1')
    const windowItem = await h.handlers.get('screenshot:captureWindow')!({}, 'window:42:0', 'tab-1')
    expect(rectangle).toEqual({ snapToken: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6' })
    expect(windowItem).toEqual({ snapToken: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6' })
    expect(h.kept.map((k) => k.sessionId)).toEqual(['tab-1', 'tab-1'])
    expect(JSON.stringify([rectangle, windowItem])).not.toContain('screenshot-2026')
  })
})

describe('Alt+V in a session on this computer goes the clipboard route, switch conditions or not', () => {
  it('[host] Claude Code: its key to the door with the sentence, never a path-route answer', async () => {
    paste._resetPasteForTest()
    const door: Array<{ sessionId: string; key: string; sentence: string | null }> = []
    const picture = { isEmpty: () => false } as never
    paste.setPasteDeps({
      platform: 'win32',
      where: () => 'local',
      provider: () => 'claude',
      rule: () => ({ key: () => ({ bytes: ESC_V, chord: 'alt+v', from: 'default' }), readsCopiedFile: () => false, formats: () => [], clipboardToolMissing: () => false }),
      accountDir: () => null,
      readPicture: async () => picture,
      readFiles: async () => [],
      fileSize: () => null,
      decodeFile: () => null,
      write: async () => 'written',
      savePicture: async () => ({ error: 'no-image' }),
      door: async (sessionId, key, sentence) => { door.push({ sessionId, key, sentence }); return { outcome: 'sent' } },
      takeSnap: () => null,
    })
    expect(await paste.pasteImageKey({ sessionId: 's1', chord: 'image', focused: false })).toEqual({ outcome: 'sent' })
    expect(door).toEqual([{ sessionId: 's1', key: ESC_V, sentence: PASTE_SENTENCE }])
    paste._resetPasteForTest()
  })
})

describe('the preload bridges no path', () => {
  it('[host] no pty.submitImage and no clipboard.saveImage; pty.submitPrompt and clipboard.readText stay', async () => {
    await import('../../../src/preload/index')
    const api = h.exposed.electronAPI as { pty: Record<string, unknown>; clipboard: Record<string, unknown> }
    expect(api.pty.submitImage).toBeUndefined()
    expect(api.clipboard.saveImage).toBeUndefined()
    expect(typeof api.pty.submitPrompt).toBe('function')
    expect(typeof api.clipboard.readText).toBe('function')
  })
})

/** Every .ts and .tsx file under `dir` (inside this checkout), by its path from the root. */
function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...sourceFiles(p))
    else if (/\.tsx?$/.test(e.name)) out.push(p)
  }
  return out
}
const read = (file: string): string => readFileSync(resolve(ROOT, file), 'utf8')

describe('the route\'s code is gone from the source', () => {
  it('[host] the switch\'s module is gone, and no file under src/ names the switch or a provider\'s path line', () => {
    expect(existsSync(resolve(ROOT, 'src/main/paste/path-route.ts'))).toBe(false)
    const named = sourceFiles(resolve(ROOT, 'src'))
      .filter((f) => /CCC_E2E_PATH_ROUTE|pathRouteOn|pathRouteLine|paste\/path-route/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(ROOT, f).replace(/\\/g, '/'))
    expect(named).toEqual([])
  })

  it('[host] neither CLI\'s run screen holds a bracketed paste (the path paste), nor Codex\'s screen its Ctrl+U take-back', () => {
    for (const file of ['src/main/providers/claude/run-screen.ts', 'src/main/providers/codex/session-screen.ts']) {
      expect(read(file), file).not.toMatch(/\[200~|PASTE_START|pasteClaudeImage|pasteImageIntoCodexComposer|submitCodexImage/)
    }
    expect(read('src/main/providers/codex/session-screen.ts')).not.toMatch(/TAKE_BACK_KEY/)
  })

  it('[host] the renderer defines no typed "sentence path" line and no plain terminal typed path', () => {
    const transfer = read('src/renderer/utils/imageTransfer.ts')
    for (const name of ['composeLocalPathPrompt', 'sendImageToSession', 'sendImageToCodexSession', 'pasteImageByPathRoute', 'composeShellImagePath', 'typeImagePathIntoShell']) {
      expect(transfer, name).not.toMatch(new RegExp(`function ${name}\\b`))
    }
    expect(read('src/renderer/lib/codexComposer.ts')).not.toMatch(/function sendImagePathToCodex\b/)
    expect(read('src/renderer/utils/imagePaste.ts')).not.toMatch(/'path-route'/)
  })

  it('[host] what only the route read is gone too: Codex\'s draft placeholder reading, the image door\'s own waits, and the fetch request\'s helper-tab branch', () => {
    expect(read('src/shared/codex-image-screen.ts')).not.toMatch(/codexDraftIsImagePlaceholder/)
    expect(read('src/main/session-input/index.ts')).not.toMatch(/IMAGE_ENTER_DELAY_MS|IMAGE_CODEX_READY_WAIT_MS|IMAGE_PASTE_SETTLE_MS/)
    expect(read('src/renderer/utils/imageTransfer.ts')).not.toMatch(/SSH_THROUGH_HELPER|HELPER_ENTER_DELAY_MS|onFlowState/)
  })
})
