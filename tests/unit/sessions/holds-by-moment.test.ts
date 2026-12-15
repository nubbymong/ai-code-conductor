/**
 * S2.9 (beta.38): what a tab holds, by moment, as today's code keeps it.
 * Written by hand from the code at the lane's base and green there before any
 * source line of the step: the step changes WHO says a thing is let go of
 * (the feature's own module registers it, the release table lets go of it at
 * the row's own place) and no answer here may change with it.
 *
 * The eleven things, one reader each, the store's own (the teardown ledger's
 * NEIGHBOURS readers, and a reader for the browser views): the Watchdog (W),
 * the integrity monitor's record (I), its count (C) and its ended mark (E),
 * the tool server's record (M), the status file on disk (S), the background
 * context (B: any of its four stores), the second provider's idle marks (A:
 * any of its three stores), the paste queue (P), the second provider's run
 * screen (R), the remembered name (N), the effort level (F), the browser view
 * (V). A point's answer is the letters stored there, in that order.
 *
 * Each moment is driven through the real PTY manager (spawnPty, killPty, the
 * pty:kill handler, the sweeps), the real neighbours and the stand-ins the
 * ledger uses (a node-pty stand-in, the fake session-helper manager, the
 * remote launch over a fake ssh held by a fake holder). A thing is used
 * through its own door (a paste, a hook event, a turn's end, a status file
 * written as the CLI writes it, a rename, a view opened, output), as the
 * ledger seeds them; the Watchdog and the run screen are the launch's own.
 * A close is the renderer's: the pty:kill handler, and the browser pane's own
 * close of its view as it unmounts (WebviewPane.tsx).
 *
 * TABLE is written for a tab that can hold everything; each kind holds only
 * what it can (KINDS: `can`, each letter it never holds with why), and `L` is
 * what its launch makes. A cell a kind answers differently is in its own
 * OVERRIDES row, with why. A moment a kind cannot reach is a NOT_DRIVEN row.
 *
 * This file names no provider by its word (the WP1 gate): the second provider
 * is the one PROVIDER_IDS lists after the default.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface StandIn { file: string; args: string[]; writes: string[]; kills: number; failWith: string | null; feed(d: string): void; exit(code?: number): void; handle: Record<string, unknown> }
const h = vi.hoisted(() => {
  const state = {
    root: '',
    runs: [] as StandIn[],
    sent: [] as Array<[string, unknown]>,
    settings: {} as Record<string, unknown>,
    osPlatform: null as string | null,
    marks: new Map<string, boolean>(),
    mcpPort: 0,
    failSpawn: false,
    failAfterStart: new Set<string>(),
    gateway: null as unknown,
    nextPid: 7_000_001,
    byPid: new Map<number, StandIn>(),
    make: (file: string, args: string[]): StandIn => {
      if (state.failSpawn) throw new Error('the stand-in terminal could not be started')
      const dataCbs: Array<(d: string) => void> = []
      const exitCbs: Array<(e: { exitCode: number }) => void> = []
      const rec: StandIn = {
        file, args: [...(args ?? [])], writes: [], kills: 0, failWith: null,
        feed: (d) => { for (const cb of [...dataCbs]) cb(d) },
        exit: (code = 0) => { for (const cb of [...exitCbs]) cb({ exitCode: code }) },
        handle: {},
      }
      const pid = state.nextPid++
      state.byPid.set(pid, rec)
      const broken = (): void => { if (rec.failWith) throw Object.assign(new Error('broken pipe'), { code: rec.failWith }) }
      rec.handle = {
        pid, cols: 80, rows: 24, process: file,
        onData: (cb: (d: string) => void) => { dataCbs.push(cb); return { dispose() {} } },
        onExit: (cb: (e: { exitCode: number }) => void) => { exitCbs.push(cb); return { dispose() {} } },
        write: (d: string) => { broken(); rec.writes.push(String(d)) },
        resize() { broken() }, pause() {}, resume() {}, clear() {}, on() {},
        kill: () => { rec.kills++ },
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
vi.mock('../../../src/main/process-alive', () => ({ processGone: (pid: unknown) => { const rec = typeof pid === 'number' ? h.byPid.get(pid) : undefined; return rec ? rec.kills > 0 : false } }))
const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => {
  const wc = (): Record<string, unknown> => ({ on() {}, setWindowOpenHandler() {}, loadURL: () => Promise.resolve(), close() {}, navigationHistory: { canGoBack: () => false, canGoForward: () => false }, isDestroyed: () => false })
  class WebContentsView { webContents = wc(); setBounds(): void {} setVisible(): void {} }
  const partition = { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDevicePermissionHandler() {}, on() {} }
  return {
    BrowserWindow: Object.assign(class {}, { getAllWindows: () => [], fromWebContents: () => null }),
    WebContentsView,
    session: { fromPartition: () => partition },
    net: { request: () => ({ on() {}, end() {}, abort() {} }) },
    nativeTheme: { shouldUseDarkColors: false, on() {} },
    app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {}, isPackaged: false },
    ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, removeHandler() {} },
    protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
    safeStorage: { isEncryptionAvailable: () => false },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openExternal: async () => {} },
    clipboard: { read: async () => [], readText: async () => '' },
    nativeImage: { createFromBuffer: () => ({}) },
    Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
    screen: { getAllDisplays: () => [] },
  }
})
vi.mock('node-pty', () => ({ spawn: (file: string, args: string[]) => h.make(file, args).handle }))
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const refuse = (): never => { throw new Error('no program is started in this test') }
  return {
    ...real,
    execFile: ((_f: string, _a: string[], _o: unknown, cb?: (err: Error | null, stdout: string) => void) => { queueMicrotask(() => cb?.(null, '')); return { on() {}, kill() {}, unref() {} } }) as unknown as typeof real.execFile,
    spawn: refuse as unknown as typeof real.spawn, spawnSync: refuse as unknown as typeof real.spawnSync, execFileSync: refuse as unknown as typeof real.execFileSync,
    execSync: refuse as unknown as typeof real.execSync, exec: refuse as unknown as typeof real.exec, fork: refuse as unknown as typeof real.fork,
  }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
const ANY = new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => undefined) })
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => ANY }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => h.mcpPort }))
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()), ensureClaudeCliVersion: () => {}, probeClaudeCliVersion: async () => null }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null, canvasSkillFiles: () => [] }))
vi.mock('../../../src/main/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/hooks')>()
  const { HooksGateway } = await import('../../../src/main/hooks/hooks-gateway')
  const gw = new HooksGateway({ emit: () => {}, defaultPort: 0 })
  Object.assign(gw, { status: () => ({ enabled: true, listening: true, port: 51234 }) })
  h.gateway = gw
  return { ...real, getGateway: () => gw, isExactBindSourceActive: () => true }
})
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
    writeLocalSessionStatusUrl: (sid: string) => { write(file(`ccc-status-${sid}.url`)) },
    removeLocalSessionSettings: (sid: string) => remove(file(`settings-${sid}.json`)),
    removeLocalSessionMcpConfig: (sid: string) => remove(file(`mcp-${sid}.json`)),
    removeLocalSessionStatusUrl: (sid: string) => remove(file(`ccc-status-${sid}.url`)),
    getLocalSessionStatusUrlPath: (sid: string) => file(`ccc-status-${sid}.url`),
    getLocalSessionSettingsPath: (sid: string) => file(`settings-${sid}.json`),
    getLocalSessionMcpConfigPath: (sid: string) => file(`mcp-${sid}.json`),
    noteKeptLaunchStatusLine: () => {},
  }
})
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? h.settings : {}),
  readConfigChecked: (name: string) => ({ value: name === 'settings' ? h.settings : {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
const PROFILE = 'momentprofile01'
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const nodePath = await import('node:path')
  return {
    ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
    isValidProfileId: (id: unknown) => id === PROFILE,
    getProfileConfigDir: (id: string) => nodePath.join(h.root, 'profiles', id),
    getPrimaryProfileId: () => null,
    assertAccountActive: () => {},
    setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
    checkProfileCredentialFolders: () => Promise.resolve(),
    withProfileHome: (env: Record<string, string>) => ({ ...env }),
    sharedRoot: () => nodePath.join(h.root, 'home', '.claude'),
    readProfileAccountEmail: () => null,
    listProfiles: () => [],
  }
})
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => null) }) }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/session-registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-registry')>()
  return {
    ...real,
    markPtySessionAlive: (id: string) => { h.marks.set(id, true); return real.markPtySessionAlive(id) },
    markPtySessionGone: (id: string) => { h.marks.set(id, false); return real.markPtySessionGone(id) },
  }
})

const pm = await import('../../../src/main/pty-manager')
const { spawnPty, killAllPty, gracefulExitAllPty, writePty, isSessionWritable, endAgentRunsInFolder } = pm
const { serveKeptLaunchUnseen, unserveKeptLaunchUnseen, sessionRunForTest } = await import('../../../src/main/sessions/launch-bindings')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { setSessionHelper } = await import('../../../src/main/session-helper/manager')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
const { WatchdogManager, setWatchdogManagerForTest } = await import('../../../src/main/watchdog/watchdog-manager')
const { PtyIntegrityMonitor, setPtyIntegrityMonitor } = await import('../../../src/main/services/pty-integrity-monitor')
const { mcpSessionStoresForTest, recordHeldToolSession } = await import('../../../src/main/conductor-mcp-server')
const { inputStoresForTest, pasteEnvelope } = await import('../../../src/main/session-input')
const { backgroundStoresForTest, noteSessionStart, noteSubagentStart } = await import('../../../src/main/background-context')
const { rememberSessionName, getRememberedName } = await import('../../../src/main/logging/session-name-sidecar')
const { effortHeldForTest, _emitForTest: emitEffort } = await import('../../../src/main/effort-tracker')
const { routeAttentionEvent } = await import('../../../src/main/attention-source')
const { openWebview, closeWebview, webviewOpenForTest } = await import('../../../src/main/webview-manager')
const { setKeptTakeOver } = await import('../../../src/main/sessions/kept-launches')
const { setRemoteHelperDeps } = await import('../../../src/main/remote-helper')
const { remoteSessionId } = await import('../../../src/main/remote-helper/session')
const { FakeSsh, result } = await import('../remote-helper/fake-ssh')
const { FakeHolder } = await import('../main/session-helper-fake-holder')

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const named = (shape: string): string => shape.replace('{w}', SECOND).replace('{W}', SECOND.charAt(0).toUpperCase() + SECOND.slice(1))
const secondScreen = await import(/* @vite-ignore */ `../../../src/main/providers/${SECOND}/session-screen`) as Record<string, (id: string) => boolean>
const idle = await import(/* @vite-ignore */ `../../../src/main/${SECOND}-idle-attention`) as Record<string, Map<string, unknown>>

