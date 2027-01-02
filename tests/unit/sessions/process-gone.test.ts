// The process-gone point (plan S2.5.2).
//
// Before S2.5.2 up to six listeners sat on one process's exit, each added by a
// different function at a different time (the agent run's folder at its spawn, the
// early-exit check of the bundled console host, the session's own handler after its
// adoption, then at a kill the account lease's release and the run-ended settle the
// carry waits on, and at a quit the quit's wait), and up to three 6 s timers ran for
// one kill. Now one exit listener per process walks the process-gone rows of the
// release table (src/main/sessions/release-table.ts) in two blocks around the
// session's end, and one grace timer per ended run walks the rows that have a grace.
//
// THE EXIT ORDER PIN (below, `PIN`) was recorded on the S2.5.1 tip (2fe2c4b14), with
// the listeners as they were, before a source line of S2.5.2 changed: what each kind
// of exit makes happen, in the order it happens. It must stay identical.
//
// The real spawnPty, killPty, gracefulExitPty and the pty:kill handler, on the mock
// stack of teardown-ledger.test.ts: the real packages with each session's launch
// stood in; node-pty records, nothing is started. This file names no provider by its
// word (the WP1 gate): the second provider is the one PROVIDER_IDS lists after the
// default.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface StandIn {
  file: string; writes: string[]; kills: number
  /** Its process ends: every exit listener, in the order they were added. */
  exit(code?: number): void
  /** The exit listeners on it now. */
  listeners(): number
  handle: Record<string, unknown>
}
const h = vi.hoisted(() => {
  const state = {
    root: '',
    runs: [] as StandIn[],
    /** What an exit (or a grace, a kill, a cancel) made happen, in order. */
    journal: [] as string[],
    /** Which killed run's window closer ran, by the tab id and the kill's number. */
    closed: [] as string[],
    closers: 0,
    /** Asked before each journal line: a fact that changed with no call of its own (the run's folder) is written first. */
    probe: null as null | (() => void),
    sent: [] as Array<[string, unknown]>,
    settings: {} as Record<string, unknown>,
    otherChildren: [] as string[],
    nextPid: 6_000_001,
    byPid: new Map<number, StandIn>(),
    /** S2.6 H2: killed stand-ins the process table still has (any other killed one is gone by it). */
    stillThere: new Set<StandIn>(),
    /** An id whose metadata write throws after its run was adopted, before its exit point is armed (plan 1.5 H3). */
    throwMetaFor: '',
    push(name: string): void { state.probe?.(); state.journal.push(name) },
    make: (file: string): StandIn => {
      const exitCbs: Array<(e: { exitCode: number }) => void> = []
      const rec: StandIn = {
        file, writes: [], kills: 0,
        exit: (code = 0) => { for (const cb of [...exitCbs]) cb({ exitCode: code }) },
        listeners: () => exitCbs.length,
        handle: {},
      }
      const pid = state.nextPid++
      state.byPid.set(pid, rec)
      rec.handle = {
        pid, cols: 80, rows: 24, process: file,
        onData: () => ({ dispose() {} }),
        onExit: (cb: (e: { exitCode: number }) => void) => { exitCbs.push(cb); return { dispose() {} } },
        write: (d: string) => { rec.writes.push(String(d)) },
        resize() {}, pause() {}, resume() {}, clear() {}, on() {},
        kill: () => { rec.kills++ },
        _agent: { inSocket: { on() {} } },
      }
      state.runs.push(rec)
      return rec
    },
  }
  return state
})

