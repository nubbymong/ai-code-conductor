/**
 * ssh:endRemote of a tab that is not attached to its session under tmux
 * (2.1.3-beta.39, containers under machines, PR 2; rewritten for 2.1.3-beta.40,
 * lane LEG39, PR 6).
 *
 * A container tab's program runs in a container the session helper was placed
 * in: there is no tmux session on the machine and no exec of the app's own in
 * the container to end, and closing the tab lets go of its container itself
 * (container.ts tabEnded). The old End rebuilt a target from the saved config,
 * with the config's runtime and saved sudo password, and ran a second way into
 * the container by NAME, outside the helper (the saved sudo password fed to a
 * sudo there). That End is deleted with the old SSH path: for any tab that is
 * not attached to its session under tmux (end-remote-tmux-tab.test.ts) the
 * answer is 'no-target', and nothing is read from the saved config or the
 * keychain.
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
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn(), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(),
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))

const configReads: string[] = []
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (key: string) => { configReads.push(key); return null },
}))
const credentialReads: string[] = []
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: (k: string) => { credentialReads.push(k); return null } }))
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

beforeEach(() => {
  helperTabs.clear()
  configReads.length = 0
  credentialReads.length = 0
})

describe('ssh:endRemote of a tab that is not attached to its session under tmux', () => {
  it('a tab the helper runs: no target, no second way into the container by name, and the saved config and keychain are read by nothing', async () => {
    helperTabs.add(SID)
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA' })).resolves.toEqual({ outcome: 'no-target' })
    expect(configReads).toEqual([])
    expect(credentialReads).toEqual([])
  })

  it('a Restart\'s End has none either', async () => {
    helperTabs.add(SID)
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA', restart: true })).resolves.toEqual({ outcome: 'no-target' })
    expect(credentialReads).toEqual([])
  })

  it('a tab the helper does not run (a left-running session an earlier build kept): the same answer, and nothing is rebuilt from the saved config', async () => {
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA' })).resolves.toEqual({ outcome: 'no-target' })
    expect(configReads).toEqual([])
    expect(credentialReads).toEqual([])
  })

  it('the bare session id the End-vs-Leave dialog sends is taken too', async () => {
    await expect(endRemote({}, SID)).resolves.toEqual({ outcome: 'no-target' })
  })
})
