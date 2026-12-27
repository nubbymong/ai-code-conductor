// [host] 2.1.3-beta.10 section A1 (#333), the IPC side of a command bar prompt
// button (src/main/ipc/pty-handlers.ts, `pty:submitPrompt`):
//  - answered only to the app's own window (its top frame), with a strict
//    payload ({ sessionId, text }, both strings, the text capped), and handed
//    to main's door (session-input submitPrompt), never written raw;
//  - a partner terminal's id is refused (its buttons are shell lines);
//  - main reads the mode itself, at each press, from the saved settings:
//    `type` only when `commandPromptButtons` is exactly 'type'; anything else,
//    an unreadable settings file included, sends;
//  - the preload bridge (pty.submitPrompt) invokes exactly this channel with
//    the payload unchanged.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  prompts: [] as Array<{ sessionId: string; text: string; mode: string }>,
  settings: null as unknown,
  readThrows: false,
  exposed: {} as Record<string, any>,
  invoke: vi.fn(async () => undefined),
  on: new Map<string, (...a: unknown[]) => unknown>(),
  send: vi.fn(),
  hears: new Map<string, (...a: unknown[]) => unknown>(),
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: (ch: string, fn: (...a: unknown[]) => unknown) => { h.on.set(ch, fn) } },
  BrowserWindow: class {},
  app: { getVersion: () => '9.9.9-test' },
  contextBridge: { exposeInMainWorld: (name: string, api: unknown) => { h.exposed[name] = api } },
  ipcRenderer: { invoke: h.invoke, send: h.send, on: (ch: string, fn: (...a: unknown[]) => unknown) => { h.hears.set(ch, fn) }, removeListener: vi.fn(), once: vi.fn(), off: vi.fn(), sendSync: vi.fn() },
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
}))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: vi.fn(), helpWorkspaceDir: (dir: string) => `${dir}/help` }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => 'C:/res' }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (key: string) => {
    if (h.readThrows) throw new Error('EACCES')
    return key === 'settings' ? h.settings : null
  },
}))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ prepareLaunch: async () => ({ ok: false }), snapshot: () => ({ providers: [], accounts: [] }), remoteLaunchRefusal: () => null }),
}))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))

const { IPC } = await import('../../../src/shared/ipc-channels')
const { registerPtyHandlers, promptButtonModeIn, PROMPT_BUTTON_MAX_CHARS } = await import('../../../src/main/ipc/pty-handlers')
const sessionInput = await import('../../../src/main/session-input')
const logger = await import('../../../src/main/debug-logger')
const ptyManager = await import('../../../src/main/pty-manager')
const { adoptRun } = await import('../../../src/main/sessions/session-directory')
const { userKeysOf } = await import('../../../src/main/sessions/run-input')

const mainFrame = { id: 'top' }
const webContents = { mainFrame }
const win = { isDestroyed: () => false, webContents }
registerPtyHandlers(() => win as never)
const submit = h.handlers.get(IPC.PTY_SUBMIT_PROMPT)!
const fromApp = { sender: webContents, senderFrame: mainFrame }
const SID = 'sess1111sess1111sess1111'

beforeEach(() => {
  h.prompts = []
  h.settings = null
  h.readThrows = false
  vi.mocked(sessionInput.submitPrompt).mockClear()
  for (const write of [logger.logInfo, logger.logWarn, logger.logError]) vi.mocked(write).mockClear()
  vi.mocked(ptyManager.writePty).mockClear()
})

