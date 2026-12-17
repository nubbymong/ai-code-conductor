/**
 * S2.8 (beta.38): a run's launch facts (session-directory.ts LaunchFacts).
 *
 * One per run, for every kind of tab, read-only: set from the launch's own
 * options before its spawn, with its route said by the place that decides it
 * (spawnPlainPty and spawnAgentPty, the take-over, the SSH branch on the
 * remote helper's answer, the old SSH path) and a remote tab's machine by the
 * remote helper's route, then placed on the run at its adoption. A start that
 * failed leaves none. Nothing in them comes from a transcript, a status line,
 * a hook event or a terminal title, and they carry no account (the tab's is
 * accountOf's). Beside them, one pure function: the folders this computer may
 * serve to the run (localServedFolders), proved equal here to what the two
 * registration sites hand the canvas store today.
 *
 * Driven through the real spawnPty: node-pty, the session helper's manager
 * (a stand-in whose spawn hands back the helper's terminal) and the helper's
 * terminal on another machine are stand-ins; the provider packages are the
 * real ones, with stand-in sessions that start no program.
 *
 * This file names no provider by its word (the WP1 gate): the second provider
 * is SECOND, its options key `named('{w}Options')`.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { standInBuilder } from '../../helpers/flat-launch'

const h = vi.hoisted(() => ({
  root: '',
  spawns: [] as Array<{ file: string; cwd: unknown }>,
  /** The conversation a binder holds for the tab (its transcript's folder), when set. */
  transcriptCwd: null as string | null,
  registered: [] as Array<[string, string, string]>,
  made: [] as Array<{ appPtyId: string; exit: (code?: number) => void }>,
  /** The worktree rule (canvas-worktree.ts designatedWorktreeDir) fails, for the row that pins a start going on without it. */
  worktreeThrows: false,
}))

