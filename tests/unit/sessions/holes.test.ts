// The teardown holes (plan S2 step S2.6, plan 1.5): one block per hole, each red on the
// lane's base for the hole's own reason and green with its fix.
//
//  - H7: the effort entry (effort-tracker.ts) went only at a Stop event: a session that
//    ended mid-turn kept it. It is a session-end row now.
//  - H9: the capture time (canvas/canvas-evidence.ts) was never let go of in production.
//    It is a session-end row now.
//  - H3: a launch that threw after its process was adopted left that process running with no
//    exit handler and its session live. The run ends as `failed` (killed, its rows let go), then
//    the session's end, then the throw goes on to the caller. The one session end that does not
//    wait for its process to be gone (H2): the tab is told (-1), the account backed up and the
//    credentials synced at the kill, since the start failed and its tab is told now.
//  - H2: a killed process whose exit was never reported never reached the session's end. At its
//    grace the process table is asked: gone, the session ends (the tab told, the account backed
//    up); still there, it is asked again, slowly and a bounded number of times, then one line
//    names what stays held. A helper tab (pid 0) is left to its own end.
//  - H1: a stale exit released nothing, so a tab restarted as another kind kept the old run's
//    account capture and watch, its gateway token, its three files and its binder run until the
//    tab's session ended. Each is a key now, claimed by the run that acquires it before it does:
//    an older run's exit lets go of the keys still its own, and a session's end leaves a key a
//    newer run holds.
//  - H4: a write or resize error (EPIPE, EIO) dropped the run's entry and nothing else: a
//    live process no kill could reach. It ends the run through the release table now
//    (endRun with `io`: killed, its rows let go), and its exit is the session's end.
//
// The real spawnPty, killPty and the release table on the teardown ledger's mock stack
// (session-end.test.ts's): node-pty records, nothing is started; the neighbour stores
// these holes are about are the real modules. This file names no provider by its word
// (the WP1 gate).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { standInBuilder } from '../../helpers/flat-launch'

interface StandIn {
  exit(code?: number): void; feed(d: string): void; handle: Record<string, unknown>
  /** Set: the next write or resize throws this code, as a pipe that broke. */
  failWith: string | null
}
const h = vi.hoisted(() => {
  const state = {
    root: '',
    runs: [] as StandIn[],
    journal: [] as string[],
    sent: [] as Array<[string, unknown]>,
    settings: {} as Record<string, unknown>,
    watched: new Map<string, string>(),
    nextPid: 7_100_001,
    /** H2: the pids the process table still has (every other is gone), and each pid asked about, in order. */
    alive: new Set<number>(),
    asked: [] as number[],
    /** H1: called inside the settings file's write (a race injected between the claim and the write), and the tabs
     *  whose files an update keeps. */
    onSettingsWrite: null as (() => void) | null,
    keptForUpdate: new Set<string>(),
    /** H3: the statement after the adoption that throws (by name), or null. */
    throwAt: null as string | null,
    /** H1: the tabs whose set-aside token files were given back to the store (a release of the launch files, by the tab's id). */
    forgotten: [] as string[],
    fx(name: string): void { state.journal.push(`fx ${name}`) },
    maybeThrow(at: string): void { if (state.throwAt === at) throw new Error(`injected at ${at}`) },
    make: (file: string): StandIn => {
      const exitCbs: Array<(e: { exitCode: number }) => void> = []
      const dataCbs: Array<(d: string) => void> = []
      const rec: StandIn = {
        exit: (code = 0) => { for (const cb of [...exitCbs]) cb({ exitCode: code }) },
        feed: (d) => { for (const cb of [...dataCbs]) cb(d) },
        handle: {}, failWith: null,
      }
      const io = (): void => { if (rec.failWith) throw Object.assign(new Error('broken pipe'), { code: rec.failWith }) }
      rec.handle = {
        pid: state.nextPid++, cols: 80, rows: 24, process: file,
        // H3: the debug capture's listener, added after the adoption, known by what it calls (a launch may add another
        // before it: the second provider's watch of a bundled console on Windows). H1: the first listener, the output
        // route's, the last statement of a launch before its adoption, after its claims.
        onData: (cb: (d: string) => void) => {
          state.maybeThrow(String(cb).includes('isDebugModeEnabled') ? 'debug onData' : dataCbs.length === 0 ? 'output onData' : 'onData')
          dataCbs.push(cb)
          return { dispose() {} }
        },
        onExit: (cb: (e: { exitCode: number }) => void) => { state.maybeThrow('onExit'); exitCbs.push(cb); return { dispose() {} } },
        write: io, resize: io, pause() {}, resume() {}, clear() {}, on() {}, kill() { state.fx(`kill ${file}`) },
        _agent: { inSocket: { on() {} } },
      }
      state.runs.push(rec)
      return rec
    },
  }
  return state
})