vi.mock('../../../src/main/process-alive', () => ({ processGone: (pid: unknown) => { const rec = typeof pid === 'number' ? h.byPid.get(pid) : undefined; return rec ? rec.kills > 0 && !h.stillThere.has(rec) : false } }))
const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [], fromWebContents: () => null }),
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
vi.mock('node-pty', () => ({ spawn: (file: string) => h.make(file).handle }))
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const refuse = (file: unknown): never => { h.otherChildren.push(String(file)); throw new Error('no program is started in this test') }
  return {
    ...real,
    execFile: ((file: string, _args: string[], _opts: unknown, cb?: (err: Error | null, stdout: string) => void) => {
      h.otherChildren.push(String(file))
      queueMicrotask(() => cb?.(new Error('no program is started in this test'), ''))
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
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
// Every killed run has a not-indexed window to close when its process has ended: its closer is recorded.
vi.mock('../../../src/main/logging/indexing-gaps', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/logging/indexing-gaps')>()),
  releaseNotIndexedWindow: (id: string) => { const tag = `${id}#${++h.closers}`; return () => { h.push('windowClose'); h.closed.push(tag) } },
}))
// The second provider starts under the bundled console host, so its early-exit check is armed; its verdict is recorded.
vi.mock('../../../src/main/bundled-conpty', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/bundled-conpty')>()
  return {
    ...real,
    bundledConptyChoice: () => ({ kind: 'bundled', dir: h.root, options: { useConpty: true } }),
    bundledConptyFailed: () => { h.push('earlyExit'); return { kind: 'system', reason: 'test', options: real.SYSTEM_CONPTY_OPTIONS } },
  }
})
// The console host's own end (console-host-end.ts, Windows only) keeps its own listener on each process: not one of the
// listeners S2.5.2 folds into the process-gone rows, so the stand-in is spawned without it and the count is of those.
vi.mock('../../../src/main/console-host-end', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/console-host-end')>()),
  spawnEndingConsoleHost: (_opts: unknown, start: () => unknown) => start(),
}))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  ensureClaudeCliVersion: () => {},
  probeClaudeCliVersion: async () => null,
}))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => { h.push('teardownVisionSession') } }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => ({
    status: () => ({ enabled: true, listening: true, port: 51234 }),
    registerSession: () => '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60',
    unregisterSession: () => { h.push('gatewayUnregister') },
  }),
  isExactBindSourceActive: () => true,
}))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => true }))
vi.mock('../../../src/main/hooks/per-session-settings', async () => {
  const nodeFs = await import('node:fs')
  const nodePath = await import('node:path')
  const file = (name: string): string => nodePath.join(h.root, 'home', '.claude', name)
  const write = (p: string): string => { nodeFs.mkdirSync(nodePath.dirname(p), { recursive: true }); nodeFs.writeFileSync(p, '{}'); return p }
  const remove = (p: string, name: string): void => { h.push(name); try { nodeFs.unlinkSync(p) } catch { /* not there */ } }
  return {
    writeLocalSessionSettings: (sid: string) => { write(file(`ccc-status-${sid}.url`)); return write(file(`settings-${sid}.json`)) },
    writeLocalSessionMcpConfig: (sid: string) => write(file(`mcp-${sid}.json`)),
    sessionLaunchedWithoutAppStatusLine: () => true,
    removeLocalSessionSettings: (sid: string) => remove(file(`settings-${sid}.json`), 'removeLocalSessionSettings'),
    removeLocalSessionMcpConfig: (sid: string) => remove(file(`mcp-${sid}.json`), 'removeLocalSessionMcpConfig'),
    removeLocalSessionStatusUrl: (sid: string) => remove(file(`ccc-status-${sid}.url`), 'removeLocalSessionStatusUrl'),
  }
})
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => { h.push('clearClaudeAccount') }, getAccountIdentity: () => null, pushAccountIdentity: () => {},
  startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => { h.push('stopWatchingAccountIdentity') }, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({
  getPtyIntegrityMonitor: () => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => { if (k === 'resetSession' || k === 'endSession') h.push(String(k)) }) }),
}))
vi.mock('../../../src/main/watchdog/watchdog-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/watchdog/watchdog-manager')>()),
  getWatchdogManager: () => ({ startWatchdog: () => {}, stopWatchdog: () => { h.push('stopWatchdog') }, feedData: () => {}, noteRedrawTrigger: () => {}, noteResize: () => {} }),
}))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? h.settings : {}),
  readConfigChecked: (name: string) => ({ value: name === 'settings' ? h.settings : {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
vi.mock('../../../src/main/providers/account-start', () => ({ withAccountHome: (env: Record<string, string>) => ({ ...env }) }))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  getPrimaryProfileId: () => null,
  assertAccountActive: () => {},
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
  checkProfileCredentialFolders: () => Promise.resolve(),
}))
vi.mock('../../../src/main/profile-consumers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/profile-consumers')>()),
  acquireProfileConsumer: () => () => {},
  pendingProfileRefresh: () => null,
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
// The session's end's own calls in the launch bindings, recorded by name, then run as they are.
vi.mock('../../../src/main/sessions/launch-bindings', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  const RECORDED = new Set(['unbindLaunchFiles', 'unbindLaunchProvider', 'unbindLaunchTelemetry', 'unbindLaunchRegistrations'])
  const wrapped: Record<string, unknown> = {}
  for (const [name, v] of Object.entries(real)) {
    wrapped[name] = typeof v === 'function' && RECORDED.has(name) ? (...a: unknown[]) => { h.push(name); return (v as (...x: unknown[]) => unknown)(...a) } : v
  }
  return wrapped
})
vi.mock('../../../src/main/session-registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-registry')>()
  return {
    ...real,
    clearSessionMeta: (id: string) => { h.push('clearSessionMeta'); return real.clearSessionMeta(id) },
    updateSessionMeta: (meta: { id: string }) => {
      if (meta.id === h.throwMetaFor) throw new Error('something between the adoption and the exit point threw')
      return real.updateSessionMeta(meta as never)
    },
    markPtySessionGone: (id: string) => { h.push('markPtySessionGone'); return real.markPtySessionGone(id) },
  }
})