// ---------------------------------------------------------------------------
// The readers: one column each.
// ---------------------------------------------------------------------------

let watchdog: InstanceType<typeof WatchdogManager>
let integrity: InstanceType<typeof PtyIntegrityMonitor>
const statusFile = (id: string): string => path.join(h.root, 'status', `${id}.json`)
const COLUMNS: Array<[string, (id: string) => boolean]> = [
  ['W', (id) => watchdog.isActive(id)],
  ['I', (id) => integrity.storesForTest(id).sessions],
  ['C', (id) => integrity.storesForTest(id).counted],
  ['E', (id) => integrity.storesForTest(id).ended],
  ['M', (id) => mcpSessionStoresForTest(id).sessionRecords],
  ['S', (id) => fs.existsSync(statusFile(id))],
  ['B', (id) => Object.values(backgroundStoresForTest(id)).some(Boolean)],
  ['A', (id) => ['{w}IdleMarks', '{w}PendingApprovals', '{w}OpenCalls'].some((m) => idle[named(m)].has(id))],
  ['P', (id) => inputStoresForTest(id).pasteQueues],
  ['R', (id) => secondScreen[named('has{W}Screen')](id)],
  ['N', (id) => getRememberedName(id) !== null],
  ['F', (id) => effortHeldForTest(id)],
  ['V', (id) => webviewOpenForTest(id)],
]
const ORDER = COLUMNS.map(([c]) => c).join('')
const stored = (id: string): string => COLUMNS.filter(([, read]) => read(id)).map(([c]) => c).join('')
/** Letters in the columns' order, spaces dropped. */
const canon = (letters: string): string => [...ORDER].filter((c) => letters.includes(c)).join('')

