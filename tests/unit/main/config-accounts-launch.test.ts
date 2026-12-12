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
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { initConfigAccounts, _resetConfigAccountsForTest, configAccountEntries } from '../../../src/main/config-accounts'
import { resolveLaunchAccount, launchStep } from '../../../src/renderer/utils/launchAccount'
import { lastAccountFor } from '../../../src/renderer/utils/configAccount'
import { snapshot, account } from '../renderer/accounts-snapshot-harness'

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
  prepared: [] as unknown[],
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
// The real record stands behind each note; it holds and writes nothing until
// a test plugs it in (initConfigAccounts), as index.ts does at start-up.
vi.mock('../../../src/main/config-accounts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/config-accounts')>()
  return {
    ...real,
    noteConfigLaunch: (n: Parameters<typeof real.noteConfigLaunch>[0]) => { if (h.noteThrows) throw new Error('record gone'); h.notes.push(n); real.noteConfigLaunch(n) },
  }
})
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
    prepareLaunch: async (req: { providerAccountId?: string }) => (h.prepared.push(req), {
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
  h.prepared = []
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

// 2.1.3-beta.37 (ADR-041 decision 8): a config that stores no account follows
// its provider's default. When that default needs an acknowledgement, the
// launch names it only to carry the acknowledgement (an acknowledgement
// counts only with the id it names), and says so with `accountFromDefault`.
// Such a start is no choice: the record leaves it out, so the config goes on
// following the default, and a start bound to an account still writes. The
// renderer's half is the real code: what a launch names
// (utils/launchAccount.ts) and what a fresh start reads (utils/configAccount.ts).
describe('a start on the provider default, named only to carry its acknowledgement', () => {
  const DEF_A = 'acct-0123456789abcdef'
  const DEF_B = 'acct-fedcba9876543210'
  const OWN = 'acct-00112233445566ff'
  const disk = new Map<string, string>()
  /** The registry's accounts as the renderer's list has them: each one needs
   *  confirming at launch (an unverified sign-in), and one is the default. */
  const listWithDefault = (def: string) => snapshot({
    accounts: [DEF_A, DEF_B, OWN].map((id) => account({ id, providerId: REGISTRY, identityId: `id-${id}`, unverified: true, isProviderDefault: id === def })),
  })
  const config = { id: CFG, sessionType: 'local' as const, provider: REGISTRY }
  /** A fresh start of the config as the renderer builds it: the recorded
   *  account first, else the config's own (here: none), then the launch's
   *  account and step; the user confirmed it (granted). */
  const freshStart = async (list: ReturnType<typeof snapshot>, own?: string) => {
    const bound = lastAccountFor(config, { entries: configAccountEntries(), machines: [], profiles: [], snapshot: list }) ?? own
    const plan = resolveLaunchAccount(list, REGISTRY, bound)
    const step = launchStep(list, plan, true)
    expect(step.kind).toBe('spawn')
    await spawn(SID(), { configId: CFG, provider: REGISTRY, freshConversation: true, ...step.fields })
    return plan
  }

  beforeEach(() => {
    disk.clear()
    _resetConfigAccountsForTest()
    initConfigAccounts({
      file: () => 'CONFIG/config-accounts.json',
      profileProviderId: () => PROFILES,
      read: (file) => { const text = disk.get(file); if (text === undefined) throw Object.assign(new Error('no file'), { code: 'ENOENT' }); return text },
      write: (file, text) => { disk.set(file, text) },
    })
  })
  afterEach(() => { _resetConfigAccountsForTest() })

  it('starts on the default, and the record stays empty: the config goes on following the default', async () => {
    const plan = await freshStart(listWithDefault(DEF_A))
    expect(plan.accountId).toBe(DEF_A)
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(spawnPty.mock.calls[0][2]).toMatchObject({ providerAccountId: DEF_A, acknowledgeRealmOnly: true })
    expect(h.notes).toMatchObject([{ configId: CFG, providerId: REGISTRY, providerAccountId: undefined }])
    expect(configAccountEntries()).toEqual([])
    expect(disk.size).toBe(0)
  })

  it('after the default moves, the next fresh start takes the new default', async () => {
    await freshStart(listWithDefault(DEF_A))
    const next = await freshStart(listWithDefault(DEF_B))
    expect(next.accountId).toBe(DEF_B)
    expect(spawnPty.mock.calls[1][2]).toMatchObject({ providerAccountId: DEF_B, acknowledgeRealmOnly: true })
    expect(configAccountEntries()).toEqual([])
  })

  it('a start bound to an account still writes it, and a fresh start then names it whatever the default', async () => {
    await freshStart(listWithDefault(DEF_A), OWN)
    expect(configAccountEntries()).toEqual([{ configId: CFG, providerId: REGISTRY, accountId: OWN }])
    const next = await freshStart(listWithDefault(DEF_B))
    expect(next.accountId).toBe(OWN)
  })

  it('a marker that is false is no marker: the account the start named is written', async () => {
    await spawn(SID(), { configId: CFG, provider: REGISTRY, freshConversation: true, providerAccountId: DEF_A, acknowledgeRealmOnly: true, accountFromDefault: false })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(configAccountEntries()).toEqual([{ configId: CFG, providerId: REGISTRY, accountId: DEF_A }])
  })

  it('a marker that is not a boolean is refused at the door with the request: nothing starts, nothing is written', async () => {
    for (const bad of ['true', 1, {}, null]) {
      await expect(spawn(SID(), { configId: CFG, provider: REGISTRY, freshConversation: true, providerAccountId: DEF_A, accountFromDefault: bad })).rejects.toThrow(/Invalid parameters/)
    }
    expect(spawnPty).not.toHaveBeenCalled()
    expect(h.notes).toEqual([])
    expect(configAccountEntries()).toEqual([])
  })

  it('the marker changes nothing else: the same launch is prepared, and a start of the profiles provider still notes its account', async () => {
    await spawn(SID(), { configId: CFG, provider: REGISTRY, freshConversation: true, providerAccountId: DEF_A, acknowledgeRealmOnly: true, accountFromDefault: true })
    await spawn(SID(), { configId: CFG, provider: REGISTRY, freshConversation: true, providerAccountId: DEF_A, acknowledgeRealmOnly: true })
    // The launch's own request, without the ids each launch is given.
    const asked = (r: unknown) => { const { ownerId: _o, sessionId: _s, ...rest } = r as Record<string, unknown>; return rest }
    expect(h.prepared).toHaveLength(2)
    expect(asked(h.prepared[0])).toEqual(asked(h.prepared[1]))
    expect(asked(h.prepared[0])).toMatchObject({ providerAccountId: DEF_A, acknowledgeRealmOnly: true })
    h.notes = []
    await spawn(SID(), { configId: CFG, provider: PROFILES, profileId: PROFILE_B, accountFromDefault: true })
    expect(h.notes).toMatchObject([{ configId: CFG, providerId: PROFILES, profileId: PROFILE_B }])
  })
})