const pm = await import('../../../src/main/pty-manager')
const { spawnPty, killPty, killAllPty, gracefulExitPty, beginSpawnPreparation, isSessionWritable, endAgentRunsInFolder } = pm
const { sessionStoresForTest } = await import('../../../src/main/sessions/launch-bindings')
const { currentRun, session, endingRuns, accountOf, markTabClosed } = await import('../../../src/main/sessions/session-directory')
/** S2.7.4: nothing of the tab is kept but its account (session-directory.ts accountOf: a fact of the tab, written by
 *  its launch, kept from its session's end to its close, and let go of by the close's tab row, markTabClosed): a
 *  record left holds an account, and goes with it. */
function nothingKeptButTheAccount(id: string): boolean {
  if (session(id) === undefined) return true
  if (accountOf(id) === null) return false
  markTabClosed(id)
  return session(id) === undefined
}
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const named = (shape: string): string => shape.replace('{w}', SECOND)
/** The grace a killed run's waits get when its exit is never reported (pty-manager.ts spells it with the provider's word). */
const GRACE = (pm as unknown as Record<string, number>)[`${SECOND.toUpperCase()}_LEASE_EXIT_GRACE_MS`]

const win = { webContents: { send: (ch: string, d: unknown) => { h.sent.push([ch, d]); if (ch.startsWith('pty:exit:')) h.push('pty:exit') } }, isDestroyed: () => false } as never
let killHandler: (...a: unknown[]) => unknown
/** The renderer's pty:kill: a close, or a Restart's. */
const ipcKill = (id: string, reason?: 'restart'): void => { killHandler({}, id, reason) }
let project = ''
/** Ids that throw from their launch after their process started (the second provider's telemetry). */
const failAfterStart = new Set<string>()

function registerStandIns(): void {
  composeProviders()
  const real = PROVIDER_IDS.map((id) => tryGetProviderPackage(id)!)
  _resetProviderRegistryForTest()
  for (const pkg of real) {
    const own: Record<string, unknown> = pkg.id === DEFAULT_PROVIDER_ID
      ? { resolveBinary: () => ({ cmd: 'claude', args: [] }), buildSpawnCommand: () => ({ cmd: 'stand-in-shell', args: [], env: {} }), ingestSessionTelemetry: () => ({ stop() {} }) }
      : {
        resolveBinary: () => ({ cmd: 'stand-in-agent', args: [] }),
        prepareSessionHooks: (sid: string) => ({ hookFile: path.join(h.root, 'hooks', sid, 'hook.json'), dispose() {} }),
        buildSpawnCommand: (o: Record<string, unknown>) => ({ cmd: 'stand-in-agent', args: [], env: { ...((o.realmLaunch as { env?: Record<string, string> } | undefined)?.env ?? {}) }, hooksInstalled: !!o[named('{w}Hooks')] }),
        ingestSessionTelemetry: (sid: string) => {
          if (failAfterStart.has(sid)) throw new Error('the launch fails after its process started')
          return { stop() {}, noteExactRollout: () => null }
        },
      }
    const session = Object.assign(Object.create(Object.getPrototypeOf(pkg.session) as object), pkg.session, own)
    registerProviderPackage({ ...pkg, session, capabilities: { ...pkg.capabilities, 'session.launch': { state: 'supported' } } } as never)
  }
}

