/**
 * S2.7.4, the table, written on the base before any source line: which account a tab runs on, as each of today's
 * stores answers it, at each moment of the tab's life, for each kind of tab. S2.7.4 puts the answer in one field of
 * the tab's record (session-directory.ts) and makes the stores read it; no answer here may change, and no expected
 * value of this file is edited by S2.7.4's commits. S2.8 runs it again, unchanged.
 *
 * The readers, by row of the plan:
 *  1-3  the Claude Code capture, the identity watch and the in-use questions (getClaudeProfileId,
 *       getWatchedProfileId, sessionsOnProfile, isProfileInUseByLiveSession);
 *  4    the account a session's status line or a helper start reported (remoteSessionsOnProfile);
 *  5    the second provider's account as its launch is described (describeLaunch: its lease's account);
 *  6    a plain shell's hold on its profile (the profile consumers);
 *  7    a helper start's account (what its usage source is told: tabSession);
 *  8    Tokenomics' feed: index.ts hands it getClaudeProfileId (tokenomics-attribution.test.ts pins the wiring), so
 *       its answer is row 1's;
 *  9    session-accounts.json: the window's saved tab (noteSavedSessions), whatever main holds;
 *  10   tab-launch-accounts.json: the account a helper launch kept, and the one an attach takes;
 *  and the facts that only look like copies: the second provider's kept conversation's account (the source of a
 *  Switch's carry), the captured e-mail, and the account a status line reports for a tab on this computer's default
 *  account. A reading's own stamp (account-usage.ts liveUsageBySession) is pinned by account-usage-live-open.test.ts
 *  (a reading read on one account is not shown for another after a Switch).
 *
 * Kinds: Claude Code on a named profile and on the default account, the second provider and a plain shell on a
 * profile, each on this computer through the REAL spawnPty (node-pty, the providers' builders and the rest of main
 * faked; nothing is started); a tab through the session helper (here or on a machine: the same code from its start's
 * account read on) and a legacy SSH tab, through the modules that hold their accounts. Names no provider by its word
 * (the WP1 gate): the second provider is the one PROVIDER_IDS lists after the default.
 *
 * Moments: a launch; Switch account after the kill and again after the new launch (a second launch on the same tab id
 * while the first run still ends); the old run's late end; a Restart; a kill; a close; a process that ends by itself
 * (the session's end); a served session with no run; an attach to a kept helper session after the app restarted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

interface FakePty { cmd: string; exit: Array<(e: { exitCode: number }) => void>; kill: ReturnType<typeof vi.fn> }
interface FakeSource { sid: string; opts: Record<string, any> }
const W = await vi.hoisted(async () => {
  const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
  const id = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
  return { id, Cap: id.charAt(0).toUpperCase() + id.slice(1), DEFAULT: DEFAULT_PROVIDER_ID }
})
const h = vi.hoisted(() => ({
  root: '',
  ptys: [] as FakePty[],
  sources: [] as FakeSource[],
  /** The e-mail each made-up profile is signed in as. */
  emails: {} as Record<string, string>,
  /** The profiles listProfiles hands (S2.7.4's status line writer only). */
  profiles: [] as Array<{ id: string; accountEmail: string }>,
  /** The tool host's port: 0, not serving, but for the served session's row. */
  mcpPort: 0,
}))
const P1 = 'tabacctprofile1'
const P2 = 'tabacctprofile2'
const E1 = 'one@example.test'
const E2 = 'two@example.test'

vi.mock('node-pty', () => ({
  spawn: (cmd: string) => {
    const p: FakePty = { cmd, exit: [], kill: vi.fn() }
    h.ptys.push(p)
    return {
      pid: 7_200_000 + h.ptys.length,
      process: cmd,
      onData: () => ({ dispose: () => {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { p.exit.push(cb); return { dispose: () => {} } },
      write: () => {},
      resize: () => {},
      kill: p.kill,
    }
  },
}))
// The process table: a stand-in is gone once it was killed; nothing real is asked.
vi.mock('../../../src/main/process-alive', () => ({ processGone: () => false }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => os.tmpdir(), getDataDirectory: () => os.tmpdir(), registerSetupHandlers: () => {} }))
vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
// [host] The real logger keeps its log inside the test's own folder (tests/helpers/test-data-dir.ts).
await vi.hoisted(async () => (await import('../../helpers/test-data-dir')).useTestDataDirectory())
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  const stub: Record<string, unknown> = { getConductorMcpPort: () => h.mcpPort, issueMcpSessionToken: () => 'tok', releaseMcpSessionProvider: () => {}, recordHeldToolSession: () => {} }
  for (const name of Object.keys(real)) if (/^(register|unregister)\w*ReviewSession$|^dispose\w*ReviewUsage$/.test(name)) stub[name] = () => {}
  return stub
})
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({
  providerCapability: () => ({ enabled: true }),
  getProvider: () => ({
    resolveBinary: () => ({ cmd: 'claude', source: 'system' }),
    buildSpawnCommand: (opts: Record<string, any>) => {
      if (opts.provider !== W.id) return { cmd: 'pwsh', args: [], env: {} }
      return { cmd: opts.realmLaunch.executable, args: [], env: { ...opts.realmLaunch.env }, hooksInstalled: false, ...(opts.resume ? { resumeId: opts.resume.uuid } : {}) }
    },
    ingestSessionTelemetry: (sid: string, opts: Record<string, any>) => {
      const src: FakeSource = { sid, opts }
      h.sources.push(src)
      return { ...src, stop: () => {}, noteExactRollout: () => null }
    },
  }),
}))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: 'claude', source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({
  getGateway: () => ({ status: () => ({ enabled: false, listening: false, port: 0 }), registerSession: () => null, unregisterSession: () => {} }),
  isExactBindSourceActive: () => false,
}))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => '/nonexistent/settings.json',
  removeLocalSessionSettings: () => {},
  writeLocalSessionMcpConfig: () => '/nonexistent/mcp.json',
  removeLocalSessionMcpConfig: () => {},
  removeLocalSessionStatusUrl: () => {},
  getLocalSessionStatusUrlPath: () => '/nonexistent/status.url',
  writeLocalSessionStatusUrl: () => {},
  noteKeptLaunchStatusLine: () => {}, sessionLaunchedWithoutAppStatusLine: () => false, sessionHooksDisabled: () => false,
}))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/watchdog/watchdog-manager', () => ({ getWatchdogManager: () => ({ startWatchdog: () => {}, stopWatchdog: () => {}, feedData: () => {}, noteRedrawTrigger: () => {}, noteResize: () => {} }) }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  readConfigChecked: () => ({ value: {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
vi.mock('../../../src/main/providers/account-start', () => ({ withAccountHome: (env: Record<string, string>) => ({ ...env }) }))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  isValidProfileId: (id: unknown) => id === 'tabacctprofile1' || id === 'tabacctprofile2',
  getProfileConfigDir: (id: string) => path.join(h.root, 'profiles', id),
  sharedRoot: () => path.join(h.root, 'home', '.claude'),
  readProfileAccountEmail: (id: string) => h.emails[id] ?? null,
  listProfiles: () => h.profiles,
  getPrimaryProfileId: () => null,
  assertAccountActive: () => {},
  assertSignInTabAccountActive: () => {},
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
  checkProfileCredentialFolders: () => Promise.resolve(),
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))