function fakePty(file: string, proto: object | null = null): Record<string, unknown> {
  const exits: Array<(e: { exitCode: number }) => void> = []
  const datas: Array<(d: string) => void> = []
  const p = (proto ? Object.create(proto) : {}) as Record<string, unknown>
  for (const [k, v] of Object.entries({
    pid: 4242, cols: 100, rows: 30, process: file, handleFlowControl: false, adoptionKnown: false,
    onData: (cb: (d: string) => void) => { datas.push(cb); return { dispose: () => {} } },
    onExit: (cb: (e: { exitCode: number }) => void) => { exits.push(cb); return { dispose: () => {} } },
    write: () => {}, resize: () => {}, pause: () => {}, resume: () => {}, clear: () => {}, kill: () => {},
    emit: (d: string) => { for (const cb of [...datas]) cb(d) },
    exit: (code = 0) => { for (const cb of exits.splice(0)) cb({ exitCode: code }) },
  })) Object.defineProperty(p, k, { value: v, writable: true, configurable: true })
  return p
}

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('node-pty', () => ({
  spawn: (file: string, _args: unknown, opts: { cwd?: unknown }) => {
    h.spawns.push({ file, cwd: opts?.cwd })
    return fakePty(file)
  },
}))
vi.mock('../../../src/main/ssh-program', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ssh-program')>()),
  sshProgram: () => 'ssh',
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => path.join(h.root, 'resources'), getDataDirectory: () => path.join(h.root, 'resources'),
  registerSetupHandlers: () => {}, writeCliSetupPty: () => {},
}))
vi.mock('../../../src/main/logging/logging-service', () => ({
  getLogSupervisor: () => null,
  getTranscriptBinder: () => (h.transcriptCwd ? { getExactResumeTarget: () => path.join(h.root, 't', '11111111-2222-3333-4444-555555555555.jsonl'), getLatestTranscriptPath: () => null } : null),
}))
vi.mock('../../../src/main/logging/transcript-discovery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/logging/transcript-discovery')>()),
  resolveResumeTargetFromTranscript: () => (h.transcriptCwd ? { uuid: '11111111-2222-3333-4444-555555555555', cwd: h.transcriptCwd } : null),
}))
vi.mock('../../../src/main/spawn-claude-command', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/spawn-claude-command')>()),
  resolveResumeLaunch: (target?: { uuid: string; cwd: string }) => (target ? { resumeUuid: target.uuid, claudeCwd: target.cwd } : null),
}))
vi.mock('../../../src/main/canvas/canvas-store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/canvas/canvas-store')>()
  return {
    ...real,
    registerCanvasUatRoot: (sid: string, dir: string) => { h.registered.push([sid, 'root', dir]); return real.registerCanvasUatRoot(sid, dir) },
    designateCanvasWorktreeRoot: (sid: string, dir: string) => { h.registered.push([sid, 'worktree', dir]); return real.designateCanvasWorktreeRoot(sid, dir) },
  }
})
vi.mock('../../../src/main/canvas/canvas-worktree', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/canvas/canvas-worktree')>()
  return { ...real, designatedWorktreeDir: (...a: Parameters<typeof real.designatedWorktreeDir>) => { if (h.worktreeThrows) throw new Error('the worktree rule failed'); return real.designatedWorktreeDir(...a) } }
})
vi.mock('../../../src/main/canvas/canvas-plugin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/canvas/canvas-plugin')>()),
  ensureCanvasPlugin: () => null,
}))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => null, removeLocalSessionSettings: () => {}, writeLocalSessionMcpConfig: () => null, removeLocalSessionMcpConfig: () => {},
  removeLocalSessionStatusUrl: () => {}, getLocalSessionStatusUrlPath: () => path.join(h.root, 'no-status-url'), writeLocalSessionStatusUrl: () => {}, noteKeptLaunchStatusLine: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {},
  startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null, getClaudeProfileId: () => undefined,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => true }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  readConfigChecked: () => ({ value: {}, outcome: 'ok' }),
  getConfigDir: () => path.join(h.root, 'resources'),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  isValidProfileId: (id: string) => id === 'acct-one',
  getProfileConfigDir: (id: string) => path.join(h.root, 'profiles', id),
  getPrimaryProfileId: () => null,
  assertAccountActive: () => {},
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
}))
vi.mock('../../../src/main/local-sign-in-tab', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/local-sign-in-tab')>()),
  assertSignInTabAccountActive: () => {},
}))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/provider-accounts')>()),
  getAccountsService: () => ({ localLaunchRefusal: () => null, launchRefusal: () => null }),
}))
vi.mock('../../../src/main/bundled-conpty', () => ({
  bundledConptyChoice: () => ({ kind: 'none', options: {} }),
  bundledConptyFailed: () => {},
  SYSTEM_CONPTY_OPTIONS: {},
  BUNDLED_EARLY_EXIT_MS: 5000,
}))
// The helper's terminal on another machine: a stand-in with what the remote helper module reads of it.
vi.mock('../../../src/main/remote-helper/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper/session')>()
  class StandInTerminal {
    readonly appPtyId: string
    readonly machineDid: string
    readonly sid: string
    readonly profileId = undefined
    readonly program = 'stand-in program'
    readonly programProvider = null
    readonly untilEnded = false
    readonly attachedToKept = false
    readonly replacesKept = false
    readonly pasteStandIn = false
    readonly imagePasteKey = undefined
    readonly pasteByDataControl = false
    readonly pasteNotAvailable = undefined
    readonly pid = 0
    readonly process = 'ssh'
    handleFlowControl = false
    everShown = false
    cols = 100
    rows = 30
    private exits: Array<(e: { exitCode: number }) => void> = []
    constructor(o: { appPtyId: string; machine: { did: string } }) {
      this.appPtyId = o.appPtyId
      this.machineDid = o.machine.did
      this.sid = real.remoteSessionId(o.appPtyId)
      h.made.push(this)
    }
    screenRead = async (): Promise<unknown> => ({ rows: [] })
    onData(): { dispose(): void } { return { dispose() {} } }
    onExit(l: (e: { exitCode: number }) => void): { dispose(): void } { this.exits.push(l); return { dispose() {} } }
    onRunning(): void {}
    write(): void {}
    resize(): void {}
    clear(): void {}
    pause(): void {}
    resume(): void {}
    kill(): void {}
    exit(code = 0): void { for (const l of this.exits.splice(0)) l({ exitCode: code }) }
    endAtRestart(): boolean { return true }
    async end(): Promise<{ ok: true }> { return { ok: true } }
    async putPicture(): Promise<{ name: string; sha256: string }> { return { name: 'p.png', sha256: 'c'.repeat(64) } }
  }
  return { ...real, RemoteHelperPty: StandInTerminal }
})

const { spawnPty, killPty, routeHookTranscriptPath } = await import('../../../src/main/pty-manager')
const { closeTab } = await import('../../../src/main/sessions/close-tab')
const directory = await import('../../../src/main/sessions/session-directory')
const { currentRun, adoptRun, dropRun, localServedFolders } = directory
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { DEFAULT_PROVIDER_ID, PROVIDER_IDS } = await import('../../../src/shared/providers/ids')
const { setSessionHelper } = await import('../../../src/main/session-helper/manager')
const { restoreUsualPaths, takeTheUsualPath } = await import('../remote-helper/old-path-seam')
afterEach(() => restoreUsualPaths())
const { HelperPty } = await import('../../../src/main/session-helper/helper-pty')
const { setKeptTakeOver, setKeptLaunchCheck } = await import('../../../src/main/sessions/kept-launches')
const { setRemoteHelperDeps, forgetRemoteHelperTab } = await import('../../../src/main/remote-helper')
const { resolveCwd, isHomeOrAncestor } = await import('../../../src/main/path-utils')
const { designatedWorktreeDir } = await import('../../../src/main/canvas/canvas-worktree')
const { canvasRootsForSession, revokeCanvasUatRoots } = await import('../../../src/main/canvas/canvas-store')
const { dispatchSSHStatuslineUpdate } = await import('../../../src/main/statusline-watcher')
const { FakeSsh } = await import('../remote-helper/fake-ssh')
type LaunchFacts = import('../../../src/main/sessions/session-directory').LaunchFacts
type RemoteMachineRecord = import('../../../src/main/remote-helper/machines').RemoteMachineRecord
type RemoteMachines = import('../../../src/main/remote-helper/machines').RemoteMachines

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const named = (s: string): string => s.replace('{w}', SECOND)
const win = { webContents: { send() {} }, isDestroyed: () => false } as never
const SHA = 'a'.repeat(64)
const UUID = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b'

