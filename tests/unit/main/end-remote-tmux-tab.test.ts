/**
 * ssh:endRemote — a tab the session helper attached to its session under tmux
 * (2.1.3-beta.39, lane LEG39, PR 1).
 *
 * The handler asks remote-helper/index.ts endRemoteTmuxTab for the tab FIRST,
 * with nothing before it that reads a config or a keychain slot or yields: End
 * reads its tab as the call arrives, since the renderer's kill follows at once
 * (end-remote-detached-fallback.test.ts pins the same order for the usual
 * path's End). A tab it answers for is ended through the ender and never
 * reaches the usual path's End; any other tab goes on as before.
 *
 * Mutants this must catch: the hook missing (a tab under tmux reaches the usual
 * path's End, which finds no target); the hook after the saved config's
 * credentials are read; the usual path's End run as well; a Restart's End
 * (payload `restart`) skipping it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
}))
const endSshRemoteDetailed = vi.fn(async () => ({ outcome: 'no-target' }))
const endSshRemoteForRestart = vi.fn(async () => ({ outcome: 'no-target' }))
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn(), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(),
  endSshRemoteDetailed, endSshRemoteForRestart, probeTmuxLive: vi.fn(),
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
const readConfig = vi.fn((key: string) => (key === 'configs' ? [{ id: 'cfgA', sessionType: 'ssh', sshConfig: { host: 'pi.local', port: 22, username: 'ops', remotePath: '~' } }] : null))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: (k: string) => readConfig(k) }))
const loadCredential = vi.fn(() => null)
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => loadCredential() }))
vi.mock('../../../src/main/session-state', () => ({ readDetachedRemotesRegistry: () => [] }))
const endRemoteTmuxTab = vi.fn<(id: string) => Promise<{ outcome: string }> | null>(() => null)
vi.mock('../../../src/main/remote-helper', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/remote-helper')>()), endRemoteTmuxTab: (id: string) => endRemoteTmuxTab(id) }))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
registerPtyHandlers(() => ({} as never))
const endRemote = handlers.get('ssh:endRemote')!
const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'

beforeEach(() => {
  endSshRemoteDetailed.mockClear()
  endSshRemoteForRestart.mockClear()
  endRemoteTmuxTab.mockReset().mockReturnValue(null)
  readConfig.mockClear()
  loadCredential.mockClear()
})

describe('ssh:endRemote for a tab attached to its session under tmux', () => {
  it('a tab the helper answers for: its End is the answer, and the usual path is never asked', async () => {
    endRemoteTmuxTab.mockReturnValue(Promise.resolve({ outcome: 'completed' }))
    expect(await endRemote({}, SID)).toEqual({ outcome: 'completed' })
    expect(await endRemote({}, { sessionId: SID, configId: 'cfgA' })).toEqual({ outcome: 'completed' })
    expect(await endRemote({}, { sessionId: SID, configId: 'cfgA', restart: true })).toEqual({ outcome: 'completed' })
    expect(endRemoteTmuxTab.mock.calls).toEqual([[SID], [SID], [SID]])
    expect(endSshRemoteDetailed).not.toHaveBeenCalled()
    expect(endSshRemoteForRestart).not.toHaveBeenCalled()
  })

  it('asked first: before any saved config or keychain slot is read', async () => {
    endRemoteTmuxTab.mockImplementation(() => {
      expect(readConfig).not.toHaveBeenCalled()
      expect(loadCredential).not.toHaveBeenCalled()
      return Promise.resolve({ outcome: 'failed' })
    })
    expect(await endRemote({}, { sessionId: SID, configId: 'cfgA' })).toEqual({ outcome: 'failed' })
    expect(readConfig).not.toHaveBeenCalled()
  })

  it('any other tab goes on to the usual path\'s End, as before', async () => {
    await endRemote({}, SID)
    expect(endRemoteTmuxTab).toHaveBeenCalledWith(SID)
    expect(endSshRemoteDetailed).toHaveBeenCalledTimes(1)
    await endRemote({}, { sessionId: SID, restart: true })
    expect(endSshRemoteForRestart).toHaveBeenCalledTimes(1)
  })
})
