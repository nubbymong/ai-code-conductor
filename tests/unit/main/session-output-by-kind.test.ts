/**
 * beta.34 S2.2 and S2.3 (planning #307 phase 3): what each tab kind's output
 * gives the window and main's readers, written down on the S1 base before
 * S2.3 changes a line of the output sites (plan S2.3, risk 8).
 *
 * One chunk stream, with an escape sequence cut across two reads (and, for an
 * SSH tab, a status sentinel cut across two reads), is fed through each tab
 * kind's own output site: once while its process is the session's, and once
 * after a respawn of the same id replaced it. For each, the exact sends on the
 * session's output channel (payload and count), the integrity count, the
 * Watchdog's feed and the run screen's feed are asserted. A replaced process's
 * late output reaches none of them; the new process's reaches each once.
 *
 * Kinds: this computer through node-pty (terminal, Claude Code, the second
 * provider), the same three through the session helper on this computer (a
 * fake manager), and legacy SSH (Claude Code, terminal). Their output sites
 * are pty-manager.ts's two (the local one and the usual SSH path's) and the
 * second provider's local launch. A tab through the helper on another machine
 * sends from remote-helper/index.ts, whose check is its own (the tab's `over`
 * flag), not the session's process; it is covered by
 * tests/unit/remote-helper/pty-manager-route*.test.ts.
 *
 * The real pty-manager, launch bindings, providers and output pipeline;
 * node-pty, electron and the app's neighbours faked; nothing is started.
 * This file names no provider by its word (the WP1 gate): the second provider
 * is the one PROVIDER_IDS lists after the default.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface StandIn { feed(d: string): void; exit(code?: number): void; handle: Record<string, unknown> }
const h = vi.hoisted(() => {
  const state = {
    root: '',
    runs: [] as StandIn[],
    sent: [] as Array<[string, unknown]>,
    settings: {} as Record<string, unknown>,
    osPlatform: null as string | null,
    otherChildren: [] as string[],
    /** Each run screen feed, by the provider whose package was fed: [provider, session id, data]. */
    screens: [] as Array<[string, string, string]>,
    /** Each status the usual SSH path took out of the stream: [session id, payload]. */
    statuses: [] as Array<[string | undefined, string]>,
    nextPid: 6_000_001,
    make: (file: string): StandIn => {
      const dataCbs: Array<(d: string) => void> = []
      const exitCbs: Array<(e: { exitCode: number }) => void> = []
      const rec: StandIn = {
        feed: (d) => { for (const cb of [...dataCbs]) cb(d) },
        exit: (code = 0) => { for (const cb of [...exitCbs]) cb({ exitCode: code }) },
        handle: {},
      }
      rec.handle = {
        pid: state.nextPid++, cols: 80, rows: 24, process: file,
        onData: (cb: (d: string) => void) => { dataCbs.push(cb); return { dispose() {} } },
        onExit: (cb: (e: { exitCode: number }) => void) => { exitCbs.push(cb); return { dispose() {} } },
        write() {}, resize() {}, pause() {}, resume() {}, clear() {}, on() {}, kill() {},
        _agent: { inSocket: { on() {} } },
      }
      state.runs.push(rec)
      return rec
    },
  }
  return state
})

vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  return { ...real, default: { ...real, platform: () => (h.osPlatform ?? real.platform()) }, platform: () => (h.osPlatform ?? real.platform()) }
})
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [], fromWebContents: () => null }),
  nativeTheme: { shouldUseDarkColors: false, on() {} },
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {}, isPackaged: false },
  ipcMain: { handle: () => {}, on: () => {}, removeHandler() {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openExternal: async () => {} },
  clipboard: { read: async () => [], readText: async () => '' },
  nativeImage: { createFromBuffer: () => ({}) },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  screen: { getAllDisplays: () => [] },
}))
vi.mock('node-pty', () => ({ spawn: (file: string) => h.make(file).handle }))
// No program is started: an ssh exec is answered; anything else is recorded and refused.
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const refuse = (file: unknown): never => { h.otherChildren.push(String(file)); throw new Error('no program is started in this test') }
  return {
    ...real,
    execFile: ((_file: string, _args: string[], _opts: unknown, cb?: (err: Error | null, stdout: string) => void) => {
      queueMicrotask(() => cb?.(null, ''))
      return { on() {}, kill() {}, unref() {} }
    }) as unknown as typeof real.execFile,
    spawn: refuse as unknown as typeof real.spawn,
    spawnSync: refuse as unknown as typeof real.spawnSync,
    execFileSync: refuse as unknown as typeof real.execFileSync,
    execSync: refuse as unknown as typeof real.execSync,
    exec: refuse as unknown as typeof real.exec,
    fork: refuse as unknown as typeof real.fork,
  }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  ensureClaudeCliVersion: () => {},
  probeClaudeCliVersion: async () => null,
}))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => ({ status: () => ({ enabled: true, listening: true, port: 51234 }), registerSession: () => '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60', unregisterSession: () => {} }),
  isExactBindSourceActive: () => true,
}))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', async () => {
  const nodeFs = await import('node:fs')
  const nodePath = await import('node:path')
  const file = (name: string): string => nodePath.join(h.root, 'home', '.claude', name)
  const write = (p: string): string => { nodeFs.mkdirSync(nodePath.dirname(p), { recursive: true }); nodeFs.writeFileSync(p, '{}'); return p }
  const remove = (p: string): void => { try { nodeFs.unlinkSync(p) } catch { /* not there */ } }
  return {
    writeLocalSessionSettings: (sid: string) => { write(file(`ccc-status-${sid}.url`)); return write(file(`settings-${sid}.json`)) },
    writeLocalSessionMcpConfig: (sid: string) => write(file(`mcp-${sid}.json`)),
    removeLocalSessionSettings: (sid: string) => remove(file(`settings-${sid}.json`)),
    removeLocalSessionMcpConfig: (sid: string) => remove(file(`mcp-${sid}.json`)),
    removeLocalSessionStatusUrl: (sid: string) => remove(file(`ccc-status-${sid}.url`)),
  }
})
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {},
  startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/watchdog/watchdog-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/watchdog/watchdog-manager')>()),
  getWatchdogManager: () => ({ startWatchdog: () => {}, stopWatchdog: () => {}, feedData: () => {}, noteRedrawTrigger: () => {}, noteResize: () => {} }),
}))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? h.settings : {}),
  readConfigChecked: (name: string) => ({ value: name === 'settings' ? h.settings : {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  isValidProfileId: () => false,
  getPrimaryProfileId: () => null,
  assertAccountActive: () => {},
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
  checkProfileCredentialFolders: () => Promise.resolve(),
  withProfileHome: (env: Record<string, string>) => ({ ...env }),
}))
vi.mock('../../../src/main/profile-consumers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/profile-consumers')>()),
  acquireProfileConsumer: () => () => {},
  pendingProfileRefresh: () => null,
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/statusline-watcher', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/statusline-watcher')>()),
  dispatchSSHStatuslineUpdate: (json: string, fromSessionId?: string) => { h.statuses.push([fromSessionId, json]) },
}))

const pm = await import('../../../src/main/pty-manager')
const { spawnPty, killAllPty, isSessionWritable } = pm
const { setSessionHelper } = await import('../../../src/main/session-helper/manager')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
const { recordOutputReaders, entriesOf } = await import('../../helpers/session-output-readers')

/** The second provider's id, and a name pty-manager.ts spells with its word. */
const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const named = (shape: string): string => shape.replace('{w}', SECOND)

/** The real packages, each session's launch stood in, each with a run screen that records what it is fed. */
function registerStandIns(): void {
  composeProviders()
  const real = PROVIDER_IDS.map((id) => tryGetProviderPackage(id)!)
  _resetProviderRegistryForTest()
  for (const pkg of real) {
    const runScreen = { open() {}, feed: (sid: string, d: string) => { h.screens.push([pkg.id, sid, d]) }, resize() {}, close() {} }
    const own: Record<string, unknown> = pkg.id === DEFAULT_PROVIDER_ID
      ? { runScreen, resolveBinary: () => ({ cmd: 'claude', args: [] }), buildSpawnCommand: () => ({ cmd: 'stand-in-shell', args: [], env: {} }), ingestSessionTelemetry: () => ({ stop() {} }) }
      : {
        runScreen,
        resolveBinary: () => ({ cmd: 'stand-in-agent', args: [] }),
        prepareSessionHooks: (sid: string) => ({ hookFile: path.join(h.root, 'hooks', sid, 'hook.json'), dispose() {} }),
        buildSpawnCommand: (o: Record<string, unknown>) => ({ cmd: 'stand-in-agent', args: [], env: { ...((o.realmLaunch as { env?: Record<string, string> } | undefined)?.env ?? {}) }, hooksInstalled: false }),
        ingestSessionTelemetry: () => ({ stop() {}, noteExactRollout: () => null }),
      }
    const session = Object.assign(Object.create(Object.getPrototypeOf(pkg.session) as object), pkg.session, own)
    registerProviderPackage({ ...pkg, session, capabilities: { ...pkg.capabilities, 'session.launch': { state: 'supported' } } } as never)
  }
}