describe('pty:submitPrompt', () => {
  it('[host] is registered under its own channel', () => {
    expect(IPC.PTY_SUBMIT_PROMPT).toBe('pty:submitPrompt')
    expect(typeof submit).toBe('function')
  })

  it('[host] the app\'s window: the text goes to main\'s door, whole, and its answer comes back; nothing is written raw or logged', async () => {
    expect(await submit(fromApp, { sessionId: SID, text: 'explain this\nfile' })).toEqual({ outcome: 'sent' })
    expect(h.prompts).toEqual([{ sessionId: SID, text: 'explain this\nfile', mode: 'send' }])
    expect(ptyManager.writePty).not.toHaveBeenCalled()
    const said = [logger.logInfo, logger.logWarn, logger.logError].flatMap((write) => vi.mocked(write).mock.calls)
    expect(JSON.stringify(said)).not.toContain('explain this')
  })

  it('[host] another sender, or a frame inside the window: nothing handed over', async () => {
    expect(await submit({ sender: {}, senderFrame: mainFrame }, { sessionId: SID, text: 'x' })).toEqual({ outcome: 'not-sent', reason: 'session-gone' })
    expect(await submit({ sender: webContents, senderFrame: { id: 'child' } }, { sessionId: SID, text: 'x' })).toEqual({ outcome: 'not-sent', reason: 'session-gone' })
    expect(h.prompts).toEqual([])
  })

  it.each([
    ['no payload', undefined],
    ['a payload that is not an object', 'explain this'],
    ['an unknown key', { sessionId: SID, text: 'x', mode: 'send' }],
    ['the Enter asked for by the renderer', { sessionId: SID, text: 'x', enter: true }],
    ['a session id that is not one', { sessionId: '../../etc', text: 'x' }],
    ['no session id', { text: 'x' }],
    ['no text', { sessionId: SID }],
    ['an empty text', { sessionId: SID, text: '' }],
    ['a text of the wrong type', { sessionId: SID, text: 42 }],
    ['a text past the cap', { sessionId: SID, text: 'q'.repeat(PROMPT_BUTTON_MAX_CHARS + 1) }],
  ])('[host] refuses %s', async (_name, payload) => {
    expect(await submit(fromApp, payload)).toEqual({ outcome: 'not-sent', reason: 'refused-text' })
    expect(h.prompts).toEqual([])
  })

  it('[host] takes a text exactly at the cap', async () => {
    expect(await submit(fromApp, { sessionId: SID, text: 'q'.repeat(PROMPT_BUTTON_MAX_CHARS) })).toEqual({ outcome: 'sent' })
    expect(h.prompts).toHaveLength(1)
  })

  it('[host] refuses a partner terminal\'s id: its buttons are shell lines, which keep pty:write', async () => {
    expect(await submit(fromApp, { sessionId: `${SID}-partner`, text: 'make dist' })).toEqual({ outcome: 'not-sent', reason: 'session-gone' })
    // Command buttons v1 (ADR-040): this computer's partner of a far session too.
    expect(await submit(fromApp, { sessionId: `${SID}-partner-here`, text: 'make dist' })).toEqual({ outcome: 'not-sent', reason: 'session-gone' })
    expect(h.prompts).toEqual([])
  })
})

describe('pty:write', () => {
  it('[host] counts a key of the user\'s on the tab\'s run, not a report of the terminal\'s, and writes both (#853)', () => {
    const write = h.on.get(IPC.PTY_WRITE)!
    adoptRun('typed-into', { ptyProcess: { pid: 1, write: () => {}, onExit: () => ({ dispose() {} }) } as never, window: win as never, agent: null, appStartedCli: false })
    write(fromApp, 'typed-into', `${String.fromCharCode(27)}[I`)
    expect(userKeysOf('typed-into')).toBe(0)
    write(fromApp, 'typed-into', String.fromCharCode(13))
    expect(userKeysOf('typed-into')).toBe(1)
    expect(ptyManager.writePty).toHaveBeenCalledTimes(2)
  })
})

describe('the mode is main\'s, read from the saved settings at each press', () => {
  it('[host] type only when the setting is exactly \'type\'', async () => {
    h.settings = { commandPromptButtons: 'type' }
    await submit(fromApp, { sessionId: SID, text: 'draft' })
    expect(h.prompts.map((p) => p.mode)).toEqual(['type'])
  })

  it.each([
    ['no settings file', null],
    ['the setting absent', { loggingEnabled: true }],
    ['the setting saved as send', { commandPromptButtons: 'send' }],
    ['another spelling', { commandPromptButtons: 'Type' }],
    ['a value of another type', { commandPromptButtons: true }],
    ['settings that are not an object', 'type'],
    ['settings saved as a list', ['type']],
  ])('[host] %s: send', async (_name, saved) => {
    h.settings = saved
    await submit(fromApp, { sessionId: SID, text: 'draft' })
    expect(h.prompts.map((p) => p.mode)).toEqual(['send'])
  })

  it('[host] an unreadable settings file: send', async () => {
    h.settings = { commandPromptButtons: 'type' }
    h.readThrows = true
    await submit(fromApp, { sessionId: SID, text: 'draft' })
    expect(h.prompts.map((p) => p.mode)).toEqual(['send'])
  })

  it('[host] read again at each press: a change applies to the next press', async () => {
    await submit(fromApp, { sessionId: SID, text: 'one' })
    h.settings = { commandPromptButtons: 'type' }
    await submit(fromApp, { sessionId: SID, text: 'two' })
    h.settings = {}
    await submit(fromApp, { sessionId: SID, text: 'three' })
    expect(h.prompts.map((p) => p.mode)).toEqual(['send', 'type', 'send'])
  })

  it('[host] the reading on its own', () => {
    expect(promptButtonModeIn({ commandPromptButtons: 'type' })).toBe('type')
    for (const v of [undefined, null, {}, 'type', 1, { commandPromptButtons: 'send' }, { commandPromptButtons: ' type' }]) expect(promptButtonModeIn(v)).toBe('send')
  })
})