const pm = await import('../../../src/main/pty-manager')
const { spawnPty, killPty } = pm
const { closeTab } = await import('../../../src/main/sessions/close-tab')
const { describeLaunch, serveKeptLaunchUnseen, unserveKeptLaunchUnseen } = await import('../../../src/main/sessions/launch-bindings')
const identity = await import('../../../src/main/claude-account-identity')
const { getClaudeProfileId, getWatchedProfileId, sessionsOnProfile, isProfileInUseByLiveSession, remoteSessionsOnProfile, noteRemoteSessionProfile, getClaudeAccount, clearClaudeAccount, captureClaudeAccount, startWatchingAccountIdentity, _resetClaudeAccounts } = identity
const { hasTransientProfileConsumer, _resetProfileConsumersForTest } = await import('../../../src/main/profile-consumers')
const { setHelperAccount, noteHelperStart, endHelperAccount, _resetHelperUsageForTest } = await import('../../../src/main/session-signals/helper-status')
const tabLaunch = await import('../../../src/main/remote-helper/tab-launch-account')
const sessionAccounts = await import('../../../src/main/session-accounts')
const { markPtySessionAlive } = await import('../../../src/main/session-registry')
const keptSourceOf = (pm as unknown as Record<string, (sid: string) => { accountId: string } | undefined>)[`getKept${W.Cap}ConversationSource`]

const win = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]
let seq = 0
const fresh = (tag: string): string => `ta-${tag}-${String(++seq).padStart(6, '0')}`
const CLEAN_GATE = (cwd: string) => ({ projectGate: { status: 'clean' }, projectGateDirs: [cwd] })
let cwd = ''

/** What each of today's readers answers for tab `id`. */
function read(id: string) {
  return {
    claude: getClaudeProfileId(id) ?? null,
    watched: getWatchedProfileId(id) ?? null,
    on: [P1, P2].filter((p) => sessionsOnProfile(p).includes(id)),
    inUse: [P1, P2].filter((p) => isProfileInUseByLiveSession(p)),
    held: [P1, P2].filter((p) => hasTransientProfileConsumer(p)),
    described: describeLaunch(id).account,
    remote: [P1, P2].filter((p) => remoteSessionsOnProfile(p).includes(id)),
    email: getClaudeAccount(id),
  }
}
const NOTHING = { claude: null, watched: null, on: [], inUse: [], held: [], described: null, remote: [], email: null }
const onProfile = (p: string, email: string) => ({ ...NOTHING, claude: p, watched: p, on: [p], inUse: [p], described: p, email })

const exitOf = (p: FakePty): void => { for (const cb of [...p.exit]) cb({ exitCode: 0 }) }
const lastPty = (): FakePty => h.ptys[h.ptys.length - 1]
const claudeOn = (id: string, profileId?: string): FakePty => {
  spawnPty(win, id, { cwd, ...(profileId ? { profileId, ...CLEAN_GATE(cwd) } : {}) } as never)
  return lastPty()
}
const shellOn = (id: string, profileId: string): FakePty => {
  spawnPty(win, id, { cwd, shellOnly: true, plainTerminal: true, profileId, ...CLEAN_GATE(cwd) } as never)
  return lastPty()
}
const leaseOf = (accountId: string) => ({ id: 1, accountId, providerId: W.id, kind: 'session', ownerId: 'table', released: false, release() { /* the registry's own */ } })
const secondOn = (id: string, accountId: string): FakePty => {
  spawnPty(win, id, { cwd, provider: W.id, [`${W.id}Options`]: { permissionsPreset: 'read-only' }, [`${W.id}Launch`]: { lease: leaseOf(accountId), executable: `/proven/${accountId}/agent`, env: { PATH: '/usr/bin' }, sessionsDir: `/res/realms/${accountId}/sessions` } } as never)
  return lastPty()
}
const claimFor = (id: string, uuid: string): void => {
  const src = [...h.sources].reverse().find((s) => s.sid === id)!
  src.opts.onClaim({ id: uuid, cwd, certain: true, exact: true })
}