const win = { webContents: { send: (ch: string, d: unknown) => { h.sent.push([ch, d]) } }, isDestroyed: () => false } as never
const lease = () => ({ id: 1, accountId: 'acct-output', providerId: SECOND, kind: 'session', ownerId: 'output', released: false, release() {} })
const SSH = { username: 'dev', host: 'box.example.com', port: 2222, remotePath: '~' }

interface Kind {
  name: string
  family: 'node-pty' | 'helper-here' | 'ssh'
  options(): Record<string, unknown>
  /** The provider whose run screen its output feeds; none for a terminal. */
  screen: string | null
}
function localKinds(family: 'node-pty' | 'helper-here', project: () => string): Kind[] {
  return [
    { name: `${family} terminal`, family, screen: null, options: () => ({ cwd: project(), shellOnly: true, plainTerminal: true }) },
    { name: `${family} Claude Code`, family, screen: DEFAULT_PROVIDER_ID, options: () => ({ cwd: project(), provider: DEFAULT_PROVIDER_ID }) },
    {
      name: `${family} second provider`, family, screen: SECOND,
      options: () => ({ cwd: project(), provider: SECOND, [named('{w}Launch')]: { lease: lease(), executable: path.join(h.root, 'bin', 'agent'), env: { PATH: '/usr/bin' }, sessionsDir: path.join(h.root, 'realm', 'sessions') } }),
    },
  ]
}
const SSH_KINDS: Kind[] = [
  { name: 'ssh Claude Code', family: 'ssh', screen: DEFAULT_PROVIDER_ID, options: () => ({ ssh: SSH }) },
  { name: 'ssh terminal', family: 'ssh', screen: null, options: () => ({ ssh: SSH, shellOnly: true }) },
]

/** The session helper on this computer, faked: every spawn routed to it, each a stand-in process. */
const fakeManager = new Proxy({
  routesPlain: () => true, routesAgents: () => true, holdsFor: () => false, endingFor: () => false,
  spawn: (_ctx: unknown, file: string) => h.make(file).handle,
  spawnAgent: (_ctx: unknown, file: string) => h.make(file).handle,
  kept: new Map<string, unknown>(),
} as Record<string, unknown>, {
  get: (t, k) => (typeof k !== 'string' || k === 'then' ? undefined : k in t ? t[k] : () => undefined),
})

// ---------------------------------------------------------------------------
// The stream and what each kind gives for it.
// ---------------------------------------------------------------------------

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
/** One recorded stream: an SGR escape cut across two reads, then a line. */
const STREAM = [`hello ${ESC}[3`, `1mred${ESC}[0m `, 'world\r\n']
/** A status sentinel as the remote status line writes it, cut inside its opening. */
const statusFor = (id: string): string => `${ESC}]9999;CMSTATUS=${JSON.stringify({ sessionId: id, model: 'm' })}${BEL}`
const CUT = 6
const streamOf = (kind: Kind, id: string): string[] => (kind.family === 'ssh' ? [...STREAM, `x${statusFor(id).slice(0, CUT)}`, `${statusFor(id).slice(CUT)}y`] : STREAM)
/** What the tab is sent for it: every chunk as it came; on SSH the sentinel's bytes taken out (its cut opening held for the next read). */
const shownOf = (kind: Kind): string[] => (kind.family === 'ssh' ? [...STREAM, 'x', 'y'] : STREAM)

let seq = 0
const sidFor = (kind: Kind): string => `out${kind.name.replace(/[^a-z]/gi, '').slice(0, 12)}${String(++seq).padStart(8, '0')}`.slice(0, 24)
const lastRun = (): StandIn => h.runs[h.runs.length - 1]
const started = (id: string): Promise<void> => vi.waitFor(() => { if (!isSessionWritable(id)) throw new Error(`${id} has not started`) }, { interval: 1, timeout: 3000 })