/** An account lease handed to the second provider's launch: its release is recorded. */
const lease = (tag: string) => ({ id: 1, accountId: `acct-${tag}`, providerId: SECOND, kind: 'session', ownerId: 'process-gone', released: false, releases: 0, release() { this.releases++; h.push('lease') } })
type Lease = ReturnType<typeof lease>
const lastRun = (): StandIn => h.runs[h.runs.length - 1]
const started = (id: string): Promise<void> => vi.waitFor(() => { if (!isSessionWritable(id)) throw new Error(`${id} has not started`) }, { interval: 1, timeout: 3000 })

interface Tab { stand: StandIn; lease?: Lease }
type KindName = 'terminal' | 'Claude Code' | 'second provider'
const OPTIONS: Record<KindName, (l?: Lease) => Record<string, unknown>> = {
  'terminal': () => ({ cwd: project, shellOnly: true, plainTerminal: true }),
  'Claude Code': () => ({ cwd: project, provider: DEFAULT_PROVIDER_ID }),
  'second provider': (l) => ({ cwd: project, provider: SECOND, [named('{w}Launch')]: { lease: l, executable: path.join(h.root, 'bin', 'agent'), env: { PATH: '/usr/bin' }, sessionsDir: path.join(h.root, 'realm', 'sessions') } }),
}
async function start(kind: KindName, id: string): Promise<Tab> {
  h.settings = { loggingEnabled: false }
  const l = kind === 'second provider' ? lease(id) : undefined
  spawnPty(win, id, OPTIONS[kind](l) as never)
  if (kind === 'terminal') await started(id)
  return { stand: lastRun(), lease: l }
}

/** The names the pin keeps: what the process-gone rows and the session's end make happen. */
const PINNED = new Set(['earlyExit', 'runFolder', 'windowClose', 'lease', 'quitWait', 'clearSessionMeta', 'markPtySessionGone', 'endSession', 'resetSession', 'unbindLaunchFiles',
  'gatewayUnregister', 'removeLocalSessionSettings', 'removeLocalSessionMcpConfig', 'removeLocalSessionStatusUrl', 'unbindLaunchProvider', 'unbindLaunchTelemetry', 'unbindLaunchRegistrations',
  'stopWatchdog', 'clearClaudeAccount', 'stopWatchingAccountIdentity', 'teardownVisionSession', 'pty:exit'])
/** Watch a run's folder fact: its release has no call of its own, so it is written when it is first seen let go. */
function watchFolder(id: string, stand: StandIn): () => void {
  let held = sessionStoresForTest(id, { runs: [stand.handle] } as never).agentRunFolders === true
  const look = (): void => {
    if (!held) return
    const now = sessionStoresForTest(id, { runs: [stand.handle] } as never).agentRunFolders === true
    if (!now) { held = false; h.journal.push('runFolder') }
  }
  h.probe = look
  return look
}
/** What `go` made happen, in order, of the pinned names. */
async function during(id: string, stand: StandIn, go: () => void | Promise<unknown>): Promise<string[]> {
  const from = h.journal.length
  const look = watchFolder(id, stand)
  await go()
  look()
  for (let i = 0; i < 5; i++) await Promise.resolve()
  h.probe = null
  return h.journal.slice(from).filter((n) => PINNED.has(n))
}

beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'process-gone-')))
  project = path.join(h.root, 'project')
  for (const d of [project, path.join(h.root, 'bin')]) fs.mkdirSync(d, { recursive: true })
  registerPtyHandlers(() => win)
  killHandler = handlers.get('pty:kill')!
  registerStandIns()
})
afterAll(() => {
  _resetProviderRegistryForTest()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(h.root).startsWith('process-gone-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) {
    fs.rmSync(h.root, { recursive: true, force: true })
  }
})
afterEach(() => {
  h.probe = null
  h.throwMetaFor = ''
  h.closed.length = 0
  h.stillThere.clear()
  killAllPty()
  for (const r of h.runs) r.exit(0)
  h.runs.length = 0
  failAfterStart.clear()
  vi.clearAllTimers()
  vi.useRealTimers()
  h.settings = {}
  expect(h.otherChildren).toEqual([])
})

let n = 0
const sid = (tag: string): string => `gone-${++n}-${tag}`

/** The session's end as the base made it, in order: its own calls, the cleanup rows again at T3's place (a lease the second
 *  provider's launch still holds goes in its provider's unbind there), then the account, vision and the tab told. */
const ENDED = (services: 'endSession' | 'resetSession', o: { lease?: boolean } = {}): string[] => [
  'clearSessionMeta', 'markPtySessionGone', services, 'unbindLaunchFiles', 'gatewayUnregister', 'removeLocalSessionSettings', 'removeLocalSessionMcpConfig', 'removeLocalSessionStatusUrl',
  'unbindLaunchProvider', ...(o.lease ? ['lease'] : []), 'resetSession', 'unbindLaunchTelemetry', 'unbindLaunchRegistrations', 'stopWatchdog',
  'clearClaudeAccount', 'stopWatchingAccountIdentity', 'teardownVisionSession', 'pty:exit',
]
/** A kill's cleanup rows, as the pinned names show them (a close of a tab with no run: then the terminal watch's record ends). */
const KILL_CLEANUP = ['unbindLaunchProvider', 'resetSession', 'unbindLaunchTelemetry', 'unbindLaunchRegistrations', 'stopWatchdog']
/** Recorded on the S2.5.1 tip (2fe2c4b14), before S2.5.2 changed a source line. A change here needs the reviewer's sign-off.
 *  S2.6 changed one kind of entry, by design (H2): a close whose exit is never reported ends the session at its grace when
 *  its process is gone by the process table (a killed stand-in is), after the graced rows. */
const PIN: Record<string, string[]> = {
  'terminal: natural exit': [...ENDED('endSession')],
  'terminal: close, then its exit': ['windowClose', ...ENDED('endSession')],
  'terminal: Restart, its exit before the next spawn': ['windowClose', ...ENDED('resetSession')],
  'terminal: Restart, its exit after the next run': ['windowClose'],
  'terminal: Restart, its exit while the next start waits': ['windowClose'],
  'terminal: Restart, the waiting start cancelled': [...ENDED('endSession'), ...KILL_CLEANUP, 'endSession'],
  'terminal: a quit, then its exit': [...ENDED('endSession'), 'quitWait'],
  'terminal: close, its grace': ['windowClose', ...ENDED('endSession')],
  'Claude Code: natural exit': ['runFolder', ...ENDED('endSession')],
  'Claude Code: close, then its exit': ['runFolder', 'windowClose', ...ENDED('endSession')],
  'Claude Code: Restart, its exit before the next spawn': ['runFolder', 'windowClose', ...ENDED('resetSession')],
  'Claude Code: Restart, its exit after the next run': ['windowClose'],
  'Claude Code: Restart, its exit while the next start waits': ['runFolder', 'windowClose'],
  'Claude Code: Restart, the waiting start cancelled': [...ENDED('endSession'), ...KILL_CLEANUP, 'endSession'],
  'Claude Code: a quit, then its exit': ['runFolder', ...ENDED('endSession'), 'quitWait'],
  'Claude Code: close, its grace': ['windowClose', ...ENDED('endSession')],
  'second provider: natural exit': ['earlyExit', 'runFolder', ...ENDED('endSession', { lease: true })],
  'second provider: close, then its exit': ['runFolder', ...ENDED('endSession'), 'lease', 'windowClose'],
  'second provider: Restart, its exit before the next spawn': ['runFolder', ...ENDED('resetSession'), 'lease', 'windowClose'],
  'second provider: Restart, its exit after the next run': ['lease', 'windowClose'],
  'second provider: Restart, its exit while the next start waits': ['runFolder', 'lease', 'windowClose'],
  'second provider: Restart, the waiting start cancelled': [...ENDED('endSession'), ...KILL_CLEANUP, 'endSession'],
  'second provider: a quit, then its exit': ['earlyExit', 'runFolder', ...ENDED('endSession', { lease: true }), 'quitWait'],
  'second provider: close, its grace': ['lease', 'windowClose', ...ENDED('endSession')],
  'second provider: a launch that failed after its process started, then its exit': ['runFolder', 'lease'],
}
const record: Record<string, string[]> = {}