// H2: whether a process is gone, as the test says (a stand-in's pid is never a real process's).
vi.mock('../../../src/main/process-alive', () => ({ processGone: (pid: unknown) => { h.asked.push(pid as number); return !h.alive.has(pid as number) } }))
vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  return { ...real, logWarn: (...a: unknown[]) => { h.journal.push(`warn ${a.map(String).join(' ')}`); real.logWarn(...a) } }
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
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const refuse = (): never => { throw new Error('no program is started in this test') }
  return {
    ...real,
    execFile: ((_f: string, _a: string[], _o: unknown, cb?: (err: Error | null, stdout: string) => void) => {
      queueMicrotask(() => cb?.(new Error('no program is started in this test'), ''))
      return { on() {}, kill() {}, unref() {} }
    }) as unknown as typeof real.execFile,
    spawn: refuse as unknown as typeof real.spawn, spawnSync: refuse as unknown as typeof real.spawnSync,
    execFileSync: refuse as unknown as typeof real.execFileSync, execSync: refuse as unknown as typeof real.execSync,
    exec: refuse as unknown as typeof real.exec, fork: refuse as unknown as typeof real.fork,
  }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({
  getLogSupervisor: () => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : k === 'runEnd' ? () => h.fx('runEnd') : () => undefined) }),
  getTranscriptBinder: () => ({ registerRun: () => h.maybeThrow('registerRun'), notifyTranscriptPath() {}, endRun: () => h.fx('binderEndRun') }),
}))
// Each row a run's end and the session's end are handed, recorded as it starts.
vi.mock('../../../src/main/sessions/release-table', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/sessions/release-table')>()
  const tap = <T extends object>(calls: T): T =>
    Object.fromEntries(Object.entries(calls).map(([row, fn]) => [row, (...x: unknown[]) => { h.journal.push(`row ${row}`); return (fn as (...y: unknown[]) => unknown)(...x) }])) as T
  return {
    ...real,
    walkRunEnd: ((rows, cleanup, end) => real.walkRunEnd(tap(rows), tap(cleanup), end)) as typeof real.walkRunEnd,
    walkSessionEnd: ((rows, cleanup, end) => real.walkSessionEnd(tap(rows), tap(cleanup), end)) as typeof real.walkSessionEnd,
  }
})
vi.mock('../../../src/main/session-registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-registry')>()
  return {
    ...real,
    updateSessionMeta: (...a: Parameters<typeof real.updateSessionMeta>) => { h.maybeThrow('updateSessionMeta'); return real.updateSessionMeta(...a) },
    markPtySessionAlive: (id: string) => { h.maybeThrow('markPtySessionAlive'); return real.markPtySessionAlive(id) },
  }
})
vi.mock('../../../src/main/pty-input-guard', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/pty-input-guard')>()
  return { ...real, guardPtyIo: (...a: Parameters<typeof real.guardPtyIo>) => { h.maybeThrow('guardSessionPty'); return real.guardPtyIo(...a) } }
})
vi.mock('../../../src/main/sessions/launch-bindings', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/sessions/launch-bindings')>()
  return {
    ...real,
    noteLaunchProvider: (...a: Parameters<typeof real.noteLaunchProvider>) => { h.maybeThrow('noteLaunchProvider'); return real.noteLaunchProvider(...a) },
    bindLoggingRun: (...a: Parameters<typeof real.bindLoggingRun>) => { h.maybeThrow('bindLoggingRun'); return real.bindLoggingRun(...a) },
  }
})
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  ensureClaudeCliVersion: () => {},
  probeClaudeCliVersion: async () => null,
}))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => h.fx('teardownVisionSession') }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => ({ status: () => ({ enabled: true, listening: true, port: 51234 }), registerSession: () => '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60', unregisterSession: () => h.fx('gatewayUnregister') }),
  isExactBindSourceActive: () => true,
}))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => { h.onSettingsWrite?.(); h.fx('writeLocalSessionSettings'); return path.join(h.root, 'settings.json') },
  writeLocalSessionMcpConfig: () => path.join(h.root, 'mcp.json'),
  removeLocalSessionSettings: () => h.fx('removeLocalSessionSettings'), removeLocalSessionMcpConfig: () => h.fx('removeLocalSessionMcpConfig'),
  removeLocalSessionStatusUrl: () => h.fx('removeLocalSessionStatusUrl'),
}))
// The account maps are the real module's (the account mark a run on another machine notes is read through its door);
// what reads a profile's files or starts a watch is a stand-in.
vi.mock('../../../src/main/claude-account-identity', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/claude-account-identity')>()
  return {
    ...real,
    captureClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {},
    clearClaudeAccount: (id: string) => { h.fx('clearClaudeAccount'); real.clearClaudeAccount(id) },
    forgetClaudeAccountCapture: (id: string) => { h.fx('forgetClaudeAccountCapture'); real.forgetClaudeAccountCapture(id) },
    startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: (id: string) => { h.watched.delete(id); h.fx('stopWatchingAccountIdentity') },
    getWatchedProfileId: (id: string) => h.watched.get(id),
  }
})
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({
  getPtyIntegrityMonitor: () => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => { if (k === 'resetSession' || k === 'endSession') h.fx(String(k)) }) }),
}))
vi.mock('../../../src/main/watchdog/watchdog-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/watchdog/watchdog-manager')>()),
  getWatchdogManager: () => ({ startWatchdog: () => h.maybeThrow('startWatchdog'), stopWatchdog: () => {}, feedData: () => {}, noteRedrawTrigger: () => {}, noteResize: () => {} }),
}))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? h.settings : {}),
  readConfigChecked: (name: string) => ({ value: name === 'settings' ? h.settings : {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  getPrimaryProfileId: () => null,
  assertAccountActive: () => {},
  setupProfileLinks: () => {},
  syncPrimaryCredentialsWithGlobal: () => h.fx('syncPrimaryCredentialsWithGlobal'),
  backupProfileHomeToCanonical: (profileId: string) => h.fx(`backupProfileHomeToCanonical ${profileId}`),
  checkProfileCredentialFolders: () => Promise.resolve(),
  withProfileHome: (env: Record<string, string>) => ({ ...env }),
}))
vi.mock('../../../src/main/profile-consumers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/profile-consumers')>()),
  acquireProfileConsumer: () => () => {},
  pendingProfileRefresh: () => null,
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))
vi.mock('../../../src/main/hooks/session-token-files', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/hooks/session-token-files')>()
  return { ...real, forgetSessionTokenFiles: (id: string) => { h.forgotten.push(id); real.forgetSessionTokenFiles(id) } }
})
vi.mock('../../../src/main/sessions/kept-launches', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/sessions/kept-launches')>()),
  launchKeptForUpdate: (id: string) => h.keptForUpdate.has(id),
}))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))

const { spawnPty, killPty, killAllPty, isSessionWritable, writePty, resizePty } = await import('../../../src/main/pty-manager')
const { currentRun, endingRuns, session, heldKeys, accountOf, markTabClosed } = await import('../../../src/main/sessions/session-directory')
/** S2.7.4: nothing of the tab is kept but its account (session-directory.ts accountOf: a fact of the tab, written by
 *  its launch, kept from its session's end to its close, and let go of by the close's tab row, markTabClosed): a
 *  record left holds an account, and goes with it. */
function nothingKeptButTheAccount(id: string): boolean {
  if (session(id) === undefined) return true
  if (accountOf(id) === null) return false
  markTabClosed(id)
  return session(id) === undefined
}
const { RELEASE_ROWS, RUN_KEYS } = await import('../../../src/main/sessions/release-table')
const launchBindings = await import('../../../src/main/sessions/launch-bindings') as unknown as Record<string, unknown>
const { isPtySessionLive } = await import('../../../src/main/session-registry')
const { isSessionLiveOrStarting } = await import('../../../src/main/pty-manager')
const { ptyDataChannel } = await import('../../../src/shared/ipc-channels')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
const { effortHeldForTest, _emitForTest: emitEffort } = await import('../../../src/main/effort-tracker')
const { captureSlotHeldForTest, claimCaptureSlot } = await import('../../../src/main/canvas/canvas-evidence')
const processGoneModule = await import('../../../src/main/sessions/process-gone')
const { rememberSessionName, getRememberedName } = await import('../../../src/main/logging/session-name-sidecar')
const { noteRemoteSessionProfile, remoteSessionsOnProfile } = await import('../../../src/main/claude-account-identity')
const { noteSessionSpawnForCanvas, canvasCwdForSession } = await import('../../../src/main/canvas/canvas-session-link')
const reviewUsage = await import(/* @vite-ignore */ `../../../src/main/${PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)}-review-usage`) as Record<string, (...a: unknown[]) => unknown>