/** The facts' keys, all of them: none names an account (the tab's: accountOf). */
const KEYS = ['configId', 'configLabel', 'configuredFolder', 'designatedWorktree', 'labelFolder', 'machine', 'resumeUuid', 'route']

// ---------------------------------------------------------------------------
// The harness.
// ---------------------------------------------------------------------------

let PROJECT = ''
let ELSEWHERE = ''
let TRANSCRIPT = ''

/** `real` with the members in `over` in place of its own. */
function standIn<T extends object>(real: T, over: Record<string, unknown>): T {
  const copy = Object.create(Object.getPrototypeOf(real) as object) as T
  Object.defineProperties(copy, Object.getOwnPropertyDescriptors(real))
  for (const [k, v] of Object.entries(over)) Object.defineProperty(copy, k, { value: v, writable: true, configurable: true, enumerable: true })
  return copy
}

function registerProviders(): void {
  composeProviders()
  const first = tryGetProviderPackage(DEFAULT_PROVIDER_ID)!
  const second = tryGetProviderPackage(SECOND)!
  _resetProviderRegistryForTest()
  registerProviderPackage({ ...first, session: standIn(first.session, {
    resolveBinary: () => ({ cmd: 'claude', args: [] }),
    buildSpawnCommand: () => ({ cmd: 'stand-in-shell', args: [], env: {} }),
    ingestSessionTelemetry: () => ({ stop() {} }),
  }) })
  const screen = second.session.runScreen
  registerProviderPackage({ ...second, session: standIn(second.session, {
    buildSpawnCommand: standInBuilder((opts) => {
      const launch = opts.realmLaunch as { executable: string; env: Record<string, string> }
      return { cmd: launch.executable, args: ['--stand-in'], env: { ...launch.env }, logLine: 'stand-in' }
    }),
    prepareSessionHooks: () => null,
    ingestSessionTelemetry: () => ({ stop: () => {}, pick: () => null, recheckShared: () => false }),
    ...(screen ? { runScreen: standIn(screen, { open: () => {}, feed: () => {}, resize: () => {}, close: () => {}, has: () => false }) } : {}),
  }) })
}

/** The second provider's account launch, as pty:spawn prepares it. */
function secondAccount(): Record<string, unknown> {
  const realm = path.join(h.root, 'realm')
  return {
    lease: { accountId: 'acct-realm', release: () => {} },
    executable: path.join(h.root, 'bin', 'agent.exe'),
    env: { PATH: '/usr/bin', [`${SECOND.toUpperCase()}_HOME`]: realm },
    sessionsDir: path.join(realm, 'sessions'),
    home: realm, ownership: 'conductor-managed',
  }
}

/** The session helper's manager: off (null: every spawn is node-pty's), or one whose spawn hands back its terminal. */
function helperManager(on: boolean): void {
  if (!on) { setSessionHelper(null); return }
  setSessionHelper({
    routesAgents: () => true, routesPlain: () => true, endingFor: () => false, holdsFor: () => false,
    // As the real manager's track does for a terminal it takes as its own (session-helper-manager.test.ts pins that).
    spawnAgent: (ctx: { sessionId: string }, file: string) => { directory.sayLaunch(ctx.sessionId, { route: 'local-helper' }); return fakePty(file, HelperPty.prototype) },
    spawn: (ctx: { sessionId: string }, file: string) => { directory.sayLaunch(ctx.sessionId, { route: 'local-helper' }); return fakePty(file, HelperPty.prototype) },
  } as never)
}

const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux.lan', port: 22, user: 'dev', label: 'Linux', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
} as RemoteMachineRecord
const MAC: RemoteMachineRecord = { ...MACHINE, did: 'fedcba9876543210fedcba9876543210', host: 'mac.lan', label: 'Mac', os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', helper: { ...MACHINE.helper, path: 'darwin-arm64/aicc-helper' } } as RemoteMachineRecord
const WINDOWS: RemoteMachineRecord = {
  ...MACHINE, did: '00112233445566778899aabbccddeeff', host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
  shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe', path: '',
  helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'powershell', systemRoot: 'C:\\Windows', jobReading: 'left',
} as RemoteMachineRecord
const MACHINES = [MACHINE, MAC, WINDOWS]

/** The remote helper's deps: the three machines added, or (null) a run with no remote machines. */
function remoteMachines(on: boolean): void {
  if (!on) { setRemoteHelperDeps(null); return }
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: {
      findByTarget: (t: { host: string }) => MACHINES.find((m) => m.host === t.host), get: (did: string) => MACHINES.find((m) => m.did === did), list: () => MACHINES,
      installId: () => 'f'.repeat(32), updateHelper: async () => ({ ok: true }), noteJobReading: () => {}, sweepEarlier: async () => ({ swept: 0, kept: 0 }),
    } as unknown as RemoteMachines,
    runner: new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) }),
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
  })
}