describe('the exit order pin: what each exit makes happen, in order, as on the base', () => {
  it('each kind of tab, each way its process ends: identical to the base', async () => {
    vi.useFakeTimers()
    for (const kind of ['terminal', 'Claude Code', 'second provider'] as KindName[]) {
      {
        const id = sid('natural')
        const tab = await start(kind, id)
        record[`${kind}: natural exit`] = await during(id, tab.stand, () => tab.stand.exit(0))
      }
      {
        const id = sid('close')
        const tab = await start(kind, id)
        ipcKill(id)
        record[`${kind}: close, then its exit`] = await during(id, tab.stand, () => tab.stand.exit(0))
      }
      {
        // P3.2: a Restart's exit before the next spawn is accepted.
        const id = sid('restart-before')
        const tab = await start(kind, id)
        ipcKill(id, 'restart')
        record[`${kind}: Restart, its exit before the next spawn`] = await during(id, tab.stand, () => tab.stand.exit(0))
      }
      {
        // P3.1: a Restart's exit after the next run is adopted (stale).
        const id = sid('restart-after')
        const tab = await start(kind, id)
        ipcKill(id, 'restart')
        await start(kind, id)
        record[`${kind}: Restart, its exit after the next run`] = await during(id, tab.stand, () => tab.stand.exit(0))
      }
      {
        // P3.3: a Restart's exit while the next start waits (parked), then the start is cancelled.
        const id = sid('restart-parked')
        const tab = await start(kind, id)
        ipcKill(id, 'restart')
        beginSpawnPreparation(win, id, kind === 'terminal' ? null : (kind === 'Claude Code' ? DEFAULT_PROVIDER_ID : SECOND) as never)
        record[`${kind}: Restart, its exit while the next start waits`] = await during(id, tab.stand, () => tab.stand.exit(0))
        record[`${kind}: Restart, the waiting start cancelled`] = await during(id, tab.stand, () => ipcKill(id))
      }
      {
        // A quit: the exit keys (or a plain close), then its exit.
        const id = sid('quit')
        const tab = await start(kind, id)
        record[`${kind}: a quit, then its exit`] = await during(id, tab.stand, async () => {
          const quit = gracefulExitPty(id, 5_000).then(() => { h.journal.push('quitWait') })
          tab.stand.exit(0)
          await quit
        })
      }
      {
        // A close whose exit is never reported: the grace.
        const id = sid('grace')
        const tab = await start(kind, id)
        ipcKill(id)
        record[`${kind}: close, its grace`] = await during(id, tab.stand, () => vi.advanceTimersByTimeAsync(GRACE))
      }
    }
    {
      // A launch that fails after its process started, then its exit.
      const id = sid('failed')
      failAfterStart.add(id)
      const l = lease(id)
      expect(() => spawnPty(win, id, OPTIONS['second provider'](l) as never)).toThrow('after its process started')
      const stand = lastRun()
      record['second provider: a launch that failed after its process started, then its exit'] = await during(id, stand, () => stand.exit(0))
    }
    expect(record).toEqual(PIN)
  })
})

/** The 6 s timers set while `go` runs: the graces a kill starts. */
function graceTimers(go: () => void): number {
  const spy = vi.spyOn(globalThis, 'setTimeout')
  try {
    go()
    return spy.mock.calls.filter(([, ms]) => ms === GRACE).length
  } finally {
    spy.mockRestore()
  }
}