let readers: ReturnType<typeof recordOutputReaders> | null = null
const sends = (id: string): unknown[] => h.sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => d)
const screensOf = (id: string): Array<[string, string]> => h.screens.filter(([, sid]) => sid === id).map(([p, , d]) => [p, d])
function clearRecords(): void {
  h.sent.length = 0
  h.screens.length = 0
  h.statuses.length = 0
  readers!.counted.length = 0
  readers!.fed.length = 0
}

/** Start a session of this kind (or respawn the id): its process is the newest stand-in. */
async function start(kind: Kind, id: string): Promise<StandIn> {
  spawnPty(win, id, kind.options() as never)
  await started(id)
  const run = lastRun()
  clearRecords()
  return run
}

/** The exact sends, counts and feeds for one pass of the stream. */
function expectGiven(kind: Kind, id: string, label: string): void {
  const shown = shownOf(kind)
  expect(sends(id), `${label}: the sends on the output channel`).toEqual(shown)
  expect(entriesOf(readers!.counted, id), `${label}: the integrity count`).toEqual(shown.map((s) => s.length))
  expect(entriesOf(readers!.fed, id), `${label}: the Watchdog's feed`).toEqual(shown)
  expect(screensOf(id), `${label}: the run screen's feed`).toEqual(kind.screen ? shown.map((s) => [kind.screen, s]) : [])
  if (kind.family === 'ssh') expect(h.statuses, `${label}: the cut status reached the status line once`).toEqual([[id, JSON.stringify({ sessionId: id, model: 'm' })]])
}
function expectNothing(id: string, label: string): void {
  expect(sends(id), `${label}: nothing sent`).toEqual([])
  expect(entriesOf(readers!.counted, id), `${label}: nothing counted`).toEqual([])
  expect(entriesOf(readers!.fed, id), `${label}: nothing fed to the Watchdog`).toEqual([])
  expect(screensOf(id), `${label}: nothing fed to a run screen`).toEqual([])
  expect(h.statuses, `${label}: no status taken`).toEqual([])
}

function cases(kinds: Kind[]): void {
  for (const kind of kinds) {
    it(`${kind.name}: its own process's output, exactly; then a replaced process's late output reaches nothing, and the new one's is exact again`, async () => {
      vi.useFakeTimers()
      if (kind.family === 'ssh') h.osPlatform = 'linux'
      const id = sidFor(kind)
      const first = await start(kind, id)
      for (const chunk of streamOf(kind, id)) first.feed(chunk)
      expectGiven(kind, id, `${kind.name}, live`)

      // A respawn of the same id (the renderer's Restart, a Switch account): the first process is replaced.
      const second = await start(kind, id)
      expect(second).not.toBe(first)
      for (const chunk of streamOf(kind, id)) first.feed(chunk)
      expectNothing(id, `${kind.name}, the replaced process`)
      for (const chunk of streamOf(kind, id)) second.feed(chunk)
      expectGiven(kind, id, `${kind.name}, the process that replaced it`)
    })
  }
}

let project = ''
beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'session-output-by-kind-')))
  project = path.join(h.root, 'project')
  for (const d of [project, path.join(h.root, 'bin')]) fs.mkdirSync(d, { recursive: true })
  registerStandIns()
})
afterAll(() => {
  setSessionHelper(null)
  _resetProviderRegistryForTest()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(h.root).startsWith('session-output-by-kind-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) {
    fs.rmSync(h.root, { recursive: true, force: true })
  }
})
beforeEach(() => { readers = recordOutputReaders() })
afterEach(() => {
  killAllPty()
  for (const r of h.runs) r.exit(0)
  h.runs.length = 0
  vi.clearAllTimers()
  vi.useRealTimers()
  h.osPlatform = null
  readers?.restore()
  readers = null
  expect(h.otherChildren).toEqual([])
})

describe('each tab kind\'s output: this computer, through node-pty', () => {
  cases(localKinds('node-pty', () => project))
})

describe('each tab kind\'s output: this computer, through the session helper (a fake manager)', () => {
  beforeAll(() => { setSessionHelper(fakeManager as never) })
  afterAll(() => { setSessionHelper(null) })
  cases(localKinds('helper-here', () => project))
})

describe('each tab kind\'s output: legacy SSH', () => {
  cases(SSH_KINDS)
})
