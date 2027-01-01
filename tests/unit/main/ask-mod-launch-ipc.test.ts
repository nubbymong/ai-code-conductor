// [host] 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2), the IPC
// side (src/main/ipc/pty-handlers.ts):
//  - pty:spawn marks an Ask Conductor launch on Claude Code on this computer
//    (ask-conductor/ask-sessions.ts) right before it hands it on, with the
//    mod's folder when that Claude Code takes the mod (2.1.337 on) and with
//    none for an older or unread one: plain Ask Conductor, no error. Which
//    Claude Code that is, is the reading taken afresh for the launch
//    (ask-mod.ts askModAhead), not main's start-up one; and a Claude Code
//    main already reads as taking the mod is not waited on: the launch goes
//    on at once, with the fresh reading started beside it for the next launch;
//  - any other launch of the id (another session, the Ask tab's shell, Ask
//    on the other assistant) clears the mark, and so does closing the tab;
//  - askConductor:state keeps the window's app state for the app_state tool,
//    from the app's own window only.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  listeners: new Map<string, (...a: unknown[]) => unknown>(),
  spawned: [] as Array<{ id: string; markAtSpawn: string | null; askAtSpawn: boolean }>,
  version: null as string | null,
  built: [] as Array<{ claudeVersion: string | null; resourcesDir: string; appVersion?: string }>,
  probes: 0,
  /** The reading askModAhead takes for a launch; undefined: the same as main's (version). */
  fresh: undefined as string | null | undefined,
  aheads: [] as string[],
  /** When set, askModAhead is the real one over these reads (a probe that never answers); else the stand-in. */
  realAhead: null as null | { waitMs: number },
  freshProbes: 0,
}))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) },
    on: (ch: string, fn: (...a: unknown[]) => unknown) => { h.listeners.set(ch, fn) },
  },
  BrowserWindow: class {},
  app: { getVersion: () => '9.9.9-test' },
}))
vi.mock('../../../src/main/pty-manager', async () => {
  const marks = await import('../../../src/main/ask-conductor/ask-sessions')
  const { PROVIDER_IDS } = await import('../../../src/shared/providers')
  // The names pty-manager still spells with the second assistant's word, built from its id.
  const other = PROVIDER_IDS.find((p) => p !== 'claude')!
  const Other = other.charAt(0).toUpperCase() + other.slice(1)
  const record = (id: string) => { h.spawned.push({ id, markAtSpawn: marks.askModDirFor(id), askAtSpawn: marks.isAskConductorSession(id) }) }
  return {
    spawnPty: vi.fn((_win: unknown, id: string) => { record(id) }), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(), endSshRemote: vi.fn(),
    beginSpawnPreparation: vi.fn((_win: unknown, id: string) => ({ current: true, spawn: () => { record(id) }, abandon: vi.fn() })),
    [`holds${Other}LaunchLease`]: () => false, [`${other}LaunchLeaseTaken`]: () => false,
    isSessionLiveOrStarting: () => false, [`getKept${Other}ConversationSource`]: () => undefined, [`getKept${Other}Conversation`]: () => undefined,
    [`${other}RunEnded`]: async () => true,
    endAgentRunsInFolder: vi.fn(async () => true),
  }
})
vi.mock('../../../src/main/help-workspace', () => ({
  ensureHelpWorkspace: vi.fn((dir: string) => `${dir}/help`),
  helpWorkspaceDir: (dir: string) => `${dir}/help`,
  removeNoFollow: vi.fn(),
}))
// Main's last reading of Claude Code's version (the askModAhead stand-in below
// answers it as the launch's reading unless a test sets another).
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  peekClaudeCliVersion: () => h.version,
  ensureClaudeCliVersion: () => { h.probes++ },
  probeClaudeCliVersion: async () => { h.probes++; return null },
}))
// The folder's rebuild itself is ask-mod.test.ts's: here, whether it is asked for.
vi.mock('../../../src/main/ask-conductor/ask-mod', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/ask-conductor/ask-mod')>()
  return {
    ...real,
    askModForLaunch: (o: { claudeVersion: string | null; resourcesDir: string; appVersion?: string }) => real.askModForLaunch(o, (dir) => { h.built.push(o); return `${dir}/ask-mod` }),
    // The reading and the hardening ahead are ask-mod.test.ts's: here, which reading the launch is judged by.
    askModAhead: async (dir: string) => {
      h.aheads.push(dir)
      if (h.realAhead) {
        const { waitMs } = h.realAhead
        return real.askModAhead(dir, {
          probe: () => { h.freshProbes++; return new Promise<string | null>(() => {}) },
          peek: () => h.version,
          mkdir: () => {},
          harden: async () => true,
          waitMs,
        })
      }
      return h.fresh === undefined ? h.version : h.fresh
    },
  }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => 'C:/res' }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({
    prepareLaunch: async () => ({ ok: true, lease: { release: vi.fn(), accountId: 'acct-1' }, executable: '/proven/other', env: {}, sessionsDir: '/s', home: '/h' }),
    snapshot: () => ({ providers: [] }),
    remoteLaunchRefusal: () => null,
  }),
}))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))

