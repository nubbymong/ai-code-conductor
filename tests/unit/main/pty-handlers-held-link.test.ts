/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2): the PTY handlers'
 * two ends of Reconnect on a tab on this computer that the session helper
 * holds.
 *
 * - The link a held tab's terminal says (helper-pty.ts setHeldLinkNotice)
 *   goes to the app's window on one channel, pty:heldLink, as
 *   { sessionId, link, terminal }. No window, or one destroyed: nothing.
 * - pty:reconnectHeld (invoke) takes the tab's id from the app's own window
 *   only, and only an id of text of 1 to 200 characters, and hands it to the
 *   manager's reconnectTab; with no manager it answers gone. Nothing else is
 *   asked of main: no kill, no spawn.
 *
 * The real registerPtyHandlers on a fake ipcMain, with pty-manager, the logs,
 * the configs and the start-up ssh lookup mocked (as
 * pty-handlers-held-terminal-lost.test.ts); the session helper's manager is a
 * stand-in.
 *
 * 2.1.3-beta.42 (lane REACH41, PR 3): the same door for a tab of another machine. This computer's own manager is asked first; only
 * when it says gone is the owner of the remote tabs (remote-helper pressRemoteTab) asked, and its answer is the door's:
 * started, linked, ended, restart or gone. The view of the machines tabs wait for goes to the app's window on remote:reach, and a
 * window that reloaded reads it on remote:reachRead (the app's window only; anyone else reads null).
 *
 * Mutants this must catch: a sender that is not the app's window answered; an
 * id of the wrong shape handed on; a kill or a spawn on the press; the link
 * sent on another channel or in another shape; the owner asked when this computer's manager answered; the owner not asked when
 * it said gone; the reach view sent to another sender or on another channel.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const H = vi.hoisted(() => ({
  notice: undefined as undefined | ((sessionId: string, link: 'up' | 'off' | 'none', terminal: number) => void),
  retryNotice: undefined as undefined | ((sessionId: string, word: 'retrying' | 'back' | 'gaveup', terminal: number) => void),
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  reconnectTab: vi.fn((_id: string) => 'started' as 'started' | 'linked' | 'gone'),
  manager: true,
  remote: vi.fn((_id: string) => 'gone' as string),
  view: { machines: [], waiting: ['w'], taken: [], ended: [], notMade: [] } as unknown,
  sink: undefined as undefined | ((view: unknown) => void),
  killPty: vi.fn(),
  spawnPty: vi.fn(),
}))

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn((ch: string, fn: (...a: unknown[]) => unknown) => { H.handlers.set(ch, fn) }), on: vi.fn() },
  BrowserWindow: class {},
  app: { getPath: () => '' },
}))
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: H.spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: H.killPty, getSshFlow: vi.fn(),
  endSshRemote: vi.fn(), probeTmuxLive: vi.fn(),
}))
vi.mock('../../../src/main/ssh-program', () => ({ startSshProgramLookup: vi.fn() }))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/remote-helper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper')>()),
  pressRemoteTab: (id: string) => H.remote(id),
  remoteReachView: () => H.view,
  setRemoteReachSink: (sink: typeof H.sink) => { H.sink = sink },
}))
vi.mock('../../../src/main/session-helper/manager', () => ({
  getSessionHelper: () => (H.manager ? { reconnectTab: H.reconnectTab } : null),
}))
vi.mock('../../../src/main/session-helper/helper-pty', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-helper/helper-pty')>()),
  setHeldLinkNotice: (notice: typeof H.notice) => { H.notice = notice },
  setLinkRetryNotice: (notice: typeof H.retryNotice) => { H.retryNotice = notice },
}))

const send = vi.fn()
const mainFrame = {}
let destroyed = false
const webContents = { send, mainFrame }
let win: unknown = { isDestroyed: () => destroyed, webContents }

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')
registerPtyHandlers(() => win as never)

const fromApp = { sender: webContents, senderFrame: mainFrame }
const press = (e: unknown, id: unknown) => H.handlers.get(IPC.PTY_RECONNECT_HELD)!(e, id)

beforeEach(() => {
  send.mockClear()
  H.reconnectTab.mockClear()
  H.killPty.mockClear()
  H.spawnPty.mockClear()
  H.manager = true
  H.remote.mockReset()
  H.remote.mockImplementation(() => 'gone')
  destroyed = false
  win = { isDestroyed: () => destroyed, webContents }
})