describe('one exit listener per process, one grace timer per ended run', () => {
  it('exactly one exit listener on each process at every moment: launched, killed, waited for by a quit', async () => {
    for (const kind of ['terminal', 'Claude Code', 'second provider'] as KindName[]) {
      const id = sid('one-listener')
      const tab = await start(kind, id)
      expect(tab.stand.listeners(), `${kind}: launched`).toBe(1)
      ipcKill(id, 'restart')
      expect(tab.stand.listeners(), `${kind}: killed`).toBe(1)
      const quitId = sid('one-listener-quit')
      const quit = await start(kind, quitId)
      void gracefulExitPty(quitId, 60_000)
      expect(quit.stand.listeners(), `${kind}: a quit waits for it`).toBe(1)
      quit.stand.exit(0)
      tab.stand.exit(0)
    }
  })

  it('a kill starts one grace timer, whatever waits on the process', async () => {
    for (const kind of ['Claude Code', 'second provider'] as KindName[]) {
      const id = sid('one-timer')
      await start(kind, id)
      expect(graceTimers(() => ipcKill(id)), kind).toBe(1)
    }
  })

  it('a kill with no exit: the graced rows run at the grace, once (then the session\'s end: S2.6 H2), and the late exit runs none of them again', async () => {
    vi.useFakeTimers()
    const id = sid('late')
    const tab = await start('second provider', id)
    ipcKill(id)
    expect(await during(id, tab.stand, () => vi.advanceTimersByTimeAsync(GRACE - 1)), 'nothing before the grace').toEqual([])
    expect(await during(id, tab.stand, () => vi.advanceTimersByTimeAsync(1)), 'the killed process is gone by its pid: the session ends at the grace').toEqual(['lease', 'windowClose', ...ENDED('endSession')])
    expect(tab.lease!.releases).toBe(1)
    const late = await during(id, tab.stand, () => tab.stand.exit(0))
    expect(late, 'the late exit: the folder, and no graced row or session\'s end again').toEqual(['runFolder'])
    expect(tab.lease!.releases).toBe(1)
    expect(h.closed.filter((t) => t.startsWith(`${id}#`))).toHaveLength(1)
  })

  it('a launch that failed after its process started still runs its rows: its lease goes at the grace when no exit comes', async () => {
    vi.useFakeTimers()
    const id = sid('failed-grace')
    failAfterStart.add(id)
    const l = lease(id)
    expect(() => spawnPty(win, id, OPTIONS['second provider'](l) as never)).toThrow('after its process started')
    const stand = lastRun()
    expect(stand.listeners()).toBe(1)
    await vi.advanceTimersByTimeAsync(GRACE)
    expect(l.releases).toBe(1)
    stand.exit(0)
    expect(l.releases, 'once').toBe(1)
  })

  it('an old run\'s exit never closes the new run\'s window nor lets go of its lease', async () => {
    const id = sid('old-new')
    const old = await start('second provider', id)
    ipcKill(id, 'restart')
    const next = await start('second provider', id)
    ipcKill(id, 'restart')
    const [oldTag, newTag] = h.closed.length === 0 ? [`${id}#${h.closers - 1}`, `${id}#${h.closers}`] : ['', '']
    old.stand.exit(0)
    expect(old.lease!.releases).toBe(1)
    expect(next.lease!.releases, 'the new run\'s lease is still held').toBe(0)
    expect(h.closed).toEqual([oldTag])
    next.stand.exit(0)
    expect(next.lease!.releases).toBe(1)
    expect(h.closed).toEqual([oldTag, newTag])
  })
})

/** Whether a promise has settled, and with what, after the microtasks queued now have run. */
async function settledWith<T>(p: Promise<T>): Promise<T | 'pending'> {
  let out: T | 'pending' = 'pending'
  void p.then((v) => { out = v })
  for (let i = 0; i < 5; i++) await Promise.resolve()
  return out
}

