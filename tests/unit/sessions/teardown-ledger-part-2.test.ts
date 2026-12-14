/**
 * beta.34 S2.1.2 (planning #307 phase 3, part 2): the teardown ledger, part 2.
 *
 * Part 1 (teardown-ledger.test.ts) reads pty-manager.ts's own 40 facts across
 * 11 tab kinds and 8 endings. This file adds, on this computer through
 * node-pty:
 *  - the neighbours: the per-session stores of the modules around
 *    pty-manager.ts (plan section 1.3), each read as real state through the
 *    module's own read-only answer (the ones with none got one in the step's
 *    first commit), with the neighbour module itself real: the Hooks gateway,
 *    the PTY integrity count, the Watchdog, the account capture, the profile
 *    holds, the Conductor tool host's records, the canvas roots and markers,
 *    the paste queue, the background context, the session name, the review
 *    usage, the canvas link, the restart resume target, the pty:kill handler's
 *    and the remote helper's per-tab marks;
 *  - the tab kinds part 1 left: a sign-in tab, Ask on each assistant (the
 *    second provider's Ask is part 1's own kind, driven here again with its
 *    neighbours), the second provider's own tab (not Ask), and a partner
 *    terminal; and part 1's three legacy SSH kinds, driven here through the
 *    endings part 1 left;
 *  - the endings part 1 left: P4.1 and P4.2 (a respawn with no renderer kill,
 *    straight through and parked on a profile refresh), P5 (a kill while a
 *    start is pending), P6 (a respawn whose spawn fails), P8 (a write error)
 *    and P9 (the help folder's rebuild), and part 1's eight again, for the
 *    neighbours;
 *  - three of the four take-over and kept starts of plan 2.5: a tab here takes
 *    over a kept session, a session served while its tab is not shown (then
 *    shown, or closed), and a session kept for an update (the fourth, a
 *    helper tab that re-attaches, is in teardown-ledger-helpers.test.ts);
 *  - the late-latch row: an old flow's Watchdog arm that arrives after a
 *    Restart does not arm the new run's Watchdog;
 *  - the releases at a kill's cleanup and the session's end (T3, T5) of the
 *    stores plan 1.3 first left out: the status file, the SSH line buffers,
 *    the second provider's idle attention, the telemetry watchers' stop, the
 *    two log binders' endRun (stand-ins: rows by call), the decision inbox's
 *    session end (its own describe: a live inbox changes marker delivery),
 *    and the Restart's kept resume target (keptByRestart).
 *
 * S2.9: a neighbour a feature registers (release-table.ts hold) carries its
 * held row beside its class, and every read checks three things of it:
 * stored means held; after the row's walk, neither stored nor held; and a tab
 * that never used it holds no row of it. The other things of S2.9's eleven
 * carry their fixed row, whose why the table says (its `fixed`); both lists
 * are printed with the counts.
 *
 * Expectations are written by lifetime class, never recorded. A hole is an
 * exception row carrying its id (H10; S2.6 flipped H7, H9, H2 and H1); an exception with no id
 * fails. A fact the reader cannot answer fails. A row asserted through a
 * stand-in (a spy, a fake's count, the stand-in per-session file writer) is
 * counted as proved by a call; the file prints both counts and claims neither
 * as all.
 *
 * This file names no provider by its word (the WP1 gate, P13): the second
 * provider is the one PROVIDER_IDS lists after the default; its modules are
 * reached through paths and names built from its id.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'

interface StandIn {
  file: string; args: string[]; writes: string[]; kills: number
  /** Set: the next write (or resize) throws this code, as a pipe that broke. */
  failWith: string | null
  feed(d: string): void
  exit(code?: number): void
  handle: Record<string, unknown>
}
const h = vi.hoisted(() => {
  const state = {
    root: '',
    runs: [] as StandIn[],
    journal: [] as string[],
    sent: [] as Array<[string, unknown]>,
    settings: {} as Record<string, unknown>,
    logging: false,
    osPlatform: null as string | null,
    tabCalls: [] as string[],
    otherChildren: [] as string[],
    marks: new Map<string, boolean>(),
    mcpPort: 0,
    /** Set: every node-pty spawn throws (P6), and each is counted. */
    failSpawn: false,
    spawnFailures: 0,
    gateway: null as unknown,
    /** The transcript binder's and the second provider's log binder's stand-ins: the runs each holds open, by session id. */
    binder: null as unknown,
    binderOpen: new Set<string>(),
    logBinderOpen: new Set<string>(),
    /** The stand-in telemetry watchers each session's launch started and has not stopped. */
    telemetryOpen: new Set<string>(),
    /** The exact transcript the stand-in binder names for a session (the keptByRestart rows only). */
    exactTargets: new Map<string, string>(),
    nextPid: 6_000_001,
    byPid: new Map<number, StandIn>(),
    make: (file: string, args: string[]): StandIn => {
      if (state.failSpawn) { state.spawnFailures++; throw new Error('the stand-in terminal could not be started (P6)') }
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
      const broken = (): void => { if (rec.failWith) { const err = Object.assign(new Error('broken pipe'), { code: rec.failWith }); throw err } }
      rec.handle = {
        pid, cols: 80, rows: 24, process: file,
        onData: (cb: (d: string) => void) => { dataCbs.push(cb); return { dispose() {} } },
        onExit: (cb: (e: { exitCode: number }) => void) => { exitCbs.push(cb); return { dispose() {} } },
        write: (d: string) => { broken(); rec.writes.push(String(d)) },
        resize() { broken() }, pause() {}, resume() {}, clear() {}, on() {},
        kill: () => { rec.kills++; state.journal.push('kill') },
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
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [], fromWebContents: () => null }),
  // S2.9: a browser view and its partition, as far as webview-manager.ts uses them here.
  WebContentsView: class {
    webContents = { on() {}, setWindowOpenHandler() {}, loadURL: () => Promise.resolve(), close() {}, navigationHistory: { canGoBack: () => false, canGoForward: () => false }, isDestroyed: () => false }
    setBounds(): void {}
    setVisible(): void {}
  },
  session: { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDevicePermissionHandler() {}, on() {} }) },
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
}))
vi.mock('node-pty', () => ({ spawn: (file: string, args: string[]) => h.make(file, args).handle }))
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const refuse = (file: unknown): never => { h.otherChildren.push(String(file)); throw new Error('no program is started in this test') }
  return {
    ...real,
    execFile: ((_file: string, _args: string[], _opts: unknown, cb?: (err: Error | null, stdout: string) => void) => { queueMicrotask(() => cb?.(null, '')); return { on() {}, kill() {}, unref() {} } }) as unknown as typeof real.execFile,
    spawn: refuse as unknown as typeof real.spawn,
    spawnSync: refuse as unknown as typeof real.spawnSync,
    execFileSync: refuse as unknown as typeof real.execFileSync,
    execSync: refuse as unknown as typeof real.execSync,
    exec: refuse as unknown as typeof real.exec,
    fork: refuse as unknown as typeof real.fork,
  }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
// No log supervisor (logging off); the transcript binder is a stand-in (h.binder, below), its endRun recorded.
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => h.binder }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => h.mcpPort }))
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  ensureClaudeCliVersion: () => {},
  probeClaudeCliVersion: async () => null,
}))
// Vision starts a browser: stood in, its end recorded (a row by call).
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: (id: string) => { h.journal.push(`teardownVisionSession ${id}`) } }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null, canvasSkillFiles: () => [] }))
// The Hooks gateway is the REAL one (its secrets and buffers are read as state), said to be listening; it starts no server.
vi.mock('../../../src/main/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/hooks')>()
  const { HooksGateway } = await import('../../../src/main/hooks/hooks-gateway')
  const gw = new HooksGateway({ emit: () => {}, defaultPort: 0 })
  Object.assign(gw, { status: () => ({ enabled: true, listening: true, port: 51234 }) })
  h.gateway = gw
  return { ...real, getGateway: () => gw, isExactBindSourceActive: () => true }
})
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
// The three per-session files: written and removed in this test's own folder only (rows by call: the remover is a stand-in).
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
const PROFILE = 'ledgerprofile01'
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
    // The account capture reads these: this test's own folder, never the user's home.
    sharedRoot: () => nodePath.join(h.root, 'home', '.claude'),
    readProfileAccountEmail: (id: string) => (id === PROFILE ? 'ledger@example.invalid' : null),
    listProfiles: () => [],
  }
})
// The launch rule, asked again when a held start's wait ends (provider-launch-gate.ts): every provider on.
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
vi.mock('../../../src/main/remote-helper', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper')>()
  return { ...real, forgetRemoteHelperTab: (id: string, restart?: boolean) => { h.tabCalls.push(`forgetRemoteHelperTab ${id}`); return real.forgetRemoteHelperTab(id, restart) } }
})
vi.mock('../../../src/main/sessions/kept-launches', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/sessions/kept-launches')>()
  return { ...real, keptTabClosed: (id: string) => { h.tabCalls.push(`keptTabClosed ${id}`); return real.keptTabClosed(id) } }
})

const pm = await import('../../../src/main/pty-manager')
const { spawnPty, killAllPty, gracefulExitAllPty, beginSpawnPreparation, writePty, getSshFlow, isSessionWritable, isSessionLiveOrStarting, getActivePtySessionIds, endAgentRunsInFolder } = pm
const { isPtySessionLive } = await import('../../../src/main/session-registry')
const lb = await import('../../../src/main/sessions/launch-bindings')
const { sessionStoresForTest, SESSION_STORE_NAMES, servedStoresForTest, serveKeptLaunchUnseen } = lb
type Fact = keyof typeof SESSION_STORE_NAMES
const { registerPtyHandlers, ptyHandlerTabStoresForTest } = await import('../../../src/main/ipc/pty-handlers')
const { setSessionHelper } = await import('../../../src/main/session-helper/manager')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
const { processGone } = await import('../../../src/main/process-alive')
const { IPC } = await import('../../../src/shared/ipc-channels')
const { launchProviderOf, takeKey, openScopes, releaseSessionScope, releaseTabScope } = await import('../../../src/main/sessions/session-directory')
const { WatchdogManager, setWatchdogManagerForTest } = await import('../../../src/main/watchdog/watchdog-manager')
const { PtyIntegrityMonitor, setPtyIntegrityMonitor } = await import('../../../src/main/services/pty-integrity-monitor')
const { identityStoresForTest } = await import('../../../src/main/claude-account-identity')
const { profileConsumerCount, noteProfileRefreshInFlight } = await import('../../../src/main/profile-consumers')
const { mcpSessionStoresForTest, recordHeldToolSession, registerClaudeReviewSession } = await import('../../../src/main/conductor-mcp-server')
const { rootStoresForTest, registerCanvasUatRoot, setCanvasRootRefusal } = await import('../../../src/main/canvas/canvas-store')
const { markerStoresForTest, startCanvasMarkerQueue, deliverCanvasMarker } = await import('../../../src/main/canvas/canvas-marker-delivery')
const { markerChainHeldForTest } = await import('../../../src/main/canvas/claude-marker-typing')
const { inputStoresForTest, pasteEnvelope } = await import('../../../src/main/session-input')
const { backgroundStoresForTest, noteSessionStart, noteSubagentStart, noteBackgroundToolStart, isBackgroundContext } = await import('../../../src/main/background-context')
const { rememberSessionName, getRememberedName } = await import('../../../src/main/logging/session-name-sidecar')
const { noteSessionSpawnForCanvas, canvasCwdForSession } = await import('../../../src/main/canvas/canvas-session-link')
const { resumeStoresForTest } = await import('../../../src/main/restart-resume-target')
const { effortHeldForTest, _emitForTest: emitEffort } = await import('../../../src/main/effort-tracker')
const { captureSlotHeldForTest, claimCaptureSlot } = await import('../../../src/main/canvas/canvas-evidence')
const { remoteTabStoresForTest } = await import('../../../src/main/remote-helper')
const { setKeptTakeOver, setKeptLaunchCheck, setKeptTabSignals, unserveKeptLaunch } = await import('../../../src/main/sessions/kept-launches')
const { bufferSshLine, _getSetupLineBufferLenForTest } = await import('../../../src/main/ssh-line-buffer')
const { entrySentinel } = await import('../../../src/shared/container-command')
const { startDecisionInbox, attachInboxHolder, decisionInboxStoresForTest, _resetDecisionInboxForTest } = await import('../../../src/main/canvas/decision-inbox')
const { resumeStoresForTest: resumeKept } = await import('../../../src/main/restart-resume-target')
const { makeLocalJournalCarries, _setLocalJournalCarriesForTest, noteLocalClaudeLaunch, noteLocalClaudeTranscript } = await import('../../../src/main/sessions/local-journal-carries')
const { queueClaudeMarkerLine } = await import('../../../src/main/canvas/claude-marker-typing')
const { designateCanvasWorktreeRoot } = await import('../../../src/main/canvas/canvas-store')
const mcp = await import('../../../src/main/conductor-mcp-server') as unknown as Record<string, (...a: unknown[]) => unknown>

/** The second provider's id, and a name or a path spelled with its word. */
const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const Second = SECOND.charAt(0).toUpperCase() + SECOND.slice(1)
const named = (shape: string): string => shape.replace('{w}', SECOND).replace('{W}', Second)
const pmExport = <F>(shape: string): F => (pm as unknown as Record<string, F>)[named(shape)]
// Its modules, by a path built from its id (the same modules the app's own imports load).
const reviewUsage = await import(/* @vite-ignore */ `../../../src/main/${SECOND}-review-usage`) as Record<string, (...a: unknown[]) => unknown>
const guidance = await import(/* @vite-ignore */ `../../../src/main/canvas/${SECOND}-guidance`) as Record<string, (...a: unknown[]) => unknown>
const secondScreen = await import(/* @vite-ignore */ `../../../src/main/providers/${SECOND}/session-screen`) as Record<string, (...a: unknown[]) => unknown>
const idle = await import(/* @vite-ignore */ `../../../src/main/${SECOND}-idle-attention`) as Record<string, Map<string, unknown>>
const logBinders = await import(/* @vite-ignore */ `../../../src/main/logging/${SECOND}-log-binder`) as Record<string, (...a: unknown[]) => unknown>
const { heldRows, RELEASE_ROWS, createScope } = await import('../../../src/main/sessions/release-table')
const { routeAttentionEvent } = await import('../../../src/main/attention-source')
const { openWebview, webviewOpenForTest } = await import('../../../src/main/webview-manager')
const { closeTab } = await import('../../../src/main/sessions/close-tab')