// ---------------------------------------------------------------------------
// The table: each moment's points, written from today's code for a tab that can hold everything. `L`: the launch's.
// ---------------------------------------------------------------------------

type Moment = 'M1' | 'M2' | 'M3' | 'M4' | 'M5' | 'M6' | 'M7' | 'M8' | 'M9' | 'M10a' | 'M10b' | 'M11' | 'M12' | 'M13a' | 'M13b' | 'M14a' | 'M14b' | 'M15'
const TABLE: Record<Moment, Array<[point: string, holds: string, why: string]>> = {
  M1: [['started', 'L', 'the launch arms the Watchdog (the feature on) and opens the second provider\'s run screen; nothing else is made by a start']],
  M2: [['used', 'L I C M S B A P N F V', 'each thing\'s own door made its entry (output makes the integrity record and its count)']],
  // A Restart, the old process's exit before the next start.
  M3: [
    ['killed', 'I N F V', 'the kill\'s cleanup walk: the Watchdog stopped, the count restarted (the record stays), the tool record, the status file, the background context, the idle marks, the pastes and the run screen let go of; the name and the effort wait for the session\'s end; the view is the tab\'s'],
    ['exited', 'I V', 'the session\'s end, quiet (the Restart\'s mark restarts the record, ends nothing): the name and the effort go'],
    ['restarted', 'L I V', 'the next start: its launch\'s own again'],
  ],
  // A Restart whose old exit comes after the next start's adoption: a stale exit runs no session end.
  M4: [
    ['killed', 'I N F V', 'as M3'],
    ['restarted', 'L I N F V', 'the spawn\'s own kill walks the cleanup again (nothing left); the name and the effort live on: no session ended'],
    ['stale', 'L I N F V', 'a stale exit runs nothing of the session'],
  ],
  // A use between a Restart's kill and that process's exit (a paste, a hook event, the dying CLI's status file), then the exit.
  M5: [
    ['killed', 'I N F V', 'as M3'],
    ['refilled', 'I S B A P N F V', 'the late uses take again: nothing holds them back'],
    ['exited', 'I V', 'the session\'s end walks the cleanup again and lets go of the refill; the name and the effort go'],
  ],
  M6: [
    ['closed', 'I N F', 'the close\'s kill walks the cleanup; the browser pane closed its view as it unmounted'],
    ['exited', 'E', 'the session\'s end, not quiet (a close took the Restart\'s mark): the record ends, its ended mark set'],
  ],
  M7: [
    ['exited', 'E V', 'a natural exit is the session\'s end: the cleanup walked, the record ended, the name and the effort gone'],
    ['closed', 'E', 'the close with no process left ends the record again (its ended mark stays); the pane closed its view'],
  ],
  // A natural exit, the tab left open, a use after it, then the next start.
  M8: [
    ['exited', 'E V', 'as M7'],
    ['usedAfter', 'E S B A P N F V', 'a use with no run takes again (no output: no record)'],
    ['startedAgain', 'L E N F V', 'the next spawn\'s own kill walks the cleanup; the name and the effort taken after the end wait for a session end that has not come'],
  ],
  // Switch account: the respawn straight through, no renderer kill; the old exit is stale.
  M9: [
    ['switched', 'L I N F V', 'the spawn\'s own kill walks the cleanup; no session ended'],
    ['stale', 'L I N F V', 'a stale exit runs nothing of the session'],
  ],
  M10a: [['quit', 'E V', 'a quit\'s graceful exit: the process ends and that is the session\'s end']],
  M10b: [
    ['killed', 'I N F V', 'a quit\'s sweep (killAllPty) kills: the cleanup walk; a sweep never closes a tab'],
    ['exited', 'E V', 'the exit is the session\'s end'],
  ],
  // The help folder's rebuild ends every agent run in it (never a tab).
  M11: [
    ['killed', 'I N F V', 'as a kill'],
    ['exited', 'E V', 'as a natural exit'],
  ],
  M12: [
    ['ioEnded', 'I N F V', 'a write error ends the run as a kill (S2.6 H4)'],
    ['exited', 'E V', 'its exit is the session\'s end'],
  ],
  // A respawn that fails after its process started (the failed start's own cleanup walk), then the old process's exit.
  M13a: [
    ['failed', 'I N F V', 'the spawn\'s own kill, and the failure\'s cleanup walk, let go of the run\'s'],
    ['exited', 'E V', 'the old process\'s exit is the session\'s end (no run took the tab on)'],
  ],
  // A respawn that fails before its process started.
  M13b: [
    ['failed', 'I N F V', 'the spawn\'s own kill'],
    ['exited', 'E V', 'the old process\'s exit is the session\'s end'],
  ],
  // A session served while its tab is not shown: hook events heard with no run; then its take-over.
  M14a: [
    ['served', 'M', 'the served session holds its tool record and no run'],
    ['heard', 'M S B A P N F V', 'what the served session hears is taken with no run'],
    ['takenOver', 'L M N F V', 'the take-over\'s own kill walks the cleanup by id: what the served session took goes, and the kept session taken over is a run with its own tool record'],
  ],
  // The same, then its unserve instead.
  M14b: [
    ['served', 'M', 'as M14a'],
    ['heard', 'M S B A P N F V', 'as M14a'],
    ['unserved', 'S B A P N F V', 'the unserve lets go of its tool record and nothing else: no walk runs'],
  ],
  // A use after the tab's close.
  M15: [
    ['exited', 'E', 'as M6'],
    ['usedAfterClose', 'E S B A P N F V', 'a use after the close takes again; nothing lets go of it until a walk of the id'],
  ],
}