describe('what waits on a run\'s end stays until its exit (the review of S2.5.2)', () => {
  it('a run that is no longer its session\'s process waits in its record\'s ending until its exit; the record goes after it', async () => {
    for (const kind of ['terminal', 'Claude Code', 'second provider'] as KindName[]) {
      for (const how of ['close', 'restart'] as const) {
        const id = sid(`ending-${how}`)
        const tab = await start(kind, id)
        const run = currentRun(id)!
        ipcKill(id, how === 'restart' ? 'restart' : undefined)
        expect(endingRuns(id), `${kind} ${how}: killed, its exit not reported`).toEqual([run])
        expect(run.phase).toBe('ending')
        expect(await settledWith(run.ended), `${kind} ${how}`).toBe('pending')
        tab.stand.exit(0)
        expect(await settledWith(run.ended), `${kind} ${how}: its exit`).toBe(true)
        expect(run.phase).toBe('ended')
        expect(endingRuns(id), `${kind} ${how}`).toEqual([])
        expect(nothingKeptButTheAccount(id), `${kind} ${how}: the session ended and nothing of it is ending: the record went`).toBe(true)
      }
    }
  })

  it('a killed run whose exit is never reported and whose process is still there: its ended is false at its grace, and it stays ending until its exit', async () => {
    vi.useFakeTimers()
    const id = sid('ending-grace')
    const tab = await start('Claude Code', id)
    const run = currentRun(id)!
    h.stillThere.add(tab.stand)
    ipcKill(id)
    await vi.advanceTimersByTimeAsync(GRACE)
    expect(await settledWith(run.ended)).toBe(false)
    expect(endingRuns(id), 'a process still there is still ending').toEqual([run])
    expect(session(id)).toBeDefined()
    tab.stand.exit(0)
    expect(endingRuns(id)).toEqual([])
    expect(session(id)).toBeUndefined()
  })

  it('a killed run whose exit is never reported, gone by the process table at its grace (S2.6 H2): it leaves ending then, and the record goes', async () => {
    vi.useFakeTimers()
    const id = sid('gone-grace')
    const tab = await start('Claude Code', id)
    const run = currentRun(id)!
    ipcKill(id)
    await vi.advanceTimersByTimeAsync(GRACE)
    expect(await settledWith(run.ended), 'its exit was not reported').toBe(false)
    expect(run.phase).toBe('ended')
    expect(endingRuns(id), 'its process is gone').toEqual([])
    expect(session(id), 'the session ended and nothing of it is ending: the record went').toBeUndefined()
    // An exit reported later walks the process-gone rows only, and changes nothing here.
    tab.stand.exit(0)
    expect(session(id)).toBeUndefined()
  })

  it('a launch that throws after its adoption (plan 1.5 H3, closed by S2.6): its run ends as failed, and its window closes at its exit, once', async () => {
    vi.useFakeTimers()
    const id = sid('h3-closer')
    h.throwMetaFor = id
    expect(() => spawnPty(win, id, OPTIONS['Claude Code']() as never)).toThrow(/between the adoption and the exit point/)
    const stand = lastRun()
    expect(stand.listeners(), 'one exit listener: its exit point is armed first').toBe(1)
    expect(currentRun(id), 'the run ended with the throw').toBeNull()
    expect(h.closed.filter((t) => t.startsWith(`${id}#`)), 'not before its end').toEqual([])
    ipcKill(id)
    stand.exit(0)
    expect(h.closed.filter((t) => t.startsWith(`${id}#`)), 'its exit closes it').toHaveLength(1)
    await vi.advanceTimersByTimeAsync(GRACE)
    expect(h.closed.filter((t) => t.startsWith(`${id}#`)), 'the grace closes nothing again').toHaveLength(1)
  })

  it('a folder wait whose folder another wait\'s bound let go of still ends at the process\'s exit', async () => {
    vi.useFakeTimers()
    const id = sid('two-waits')
    const tab = await start('Claude Code', id)
    expect(sessionStoresForTest(id, { runs: [tab.stand.handle] } as never).agentRunFolders, 'its folder is held').toBe(true)
    const short = endAgentRunsInFolder(project, 100)
    const long = endAgentRunsInFolder(project, 60_000)
    await vi.advanceTimersByTimeAsync(100)
    expect(await settledWith(short), 'the short wait\'s bound: the killed process is gone by its pid').toBe(true)
    expect(sessionStoresForTest(id, { runs: [tab.stand.handle] } as never).agentRunFolders, 'and let go of the folder').toBe(false)
    expect(await settledWith(long), 'the long wait is still waiting').toBe('pending')
    tab.stand.exit(0)
    expect(await settledWith(long), 'the exit ends it, not its own bound').toBe(true)
  })
})