/** The transcript binder, stood in (logging/transcript-binder.ts): its registerRun is gated on the log supervisor, off here,
 *  so the run it would hold is opened by the test (seedNeighbours); its endRun is recorded; it names an exact transcript
 *  only for the keptByRestart rows; any other ask answers nothing. */
h.binder = new Proxy({
  endRun: (id: string) => { h.binderOpen.delete(id); h.journal.push(`binder endRun ${id}`) },
  getExactResumeTarget: (id: string) => h.exactTargets.get(id) ?? null,
  getLatestTranscriptPath: () => null,
  liveOwnerOf: () => null,
} as Record<string, unknown>, { get: (t, k) => (typeof k === 'string' && k in t ? t[k] : k === 'then' ? undefined : () => undefined) })
/** The second provider's log binder, stood in (logging/<second>-log-binder.ts): the run a launch begins, until its endRun. */
const logBinder = {
  beginLaunch: (id: string) => { h.logBinderOpen.add(id) },
  startRun: (id: string) => { h.logBinderOpen.add(id) },
  noteRollout: () => {},
  endRun: (id: string) => { h.logBinderOpen.delete(id) },
  stopIndexing: () => {},
  exactRollout: () => null,
  knows: () => false,
}
const statusFile = (id: string): string => path.join(h.root, 'status', `${id}.json`)

const RESUMED = '1b2c3d4e-0000-4000-8000-00000000b001'
const claimedFor = (sessionId: string): string => `1b2c3d4e-0000-4000-8000-${createHash('sha1').update(sessionId).digest('hex').slice(0, 12)}`
const CLAUDE_RESUMED = '1b2c3d4e-0000-4000-8000-00000000b003'

// ---------------------------------------------------------------------------
// Part 1's 40 facts, their classes as part 1 writes them (teardown-ledger.test.ts CLASS; a test below holds the two
// lists to the same facts), and the neighbours' facts with theirs.
// ---------------------------------------------------------------------------

type Klass = 'run' | 'input' | 'killTail' | 'kept' | 'gone' | 'end' | 'start' | 'restart' | 'bounded'
  // The neighbours' own:
  | 'token' | 'endLoud' | 'close' | 't1' | 'tabLaunch' | 'parkable' | 'files' | 'endOrFailedStart'
const CORE: Record<Fact, Klass> = {
  ptySessions: 'run', launchPendingSessions: 'input', pendingWrites: 'input', recentWrites: 'input', shellOnlyProfileHolds: 'run',
  sshNonceBySession: 'run', sshEntryNonceBySession: 'run', sshFlows: 'run', sshOscBuffers: 'run', lastResumeTarget: 'run',
  launchLeases: 'run', telemetrySources: 'run', hookFiles: 'run', hookedLaunches: 'run', hooksHeard: 'run', resumedById: 'run',
  refusedHookLogged: 'run', lastHookRollout: 'run', askSessions: 'run', folderSpellings: 'run',
  notIndexedSessions: 'run', claudeTranscripts: 'run', claudeFolders: 'run',
  sshTmuxWrappedBySession: 'killTail', endDispatchedBySession: 'killTail',
  sshTargetBySession: 'kept', sshSetupTargetBySession: 'kept',
  agentRunFolders: 'gone', windowClosersOnExit: 'gone', endingRuns: 'gone',
  livePtySessions: 'end', sessionMeta: 'end', indexedRuns: 'end', gatewayTokens: 'end',
  refreshWaitSpawns: 'start', restartKills: 'restart',
  keptConversations: 'bounded', contextRollouts: 'bounded', uncertainConversations: 'bounded', takenLeases: 'bounded',
}
const CORE_FACTS = Object.keys(SESSION_STORE_NAMES) as Fact[]

/** A neighbour's fact: the store (file:line at the lane base), its class, and how it is read. `call`: through a stand-in.
 *  `held`: S2.9, the release table's held row its feature registers it under (release-table.ts hold); `fixed`: the
 *  fixed row that lets go of one of S2.9's eleven things, whose why the table says. */
interface Neighbour { store: string; klass: Klass; how: 'state' | 'call'; read(id: string): boolean | null; held?: string; fixed?: string }
const gw = (): { storesForTest(id: string): Record<string, boolean> } => h.gateway as never
let watchdog: InstanceType<typeof WatchdogManager>
let carries: ReturnType<typeof makeLocalJournalCarries>
let integrity: InstanceType<typeof PtyIntegrityMonitor>
const onDisk = (name: string): boolean => fs.existsSync(path.join(h.root, 'home', '.claude', name))
const NEIGHBOURS: Record<string, Neighbour> = {
  // Liveness
  'directory launchProvider': { store: 'sessions/session-directory.ts record.launchProvider (was launch-bindings.ts:630 launchProviders)', klass: 'run', how: 'state', read: (id) => launchProviderOf(id) !== null },
  'watchdog entries': { store: 'watchdog/watchdog-manager.ts:442', klass: 'run', how: 'state', read: (id) => watchdog.isActive(id), fixed: 'watchdog' },
  'integrity sessions': { store: 'services/pty-integrity-monitor.ts:74 (the record)', klass: 'endLoud', how: 'state', read: (id) => integrity.storesForTest(id).sessions, fixed: 'servicesRecord' },
  'integrity count': { store: 'services/pty-integrity-monitor.ts:74 (its byte count)', klass: 'run', how: 'state', read: (id) => integrity.storesForTest(id).counted, fixed: 'integrityCount' },
  'integrity ended': { store: 'services/pty-integrity-monitor.ts:83', klass: 'bounded', how: 'state', read: (id) => integrity.storesForTest(id).ended, fixed: 'integrityEnd' },
  // Tokens
  'gateway secrets': { store: 'hooks/hooks-gateway.ts:180', klass: 'token', how: 'state', read: (id) => gw().storesForTest(id).secrets },
  'gateway buffers': { store: 'hooks/hooks-gateway.ts:181', klass: 'token', how: 'state', read: (id) => gw().storesForTest(id).buffers },
  'mcp sessionRecords': { store: 'conductor-mcp-server.ts:175', klass: 'run', how: 'state', read: (id) => mcpSessionStoresForTest(id).sessionRecords, fixed: 'registrations' },
  'mcp review opt-in': { store: 'conductor-mcp-server.ts:764', klass: 'run', how: 'state', read: (id) => mcpSessionStoresForTest(id).claudeReviewOptedIn },
  'mcp second review opt-in': { store: 'conductor-mcp-server.ts:759', klass: 'run', how: 'state', read: (id) => mcpSessionStoresForTest(id).reviewOptedIn },
  'mcp sessionCwds': { store: 'conductor-mcp-server.ts:765', klass: 'run', how: 'state', read: (id) => mcpSessionStoresForTest(id).sessionCwds },
  'settings file': { store: 'the per-session settings file (hooks/per-session-settings.ts, stood in)', klass: 'files', how: 'call', read: (id) => onDisk(`settings-${id}.json`) },
  'mcp config file': { store: 'the per-session MCP config file (stood in)', klass: 'files', how: 'call', read: (id) => onDisk(`mcp-${id}.json`) },
  'status address file': { store: 'the per-session status address file (stood in)', klass: 'files', how: 'call', read: (id) => onDisk(`ccc-status-${id}.url`) },
  // Accounts
  'identity bySession': { store: 'claude-account-identity.ts:16', klass: 'end', how: 'state', read: (id) => identityStoresForTest(id).bySession },
  'identity profileBySession': { store: 'claude-account-identity.ts:20', klass: 'end', how: 'state', read: (id) => identityStoresForTest(id).profileBySession },
  'identity watched': { store: 'claude-account-identity.ts:121', klass: 'end', how: 'state', read: (id) => identityStoresForTest(id).watched },
  // S2.7.4: the capture's own mark (the profile it names is the tab's account, read through it in the column above).
  'identity captured': { store: 'claude-account-identity.ts:25 captured', klass: 'end', how: 'state', read: (id) => identityStoresForTest(id).captured },
  'profile refs': { store: 'profile-consumers.ts:71 refsByProfile (the tab\'s account, one tab at a time here)', klass: 'parkable', how: 'state', read: () => profileConsumerCount(PROFILE) > 0 },
  // Conversation
  'name pendingNames': { store: 'logging/session-name-sidecar.ts:86', klass: 'end', how: 'state', read: (id) => getRememberedName(id) !== null, fixed: 'sessionName' },
  'resume readableRuns': { store: 'restart-resume-target.ts:61', klass: 'close', how: 'state', read: (id) => resumeStoresForTest(id).readableRuns },
  'background depthBySession': { store: 'background-context.ts:68', klass: 'run', how: 'state', read: (id) => backgroundStoresForTest(id).depthBySession, held: 'backgroundContext' },
  'background mainTranscriptBySession': { store: 'background-context.ts:72', klass: 'run', how: 'state', read: (id) => backgroundStoresForTest(id).mainTranscriptBySession, held: 'backgroundContext' },
  'background toolDepthBySession': { store: 'background-context.ts:71', klass: 'run', how: 'state', read: (id) => backgroundStoresForTest(id).toolDepthBySession, held: 'backgroundContext' },
  'background namesAgentsBySession': { store: 'background-context.ts:75', klass: 'run', how: 'state', read: (id) => backgroundStoresForTest(id).namesAgentsBySession, held: 'backgroundContext' },
  'effort lastBySession': { store: 'effort-tracker.ts:37', klass: 'end', how: 'state', read: (id) => effortHeldForTest(id), held: 'effort' },
  // Input and screens
  'input pasteQueues': { store: 'session-input/index.ts:794', klass: 'run', how: 'state', read: (id) => inputStoresForTest(id).pasteQueues, held: 'pastes' },
  'markers queue': { store: 'canvas/canvas-marker-queue.ts:158', klass: 'run', how: 'state', read: (id) => markerStoresForTest(id).queue },
  'markers awaiting': { store: 'canvas/canvas-marker-delivery.ts:254', klass: 'run', how: 'state', read: (id) => markerStoresForTest(id).awaiting },
  'markers again': { store: 'canvas/canvas-marker-delivery.ts:152', klass: 'run', how: 'state', read: (id) => markerStoresForTest(id).again },
  'markers heard': { store: 'canvas/canvas-marker-delivery.ts:189 (2.1.3-beta.37: the sessions whose main agent\'s hook events were heard)', klass: 'run', how: 'state', read: (id) => markerStoresForTest(id).heard },
  'markers typing chain': { store: 'canvas/claude-marker-typing.ts:422', klass: 'run', how: 'state', read: (id) => markerChainHeldForTest(id) },
  'second run screen': { store: 'providers/<second>/session-screen.ts:114', klass: 'run', how: 'state', read: (id) => secondScreen[named('has{W}Screen')](id) as boolean, fixed: 'registrations' },
  // Canvas, vision, review
  'canvas spawnInfo': { store: 'canvas/canvas-session-link.ts:92', klass: 'endOrFailedStart', how: 'state', read: (id) => canvasCwdForSession(id) !== undefined },
  'canvas uatRootsBySession': { store: 'canvas/canvas-store.ts:95', klass: 'run', how: 'state', read: (id) => rootStoresForTest(id).uatRootsBySession },
  'canvas designatedRootsBySession': { store: 'canvas/canvas-store.ts:131', klass: 'run', how: 'state', read: (id) => rootStoresForTest(id).designatedRootsBySession },
  'canvas rootRefusalBySession': { store: 'canvas/canvas-store.ts:377', klass: 'run', how: 'state', read: (id) => rootStoresForTest(id).rootRefusalBySession },
  'canvas guidance': { store: 'canvas/<second>-guidance.ts:117', klass: 'run', how: 'state', read: (id) => guidance[named('{w}SessionGuidance')](id) !== null },
  'canvas lastCaptureAt': { store: 'canvas/canvas-evidence.ts:231', klass: 'end', how: 'state', read: (id) => captureSlotHeldForTest(id) },
  'review usage': { store: '<second>-review-usage.ts:26', klass: 'end', how: 'state', read: (id) => reviewUsage.getUsage(id) !== null },
  'vision sessions': { store: 'vision-manager.ts:93 (stood in: its end recorded)', klass: 'end', how: 'call', read: (id) => !h.journal.includes(`teardownVisionSession ${id}`) },
  // The tab's own marks
  'pty:kill restoredTabsNotStarted': { store: 'ipc/pty-handlers.ts:335', klass: 't1', how: 'state', read: (id) => ptyHandlerTabStoresForTest(id).restoredTabsNotStarted },
  'remote restoredTabs': { store: 'remote-helper/index.ts:245', klass: 'close', how: 'state', read: (id) => remoteTabStoresForTest(id).restoredTabs },
  'remote todayTabs': { store: 'remote-helper/index.ts:242', klass: 'close', how: 'state', read: (id) => remoteTabStoresForTest(id).todayTabs },
  // S2.9: the tab's browser pane's view, held under the tab-close row (OUT before: only the renderer closed it).
  'browser views': { store: 'webview-manager.ts:16 views', klass: 'close', how: 'state', read: (id) => webviewOpenForTest(id), held: 'browserView' },
  'carry accounts': { store: 'sessions/carried-journals.ts:299 (this computer\'s carries, local-journal-carries.ts)', klass: 'tabLaunch', how: 'state', read: (id) => carries.storesForTest(id).accounts },
  'carry ranOn': { store: 'sessions/carried-journals.ts:303', klass: 'tabLaunch', how: 'state', read: (id) => carries.storesForTest(id).ranOn },
  'carry lastId': { store: 'sessions/carried-journals.ts:304', klass: 'tabLaunch', how: 'state', read: (id) => carries.storesForTest(id).lastId },
  'carry armed': { store: 'sessions/carried-journals.ts:305', klass: 'tabLaunch', how: 'state', read: (id) => carries.storesForTest(id).armed },
  // A kill's cleanup and the session's end (pty-manager.ts cleanupSessionResources, T3)
  'status file': { store: 'the status file on disk (statusline-watcher.ts:666 cleanupStatusFile, from pty-manager.ts:7105)', klass: 'run', how: 'state', read: (id) => fs.existsSync(statusFile(id)), fixed: 'statusFile' },
  'ssh line buffers': { store: 'ssh-line-buffer.ts:39 (clearAllSshLineBuffers, pty-manager.ts:7090)', klass: 'run', how: 'state', read: (id) => _getSetupLineBufferLenForTest(id, 'arch') !== undefined },
  'second idle marks': { store: '<second>-idle-attention.ts:13 (its clear, the release table\'s idleMarks row)', klass: 'run', how: 'state', read: (id) => idle[named('{w}IdleMarks')].has(id), held: 'idleMarks' },
  'second pending approvals': { store: '<second>-idle-attention.ts:27', klass: 'run', how: 'state', read: (id) => idle[named('{w}PendingApprovals')].has(id), held: 'idleMarks' },
  'second open calls': { store: '<second>-idle-attention.ts:38', klass: 'run', how: 'state', read: (id) => idle[named('{w}OpenCalls')].has(id), held: 'idleMarks' },
  'telemetry watcher': { store: 'the launch\'s telemetry watcher (ingestSessionTelemetry, stood in): its stop (sessions/launch-bindings.ts unbindLaunchRegistrations)', klass: 'run', how: 'call', read: (id) => h.telemetryOpen.has(id) },
  'log binder run': { store: 'logging/<second>-log-binder.ts:103 (stood in): its endRun (launch-bindings.ts:778 at a kill, pty-manager.ts:6810 at the end)', klass: 'run', how: 'call', read: (id) => h.logBinderOpen.has(id) },
  // The session's end (T5)
  'transcript binder run': { store: 'logging/transcript-binder.ts:185-197 (stood in): its endRun (pty-manager.ts:6808)', klass: 'end', how: 'call', read: (id) => h.binderOpen.has(id) },
}
const N_FACTS = Object.keys(NEIGHBOURS)
/** S2.9: each held row and the neighbours registered under it, in the order the neighbours list them. */
const HELD_FACTS = new Map<string, string[]>()
for (const f of N_FACTS) { const row = NEIGHBOURS[f].held; if (row) HELD_FACTS.set(row, [...(HELD_FACTS.get(row) ?? []), f]) }
/** S2.9: the held rows each tab was seen storing something under, and the three checks made. */
const usedRows = new Map<string, Set<string>>()
/** S2.9: each fixed row of the eleven things and the neighbours it lets go of. */
const FIXED_FACTS = new Map<string, string[]>()
for (const f of N_FACTS) { const row = NEIGHBOURS[f].fixed; if (row) FIXED_FACTS.set(row, [...(FIXED_FACTS.get(row) ?? []), f]) }
const tableRow = (row: string): Record<string, unknown> | undefined => RELEASE_ROWS.find((r) => r.row === row) as Record<string, unknown> | undefined
const heldChecked = { storedHeld: 0, walkedNotHeld: 0, unusedNotHeld: 0 }
/** Neighbour stores read here that no kind of this file holds at an ending, each with why (the acquisition guard). */
const N_NOT_HELD: Record<string, string> = {}