beforeEach(() => {
  h.root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-tab-account-'))
  cwd = path.join(h.root, 'project')
  for (const p of [P1, P2]) fs.mkdirSync(path.join(h.root, 'profiles', p), { recursive: true })
  fs.mkdirSync(cwd, { recursive: true })
  h.emails = { [P1]: E1, [P2]: E2 }
  h.ptys = []
  h.sources = []
  h.profiles = []
})
afterEach(() => {
  _resetClaudeAccounts()
  _resetProfileConsumersForTest()
  _resetHelperUsageForTest()
  tabLaunch._resetTabLaunchAccountsForTest()
  sessionAccounts._resetSessionAccountsForTest()
})

describe('Claude Code on a named profile, on this computer', () => {
  it('a launch, Switch account (after the kill, after the new launch), the old run\'s late end, the session\'s end, the close', () => {
    const id = fresh('switch')
    const first = claudeOn(id, P1)
    expect(read(id), 'a launch').toEqual(onProfile(P1, E1))
    killPty(id, { reason: 'restart' })
    // The kill's cleanup let go of the launch's provider; the capture and the watch are let go of at the session's
    // end, or when the run's process is gone and the tab goes on: the old account answers until then.
    expect(read(id), 'Switch, after the kill: the old account').toEqual(onProfile(P1, E1))
    const second = claudeOn(id, P2)
    // The new launch's capture is on another profile: its account is read afresh, while the old process still ends.
    expect(read(id), 'Switch, after the new launch on another profile').toEqual(onProfile(P2, E2))
    exitOf(first)
    expect(read(id), 'the old run\'s late end changes nothing (the new run holds the capture)').toEqual(onProfile(P2, E2))
    exitOf(second)
    expect(read(id), 'the session\'s end').toEqual(NOTHING)
    closeTab(id)
    expect(read(id), 'the close').toEqual(NOTHING)
  })

  it('Switch account whose old process is gone before the new launch: the session\'s end came between them', () => {
    const id = fresh('switch-gone')
    const first = claudeOn(id, P1)
    killPty(id, { reason: 'restart' })
    exitOf(first)
    expect(read(id), 'Switch, the old process gone, the new launch not started: the session ended').toEqual(NOTHING)
    const second = claudeOn(id, P2)
    expect(read(id), 'the new launch').toEqual(onProfile(P2, E2))
    closeTab(id)
    exitOf(second)
    expect(read(id)).toEqual(NOTHING)
  })

  it('a Restart on the same profile keeps the first reading; a close while its process still ends', () => {
    const id = fresh('restart')
    const first = claudeOn(id, P1)
    killPty(id, { reason: 'restart' })
    h.emails[P1] = 'changed@example.test'
    const second = claudeOn(id, P1)
    expect(read(id), 'a Restart: the first reading of the profile stays').toEqual(onProfile(P1, E1))
    exitOf(first)
    expect(read(id), 'the old run\'s late end').toEqual(onProfile(P1, E1))
    closeTab(id)
    expect(read(id), 'closed, its process still ending: held until its end').toEqual(onProfile(P1, E1))
    exitOf(second)
    expect(read(id), 'its end').toEqual(NOTHING)
  })

  it('a kill with no next launch; a process that ends by itself', () => {
    const killed = fresh('kill')
    const run = claudeOn(killed, P1)
    killPty(killed)
    expect(read(killed), 'killed, its process still ending').toEqual(onProfile(P1, E1))
    exitOf(run)
    expect(read(killed), 'its end').toEqual(NOTHING)
    const alone = fresh('alone')
    const own = claudeOn(alone, P2)
    expect(read(alone)).toEqual(onProfile(P2, E2))
    exitOf(own)
    expect(read(alone), 'it ended by itself: the session\'s end').toEqual(NOTHING)
  })

  it('a tab restarted as another kind: the old capture holds until the old process is gone (today\'s stores disagree meanwhile)', () => {
    const id = fresh('kind')
    const first = claudeOn(id, P1)
    killPty(id, { reason: 'restart' })
    const shell = shellOn(id, P2)
    // The shell's hold is on P2 while the Claude Code capture of the ending run still answers P1.
    expect(read(id), 'restarted as a plain shell on P2, the old process still ending').toEqual({ ...onProfile(P1, E1), inUse: [P1, P2], held: [P2] })
    exitOf(first)
    expect(read(id), 'the old process gone: its capture let go of').toEqual({ ...NOTHING, inUse: [P2], held: [P2] })
    closeTab(id)
    exitOf(shell)
    expect(read(id)).toEqual(NOTHING)
  })
})

describe('Claude Code on the default account, on this computer', () => {
  it('no profile id anywhere; a status line that names a held profile\'s e-mail counts the tab on that profile (a reported fact)', () => {
    const id = fresh('default')
    const run = claudeOn(id)
    expect(read(id), 'a launch on the default account').toEqual(NOTHING)
    // recordLiveUsageForSession's branch for a session with no local profile id: its status line's e-mail matched P1.
    noteRemoteSessionProfile(id, P1)
    expect(read(id), 'the capture says the default account; the report says P1').toEqual({ ...NOTHING, remote: [P1] })
    killPty(id, { reason: 'restart' })
    expect(read(id), 'a Restart keeps the report until the session\'s end').toEqual({ ...NOTHING, remote: [P1] })
    exitOf(run)
    expect(read(id), 'the session\'s end').toEqual(NOTHING)
  })
})