let n = 0
const tab = (what: string): string => `launch_facts_${what}_${++n}`
const factsOf = (id: string): LaunchFacts | null | undefined => currentRun(id)?.launch
/** A launch on an account waits for its project check (deferred, then started): until its run is there. */
async function started(id: string): Promise<void> {
  const at = Date.now()
  while (!currentRun(id)) {
    if (Date.now() - at > 4000) throw new Error('the launch never started')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const ssh = (host: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ host, port: 22, username: host === 'win.lan' ? 'ops' : 'dev', remotePath: '~/work', ...extra })

beforeAll(() => {
  h.root = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-launch-facts-'))
  // A made-up user's folder with a space, an accent and an apostrophe, holding a primary git checkout.
  PROJECT = path.join(h.root, 'Zo\u00eb O\'Neil', 'My Project')
  ELSEWHERE = path.join(h.root, 'elsewhere')
  TRANSCRIPT = path.join(h.root, 'from-a-transcript')
  for (const d of [path.join(PROJECT, '.git'), ELSEWHERE, TRANSCRIPT, path.join(h.root, 'profiles', 'acct-one'), path.join(h.root, 'resources')]) fs.mkdirSync(d, { recursive: true })
  registerProviders()
})
beforeEach(() => {
  h.transcriptCwd = null
  h.registered.length = 0
  helperManager(false)
  remoteMachines(true)
})
afterEach(() => {
  setKeptTakeOver(null)
  setKeptLaunchCheck(null)
})
afterAll(() => {
  setSessionHelper(null)
  setRemoteHelperDeps(null)
  fs.rmSync(h.root, { recursive: true, force: true })
})

function close(id: string): void {
  closeTab(id)
  forgetRemoteHelperTab(id)
  revokeCanvasUatRoots(id)
}

/** The facts of a launch on this computer, by hand: its options' own, the route it said. */
function local(route: LaunchFacts['route'], over: Partial<LaunchFacts> = {}): LaunchFacts {
  return { machine: 'local', route, configuredFolder: resolveCwd(PROJECT), designatedWorktree: null, labelFolder: PROJECT, resumeUuid: undefined, configId: 'cfg-1', configLabel: 'My config', ...over }
}
const CONFIG = { configId: 'cfg-1', configLabel: 'My config' }
const worktreeOf = (id: string): string | null => designatedWorktreeDir(resolveCwd(PROJECT), id)

// ---------------------------------------------------------------------------
// Each kind.
// ---------------------------------------------------------------------------

describe('launch facts: one per run, for every kind of tab', () => {
  for (const held of [false, true]) {
    const route = held ? 'local-helper' : 'local'
    const how = held ? 'through the session helper' : 'direct'

    it(`Claude Code on this computer, ${how}`, () => {
      helperManager(held)
      const id = tab('claude')
      spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, ...CONFIG } as never)
      const wt = worktreeOf(id)
      expect(wt, 'the project is a primary git checkout').not.toBeNull()
      expect(factsOf(id)).toEqual(local(route, { designatedWorktree: wt }))
      close(id)
    })

    it(`the second provider on this computer, ${how}`, () => {
      helperManager(held)
      const id = tab('second')
      spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, provider: SECOND, [named('{w}Options')]: { permissionsPreset: 'read-only' }, [named('{w}Launch')]: secondAccount(), ...CONFIG } as never)
      expect(factsOf(id)).toEqual(local(route, { designatedWorktree: worktreeOf(id) }))
      close(id)
    })

    it(`a plain terminal, ${how}`, () => {
      helperManager(held)
      const id = tab('terminal')
      spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, shellOnly: true, plainTerminal: true, ...CONFIG } as never)
      expect(factsOf(id)).toEqual(local(route))
      close(id)
    })
  }

  it('the second provider\'s start, with a worktree rule that throws, goes on with no worktree (its own rule guards a throw the same way)', () => {
    h.worktreeThrows = true
    try {
      const id = tab('second_throws')
      spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, provider: SECOND, [named('{w}Options')]: { permissionsPreset: 'read-only' }, [named('{w}Launch')]: secondAccount(), ...CONFIG } as never)
      expect(factsOf(id), 'the start was not refused for it').toEqual(local('local', { designatedWorktree: null }))
      close(id)
    } finally { h.worktreeThrows = false }
  })

  it('a sign-in tab on this computer', async () => {
    const id = tab('signin')
    spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, shellOnly: true, localAccountSignIn: true, profileId: 'acct-one', ...CONFIG } as never)
    await started(id)
    expect(currentRun(id)?.signInProvider, 'a sign-in tab').toBe(DEFAULT_PROVIDER_ID)
    expect(factsOf(id)).toEqual(local('local'))
    close(id)
  })

  it('a kept session taken over by its restored tab', () => {
    setKeptLaunchCheck(() => true)
    setKeptTakeOver(() => ({ pty: fakePty('kept', HelperPty.prototype) as never, kept: { conversation: null, account: null, hookFolder: null, folder: ELSEWHERE, at: 0 } as never }))
    const id = tab('takeover')
    spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, provider: DEFAULT_PROVIDER_ID, ...CONFIG } as never)
    // Its configured folder, never the folder its kept session ran in.
    expect(factsOf(id)).toEqual(local('local-helper', { designatedWorktree: worktreeOf(id) }))
    close(id)
  })

  for (const m of MACHINES) {
    it(`a tab through the session helper on a ${m.os} machine`, () => {
      const id = tab(`remote_${m.os}`)
      spawnPty(win, id, { cols: 100, rows: 30, ssh: ssh(m.host), ...CONFIG } as never)
      expect(h.made.at(-1)?.appPtyId, 'the helper\'s terminal').toBe(id)
      expect(factsOf(id)).toEqual({ machine: m.did, route: 'remote-helper', configuredFolder: resolveCwd(undefined), designatedWorktree: null, labelFolder: undefined, resumeUuid: undefined, configId: 'cfg-1', configLabel: 'My config' })
      close(id)
    })

    // A terminal tab and a sign-in tab have their own starts (the sign-in start says its machine itself), and no agent.
    it(`a terminal tab through the session helper on a ${m.os} machine`, () => {
      const id = tab(`remote_terminal_${m.os}`)
      spawnPty(win, id, { cols: 100, rows: 30, ssh: ssh(m.host), shellOnly: true, ...CONFIG } as never)
      expect(h.made.at(-1)?.appPtyId, 'the helper\'s terminal').toBe(id)
      expect(currentRun(id)?.agent, 'a terminal').toBeNull()
      expect(factsOf(id)).toEqual({ machine: m.did, route: 'remote-helper', configuredFolder: resolveCwd(undefined), designatedWorktree: null, labelFolder: undefined, resumeUuid: undefined, configId: 'cfg-1', configLabel: 'My config' })
      close(id)
    })

    it(`a sign-in tab through the session helper on a ${m.os} machine`, () => {
      const id = tab(`remote_signin_${m.os}`)
      spawnPty(win, id, { cols: 100, rows: 30, ssh: ssh(m.host), shellOnly: true, remoteAccountSignIn: true, profileId: 'acct-one', ...CONFIG } as never)
      expect(h.made.at(-1)?.appPtyId, 'the helper\'s terminal').toBe(id)
      expect(currentRun(id)?.agent, 'a sign-in tab is a terminal to everything that reads agent').toBeNull()
      expect(factsOf(id)).toEqual({ machine: m.did, route: 'remote-helper', configuredFolder: resolveCwd(undefined), designatedWorktree: null, labelFolder: undefined, resumeUuid: undefined, configId: 'cfg-1', configLabel: 'My config' })
      close(id)
    })
  }

  it('a remote tab whose start started nothing (a machine not added): through the helper, on no machine', () => {
    const id = tab('remote_note')
    spawnPty(win, id, { cols: 100, rows: 30, ssh: ssh('not-added.lan') } as never)
    expect(factsOf(id)).toEqual({ machine: null, route: 'remote-helper', configuredFolder: resolveCwd(undefined), designatedWorktree: null, labelFolder: undefined, resumeUuid: undefined, configId: undefined, configLabel: undefined })
    close(id)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 4 and PR 5): the NOT-YET list is empty, so the next two tests take the old SSH path for one start with a saved
  // password (old-path-seam.ts) until the deletion lane removes the path; the route's own answer for that password is a start that begins nothing.
  it('a saved password the app cannot sign in with starts nothing: the helper module\'s start door answered, on the machine it resolved', () => {
    const id = tab('password_nothing')
    const spawned = h.spawns.length
    spawnPty(win, id, { cols: 100, rows: 30, ssh: ssh(MACHINE.host, { detachable: false, password: 'pw' }) } as never)
    expect(h.spawns.length, 'node-pty and the old SSH path were not reached').toBe(spawned)
    expect(factsOf(id)).toMatchObject({ machine: MACHINE.did, route: 'remote-helper', designatedWorktree: null })
    close(id)
  })

  it('a NOT-YET shape on the old SSH path, on a registered machine (a saved password the app cannot sign in with, taken for one start)', () => {
    const id = tab('notyet')
    takeTheUsualPath('password')
    spawnPty(win, id, { cols: 100, rows: 30, ssh: ssh(MACHINE.host, { detachable: false, password: 'pw' }) } as never)
    expect(h.spawns.at(-1)?.file, 'the old SSH path\'s ssh').toBe('ssh')
    expect(factsOf(id)).toMatchObject({ machine: MACHINE.did, route: 'ssh', designatedWorktree: null })
    close(id)
  })

  it('a NOT-YET shape whose folder the old path refuses starts nothing: the helper module\'s start door answered, on the machine it resolved', () => {
    const id = tab('notyet_refused')
    takeTheUsualPath('password')
    const spawned = h.spawns.length
    spawnPty(win, id, { cols: 100, rows: 30, ssh: ssh(MACHINE.host, { detachable: false, remotePath: '~/a&b', password: 'pw' }) } as never)
    expect(h.spawns.length, 'node-pty and the old SSH path were not reached').toBe(spawned)
    // Its route is that door's ('remote-helper', as for any start that started nothing), never 'ssh': the one place that
    // says 'ssh' is the old path's own branch (pty-manager.ts), which this tab never entered.
    expect(factsOf(id)).toMatchObject({ machine: MACHINE.did, route: 'remote-helper', designatedWorktree: null })
    close(id)
  })

  it('a NOT-YET shape on the old SSH path whose config names no registered machine (a run with no remote machines): machine null', () => {
    remoteMachines(false)
    const id = tab('notyet_none')
    spawnPty(win, id, { cols: 100, rows: 30, ssh: ssh('box.lan', { detachable: false }) } as never)
    expect(h.spawns.at(-1)?.file).toBe('ssh')
    expect(factsOf(id)).toMatchObject({ machine: null, route: 'ssh', designatedWorktree: null })
    close(id)
  })
})

