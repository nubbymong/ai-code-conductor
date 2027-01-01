/**
 * WP2: main refuses every launch of a provider that is switched off, at
 * pty:spawn, BEFORE anything starts.
 * Driven through the REAL handlers on a fake ipcMain and the REAL launch gate
 * (src/main/provider-launch-gate.ts); only the accounts service's answer is
 * scripted here (its rule is proven against real settings in
 * provider-launch-gate.test.ts), and pty-manager is faked so nothing spawns.
 *
 * pty:spawn is the one path a new launch, a restored session, a Restart and
 * Ask Conductor all take (TerminalView's spawn; see
 * tests/unit/renderer/terminalview-account-launch.test.tsx), and the one an SSH
 * session takes. Each shape is refused with the typed refusal and starts
 * nothing -- no preparation, no legacy install, no credential read, no
 * account lease -- while the provider is off, and goes ahead while it is on.
 * A terminal-only session runs no provider and always goes ahead.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
// The Ask Conductor mod's look-ahead and folder build write under the resources
// folder; this file mocks that folder to a bare path, which on Windows is the
// drive root (C:\res, F:\res). Answered at once here, so nothing is written.
vi.mock('../../../src/main/ask-conductor/ask-mod', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ask-conductor/ask-mod')>()),
  askModAhead: vi.fn(async () => null),
  askModForLaunch: vi.fn(() => null),
}))

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  BrowserWindow: class {},
  app: { getVersion: () => '0.0.0-test' },
}))
const spawnPty = vi.fn()
const beginSpawnPreparation = vi.fn((win: unknown, sid: string) => ({ current: true, spawn: (o: unknown) => spawnPty(win, sid, o), abandon: vi.fn() }))
// Session ids with a live PTY (what pty-manager's isSessionWritable answers).
const live = new Set<string>()
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(),
  beginSpawnPreparation, holdsCodexLaunchLease: () => false, codexLaunchLeaseTaken: () => false,
  isSessionWritable: (id: string) => live.has(id),
  // P3.13: what the one-at-a-time rule asks, from the same live PTYs.
  isSessionLiveOrStarting: (id: string) => live.has(id),
  // P3.6: no conversation kept, so a Codex spawn carries nothing.
  getKeptCodexConversationSource: () => undefined,
  getKeptCodexConversation: () => undefined,
  codexRunEnded: async () => true,
  // ADR-009 round 1: no run is working in the help folder.
  endAgentRunsInFolder: async () => true,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
const installVersion = vi.fn(async () => ({ ok: true }))
const isVersionInstalled = vi.fn((_v: string) => false)
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: (v: string) => isVersionInstalled(v), installVersion }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
// WP2 PR 4, P4.3: every Ask spawn rebuilds the help folder in main first (and
// fails closed); here it stands in, so no real folder is written.
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: vi.fn(() => '/res/help'), helpWorkspaceDir: (dir: string) => `${dir}/help` }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res' }))
let configsOnDisk: unknown = null
vi.mock('../../../src/main/config-manager', () => ({ readConfig: (key: string) => (key === 'configs' ? configsOnDisk : null) }))
const loadCredential = vi.fn((_k: string) => 'pw')
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: (k: string) => loadCredential(k) }))
// P3.10 round 5 (G4): whether the Hooks gateway listens (off unless a case turns it on).
// As in the app, a gateway that does not listen is still there (the in-process
// gateway with hooks off, or the supervisor's proxy while it starts or backs
// off): its status says listening: false. `present: false` is no gateway at all.
const gw = vi.hoisted(() => ({ listening: false, present: true }))
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => (gw.present ? { status: () => ({ listening: gw.listening, port: gw.listening ? 51234 : null }) } : null),
}))

// The accounts service's answer, per provider: on, off, or a saved setting
// that could not be read. `null` = no service at all.
type State = 'on' | 'off' | 'unreadable' | 'throws'
const acct = vi.hoisted(() => ({ state: { claude: 'on', codex: 'on' } as Record<string, 'on' | 'off' | 'unreadable' | 'throws'>, present: true, prepareLaunch: null as unknown }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => acct.present ? {
    launchRefusal: (id: string) => {
      if (acct.state[id] === 'throws') throw new Error('the service could not answer')
      const name = id === 'claude' ? 'Claude Code' : 'Codex'
      if (acct.state[id] === 'off') return { code: 'provider-off', providerId: id, message: `${name} is off. Turn it on in Settings, Accounts.` }
      if (acct.state[id] === 'unreadable') return { code: 'provider-state-unknown', providerId: id, message: `This app could not read whether ${name} is on. Check Settings, Accounts.` }
      return null
    },
    remoteLaunchRefusal: () => null,
    prepareLaunch: acct.prepareLaunch,
  } : null,
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { startCodexHookFolders, stopCodexHookFolders } = await import('../../../src/main/codex-hook-folders')
const { registerProvider, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
registerPtyHandlers(() => ({} as never))
// pty:spawn asks the session's own package what its start takes. Registered before each test: a block below
// empties the registry for the stand-ins of its own.
const { registerAppPackages } = await import('../../helpers/app-packages')
beforeEach(async () => { await registerAppPackages() })
const spawn = handlers.get('pty:spawn')!
const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'
const CLAUDE_OFF = { started: false, refused: { code: 'provider-off', providerId: 'claude', message: 'Claude Code is off. Turn it on in Settings, Accounts.' } }
const SSH = { host: 'build-box', port: 22, username: 'dev', remotePath: '~/proj' }
const lease = { release: vi.fn() }

const set = (claude: State, codex: State = 'on') => { acct.state = { claude, codex } }

beforeEach(() => {
  spawnPty.mockClear()
  beginSpawnPreparation.mockClear()
  installVersion.mockClear()
  isVersionInstalled.mockClear()
  loadCredential.mockClear()
  lease.release.mockClear()
  acct.present = true
  set('on')
  acct.prepareLaunch = vi.fn(async () => ({ ok: true, lease, binding: {}, realmOnly: false, home: 'C:/res/r1', executable: 'C:/proven/codex.exe', env: {}, sessionsDir: 'C:/res/r1/sessions' }))
  configsOnDisk = [{ id: 'cfgssh', sessionType: 'ssh', sshConfig: { ...SSH } }]
})

describe('pty:spawn refuses a launch of a provider that is off', () => {
  const claudeShapes: Array<[string, Record<string, unknown>]> = [
    ['a new local Claude launch', { cwd: 'C:/w' }],
    ['a restored session (its exact-conversation target)', { cwd: 'C:/w', resume: { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: 'C:/w' }, useResumePicker: false }],
    ['a Restart (the resume picker)', { cwd: 'C:/w', useResumePicker: true }],
    ['Ask Conductor', { cwd: 'C:/help', askPrompt: 'what is on my canvas?', isAsk: true }],
    ['a pinned legacy CLI (whose install is not attempted)', { cwd: 'C:/w', legacyVersion: { enabled: true, version: '2.0.1' } }],
    ['an SSH session that runs Claude on the remote', { cwd: 'C:/w', configId: 'cfgssh', ssh: { ...SSH } }],
    ['an SSH reattach (its ladder may start a fresh claude --continue)', { cwd: 'C:/w', configId: 'cfgssh', ssh: { ...SSH, reconnect: true } }],
  ]
  for (const [what, options] of claudeShapes) {
    it(`${what}: refused with the typed refusal while Claude Code is off, and nothing starts`, async () => {
      set('off')
      await expect(spawn({}, SID, options)).resolves.toEqual(CLAUDE_OFF)
      expect(spawnPty).not.toHaveBeenCalled()
      expect(beginSpawnPreparation).not.toHaveBeenCalled()
      expect(installVersion).not.toHaveBeenCalled()
      expect(loadCredential).not.toHaveBeenCalled()
    })
    it(`${what}: goes ahead while Claude Code is on`, async () => {
      const r = await spawn({}, SID, options)
      expect(r).toBeUndefined()
      expect(spawnPty).toHaveBeenCalledTimes(1)
    })
  }

  it('a saved setting that cannot be read refuses (fail closed), with its own code', async () => {
    set('unreadable')
    const r = await spawn({}, SID, { cwd: 'C:/w' }) as { refused: { code: string; message: string } }
    expect(r.refused.code).toBe('provider-state-unknown')
    expect(r.refused.message).toBe('This app could not read whether Claude Code is on. Check Settings, Accounts.')
    expect(spawnPty).not.toHaveBeenCalled()
  })

  it('a service that cannot answer refuses (fail closed), never throws at the renderer', async () => {
    set('throws')
    const r = await spawn({}, SID, { cwd: 'C:/w' }) as { refused: { code: string; message: string } }
    expect(r.refused).toMatchObject({ code: 'provider-state-unknown', providerId: 'claude' })
    expect(r.refused.message).toMatch(/^This app could not read whether .+ is on\. Check Settings, Accounts\.$/)
    expect(spawnPty).not.toHaveBeenCalled()
  })

  it('no accounts service at all refuses (fail closed)', async () => {
    acct.present = false
    const r = await spawn({}, SID, { cwd: 'C:/w' }) as { refused: { code: string } }
    expect(r.refused.code).toBe('provider-state-unknown')
    expect(spawnPty).not.toHaveBeenCalled()
  })

  it('a Codex launch while Codex is off: refused before any account is prepared or leased', async () => {
    set('on', 'off')
    const r = await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'standard' } })
    expect(r).toEqual({ started: false, refused: { code: 'provider-off', providerId: 'codex', message: 'Codex is off. Turn it on in Settings, Accounts.' } })
    expect(acct.prepareLaunch).not.toHaveBeenCalled()
    expect(spawnPty).not.toHaveBeenCalled()
  })

  it('a Codex launch while Codex is on is prepared and spawned; Claude being off does not touch it', async () => {
    set('off', 'on')
    await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'standard' } })
    expect(acct.prepareLaunch).toHaveBeenCalledTimes(1)
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  // P3.8 round 1 (J2): a saved config launched from the list (no dialog in
  // between) still starts on an effort its model runs: one it cannot run is
  // dropped at the launch, and the model's own default applies.
  it('a Codex launch whose saved effort its model cannot run starts on the model default; one it runs is kept', async () => {
    set('on', 'on')
    await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { model: 'gpt-5.6-luna', reasoningEffort: 'ultra', permissionsPreset: 'standard' } })
    expect(spawnPty.mock.calls[0][2].codexOptions).toEqual({ model: 'gpt-5.6-luna', reasoningEffort: undefined, permissionsPreset: 'standard' })
    spawnPty.mockClear()
    await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { model: 'gpt-5.6-luna', reasoningEffort: 'max', permissionsPreset: 'standard' } })
    expect(spawnPty.mock.calls[0][2].codexOptions.reasoningEffort).toBe('max')
    spawnPty.mockClear()
    await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { model: 'gpt-5.5', reasoningEffort: 'minimal', permissionsPreset: 'standard' } })
    expect(spawnPty.mock.calls[0][2].codexOptions.reasoningEffort).toBeUndefined()
  })

  // P3.8 round 3 (PB1): main says which preset each Codex run launched with,
  // so the renderer's permissions pill compares the next start's choice with
  // what is running rather than with its own record of a change.
  it('a started Codex run reports the preset it launched with; a Claude run reports none', async () => {
    set('on', 'on')
    for (const preset of ['plan', 'standard', 'read-only'] as const) {
      const r = await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { model: 'gpt-5.5', permissionsPreset: preset } })
      expect(r, preset).toEqual({ started: true, launched: { codexPreset: preset } })
    }
    const claude = await spawn({}, SID, { cwd: 'C:/w', provider: 'claude' })
    expect(claude === undefined || !('launched' in (claude as object))).toBe(true)
  })

  it('a terminal-only session runs no provider: it starts while every provider is off', async () => {
    set('off', 'off')
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true })
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  // A sign-in tab on this computer is shell-only, but the
  // app starts Claude Code in it, so it is a Claude launch for the rule.
  // Whose tab it can be is the provider registry's answer
  // (SessionProvider.localSignInTab, local-sign-in-tab.ts), so the Claude
  // Code provider is registered here saying so; nothing else of it is asked.
  describe('a sign-in tab on this computer', () => {
    const signIn = { cwd: 'C:/w', shellOnly: true, provider: 'claude', profileId: 'profile-abc', localAccountSignIn: true }
    beforeEach(() => {
      _resetProviderRegistryForTest()
      registerProvider({ id: 'claude', localSignInTab: true } as never)
    })
    afterEach(() => { _resetProviderRegistryForTest() })

    it('a sign-in tab on this computer starts Claude Code: refused while Claude Code is off, started while it is on', async () => {
      set('off')
      await expect(spawn({}, SID, signIn)).resolves.toEqual(CLAUDE_OFF)
      expect(spawnPty).not.toHaveBeenCalled()
      set('on')
      await spawn({}, SID, signIn)
      expect(spawnPty).toHaveBeenCalledTimes(1)
      expect(spawnPty.mock.calls[0][2].localAccountSignIn).toBe(true)
    })

    it('the mark on an elevated terminal is no sign-in tab (pty-manager starts nothing in one): it starts while Claude Code is off', async () => {
      set('off')
      await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, provider: 'claude', localAccountSignIn: true, elevated: true })
      expect(spawnPty).toHaveBeenCalledTimes(1)
    })

    it('the mark on a tab whose provider does not say its accounts sign in in such a tab is no sign-in tab: it starts while Claude Code is off', async () => {
      _resetProviderRegistryForTest()
      registerProvider({ id: 'claude' } as never)
      set('off')
      await spawn({}, SID, signIn)
      expect(spawnPty).toHaveBeenCalledTimes(1)
    })
  })

  it('a shell-only SSH session still connects while Claude Code is off', async () => {
    set('off')
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfgssh', ssh: { ...SSH } })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(spawnPty.mock.calls[0][2].ssh).toMatchObject({ host: 'build-box', password: 'pw' })
  })
})

// 2.1.3-beta.40 (lane LEG39, PR 6): the manual flow's three actions acted on the old SSH path's flow controller, which is
// deleted. A stale click on one of them resolves with nothing started and nothing written, so no Claude launch is accepted
// there and none counts as Claude Code in use.
describe('the SSH flow\'s three manual actions are stale clicks: nothing starts, nothing is written, nothing is counted', () => {
  it.each([['ssh:flow:launchClaude'], ['ssh:flow:runPostCommand'], ['ssh:flow:skip']])('%s resolves with no answer, Claude Code on or off', async (channel) => {
    for (const state of ['on', 'off', 'unreadable'] as const) {
      set(state)
      await expect(handlers.get(channel)!({}, SID)).resolves.toBeUndefined()
    }
    expect(spawnPty).not.toHaveBeenCalled()
    expect(installVersion).not.toHaveBeenCalled()
    expect(acct.prepareLaunch).not.toHaveBeenCalled()
  })

  it('a session id that is not one is refused by the schema, as before', async () => {
    await expect(handlers.get('ssh:flow:launchClaude')!({}, 42)).rejects.toThrow()
  })
})

// 2.1.1-beta.3: a Claude Code version pinned in an older release is no longer
// used, so no launch installs one or asks whether one is installed. The pin is
// left on the options as the renderer sent it; pty-manager does not use it.
describe('a Claude Code version pinned in an older release starts no install, on any launch', () => {
  const pinned = { legacyVersion: { enabled: true, version: '2.0.1' } }
  it('not for a terminal-only session', async () => {
    set('off', 'off')
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, ...pinned })
    expect(installVersion).not.toHaveBeenCalled()
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  it('not for a Codex session', async () => {
    await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, ...pinned })
    expect(installVersion).not.toHaveBeenCalled()
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  it('not for a Claude session either: it starts at once, with no wait and no question about the pin', async () => {
    await spawn({}, SID, { cwd: 'C:/w', ...pinned })
    expect(installVersion).not.toHaveBeenCalled()
    expect(isVersionInstalled).not.toHaveBeenCalled()
    expect(beginSpawnPreparation).not.toHaveBeenCalled()
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(spawnPty.mock.calls[0][2]).toMatchObject(pinned)
  })
})

// P3.10 round 4 (P1): a local Codex launch waits, bounded, for the hook
// folders (prepared asynchronously, a no-op while ready); a Claude launch does
// not ask for them.
describe('P3.10 round 4: a local Codex launch waits for its hook folders', () => {
  afterEach(() => { stopCodexHookFolders(); gw.listening = false; gw.present = true })

  it('the spawn waits for the preparation, then starts; a Claude launch does not ask for it', async () => {
    set('on', 'on')
    gw.listening = true
    let release: (ok: boolean) => void = () => {}
    let asked = 0
    startCodexHookFolders({ providerOn: () => true, prepare: () => { asked++; return new Promise<boolean>((r) => { release = r }) } })
    const p = spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'standard' } })
    await new Promise((r) => setTimeout(r, 30))
    expect(asked).toBe(1)
    expect(spawnPty).not.toHaveBeenCalled()
    release(true)
    await p
    expect(spawnPty).toHaveBeenCalledTimes(1)
    await spawn({}, 'b2c3d4e5f6a1b2c3d4e5f6a1', { cwd: 'C:/w' })
    expect(asked).toBe(1)
  })

  it('round 5 (G4): with the Hooks gateway there but not listening, the launch does not wait for the hook folders', async () => {
    set('on', 'on')
    let asked = 0
    startCodexHookFolders({ providerOn: () => true, prepare: () => { asked++; return new Promise<boolean>(() => {}) } })
    await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'standard' } })
    expect(asked).toBe(0)
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  it('round 5 (G4): with no Hooks gateway at all, the launch does not wait for the hook folders', async () => {
    set('on', 'on')
    gw.present = false
    let asked = 0
    startCodexHookFolders({ providerOn: () => true, prepare: () => { asked++; return new Promise<boolean>(() => {}) } })
    await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'standard' } })
    expect(asked).toBe(0)
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })
})

// P3.16a round 2 (Q5): pty:kill tells pty-manager whether a Restart made the
// kill (its next process follows, so the exit is not the session's end) or it
// is a close. Only the exact string 'restart' is a Restart's.
describe('pty:kill says whether it is a Restart\'s kill (P3.16a round 2, Q5)', () => {
  it('the exact string \'restart\' is a Restart\'s kill; anything else, or nothing, is a close', async () => {
    const { killPty } = await import('../../../src/main/pty-manager')
    const killed = killPty as unknown as ReturnType<typeof vi.fn>
    const kill = handlers.get('pty:kill')!
    const cases: Array<[unknown, 'restart' | 'close']> = [[undefined, 'close'], ['restart', 'restart'], ['Restart', 'close'], ['restart ', 'close'], [{ reason: 'restart' }, 'close'], [1, 'close'], [null, 'close']]
    for (const [arg, reason] of cases) {
      killed.mockClear()
      if (arg === undefined) kill({}, SID)
      else kill({}, SID, arg)
      expect(killed, JSON.stringify(arg)).toHaveBeenCalledWith(SID, { reason })
    }
  })
})

// L5.2; plan D32; the review's open point 3: a start that asks
// for a new conversation (the spawn option `freshConversation: true`, from a
// Switch Account's "Start a new conversation") makes the door tell every place
// that keeps a conversation for the tab to let go of it, FIRST, before the
// provider rule (or any other refusal) can refuse the start. A refused start
// then leaves nothing for a later plain Restart to carry on with. Driven
// through the real door and the real registry (src/main/fresh-conversation.ts);
// the keepers' own drops are proven in pty-held-restart-resume.test.ts (the
// terminal manager's) and claude-remote-resume.test.ts (the session helper's).
describe('pty:spawn lets go of the tab\'s conversation before it can refuse a start that asks for a new one', () => {
  const told: string[] = []
  it('registered keepers are told by a refused start: the provider is off, and nothing started', async () => {
    const { onFreshStart } = await import('../../../src/main/fresh-conversation')
    onFreshStart((id) => { told.push(id) })
    told.length = 0
    set('off')
    await expect(spawn({}, SID, { cwd: 'C:/w', freshConversation: true })).resolves.toEqual(CLAUDE_OFF)
    expect(told).toEqual([SID])
    expect(spawnPty).not.toHaveBeenCalled()
  })

  it('and by one that goes ahead', async () => {
    told.length = 0
    expect(await spawn({}, SID, { cwd: 'C:/w', freshConversation: true })).toBeUndefined()
    expect(told).toEqual([SID])
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  it('a plain start, or one whose option is false, tells nobody, refused or not', async () => {
    told.length = 0
    for (const state of ['off', 'on'] as const) {
      set(state)
      await spawn({}, SID, { cwd: 'C:/w' })
      await spawn({}, SID, { cwd: 'C:/w', freshConversation: false })
    }
    expect(told).toEqual([])
  })

  it('an option of another type is refused by the schema before anything is told', async () => {
    told.length = 0
    await expect(spawn({}, SID, { cwd: 'C:/w', freshConversation: 'true' })).rejects.toThrow(/Invalid parameters/)
    expect(told).toEqual([])
    expect(spawnPty).not.toHaveBeenCalled()
  })
})

// A config's New conversation each time (the spawn option `freshConversation:
// 'when-started'`): on this computer the door turns it into a new conversation
// behind every refusal, and lets go of the kept one only once the start has
// happened. A session the helper kept for the tab is taken over instead.
describe('pty:spawn lets go of the tab\'s conversation for \'when-started\' only once the start happens', () => {
  const told: string[] = []
  it('a refused start tells no keeper: the conversation stays the tab\'s', async () => {
    const { onFreshStart } = await import('../../../src/main/fresh-conversation')
    onFreshStart((id) => { told.push(id) })
    told.length = 0
    set('off')
    await expect(spawn({}, SID, { cwd: 'C:/w', freshConversation: 'when-started' })).resolves.toEqual(CLAUDE_OFF)
    expect(told).toEqual([])
    expect(spawnPty).not.toHaveBeenCalled()
  })

  // Letting go is the start's own, where its process runs (pty-manager; launch-bindings-take-over.test.ts), so a
  // held start that is refused after its wait has let go of nothing.
  it('a start that goes ahead is one for a new conversation; the door itself lets go of nothing', async () => {
    told.length = 0
    await spawn({}, SID, { cwd: 'C:/w', freshConversation: 'when-started' })
    expect((spawnPty.mock.calls[0] as unknown[])[2]).toMatchObject({ freshConversation: true })
    expect(told).toEqual([])
  })

  // A restored tab's start carries the conversation it was saved on, in the folder that ran in.
  const SAVED = { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: 'C:/old-folder' }
  async function canvasToldOf(freshConversation: true | 'when-started'): Promise<{ told: unknown; launched: Record<string, unknown> }> {
    const { noteSessionSpawnForCanvas } = await import('../../../src/main/canvas/canvas-session-link')
    const note = vi.mocked(noteSessionSpawnForCanvas)
    note.mockClear()
    spawnPty.mockClear()
    await spawn({}, SID, { cwd: 'C:/w', resume: SAVED, freshConversation })
    return { told: note.mock.calls[0]?.[1], launched: (spawnPty.mock.calls[0] as unknown[])[2] as Record<string, unknown> }
  }

  it('from the door on it is a start for a new conversation: the canvas is told the tab\'s folder and no conversation', async () => {
    const { told: note, launched } = await canvasToldOf('when-started')
    expect(note).toMatchObject({ cwd: 'C:/w' })
    expect((note as { resumeUuid?: string }).resumeUuid).toBeUndefined()
    expect(launched.freshConversation).toBe(true)
    expect(launched.resume).toBeUndefined()
  })

  it('a session the helper kept keeps its saved conversation on the start and on the canvas', async () => {
    const { setKeptTabSignals } = await import('../../../src/main/sessions/kept-launches')
    setKeptTabSignals({ restored: () => {}, shown: () => {}, closed: () => {}, waits: (id) => id === SID })
    try {
      const { told: note, launched } = await canvasToldOf('when-started')
      expect(note).toMatchObject({ cwd: SAVED.cwd, resumeUuid: SAVED.uuid })
      expect(launched.resume).toEqual(SAVED)
    } finally {
      setKeptTabSignals(null)
    }
  })

  it('a session the helper kept for the tab is taken over: nothing is let go of', async () => {
    const { setKeptTabSignals } = await import('../../../src/main/sessions/kept-launches')
    setKeptTabSignals({ restored: () => {}, shown: () => {}, closed: () => {}, waits: (id) => id === SID })
    try {
      told.length = 0
      await spawn({}, SID, { cwd: 'C:/w', freshConversation: 'when-started' })
      expect(spawnPty).toHaveBeenCalledTimes(1)
      expect(told).toEqual([])
    } finally {
      setKeptTabSignals(null)
    }
  })
})