// ---------------------------------------------------------------------------
// The kinds (the ledger's).
// ---------------------------------------------------------------------------

interface Run { exit(): void | Promise<void>; feed(text: string): void; stand?: StandIn }
interface Kind {
  name: string
  /** Real timers (the remote helper's streams); fake otherwise. */
  real?: boolean
  /** What its launch makes, and every letter it can hold (each one it never holds, with why). */
  launch: string
  can: string
  never: Record<string, string>
  agent: boolean
  /** The node-pty stand-in is its process (a write error, a failed start can be injected). */
  standIn: boolean
  second?: boolean
  helperHere?: boolean
  /** Its start waits for the project gate (pty-manager.ts deferSpawnUntil). */
  onAccount?: boolean
  options(): Record<string, unknown>
  start(id: string): Promise<Run>
}
const WATCHED = { watchdog: { enabled: true } }
const lease = () => ({ id: 1, accountId: 'acct-moment', providerId: SECOND, kind: 'session', ownerId: 'moment', released: false, releases: 0, release() { this.releases++ } })
const lastRun = (): StandIn => h.runs[h.runs.length - 1]
const started = (id: string): Promise<void> => vi.waitFor(() => { if (!isSessionWritable(id)) throw new Error(`${id} has not started`) }, { interval: 1, timeout: 3000 })
const mainFrame = {}
const win = { webContents: { mainFrame, send: (ch: string, d: unknown) => { h.sent.push([ch, d]) } }, isDestroyed: () => false } as never
const paneWindow = { contentView: { addChildView() {}, removeChildView() {} }, webContents: { send() {} }, isDestroyed: () => false } as never
let killHandler: (...a: unknown[]) => unknown
let project = ''
const standInRun = (stand: StandIn): Run => ({ exit: () => stand.exit(0), feed: (t) => stand.feed(t), stand })