// ---------------------------------------------------------------------------
// The folders.
// ---------------------------------------------------------------------------

describe('launch facts: the folders', () => {
  it('configuredFolder is the config\'s folder; labelFolder the resume\'s; a made-up Windows user folder is kept verbatim as a label', () => {
    const id = tab('resume')
    spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, resume: { uuid: UUID, cwd: ELSEWHERE } } as never)
    expect(factsOf(id)).toMatchObject({ configuredFolder: resolveCwd(PROJECT), labelFolder: ELSEWHERE, resumeUuid: UUID })
    close(id)
    const rid = tab('resume_win')
    const winFolder = 'C:\\Users\\Zo\u00eb O\'Neil\\My Work'
    spawnPty(win, rid, { cols: 100, rows: 30, ssh: ssh(WINDOWS.host), resume: { uuid: UUID, cwd: winFolder } } as never)
    expect(factsOf(rid)).toMatchObject({ machine: WINDOWS.did, labelFolder: winFolder, resumeUuid: UUID, configuredFolder: resolveCwd(undefined) })
    close(rid)
  })

  // The folder the facts name as the config's (configuredFolder) and the machine, the route, the worktree and the
  // config's id never come from a transcript, a status line, a hook event or a terminal title. The label folder and the
  // resume's id are the launch's resume option, which can be a conversation target first read off a transcript (a
  // restored tab's saved target; a managed launch's carried one, below): labels only, nothing authorises on them.
  it('a folder fed through a transcript, a status line, a hook event or a terminal title reaches no field of an unmanaged launch', () => {
    // A transcript the binder holds for the tab: the Claude Code branch launches in its folder (exact resume) ...
    h.transcriptCwd = TRANSCRIPT
    const id = tab('fed')
    spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30 } as never)
    expect(h.spawns.at(-1)?.cwd, 'the launch ran in the transcript\'s folder').toBe(TRANSCRIPT)
    // ... and its facts are its options' only.
    expect(factsOf(id)).toMatchObject({ configuredFolder: resolveCwd(PROJECT), labelFolder: PROJECT, resumeUuid: undefined })
    const first = factsOf(id)
    // A hook's transcript path, a status line and a terminal title, each naming another folder.
    const fed = [path.join(h.root, 'hook-folder'), path.join(h.root, 'status-folder'), path.join(h.root, 'title-folder')]
    routeHookTranscriptPath(id, path.join(fed[0], 'x.jsonl'), { attribute: () => {}, bind: () => {} })
    dispatchSSHStatuslineUpdate(JSON.stringify({ sessionId: id, cwd: fed[1], workspace: { current_dir: fed[1] } }), id)
    ;(currentRun(id)!.ptyProcess as unknown as { emit: (d: string) => void }).emit(`\x1b]0;${fed[2]}\x07`)
    expect(factsOf(id)).toBe(first)
    // A Restart reads none of them either.
    killPty(id, { reason: 'restart' })
    spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30 } as never)
    const all = JSON.stringify(factsOf(id))
    for (const f of [TRANSCRIPT, ...fed]) expect(all.includes(JSON.stringify(f).slice(1, -1)), f).toBe(false)
    expect(factsOf(id)).toMatchObject({ configuredFolder: resolveCwd(PROJECT), labelFolder: PROJECT })
    close(id)
  })

  it('a managed (account) Restart carries the binder\'s conversation as its resume: that is the label and the resume\'s id, and nothing the canvas serves', async () => {
    const id = tab('managed_restart')
    const options = { cwd: PROJECT, cols: 100, rows: 30, profileId: 'acct-one', ...CONFIG }
    spawnPty(win, id, options as never)
    await started(id)
    const first = factsOf(id)!
    expect(first).toMatchObject({ labelFolder: PROJECT, resumeUuid: undefined })
    // The binder holds the live conversation (its transcript's folder), as at a Restart; a managed launch waits, then
    // re-enters with that target as its resume option.
    h.transcriptCwd = TRANSCRIPT
    killPty(id, { reason: 'restart' })
    spawnPty(win, id, options as never)
    const at = Date.now()
    while (factsOf(id) === first || !currentRun(id)) {
      if (Date.now() - at > 4000) throw new Error('the Restart never started')
      await new Promise((r) => setTimeout(r, 10))
    }
    const second = factsOf(id)!
    expect(second).toMatchObject({ labelFolder: TRANSCRIPT, resumeUuid: '11111111-2222-3333-4444-555555555555' })
    // The configured folder, the worktree and the served folders are the config's, as for any launch.
    expect(second.configuredFolder).toBe(resolveCwd(PROJECT))
    expect(second.designatedWorktree).toBe(worktreeOf(id))
    expect(localServedFolders(currentRun(id)!)).toEqual([resolveCwd(PROJECT), worktreeOf(id)])
    expect(h.registered.filter(([sid]) => sid === id).map(([, , dir]) => dir)).not.toContain(TRANSCRIPT)
    close(id)
  })

  it('a remote tab\'s configuredFolder is never in localServedFolders, and nothing is registered for it today', () => {
    for (const m of MACHINES) {
      const id = tab('remote_served')
      spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, ssh: ssh(m.host) } as never)
      const run = currentRun(id)!
      expect(run.launch?.configuredFolder).toBe(resolveCwd(PROJECT))
      expect(localServedFolders(run)).toEqual([])
      expect(h.registered.filter(([sid]) => sid === id)).toEqual([])
      expect(canvasRootsForSession(id).project).toBeNull()
      close(id)
    }
  })
})