const { IPC } = await import('../../../src/shared/ipc-channels')
const { PROVIDER_IDS } = await import('../../../src/shared/providers')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const marks = await import('../../../src/main/ask-conductor/ask-sessions')
const store = await import('../../../src/main/ask-conductor/app-state-store')

const mainFrame = { id: 'top' }
const webContents = { mainFrame }
const win = { isDestroyed: () => false, webContents }
registerPtyHandlers(() => win as never)
// pty:spawn asks the session's own package what its start takes: the app's packages, registered.
await (await import('../../helpers/app-packages')).registerAppPackages()
const spawn = h.handlers.get('pty:spawn')!
const publish = h.handlers.get(IPC.ASK_CONDUCTOR_STATE)!
const kill = h.listeners.get('pty:kill')!
const fromApp = { sender: webContents, senderFrame: mainFrame }
const SID = 'askm1111askm1111askm1111'
/** The second assistant, by its id (this file names no provider by its word). */
const OTHER = PROVIDER_IDS.find((p) => p !== 'claude')!
const OTHER_OPTS = { provider: OTHER, [`${OTHER}Options`]: { permissionsPreset: 'standard' } }

beforeEach(() => {
  h.spawned = []
  h.built = []
  h.version = null
  h.probes = 0
  h.fresh = undefined
  h.aheads = []
  h.realAhead = null
  h.freshProbes = 0
  marks._resetAskLaunchesForTest()
  store._resetAskAppStateForTest()
})