describe('the second provider, on this computer', () => {
  it('its launch is described by its lease\'s account; Switch; its kept conversation\'s account is the carry\'s source', () => {
    const id = fresh('second')
    const U1 = '1b2c3d4e-0000-4000-8000-0000000a0001'
    const first = secondOn(id, 'acct-a')
    claimFor(id, U1)
    expect(read(id), 'a launch on acct-a').toEqual({ ...NOTHING, described: 'acct-a' })
    expect(keptSourceOf(id)?.accountId, 'the conversation it claimed lives under acct-a').toBe('acct-a')
    killPty(id, { reason: 'restart' })
    expect(read(id), 'Switch, after the kill: the lease was let go of with the launch\'s provider').toEqual(NOTHING)
    expect(keptSourceOf(id)?.accountId, 'the carry\'s source: still acct-a').toBe('acct-a')
    const second = secondOn(id, 'acct-b')
    expect(read(id), 'Switch, after the new launch on acct-b').toEqual({ ...NOTHING, described: 'acct-b' })
    expect(keptSourceOf(id)?.accountId, 'the new launch resumed the kept conversation, now under acct-b').toBe('acct-b')
    exitOf(first)
    expect(read(id), 'the old run\'s late end').toEqual({ ...NOTHING, described: 'acct-b' })
    exitOf(second)
    expect(read(id), 'the session\'s end').toEqual(NOTHING)
    expect(keptSourceOf(id)?.accountId, 'a tab fact: kept after the end').toBe('acct-b')
  })

  it('Switch whose old process is gone before the new launch (a carry waits for that end): the session ended between them', () => {
    const id = fresh('second-gone')
    const U3 = '1b2c3d4e-0000-4000-8000-0000000a0003'
    const first = secondOn(id, 'acct-a')
    claimFor(id, U3)
    killPty(id, { reason: 'restart' })
    exitOf(first)
    expect(read(id), 'the old process gone, the new launch not started').toEqual(NOTHING)
    expect(keptSourceOf(id)?.accountId, 'the carry\'s source').toBe('acct-a')
    const second = secondOn(id, 'acct-b')
    expect(read(id), 'the new launch on acct-b').toEqual({ ...NOTHING, described: 'acct-b' })
    closeTab(id)
    exitOf(second)
  })

  it('a tab whose next launch is Claude Code: its kept conversation stays under the second provider\'s account, the tab runs on P1', () => {
    const id = fresh('second-kind')
    const U2 = '1b2c3d4e-0000-4000-8000-0000000a0002'
    const first = secondOn(id, 'acct-a')
    claimFor(id, U2)
    killPty(id, { reason: 'restart' })
    exitOf(first)
    const claude = claudeOn(id, P1)
    expect(read(id), 'the Claude Code launch').toEqual(onProfile(P1, E1))
    expect(keptSourceOf(id)?.accountId, 'the kept conversation\'s account is not the tab\'s').toBe('acct-a')
    closeTab(id)
    exitOf(claude)
  })
})

describe('a plain shell on a profile, on this computer', () => {
  it('holds its profile for its life: a launch, a Restart, a kill, the close', () => {
    const id = fresh('shell')
    const first = shellOn(id, P1)
    expect(read(id), 'a launch').toEqual({ ...NOTHING, inUse: [P1], held: [P1] })
    killPty(id, { reason: 'restart' })
    expect(read(id), 'a Restart\'s kill lets go of it').toEqual(NOTHING)
    const second = shellOn(id, P2)
    expect(read(id), 'the next launch on P2').toEqual({ ...NOTHING, inUse: [P2], held: [P2] })
    exitOf(first)
    expect(read(id), 'the old run\'s late end').toEqual({ ...NOTHING, inUse: [P2], held: [P2] })
    closeTab(id)
    expect(read(id), 'the close lets go of it at once (its kill)').toEqual(NOTHING)
    exitOf(second)
    expect(read(id)).toEqual(NOTHING)
  })

  it('a process that ends by itself lets go of it at the session\'s end', () => {
    const id = fresh('shell-alone')
    const run = shellOn(id, P1)
    exitOf(run)
    expect(read(id)).toEqual(NOTHING)
  })
})

describe('a served session with no run', () => {
  it('a kept session served while its tab is not shown (launch-bindings.ts serveKeptLaunchUnseen) records no account and makes no record', () => {
    const id = fresh('served')
    h.mcpPort = 1
    try {
      expect(serveKeptLaunchUnseen({ sessionId: id, provider: W.DEFAULT, hookFolder: null, folder: cwd }, cwd), 'it is served').toBe(true)
      expect(read(id), 'served, with no run: every reader answers nothing for its tab').toEqual(NOTHING)
      expect(dir.session(id), 'no record').toBeUndefined()
      expect(dir.accountOf(id)).toBeNull()
      // A write to its tab (a start's or a status line's, with no run of it here) makes none.
      dir.setAccount(id, { provider: W.DEFAULT, id: P1 })
      expect([dir.accountOf(id), dir.session(id)], 'the door makes no record').toEqual([null, undefined])
      expect(read(id)).toEqual(NOTHING)
    } finally {
      unserveKeptLaunchUnseen(id)
      h.mcpPort = 0
    }
  })
})