// ---------------------------------------------------------------------------
// One per run, read-only.
// ---------------------------------------------------------------------------

describe('launch facts: read-only, one per run', () => {
  it('are frozen, carry no account (every key named), and a second set is refused', async () => {
    const id = tab('frozen')
    spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, profileId: 'acct-one', ...CONFIG } as never)
    await started(id)
    const facts = factsOf(id)!
    expect(Object.isFrozen(facts)).toBe(true)
    expect(Object.keys(facts).sort()).toEqual(KEYS)
    expect(JSON.stringify(facts)).not.toContain('acct-one')
    expect(() => { (facts as { route: string }).route = 'ssh' }).toThrow(TypeError)
    // Said after the adoption: refused (no spawn under way).
    directory.sayLaunch(id, { route: 'ssh', machine: 'elsewhere' })
    expect(factsOf(id)).toBe(facts)
    expect(facts.route).toBe('local')
    close(id)
  })

  it('a spawn under way: the first say of each fact wins', () => {
    const id = tab('say')
    directory.beginLaunch(id, { machine: undefined, configuredFolder: 'F', labelFolder: 'L', resumeUuid: undefined, configId: undefined, configLabel: undefined })
    directory.sayLaunch(id, { route: 'remote-helper' })
    directory.sayLaunch(id, { route: 'ssh', machine: 'm1' })
    directory.sayLaunch(id, { machine: 'm2' })
    const run = adoptRun(id, { ptyProcess: fakePty('x') as never, window: win, agent: null, appStartedCli: false })
    expect(run.launch).toEqual({ machine: 'm1', route: 'remote-helper', configuredFolder: 'F', designatedWorktree: null, labelFolder: 'L', resumeUuid: undefined, configId: undefined, configLabel: undefined })
    dropRun(id, 'ended')
  })

  const remoteOwn = { machine: undefined, configuredFolder: 'F', labelFolder: 'L', resumeUuid: undefined, configId: undefined, configLabel: undefined }
  const adopted = (id: string): LaunchFacts => {
    const run = adoptRun(id, { ptyProcess: fakePty('x') as never, window: win, agent: null, appStartedCli: false })
    dropRun(id, 'ended')
    return run.launch!
  }

  it('a say of machine "local" for a launch that is not on this computer is refused, whoever says it: nothing says it for a remote tab', () => {
    const id = tab('say_local')
    directory.beginLaunch(id, remoteOwn)
    directory.sayLaunch(id, { machine: 'local' })
    directory.sayLaunch(id, { machine: '0123456789abcdef0123456789abcdef' })
    expect(adopted(id).machine, 'the refused say took no place: the next say is the machine').toBe('0123456789abcdef0123456789abcdef')
    directory.beginLaunch(id, remoteOwn)
    directory.sayLaunch(id, { machine: 'local' })
    expect(adopted(id).machine, 'and with no other say: no machine, never "local"').toBeNull()
    // A launch on this computer is 'local' by its own options, whatever is said.
    directory.beginLaunch(id, { ...remoteOwn, machine: 'local' })
    directory.sayLaunch(id, { machine: '0123456789abcdef0123456789abcdef' })
    expect(adopted(id).machine).toBe('local')
  })

  it('a route nobody said is this computer\'s own, or the helper\'s on another machine: only the old SSH branch says "ssh"', () => {
    const id = tab('say_none')
    directory.beginLaunch(id, { ...remoteOwn, machine: 'local' })
    expect(adopted(id).route).toBe('local')
    directory.beginLaunch(id, remoteOwn)
    directory.sayLaunch(id, { machine: '0123456789abcdef0123456789abcdef' })
    expect(adopted(id).route).toBe('remote-helper')
    directory.beginLaunch(id, remoteOwn)
    directory.sayLaunch(id, { route: 'ssh' })
    expect(adopted(id).route).toBe('ssh')
  })

  it('a failed start leaves none', () => {
    const id = tab('failed')
    // A Claude Code tab naming an account not set up here: refused before its spawn.
    expect(() => spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, profileId: 'acct-gone' } as never)).toThrow()
    expect(currentRun(id)).toBeNull()
    // Nothing of it is left under way: a run adopted next by the directory's door has none.
    const run = adoptRun(id, { ptyProcess: fakePty('x') as never, window: win, agent: null, appStartedCli: false })
    expect(run.launch).toBeNull()
    dropRun(id, 'ended')
    close(id)
  })

  it('a Restart gets its own', () => {
    const id = tab('restart')
    spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, ...CONFIG } as never)
    const first = factsOf(id)!
    killPty(id, { reason: 'restart' })
    spawnPty(win, id, { cwd: ELSEWHERE, cols: 100, rows: 30, configId: 'cfg-2' } as never)
    const second = factsOf(id)!
    expect(second).not.toBe(first)
    expect(second).toMatchObject({ configuredFolder: resolveCwd(ELSEWHERE), labelFolder: ELSEWHERE, configId: 'cfg-2', configLabel: undefined })
    expect(first).toMatchObject({ configuredFolder: resolveCwd(PROJECT), configId: 'cfg-1' })
    close(id)
  })

  it.each([['a path', '../x'], ['a space', 'a b'], ['65 characters', 'x'.repeat(65)], ['empty', ''], ['not a string', 7]])('a bad configId (%s) becomes undefined', (_n, configId) => {
    const id = tab('badcfg')
    spawnPty(win, id, { cwd: PROJECT, cols: 100, rows: 30, configId, shellOnly: true } as never)
    expect(factsOf(id)).toMatchObject({ route: 'local', configuredFolder: resolveCwd(PROJECT) })
    expect(factsOf(id)!.configId).toBeUndefined()
    close(id)
  })
})

