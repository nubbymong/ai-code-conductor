// [host] 2.1.3-beta.25 plan phase 3 (aicc_planning#481), the IPC side of
// Compact (the status strip) and the model pill (the command bar) on a Codex
// session on another machine through the session helper
// (src/main/ipc/pty-handlers.ts, `pty:submitCommand`):
//  - answered only to the app's own window (its top frame), with a strict
//    payload ({ sessionId, command }), the command one of the two the strip
//    and the bar type (/compact, /model), handed to main's door
//    (session-input submitCliCommand), never written raw, and its answer
//    comes back;
//  - a partner terminal's id is refused (it runs no CLI);
//  - the preload bridge (pty.submitCommand) invokes exactly this channel with
//    the payload unchanged.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  commands: [] as Array<{ sessionId: string; command: string }>,
  answer: { delivered: true } as unknown,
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
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn(), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(), endSshRemote: vi.fn(),
  beginSpawnPreparation: vi.fn(), holdsCodexLaunchLease: () => false, codexLaunchLeaseTaken: () => false,
  isSessionLiveOrStarting: () => false, getKeptCodexConversationSource: () => undefined, getKeptCodexConversation: () => undefined,
  codexRunEnded: async () => true, endAgentRunsInFolder: vi.fn(async () => true),
}))
vi.mock('../../../src/main/session-input', () => ({
  handOffAskQuestion: vi.fn(async () => ({ delivered: true })),
  submitPrompt: vi.fn(async () => ({ outcome: 'sent' })),
  submitCliCommand: vi.fn(async (sessionId: string, command: string) => { h.commands.push({ sessionId, command }); return h.answer }),
}))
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
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const sessionInput = await import('../../../src/main/session-input')
const debugCapture = await import('../../../src/main/debug-capture')
const ptyManager = await import('../../../src/main/pty-manager')

const mainFrame = { id: 'top' }
const webContents = { mainFrame }
const win = { isDestroyed: () => false, webContents }
registerPtyHandlers(() => win as never)
const submit = (...a: unknown[]) => h.handlers.get(IPC.PTY_SUBMIT_COMMAND)!(...a)
const fromApp = { sender: webContents, senderFrame: mainFrame }
const SID = 'sess1111sess1111sess1111'
const REFUSED = { delivered: false, reason: 'refused-text' }
const GONE = { delivered: false, reason: 'session-gone' }

beforeEach(() => {
  h.commands = []
  h.answer = { delivered: true }
  vi.mocked(sessionInput.submitCliCommand).mockClear()
  vi.mocked(debugCapture.logUserInput).mockClear()
  vi.mocked(ptyManager.writePty).mockClear()
})

describe('pty:submitCommand', () => {
  it('[host] is registered under its own channel', () => {
    expect(IPC.PTY_SUBMIT_COMMAND).toBe('pty:submitCommand')
    expect(typeof h.handlers.get(IPC.PTY_SUBMIT_COMMAND)).toBe('function')
  })

  it.each(['/compact', '/model'])("[host] the app's window: %s goes to main's door and its answer comes back; nothing is written raw", async (command) => {
    expect(await submit(fromApp, { sessionId: SID, command })).toEqual({ delivered: true })
    expect(h.commands).toEqual([{ sessionId: SID, command }])
    expect(ptyManager.writePty).not.toHaveBeenCalled()
  })

  it("[host] a not delivered answer comes back as main's door gave it", async () => {
    h.answer = { delivered: false, reason: 'busy-timeout' }
    expect(await submit(fromApp, { sessionId: SID, command: '/compact' })).toEqual({ delivered: false, reason: 'busy-timeout' })
  })

  it('[host] another sender, or a frame inside the window: nothing handed over', async () => {
    expect(await submit({ sender: {}, senderFrame: mainFrame }, { sessionId: SID, command: '/compact' })).toEqual(GONE)
    expect(await submit({ sender: webContents, senderFrame: { id: 'child' } }, { sessionId: SID, command: '/compact' })).toEqual(GONE)
    expect(h.commands).toEqual([])
  })

  it.each([
    ['no payload', undefined],
    ['a payload that is not an object', '/compact'],
    ['an unknown key', { sessionId: SID, command: '/compact', enter: true }],
    ['a command that is not one of the two', { sessionId: SID, command: '/plan' }],
    ['a command with more on it', { sessionId: SID, command: '/model gpt-5.5' }],
    ['a command with an Enter in it', { sessionId: SID, command: '/compact' + String.fromCharCode(13) }],
    ['a text', { sessionId: SID, command: 'rm -rf ~' }],
    ['a command of the wrong type', { sessionId: SID, command: 42 }],
    ['a session id that is not one', { sessionId: '../../etc', command: '/compact' }],
    ['no session id', { command: '/compact' }],
    ['no command', { sessionId: SID }],
  ])('[host] refuses %s', async (_name, payload) => {
    expect(await submit(fromApp, payload)).toEqual(REFUSED)
    expect(h.commands).toEqual([])
  })

  it("[host] refuses a partner terminal's id: it runs no CLI", async () => {
    expect(await submit(fromApp, { sessionId: `${SID}-partner`, command: '/compact' })).toEqual(GONE)
    // Command buttons v1 (ADR-040): this computer's partner of a far session too.
    expect(await submit(fromApp, { sessionId: `${SID}-partner-here`, command: '/compact' })).toEqual(GONE)
    expect(h.commands).toEqual([])
  })
})

describe('the preload bridge', () => {
  it('[host] pty.submitCommand invokes exactly pty:submitCommand with the payload unchanged', async () => {
    await import('../../../src/preload/index')
    const api = h.exposed.electronAPI as { pty: { submitCommand: (a: { sessionId: string; command: string }) => Promise<unknown> } }
    h.invoke.mockClear()
    await api.pty.submitCommand({ sessionId: SID, command: '/model' })
    expect(h.invoke).toHaveBeenCalledTimes(1)
    expect(h.invoke).toHaveBeenCalledWith(IPC.PTY_SUBMIT_COMMAND, { sessionId: SID, command: '/model' })
  })
})