describe('a held tab\'s link, to the app\'s window', () => {
  it('goes on the one channel as { sessionId, link, terminal }', () => {
    expect(IPC.PTY_HELD_LINK).toBe('pty:heldLink')
    expect(H.notice).toBeTypeOf('function')
    H.notice!('s-1', 'up', 3)
    H.notice!('s-1', 'off', 3)
    expect(send.mock.calls).toEqual([['pty:heldLink', { sessionId: 's-1', link: 'up', terminal: 3 }], ['pty:heldLink', { sessionId: 's-1', link: 'off', terminal: 3 }]])
  })

  it('no window, or one destroyed: nothing is sent, and nothing throws', () => {
    destroyed = true
    expect(() => H.notice!('s-1', 'off', 1)).not.toThrow()
    win = null
    expect(() => H.notice!('s-1', 'off', 1)).not.toThrow()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('a tab\'s retry word (2.1.3-beta.40), to the app\'s window', () => {
  it('goes on the one channel as { sessionId, terminal, word }, and nothing else goes with it', () => {
    expect(IPC.PTY_LINK_RETRY).toBe('pty:linkRetry')
    expect(H.retryNotice).toBeTypeOf('function')
    H.retryNotice!('s-1', 'retrying', 3)
    H.retryNotice!('s-1', 'gaveup', 3)
    expect(send.mock.calls).toEqual([['pty:linkRetry', { sessionId: 's-1', terminal: 3, word: 'retrying' }], ['pty:linkRetry', { sessionId: 's-1', terminal: 3, word: 'gaveup' }]])
  })

  it('no window, or one destroyed: nothing is sent, and nothing throws', () => {
    destroyed = true
    expect(() => H.retryNotice!('s-1', 'back', 1)).not.toThrow()
    win = null
    expect(() => H.retryNotice!('s-1', 'back', 1)).not.toThrow()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('pty:reconnectHeld', () => {
  it('the app\'s window\'s press goes to the manager by the tab\'s id, and its answer comes back; nothing is killed or spawned', async () => {
    expect(IPC.PTY_RECONNECT_HELD).toBe('pty:reconnectHeld')
    expect(await press(fromApp, 's-1')).toBe('started')
    expect(H.reconnectTab).toHaveBeenCalledWith('s-1')
    H.reconnectTab.mockReturnValueOnce('linked')
    expect(await press(fromApp, 's-1')).toBe('linked')
    expect(H.killPty).not.toHaveBeenCalled()
    expect(H.spawnPty).not.toHaveBeenCalled()
  })

  it('another sender, or another frame of the window, is answered gone and nothing is asked', async () => {
    expect(await press({ sender: {}, senderFrame: mainFrame }, 's-1')).toBe('gone')
    expect(await press({ sender: webContents, senderFrame: {} }, 's-1')).toBe('gone')
    expect(H.reconnectTab).not.toHaveBeenCalled()
  })

  it('an id that is not text of 1 to 200 characters is answered gone and nothing is asked', async () => {
    for (const bad of [undefined, null, 7, { id: 's-1' }, '', 'x'.repeat(201)]) expect(await press(fromApp, bad)).toBe('gone')
    expect(H.reconnectTab).not.toHaveBeenCalled()
    expect(await press(fromApp, 'x'.repeat(200))).toBe('started')
  })

  it('with no session helper it answers gone', async () => {
    H.manager = false
    expect(await press(fromApp, 's-1')).toBe('gone')
  })

  it('this computer\'s own held tab: the owner of the remote tabs is not asked', async () => {
    H.remote.mockImplementation(() => 'restart')
    expect(await press(fromApp, 's-1')).toBe('started')
    expect(H.remote).not.toHaveBeenCalled()
  })

  for (const answer of ['started', 'linked', 'ended', 'restart', 'gone'] as const) {
    it(`a tab this computer does not hold: the owner's answer (${answer}) is the door's, and nothing is killed or spawned`, async () => {
      H.reconnectTab.mockReturnValueOnce('gone')
      H.remote.mockImplementation(() => answer)
      expect(await press(fromApp, 'far-1')).toBe(answer)
      expect(H.remote).toHaveBeenCalledWith('far-1')
      expect(H.killPty).not.toHaveBeenCalled()
      expect(H.spawnPty).not.toHaveBeenCalled()
    })
  }

  it('with no session helper on this computer, a tab of another machine is the owner\'s all the same', async () => {
    H.manager = false
    H.remote.mockImplementation(() => 'ended')
    expect(await press(fromApp, 'far-1')).toBe('ended')
  })

  it('another sender, or an id of the wrong shape: the owner is not asked either', async () => {
    H.remote.mockImplementation(() => 'restart')
    expect(await press({ sender: {}, senderFrame: mainFrame }, 'far-1')).toBe('gone')
    for (const bad of [undefined, 7, '', 'x'.repeat(201)]) expect(await press(fromApp, bad)).toBe('gone')
    expect(H.remote).not.toHaveBeenCalled()
  })
})

describe('remote:reach (2.1.3-beta.42), to the app\'s window', () => {
  const read = (e: unknown) => H.handlers.get(IPC.REMOTE_REACH_READ)!(e)

  it('the view goes on its one channel to the app\'s window, as main has it', () => {
    expect(IPC.REMOTE_REACH).toBe('remote:reach')
    expect(H.sink).toBeTypeOf('function')
    H.sink!(H.view)
    expect(send.mock.calls).toEqual([['remote:reach', H.view]])
  })

  it('no window, or one destroyed: nothing is sent, and nothing throws', () => {
    destroyed = true
    expect(() => H.sink!(H.view)).not.toThrow()
    win = null
    expect(() => H.sink!(H.view)).not.toThrow()
    expect(send).not.toHaveBeenCalled()
  })

  it('a window that reloaded reads the view now; any other sender or frame reads nothing', () => {
    expect(IPC.REMOTE_REACH_READ).toBe('remote:reachRead')
    expect(read(fromApp)).toBe(H.view)
    expect(read({ sender: {}, senderFrame: mainFrame })).toBeNull()
    expect(read({ sender: webContents, senderFrame: {} })).toBeNull()
  })
})