const NO_HOOKS = 'it runs no assistant: no hook event names it, and it starts no status line'
const NO_TOOLS = 'its launch binds no tool record: only an assistant\'s launch does'
const CLAUDE_ONLY = 'the idle marks and the run screen are the second provider\'s'
const NOT_ARMED_SSH = 'the old SSH path arms its Watchdog only once its flow latches the CLI running (the ledger\'s late latch rows)'
function localKinds(here: boolean): Kind[] {
  const fam = here ? 'through the helper here' : 'this computer'
  return [
    {
      name: `Claude Code, ${fam}`, launch: 'W', can: 'WICEMSBPNFV', never: { A: CLAUDE_ONLY, R: CLAUDE_ONLY }, agent: true, standIn: true, helperHere: here,
      options: () => ({ cwd: project, provider: DEFAULT_PROVIDER_ID }),
      async start(id) { h.settings = { loggingEnabled: false, ...WATCHED }; spawnPty(win, id, this.options() as never); return standInRun(lastRun()) },
    },
    {
      name: `second provider, ${fam}`, launch: 'WR', can: 'WICEMSBAPRNFV', never: {}, agent: true, standIn: true, second: true, helperHere: here,
      options: () => ({ cwd: project, provider: SECOND, [named('{w}Launch')]: { lease: lease(), executable: path.join(h.root, 'bin', 'agent'), env: { PATH: '/usr/bin' }, sessionsDir: path.join(h.root, 'realm', 'sessions') } }),
      async start(id) { h.settings = { loggingEnabled: false, ...WATCHED }; spawnPty(win, id, this.options() as never); return standInRun(lastRun()) },
    },
  ]
}
const TERMINAL_NEVER = { W: 'a terminal never grows a Watchdog', M: NO_TOOLS, S: NO_HOOKS, B: NO_HOOKS, A: NO_HOOKS, R: CLAUDE_ONLY, F: NO_HOOKS }
const terminalKinds = (): Kind[] => [
  {
    name: 'terminal', launch: '', can: 'ICEPNV', never: TERMINAL_NEVER, agent: false, standIn: true,
    options: () => ({ cwd: project, shellOnly: true, plainTerminal: true }),
    async start(id) { h.settings = { ...WATCHED }; spawnPty(win, id, this.options() as never); return standInRun(lastRun()) },
  },
  {
    name: 'sign-in tab', launch: '', can: 'ICEPNV', never: TERMINAL_NEVER, agent: false, standIn: true, onAccount: true,
    options: () => ({ cwd: project, shellOnly: true, localAccountSignIn: true, profileId: PROFILE }),
    async start(id) { h.settings = { ...WATCHED }; spawnPty(win, id, this.options() as never); await started(id); return standInRun(lastRun()) },
  },
]
const SSH = { username: 'dev', host: 'box.example.com', port: 2222, remotePath: '~' }
const sshKind = (): Kind => ({
  name: 'saved shape on the old SSH path', launch: '', can: 'ICEMSBPNFV', never: { W: NOT_ARMED_SSH, A: CLAUDE_ONLY, R: CLAUDE_ONLY }, agent: false, standIn: true,
  options: () => ({ ssh: SSH }),
  async start(id) { h.settings = { ...WATCHED }; h.osPlatform = 'linux'; spawnPty(win, id, this.options() as never); return standInRun(lastRun()) },
})