describe('a tab through the session helper (here or on a machine)', () => {
  const M1 = '0123456789abcdef0123456789abcdef'
  const told: Array<[string, string | null]> = []
  const source = {
    profiles: async () => [{ id: P1, accountEmail: E1 }, { id: P2, accountEmail: E2 }],
    usage: async () => null,
    tabSession: async (tab: string, pid: string | null) => { told.push([tab, pid]); noteRemoteSessionProfile(tab, pid ?? '') },
  }
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); for (let i = 0; i < 20; i++) await Promise.resolve() }
  beforeEach(() => {
    told.length = 0
    tabLaunch.initTabLaunchAccounts({ file: () => path.join(h.root, 'tab-launch-accounts.json') })
  })

  it('a launch, a new start on another account, its run ending with the holder running on, an attach after the app restarted, the end', async () => {
    const tab = fresh('helper')
    setHelperAccount(tab, { account: E1 }, source as never)
    noteHelperStart(tab, 'launch', M1)
    await settle()
    expect(told, 'a launch: the account its start read').toEqual([[tab, P1]])
    expect(remoteSessionsOnProfile(P1)).toEqual([tab])
    expect(tabLaunch.tabLaunchRecord(tab), 'kept for the machine').toMatchObject({ machineId: M1, profileId: P1 })
    // Switch account: a new start of the tab, its CLI there signed in as P2's account.
    told.length = 0
    setHelperAccount(tab, { account: E2 }, source as never)
    noteHelperStart(tab, 'launch', M1)
    await settle()
    expect(told, 'the earlier start\'s session ended, then the new one is on P2').toEqual([[tab, null], [tab, P2]])
    expect([remoteSessionsOnProfile(P1), remoteSessionsOnProfile(P2)]).toEqual([[], [tab]])
    expect(tabLaunch.tabLaunchRecord(tab)).toMatchObject({ machineId: M1, profileId: P2 })
    // Its run ends; its holder runs on (a Restart attaches to it again): the launch stays kept.
    told.length = 0
    endHelperAccount(tab, true)
    await settle()
    expect(told).toEqual([[tab, null]])
    expect(remoteSessionsOnProfile(P2)).toEqual([])
    expect(tabLaunch.tabLaunchRecord(tab)).toMatchObject({ machineId: M1, profileId: P2 })
    // The app restarted: nothing in memory, the record read again from its file. The machine's CLI now names P1's
    // account; the attach takes the account kept for its launch.
    _resetHelperUsageForTest()
    tabLaunch.initTabLaunchAccounts({ file: () => path.join(h.root, 'tab-launch-accounts.json') })
    told.length = 0
    setHelperAccount(tab, { account: E1 }, source as never)
    noteHelperStart(tab, 'attach', M1)
    await settle()
    expect(told, 'the start read P1; the attach puts it on the kept P2').toEqual([[tab, P1], [tab, null], [tab, P2]])
    expect([remoteSessionsOnProfile(P1), remoteSessionsOnProfile(P2)]).toEqual([[], [tab]])
    // The session's end (the accountCapture row's clearClaudeAccount), then the helper says the run ended for good.
    clearClaudeAccount(tab)
    expect(remoteSessionsOnProfile(P2), 'the session\'s end').toEqual([])
    endHelperAccount(tab, false)
    await settle()
    expect(tabLaunch.tabLaunchRecord(tab), 'its holder ended: the launch is not kept').toBeUndefined()
  })

  it('a start whose account this computer does not hold: nothing told, nothing kept but the machine', async () => {
    const tab = fresh('helper-unknown')
    setHelperAccount(tab, { account: 'three@example.test' }, source as never)
    noteHelperStart(tab, 'launch', M1)
    await settle()
    expect(told).toEqual([])
    expect(tabLaunch.tabLaunchRecord(tab)).toMatchObject({ machineId: M1, profileId: null })
    endHelperAccount(tab, false)
    await settle()
  })
})

describe('a legacy SSH tab', () => {
  it('the profile its status line matched, for the session: a report on that machine moves it, an unknown one forgets it, the end clears it', () => {
    const tab = fresh('ssh')
    markPtySessionAlive(tab)
    noteRemoteSessionProfile(tab, P1)
    expect(read(tab)).toEqual({ ...NOTHING, remote: [P1] })
    noteRemoteSessionProfile(tab, P2)
    expect(read(tab), 'a switch on that machine').toEqual({ ...NOTHING, remote: [P2] })
    noteRemoteSessionProfile(tab, '')
    expect(read(tab), 'an account this computer does not hold').toEqual(NOTHING)
    noteRemoteSessionProfile(tab, P1)
    clearClaudeAccount(tab)
    expect(read(tab), 'the session\'s end').toEqual(NOTHING)
  })
})

describe('the identity module alone (what the launches above call, in their order)', () => {
  it('the capture and the watch of one tab answer the same profile; the captured e-mail is an identity, not a choice', () => {
    const id = fresh('module')
    captureClaudeAccount(id, P1)
    startWatchingAccountIdentity(id, P1)
    expect([getClaudeProfileId(id), getWatchedProfileId(id), getClaudeAccount(id)]).toEqual([P1, P1, E1])
    clearClaudeAccount(id)
    expect([getClaudeProfileId(id), getWatchedProfileId(id), getClaudeAccount(id)]).toEqual([undefined, P1, null])
  })
})

describe('session-accounts.json: the window\'s saved tab, whatever main holds', () => {
  it('a helper tab whose start read P1 while its saved tab names P2 is kept under P2', () => {
    const file = path.join(h.root, 'session-accounts.json')
    sessionAccounts.initSessionAccounts({ file: () => file, primaryProfileId: () => null, profileProviderId: () => W.DEFAULT, now: () => 1000 })
    const tab = fresh('saved')
    noteRemoteSessionProfile(tab, P1)
    sessionAccounts.noteSavedSessions({ sessions: [{ id: tab, provider: W.DEFAULT, profileId: P2, sessionType: 'ssh', remoteVia: 'helper', remoteDid: '0123456789abcdef0123456789abcdef', label: 'a tab' }] })
    const kept = JSON.parse(fs.readFileSync(file, 'utf8')) as { sessions: Array<{ sessionId: string; accountId: string }> }
    expect(kept.sessions.map((s) => [s.sessionId, s.accountId])).toEqual([[tab, P2]])
  })
})