describe('the preload bridge', () => {
  it('[host] pty.submitPrompt invokes exactly pty:submitPrompt with the payload unchanged', async () => {
    await import('../../../src/preload/index')
    const api = h.exposed.electronAPI as { pty: { submitPrompt: (a: { sessionId: string; text: string }) => Promise<unknown> } }
    h.invoke.mockClear()
    await api.pty.submitPrompt({ sessionId: SID, text: 'explain this' })
    expect(h.invoke).toHaveBeenCalledTimes(1)
    expect(h.invoke).toHaveBeenCalledWith(IPC.PTY_SUBMIT_PROMPT, { sessionId: SID, text: 'explain this' })
  })
})

describe('a waiting text taken back (2.1.3-beta.42, #853)', () => {
  it('[host] the app\'s window takes back the call it numbered, and only while it runs', async () => {
    let wanted: (() => boolean) | undefined
    let answer!: (r: unknown) => void
    vi.mocked(sessionInput.submitPrompt).mockImplementationOnce(((_s: string, _t: string, _m: string, _w: () => void, stillWanted: () => boolean) => {
      wanted = stillWanted
      return new Promise((r) => { answer = r })
    }) as never)
    const call = submit(fromApp, { sessionId: SID, text: 'closing soon', waitId: 7 }) as Promise<unknown>
    const take = h.on.get(IPC.PTY_SUBMIT_DROP)!
    expect(wanted!()).toBe(true)
    take({ sender: {}, senderFrame: mainFrame }, 7)
    take(fromApp, 'seven')
    take(fromApp, 8)
    expect(wanted!()).toBe(true)
    take(fromApp, 7)
    expect(wanted!()).toBe(false)
    answer({ outcome: 'not-sent', reason: 'session-gone' })
    expect(await call).toEqual({ outcome: 'not-sent', reason: 'session-gone' })
  })

  it('[host] the preload hands the waiting caller the way to take its text back', async () => {
    await import('../../../src/preload/index')
    const api = h.exposed.electronAPI as { pty: { submitPrompt: (a: object, w: (drop: () => void) => void) => Promise<unknown> } }
    let drop: (() => void) | undefined
    let done!: () => void
    h.invoke.mockClear()
    h.invoke.mockImplementationOnce((() => new Promise<void>((r) => { done = r })) as never)
    const call = api.pty.submitPrompt({ sessionId: SID, text: 'closing soon' }, (d) => { drop = d })
    const waitId = (h.invoke.mock.calls[0] as unknown as [string, { waitId: number }])[1].waitId
    h.hears.get(IPC.PTY_SUBMIT_WAITING)!({}, waitId)
    h.send.mockClear()
    drop!()
    expect(h.send).toHaveBeenCalledWith(IPC.PTY_SUBMIT_DROP, waitId)
    done()
    await call
  })
})

// 2.1.3-beta.45 (#904): a text being typed waits too, and cannot be taken
// back: the window is told so, and hands its caller no way to.
describe('a text being typed that takes long', () => {
  it('[host] main tells the window it cannot be taken back', async () => {
    let tell!: (canTakeBack: boolean) => void
    let answer!: (r: unknown) => void
    vi.mocked(sessionInput.submitPrompt).mockImplementationOnce(((_s: string, _t: string, _m: string, waiting: (c: boolean) => void) => {
      tell = waiting
      return new Promise((r) => { answer = r })
    }) as never)
    const send = vi.fn()
    Object.assign(webContents, { send, isDestroyed: () => false })
    const call = submit(fromApp, { sessionId: SID, text: 'slow', waitId: 9 }) as Promise<unknown>
    tell(false)
    expect(send).toHaveBeenLastCalledWith(IPC.PTY_SUBMIT_WAITING, 9, false)
    tell(true)
    expect(send).toHaveBeenLastCalledWith(IPC.PTY_SUBMIT_WAITING, 9)
    answer({ outcome: 'sent' })
    await call
  })

  it('[host] the preload hands the caller no way to take it back', async () => {
    await import('../../../src/preload/index')
    const api = h.exposed.electronAPI as { pty: { submitPrompt: (a: object, w: (drop: (() => void) | null) => void) => Promise<unknown> } }
    const heard: unknown[] = []
    let done!: () => void
    h.invoke.mockClear()
    h.invoke.mockImplementationOnce((() => new Promise<void>((r) => { done = r })) as never)
    const call = api.pty.submitPrompt({ sessionId: SID, text: 'slow' }, (d) => { heard.push(d) })
    const waitId = (h.invoke.mock.calls[0] as unknown as [string, { waitId: number }])[1].waitId
    h.hears.get(IPC.PTY_SUBMIT_WAITING)!({}, waitId, false)
    h.hears.get(IPC.PTY_SUBMIT_WAITING)!({}, waitId)
    expect(heard).toEqual([null, expect.any(Function)])
    done()
    await call
  })
})