type Point = 'kill' | 'gone' | 'grace' | 'end' | 'land' | 'cancel' | 'sweep' | 'startFailed' | 'mintUndone'
interface At {
  fired: ReadonlySet<Point>
  /** The kill was a close (pty:kill), or the renderer's kill of any reason (T1). */
  close: boolean; t1: boolean
  /** The session's end was a Restart's quiet one (the count restarts, the record stays). */
  quiet?: boolean
  /** A start is pending after this ending (its wait holds the account). */
  parked?: boolean
  /** The tab's files are kept for an update (launchKeptForUpdate). */
  keptForUpdate?: boolean
}
type Snap = Record<string, boolean | null>
function releases(k: Klass, at: At, before: Snap): boolean {
  const f = at.fired
  const kill = f.has('kill')
  const keepSetupMark = !at.close && before.sshSetupTargetBySession === true && before.sshTmuxWrappedBySession !== true && before.endDispatchedBySession !== true
  switch (k) {
    case 'run': return kill || f.has('end')
    // The run's own input (plan S2.4): it goes with the run (a write error, P8, ends the run with a kill: S2.6 H4).
    case 'input': return kill || f.has('end')
    case 'killTail': return kill
    case 'kept': return kill && !keepSetupMark
    case 'gone': return f.has('gone') || f.has('grace')
    case 'end': return f.has('end') || f.has('grace')
    case 'start': return f.has('land') || f.has('cancel')
    case 'restart': return f.has('end') || f.has('land')
    case 'bounded': return false
    // The gateway's: the session's end; a kill too when the token is the second provider's launch's (pty-manager.ts endLiveRun);
    // a sweep's own release of the files (killAllPty, the forced quit) for any other.
    case 'token': return f.has('end') || f.has('grace') || (kill && before.gatewayTokens === true) || f.has('sweep')
    // The integrity record: the session's end, unless that end was a Restart's (resetSession keeps a fresh record).
    case 'endLoud': return (f.has('end') && !at.quiet) || f.has('grace')
    case 'close': return at.close
    // The pty:kill handler's own (T1): any renderer kill, a close or a Restart's.
    case 't1': return at.t1
    // A close; each launch of the tab writes it anew (a Switch's check skips it).
    case 'tabLaunch': return at.close
    // The session's end, or a held start that fails with no process (plan 1.3: the canvas link's "one failed-start path").
    case 'endOrFailedStart': return f.has('end') || f.has('grace') || f.has('startFailed')
    // An account hold: let go with the run, but a start parked on a profile refresh holds the account again.
    case 'parkable': return (kill || f.has('end')) && !at.parked
    // The three files: the session's end, or a sweep, unless an update keeps them.
    case 'files': return !at.keptForUpdate && (f.has('end') || f.has('grace') || f.has('sweep'))
  }
}
/** P6: a launch that fails after minting its gateway token drops the token's record with it (the second provider's
 *  local launch, providers/<second>/local-launch.ts:255): the session's one token record is that launch's by then. */
const MINT_UNDONE: Fact[] = ['gatewayTokens']

const NOT_HELD: Partial<Record<Fact, string>> = {
  lastResumeTarget: 'consumed by the launch that follows its capture; the stand-in binder names no exact transcript for the kinds here, so nothing is captured (the keptByRestart rows read the capture)',
  indexedRuns: 'held only by a run the log supervisor indexes: logging is off for every kind here (part 1\'s helper-here kinds hold it)',
}

interface Hole { id: string; fact: string; kinds: RegExp; endings: RegExp; point: RegExp; why: string }
/** S2.6 H1: what the five keys hold (the account capture and its watch, the gateway token with the events it buffered,
 *  the three files, the binder's run): an older run's stale exit lets go of those still its own. A Switch to a terminal
 *  (P4.1x) takes none again. */
const KEYED = ['identity bySession', 'identity profileBySession', 'identity watched', 'identity captured', 'gateway secrets', 'gateway buffers', 'settings file', 'mcp config file', 'status address file', 'transcript binder run']
/** The facts only the session's end lets go: the token and the three files are not among them in P7.2 and P7.3, whose sweep lets them go itself. */
const END_FACTS = [...CORE_FACTS.filter((f) => CORE[f] === 'end' && NOT_HELD[f] === undefined), ...N_FACTS.filter((f) => ['end', 'endLoud', 'endOrFailedStart'].includes(NEIGHBOURS[f].klass))]
const HOLES: Hole[] = [
  // (H2 flipped by S2.6: at the grace the killed process is gone by the process table, and the session ends there.)
  { id: 'H10', fact: 'agentRunFolders', kinds: /./, endings: /^P7\.[23]$/, point: /^graced$/, why: 'a killed agent run\'s folder entry has no grace (part 1)' },
  // (H1 flipped by S2.6: a Switch to another kind; the old run's stale exit lets go of the keys still its own, the
  // KEYED facts below, which the next kind does not take again.)
]
const holeAt = (kind: string, ending: string, point: string, fact: string): Hole | undefined =>
  HOLES.find((x) => x.fact === fact && x.point.test(point) && x.kinds.test(kind) && x.endings.test(ending))

const seenHeld = new Set<string>()
const holesSeen = new Set<Hole>()
const byCall = new Set<string>()
const viaCall = (row: string): void => { byCall.add(row) }
const checked = { byState: new Set<string>(), cells: 0, declared: new Set<string>() }
const rowsMet = new Set<string>()
const ROWS = [
  'P4.2: the parked start lands and ends no session', 'P5: the cancelled start\'s parked end runs once', 'P5 fresh: a cancelled fresh start tells the tab',
  'P6: the failed respawn leaves the old run to its exit', 'P8: the run a write error ended: its exit is the session\'s end', 'P9: a tab with no agent run in the folder is not ended',
  'partner: its main is untouched', 'take-over: a kept session taken over is a run', 'served: a served session holds no run',
  'served: a take-over keeps the served token\'s events', 'served: a close unserves it', 'kept for an update: a sweep leaves its files',
  'late latch: an old flow\'s arm after a Restart arms nothing',
  'inbox: a renderer kill ends the tab\'s session in the decision inbox', 'inbox: the session\'s end ends it too',
  'keptByRestart: a Restart\'s kill keeps the target, the next spawn lets go of it', 'keptByRestart: a close drops it', 'keptByRestart: the session\'s end leaves it',
  'Ask on Claude Code: no Watchdog', 'sign-in tab: counted as its provider in use',
]

interface Keys { runs: unknown[]; leases: unknown[]; conversations: string[]; cannot: Partial<Record<Fact, string>> }
function snap(id: string, keys: Keys): Snap {
  const raw = sessionStoresForTest(id, { runs: keys.runs, leases: keys.leases, conversations: keys.conversations } as never) as Snap
  const s = {} as Snap
  for (const f of CORE_FACTS) {
    const why = keys.cannot[f]
    if (why) {
      expect(raw[f], `${f} is declared unholdable here (${why}), so it must have no key`).toBeNull()
      checked.declared.add(`${f}: ${why}`)
      s[f] = false
      continue
    }
    expect(raw[f], `the reader cannot answer ${f}`).not.toBeNull()
    s[f] = raw[f]
    if (raw[f]) seenHeld.add(f)
  }
  for (const f of N_FACTS) {
    const v = NEIGHBOURS[f].read(id)
    expect(typeof v, `the reader cannot answer ${f}`).toBe('boolean')
    s[f] = v
    if (v) seenHeld.add(f)
  }
  // S2.9: stored means held, and a tab that never used a held thing holds no row of it.
  const holds: string[] = heldRows(id)
  const used = usedRows.get(id) ?? new Set<string>()
  usedRows.set(id, used)
  for (const [row, facts] of HELD_FACTS) {
    const held = holds.includes(row)
    s[`held ${row}`] = held
    if (facts.some((f) => s[f])) {
      expect(held, `${facts.join(', ')}: stored, so the tab holds row ${row} (stored means held)`).toBe(true)
      used.add(row)
      heldChecked.storedHeld++
    } else if (!used.has(row)) {
      expect(held, `${facts.join(', ')}: never used by this tab, so it holds no row ${row}`).toBe(false)
      heldChecked.unusedNotHeld++
    }
  }
  expect(isSessionWritable(id), 'isSessionWritable').toBe(s.ptySessions)
  expect(isSessionLiveOrStarting(id), 'isSessionLiveOrStarting').toBe(s.ptySessions === true || s.refreshWaitSpawns === true)
  expect(getActivePtySessionIds().includes(id), 'getActivePtySessionIds').toBe(s.ptySessions)
  const live = isPtySessionLive(id)
  expect(live, 'isPtySessionLive against the reader').toBe(s.livePtySessions)
  expect(h.marks.get(id) === true, 'isPtySessionLive against the calls that set the live mark').toBe(live)
  return s
}

function expectLedger(kind: string, ending: string, point: string, before: Snap, now: Snap, at: At): void {
  checked.cells++
  for (const f of [...CORE_FACTS, ...N_FACTS]) {
    const klass = (CORE as Record<string, Klass>)[f] ?? NEIGHBOURS[f].klass
    const label = `${kind} ${ending} ${point}: ${f} (${klass})`
    const hole = holeAt(kind, ending, point, f)
    const released = releases(klass, at, before) || (at.fired.has('mintUndone') && (MINT_UNDONE as string[]).includes(f))
    if (released) {
      if (hole) {
        if (before[f]) { expect(now[f], `${label} is hole ${hole.id}: still held`).toBe(true); holesSeen.add(hole) }
      } else {
        expect(now[f], `${label} must be let go`).toBe(false)
        if (before[f] && (NEIGHBOURS[f]?.how ?? 'state') === 'state') checked.byState.add(f)
        if (before[f] && NEIGHBOURS[f]?.how === 'call') viaCall(`released through a stand-in: ${f}`)
      }
    } else if (before[f]) {
      expect(now[f], `${label} must survive this ending`).toBe(true)
    }
  }
  // S2.9: after a held row's walk, nothing is held under it.
  for (const [row, facts] of HELD_FACTS) {
    if (!releases(NEIGHBOURS[facts[0]].klass, at, before) || facts.some((f) => holeAt(kind, ending, point, f))) continue
    expect(now[`held ${row}`], `${kind} ${ending} ${point}: row ${row} was walked, so nothing is held under it`).toBe(false)
    heldChecked.walkedNotHeld++
  }
}

// ---------------------------------------------------------------------------
// The harness (part 1's, with the neighbours real).
// ---------------------------------------------------------------------------

const mainFrame = {}
const win = { webContents: { mainFrame, send: (ch: string, d: unknown) => { h.sent.push([ch, d]) } }, isDestroyed: () => false } as never
const fromWindow = { sender: (win as { webContents: unknown }).webContents, senderFrame: mainFrame }
/** The window a browser pane's view is attached to (webview-manager.ts attachPaneView). */
const paneWindow = { contentView: { addChildView() {}, removeChildView() {} }, webContents: { send() {} }, isDestroyed: () => false } as never
let killHandler: (...a: unknown[]) => unknown
const ipcKill = (id: string, reason?: 'restart'): void => { killHandler({}, id, reason) }
let project = ''
let markerTurn: ((sessionId: string, event: string) => void) | null = null