// ---------------------------------------------------------------------------
// S2.7.4: the field (session-directory.ts accountOf), at the same moments. Added with the writers; the readers above
// are unchanged by them.
// ---------------------------------------------------------------------------
const dir = await import('../../../src/main/sessions/session-directory')
const { recordLiveUsageForSession, _resetLiveUsageForTest } = await import('../../../src/main/usage/account-usage')
// The neutral usage module reads Anthropic's usage through the package's own reader (HDEF39 PR 2).
;(await import('../../../src/main/usage/account-usage')).setClaudeUsageRead((await import('../../../src/main/providers/claude/usage-read')).claudeUsageRead)
const { recheckSessionIdentityAsync } = identity
const { markPtySessionGone } = await import('../../../src/main/session-registry')

describe('the field: written by each launch, kept across a run\'s end, never by the old run\'s late end', () => {
  it('Claude Code on a named profile: its capture writes it; Switch\'s relaunch is the write; kept from the session\'s end to the close', () => {
    const id = fresh('field-switch')
    const first = claudeOn(id, P1)
    expect(dir.accountOf(id), 'a launch').toEqual({ provider: W.DEFAULT, id: P1 })
    killPty(id, { reason: 'restart' })
    expect(dir.accountOf(id), 'Switch, after the kill: nothing written').toEqual({ provider: W.DEFAULT, id: P1 })
    const second = claudeOn(id, P2)
    expect(dir.accountOf(id), 'Switch, after the new launch').toEqual({ provider: W.DEFAULT, id: P2 })
    exitOf(first)
    expect(dir.accountOf(id), 'the old run\'s late end neither writes nor clears it').toEqual({ provider: W.DEFAULT, id: P2 })
    exitOf(second)
    expect(dir.accountOf(id), 'the session\'s end: the tab is still open, its account kept').toEqual({ provider: W.DEFAULT, id: P2 })
    closeTab(id)
    expect(dir.accountOf(id), 'the close').toBeNull()
    expect(dir.session(id), 'nothing of the tab is left').toBeUndefined()
  })

  it('Switch whose old process is gone before the new launch: the field names the old account in the gap, the readers nothing', () => {
    const id = fresh('field-switch-gone')
    const first = claudeOn(id, P1)
    killPty(id, { reason: 'restart' })
    exitOf(first)
    expect(read(id), 'the session ended (the table\'s row)').toEqual(NOTHING)
    expect(dir.accountOf(id), 'Switch\'s gap: the old account').toEqual({ provider: W.DEFAULT, id: P1 })
    const second = claudeOn(id, P2)
    expect(dir.accountOf(id), 'the new launch').toEqual({ provider: W.DEFAULT, id: P2 })
    closeTab(id)
    expect(dir.accountOf(id)).toBeNull()
    exitOf(second)
    expect(dir.session(id)).toBeUndefined()
  })

  it('a close while the run\'s process still ends lets go of the field at once; the readers keep the ending run\'s capture to its end', () => {
    const id = fresh('field-close')
    const run = claudeOn(id, P1)
    closeTab(id)
    expect(dir.accountOf(id), 'the close').toBeNull()
    expect(read(id), 'held until its end (the table\'s row)').toEqual(onProfile(P1, E1))
    exitOf(run)
    expect(read(id)).toEqual(NOTHING)
    expect(dir.session(id), 'nothing of the tab is left').toBeUndefined()
  })

  it('the default account is an account (an id of null), never none', () => {
    const id = fresh('field-default')
    const run = claudeOn(id)
    expect(dir.accountOf(id)).toEqual({ provider: W.DEFAULT, id: null })
    killPty(id)
    exitOf(run)
  })

  it('a /login inside the tab does not write it', async () => {
    const id = fresh('field-login')
    const run = claudeOn(id, P1)
    // The watch reads the home's own identity file.
    fs.writeFileSync(path.join(h.root, 'profiles', P1, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'relogged@example.test' } }))
    expect(await recheckSessionIdentityAsync(id, P1), 'the tab\'s e-mail followed the /login').toBe('relogged@example.test')
    expect(dir.accountOf(id)).toEqual({ provider: W.DEFAULT, id: P1 })
    killPty(id)
    exitOf(run)
  })

  it('the second provider: its lease, once the tab\'s, writes it; the next launch\'s lease replaces it', () => {
    const id = fresh('field-second')
    const first = secondOn(id, 'acct-a')
    expect(dir.accountOf(id)).toEqual({ provider: W.id, id: 'acct-a' })
    killPty(id, { reason: 'restart' })
    expect(dir.accountOf(id), 'the lease let go of with the kill; the field kept').toEqual({ provider: W.id, id: 'acct-a' })
    const second = secondOn(id, 'acct-b')
    exitOf(first)
    expect(dir.accountOf(id)).toEqual({ provider: W.id, id: 'acct-b' })
    exitOf(second)
    expect(dir.accountOf(id), 'the session\'s end: kept to the close').toEqual({ provider: W.id, id: 'acct-b' })
    closeTab(id)
    expect(dir.accountOf(id)).toBeNull()
  })

  it('the second provider\'s Switch whose old process is gone first (a carry waits for that end): the old account in the gap', () => {
    const id = fresh('field-second-gone')
    const first = secondOn(id, 'acct-a')
    claimFor(id, '1b2c3d4e-0000-4000-8000-0000000a0004')
    killPty(id, { reason: 'restart' })
    exitOf(first)
    expect(dir.accountOf(id), 'Switch\'s gap').toEqual({ provider: W.id, id: 'acct-a' })
    expect(keptSourceOf(id)?.accountId, 'the carry\'s source, a fact of its own').toBe('acct-a')
    const second = secondOn(id, 'acct-b')
    expect(dir.accountOf(id), 'the new launch\'s lease').toEqual({ provider: W.id, id: 'acct-b' })
    closeTab(id)
    exitOf(second)
  })

  it('a plain shell on a profile writes it under its tab\'s provider; with no profile, no account is known', () => {
    const id = fresh('field-shell')
    const run = shellOn(id, P1)
    expect(dir.accountOf(id)).toEqual({ provider: W.DEFAULT, id: P1 })
    closeTab(id)
    exitOf(run)
    const bare = fresh('field-shell-bare')
    spawnPty(win, bare, { cwd, shellOnly: true, plainTerminal: true } as never)
    expect(dir.accountOf(bare)).toBeNull()
    closeTab(bare)
    exitOf(lastPty())
  })

  it('a tab restarted as another kind: the newest launch\'s account, while the Claude Code readers keep the ending run\'s', () => {
    const id = fresh('field-kind')
    const first = claudeOn(id, P1)
    killPty(id, { reason: 'restart' })
    const shell = shellOn(id, P2)
    expect(dir.accountOf(id)).toEqual({ provider: W.DEFAULT, id: P2 })
    expect(getClaudeProfileId(id), 'the ending run\'s capture (the table\'s row)').toBe(P1)
    exitOf(first)
    expect(dir.accountOf(id), 'the old run\'s end leaves it').toEqual({ provider: W.DEFAULT, id: P2 })
    closeTab(id)
    exitOf(shell)
  })
})