// ---------------------------------------------------------------------------
// The equality pin: localServedFolders is what the two registration sites register today.
// ---------------------------------------------------------------------------

describe('localServedFolders equals what the registration sites hand the canvas store today', () => {
  const handed = (id: string): string[] => h.registered.filter(([sid]) => sid === id).map(([, , dir]) => dir)

  for (const [kind, extra] of [
    ['Claude Code', {}],
    ['the second provider', { provider: SECOND, [named('{w}Options')]: { permissionsPreset: 'read-only' }, [named('{w}Launch')]: undefined }],
    ['a plain terminal', { shellOnly: true, plainTerminal: true }],
    ['a sign-in tab', { shellOnly: true, localAccountSignIn: true, profileId: 'acct-one' }],
  ] as Array<[string, Record<string, unknown>]>) {
    for (const folder of ['project', 'home'] as const) {
      it(`${kind}, a ${folder} folder`, async () => {
        const id = tab('pin')
        const cwd = folder === 'project' ? PROJECT : os.homedir()
        const opts = { cwd, cols: 100, rows: 30, ...extra }
        if (named('{w}Launch') in extra) opts[named('{w}Launch')] = secondAccount()
        spawnPty(win, id, opts as never)
        await started(id)
        const run = currentRun(id)!
        const served = localServedFolders(run)
        // The sites hand the store the configured folder unless it is home or above (their own first floor),
        // and the designated worktree; the function names the folders, and that floor stays the reader's.
        expect(handed(id)).toEqual(served.filter((d) => !(d === run.launch!.configuredFolder && isHomeOrAncestor(d))))
        if (run.agent === null) expect(served).toEqual([])
        else expect(served).toEqual(run.launch!.designatedWorktree ? [resolveCwd(cwd), run.launch!.designatedWorktree] : [resolveCwd(cwd)])
        close(id)
      })
    }
  }
})