function registerStandIns(): void {
  composeProviders()
  const real = PROVIDER_IDS.map((id) => tryGetProviderPackage(id)!)
  _resetProviderRegistryForTest()
  for (const pkg of real) {
    const own: Record<string, unknown> = pkg.id === DEFAULT_PROVIDER_ID
      ? {
        resolveBinary: () => ({ cmd: 'claude', args: [] }), buildSpawnCommand: () => ({ cmd: 'stand-in-shell', args: [], env: {} }),
        ingestSessionTelemetry: (sessionId: string) => { h.telemetryOpen.add(sessionId); return { stop() { h.telemetryOpen.delete(sessionId) } } },
      }
      : {
        resolveBinary: () => ({ cmd: 'stand-in-agent', args: [] }),
        prepareSessionHooks: (sid: string) => ({ hookFile: path.join(h.root, 'hooks', sid, 'hook.json'), dispose() {} }),
        // A kept session's hook file, written again for its serving (a stand-in: nothing is written).
        rewriteSessionHooks: (folder: string) => ({ hookFile: path.join(folder, 'hook.json'), dispose() {} }),
        buildSpawnCommand: (o: Record<string, unknown>) => ({
          cmd: 'stand-in-agent', args: [], env: { ...((o.realmLaunch as { env?: Record<string, string> } | undefined)?.env ?? {}) },
          hooksInstalled: !!o[named('{w}Hooks')], resumeId: RESUMED,
        }),
        ingestSessionTelemetry: (sessionId: string, o: { onClaim?: (c: unknown) => void; onRollout?: (r: unknown) => void }) => {
          o.onClaim?.({ id: claimedFor(sessionId), cwd: project, certain: false, exact: true })
          o.onRollout?.({ path: path.join(h.root, 'realm', 'sessions', 'claimed.jsonl'), sessionsDir: path.join(h.root, 'realm', 'sessions') })
          h.telemetryOpen.add(sessionId)
          return { stop() { h.telemetryOpen.delete(sessionId) }, noteExactRollout: (p: string) => (p.endsWith('taken.jsonl') ? { path: p } : null) }
        },
      }
    const session = Object.assign(Object.create(Object.getPrototypeOf(pkg.session) as object), pkg.session, own)
    registerProviderPackage({ ...pkg, session, capabilities: { ...pkg.capabilities, 'session.launch': { state: 'supported' } } } as never)
  }
}

interface Run { keys: Keys; leaseReleases?(): number; exit(): void | Promise<void>; stand: StandIn }
interface Kind {
  name: string
  options(): Record<string, unknown>
  start(id: string): Run | Promise<Run>
  /** What it holds before every ending: part 1's facts and the neighbours it acquires itself. */
  holds: string[]
  /** It runs on the test's account (a profile refresh can park its respawn: P4.2). */
  onAccount: boolean
  /** It is an agent run (endAgentRunsInFolder ends it: P9). */
  agent: boolean
  /** Legacy SSH: node-pty runs ssh (part 1's kinds), on a Linux host's terms. */
  ssh?: boolean
  /** The second provider's launch on this computer (it mints its own gateway token, and is offered the default's review). */
  second?: boolean
  /** What it never holds, asserted before every ending. */
  lacks?: string[]
  /** The provider it counts as in use (countUnleasedAgentSessions), and how many. */
  inUse?: { provider: string; count: number }
}
const lease = () => ({ id: 1, accountId: 'acct-ledger', providerId: SECOND, kind: 'session', ownerId: 'ledger', released: false, releases: 0, release() { this.releases++ } })
const lastRun = (): StandIn => h.runs[h.runs.length - 1]
/** A start that waits (the project gate's answer) has its process; when it has not, what the window was told says why. */
const started = (id: string): Promise<void> => vi.waitFor(() => {
  if (!isSessionWritable(id)) throw new Error(`${id} has not started; the window was told: ${JSON.stringify(h.sent.filter(([ch]) => ch.endsWith(id)).slice(-4)).slice(0, 600)}; other programs: ${h.otherChildren.join(', ')}`)
}, { interval: 1, timeout: 3000 })
const NO_LEASE = 'its launch takes no account lease: only the second provider\'s launch on this computer does'
const NO_CLAIM = 'its watcher claims no conversation: only the second provider\'s launch on this computer does'
const RUN_KEYS = (stand: StandIn): Keys => ({ runs: [stand.handle], leases: [], conversations: [], cannot: { takenLeases: NO_LEASE, uncertainConversations: NO_CLAIM } })
const WATCHED = { watchdog: { enabled: true } }

/** The kinds, on this computer through node-pty: part 1's three (driven again for the neighbours) and the four part 2 adds. */
function kinds(): Kind[] {
  const claude = (name: string, extra: Record<string, unknown>, holds: string[]): Kind => ({
    name, onAccount: true, agent: true,
    holds: ['ptySessions', 'agentRunFolders', 'launchPendingSessions', 'pendingWrites', 'recentWrites', 'claudeFolders', 'claudeTranscripts', 'livePtySessions', 'sessionMeta', 'notIndexedSessions',
      'directory launchProvider', 'identity bySession', 'identity profileBySession', 'identity watched', 'identity captured', 'resume readableRuns', ...holds],
    options: () => ({ cwd: project, provider: DEFAULT_PROVIDER_ID, profileId: PROFILE, ...extra }),
    async start(id) {
      h.settings = { loggingEnabled: false, ...WATCHED }
      // On the test's account: its start waits for the project gate (pty-manager.ts deferSpawnUntil).
      spawnPty(win, id, this.options() as never)
      await started(id)
      const stand = lastRun()
      writePty(id, 'hello\r')
      pm.routeHookTranscriptPath(id, path.join(os.homedir(), '.claude', 'projects', 'ledger-project', `${CLAUDE_RESUMED}.jsonl`), { attribute() {}, bind() {} })
      return { keys: RUN_KEYS(stand), exit: () => stand.exit(0), stand }
    },
  })
  const terminal = (name: string, extra: Record<string, unknown>, holds: string[]): Kind => ({
    name, onAccount: true, agent: false,
    holds: ['ptySessions', 'launchPendingSessions', 'pendingWrites', 'recentWrites', 'shellOnlyProfileHolds', 'livePtySessions', 'sessionMeta', 'profile refs', 'resume readableRuns', ...holds],
    options: () => ({ cwd: project, shellOnly: true, plainTerminal: true, profileId: PROFILE, ...extra }),
    async start(id) {
      h.settings = { ...WATCHED }
      spawnPty(win, id, this.options() as never)
      await started(id)
      const stand = lastRun()
      writePty(id, 'ls\r')
      return { keys: RUN_KEYS(stand), exit: () => stand.exit(0), stand }
    },
  })
  const second = (name: string, extra: Record<string, unknown>, holds: string[]): Kind => ({
    name, onAccount: false, agent: true, second: true,
    holds: ['ptySessions', 'agentRunFolders', 'launchLeases', 'takenLeases', 'telemetrySources', 'hookFiles', 'hookedLaunches', 'hooksHeard', 'gatewayTokens', 'resumedById', 'refusedHookLogged',
      'lastHookRollout', 'folderSpellings', 'keptConversations', 'contextRollouts', 'uncertainConversations', 'livePtySessions', 'sessionMeta', 'notIndexedSessions',
      'directory launchProvider', 'gateway secrets', 'telemetry watcher', 'log binder run', ...holds],
    options: () => ({ cwd: project, provider: SECOND, ...extra, [named('{w}Launch')]: { lease: lease(), executable: path.join(h.root, 'bin', 'agent'), env: { PATH: '/usr/bin' }, sessionsDir: path.join(h.root, 'realm', 'sessions') } }),
    start(id) {
      h.settings = { loggingEnabled: false, ...WATCHED }
      const opts = this.options()
      spawnPty(win, id, opts as never)
      const stand = lastRun()
      const heard = pmExport<(sid: string, p: string) => boolean>('note{W}HookTranscript')
      heard(id, path.join(h.root, 'elsewhere', 'refused.jsonl'))
      heard(id, path.join(h.root, 'realm', 'sessions', 'taken.jsonl'))
      const held = (opts[named('{w}Launch')] as { lease: ReturnType<typeof lease> }).lease
      return { keys: { runs: [stand.handle], leases: [held], conversations: [claimedFor(id)], cannot: {} }, exit: () => stand.exit(0), leaseReleases: () => held.releases, stand }
    },
  })
  /** Legacy SSH (node-pty runs ssh), part 1's three (teardown-ledger.test.ts sshKinds): Claude Code set up inside a
   *  container on its host, the same left running in tmux, and a terminal whose End was sent. */
  const ssh = (name: string, holds: string[], options: Record<string, unknown>, go: (id: string, stand: StandIn) => void): Kind => ({
    name, onAccount: false, agent: false, ssh: true,
    holds: ['ptySessions', 'sshNonceBySession', 'sshFlows', 'sshTargetBySession', 'livePtySessions', 'sessionMeta', ...holds],
    options: () => options,
    start(id) {
      h.settings = { ...WATCHED }
      spawnPty(win, id, this.options() as never)
      const stand = lastRun()
      go(id, stand)
      return { keys: RUN_KEYS(stand), exit: () => stand.exit(0), stand }
    },
  })
  const SSH = { username: 'dev', host: 'box.example.com', port: 2222, remotePath: '~' }
  return [
    terminal('terminal', {}, []),
    claude('Claude Code', {}, ['watchdog entries']),
    second('Ask on the second provider', { isAsk: true }, ['askSessions']),
    // Ask Conductor on the default provider: no Watchdog (an Ask surface never grows one).
    { ...claude('Ask on Claude Code', { isAsk: true }, []), lacks: ['watchdog entries'] },
    // A sign-in tab: a terminal that starts the provider's CLI to sign in, on its account; it counts as that provider in use.
    { ...terminal('sign-in tab', { localAccountSignIn: true, plainTerminal: undefined }, []), inUse: { provider: DEFAULT_PROVIDER_ID, count: 1 } },
    // A partner terminal: its own record, under `<id>-partner`.
    terminal('partner terminal', {}, []),
    // The second provider's own tab (not Ask).
    { ...second('second provider', {}, []), lacks: ['askSessions'] },
    ssh('ssh Claude Code', ['sshEntryNonceBySession', 'sshOscBuffers', 'sshSetupTargetBySession'], { ssh: { ...SSH, runtime: { type: 'container', engine: 'docker', container: 'ledger-test' } } }, (id, stand) => {
      stand.feed('dev@host:~$ ')
      getSshFlow(id)!.runPostCommand()
      vi.advanceTimersByTime(201)
      const nonce = pm._getSshEntryNonceForTest(id)!
      stand.feed(`${entrySentinel(nonce, 'IN')}\r\nroot@0a1b2c3d4e5f:/# `)
      getSshFlow(id)!.launchClaude()
      stand.feed(`${entrySentinel(nonce, 'HERE')}\r\n`)
      vi.advanceTimersByTime(301)
      // A read that ends inside a sentinel's opening: held for the next.
      stand.feed('ok \x1b]9999;')
    }),
    ssh('ssh Claude Code left running in tmux', ['sshSetupTargetBySession', 'sshTmuxWrappedBySession'], { ssh: SSH }, (id, stand) => {
      getSshFlow(id)!.launchClaude()
      vi.advanceTimersByTime(300)
      stand.feed(`setup ok ${pm._getSshNonceForTest(id)} tmux=path\r\n`)
      vi.advanceTimersByTime(1800)
    }),
    { ...ssh('ssh terminal', ['sshOscBuffers', 'endDispatchedBySession'], { ssh: SSH, shellOnly: true }, (id, stand) => {
      stand.feed('dev@host:~$ \x1b]9999;')
      // Its End was sent (the remote session ended over a second connection).
      void pm.endSshRemote(id)
    }), inUse: { provider: DEFAULT_PROVIDER_ID, count: 0 } },
  ]
}

const sid = (() => { let seq = 0; return (k: number, ending: string): string => `ledgerb${String(k).padStart(2, '0')}${ending.replace(/\./g, '')}${String(++seq).padStart(8, '0')}`.slice(0, 24) })()
const tabId = (kind: Kind, base: string): string => (kind.name === 'partner terminal' ? `${base}-partner` : base)

