/**
 * ssh:checkDetachedLive for a session the session helper keeps (plan
 * 2.1.3-beta.19 section 1.2): a left-running 'helper'
 * entry's liveness is list mode's answer on its machine (one exec). A session
 * an earlier build left under tmux is asked of its machine in one exec through
 * the migration's runner (remoteTmuxLiveness; 2.1.3-beta.40, lane LEG39, PR 6:
 * the old tmux probe over a connection of its own is deleted with the old SSH
 * path). A query that holds both kinds asks both at once, and either part not
 * answering makes the whole answer unverified (fail-open: nothing is pruned).
 *
 * Mutants this must catch: a query with both kinds answered unverified (the
 * helper's part never checked); the tmux ids dropped from a verified answer
 * (their cards pruned as dead); one part's non-answer read as "none run".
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
const remoteHelperLiveness = vi.fn(async (_t: unknown, ids: readonly string[]) => ({ outcome: 'verified' as 'verified' | 'unverified', liveSessionIds: [...ids] }))
const remoteTmuxLiveness = vi.fn(async (_t: unknown, ids: readonly string[]) => ({ outcome: 'verified' as 'verified' | 'unverified', liveSessionIds: [...ids] }))
vi.mock('../../../src/main/remote-helper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper')>()),
  remoteHelperLiveness: (t: unknown, ids: readonly string[]) => remoteHelperLiveness(t, ids),
  remoteTmuxLiveness: (t: unknown, ids: readonly string[]) => remoteTmuxLiveness(t, ids),
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (key: string) => (key === 'configs' ? [{ id: 'cfgA', sessionType: 'ssh', sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' } }] : null),
}))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => undefined }))
let registryOnDisk: unknown[] = []
vi.mock('../../../src/main/session-state', () => ({ readDetachedRemotesRegistry: () => registryOnDisk }))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')
registerPtyHandlers(() => ({} as never))
const check = handlers.get(IPC.SSH_CHECK_DETACHED_LIVE)!

const DID = '0123456789abcdef0123456789abcdef'
const entry = (sessionId: string, over: Record<string, unknown> = {}) => ({
  sessionId, configId: 'cfgA', host: 'pi.lan', username: 'dev', remotePath: '~/work', port: 22, runtime: { type: 'host' }, mux: 'tmux', label: 'Pi', detachedAt: 1, ...over,
})

beforeEach(() => {
  remoteHelperLiveness.mockClear()
  remoteHelperLiveness.mockImplementation(async (_t, ids) => ({ outcome: 'verified', liveSessionIds: [...ids] }))
  remoteTmuxLiveness.mockClear()
  remoteTmuxLiveness.mockImplementation(async (_t, ids) => ({ outcome: 'verified', liveSessionIds: [...ids] }))
  registryOnDisk = []
})

describe('ssh:checkDetachedLive: a helper entry\'s liveness is list mode\'s', () => {
  it('helper entries only: one list on their machine', async () => {
    registryOnDisk = [entry('kept-1', { mux: 'helper', did: DID }), entry('kept-2', { mux: 'helper', did: DID })]
    remoteHelperLiveness.mockImplementation(async () => ({ outcome: 'verified', liveSessionIds: ['kept-1'] }))
    const res = await check({}, { configId: 'cfgA', sessionIds: ['kept-1', 'kept-2'] })
    expect(remoteHelperLiveness).toHaveBeenCalledTimes(1)
    expect(remoteHelperLiveness.mock.calls[0][0]).toMatchObject({ host: 'pi.lan', port: 22, username: 'dev' })
    expect(remoteHelperLiveness.mock.calls[0][1]).toEqual(['kept-1', 'kept-2'])
    expect(res).toEqual({ outcome: 'verified', liveSessionIds: ['kept-1'] })
  })

  it('tmux entries only: asked of the machine\'s tmux, on the config\'s own host, and no list is asked', async () => {
    registryOnDisk = [entry('tmux-1'), entry('tmux-2')]
    remoteTmuxLiveness.mockImplementation(async () => ({ outcome: 'verified', liveSessionIds: ['tmux-2'] }))
    const res = await check({}, { configId: 'cfgA', sessionIds: ['tmux-1', 'tmux-2'] })
    expect(remoteHelperLiveness).not.toHaveBeenCalled()
    expect(remoteTmuxLiveness).toHaveBeenCalledTimes(1)
    expect(remoteTmuxLiveness.mock.calls[0][0]).toMatchObject({ host: 'pi.lan', port: 22, username: 'dev' })
    expect(remoteTmuxLiveness.mock.calls[0][1]).toEqual(['tmux-1', 'tmux-2'])
    expect(res).toEqual({ outcome: 'verified', liveSessionIds: ['tmux-2'] })
  })

  it('both kinds: each part is asked only its own ids, and the answer is both parts\' live ids', async () => {
    registryOnDisk = [entry('kept-1', { mux: 'helper', did: DID }), entry('kept-2', { mux: 'helper', did: DID }), entry('tmux-1')]
    remoteHelperLiveness.mockImplementation(async () => ({ outcome: 'verified', liveSessionIds: ['kept-2'] }))
    remoteTmuxLiveness.mockImplementation(async () => ({ outcome: 'verified', liveSessionIds: ['tmux-1'] }))
    const res = await check({}, { configId: 'cfgA', sessionIds: ['kept-1', 'tmux-1', 'kept-2'] })
    expect(remoteHelperLiveness.mock.calls[0][1]).toEqual(['kept-1', 'kept-2'])
    expect(remoteTmuxLiveness.mock.calls[0][1]).toEqual(['tmux-1'])
    // kept-1 and no other id is read as gone: the whole answer is verified, so its card may be pruned.
    expect(res).toEqual({ outcome: 'verified', liveSessionIds: ['kept-2', 'tmux-1'] })
  })

  it('both kinds, one part not answering: unverified, whole (nothing is pruned on half an answer)', async () => {
    registryOnDisk = [entry('kept-1', { mux: 'helper', did: DID }), entry('tmux-1')]
    remoteTmuxLiveness.mockImplementation(async () => ({ outcome: 'unverified', liveSessionIds: [] }))
    expect(await check({}, { configId: 'cfgA', sessionIds: ['kept-1', 'tmux-1'] })).toEqual({ outcome: 'unverified', liveSessionIds: [] })
    remoteTmuxLiveness.mockImplementation(async (_t, ids) => ({ outcome: 'verified', liveSessionIds: [...ids] }))
    remoteHelperLiveness.mockImplementation(async () => ({ outcome: 'unverified', liveSessionIds: [] }))
    expect(await check({}, { configId: 'cfgA', sessionIds: ['kept-1', 'tmux-1'] })).toEqual({ outcome: 'unverified', liveSessionIds: [] })
  })

  it('no ids: verified and empty, and nothing is asked', async () => {
    expect(await check({}, { configId: 'cfgA', sessionIds: [] })).toEqual({ outcome: 'verified', liveSessionIds: [] })
    expect(remoteHelperLiveness).not.toHaveBeenCalled()
    expect(remoteTmuxLiveness).not.toHaveBeenCalled()
  })

  it('a list that did not answer makes the whole answer unverified (nothing pruned)', async () => {
    registryOnDisk = [entry('kept-1', { mux: 'helper', did: DID })]
    remoteHelperLiveness.mockImplementation(async () => ({ outcome: 'unverified', liveSessionIds: [] }))
    const res = await check({}, { configId: 'cfgA', sessionIds: ['kept-1'] })
    expect(res).toEqual({ outcome: 'unverified', liveSessionIds: [] })
  })
})
