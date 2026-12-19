/**
 * ssh:endRemote of a tab that is not attached to its session under tmux
 * (2.1.3-beta.39, containers under machines, PR 2; rewritten for 2.1.3-beta.40,
 * lane LEG39, PR 6, and again in its review round 1).
 *
 * A container tab's program runs in a container the session helper was placed
 * in: there is no tmux session on the machine and no exec of the app's own in
 * the container to end, and closing the tab lets go of its container itself
 * (container.ts tabEnded). The old End rebuilt a target from the saved config,
 * with the config's runtime and saved sudo password, and ran a second way into
 * the container by NAME, outside the helper (the saved sudo password fed to a
 * sudo there). That End is deleted with the old SSH path: for a tab the helper
 * runs the answer is 'no-target', and nothing is read from the saved config or
 * the keychain.
 *
 * A session an earlier build left running under tmux with NO tab open (Remove of
 * its Remote Resumable card, which names the config) is ended through the
 * migration's ender on the machine that saved config reaches (remote-helper
 * endLeftTmuxSession): its answer is the End's. Refused where the config is
 * gone or is not an SSH one, where the app has no record of that session left
 * running or the config now reaches a different destination than the record's
 * (#54), and for a Restart's End. The keychain is read
 * by nothing: the ender signs in by the machine's own record.
 *
 * Mutants this must catch: the card's Remove answering 'no-target' with nothing
 * ended (the review's regression); the saved config's host rather than the
 * recorded destination checked; a Restart's End or a tab the helper runs
 * ended through the config; a host taken from the payload.
 *
 * Driven through the real handler on a fake ipcMain, with the configs file,
 * the registry, the keychain and pty-manager mocked; which tabs went through the
 * helper, and what the machine's End answers, are the test's own.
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
const logWarn = vi.fn()
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: (...a: unknown[]) => logWarn(...a), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))

const configReads: string[] = []
let configs: unknown[] = []
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (key: string) => { configReads.push(key); return key === 'configs' ? configs : null },
}))
const credentialReads: string[] = []
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: (k: string) => { credentialReads.push(k); return null } }))
let registry: unknown[] = []
vi.mock('../../../src/main/session-state', () => ({ readDetachedRemotesRegistry: () => registry }))
// Which tabs the session helper runs, and what the ender of a session left under tmux answers: the test's own.
const helperTabs = new Set<string>()
const endLeft = vi.fn<(target: { host: string; port: number; username: string }, sessionId: string) => Promise<{ outcome: string }>>(async () => ({ outcome: 'completed' }))
vi.mock('../../../src/main/remote-helper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper')>()),
  isRemoteHelperTab: (id: string) => helperTabs.has(id),
  endLeftTmuxSession: (t: { host: string; port: number; username: string }, id: string) => endLeft(t, id),
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
registerPtyHandlers(() => ({} as never))
const endRemote = handlers.get('ssh:endRemote')!

const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'
const savedConfig = (over: Record<string, unknown> = {}) => ({ id: 'cfgA', sessionType: 'ssh', sshConfig: { host: 'pi.local', port: 2222, username: 'ops', remotePath: '~' }, ...over })
const entry = (over: Record<string, unknown> = {}) => ({ sessionId: SID, configId: 'cfgA', host: 'pi.local', username: 'ops', remotePath: '~', port: 2222, mux: 'tmux', label: 'Pi', detachedAt: 1, ...over })

beforeEach(() => {
  helperTabs.clear()
  configReads.length = 0
  credentialReads.length = 0
  configs = [savedConfig()]
  registry = [entry()]
  endLeft.mockReset().mockResolvedValue({ outcome: 'completed' })
  logWarn.mockClear()
})

describe('ssh:endRemote of a tab that is not attached to its session under tmux', () => {
  it('a tab the helper runs: no target, no second way into the container by name, and the saved config and keychain are read by nothing', async () => {
    helperTabs.add(SID)
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA' })).resolves.toEqual({ outcome: 'no-target' })
    expect(configReads).toEqual([])
    expect(credentialReads).toEqual([])
    expect(endLeft).not.toHaveBeenCalled()
  })

  it('a Restart\'s End has none either, for a tab the helper runs or any other', async () => {
    helperTabs.add(SID)
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA', restart: true })).resolves.toEqual({ outcome: 'no-target' })
    helperTabs.clear()
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA', restart: true })).resolves.toEqual({ outcome: 'no-target' })
    expect(credentialReads).toEqual([])
    expect(endLeft).not.toHaveBeenCalled()
  })

  it('the bare session id the End-vs-Leave dialog sends is taken too: nothing names a config, so nothing is ended', async () => {
    await expect(endRemote({}, SID)).resolves.toEqual({ outcome: 'no-target' })
    expect(configReads).toEqual([])
    expect(endLeft).not.toHaveBeenCalled()
  })
})

describe('ssh:endRemote of a session left running under tmux with no tab open (the card\'s Remove)', () => {
  it('ended through the ender on the machine the saved config reaches: its host, port and user, and its answer', async () => {
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA' })).resolves.toEqual({ outcome: 'completed' })
    expect(endLeft.mock.calls).toEqual([[{ host: 'pi.local', port: 2222, username: 'ops' }, SID]])
    // The ender signs in by the machine's own record: no keychain slot of the config is read.
    expect(credentialReads).toEqual([])
  })

  it('the machine\'s own answers reach the window as they are: failed, and no-target for a machine not added', async () => {
    endLeft.mockResolvedValueOnce({ outcome: 'failed' })
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA' })).resolves.toEqual({ outcome: 'failed' })
    endLeft.mockResolvedValueOnce({ outcome: 'no-target' })
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA' })).resolves.toEqual({ outcome: 'no-target' })
  })

  it('a config that names no port reaches the default port', async () => {
    configs = [savedConfig({ sshConfig: { host: 'pi.local', username: 'ops', remotePath: '~' } })]
    registry = [entry({ port: undefined })]
    await endRemote({}, { sessionId: SID, configId: 'cfgA' })
    expect(endLeft.mock.calls[0][0]).toEqual({ host: 'pi.local', port: 22, username: 'ops' })
  })

  it('a session with no record of its own is refused, whatever config is named with it: nothing runs, and the log says why', async () => {
    for (const none of [[], [entry({ sessionId: 'ffffffffffffffffffffffff' })]]) {
      registry = none
      logWarn.mockClear()
      await expect(endRemote({}, { sessionId: SID, configId: 'cfgA' })).resolves.toEqual({ outcome: 'no-target' })
      expect(endLeft).not.toHaveBeenCalled()
      expect(logWarn.mock.calls.some((c) => String(c[0]).includes('no record of it'))).toBe(true)
    }
  })

  it('the config now reaches a different destination than the session was left on (#54): nothing runs, no-target, and the log says why', async () => {
    registry = [entry({ host: 'other.lan' })]
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA' })).resolves.toEqual({ outcome: 'no-target' })
    expect(endLeft).not.toHaveBeenCalled()
    expect(logWarn.mock.calls.some((c) => String(c[0]).includes('different destination'))).toBe(true)
  })

  it('the saved config is gone, or is not an SSH one: no-target, nothing ended', async () => {
    configs = []
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA' })).resolves.toEqual({ outcome: 'no-target' })
    configs = [savedConfig({ sessionType: 'local', sshConfig: undefined })]
    await expect(endRemote({}, { sessionId: SID, configId: 'cfgA' })).resolves.toEqual({ outcome: 'no-target' })
    expect(endLeft).not.toHaveBeenCalled()
  })

  it('a config id that is not a config id is refused before anything is read', async () => {
    await expect(endRemote({}, { sessionId: SID, configId: '../cfg' })).rejects.toThrow()
    expect(configReads).toEqual([])
    expect(endLeft).not.toHaveBeenCalled()
  })
})