const win = { webContents: { send: (ch: string, d: unknown) => { h.sent.push([ch, d]); if (ch.startsWith('pty:exit:')) h.journal.push(`fx pty:exit ${String(d)}`) } }, isDestroyed: () => false } as never
let project = ''

beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'holes-')))
  project = path.join(h.root, 'project')
  fs.mkdirSync(project, { recursive: true })
  composeProviders()
  const real = PROVIDER_IDS.map((id) => tryGetProviderPackage(id)!)
  _resetProviderRegistryForTest()
  for (const pkg of real) {
    const own = pkg.id === DEFAULT_PROVIDER_ID
      ? { resolveBinary: () => ({ cmd: 'claude', args: [] }), buildSpawnCommand: () => ({ cmd: 'stand-in-shell', args: [], env: {} }), ingestSessionTelemetry: () => ({ stop() {} }) }
      // The second provider's, as teardown-ledger-part-2.test.ts has them: its hook file and its command, nothing written.
      : {
        resolveBinary: () => ({ cmd: 'stand-in-agent', args: [] }),
        prepareSessionHooks: (sessionId: string) => ({ hookFile: path.join(h.root, 'hooks', sessionId, 'hook.json'), dispose() {} }),
        buildSpawnCommand: standInBuilder((o) => ({
          cmd: 'stand-in-agent', args: [], env: { ...((o.realmLaunch as { env?: Record<string, string> } | undefined)?.env ?? {}) }, hooksInstalled: !!o[`${SECOND}Hooks`],
        })),
        ingestSessionTelemetry: () => ({ stop() {} }),
      }
    const session = Object.assign(Object.create(Object.getPrototypeOf(pkg.session) as object), pkg.session, own)
    registerProviderPackage({ ...pkg, session, capabilities: { ...pkg.capabilities, 'session.launch': { state: 'supported' } } } as never)
  }
})
afterAll(() => {
  _resetProviderRegistryForTest()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(h.root).startsWith('holes-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(h.root, { recursive: true, force: true })
})
afterEach(() => {
  h.throwAt = null
  h.onSettingsWrite = null
  h.keptForUpdate.clear()
  h.alive.clear()
  vi.useRealTimers()
  killAllPty()
  for (const r of h.runs) r.exit(0)
  h.runs.length = 0
  h.watched.clear()
  h.forgotten.length = 0
})

let n = 0
const sid = (tag: string): string => `hole-${++n}-${tag}`
const started = (id: string): Promise<void> => vi.waitFor(() => { if (!isSessionWritable(id)) throw new Error(`${id} has not started`) }, { interval: 1, timeout: 3000 })
/** The tab kinds on this computer through node-pty: the default provider's agent tab, and a terminal. */
const KINDS = {
  agent: () => ({ cwd: project, provider: DEFAULT_PROVIDER_ID }),
  terminal: () => ({ cwd: project, shellOnly: true, plainTerminal: true }),
} as const
type Kind = keyof typeof KINDS
/** A legacy SSH tab (node-pty runs ssh). */
const SSH = { username: 'dev', host: 'box.example.com', port: 2222, remotePath: '~' }
const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
/** An account lease the second provider's launch holds (its account is its lease). */
const lease = () => ({ id: 1, accountId: 'acct-holes', providerId: SECOND, kind: 'session', ownerId: 'holes', released: false, releases: 0, release() { this.releases++ } })
/** H1 and H3 on the other kinds of this computer's node-pty: legacy SSH (a Claude Code tab on another machine; it
 *  holds no run key: no run of the logs is registered for it, and it writes no file, mints no token and captures no
 *  account here) and the second provider's own tab (its gateway token its one key, with logging off). The tabs through
 *  the session helper, here and on another machine: teardown-ledger-helpers.test.ts (RUN_KEYS_HELD, restartedAsTerminal,
 *  throwsAfterAdoption). */
const MORE = {
  ssh: () => ({ ssh: SSH }),
  second: () => ({ cwd: project, provider: SECOND, [`${SECOND}Launch`]: { lease: lease(), executable: path.join(h.root, 'bin', 'agent'), env: { PATH: '/usr/bin' }, sessionsDir: path.join(h.root, 'realm', 'sessions') } }),
} as const
type More = keyof typeof MORE
async function start(id: string, kind: Kind = 'agent'): Promise<StandIn> {
  h.settings = { loggingEnabled: true }
  spawnPty(win, id, KINDS[kind]() as never)
  await started(id)
  if (kind === 'agent') h.watched.set(id, `profile-${id}`)
  return h.runs[h.runs.length - 1]
}

describe('H7: the effort entry goes at the session\'s end, not only at a Stop', () => {
  /** A hook event that reports the effort, with no Stop after it: a turn still running. */
  const midTurn = (id: string): void => { emitEffort({ event: 'UserPromptSubmit', sessionId: id, payload: { effort: { level: 'high' } } } as never) }

  for (const kind of Object.keys(KINDS) as Kind[]) {
    it(`${kind}: a session that ends mid-turn (its own exit) lets go of it`, async () => {
      const id = sid(`h7-exit-${kind}`)
      const run = await start(id, kind)
      midTurn(id)
      expect(effortHeldForTest(id), 'held while the session runs').toBe(true)
      run.exit(0)
      expect(effortHeldForTest(id), 'gone at the session\'s end').toBe(false)
    })

    it(`${kind}: a close mid-turn keeps it until the session's end (its exit), then lets go of it`, async () => {
      const id = sid(`h7-close-${kind}`)
      const run = await start(id, kind)
      midTurn(id)
      killPty(id, { reason: 'close' })
      expect(effortHeldForTest(id), 'a kill is not the session\'s end').toBe(true)
      run.exit(0)
      expect(effortHeldForTest(id)).toBe(false)
    })
  }

  it('a Restart\'s stale exit keeps the new run\'s entry (the session has not ended)', async () => {
    const id = sid('h7-stale')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    await start(id)
    midTurn(id)
    old.exit(0)
    expect(effortHeldForTest(id), 'a stale exit ends no session').toBe(true)
  })
})

describe('H9: the capture time goes at the session\'s end', () => {
  for (const kind of Object.keys(KINDS) as Kind[]) {
    it(`${kind}: a session that captured lets go of its capture time at its end (its own exit)`, async () => {
      const id = sid(`h9-exit-${kind}`)
      const run = await start(id, kind)
      expect(claimCaptureSlot(id), 'a first capture is allowed').toBe(true)
      expect(captureSlotHeldForTest(id), 'held while the session runs').toBe(true)
      run.exit(0)
      expect(captureSlotHeldForTest(id), 'gone at the session\'s end').toBe(false)
    })

    it(`${kind}: a close keeps it until the session's end (its exit), then lets go of it`, async () => {
      const id = sid(`h9-close-${kind}`)
      const run = await start(id, kind)
      claimCaptureSlot(id)
      killPty(id, { reason: 'close' })
      expect(captureSlotHeldForTest(id), 'a kill is not the session\'s end').toBe(true)
      run.exit(0)
      expect(captureSlotHeldForTest(id)).toBe(false)
    })
  }

  it('a Restart\'s stale exit keeps the new run\'s capture time (its rate limit still holds)', async () => {
    const id = sid('h9-stale')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    await start(id)
    claimCaptureSlot(id)
    old.exit(0)
    expect(captureSlotHeldForTest(id), 'a stale exit ends no session').toBe(true)
    expect(claimCaptureSlot(id), 'and a second capture at once is still refused').toBe(false)
  })
})

describe('H4: a write or resize error ends the run through the release table', () => {
  const kills = (from: number): string[] => h.journal.slice(from).filter((l) => l.startsWith('fx kill '))
  const outputSent = (id: string, text: string): boolean => h.sent.some(([ch, d]) => ch === ptyDataChannel(id) && String(d).includes(text))
  const exitsOf = (id: string): Array<[string, unknown]> => h.sent.filter(([ch]) => ch === `pty:exit:${id}`)

  for (const kind of Object.keys(KINDS) as Kind[]) {
    for (const code of ['EPIPE', 'EIO']) {
      for (const how of ['write', 'resize'] as const) {
        it(`${kind}: ${code} on a ${how}: the process is killed, its later output refused, a later kill finds nothing, its exit ends the session once`, async () => {
          vi.useFakeTimers()
          const id = sid(`h4-${kind}-${code}-${how}`)
          spawnPty(win, id, KINDS[kind]() as never)
          const run = h.runs[h.runs.length - 1]
          // The launch line's hold ends first (300 ms), so a write reaches the process.
          await vi.advanceTimersByTimeAsync(301)
          const live = currentRun(id)
          expect(live, 'the run is its session\'s').not.toBeNull()
          const from = h.journal.length
          run.failWith = code
          if (how === 'write') writePty(id, 'after the break\r')
          else resizePty(id, 100, 30)
          run.failWith = null
          expect(kills(from), 'killed once, through the end of its run').toHaveLength(1)
          expect(currentRun(id), 'the run is its session\'s no more').toBeNull()
          expect(endingRuns(id), 'and it is ending until its exit').toEqual([live])
          run.feed('late output after the break\r\n')
          expect(outputSent(id, 'late output after the break'), 'its later output is refused').toBe(false)
          killPty(id, { reason: 'close' })
          expect(kills(from), 'a later kill finds nothing to kill').toHaveLength(1)
          run.exit(0)
          expect(exitsOf(id), 'its exit is the session\'s end, told once').toHaveLength(1)
          expect(endingRuns(id)).toEqual([])
        })
      }
    }
  }

  it('another error on a write is thrown to the caller, as before, and ends nothing', async () => {
    vi.useFakeTimers()
    const id = sid('h4-other')
    spawnPty(win, id, KINDS.agent() as never)
    const run = h.runs[h.runs.length - 1]
    await vi.advanceTimersByTimeAsync(301)
    const from = h.journal.length
    run.failWith = 'EINVAL'
    expect(() => writePty(id, 'x')).toThrow('broken pipe')
    run.failWith = null
    expect(kills(from)).toEqual([])
    expect(currentRun(id)).not.toBeNull()
  })
})

describe('H3: a launch that throws after its process was adopted ends that process and the session', () => {
  /** The statements between the adoption and the exit point that can throw, by the tab kinds that reach each. */
  const AT: Record<Kind | More, string[]> = {
    agent: ['onExit', 'noteLaunchProvider', 'guardSessionPty', 'updateSessionMeta', 'startWatchdog', 'bindLoggingRun', 'registerRun', 'debug onData', 'markPtySessionAlive'],
    terminal: ['onExit', 'guardSessionPty', 'updateSessionMeta', 'bindLoggingRun', 'debug onData', 'markPtySessionAlive'],
    // Legacy SSH: no launch provider here, its Watchdog arms later, in its flow, and no run of the logs is registered.
    ssh: ['onExit', 'guardSessionPty', 'updateSessionMeta', 'bindLoggingRun', 'debug onData', 'markPtySessionAlive'],
    // The second provider's tab: its own log binder (off here), not the transcript binder's run.
    second: ['onExit', 'noteLaunchProvider', 'guardSessionPty', 'updateSessionMeta', 'startWatchdog', 'bindLoggingRun', 'debug onData', 'markPtySessionAlive'],
  }
  // A held row (S2.9) is handed no call (its walk lets go of what a tab holds under it): not in these journals.
  const CALLED = RELEASE_ROWS.filter((r) => !('held' in r && r.held))
  const RUN_END = CALLED.filter((r) => ['kill-head', 'kill', 'cleanup', 'kill-tail'].includes(r.block)).map((r) => `row ${r.row}`)
  const SESSION_END = CALLED.filter((r) => ['session-end', 'session-end-tail'].includes(r.block)).map((r) => `row ${r.row}`)
  const rowsOf = (block: string): string[] => CALLED.filter((r) => r.block === block).map((r) => `row ${r.row}`)
  /** The session's end as walked: its rows, the cleanup rows again at T3's place, its tail rows. */
  const T5 = [...rowsOf('session-end'), ...rowsOf('cleanup'), ...rowsOf('session-end-tail')]

  for (const kind of [...Object.keys(KINDS), ...Object.keys(MORE)] as Array<Kind | More>) {
    for (const at of AT[kind]) {
      it(`${kind}, a throw at ${at}: killed, its run's end and the session's end walked once, nothing live, the error to the caller`, () => {
        const id = sid(`h3-${kind}-${at.replace(/\s/g, '-')}`)
        h.settings = { loggingEnabled: true }
        h.throwAt = at
        const from = h.journal.length
        const options = kind in KINDS ? KINDS[kind as Kind]() : MORE[kind as More]()
        expect(() => spawnPty(win, id, options as never), 'the error reaches the caller').toThrow(`injected at ${at}`)
        h.throwAt = null
        if (at === 'onExit') expect(nothingKeptButTheAccount(id), 'no exit can be heard: nothing of it is kept, at once').toBe(true)
        const seen = h.journal.slice(from)
        const run = h.runs[h.runs.length - 1]
        expect(seen.filter((l) => l.startsWith('fx kill ')), 'the process is killed, once').toHaveLength(1)
        // The spawn's own kill of the process it replaces (none here) walks the run's end first; the failed run's comes after it.
        const failed = seen.slice(seen.lastIndexOf('row windDown'))
        expect(failed.filter((l) => l.startsWith('row ')), 'every row of the failed run\'s end, then of the session\'s end, once, in order').toEqual([...RUN_END, ...T5])
        expect(isPtySessionLive(id), 'the session is not live').toBe(false)
        expect(isSessionLiveOrStarting(id), 'main holds no run and no start of it').toBe(false)
        expect(currentRun(id)).toBeNull()
        expect(h.sent.filter(([ch]) => ch === `pty:exit:${id}`), 'the tab is told once').toEqual([[`pty:exit:${id}`, -1]])
        // Its exit, when it comes, ends nothing again.
        const later = h.journal.length
        run.exit(0)
        expect(h.journal.slice(later).filter((l) => SESSION_END.includes(l)), 'no second session end').toEqual([])
        expect(h.sent.filter(([ch]) => ch === `pty:exit:${id}`), 'still told once').toHaveLength(1)
        // Its record goes at its exit; with a throw at the exit listener's own registration no exit can be heard, so the
        // session's end lets go of the run at once (process-gone.ts sessionEndedBeforeExit) and the record is gone already.
        expect(nothingKeptButTheAccount(id), 'nothing of it is kept after its exit').toBe(true)
      })
    }
  }
})

describe('H2: a killed process whose exit is never reported: the session ends at the grace only when it is gone', () => {
  const { EXIT_GRACE_MS: GRACE, GONE_RECHECK_MS: RECHECK, GONE_RECHECKS: RECHECKS } = processGoneModule
  const exitsOf = (id: string): unknown[] => h.sent.filter(([ch]) => ch === `pty:exit:${id}`).map(([, d]) => d)
  const pidOf = (run: StandIn): number => run.handle.pid as number
  const backups = (id: string): number => h.journal.filter((l) => l === `fx backupProfileHomeToCanonical profile-${id}`).length
  const ended = (id: string, run: StandIn, kind: Kind, n: number): void => {
    expect(exitsOf(id), 'the tab told').toHaveLength(n)
    expect(isPtySessionLive(id), 'the session live').toBe(n === 0)
    if (kind === 'agent') expect(backups(id), 'the account backed up, after a confirmed end only').toBe(n)
    void run
  }

  for (const kind of Object.keys(KINDS) as Kind[]) {
    for (const reason of ['close', 'quit'] as const) {
      it(`${kind}, a ${reason}: gone at the grace, the session ends there, once; its exit later ends nothing again`, async () => {
        const id = sid(`h2-gone-${kind}-${reason}`)
        const run = await start(id, kind)
        vi.useFakeTimers()
        killPty(id, { reason })
        await vi.advanceTimersByTimeAsync(GRACE - 1)
        ended(id, run, kind, 0)
        await vi.advanceTimersByTimeAsync(1)
        ended(id, run, kind, 1)
        expect(h.asked, 'the process table asked about its process').toContain(pidOf(run))
        expect(endingRuns(id), 'its run is ending no more: its process is gone').toEqual([])
        expect(session(id), 'nothing of the tab is kept, with no exit ever reported').toBeUndefined()
        run.exit(0)
        ended(id, run, kind, 1)
      })
    }

    it(`${kind}: still there at the grace, nothing ends; asked again slowly, and the session ends when it is gone`, async () => {
      const id = sid(`h2-later-${kind}`)
      const run = await start(id, kind)
      h.alive.add(pidOf(run))
      vi.useFakeTimers()
      killPty(id, { reason: 'close' })
      await vi.advanceTimersByTimeAsync(GRACE)
      ended(id, run, kind, 0)
      await vi.advanceTimersByTimeAsync(RECHECK * 2)
      ended(id, run, kind, 0)
      expect(h.asked.filter((p) => p === pidOf(run)), 'at the grace, then once a re-ask').toHaveLength(3)
      h.alive.delete(pidOf(run))
      await vi.advanceTimersByTimeAsync(RECHECK)
      ended(id, run, kind, 1)
      expect(session(id), 'nothing of the tab is kept once it is gone').toBeUndefined()
      await vi.advanceTimersByTimeAsync(RECHECK * (RECHECKS + 2))
      expect(h.asked.filter((p) => p === pidOf(run)), 'not asked after its end').toHaveLength(4)
    })
  }

  it('never gone: asked a bounded number of times, then one line names what stays held; the tab is never told', async () => {
    const id = sid('h2-never')
    const run = await start(id)
    h.alive.add(pidOf(run))
    vi.useFakeTimers()
    const from = h.journal.length
    killPty(id, { reason: 'close' })
    await vi.advanceTimersByTimeAsync(GRACE + RECHECK * (RECHECKS + 5))
    expect(h.asked.filter((p) => p === pidOf(run)), 'the grace, then each re-ask').toHaveLength(RECHECKS + 1)
    const lines = h.journal.slice(from).filter((l) => l.startsWith('warn ') && l.includes(id))
    expect(lines, 'one line').toHaveLength(1)
    expect(lines[0], 'it names its process and what stays held').toMatch(new RegExp(`${pidOf(run)}.*held`))
    for (const key of RUN_KEYS) expect(lines[0], `it names the key ${key} its run still holds`).toContain(key)
    ended(id, run, 'agent', 0)
    expect(vi.getTimerCount(), 'no timer of it is left').toBe(0)
    // Its exit, if it ever comes, is the session's end.
    run.exit(0)
    ended(id, run, 'agent', 1)
  })

  for (const [again, held] of [['agent', false], ['terminal', true]] as const) {
    it(`never gone, a stale run (a Restart's old process, the new ${again === 'agent' ? 'agent' : 'terminal'} run current): its line names only the keys it holds, never the newer run's`, async () => {
      const id = sid(`h2-never-stale-${again}`)
      const old = await start(id)
      h.alive.add(pidOf(old))
      vi.useFakeTimers()
      const from = h.journal.length
      killPty(id, { reason: 'restart' })
      await start(id, again)
      await vi.advanceTimersByTimeAsync(GRACE + RECHECK * (RECHECKS + 5))
      const lines = h.journal.slice(from).filter((l) => l.startsWith('warn ') && l.includes(`process ${pidOf(old)} `))
      expect(lines, 'one line').toHaveLength(1)
      expect(lines[0], 'its exit is a stale one: the tab goes on').toContain('its exit is a stale one')
      expect(lines[0], 'and no scope waits on it').not.toContain('in its scope')
      // An agent run again took each key from the old run (the old holds none); a terminal took none (the old run holds all).
      for (const key of RUN_KEYS) expect(lines[0].includes(key), `the key ${key} is named only if the old run holds it`).toBe(held)
      expect(lines[0].includes('keys none'), 'none when the old run holds none').toBe(!held)
    })
  }

  it('never gone while a start of the tab is pending: its line says its exit waits on that start, never that it is stale', async () => {
    const id = sid('h2-never-pending')
    const old = await start(id)
    h.alive.add(pidOf(old))
    vi.useFakeTimers()
    const from = h.journal.length
    killPty(id, { reason: 'restart' })
    const prep = (await import('../../../src/main/pty-manager')).beginSpawnPreparation(win, id, null)
    await vi.advanceTimersByTimeAsync(GRACE + RECHECK * (RECHECKS + 5))
    const lines = h.journal.slice(from).filter((l) => l.startsWith('warn ') && l.includes(`process ${pidOf(old)} `))
    expect(lines, 'one line').toHaveLength(1)
    expect(lines[0], 'its exit waits on the pending start').toContain('a start of the tab is pending')
    expect(lines[0], 'never called stale while the start may not land').not.toContain('its exit is a stale one')
    expect(lines[0], 'and no scope waits on it yet').not.toContain('in its scope')
    prep.abandon()
  })

  it('its exit during the re-asks: the session ends once, and the re-ask stops', async () => {
    const id = sid('h2-exit-between')
    const run = await start(id, 'terminal')
    h.alive.add(pidOf(run))
    vi.useFakeTimers()
    killPty(id, { reason: 'close' })
    await vi.advanceTimersByTimeAsync(GRACE + RECHECK)
    run.exit(0)
    ended(id, run, 'terminal', 1)
    const asked = h.asked.length
    await vi.advanceTimersByTimeAsync(RECHECK * (RECHECKS + 2))
    expect(h.asked.length, 'not asked again').toBe(asked)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a Restart\'s old process gone at the grace: its exit is stale, the new run and the session go on', async () => {
    const id = sid('h2-restart')
    const old = await start(id, 'terminal')
    vi.useFakeTimers()
    killPty(id, { reason: 'restart' })
    await start(id, 'terminal')
    await vi.advanceTimersByTimeAsync(GRACE)
    expect(h.asked, 'asked about the old process').toContain(pidOf(old))
    expect(exitsOf(id), 'the tab is not told').toEqual([])
    expect(isPtySessionLive(id)).toBe(true)
    expect(currentRun(id), 'the new run is current').not.toBeNull()
  })

  it('a pid of 0 (a helper tab\'s terminal): not asked, left to its own end', async () => {
    const id = sid('h2-pid0')
    const saved = h.nextPid
    h.nextPid = 0
    const run = await start(id, 'terminal')
    h.nextPid = saved
    vi.useFakeTimers()
    const asked = h.asked.length
    killPty(id, { reason: 'close' })
    await vi.advanceTimersByTimeAsync(GRACE + RECHECK * (RECHECKS + 2))
    expect(h.asked.length, 'never asked').toBe(asked)
    ended(id, run, 'terminal', 0)
    run.exit(0)
    ended(id, run, 'terminal', 1)
  })
})

describe('H1: an older run whose process is gone lets go of the keys still its own; a newer run\'s stay', () => {
  /** What the five keys' releases call, as the journal names them. */
  const KEYED = ['fx binderEndRun', 'fx gatewayUnregister', 'fx removeLocalSessionSettings', 'fx removeLocalSessionMcpConfig', 'fx removeLocalSessionStatusUrl',
    'fx clearClaudeAccount', 'fx forgetClaudeAccountCapture', 'fx stopWatchingAccountIdentity']
  const keyed = (from: number): string[] => h.journal.slice(from).filter((l) => KEYED.includes(l) || l.startsWith('fx backupProfileHomeToCanonical') || l === 'fx syncPrimaryCredentialsWithGlobal')
  const exitsOf = (id: string): unknown[] => h.sent.filter(([ch]) => ch === `pty:exit:${id}`)

  it('a same-kind Restart, its old exit after the new run (stale): nothing is let go of, the new run took every key again', async () => {
    const id = sid('h1-same')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    await start(id)
    const from = h.journal.length
    old.exit(0)
    expect(keyed(from), 'no key is the old run\'s any more').toEqual([])
    expect(exitsOf(id), 'a stale exit tells the tab nothing').toEqual([])
  })

  it('a Restart to another kind (a terminal), its old exit stale: the five keys go, in the table\'s order, and nothing else', async () => {
    const id = sid('h1-other')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    await start(id, 'terminal')
    const from = h.journal.length
    old.exit(0)
    expect(keyed(from), 'the binder\'s run, the token, the three files, the account capture, the watch (with its backup and sync)').toEqual([
      'fx binderEndRun', 'fx gatewayUnregister', 'fx removeLocalSessionSettings', 'fx removeLocalSessionMcpConfig', 'fx removeLocalSessionStatusUrl',
      'fx forgetClaudeAccountCapture', 'fx stopWatchingAccountIdentity', `fx backupProfileHomeToCanonical profile-${id}`, 'fx syncPrimaryCredentialsWithGlobal',
    ])
    expect(exitsOf(id), 'still stale: the tab is told nothing').toEqual([])
    expect(isPtySessionLive(id), 'the session goes on').toBe(true)
    // The new run's own end, later, lets go by id as before (it holds no key; nothing of the old run's is left to go twice).
    const end = h.journal.length
    h.runs[h.runs.length - 1].exit(0)
    expect(h.journal.slice(end), 'the session\'s end runs its rows by id').toContain('fx clearClaudeAccount')
  })

  it('each key\'s release lets go of what the session\'s end lets go of for it, bar the capture\'s one named difference (a drift guard)', async () => {
    // A session's own end: its keyed rows, by id.
    const ended = sid('h1-drift-end')
    const run = await start(ended)
    let from = h.journal.length
    run.exit(0)
    const atEnd = keyed(from)
    // A run's stale exit after a Restart to a terminal: the releases its claims gave.
    const restarted = sid('h1-drift-key')
    const old = await start(restarted)
    killPty(restarted, { reason: 'restart' })
    await start(restarted, 'terminal')
    from = h.journal.length
    old.exit(0)
    const atKey = keyed(from).map((l) => l.replace(`profile-${restarted}`, `profile-${ended}`))
    // By design the capture's release leaves the account mark a newer run on another machine noted (the session's end
    // clears it too). The doors (a served token, files kept for an update) are asked by both and shut here.
    expect(atKey, 'the same calls, in the same order').toEqual(atEnd.map((l) => (l === 'fx clearClaudeAccount' ? 'fx forgetClaudeAccountCapture' : l)))
    expect(atEnd, 'and every key is let go of').toHaveLength(9)
  })

  it('legacy SSH: a Claude Code tab holds no run key, so a Restart to an agent tab and its old exit leave the new run\'s keys', async () => {
    const id = sid('h1-ssh')
    h.settings = { loggingEnabled: true }
    spawnPty(win, id, MORE.ssh() as never)
    const old = h.runs[h.runs.length - 1]
    expect(heldKeys(id), 'no key: nothing of a run is acquired here for it').toEqual([])
    killPty(id, { reason: 'restart' })
    await start(id)
    const keys = heldKeys(id)
    expect(keys.length, 'the agent run\'s keys').toBeGreaterThan(0)
    const from = h.journal.length
    old.exit(0)
    expect(keyed(from), 'nothing let go of').toEqual([])
    expect(heldKeys(id), 'the new run\'s keys stay').toEqual(keys)
    expect(exitsOf(id), 'still stale: the tab is told nothing').toEqual([])
  })

  const holdsToken = (id: string): boolean => (launchBindings[`holds${SECOND[0].toUpperCase()}${SECOND.slice(1)}GatewayToken`] as (sid: string) => boolean)(id)
  const startSecond = async (id: string): Promise<StandIn> => {
    h.settings = { loggingEnabled: true }
    spawnPty(win, id, MORE.second() as never)
    await started(id)
    return h.runs[h.runs.length - 1]
  }

  it('the second provider\'s tab Restarted as a terminal, its old exit stale: its one key, the gateway token, goes', async () => {
    const id = sid('h1-second')
    const old = await startSecond(id)
    expect(holdsToken(id), 'its launch minted the session\'s token').toBe(true)
    expect(heldKeys(id), 'its one key').toEqual(['gatewayToken'])
    killPty(id, { reason: 'restart' })
    await start(id, 'terminal')
    const from = h.journal.length
    old.exit(0)
    // (The kill's own rows let go of the token first, as before; the key's release is one call more, a token already gone.)
    expect(keyed(from), 'the token\'s release, through its port').toEqual(['fx gatewayUnregister'])
    expect(holdsToken(id), 'no token record').toBe(false)
    expect(heldKeys(id), 'no key left').toEqual([])
    expect(exitsOf(id), 'still stale: the tab is told nothing').toEqual([])
  })

  it('the second provider\'s tab Restarted as itself, its old exit stale: the newer run\'s token stays', async () => {
    const id = sid('h1-second-again')
    const old = await startSecond(id)
    killPty(id, { reason: 'restart' })
    await startSecond(id)
    expect(holdsToken(id), 'the newer launch minted its own').toBe(true)
    const from = h.journal.length
    old.exit(0)
    expect(keyed(from), 'nothing let go of').toEqual([])
    expect(holdsToken(id), 'the newer run\'s token stays').toBe(true)
    expect(heldKeys(id), 'the newer run\'s key').toEqual(['gatewayToken'])
  })

  it('a Restart to another kind keeps what is not a key: a pinned vision target, a pending name, a review used, a canvas link', async () => {
    const id = sid('h1-four')
    const old = await start(id)
    rememberSessionName(id, 'h1 tab')
    reviewUsage.recordReview(id, { inputTokens: 1, outputTokens: 1, rateLimit: null })
    killPty(id, { reason: 'restart' })
    noteSessionSpawnForCanvas(id, { cwd: project } as never)
    await start(id, 'terminal')
    const from = h.journal.length
    old.exit(0)
    expect(h.journal.slice(from), 'the vision target stays').not.toContain('fx teardownVisionSession')
    expect(getRememberedName(id), 'the pending name stays').not.toBeNull()
    expect(reviewUsage.getUsage(id), 'the review usage stays').not.toBeNull()
    expect(canvasCwdForSession(id), 'the canvas link stays').toBeDefined()
  })

  it('a Restart to a tab on another machine (legacy SSH), its old exit stale: the account mark the newer run noted stays', async () => {
    const id = sid('h1-remote')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    spawnPty(win, id, { ssh: SSH } as never)
    await started(id)
    // Its status line names the account it is signed in as, one this computer holds (account-usage.ts, through the
    // identity module's own door).
    noteRemoteSessionProfile(id, 'profile-remote')
    const from = h.journal.length
    old.exit(0)
    expect(remoteSessionsOnProfile('profile-remote'), 'the newer run\'s account mark stays').toEqual([id])
    expect(keyed(from), 'the old run\'s capture goes, and only what it took').toContain('fx forgetClaudeAccountCapture')
    // The session's own end, later, lets go of it with the rest.
    h.runs[h.runs.length - 1].exit(0)
    expect(remoteSessionsOnProfile('profile-remote'), 'gone at the session\'s end').toEqual([])
  })

  it('a Restart to another kind whose old exit parks on a start that then lands: the old run\'s keys go when it lands', async () => {
    const id = sid('h1-parked')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    const prep = (await import('../../../src/main/pty-manager')).beginSpawnPreparation(win, id, null)
    old.exit(0)
    const from = h.journal.length
    prep.spawn(KINDS.terminal() as never)
    // (A spawn syncs the primary's credentials before it starts: that line is the spawn's, not a release.)
    const released = keyed(from)
    expect(released.slice(released.indexOf('fx binderEndRun')), 'let go of as the start lands').toEqual([
      'fx binderEndRun', 'fx gatewayUnregister', 'fx removeLocalSessionSettings', 'fx removeLocalSessionMcpConfig', 'fx removeLocalSessionStatusUrl',
      'fx forgetClaudeAccountCapture', 'fx stopWatchingAccountIdentity', `fx backupProfileHomeToCanonical profile-${id}`, 'fx syncPrimaryCredentialsWithGlobal',
    ])
    expect(exitsOf(id)).toEqual([])
  })

  /** Every key's release, as a run that took each key again lets go of them, in the table's order. */
  const ALL_RELEASED = [
    'fx binderEndRun', 'fx gatewayUnregister', 'fx removeLocalSessionSettings', 'fx removeLocalSessionMcpConfig', 'fx removeLocalSessionStatusUrl',
    'fx forgetClaudeAccountCapture', 'fx stopWatchingAccountIdentity', `fx backupProfileHomeToCanonical profile-`, 'fx syncPrimaryCredentialsWithGlobal',
  ]
  /** What the session's end runs by the tab's id (its rows, which leave a key a newer run holds). */
  const SESSION_END_KEYED = [
    'fx binderEndRun', 'fx gatewayUnregister', 'fx removeLocalSessionSettings', 'fx removeLocalSessionMcpConfig', 'fx removeLocalSessionStatusUrl',
    'fx clearClaudeAccount', 'fx stopWatchingAccountIdentity', 'fx syncPrimaryCredentialsWithGlobal',
  ]
  const withId = (lines: string[], id: string): string[] => lines.map((l) => (l === 'fx backupProfileHomeToCanonical profile-' ? `${l}${id}` : l))

  it('two runs gone while one start is pending: the later exit lets go of nothing then (the start has not claimed anything); the start abandoned, its keys go, then the session\'s end', async () => {
    const id = sid('h1-second-parked')
    const first = await start(id)
    killPty(id, { reason: 'restart' })
    const second = await start(id)
    killPty(id, { reason: 'restart' })
    const prep = (await import('../../../src/main/pty-manager')).beginSpawnPreparation(win, id, null)
    first.exit(0)
    let from = h.journal.length
    second.exit(0)
    expect(h.forgotten, 'a later exit does not give back what the pending start set aside, by the tab\'s id').not.toContain(id)
    expect(keyed(from), 'a later exit the start does not keep lets go of nothing while the start is pending').toEqual([])
    expect(exitsOf(id), 'the tab is told nothing yet').toEqual([])
    // The start abandoned: the first parked exit is the session's end. The second run took every key again; its keys go
    // first, so none of them is a newer holder that the end's rows would leave.
    from = h.journal.length
    prep.abandon()
    expect(keyed(from), 'the later run\'s keys, then the session\'s end runs every keyed row, by id').toEqual([...withId(ALL_RELEASED, id), ...SESSION_END_KEYED])
    expect(exitsOf(id), 'told once, with the first exit').toEqual([[`pty:exit:${id}`, 0]])
  })

  it('two runs gone while one start is pending, the start landing: the later run\'s keys go with the first\'s, at the landing', async () => {
    const id = sid('h1-second-parked-lands')
    const first = await start(id)
    killPty(id, { reason: 'restart' })
    const second = await start(id)
    killPty(id, { reason: 'restart' })
    const prep = (await import('../../../src/main/pty-manager')).beginSpawnPreparation(win, id, null)
    first.exit(0)
    second.exit(0)
    const from = h.journal.length
    prep.spawn(KINDS.terminal() as never)
    const released = keyed(from)
    expect(released.slice(released.indexOf('fx binderEndRun')), 'the second run took every key again; the terminal takes none: all go as it lands').toEqual(withId(ALL_RELEASED, id))
    expect(exitsOf(id), 'the replaced runs\' exits tell the tab nothing').toEqual([])
    expect(heldKeys(id), 'no key left').toEqual([])
  })

  it('the newer run is the one parked (it exited first), the older one the later exit: the same, whichever way round', async () => {
    const id = sid('h1-newer-parked')
    const first = await start(id)
    killPty(id, { reason: 'restart' })
    const second = await start(id)
    killPty(id, { reason: 'restart' })
    const prep = (await import('../../../src/main/pty-manager')).beginSpawnPreparation(win, id, null)
    const from = h.journal.length
    second.exit(0)
    first.exit(0)
    expect(keyed(from), 'neither exit lets go of anything while the start is pending').toEqual([])
    // Abandoned: the parked run's own keys are the session's end's rows, by id (the account watch still names its profile,
    // so its backup runs); the older run holds none.
    prep.abandon()
    expect(keyed(from), 'the session\'s end alone').toEqual([...SESSION_END_KEYED.slice(0, 7), `fx backupProfileHomeToCanonical profile-${id}`, SESSION_END_KEYED[7]])
    expect(exitsOf(id), 'told once').toEqual([[`pty:exit:${id}`, 0]])
  })

  it('a Restart whose start the old exit parks on, that start failing before its adoption: no claim of it is a newer holder at the parked end', async () => {
    const id = sid('h1-failed-landing')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    const prep = (await import('../../../src/main/pty-manager')).beginSpawnPreparation(win, id, null)
    old.exit(0)
    const from = h.journal.length
    // Its process started, its files, token, account capture and watch claimed and taken; then it threw before its adoption.
    h.throwAt = 'output onData'
    expect(() => prep.spawn(KINDS.agent() as never)).toThrow('injected at output onData')
    h.throwAt = null
    const released = keyed(from)
    // (Its own unwinding let go of its token, files and account by id first, the watch's profile with them: no backup.)
    expect(released.slice(released.indexOf('fx binderEndRun')), 'the parked end runs every keyed row, by id, as before the key table').toEqual([
      'fx binderEndRun', 'fx gatewayUnregister', 'fx removeLocalSessionSettings', 'fx removeLocalSessionMcpConfig', 'fx removeLocalSessionStatusUrl',
      'fx clearClaudeAccount', 'fx stopWatchingAccountIdentity', 'fx syncPrimaryCredentialsWithGlobal',
    ])
    expect(exitsOf(id), 'the tab is told the parked exit, once').toEqual([[`pty:exit:${id}`, 0]])
  })

  it('the key is claimed before the write: an older run\'s end that falls between the claim and the write lets go of nothing of the new run\'s', async () => {
    const id = sid('h1-race')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    let from = -1
    h.onSettingsWrite = () => { h.onSettingsWrite = null; from = h.journal.length; old.exit(0) }
    await start(id)
    expect(from, 'the old exit came inside the new run\'s write').toBeGreaterThanOrEqual(0)
    const during = h.journal.slice(from, h.journal.indexOf('fx writeLocalSessionSettings', from))
    expect(during, 'the old run\'s end ran (no newer run was adopted yet)').toContain('fx pty:exit 0')
    expect(during.filter((l) => /removeLocalSession|clearClaudeAccount|forgetClaudeAccountCapture|stopWatchingAccountIdentity/.test(l)), 'the files and the account the new run claimed stay').toEqual([])
  })

  it('the doors first: files an update keeps are not a run\'s to remove, even when the key is still its own', async () => {
    const id = sid('h1-door')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    await start(id, 'terminal')
    h.keptForUpdate.add(id)
    const from = h.journal.length
    old.exit(0)
    expect(keyed(from).filter((l) => l.includes('removeLocalSession')), 'the update keeps the files').toEqual([])
    expect(keyed(from), 'the other keys go').toContain('fx forgetClaudeAccountCapture')
  })
})
