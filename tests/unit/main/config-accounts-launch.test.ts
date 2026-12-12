// 2.1.3-beta.37 (crash recovery, phase 2): a start on This computer notes its
// config's account in the config accounts record, from spawnSession, once the
// launch is taken (after settleConfigLaunch): the account the request named,
// its provider, and whether this is a restored tab's first start (which only
// fills a key that has none). A terminal only tab, Ask Conductor, a start with
// no config, an SSH start (the session helper's start notes its own, in
// remote-helper/index.ts) and a start refused before it was taken note nothing.
// Nothing of the launch changes for the record, and a record that throws
// stops no launch.
//
// Driven through the real pty:spawn handler on a fake ipcMain; the PTY layer,
// the configs file and the keychain are stood in for. Nothing is started.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'

/** The provider whose accounts are the app's own profiles, and one whose
 *  accounts are registry accounts (named from the list, in its order). */
const [PROFILES, REGISTRY] = PROVIDER_IDS

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  listeners: new Map<string, (...a: unknown[]) => unknown>(),
  notes: [] as unknown[],
  noteThrows: false,
  refused: null as null | { message: string },
  configs: [] as unknown[],
}))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) },
    on: (ch: string, fn: (...a: unknown[]) => unknown) => { h.listeners.set(ch, fn) },
  },
  BrowserWindow: class {},
  app: { getVersion: () => '0.0.0', getPath: () => '/mock/userData' },
}))
const spawnPty = vi.fn()
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(), endSshRemote: vi.fn(),
  isSessionLiveOrStarting: () => false,
  // Ask Conductor ends the runs in its help folder first.
  endAgentRunsInFolder: async () => true,
  // A launch that waits for work in main first (a registry account's lease) is
  // a prepared spawn: here it goes straight on.
  beginSpawnPreparation: (win: unknown, id: string) => ({ current: true, spawn: (o: unknown) => spawnPty(win, id, o), abandon: () => {} }),
}))
vi.mock('../../../src/main/config-accounts', () => ({
  noteConfigLaunch: (n: unknown) => { if (h.noteThrows) throw new Error('record gone'); h.notes.push(n) },
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res' }))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: () => '/res/help', helpWorkspaceDir: () => '/res/help', prepareHelpWorkspaceAhead: async () => {} }))
vi.mock('../../../src/main/ask-conductor/ask-mod', () => ({ askModAhead: () => null, askModForLaunch: () => null }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: (key: string) => (key === 'configs' ? h.configs : null) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => h.refused, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({
    remoteLaunchRefusal: () => null,
    snapshot: () => ({ accounts: [] }),
    prepareLaunch: async (req: { providerAccountId?: string }) => ({
      ok: true, lease: { accountId: req.providerAccountId ?? 'acct-0000000000000000', release: () => {} }, executable: 'x', env: {}, sessionsDir: '/s', home: '/h',
    }),
  }),
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
// The app's own window and its main frame (trusted-sender.ts).
const appFrame = { frame: 'app' }
const appWindow = { isDestroyed: () => false, webContents: { mainFrame: appFrame, send: vi.fn() } }
registerPtyHandlers(() => appWindow as never)
const fromApp = { sender: appWindow.webContents, senderFrame: appFrame }
const spawn = (id: string, options: Record<string, unknown>) => h.handlers.get('pty:spawn')!(fromApp, id, { cwd: 'C:/w', ...options })
const restored = (ids: string[]) => h.listeners.get('pty:tabsRestored')!(fromApp, ids.map((id) => ({ id })))

const PROFILE_B = 'profile-bravo2'
const ACCT_B = 'acct-fedcba9876543210'
const CFG = 'cfgA1'
let n = 0
const SID = () => `a1b2c3d4e5f6a1b2c3d4e5${String(++n).padStart(2, '0')}`

beforeEach(() => {
  spawnPty.mockClear()
  h.notes = []
  h.noteThrows = false
  h.refused = null
  h.configs = [{ id: CFG, sessionType: 'local', allowMultiSpawn: true }]
})

describe('a start on This computer notes its config\'s account', () => {
  it('the account the request named, its provider and the config, once the launch is taken', async () => {
    await spawn(SID(), { configId: CFG, provider: PROFILES, profileId: PROFILE_B })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(h.notes).toEqual([{ configId: CFG, providerId: PROFILES, profileId: PROFILE_B, providerAccountId: undefined, seedOnly: false, sessionId: expect.any(String) }])
  })

  it('a start with no provider named is the default provider\'s', async () => {
    await spawn(SID(), { configId: CFG, profileId: PROFILE_B })
    expect(h.notes).toMatchObject([{ configId: CFG, providerId: PROFILES, profileId: PROFILE_B }])
  })

  it('a registry provider\'s start hands on the registry account it named', async () => {
    await spawn(SID(), { configId: CFG, provider: REGISTRY, providerAccountId: ACCT_B, freshConversation: true })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(h.notes).toEqual([{ configId: CFG, providerId: REGISTRY, profileId: undefined, providerAccountId: ACCT_B, seedOnly: false, sessionId: expect.any(String) }])
  })

  it('a start that names no account is handed on as one (the record writes nothing for it)', async () => {
    await spawn(SID(), { configId: CFG, provider: PROFILES })
    expect(h.notes).toEqual([{ configId: CFG, providerId: PROFILES, profileId: undefined, providerAccountId: undefined, seedOnly: false, sessionId: expect.any(String) }])
  })

  it('a restored tab\'s first start is a seed; its next start is a choice', async () => {
    const id = SID()
    restored([id])
    await spawn(id, { configId: CFG, provider: PROFILES, profileId: PROFILE_B })
    await spawn(id, { configId: CFG, provider: PROFILES, profileId: PROFILE_B })
    // The tab's id rides along, so a restored start on another account than
    // its saved tab named counts as a choice (config-accounts.ts).
    expect(h.notes).toMatchObject([{ seedOnly: true, sessionId: id }, { seedOnly: false, sessionId: id }])
  })
})

describe('what notes nothing', () => {
  it('a terminal only tab, Ask Conductor and a start with no config', async () => {
    await spawn(SID(), { configId: CFG, shellOnly: true, profileId: PROFILE_B })
    await spawn(SID(), { configId: CFG, provider: PROFILES, profileId: PROFILE_B, isAsk: true })
    await spawn(SID(), { provider: PROFILES, profileId: PROFILE_B })
    expect(spawnPty).toHaveBeenCalledTimes(3)
    expect(h.notes).toEqual([])
  })

  it('an SSH start (the usual path, and the session helper\'s, which notes its own)', async () => {
    const SSH = { host: 'build-box', port: 2222, username: 'dev', remotePath: '~/proj' }
    h.configs = [{ id: CFG, sessionType: 'ssh', allowMultiSpawn: true, sshConfig: { ...SSH } }]
    await spawn(SID(), { configId: CFG, provider: PROFILES, profileId: PROFILE_B, ssh: SSH })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(h.notes).toEqual([])
  })

  it('a start refused before it was taken', async () => {
    h.refused = { message: 'off' }
    const r = await spawn(SID(), { configId: CFG, provider: PROFILES, profileId: PROFILE_B })
    expect(r).toMatchObject({ started: false })
    expect(spawnPty).not.toHaveBeenCalled()
    expect(h.notes).toEqual([])
  })
})

describe('the record never changes the launch', () => {
  it('a record that throws stops no launch, and the spawn is the same', async () => {
    const id = SID()
    await spawn(id, { configId: CFG, provider: PROFILES, profileId: PROFILE_B })
    const first = spawnPty.mock.calls[0][2]
    h.noteThrows = true
    await spawn(id, { configId: CFG, provider: PROFILES, profileId: PROFILE_B })
    expect(spawnPty).toHaveBeenCalledTimes(2)
    expect(spawnPty.mock.calls[1][2]).toEqual(first)
  })
})