describe('the field: a tab through the session helper, and a legacy SSH tab', () => {
  const M1 = '0123456789abcdef0123456789abcdef'
  const source = { profiles: async () => [{ id: P1, accountEmail: E1 }, { id: P2, accountEmail: E2 }], usage: async () => null, tabSession: async () => {} }
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); for (let i = 0; i < 20; i++) await Promise.resolve() }
  /** A tab with a run of the default provider in the directory, as its launch leaves it (its session open). */
  const tabRun = (id: string): void => { dir.openSession(id); markPtySessionAlive(id); dir.adoptRun(id, { ptyProcess: { pid: 1 } as never, window: win as never, agent: W.DEFAULT, appStartedCli: false }) }
  /** Its run gone, its session ended and the tab closed: nothing of the tab is left. */
  const done = (id: string): void => { dir.dropRun(id, 'ended'); markPtySessionGone(id); dir.closeSessionKeys(id); dir.markTabClosed(id); expect(dir.session(id)).toBeUndefined() }
  beforeEach(() => { tabLaunch.initTabLaunchAccounts({ file: () => path.join(h.root, 'tab-launch-accounts.json') }) })
  afterEach(() => { _resetLiveUsageForTest() })

  it('a helper start writes the account it found; an attach the one kept for its launch; one this computer does not hold, none', async () => {
    const tab = fresh('field-helper')
    tabRun(tab)
    setHelperAccount(tab, { account: E1 }, source as never)
    noteHelperStart(tab, 'launch', M1)
    await settle()
    expect(dir.accountOf(tab), 'a launch').toEqual({ provider: W.DEFAULT, id: P1 })
    endHelperAccount(tab, true)
    await settle()
    expect(dir.accountOf(tab), 'its run ending: nothing written').toEqual({ provider: W.DEFAULT, id: P1 })
    _resetHelperUsageForTest()
    setHelperAccount(tab, { account: E2 }, source as never)
    noteHelperStart(tab, 'attach', M1)
    await settle()
    expect(dir.accountOf(tab), 'the attach takes the account kept for its launch').toEqual({ provider: W.DEFAULT, id: P1 })
    setHelperAccount(tab, { account: 'three@example.test' }, source as never)
    noteHelperStart(tab, 'launch', M1)
    await settle()
    expect(dir.accountOf(tab), 'an account this computer does not hold: none known, never the default').toBeNull()
    endHelperAccount(tab, false)
    await settle()
    done(tab)
  })

  it('a legacy SSH tab: the profile its status line matched; an e-mail this computer does not hold, none', () => {
    h.profiles = [{ id: P1, accountEmail: E1 }, { id: P2, accountEmail: E2 }]
    const tab = fresh('field-ssh')
    tabRun(tab)
    const bars = [{ key: 'five_hour', label: '5h', group: 'session', percent: 10, resetsAt: '2099-01-01T00:00:00Z' }]
    recordLiveUsageForSession(tab, bars, false, undefined, 1000, E2)
    expect(dir.accountOf(tab)).toEqual({ provider: W.DEFAULT, id: P2 })
    recordLiveUsageForSession(tab, bars, false, undefined, 2000, 'three@example.test')
    expect(dir.accountOf(tab)).toBeNull()
    done(tab)
  })

  it('a tab on this computer\'s default account whose status line names a held profile\'s e-mail keeps its launch\'s account', () => {
    h.profiles = [{ id: P1, accountEmail: E1 }]
    const id = fresh('field-default-report')
    const run = claudeOn(id)
    const bars = [{ key: 'five_hour', label: '5h', group: 'session', percent: 10, resetsAt: '2099-01-01T00:00:00Z' }]
    recordLiveUsageForSession(id, bars, false, undefined, 1000, E1)
    expect(dir.accountOf(id), 'the capture\'s default account').toEqual({ provider: W.DEFAULT, id: null })
    expect(remoteSessionsOnProfile(P1), 'the report: a different fact').toEqual([id])
    killPty(id)
    exitOf(run)
  })
})

describe('row 5 reads the field', () => {
  it('the second provider\'s described account is the tab\'s account while its run holds its lease, and none once the lease is let go of', () => {
    const id = fresh('row5')
    const run = secondOn(id, 'acct-a')
    // As no writer of today would: the description follows the field, not the lease's copy.
    dir.setAccount(id, { provider: W.id, id: 'acct-z' })
    expect(describeLaunch(id).account).toBe('acct-z')
    killPty(id)
    expect(describeLaunch(id).account, 'the kill let go of the lease; the field is kept').toBeNull()
    expect(dir.accountOf(id)).toEqual({ provider: W.id, id: 'acct-z' })
    exitOf(run)
  })
})