/** A tab through the session helper on another machine: the real remote launch over a fake ssh, held by a fake holder. */
const SHA = 'a'.repeat(64)
const MACHINE = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.example', port: 22, user: 'ops', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/ops', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  [SECOND]: { path: '/home/ops/.local/bin/agent', version: '0.157.1' },
}
let holder: InstanceType<typeof FakeHolder> | null = null
let store = ''
function plugInRemote(): void {
  const ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: process.platform, settings: () => ({}),
    machines: { findByTarget: () => MACHINE, installId: () => 'f'.repeat(32) } as never,
    runner: ssh, bundledSha256: () => SHA, systemPrefersDark: () => true, log: () => {},
    signals: { toolsServed: () => true, status: () => {}, event: () => {}, serve: () => false, ended: () => {} },
  })
  ssh.host = {
    answer: (c) => {
      if (c.script === 'hold') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder!.record(), endpoint: `/tmp/aicc-1000/${holder!.sid}-0123456789abcdef.sock` })}\n` }
      if (c.script === 'reads' || c.script === 'files') return { stdout: result(c.values[0], {}) }
      return { code: 1 }
    },
    bridge: () => holder!.connect(),
  }
}
async function until(ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const remoteKind = (): Kind => ({
  name: 'Claude Code through the helper on another machine', real: true, launch: '', can: 'ICEMSBPNFV',
  never: { W: 'the remote helper arms a tab\'s Watchdog from its first attach with the feature on, which this harness\'s settings leave off (the helpers ledger\'s late latch rows read it)', A: CLAUDE_ONLY, R: CLAUDE_ONLY },
  agent: false, standIn: false,
  options: () => ({ ssh: { host: 'linux-box.example', port: 22, username: 'ops', remotePath: '~', detachable: false }, cols: 100, rows: 30 }),
  async start(id) {
    h.settings = {}
    holder = new FakeHolder(remoteSessionId(id), id, store)
    const held = holder
    let open!: () => void
    held.endGate = new Promise<void>((r) => { open = r })
    spawnPty(win, id, this.options() as never)
    await until(() => held.attached !== null && held.launch !== null)
    // The tab's process: its exit is counted on the process itself.
    const proc = sessionRunForTest(id) as { onExit(cb: () => void): void } | undefined
    expect(proc, 'the tab\'s process is registered').toBeDefined()
    let exits = 0
    proc!.onExit(() => { exits++ })
    return {
      exit: async () => { open(); if (held.endsAsked === 0) held.exitChild(0); await until(() => exits > 0) },
      feed: (t) => held.output(t),
    }
  },
})

/** The moments a kind cannot reach, each with why (the matrix the guard prints). */
const NOT_DRIVEN: Array<{ kind: (k: Kind) => boolean; moment: Moment; why: string }> = [
  { kind: (k) => !k.agent, moment: 'M11', why: 'the help folder\'s rebuild ends the agent runs on this computer only: this tab is untouched (M11untouched)' },
  { kind: (k) => !k.standIn, moment: 'M12', why: 'a terminal through the helper on another machine never throws on a write: the helpers ledger injects it on the registered terminal' },
  { kind: (k) => !k.second, moment: 'M13a', why: 'a failure after the process started is injected through the second provider\'s launch (its telemetry watcher starts after its process; Claude Code\'s launch starts none there)' },
  { kind: (k) => !k.standIn, moment: 'M13b', why: 'the node-pty stand-in is what fails to start' },
  { kind: (k) => !!k.onAccount, moment: 'M13b', why: 'a start on an account waits for the project gate, so its failed spawn fails there with no process and throws nothing to the caller (the ledger\'s P6 drives it)' },
  { kind: (k) => !k.second || !!k.helperHere, moment: 'M14a', why: 'a session served while its tab is not shown is the second provider\'s kept launch, taken over here' },
  { kind: (k) => !k.second || !!k.helperHere, moment: 'M14b', why: 'as M14a' },
]
const notDriven = (kind: Kind, moment: Moment): string | undefined => NOT_DRIVEN.find((x) => x.moment === moment && x.kind(kind))?.why

/** Cells a kind answers differently from TABLE, each with why: `${moment} ${point}`. */
const OVERRIDES: Record<string, Record<string, [string, string]>> = {}

// ---------------------------------------------------------------------------
// The driver.
// ---------------------------------------------------------------------------

/** Each thing the kind can hold, taken through its own door (`only`: these letters alone). */
function use(id: string, kind: Kind, run: Run | null, only = 'ICMSBAPNFV'): void {
  const can = (c: string): boolean => only.includes(c) && kind.can.includes(c)
  if (run && can('I')) run.feed('ok\r\n')
  if (can('M')) recordHeldToolSession(id, DEFAULT_PROVIDER_ID as never)
  if (can('S')) { fs.mkdirSync(path.dirname(statusFile(id)), { recursive: true }); fs.writeFileSync(statusFile(id), '{}') }
  // The effort first: a turn's level is the main window's only while no sub-agent runs (isBackgroundContext).
  if (can('F')) emitEffort({ event: 'UserPromptSubmit', sessionId: id, payload: { effort: { level: 'high' } } } as never)
  if (can('B')) { noteSessionStart(id, path.join(project, 'main.jsonl')); noteSubagentStart(id) }
  if (can('A')) routeAttentionEvent({ event: 'Stop', sessionId: id, ts: Date.now(), payload: {} } as never, { [named('is{W}Session')]: () => true, push: () => {} } as never)
  if (can('P')) pasteEnvelope(id, 'x'.repeat(40))
  if (can('N')) rememberSessionName(id, 'moment tab')
  if (can('V')) void openWebview(paneWindow, id, 'https://example.com/', { x: 0, y: 0, width: 100, height: 100 })
}
/** The renderer's close: the pty:kill handler, and the browser pane's own close of its view as it unmounts. */
const close = (id: string): void => { killHandler({}, id); closeWebview(id) }
const restart = (id: string): void => { killHandler({}, id, 'restart') }

function expected(kind: Kind, moment: string, point: string, holds: string): string {
  const over = OVERRIDES[kind.name]?.[`${moment} ${point}`]
  if (over) return canon(over[0])
  return canon(holds.replace('L', kind.launch)).split('').filter((c) => kind.can.includes(c)).join('')
}

let seq = 0
const sid = (k: number, m: string): string => `moment${String(k).padStart(2, '0')}${m}${String(++seq).padStart(8, '0')}`.slice(0, 24)
const cellsRead = { n: 0 }

async function drive(kind: Kind, k: number, moment: Moment): Promise<void> {
  const id = sid(k, moment)
  const tick = (ms: number): Promise<unknown> => (kind.real ? new Promise((r) => setTimeout(r, Math.min(ms, 50))) : vi.advanceTimersByTimeAsync(ms))
  const rows = TABLE[moment]
  const got: Array<[string, string]> = []
  const at = (point: string): void => { got.push([point, stored(id)]) }
  const check = (): void => {
    for (const [point, now] of got) {
      const row = rows.find(([p]) => p === point)!
      expect(now, `${kind.name}, ${moment} ${point} (${row[2]})`).toBe(expected(kind, moment, point, row[1]))
      cellsRead.n++
    }
  }
  if (moment === 'M14a' || moment === 'M14b') {
    h.mcpPort = 51235
    const hookFolder = path.join(h.root, 'kept-hooks', id)
    fs.mkdirSync(hookFolder, { recursive: true })
    expect(serveKeptLaunchUnseen({ sessionId: id, provider: SECOND as never, hookFolder, folder: project }, project)).toBe(true)
    at('served')
    h.mcpPort = 0
    use(id, kind, null)
    at('heard')
    if (moment === 'M14b') {
      unserveKeptLaunchUnseen(id)
      at('unserved')
    } else {
      let kept: StandIn | null = null
      setKeptTakeOver((sessionId, provider) => {
        if (sessionId !== id || provider !== SECOND) return null
        kept = h.make('kept-agent', [])
        return { pty: kept.handle as never, kept: { conversation: null, account: null, hookFolder, folder: project, at: 0 } }
      })
      await kind.start(id)
      expect(kept, 'the shown tab took the kept session over').not.toBeNull()
      at('takenOver')
    }
    check()
    return
  }
  const run = await kind.start(id)
  if (moment === 'M1') { at('started'); check(); return }
  if (moment === 'M12') await tick(301)
  use(id, kind, run)
  // Output through the helper on another machine reaches the app over its stream: read once it has.
  if (kind.real) await until(() => integrity.storesForTest(id).counted, 3000)
  switch (moment) {
    case 'M2': at('used'); break
    case 'M3': { restart(id); at('killed'); await run.exit(); at('exited'); await kind.start(id); at('restarted'); break }
    case 'M4': { restart(id); at('killed'); await kind.start(id); at('restarted'); await run.exit(); at('stale'); break }
    case 'M5': { restart(id); at('killed'); use(id, kind, null, 'SBAPF'); at('refilled'); await run.exit(); at('exited'); break }
    case 'M6': { close(id); at('closed'); await run.exit(); at('exited'); break }
    case 'M7': { await run.exit(); at('exited'); close(id); at('closed'); break }
    case 'M8': { await run.exit(); at('exited'); use(id, kind, null, 'SBAPNF'); at('usedAfter'); await kind.start(id); at('startedAgain'); break }
    case 'M9': { await kind.start(id); at('switched'); await run.exit(); at('stale'); break }
    case 'M10a': { const quit = gracefulExitAllPty(5_000); await run.exit(); await quit; at('quit'); break }
    case 'M10b': { killAllPty(); at('killed'); await run.exit(); at('exited'); break }
    case 'M11': {
      const ended = endAgentRunsInFolder(project, 1_000)
      at('killed'); await run.exit(); expect(await ended).toBe(true); at('exited'); break
    }
    case 'M12': { run.stand!.failWith = 'EPIPE'; writePty(id, 'after the break\r'); at('ioEnded'); await run.exit(); at('exited'); break }
    case 'M13a': {
      h.failAfterStart.add(id)
      expect(() => spawnPty(win, id, kind.options() as never)).toThrow('after its process started')
      at('failed'); await run.exit(); at('exited'); break
    }
    case 'M13b': {
      h.failSpawn = true
      expect(() => spawnPty(win, id, kind.options() as never)).toThrow()
      h.failSpawn = false
      at('failed'); await run.exit(); at('exited'); break
    }
    case 'M15': { close(id); await run.exit(); at('exited'); use(id, kind, null, 'SBAPNFV'); at('usedAfterClose'); break }
  }
  check()
}

/** The moment a non-agent kind passes through M11 untouched: what it held before, still held. */
async function driveUntouched(kind: Kind, k: number): Promise<void> {
  const id = sid(k, 'M11u')
  const run = await kind.start(id)
  use(id, kind, run)
  if (kind.real) await until(() => integrity.storesForTest(id).counted, 3000)
  const before = stored(id)
  expect(await endAgentRunsInFolder(project, 1_000), 'nothing of this tab runs in the folder').toBe(true)
  expect(stored(id), `${kind.name}, M11 untouched`).toBe(before)
  expect(before, `${kind.name}, M11 untouched holds what M2 holds`).toBe(expected(kind, 'M2', 'used', TABLE.M2[0][1]))
  cellsRead.n++
}

function registerStandIns(): void {
  composeProviders()
  const real = PROVIDER_IDS.map((pid) => tryGetProviderPackage(pid)!)
  _resetProviderRegistryForTest()
  for (const pkg of real) {
    const telemetry = (sessionId: string): Record<string, unknown> => {
      if (h.failAfterStart.has(sessionId)) throw new Error('the launch fails after its process started')
      return { stop() {}, noteExactRollout: () => null }
    }
    const own: Record<string, unknown> = pkg.id === DEFAULT_PROVIDER_ID
      ? { resolveBinary: () => ({ cmd: 'claude', args: [] }), buildSpawnCommand: () => ({ cmd: 'stand-in-shell', args: [], env: {} }), ingestSessionTelemetry: telemetry }
      : {
        resolveBinary: () => ({ cmd: 'stand-in-agent', args: [] }),
        prepareSessionHooks: (s: string) => ({ hookFile: path.join(h.root, 'hooks', s, 'hook.json'), dispose() {} }),
        rewriteSessionHooks: (folder: string) => ({ hookFile: path.join(folder, 'hook.json'), dispose() {} }),
        buildSpawnCommand: (o: Record<string, unknown>) => ({ cmd: 'stand-in-agent', args: [], env: { ...((o.realmLaunch as { env?: Record<string, string> } | undefined)?.env ?? {}) }, hooksInstalled: !!o[named('{w}Hooks')] }),
        ingestSessionTelemetry: telemetry,
      }
    const session = Object.assign(Object.create(Object.getPrototypeOf(pkg.session) as object), pkg.session, own)
    registerProviderPackage({ ...pkg, session, capabilities: { ...pkg.capabilities, 'session.launch': { state: 'supported' } } } as never)
  }
}

const fakeManager = new Proxy({
  routesPlain: () => true, routesAgents: () => true, holdsFor: () => false, endingFor: () => false,
  spawn: (_ctx: unknown, file: string, args: string[]) => h.make(file, args).handle,
  spawnAgent: (_ctx: unknown, file: string, args: string[]) => h.make(file, args).handle,
  kept: new Map<string, unknown>(),
} as Record<string, unknown>, { get: (t, k) => (typeof k !== 'string' || k === 'then' ? undefined : k in t ? t[k] : () => undefined) })

beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'holds-by-moment-')))
  project = path.join(h.root, 'project')
  for (const d of [project, path.join(h.root, 'profiles', PROFILE), path.join(h.root, 'bin'), path.join(h.root, 'home', '.claude')]) fs.mkdirSync(d, { recursive: true })
  watchdog = new WatchdogManager({ getWindow: () => null, isSessionAlive: () => true, send: () => {} } as never)
  setWatchdogManagerForTest(watchdog)
  integrity = new PtyIntegrityMonitor({ emit: () => {}, emitDebounceMs: 0 })
  setPtyIntegrityMonitor(integrity)
  registerPtyHandlers(() => win)
  killHandler = handlers.get('pty:kill')!
  registerStandIns()
})
afterAll(() => {
  setSessionHelper(null)
  setWatchdogManagerForTest(null)
  setPtyIntegrityMonitor(null)
  _resetProviderRegistryForTest()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(h.root).startsWith('holds-by-moment-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(h.root, { recursive: true, force: true })
})
function endAll(): void {
  killAllPty()
  for (const r of h.runs) r.exit(0)
  h.runs.length = 0
  h.failSpawn = false
  h.failAfterStart.clear()
  h.mcpPort = 0
  setKeptTakeOver(null)
  vi.clearAllTimers()
  vi.useRealTimers()
  h.osPlatform = null
  h.settings = {}
}

const MOMENTS = Object.keys(TABLE) as Moment[]
const driven = new Set<string>()
function cells(kinds: Kind[], first: number): void {
  kinds.forEach((kind, i) => {
    for (const moment of MOMENTS) {
      if (notDriven(kind, moment)) continue
      it(`${kind.name}, ${moment}`, async () => {
        if (!kind.real) vi.useFakeTimers()
        driven.add(`${kind.name} ${moment}`)
        await drive(kind, first + i, moment)
      }, 20_000)
    }
    if (!kind.agent) it(`${kind.name}, M11 (untouched)`, async () => { if (!kind.real) vi.useFakeTimers(); await driveUntouched(kind, first + i) }, 20_000)
  })
}

describe('what a tab holds, by moment: this computer, through node-pty', () => {
  afterEach(endAll)
  cells([...localKinds(false), ...terminalKinds()], 0)
})
describe('what a tab holds, by moment: through the session helper on this computer (a fake manager)', () => {
  beforeAll(() => { setSessionHelper(fakeManager as never) })
  afterAll(() => { setSessionHelper(null) })
  afterEach(endAll)
  cells(localKinds(true), 4)
})
describe('what a tab holds, by moment: a saved shape still on the old SSH path', () => {
  afterEach(endAll)
  cells([sshKind()], 6)
})
describe('what a tab holds, by moment: through the session helper on another machine', () => {
  beforeAll(() => { store = fs.mkdtempSync(path.join(h.root, 'holder-')); plugInRemote() })
  afterAll(() => { setRemoteHelperDeps(null) })
  afterEach(async () => { killAllPty(); await new Promise((r) => setTimeout(r, 50)); h.runs.length = 0; h.settings = {} })
  cells([remoteKind()], 7)
})

describe('an id that never is a tab (M16)', () => {
  it('a web pane\'s view and a name for an id that never starts are kept by their own stores, by that id', async () => {
    const id = 'momentnevertab0000000001'
    rememberSessionName(id, 'never started')
    await openWebview(paneWindow, id, 'https://example.com/', { x: 0, y: 0, width: 100, height: 100 })
    expect(stored(id), 'the name and the view, nothing else').toBe('NV')
    closeWebview(id)
    cellsRead.n++
  })
})

describe('the table\'s guard', () => {
  it('every kind by every moment was driven or listed with why, and the counts are printed', () => {
    const kinds = [...localKinds(false), ...terminalKinds(), ...localKinds(true), sshKind(), remoteKind()]
    let notCount = 0
    for (const kind of kinds) {
      for (const c of [...ORDER]) if (!kind.can.includes(c)) expect(kind.never[c], `${kind.name}: ${c} is never held, and says why`).toBeTruthy()
      for (const moment of MOMENTS) {
        const why = notDriven(kind, moment)
        expect(driven.has(`${kind.name} ${moment}`) !== (why !== undefined), `${kind.name} ${moment}: driven, or listed with why, never both`).toBe(true)
        if (why) notCount++
      }
    }
    process.stderr.write(`[holds-by-moment] ${kinds.length} kinds by ${MOMENTS.length} moments (and M16): ${driven.size} driven, ${notCount} not, each with why; cells read ${cellsRead.n}\n`)
  })
})