describe('pty:spawn marks an Ask Conductor launch on Claude Code', () => {
  it('[host] a Claude Code that takes the mod: marked with the folder rebuilt for it, before the spawn', async () => {
    h.version = '2.1.341'
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
    expect(h.built).toEqual([{ claudeVersion: '2.1.341', resourcesDir: 'C:/res', appVersion: '9.9.9-test' }])
    expect(h.aheads).toEqual(['C:/res'])
    expect(h.spawned).toEqual([{ id: SID, markAtSpawn: 'C:/res/ask-mod', askAtSpawn: true }])
  })

  it.each([['an older Claude Code', '2.1.336'], ['a version not read, then or now', null]])('[host] %s: marked as Ask with no mod, nothing rebuilt, still started', async (_name, version) => {
    h.version = version
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
    expect(h.built).toEqual([])
    expect(h.aheads).toEqual(['C:/res'])
    expect(h.spawned).toEqual([{ id: SID, markAtSpawn: null, askAtSpawn: true }])
  })

  it('[host] judged by the reading taken for the launch, not main\'s start-up one: not read at start-up, or updated since, gets the mod; rolled back gets none', async () => {
    h.version = null
    h.fresh = '2.1.341'
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
    expect(h.spawned.at(-1)).toEqual({ id: SID, markAtSpawn: 'C:/res/ask-mod', askAtSpawn: true })
    h.version = '2.1.330'
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
    expect(h.spawned.at(-1)).toEqual({ id: SID, markAtSpawn: 'C:/res/ask-mod', askAtSpawn: true })
    h.version = '2.1.341'
    h.fresh = '2.1.300'
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
    expect(h.spawned.at(-1)).toEqual({ id: SID, markAtSpawn: null, askAtSpawn: true })
  })

  it('[host] a Claude Code main already reads as taking the mod is not waited on: the launch goes on at once, the fresh reading started beside it', async () => {
    h.version = '2.1.341'
    // The reading never answers and the wait is long: a launch held for it would not start.
    h.realAhead = { waitMs: 30_000 }
    const started = await Promise.race([spawn({}, SID, { cwd: 'C:/res/help', isAsk: true }).then(() => 'started'), new Promise<string>((r) => setTimeout(() => r('held'), 1500))])
    expect(started).toBe('started')
    expect(h.freshProbes).toBe(1)
    expect(h.spawned).toEqual([{ id: SID, markAtSpawn: 'C:/res/ask-mod', askAtSpawn: true }])
  })

  it('[host] a Claude Code main has not read: the launch waits for the reading, up to the bound, then starts plain', async () => {
    h.version = null
    h.realAhead = { waitMs: 60 }
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
    expect(h.freshProbes).toBe(1)
    expect(h.built).toEqual([])
    expect(h.spawned).toEqual([{ id: SID, markAtSpawn: null, askAtSpawn: true }])
  })

  // Mutation to prove this can fail: mark it by the assistant's name (`launchProvider === 'claude'`).
  it('[host] an assistant that does not say it takes the mod is not marked, and nothing is made ready for it', async () => {
    const core = await import('../../../src/main/providers/core')
    core._resetProviderRegistryForTest()
    core.registerProvider({ id: 'claude' } as never)
    h.version = '2.1.341'
    try {
      await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
      expect([h.built, h.aheads]).toEqual([[], []])
      expect(h.spawned).toEqual([{ id: SID, markAtSpawn: null, askAtSpawn: false }])
    } finally {
      core._resetProviderRegistryForTest()
      await (await import('../../helpers/app-packages')).registerAppPackages()
    }
  })

  it('[host] Ask on the other assistant is not marked: it keeps working as it did, unmodded', async () => {
    h.version = '2.1.341'
    marks.markAskLaunch(SID, 'C:/res/ask-mod')
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true, ...OTHER_OPTS })
    expect(h.built).toEqual([])
    expect(h.aheads).toEqual([])
    expect(h.spawned).toEqual([{ id: SID, markAtSpawn: null, askAtSpawn: false }])
  })

  it('[host] another launch of the id (a project session, the Ask tab\'s shell) clears the mark', async () => {
    h.version = '2.1.341'
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
    await spawn({}, SID, { cwd: 'C:/dev/project' })
    expect(marks.isAskConductorSession(SID)).toBe(false)
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true, shellOnly: true })
    expect(h.spawned.map((s) => s.askAtSpawn)).toEqual([true, false, true, false])
  })

  it('[host] a project session is never marked, whatever its folder', async () => {
    h.version = '2.1.341'
    await spawn({}, 'proj1111proj1111proj1111', { cwd: 'C:/res/help' })
    expect(h.spawned).toEqual([{ id: 'proj1111proj1111proj1111', markAtSpawn: null, askAtSpawn: false }])
  })

  it('[host] closing the tab clears the mark; a Restart\'s kill too (its spawn marks again)', async () => {
    h.version = '2.1.341'
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
    kill({}, SID, 'restart')
    expect(marks.isAskConductorSession(SID)).toBe(false)
    await spawn({}, SID, { cwd: 'C:/res/help', isAsk: true })
    expect(marks.isAskConductorSession(SID)).toBe(true)
    kill({}, SID)
    expect(marks.isAskConductorSession(SID)).toBe(false)
  })
})

describe('askConductor:state', () => {
  const state = { v: 1, app: '2.1.3-beta.34', at: 1, machines: [{ name: 'This computer', here: true, state: 'ready', helper: 'healthy', sessions: [] }], accounts: [] }

  it('[host] the app\'s window: kept, as the allowlist rebuilds it', async () => {
    expect(await publish(fromApp, { ...state, token: 'planted' })).toBe(true)
    const held = store.askAppStateNow()
    expect(held?.state.machines[0].name).toBe('This computer')
    expect(JSON.stringify(held)).not.toContain('planted')
  })

  it('[host] another sender, or a frame inside the window: refused, nothing kept', async () => {
    expect(await publish({ sender: {}, senderFrame: mainFrame }, state)).toBe(false)
    expect(await publish({ sender: webContents, senderFrame: { id: 'child' } }, state)).toBe(false)
    expect(store.askAppStateNow()).toBeNull()
  })

  it('[host] a value that is not the shape: refused, the kept one stays', async () => {
    await publish(fromApp, state)
    expect(await publish(fromApp, { v: 2 })).toBe(false)
    expect(await publish(fromApp, 'x')).toBe(false)
    expect(store.askAppStateNow()?.state.app).toBe('2.1.3-beta.34')
  })
})