describe('rows 7 and 10, different facts: a helper start\'s account, and the account kept for a helper launch', () => {
  const M1 = '0123456789abcdef0123456789abcdef'
  const told: Array<[string, string | null]> = []
  const source = {
    profiles: async () => [{ id: P1, accountEmail: E1 }, { id: P2, accountEmail: E2 }],
    usage: async () => null,
    tabSession: async (tab: string, pid: string | null) => { told.push([tab, pid]) },
  }
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); for (let i = 0; i < 20; i++) await Promise.resolve() }
  beforeEach(() => { told.length = 0; tabLaunch.initTabLaunchAccounts({ file: () => path.join(h.root, 'tab-launch-accounts.json') }) })

  it('the helper\'s end comes after the tab\'s close: the start\'s own account still tells its usage source the session ended', async () => {
    const tab = fresh('row7')
    dir.openSession(tab)
    markPtySessionAlive(tab)
    dir.adoptRun(tab, { ptyProcess: { pid: 1 } as never, window: win as never, agent: W.DEFAULT, appStartedCli: false })
    setHelperAccount(tab, { account: E1 }, source as never)
    noteHelperStart(tab, 'launch', M1)
    await settle()
    expect(dir.accountOf(tab)).toEqual({ provider: W.DEFAULT, id: P1 })
    // The tab's session ended here and the tab closed first, then the helper says its holder ended.
    dir.dropRun(tab, 'ended')
    markPtySessionGone(tab)
    dir.closeSessionKeys(tab)
    dir.markTabClosed(tab)
    expect(dir.accountOf(tab), 'the field went with the tab\'s close').toBeNull()
    told.length = 0
    endHelperAccount(tab, false)
    await settle()
    expect(told, 'the start\'s own account is what told the source').toEqual([[tab, null]])
  })

  it('the account kept for a launch outlives the tab\'s close (and the app), so an attach takes it while the field knows none', async () => {
    const tab = fresh('row10')
    dir.openSession(tab)
    markPtySessionAlive(tab)
    dir.adoptRun(tab, { ptyProcess: { pid: 1 } as never, window: win as never, agent: W.DEFAULT, appStartedCli: false })
    setHelperAccount(tab, { account: E2 }, source as never)
    noteHelperStart(tab, 'launch', M1)
    await settle()
    endHelperAccount(tab, true)
    await settle()
    dir.dropRun(tab, 'ended')
    markPtySessionGone(tab)
    dir.closeSessionKeys(tab)
    expect(dir.accountOf(tab), 'the session\'s end: the tab\'s, until its close').toEqual({ provider: W.DEFAULT, id: P2 })
    dir.markTabClosed(tab)
    expect(dir.accountOf(tab)).toBeNull()
    expect(tabLaunch.tabLaunchRecord(tab), 'kept in tab-launch-accounts.json').toMatchObject({ machineId: M1, profileId: P2 })
    endHelperAccount(tab, false)
    await settle()
  })
})

describe('row 8 reads the field: Tokenomics\' feed', () => {
  it('main hands Tokenomics getClaudeProfileId as a launch\'s profile (index.ts, read as text), which answers the tab\'s account', () => {
    const index = fs.readFileSync(path.join(process.cwd(), 'src', 'main', 'index.ts'), 'utf8')
    expect(index).toContain('launchProfile: (sessionId) => getClaudeProfileId(sessionId),')
    const id = fresh('row8')
    const run = claudeOn(id, P1)
    expect(getClaudeProfileId(id)).toBe(P1)
    // As no writer of today would: the feed follows the field.
    dir.setAccount(id, { provider: W.DEFAULT, id: P2 })
    expect(getClaudeProfileId(id)).toBe(P2)
    killPty(id)
    exitOf(run)
  })
})

const { setLiveUsageTranscriptProfile, accountUsageNow, lastKnownUsage } = await import('../../../src/main/usage/account-usage')
describe('the usage stamp, a different fact: the profile a reading was filed under', () => {
  afterEach(() => { setLiveUsageTranscriptProfile(null); _resetLiveUsageForTest() })

  it('after Switch account the tab\'s account is P2, while its last reading stays stamped P1: P2 does not show it, P1 keeps it', async () => {
    h.profiles = [{ id: P1, accountEmail: E1 }, { id: P2, accountEmail: E2 }] as never
    setLiveUsageTranscriptProfile((p) => (p.includes(P1) ? P1 : p.includes(P2) ? P2 : undefined))
    const id = fresh('stamp')
    const first = claudeOn(id, P1)
    recordLiveUsageForSession(id, [{ key: 'five_hour', label: '5h', group: 'session', percent: 41, resetsAt: '2099-01-01T00:00:00Z' }], false, path.join(h.root, 'profiles', P1, 't.jsonl'), Date.now())
    expect(await accountUsageNow(P1), 'the session\'s own reading, live').toMatchObject({ status: 'ok', inSession: true, sessionReading: true, buckets: [{ percent: 41 }] })
    killPty(id, { reason: 'restart' })
    const second = claudeOn(id, P2)
    expect(dir.accountOf(id)).toEqual({ provider: W.DEFAULT, id: P2 })
    // The tab is open on P2 and its reading is still stamped P1, so P2's card is not drawn from it (the table's profiles
    // hold no sign-in, so the card says so; with one, it waits for the session's first reading on P2).
    const shown = await accountUsageNow(P2)
    expect(shown.buckets, 'P1\'s reading is not P2\'s').toEqual([])
    expect(shown.sessionReading).not.toBe(true)
    exitOf(first)
    exitOf(second)
    expect(lastKnownUsage().find((u) => u.profileId === P1)?.buckets, 'P1 keeps that reading as its last').toMatchObject([{ percent: 41 }])
  })
})
