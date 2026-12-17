/**
 * ssh:endRemote for a tab that went through the session helper (2.1.3-beta.39,
 * containers under machines, PR 2).
 *
 * A container tab's program runs in a container the session helper was placed
 * in: there is no tmux session on the machine and no exec of the app's own in
 * the container to end, and closing the tab lets go of its container itself
 * (container.ts tabEnded). The old End rebuilt a target from the saved config,
 * with the config's runtime and saved sudo password, and ran a second way into
 * the container by NAME, outside the helper (the saved sudo password fed to a
 * sudo there). For a tab the helper runs, End has no target now; for any other
 * tab nothing changes (the detached fallback's own file, end-remote-detached-
 * fallback.test.ts, holds it).
 *
 * Driven through the real handler on a fake ipcMain, with the configs file,
 * the keychain and pty-manager mocked; which tabs went through the helper is
 * the test's own set.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
}))
const endSshRemoteDetailed = vi.fn()
const endSshRemoteForRestart = vi.fn()
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn(), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(),
  endSshRemoteDetailed, endSshRemoteForRestart, probeTmuxLive: vi.fn(),
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))

let configsOnDisk: unknown = null
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (key: string) => (key === 'configs' ? configsOnDisk : null),
}))
const vault: Record<string, string> = {}
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: (k: string) => vault[k] ?? null }))
vi.mock('../../../src/main/session-state', () => ({ readDetachedRemotesRegistry: () => [] }))
// Which tabs the session helper runs: the test's own set.
const helperTabs = new Set<string>()
vi.mock('../../../src/main/remote-helper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper')>()),
  isRemoteHelperTab: (id: string) => helperTabs.has(id),
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
registerPtyHandlers(() => ({} as never))
const endRemote = handlers.get('ssh:endRemote')!

const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'
const IN_A_BOX = { runtime: { type: 'container', engine: 'podman', container: 'dev', sudo: true } }
const cfg = (id: string, extra: Record<string, unknown> = {}) => ({ id, sessionType: 'ssh', sshConfig: { host: 'pi.local', port: 2222, username: 'ops', remotePath: '~/work', ...extra } })

beforeEach(() => {
  endSshRemoteDetailed.mockClear()
  endSshRemoteForRestart.mockReset()
  helperTabs.clear()
  for (const k of Object.keys(vault)) delete vault[k]
  configsOnDisk = [cfg('cfgA', IN_A_BOX)]
  vault['cfgA'] = 'pw-A'
  vault['cfgA_sudo'] = 'sudo-A'
})

describe('ssh:endRemote of a container tab the session helper runs', () => {
  it('has no target: no second way into the container by name, and the saved sudo password is read by nothing', async () => {
    helperTabs.add(SID)
    await endRemote({}, { sessionId: SID, configId: 'cfgA' })
    expect(endSshRemoteDetailed).toHaveBeenCalledTimes(1)
    expect(endSshRemoteDetailed.mock.calls[0]).toEqual([SID, undefined])
  })

  it('a Restart\'s End has none either', async () => {
    helperTabs.add(SID)
    await endRemote({}, { sessionId: SID, configId: 'cfgA', restart: true })
    expect(endSshRemoteForRestart).toHaveBeenCalledTimes(1)
    expect(endSshRemoteForRestart.mock.calls[0]).toEqual([SID, undefined])
  })

  it('a tab the helper does not run (a container config with a command of its own on a fish machine, which keeps the usual path until its step form lands; a left-running session) keeps its target, the runtime and the saved sudo password with it', async () => {
    await endRemote({}, { sessionId: SID, configId: 'cfgA' })
    expect(endSshRemoteDetailed.mock.calls[0]).toEqual([SID, expect.objectContaining({ host: 'pi.local', runtime: IN_A_BOX.runtime, sudoPassword: 'sudo-A', password: 'pw-A' })])
  })

  it('another tab\'s id is not a helper tab\'s: only the tab asked about counts', async () => {
    helperTabs.add('other-tab-id-0123456789ab')
    await endRemote({}, { sessionId: SID, configId: 'cfgA' })
    expect((endSshRemoteDetailed.mock.calls[0] as [string, unknown])[1]).toBeDefined()
  })
})