/** What the neighbours hold that the kind does not acquire itself: each taken through the neighbour's own door, for this id. */
function seedNeighbours(id: string, kind: Kind, ending: string): string[] {
  const seeded: string[] = []
  const take = (fact: string, go: () => void): void => { go(); seeded.push(fact) }
  // (An SSH tab's output ends inside an OSC opening again, as its start left it: the SSH kinds hold that buffer.)
  take('integrity count', () => { lastRun().feed(kind.ssh ? 'ok \x1b]9999;' : 'ok\r\n') })
  take('integrity sessions', () => {})
  take('gateway buffers', () => { (h.gateway as { seedBuffers(m: Map<string, unknown[]>): void }).seedBuffers(new Map([[id, [{ ts: Date.now(), sessionId: id, event: 'Notification', payload: {} }]]])) })
  if (!kind.second) take('gateway secrets', () => { (h.gateway as { registerSession(id: string): string }).registerSession(id) })
  take('mcp sessionRecords', () => { recordHeldToolSession(id, DEFAULT_PROVIDER_ID as never) })
  // Each session is offered the OTHER provider's review: the second provider's session the default's, any other the second's.
  if (kind.second) take('mcp review opt-in', () => { registerClaudeReviewSession(id, project) })
  else take('mcp second review opt-in', () => { mcp[named('register{W}ReviewSession')](id, project) })
  take('mcp sessionCwds', () => {})
  take('name pendingNames', () => { rememberSessionName(id, 'ledger tab') })
  take('effort lastBySession', () => { emitEffort({ event: 'UserPromptSubmit', sessionId: id, payload: { effort: { level: 'high' } } } as never) })
  take('background mainTranscriptBySession', () => { noteSessionStart(id, path.join(project, 'main.jsonl')) })
  take('background depthBySession', () => { noteSubagentStart(id) })
  take('background toolDepthBySession', () => { noteBackgroundToolStart(id) })
  take('background namesAgentsBySession', () => { isBackgroundContext(id, undefined, { agentId: 'ledger-agent' }) })
  take('input pasteQueues', () => { pasteEnvelope(id, 'x'.repeat(40)) })
  // A marker written with its turn closed waits for its write's answer; with the turn open the queue holds them, and past its
  // cap one is kept to hand on again at the turn's end; one for Claude Code's prompt waits in its typing chain.
  take('markers awaiting', () => { deliverCanvasMarker(id, 'ledger marker 0', 'canvas-ledger') })
  take('markers queue', () => { markerTurn?.(id, 'UserPromptSubmit'); deliverCanvasMarker(id, 'ledger marker 1', 'canvas-ledger') })
  take('markers again', () => { for (let i = 2; i <= 34; i++) deliverCanvasMarker(id, `ledger marker ${i}`, 'canvas-ledger') })
  // The main agent's UserPromptSubmit above is a hook event of its own: the session is heard (the ledger's wiring gives no run check).
  take('markers heard', () => {})
  take('markers typing chain', () => { queueClaudeMarkerLine(id, 'ledger typed marker', () => true, 'canvas-ledger') })
  take('canvas spawnInfo', () => { noteSessionSpawnForCanvas(id, { cwd: project }) })
  take('canvas uatRootsBySession', () => { registerCanvasUatRoot(id, project) })
  take('canvas designatedRootsBySession', () => { designateCanvasWorktreeRoot(id, path.join(project, 'worktree')) })
  take('canvas rootRefusalBySession', () => { setCanvasRootRefusal(id, 'ledger refusal') })
  take('canvas guidance', () => { guidance[named('note{W}SessionGuidance')](id, guidance[named('{w}GuidanceNotStaged')]()) })
  take('canvas lastCaptureAt', () => { claimCaptureSlot(id) })
  take('review usage', () => { reviewUsage.recordReview(id, { inputTokens: 1, outputTokens: 1, rateLimit: null }) })
  take('vision sessions', () => {})
  // The restored-tabs message the renderer sends at its start (pty:kill's and the remote helper's marks).
  take('pty:kill restoredTabsNotStarted', () => { handlers.get(IPC.PTY_TABS_RESTORED)!(fromWindow, [{ id, tmuxConfigId: 'ledgerconfig1' }]) })
  take('remote restoredTabs', () => {})
  take('remote todayTabs', () => {})
  // The tab's browser pane opens its view (the webview:open handler's own call).
  take('browser views', () => { void openWebview(paneWindow, id, 'https://example.com/', { x: 0, y: 0, width: 100, height: 100 }) })
  // A Switch account on a conversation arms its carry; the transcript the tab then reports is its last id and its account's.
  take('carry accounts', () => { noteLocalClaudeLaunch(id, { account: PROFILE, resumes: null }) })
  take('carry armed', () => { noteLocalClaudeLaunch(id, { account: 'ledgerprofile02', resumes: CLAUDE_RESUMED }) })
  take('carry lastId', () => { noteLocalClaudeTranscript(id, path.join(h.root, 'projects', 'ledger-project', `${claimedFor(id)}.jsonl`)) })
  take('carry ranOn', () => {})
  // The status line's file for the session (the CLI's status line writes it), and an SSH sentinel's line not ended yet.
  take('status file', () => { fs.mkdirSync(path.dirname(statusFile(id)), { recursive: true }); fs.writeFileSync(statusFile(id), '{}') })
  take('ssh line buffers', () => { bufferSshLine(id, 'arch', 'x86_') })
  // The attention source's marks for a turn, through its own door (attention-source.ts routeAttentionEvent, from the hook
  // stream; S2.9: its door says what the tab holds). A turn's end arms the idle mark and ends the approval and its call,
  // and an approval or a call stops a pending mark, so a tab holds one or the other: the idle mark at every other ending,
  // the approval with its open call at the rest. Its timer is an hour long, as the mark this seed set by hand had.
  const attention = { [named('is{W}Session')]: () => true, push: () => {}, setTimer: (cb: () => void) => setTimeout(cb, 3_600_000) }
  const turn = (event: string): void => { routeAttentionEvent({ event, sessionId: id, ts: Date.now(), payload: {} } as never, attention as never) }
  if (ENDINGS.indexOf(ending as Ending) % 2 === 0) take('second idle marks', () => { turn('Stop') })
  else { take('second pending approvals', () => { turn('PermissionRequest') }); take('second open calls', () => { turn('PreToolUse') }) }
  // The transcript binder's run of the session (its registerRun, gated on the log supervisor, which is off here). For the
  // Switch to another kind (P4.1x) it is stood in as a logged run's registration is made, with its claim (S2.6 H1:
  // pty-manager.ts takes the binder's run as a key), so the old run's stale exit lets it go; the endings that respawn the
  // same kind keep the plain stand-in, as their next run, logged, would claim it again.
  take('transcript binder run', () => {
    if (ending === 'P4.1x') takeKey(id, 'binderRun', () => { h.binderOpen.add(id) }, () => (h.binder as { endRun(id: string): void }).endRun(id))
    else h.binderOpen.add(id)
  })
  return seeded
}

type Ending = 'P1' | 'P2' | 'P3.1' | 'P3.2' | 'P3.3' | 'P4.1' | 'P4.1x' | 'P4.2' | 'P5' | 'P6' | 'P7.1' | 'P7.2' | 'P7.3' | 'P8' | 'P9'
const ENDINGS: Ending[] = ['P1', 'P2', 'P3.1', 'P3.2', 'P3.3', 'P4.1', 'P4.1x', 'P4.2', 'P5', 'P6', 'P7.1', 'P7.2', 'P7.3', 'P8', 'P9']
const GRACE = 6_000

async function drive(kind: Kind, kindNo: number, ending: Ending): Promise<void> {
  const id = tabId(kind, sid(kindNo, ending))
  h.tabCalls.length = 0
  const run = await kind.start(id)
  const keys = run.keys
  const seeded = seedNeighbours(id, kind, ending)
  let before = snap(id, keys)
  for (const f of [...kind.holds, ...seeded]) expect(before[f], `${kind.name} holds ${f} before ${ending}`).toBe(true)
  for (const f of kind.lacks ?? []) expect(before[f], `${kind.name} never holds ${f}`).toBe(false)
  if (kind.lacks?.includes('watchdog entries')) rowsMet.add('Ask on Claude Code: no Watchdog')
  if (kind.inUse) {
    expect(pm.countUnleasedAgentSessions(kind.inUse.provider), `${kind.name}: counted as ${kind.inUse.provider} in use`).toBe(kind.inUse.count)
    if (kind.inUse.count > 0) { rowsMet.add('sign-in tab: counted as its provider in use'); viaCall('sign-in tab: countUnleasedAgentSessions') }
  }
  const at = (fired: Point[], o: Partial<At> = {}): At => ({ fired: new Set(fired), close: false, t1: false, ...o })
  const exited = async (): Promise<void> => { await run.exit() }
  const exitSent = (): unknown[] => h.sent.filter(([ch]) => ch === `pty:exit:${id}`).map(([, d]) => d)
  switch (ending) {
    case 'P1': {
      await exited()
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['gone', 'end']))
      break
    }
    case 'P2': {
      ipcKill(id)
      expectLedger(kind.name, ending, 'killed', before, snap(id, keys), at(['kill'], { close: true, t1: true }))
      await exited()
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['kill', 'gone', 'end'], { close: true, t1: true }))
      break
    }
    case 'P3.1':
    case 'P4.1':
    case 'P4.1x': {
      // P3.1: a Restart, the old exit after the new process. P4.1: a Switch account, the spawn straight through (no renderer
      // kill, no T1). P4.1x: the same Switch, to another kind (the Claude Code tab becomes a terminal): the old run's stale
      // exit lets go of the keys still its own (H1, closed by S2.6), and leaves the rest as after the respawn.
      if (ending === 'P3.1') ipcKill(id, 'restart')
      const nextKind = ending === 'P4.1x' ? kinds()[0] : kind
      if (ending === 'P4.1x') { spawnPty(win, id, nextKind.options() as never); await started(id) } else await kind.start(id)
      const nowKeys: Keys = { ...RUN_KEYS(lastRun()), leases: keys.leases, conversations: keys.conversations, cannot: keys.cannot }
      const respawned = snap(id, nowKeys)
      await exited()
      const stale = snap(id, nowKeys)
      for (const f of [...CORE_FACTS, ...N_FACTS]) {
        if ((CORE as Record<string, Klass>)[f] === 'gone') continue
        const hole = holeAt(kind.name, ending, 'stale', f)
        if (hole && before[f]) { expect(stale[f], `${kind.name} ${ending} stale: ${f} is hole ${hole.id}: still held`).toBe(true); holesSeen.add(hole); continue }
        if (ending === 'P4.1x' && KEYED.includes(f) && before[f]) { expect(stale[f], `${kind.name} P4.1x stale: ${f} is a key the old run still held: let go of (S2.6 H1)`).toBe(false); continue }
        expect(stale[f], `${kind.name} ${ending} stale: ${f} reads as after the respawn`).toBe(respawned[f])
      }
      // A Switch has no renderer kill: no T1, so the tab's own marks stay.
      if (ending !== 'P3.1') {
        for (const f of N_FACTS.filter((n) => NEIGHBOURS[n].klass === 'close')) if (before[f]) expect(stale[f], `${kind.name} ${ending}: ${f} (close) survives a Switch`).toBe(true)
        expect(h.tabCalls, 'a Switch closes no tab').toEqual([])
        viaCall('a Switch never closes a tab (T1)')
      }
      expect(exitSent(), `${kind.name} ${ending}: a stale exit tells the tab nothing`).toEqual([])
      checked.cells++
      break
    }
    case 'P3.2': {
      ipcKill(id, 'restart')
      expectLedger(kind.name, ending, 'killed', before, snap(id, keys), at(['kill'], { t1: true }))
      await exited()
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['kill', 'gone', 'end'], { t1: true, quiet: true }))
      break
    }
    case 'P3.3': {
      ipcKill(id, 'restart')
      const options = kind.options()
      const prep = beginSpawnPreparation(win, id, options.shellOnly ? null : ((options.provider ?? DEFAULT_PROVIDER_ID) as never))
      await exited()
      expectLedger(kind.name, ending, 'parked', before, snap(id, keys), at(['kill', 'gone'], { t1: true }))
      prep.spawn(kind.options() as never)
      await started(id)
      const landed = snap(id, keys)
      expect(landed.refreshWaitSpawns, `${kind.name} P3.3: the start landed`).toBe(false)
      for (const f of END_FACTS) if (before[f]) expect(landed[f], `${kind.name} P3.3 landed: ${f} survives the landing`).toBe(true)
      checked.cells++
      break
    }
    case 'P4.2': {
      expect(kind.onAccount, `${kind.name} P4.2 is driven only on an account (NOT_DRIVEN)`).toBe(true)
      // A Switch account onto an account whose token the usage page is refreshing: the respawn parks (pty-manager.ts deferSpawnUntil).
      let settle!: () => void
      noteProfileRefreshInFlight(PROFILE, new Promise<void>((r) => { settle = r }))
      spawnPty(win, id, kind.options() as never)
      await exited()
      const parked = snap(id, keys)
      expect(parked.refreshWaitSpawns, `${kind.name} P4.2: the start is parked`).toBe(true)
      expectLedger(kind.name, ending, 'parked', before, parked, at(['kill', 'gone'], { parked: true }))
      settle()
      await started(id)
      const landed = snap(id, keys)
      // The deferral's own release of the pending start (pty-manager.ts deferSpawnUntil's clearPendingStart), proved by
      // state: had it stayed, the landing spawn's own kill would cancel it and run the parked end.
      expect(landed.refreshWaitSpawns, `${kind.name} P4.2: the start landed`).toBe(false)
      for (const f of ['livePtySessions', 'sessionMeta', 'name pendingNames', 'canvas spawnInfo', 'review usage']) if (before[f]) expect(landed[f], `${kind.name} P4.2 landed: ${f} survives the landing`).toBe(true)
      expect(exitSent(), `${kind.name} P4.2: the landing ends no session`).toEqual([])
      checked.byState.add('refreshWaitSpawns')
      rowsMet.add('P4.2: the parked start lands and ends no session')
      checked.cells++
      break
    }
    case 'P5': {
      // A Restart's kill, a start pending, the old exit parked on it; then the tab is closed while the start is pending.
      ipcKill(id, 'restart')
      const options = kind.options()
      const prep = beginSpawnPreparation(win, id, options.shellOnly ? null : ((options.provider ?? DEFAULT_PROVIDER_ID) as never))
      await exited()
      expectLedger(kind.name, ending, 'parked', before, snap(id, keys), at(['kill', 'gone'], { t1: true }))
      ipcKill(id)
      expect(prep.current, 'the close cancelled the pending start').toBe(false)
      expectLedger(kind.name, ending, 'closed', before, snap(id, keys), at(['kill', 'gone', 'end', 'cancel'], { close: true, t1: true }))
      expect(exitSent(), `${kind.name} P5: the parked end tells the tab once`).toHaveLength(1)
      rowsMet.add('P5: the cancelled start\'s parked end runs once')
      viaCall('P5: the parked end tells the tab once')
      break
    }
    case 'P6': {
      // A respawn whose terminal cannot be started. Its own kill ends the old run first. A start on the test's account waits
      // for the project gate, so its spawn fails there (deferSpawnUntil's failWithoutPty: the old process has still to report
      // its end, so no exit is sent from there); any other throws at once.
      h.failSpawn = true
      h.spawnFailures = 0
      const deferred = kind.options().profileId !== undefined
      if (deferred) {
        spawnPty(win, id, kind.options() as never)
        await vi.waitFor(() => { if (h.spawnFailures === 0) throw new Error('the deferred spawn has not run') }, { interval: 1, timeout: 3000 })
        await vi.advanceTimersByTimeAsync(0)
      } else {
        expect(() => spawnPty(win, id, kind.options() as never)).toThrow()
      }
      h.failSpawn = false
      const minted = !deferred && before.gatewayTokens === true
      // A deferred start that fails with no process lets go of the tab's canvas link (pty-manager.ts failWithoutPty).
      expectLedger(kind.name, ending, 'failed', before, snap(id, keys), at(deferred ? ['kill', 'startFailed'] : minted ? ['kill', 'mintUndone'] : ['kill']))
      expect(exitSent(), `${kind.name} P6: the failed spawn sends no exit while the old process runs`).toEqual([])
      await exited()
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['kill', 'gone', 'end', ...(minted ? ['mintUndone' as const] : [])]))
      expect(exitSent(), `${kind.name} P6: the old run's exit ends the session`).toHaveLength(1)
      rowsMet.add('P6: the failed respawn leaves the old run to its exit')
      viaCall('P6: the old run\'s exit tells the tab')
      break
    }
    case 'P7.1': {
      const quit = gracefulExitAllPty(5_000)
      await exited()
      await quit
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['gone', 'end']))
      expect(h.tabCalls, 'a quit never closes a tab').toEqual([])
      break
    }
    case 'P7.2':
    case 'P7.3': {
      if (ending === 'P7.2') {
        const quit = gracefulExitAllPty(100)
        await vi.advanceTimersByTimeAsync(100)
        await quit
      } else {
        killAllPty()
      }
      expectLedger(kind.name, ending, 'killed', before, snap(id, keys), at(['kill', 'sweep']))
      await vi.advanceTimersByTimeAsync(GRACE)
      expect(keys.runs.every((r) => processGone((r as { pid: number }).pid)), `${kind.name} ${ending}: at the grace the killed process is gone`).toBe(true)
      expectLedger(kind.name, ending, 'graced', before, snap(id, keys), at(['kill', 'sweep', 'grace']))
      await exited()
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['kill', 'sweep', 'grace', 'gone', 'end']))
      expect(h.tabCalls, 'a sweep never closes a tab').toEqual([])
      viaCall('a quit or a sweep never closes a tab (T1)')
      break
    }
    case 'P8': {
      // A write error (a pipe that broke): the run ends as a kill with no reason does (S2.6 H4: endRun with `io`; before it,
      // the run entry was dropped and the process left running).
      // The launch line's hold ends first (300 ms), so the write reaches the process; what the hold kept is let go
      // by its own rule, and the ledger is read from there.
      await vi.advanceTimersByTimeAsync(301)
      before = snap(id, keys)
      run.stand.failWith = 'EPIPE'
      writePty(id, 'after the break\r')
      expectLedger(kind.name, ending, 'io-ended', before, snap(id, keys), at(['kill']))
      expect(run.stand.kills, 'a write error kills the process, once').toBe(1)
      await exited()
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['kill', 'gone', 'end']))
      expect(exitSent(), `${kind.name} P8: the run a write error ended: its exit is the session's end`).toHaveLength(1)
      rowsMet.add('P8: the run a write error ended: its exit is the session\'s end')
      viaCall('P8: the run a write error ended: its exit tells the tab')
      break
    }
    case 'P9': {
      // The help folder is rebuilt: every agent run in it is ended (a kill with no reason) and waited for.
      const ending9 = endAgentRunsInFolder(project, 1_000)
      if (!kind.agent) {
        expect(await ending9, 'nothing runs in the folder to wait for').toBe(true)
        expectLedger(kind.name, ending, 'untouched', before, snap(id, keys), at([]))
        rowsMet.add('P9: a tab with no agent run in the folder is not ended')
        break
      }
      expectLedger(kind.name, ending, 'killed', before, snap(id, keys), at(['kill']))
      await exited()
      expect(await ending9, 'the run ended within the bound').toBe(true)
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['kill', 'gone', 'end']))
      break
    }
  }
}

beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'teardown-ledger-b-')))
  // The project folder is outside the app's data folder (h.root): a canvas root inside it is refused (canvas-store.ts canvasRootCheck).
  project = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'teardown-ledger-b-project-')))
  for (const d of [path.join(project, 'worktree'), path.join(h.root, 'profiles', PROFILE), path.join(h.root, 'bin'), path.join(h.root, 'home', '.claude')]) fs.mkdirSync(d, { recursive: true })
  watchdog = new WatchdogManager({ getWindow: () => null, isSessionAlive: () => true, send: () => {} } as never)
  setWatchdogManagerForTest(watchdog)
  integrity = new PtyIntegrityMonitor({ emit: () => {}, emitDebounceMs: 0 })
  setPtyIntegrityMonitor(integrity)
  carries = makeLocalJournalCarries(() => path.join(h.root, 'projects'))
  _setLocalJournalCarriesForTest(carries)
  startCanvasMarkerQueue({ write: () => new Promise(() => {}), subscribe: (cb: (sessionId: string, event: string) => void) => { markerTurn = cb } } as never)
  registerPtyHandlers(() => win)
  killHandler = handlers.get('pty:kill')!
  registerStandIns()
  logBinders[named('set{W}LogBinder')](logBinder)
})
afterAll(() => {
  logBinders[named('set{W}LogBinder')](null)
  setSessionHelper(null)
  setWatchdogManagerForTest(null)
  setPtyIntegrityMonitor(null)
  _setLocalJournalCarriesForTest(null)
  _resetProviderRegistryForTest()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  for (const dir of [h.root, project]) {
    if (dir && path.basename(dir).startsWith('teardown-ledger-b-') && path.dirname(dir) === fs.realpathSync.native(os.tmpdir())) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

function endAll(): void {
  killAllPty()
  for (const r of h.runs) r.exit(0)
  h.runs.length = 0
  h.failSpawn = false
  vi.clearAllTimers()
  vi.useRealTimers()
  h.osPlatform = null
  h.settings = {}
  h.mcpPort = 0
  setKeptTakeOver(null)
  setKeptLaunchCheck(null)
  setKeptTabSignals(null)
  h.exactTargets.clear()
  expect(h.otherChildren).toEqual([])
}

/** The kind-by-ending cells this file does not drive, each with why (the matrix the guard prints). */
const NOT_DRIVEN: Array<{ kinds: (k: Kind) => boolean; ending: Ending; why: string }> = [
  { kinds: (k) => k.name !== 'Claude Code', ending: 'P4.1x', why: 'the Switch to another kind is driven from the Claude Code tab, the kind whose run holds the keys the terminal it becomes does not take again (S2.6 H1 lets go of them at the old exit); any other kind\'s Switch is P4.1, and holes.test.ts drives a Restart to another kind for the second provider\'s tab and legacy SSH, and the helpers file for the helper kinds' },
  { kinds: (k) => !!k.second, ending: 'P4.2', why: 'its account is its lease, not a profile: no profile refresh parks it' },
  { kinds: (k) => !!k.ssh, ending: 'P4.2', why: 'a profile refresh parks only a launch on this computer (pty-manager.ts deferSpawnUntil is called in the local branch alone)' },
]
const notDriven = (kind: Kind, ending: Ending): string | undefined => NOT_DRIVEN.find((x) => x.ending === ending && x.kinds(kind))?.why
const driven = new Set<string>()

describe('the teardown ledger, part 2: this computer, the neighbours, the new kinds and the new endings', () => {
  afterEach(endAll)
  kinds().forEach((kind, k) => {
    for (const ending of ENDINGS) {
      if (notDriven(kind, ending)) continue
      it(`${kind.name}, ${ending}`, async () => {
        vi.useFakeTimers()
        if (kind.ssh) h.osPlatform = 'linux'
        driven.add(`${kind.name} ${ending}`)
        await drive(kind, k, ending)
      })
    }
  })
})

describe('the partner terminal is its own record', () => {
  afterEach(endAll)
  it('a close of the partner leaves its main tab\'s session as it was', async () => {
    vi.useFakeTimers()
    const [terminal, claude] = kinds()
    const main = sid(30, 'PA')
    await claude.start(main)
    const mainKeys = RUN_KEYS(lastRun())
    const partner = `${main}-partner`
    const run = await terminal.start(partner)
    const mainBefore = snap(main, mainKeys)
    ipcKill(partner)
    await run.exit()
    expect(isPtySessionLive(partner), 'the partner ended').toBe(false)
    const mainAfter = snap(main, mainKeys)
    // The account's holds are counted per account, not per tab: the partner's own hold went with it.
    for (const f of [...CORE_FACTS, ...N_FACTS]) if (f !== 'profile refs') expect(mainAfter[f], `the main tab's ${f}`).toBe(mainBefore[f])
    expect(profileConsumerCount(PROFILE), 'the partner\'s own account hold went with it').toBe(0)
    rowsMet.add('partner: its main is untouched')
    checked.cells++
  })
})

describe('P5 on a fresh tab: a start cancelled before any process', () => {
  afterEach(endAll)
  it('the pending start goes, and the tab is told its start ended', async () => {
    vi.useFakeTimers()
    const id = sid(31, 'P5F')
    const prep = beginSpawnPreparation(win, id, null)
    expect(isSessionLiveOrStarting(id)).toBe(true)
    ipcKill(id)
    expect(prep.current).toBe(false)
    const after = sessionStoresForTest(id, { runs: [{}], leases: [{}], conversations: ['none'] } as never)
    expect(after.refreshWaitSpawns, 'the pending start goes').toBe(false)
    expect(after.livePtySessions).toBe(false)
    expect(h.sent.filter(([ch]) => ch === `pty:exit:${id}`).map(([, d]) => d), 'a synthetic exit').toEqual([-1])
    rowsMet.add('P5 fresh: a cancelled fresh start tells the tab')
    viaCall('P5 fresh: the synthetic exit')
    checked.cells++
  })
})

describe('the take-over and kept starts (plan 2.5) on this computer', () => {
  afterEach(endAll)
  const KEPT_FACTS = { conversation: null, account: null, hookFolder: null, folder: '', at: 0 }

  it('a tab here takes over a kept session: no launch, and the run is the session\'s as a launch\'s is, to its close', async () => {
    vi.useFakeTimers()
    h.settings = { ...WATCHED }
    const id = sid(32, 'TO')
    let kept: StandIn | null = null
    setKeptTakeOver((sessionId) => {
      if (sessionId !== id) return null
      kept = h.make('kept-cli', [])
      return { pty: kept.handle as never, kept: { ...KEPT_FACTS, folder: project } }
    })
    const before = h.runs.length
    spawnPty(win, id, { cwd: project, provider: DEFAULT_PROVIDER_ID } as never)
    expect(kept, 'the kept session was taken over').not.toBeNull()
    expect(h.runs.length - before, 'no terminal of its own was started').toBe(1)
    const keys = RUN_KEYS(kept!)
    const held = snap(id, keys)
    for (const f of ['ptySessions', 'livePtySessions', 'sessionMeta', 'agentRunFolders', 'directory launchProvider', 'mcp sessionRecords']) expect(held[f], `a take-over holds ${f}`).toBe(true)
    for (const f of ['launchPendingSessions', 'pendingWrites']) expect(held[f], `a take-over types no launch line: ${f}`).toBe(false)
    ipcKill(id)
    kept!.exit(0)
    expectLedger('take-over', 'P2', 'exited', held, snap(id, keys), { fired: new Set(['kill', 'gone', 'end']), close: true, t1: true })
    rowsMet.add('take-over: a kept session taken over is a run')
  })

  it('S2.6 H1: a take-over\'s files are its run\'s key: a Restart of the tab as a terminal, its stale exit lets go of them', async () => {
    vi.useFakeTimers()
    h.settings = { ...WATCHED }
    const id = sid(32, 'TK')
    // What its launch wrote before the update, kept for it: the settings, the tool config and the status address.
    const names = [`settings-${id}.json`, `mcp-${id}.json`, `ccc-status-${id}.url`]
    for (const name of names) { const p = path.join(h.root, 'home', '.claude', name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, '{}') }
    const files = (): boolean[] => names.map((name) => onDisk(name))
    let kept: StandIn | null = null
    setKeptTakeOver((sessionId) => {
      if (sessionId !== id || kept) return null
      kept = h.make('kept-cli', [])
      return { pty: kept.handle as never, kept: { ...KEPT_FACTS, folder: project } }
    })
    spawnPty(win, id, { cwd: project, provider: DEFAULT_PROVIDER_ID } as never)
    expect(kept, 'the kept session was taken over').not.toBeNull()
    // (With no tool host port its status line has no address to be given: the take-over removes that file, as before.)
    expect(files(), 'the take-over keeps the settings and the tool config').toEqual([true, true, false])
    ipcKill(id, 'restart')
    spawnPty(win, id, kinds()[0].options() as never)
    await started(id)
    expect(files(), 'a kill is not its process\'s end: they stay').toEqual([true, true, false])
    kept!.exit(0)
    expect(files(), 'its stale exit lets go of them: the terminal takes none again').toEqual([false, false, false])
    expect(isPtySessionLive(id), 'the session goes on').toBe(true)
    expect(h.sent.filter(([ch]) => ch === `pty:exit:${id}`), 'a stale exit tells the tab nothing').toEqual([])
  })

  it('a session served while its tab is not shown holds its tool record and no run; shown, a take-over keeps the served token\'s events; closed, it is unserved', async () => {
    vi.useFakeTimers()
    h.mcpPort = 51235
    h.settings = { ...WATCHED }
    const id = sid(33, 'SV')
    const hookFolder = path.join(h.root, 'kept-hooks', id)
    fs.mkdirSync(hookFolder, { recursive: true })
    expect(serveKeptLaunchUnseen({ sessionId: id, provider: SECOND as never, hookFolder, folder: project }, project), 'it is served').toBe(true)
    const served = { ...servedStoresForTest(id), record: mcpSessionStoresForTest(id).sessionRecords, token: gw().storesForTest(id).secrets }
    expect(served, 'served: the tool host\'s record, the mark and the gateway token').toEqual({ unseenServed: true, servedTokens: false, record: true, token: true })
    expect([isSessionWritable(id), isPtySessionLive(id), isSessionLiveOrStarting(id)], 'served: no run, no live mark, no start').toEqual([false, false, false])
    rowsMet.add('served: a served session holds no run')
    // Its hook events reach the gateway while its tab is not shown.
    ;(h.gateway as { seedBuffers(m: Map<string, unknown[]>): void }).seedBuffers(new Map([[id, [{ ts: Date.now(), sessionId: id, event: 'Notification', payload: {} }]]]))
    // Shown: the tab's launch takes the kept session over; the kill before it keeps the served token (keepServedToken).
    let kept: StandIn | null = null
    setKeptTakeOver((sessionId, provider) => {
      if (sessionId !== id || provider !== SECOND) return null
      kept = h.make('kept-agent', [])
      return { pty: kept.handle as never, kept: { ...KEPT_FACTS, folder: project, hookFolder } }
    })
    spawnPty(win, id, { cwd: project, provider: SECOND, [named('{w}Launch')]: { lease: lease(), executable: path.join(h.root, 'bin', 'agent'), env: { PATH: '/usr/bin' }, sessionsDir: path.join(h.root, 'realm', 'sessions') } } as never)
    expect(kept, 'the shown tab took the kept session over').not.toBeNull()
    expect(gw().storesForTest(id).buffers, 'the take-over keeps the events the gateway took for the served session').toBe(true)
    expect(servedStoresForTest(id), 'the take-over settled the served token').toEqual({ unseenServed: false, servedTokens: false })
    rowsMet.add('served: a take-over keeps the served token\'s events')
    ipcKill(id)
    kept!.exit(0)

    // Closed while not shown: the manager unserves it (kept-launches.ts unserveKeptLaunch, as its tab's close ends the kept session).
    const other = sid(33, 'SC')
    fs.mkdirSync(path.join(h.root, 'kept-hooks', other), { recursive: true })
    expect(serveKeptLaunchUnseen({ sessionId: other, provider: SECOND as never, hookFolder: path.join(h.root, 'kept-hooks', other), folder: project }, project)).toBe(true)
    // The manager's close of a kept tab (session-helper/manager.ts tabClosed): its kept session ends, and is unserved.
    setKeptTabSignals({ restored: () => {}, shown: () => {}, closed: (sessionId: string) => { unserveKeptLaunch(sessionId) } } as never)
    h.tabCalls.length = 0
    ipcKill(other)
    expect(h.tabCalls, 'the close told the kept tab\'s signals').toContain(`keptTabClosed ${other}`)
    expect({ ...servedStoresForTest(other), record: mcpSessionStoresForTest(other).sessionRecords, token: gw().storesForTest(other).secrets }, 'closed: nothing of its serving stays')
      .toEqual({ unseenServed: false, servedTokens: false, record: false, token: false })
    rowsMet.add('served: a close unserves it')
    viaCall('served: the close reaches unserveKeptLaunch through keptTabClosed')
    checked.byState.add('served unseenServed')
  })

  it('S2.6 H1: a run\'s key goes through the served-token door first: a served session\'s token is not a run\'s to let go of', () => {
    h.mcpPort = 51235
    h.settings = { ...WATCHED }
    const id = sid(33, 'SD')
    const hookFolder = path.join(h.root, 'kept-hooks', id)
    fs.mkdirSync(hookFolder, { recursive: true })
    expect(serveKeptLaunchUnseen({ sessionId: id, provider: SECOND as never, hookFolder, folder: project }, project)).toBe(true)
    lb.releaseRunToken(id)
    expect(gw().storesForTest(id).secrets, 'served (unseenServed): its token stays').toBe(true)
    // The kill before a launch of the tab keeps it (keepServedToken): still not a run's.
    expect(lb.keepServedToken(id)).toBe(true)
    lb.releaseRunToken(id)
    expect(gw().storesForTest(id).secrets, 'kept (servedTokens): its token stays').toBe(true)
    // Its own door lets it go.
    lb.unserveKeptLaunchUnseen(id)
    expect(gw().storesForTest(id).secrets, 'unserved: gone').toBe(false)
  })

  it('a session kept for an update keeps its three files through a sweep', async () => {
    vi.useFakeTimers()
    const [, claude] = kinds()
    const id = sid(34, 'KU')
    const run = await claude.start(id)
    const files = (): boolean[] => [onDisk(`settings-${id}.json`), onDisk(`mcp-${id}.json`), onDisk(`ccc-status-${id}.url`)]
    expect(files(), 'its launch wrote its three files').toEqual([true, true, true])
    setKeptLaunchCheck((sessionId) => sessionId === id)
    killAllPty()
    run.exit()
    expect(files(), 'a sweep leaves the files of a session an update keeps').toEqual([true, true, true])
    rowsMet.add('kept for an update: a sweep leaves its files')
    viaCall('kept for an update: the files (written by a stand-in)')
    setKeptLaunchCheck(null)
  })
})

describe('the late latch: an old flow\'s Watchdog arm after a Restart', () => {
  afterEach(endAll)
  const SSH = { username: 'dev', host: 'box.example.com', port: 2222, remotePath: '~' }
  /** Claude Code over legacy SSH, its claude command written (part 1's tmux kind's setup): the flow is running claude and
   *  waits for its screen; quiet for its idle fallback (1.5 s), it latches claude-running and arms the Watchdog. */
  const claudeWritten = async (id: string): Promise<StandIn> => {
    spawnPty(win, id, { ssh: SSH } as never)
    const stand = lastRun()
    getSshFlow(id)!.launchClaude()
    await vi.advanceTimersByTimeAsync(300)
    stand.feed(`setup ok ${pm._getSshNonceForTest(id)} tmux=path\r\n`)
    // Quiet after the setup's answer: the claude command is written (pty-manager.ts proceedAfterSetup).
    await vi.advanceTimersByTimeAsync(2_500)
    expect(getSshFlow(id)!.getState().state, 'the claude command is written').toBe('running-claude')
    // The CLI starts to draw: the idle fallback is armed from this output.
    stand.feed('loading\r\n')
    return stand
  }

  it('control: the same flow, not restarted, latches claude-running when it goes quiet and arms its Watchdog', async () => {
    vi.useFakeTimers()
    h.osPlatform = 'linux'
    h.settings = { ...WATCHED }
    const id = sid(36, 'LC')
    await claudeWritten(id)
    expect(watchdog.isActive(id), 'not before claude-running').toBe(false)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(getSshFlow(id)!.getState().state, 'the idle fallback latched claude-running').toBe('claude-running')
    expect(watchdog.isActive(id), 'the latch armed the Watchdog').toBe(true)
  })

  it('the old SSH flow\'s claude-running latch (its idle fallback, its late output) does not arm the new run\'s Watchdog', async () => {
    vi.useFakeTimers()
    h.osPlatform = 'linux'
    h.settings = { ...WATCHED }
    const id = sid(35, 'LL')
    const old = await claudeWritten(id)
    expect(watchdog.isActive(id), 'not before claude-running').toBe(false)
    // Restart: the old flow is torn down, and the next run (a terminal over SSH) never arms one of its own.
    ipcKill(id, 'restart')
    spawnPty(win, id, { ssh: SSH, shellOnly: true } as never)
    // The old flow's idle fallback would have latched by now, and the old process's late output carries the CLI's chrome.
    old.feed('\u256d\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u256e\r\n\u2502 > \r\n')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(watchdog.isActive(id), 'the old flow\'s late latch armed nothing').toBe(false)
    rowsMet.add('late latch: an old flow\'s arm after a Restart arms nothing')
    checked.byState.add('late latch (watchdog entries)')
  })
})

describe('the decision inbox: a kill or the session\'s end ends the tab\'s session in it (forgetCanvasMarkers, sessionEnded)', () => {
  // A live inbox changes marker delivery, so it runs here only, after the ledger's cells. Its holders and notes are let go
  // as a run's (class run): forgetCanvasMarkers runs at a kill's cleanup and at the session's end (sessions/launch-bindings.ts:838,
  // unbindLaunchRegistrations), and again at the renderer's kill (ipc/pty-handlers.ts:1843).
  beforeAll(() => { startDecisionInbox({ route: () => ({ route: 'app' }) as never, takesHookReply: () => true }) })
  afterAll(() => { _resetDecisionInboxForTest() })
  afterEach(endAll)
  /** A holder of the tab's hooks that keeps its decisions (the session helper's port). */
  const port = () => ({ put: async () => [], take: async () => [], list: async () => [], routed: () => true })
  const attached = async (id: string): Promise<void> => {
    attachInboxHolder(id, port() as never)
    await vi.waitFor(() => { if (!decisionInboxStoresForTest(id)?.notes) throw new Error('the holder is not attached yet') }, { interval: 1, timeout: 1000 })
    expect(decisionInboxStoresForTest(id), 'its holder and its note').toEqual({ holders: true, notes: true })
  }
  for (const reason of [undefined, 'restart'] as const) {
    it(`a ${reason ?? 'close'} lets go of the tab's holder and its note`, async () => {
      vi.useFakeTimers()
      const [terminal] = kinds()
      const id = sid(37, reason ? 'IR' : 'IC')
      const run = await terminal.start(id)
      await attached(id)
      ipcKill(id, reason)
      expect(decisionInboxStoresForTest(id), 'the renderer\'s kill ended its session in the inbox').toEqual({ holders: false, notes: false })
      await run.exit()
      rowsMet.add('inbox: a renderer kill ends the tab\'s session in the decision inbox')
      checked.byState.add('inbox holders'); checked.byState.add('inbox notes')
      checked.cells++
    })
  }
  it('a natural exit lets go of them too: the session\'s end runs forgetCanvasMarkers (launch-bindings.ts:838)', async () => {
    vi.useFakeTimers()
    const [terminal] = kinds()
    const id = sid(37, 'IN')
    const run = await terminal.start(id)
    await attached(id)
    await run.exit()
    expect(isPtySessionLive(id), 'the session ended').toBe(false)
    expect(decisionInboxStoresForTest(id), 'the session\'s end ended its session in the inbox').toEqual({ holders: false, notes: false })
    rowsMet.add('inbox: the session\'s end ends it too')
    checked.cells++
  })
})

describe('the target a Restart\'s kill keeps (restart-resume-target.ts keptByRestart)', () => {
  afterEach(endAll)
  const UUID = '1b2c3d4e-0000-4000-8000-00000000b0aa'
  /** A Claude Code tab whose binder names an exact transcript once it runs (none at its start: its own spawn reads nothing). */
  const onConversation = async (id: string): Promise<Run> => {
    const [, claude] = kinds()
    const run = await claude.start(id)
    const transcript = path.join(h.root, 'projects', 'ledger-kept', `${UUID}.jsonl`)
    fs.mkdirSync(path.dirname(transcript), { recursive: true })
    fs.writeFileSync(transcript, `${JSON.stringify({ cwd: project })}\n`)
    h.exactTargets.set(id, transcript)
    return run
  }
  // The next spawn lets go of it twice over: its capture takes it (restart-resume-target.ts captureResumeTarget) and its own
  // kill drops it (noteKillForResume); either alone keeps the row green, both removed turn it red (the lane's mutant runs).
  it('a Restart\'s kill keeps the target; the next spawn of the id lets go of it', async () => {
    vi.useFakeTimers()
    const id = sid(38, 'KT')
    const run = await onConversation(id)
    expect(resumeKept(id).keptByRestart, 'nothing kept before the Restart').toBe(false)
    ipcKill(id, 'restart')
    expect(resumeKept(id).keptByRestart, 'the Restart\'s kill read the target').toBe(true)
    await run.exit()
    // The next spawn (a terminal: it reads no target of its own) takes what was kept.
    h.exactTargets.delete(id)
    const [terminal] = kinds()
    await terminal.start(id)
    expect(resumeKept(id).keptByRestart, 'the next spawn let go of it').toBe(false)
    rowsMet.add('keptByRestart: a Restart\'s kill keeps the target, the next spawn lets go of it')
    checked.byState.add('resume keptByRestart')
    checked.cells++
  })
  it('a close drops what a Restart kept', async () => {
    vi.useFakeTimers()
    const id = sid(38, 'KC')
    const run = await onConversation(id)
    ipcKill(id, 'restart')
    expect(resumeKept(id).keptByRestart).toBe(true)
    await run.exit()
    ipcKill(id)
    expect(resumeKept(id).keptByRestart, 'the close dropped it').toBe(false)
    rowsMet.add('keptByRestart: a close drops it')
    checked.cells++
  })
  it('the session\'s end leaves it: it waits for the next spawn of the id, or a close', async () => {
    vi.useFakeTimers()
    const id = sid(38, 'KE')
    const run = await onConversation(id)
    ipcKill(id, 'restart')
    await run.exit()
    expect(isPtySessionLive(id), 'the session ended').toBe(false)
    expect(resumeKept(id).keptByRestart, 'the end left it').toBe(true)
    ipcKill(id)
    expect(resumeKept(id).keptByRestart).toBe(false)
    rowsMet.add('keptByRestart: the session\'s end leaves it')
    checked.cells++
  })
})

/** The neighbour stores of plan 1.3 this file does not read, each with why. A store is either read above (NEIGHBOURS), read
 *  in teardown-ledger-helpers.test.ts (HELPERS), or listed here; the list is printed with the counts. */
const HELPERS = 'read in teardown-ledger-helpers.test.ts (the session helper\'s kinds)'
const OUT: Record<string, string> = {
  'ipc/pty-handlers.ts:316 sshShellSessions': 'never added here (set only by the pty:spawn handler for a legacy SSH launch, which this ledger does not make; no reader: its field was dropped from the export); released at T1 in the pty:kill handler (:1839-1840), which P2 here runs, and T1 stays in the pty:kill handler (plan 2.4 and risk 4, on every brief\'s no-edit list); it is reset at the next pty:spawn of the id (:1230-1231). Its release is pinned by a source read below',
  'ipc/pty-handlers.ts:317 sshClaudeLaunches': 'never added here (set only by the pty:spawn handler for a legacy SSH launch, which this ledger does not make; no reader); released at T1 in the pty:kill handler (:1839-1840), which P2 here runs, and T1 stays in the pty:kill handler (plan 2.4 and risk 4, on every brief\'s no-edit list); it prunes itself when counted (:323). Its release is pinned by a source read below',
  'launch-one-at-a-time.ts:160-178 held, heldSsh, inflight, restored': 'filled by the pty:spawn handler\'s one-at-a-time gate, which spawnPty does not pass; own rules, bound 512 (plan 1.3)',
  'hooks/hooks-gateway.ts:182-187 overflowLatched, oversizeLoggedSessions': 'log-once latches set on the gateway\'s HTTP ingest; dropped by the same unregisterSession (hooks-gateway.ts:305-309) as the secret and the buffer read above (no reader: their fields were dropped from the export)',
  'conductor-mcp-server.ts:186 noRecordLogged, :196 handOverRefusalLogged': 'log-once marks of a tool call with no record; cleared only by a new issue of a record (conductor-mcp-server.ts:224, :240), which no ending reaches',
  'conductor-mcp-server.ts:194 handedOverAtUpdate': 'an update\'s hand-over (the adoption surface, not touched by S2); cleared only by a new issue, as above',
  'conductor-mcp-server.ts transportOwners': 'by tool transport, not by tab: a connection\'s own close (releaseMcpSessionProvider); held only while a tool stream is open, which no kind here opens',
  'hooks/per-session-settings.ts:114 launchedWithoutAppStatusLine': 'the per-session settings module is stood in here (its three files are read as files, by call)',
  'claude-account-identity.ts:73 remoteProfileBySession': HELPERS,
  'claude-account-identity.ts:122 lastMtimeMs': 'written by the identity poll\'s recheck only; dropped with the watch read above (stopWatchingAccountIdentity, claude-account-identity.ts:401; no reader: its field was dropped from the export)',
  'usage/account-usage.ts:433 liveUsageBySession': 'a cache, bound 256 (plan 1.3)',
  'statusline-watcher.ts:194, :305, :71': 'in the SSH status line blast radius: no reader may be added; a helper tab\'s end and a bound 256',
  'tokenomics/tk-supervisor.ts:106, tokenomics/tokenomics-service.ts:55': 'caches, bounded, oldest dropped; never at a session\'s end (plan 1.3)',
  'session-accounts.ts:86': 'outlives the tab on purpose; not touched by S2 (plan 1.3)',
  'logging/transcript-binder.ts:185, :190, :197 (the maps inside)': 'the binder is stood in; the run it holds is read above by its endRun (\'transcript binder run\', by call), which lets go of these maps in the real binder',
  'logging/<second>-log-binder.ts (the claims inside)': 'the log binder is stood in; its run is read above by its endRun (\'log binder run\', by call)',
  'logging/indexing-gaps.ts:97, :102': 'part 1\'s facts (notIndexedSessions, windowClosersOnExit) read them through the launch bindings',
  'session-input/index.ts:356 promptChains, :358 lastPromptPress': 'expire by themselves (plan 1.3); no ending releases them (no reader: their fields were dropped from the export)',
  'paste/helper-route.ts:215 turns': 'one send; its own end (plan 1.3)',
  'providers/claude/run-screen.ts:33 lastRetry': 'one Watchdog retry\'s repeat window; dropped at close',
  'providers/<second>/telemetry.ts:605, :619, :642; providers/claude/telemetry.ts:28 (the maps inside)': 'the telemetry watchers are stood in (ingestSessionTelemetry); their stop is read above (\'telemetry watcher\', by call), which lets go of these maps in the real watcher',
  'canvas/claude-marker-typing.ts:193 pending': 'keyed by an ask\'s own id, not the session',
  'canvas/decision-inbox.ts:334 sessions': 'the record keeps an undelivered decision past its session\'s end, marked ENDED, for Send again (decision-inbox.ts sessionEnded): not a session\'s store. Its holders and notes are read below (their own describe)',
  'canvas/canvas-store.ts:752 sessionIndex': 'the canvas\'s own (plan 1.3)',
  'canvas/canvas-evidence.ts:267 pending': 'keyed by an evidence id: one capture (plan 1.3)',
  'review-request.ts:349, <second>-review-mcp-tool.ts:390': 'one review: its own completion, or abortSessionReviews (plan 1.3)',
  'remote-helper/review-sessions.ts:28': HELPERS,
  'ipc/github-handlers.ts:265, :304; github/session/sync-orchestrator.ts:93': 'the renderer\'s GitHub unregister, also for tabs that never ran; no PTY ending touches them (plan 1.3)',
  'remote-helper/index.ts transport part (session-directory.ts transportPartOf: open, started, held; before S2.8 openTabs, startedThroughHelper, heldAs)': HELPERS,
  'remote-helper/session.ts:1212 endings': HELPERS,
  'remote-helper/index.ts:235 signInTabs, :282 freshAsked, :397 programRestarts, :1235 statusModels, :1239 promptsSeen': HELPERS,
  'remote-helper/index.ts:240 lastPath, :249 keptOn, :251 keptShown, :258 clockShown, :268 conversations': HELPERS,
  'session-signals/hooks.ts:120-124': HELPERS,
  'session-helper/manager.ts:892-943 (13 maps, keptForTabs among them)': HELPERS,
}

describe('the neighbours this file does not read', () => {
  it('each has its reason', () => {
    for (const [store, why] of Object.entries(OUT)) expect(why.length, store).toBeGreaterThan(10)
  })
  it('the two legacy SSH sets are out for their real cause: T1 stays in the pty:kill handler, one set prunes itself, the other is reset at the next spawn (source read)', () => {
    const handlers = fs.readFileSync(path.join(process.cwd(), 'src', 'main', 'ipc', 'pty-handlers.ts'), 'utf8')
    for (const store of ['ipc/pty-handlers.ts:316 sshShellSessions', 'ipc/pty-handlers.ts:317 sshClaudeLaunches']) {
      expect(OUT[store], `${store}: the reason names T1 in the pty:kill handler`).toMatch(/T1 stays in the pty:kill handler/)
    }
    // The handler itself: its kill is a Restart's killPty or a close's closeTab since S2.5.2, and T1 follows either:
    // read from the end of that if/else, so a T1 line moved above the kill is not found.
    const handler = handlers.indexOf('ipcMain.on(\'pty:kill\'')
    expect(handler, 'the pty:kill handler was found').toBeGreaterThan(0)
    const kill = handlers.indexOf('else closeTab(sessionId)', handler)
    expect(kill, 'the handler\'s close is closeTab').toBeGreaterThan(handler)
    expect(handlers.slice(handler, kill), 'a Restart\'s kill is killPty with restart, right before it').toMatch(/if \(reason === 'restart'\) killPty\(sessionId, \{ reason: 'restart' \}\)\s*$/)
    const afterKill = handlers.slice(kill, kill + 1500)
    expect(afterKill, 'the kill handler releases sshClaudeLaunches (T1)').toMatch(/sshClaudeLaunches\.delete\(sessionId\)/)
    expect(afterKill, 'the kill handler releases sshShellSessions (T1)').toMatch(/sshShellSessions\.delete\(sessionId\)/)
    expect(handlers, 'sshClaudeLaunches prunes itself when counted').toMatch(/for \(const id of sshClaudeLaunches\) if \(!isSessionWritable\(id\)\) sshClaudeLaunches\.delete\(id\)/)
    expect(handlers, 'sshShellSessions is reset at the next pty:spawn of the id').toMatch(/if \(options\?\.shellOnly && options\.ssh\) sshShellSessions\.add\(sessionId\)\s+else sshShellSessions\.delete\(sessionId\)/)
  })
  it('webview-manager.ts views (a neighbour since S2.9): only the tab\'s close reaches them, through the hold webview-manager.ts makes, and no teardown file imports it', () => {
    const src = (rel: string): string => fs.readFileSync(path.join(process.cwd(), 'src', 'main', rel), 'utf8')
    for (const rel of ['pty-manager.ts', 'ipc/pty-handlers.ts', 'sessions/launch-bindings.ts', 'sessions/session-directory.ts']) {
      expect(src(rel), `${rel} reaches the browser views`).not.toMatch(/webview-manager/)
    }
    // The table and the close name the module in their comments only: no import.
    for (const rel of ['sessions/release-table.ts', 'sessions/close-tab.ts']) expect(src(rel), `${rel} imports the browser views`).not.toMatch(/(from|import\()\s*['"][^'"]*webview-manager/)
    // The one hold: for a tab the session directory knows as open, under the tab-close row, with closeWebview.
    expect(src('webview-manager.ts').match(/hold\(sessionId, 'browserView', closeWebview\)/g)?.length, 'the view\'s hold lines').toBeGreaterThan(0)
    // The tool host's one import of the module, and that function's body: it never touches views.
    expect(src('conductor-mcp-server.ts').match(/import \{([^}]*)\} from '\.\/webview-manager'/)?.[1].trim(), 'the tool host imports only the push').toBe('pushAgentUrlToWebview')
    const manager = src('webview-manager.ts')
    const push = manager.slice(manager.indexOf('export function pushAgentUrlToWebview'), manager.indexOf('\nexport function', manager.indexOf('export function pushAgentUrlToWebview') + 1))
    expect(push.length, 'the push was found').toBeGreaterThan(100)
    expect(push, 'the push never touches views').not.toMatch(/\bviews\b/)
    viaCall('webview-manager.ts views: no ending imports them (source read)')
  })
})

describe('S2.9: each door alone says what the tab holds (a dropped hold line fails here, whatever the other doors do)', () => {
  let n = 0
  const fresh = (): string => `ledgerdoor${String(++n).padStart(14, '0')}`
  const attention = { [named('is{W}Session')]: () => true, push: () => {}, setTimer: (cb: () => void) => setTimeout(cb, 3_600_000) }
  const turn = (id: string, event: string): void => { routeAttentionEvent({ event, sessionId: id, ts: Date.now(), payload: {} } as never, attention as never) }
  const DOORS: Array<[row: string, fact: string, door: string, take: (id: string) => void]> = [
    ['pastes', 'input pasteQueues', 'pasteEnvelope', (id) => { pasteEnvelope(id, 'x'.repeat(40)) }],
    ['backgroundContext', 'background mainTranscriptBySession', 'noteSessionStart', (id) => { noteSessionStart(id, path.join(project, 'main.jsonl')) }],
    ['backgroundContext', 'background depthBySession', 'noteSubagentStart', (id) => { noteSubagentStart(id) }],
    ['backgroundContext', 'background toolDepthBySession', 'noteBackgroundToolStart', (id) => { noteBackgroundToolStart(id) }],
    ['backgroundContext', 'background namesAgentsBySession', 'an event that names its agent', (id) => { isBackgroundContext(id, undefined, { agentId: 'ledger-agent' }) }],
    ['idleMarks', 'second pending approvals', 'an approval request', (id) => { turn(id, 'PermissionRequest') }],
    ['idleMarks', 'second open calls', 'a tool call', (id) => { turn(id, 'PreToolUse') }],
    ['idleMarks', 'second idle marks', 'a turn\'s end', (id) => { turn(id, 'Stop') }],
    ['effort', 'effort lastBySession', 'a turn\'s effort', (id) => { emitEffort({ event: 'UserPromptSubmit', sessionId: id, payload: { effort: { level: 'high' } } } as never) }],
    ['browserView', 'browser views', 'openWebview for an open tab', (id) => { openScopes(id, createScope); void openWebview(paneWindow, id, 'https://example.com/', { x: 0, y: 0, width: 100, height: 100 }) }],
  ]
  afterEach(() => { vi.clearAllTimers() })
  it.each(DOORS)('%s through %s\'s door (%s)', (row, fact, _door, take) => {
    const id = fresh()
    expect(NEIGHBOURS[fact].held, `${fact} is held under ${row}`).toBe(row)
    take(id)
    expect(NEIGHBOURS[fact].read(id), `${fact} stored`).toBe(true)
    expect(heldRows(id), `${fact} stored, so ${row} held`).toContain(row)
    if (row === 'browserView') { releaseSessionScope(id); closeTab(id) }
  })
  it('a view opened before its tab was is held once the tab is open and its pane opens it again', () => {
    const id = fresh()
    void openWebview(paneWindow, id, 'https://example.com/', { x: 0, y: 0, width: 100, height: 100 })
    expect(heldRows(id), 'no tab yet: not held').not.toContain('browserView')
    openScopes(id, createScope)
    void openWebview(paneWindow, id, 'https://example.com/', { x: 0, y: 0, width: 100, height: 100 })
    expect(heldRows(id)).toContain('browserView')
    releaseSessionScope(id)
    closeTab(id)
    expect(webviewOpenForTest(id), 'the close let go of it').toBe(false)
    releaseTabScope(id)
  })
})

describe('S2.9\'s eleven things: held or fixed, as the table marks them', () => {
  it('each held row is marked held in the table; each fixed row is not, and says why', () => {
    expect([...HELD_FACTS.keys()].sort()).toEqual(['backgroundContext', 'browserView', 'effort', 'idleMarks', 'pastes'])
    expect([...FIXED_FACTS.keys()].sort()).toEqual(['integrityCount', 'integrityEnd', 'registrations', 'servicesRecord', 'sessionName', 'statusFile', 'watchdog'])
    for (const row of HELD_FACTS.keys()) expect(tableRow(row)?.held, `${row} is held in the table`).toBe(true)
    for (const row of FIXED_FACTS.keys()) {
      expect(tableRow(row)?.held, `${row} is fixed in the table`).toBeUndefined()
      expect(String(tableRow(row)?.fixed ?? '').length, `${row} says why it is fixed`).toBeGreaterThan(20)
    }
  })
})

describe('the two class tables', () => {
  it('this file\'s copy of part 1\'s classes covers exactly part 1\'s facts', () => {
    expect(Object.keys(CORE).sort()).toEqual([...CORE_FACTS].sort())
  })
})

describe('the acquisition guard, part 2', () => {
  it('every fact was held at some point, every hole row was met, and the counts are printed', () => {
    const listedButHeld = [...CORE_FACTS, ...N_FACTS].filter((f) => (NOT_HELD[f as Fact] ?? N_NOT_HELD[f]) !== undefined && seenHeld.has(f))
    const neverHeld = [...CORE_FACTS, ...N_FACTS].filter((f) => (NOT_HELD[f as Fact] ?? N_NOT_HELD[f]) === undefined && !seenHeld.has(f))
    expect(listedButHeld, 'listed as never held, and held').toEqual([])
    expect(neverHeld, 'never held: the ledger would pass them vacuously').toEqual([])
    expect(HOLES.every((x) => /^H\d+$/.test(x.id) && x.why.length > 0), 'every exception row carries its id').toBe(true)
    for (const x of HOLES) if (!holesSeen.has(x)) expect.soft(holesSeen.has(x), `hole row ${x.id} ${x.fact} was never met`).toBe(true)
    for (const r of ROWS) expect(rowsMet.has(r), `row "${r}" was never met`).toBe(true)
    // The matrix: every kind by every ending, driven here or listed with why (and never both).
    const matrix: string[] = []
    let notCount = 0
    for (const kind of kinds()) {
      const row: string[] = []
      for (const ending of ENDINGS) {
        const why = notDriven(kind, ending)
        const met = driven.has(`${kind.name} ${ending}`)
        expect(met !== (why !== undefined), `${kind.name} ${ending}: driven here, or listed with why, and never both`).toBe(true)
        if (why) notCount++
        row.push(`${ending}${met ? '' : ' (not driven)'}`)
      }
      matrix.push(`${kind.name}: ${row.join(', ')}`)
    }
    process.stderr.write(`[teardown-ledger part 2] matrix (${kinds().length} kinds by ${ENDINGS.length} endings; ${driven.size} driven, ${notCount} not, each with why):\n  ${matrix.join('\n  ')}\n`)
    const stateFacts = [...checked.byState]
    process.stderr.write(`[teardown-ledger part 2] cells ${checked.cells}; facts ${CORE_FACTS.length} of part 1 and ${N_FACTS.length} neighbours `
      + `(${N_FACTS.filter((f) => NEIGHBOURS[f].how === 'state').length} read as state, ${N_FACTS.filter((f) => NEIGHBOURS[f].how === 'call').length} through a stand-in); `
      + `${stateFacts.length} proved by state, ${byCall.size} by call; exceptions by id: ${[...new Set(HOLES.map((x) => x.id))].map((hid) => `${hid} ${[...holesSeen].filter((x) => x.id === hid).length}`).join(', ')}; `
      + `never held ${Object.keys(NOT_HELD).length + Object.keys(N_NOT_HELD).length}; neighbour stores out of this file ${Object.keys(OUT).length} (${Object.values(OUT).filter((w) => w === HELPERS).length} of them in the helpers file)\n`)
    process.stderr.write(`[teardown-ledger part 2] held rows ${HELD_FACTS.size} (${[...HELD_FACTS].map(([row, facts]) => `${row}: ${facts.join(', ')}`).join('; ')}); `
      + `checks: stored means held ${heldChecked.storedHeld}, walked so not held ${heldChecked.walkedNotHeld}, never used so not held ${heldChecked.unusedNotHeld}\n`)
    process.stderr.write(`[teardown-ledger part 2] fixed rows ${FIXED_FACTS.size}:\n  ${[...FIXED_FACTS].map(([row, facts]) => `${row} (${facts.join(', ')}): ${String(tableRow(row)?.fixed)}`).join('\n  ')}\n`)
    for (const [row] of HELD_FACTS) expect(heldChecked.storedHeld > 0 && heldChecked.walkedNotHeld > 0, `row ${row}: its checks ran`).toBe(true)
  })
})
