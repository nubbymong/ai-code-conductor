// UNKN43 (2.1.3-beta.43): a start that names an assistant this version does not have is refused at pty:spawn with the one sentence, before
// anything is touched: no program, no ssh, no helper session, no account folder, no hook file. Node-only, nothing is started.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  spawned: [] as unknown[],
  prepared: [] as string[],
  asked: [] as string[],
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
  app: { getVersion: () => '9.9.9-test' },
}))
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn((...a: unknown[]) => { h.spawned.push(a[2]) }), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(), endSshRemote: vi.fn(),
  beginSpawnPreparation: vi.fn((_win: unknown, id: string) => { h.prepared.push(id); return { current: true, spawn: (o: unknown) => { h.spawned.push(o) }, abandon: vi.fn() } }),
  holdsCodexLaunchLease: () => false, codexLaunchLeaseTaken: () => false,
  isSessionLiveOrStarting: () => false, getKeptCodexConversationSource: () => undefined, getKeptCodexConversation: () => undefined,
  codexRunEnded: async () => true, endAgentRunsInFolder: vi.fn(async () => true),
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => 'C:/res' }))
vi.mock('../../../src/main/ask-conductor/ask-mod', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ask-conductor/ask-mod')>()),
  askModAhead: vi.fn(async () => null),
  askModForLaunch: vi.fn(() => null),
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => { h.asked.push('credential'); return null } }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({
    prepareLaunch: async () => { h.asked.push('account'); return { ok: false, code: 'provider-disabled', message: 'x' } },
    snapshot: () => ({ providers: [] }),
    remoteLaunchRefusal: () => null,
  }),
}))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')

const webContents = { mainFrame: { id: 'top' } }
registerPtyHandlers(() => ({ isDestroyed: () => false, webContents }) as never)
const spawn = h.handlers.get('pty:spawn')!
const SID = 'unkn1111unkn1111unkn1111'
const SENTENCE = 'This version of the app does not have futureai. Update the app to use this session.'

beforeEach(() => { h.spawned = []; h.prepared = []; h.asked = [] })

describe('a start that names an assistant this version does not have', () => {
  it.each([
    ['a tab here', { cwd: 'C:/work', provider: 'futureai' }],
    ['a tab on another machine', { provider: 'futureai', ssh: { host: 'host.example', port: 22, username: 'sam', remotePath: '~' } }],
  ])('is refused with the sentence, and nothing starts: %s', async (_name, options) => {
    await expect(Promise.resolve().then(() => spawn({}, SID, options))).rejects.toThrow(SENTENCE)
    expect(h.spawned).toEqual([])
    expect(h.prepared).toEqual([])
    expect(h.asked).toEqual([])
  })

  it('a Terminal only entry that names it starts as a terminal, with nothing of that assistant', async () => {
    await spawn({}, SID, { cwd: 'C:/work', provider: 'futureai', shellOnly: true, providerAccountId: 'acct-0123456789abcdef', profileId: 'profile-x' })
    expect(h.spawned).toHaveLength(1)
    expect(JSON.stringify(h.spawned)).not.toContain('futureai')
    expect(JSON.stringify(h.spawned)).not.toContain('acct-0123456789abcdef')
  })

  it('cleans and cuts an id that is not plain text before it shows it', async () => {
    const id = 'x\u202e' + 'y'.repeat(200)
    await expect(Promise.resolve().then(() => spawn({}, SID, { cwd: 'C:/work', provider: id }))).rejects.toThrow(/^This version of the app does not have x y{58}\. /)
    expect(h.spawned).toEqual([])
  })
})
