// The tab's close (plan S2.5.2): src/main/sessions/close-tab.ts.
//
// closeTab is today's killPty with `close`, then the closed mark's row: the same rows, in
// the same order, for every kind of tab (each row the run's end is handed is recorded
// by name, with what the rows do), and it takes a Restart's mark as a close does. ONE
// caller, the pty:kill handler for a close (a Restart's kill stays killPty with
// `restart`), and no sweep reaches it (killAllPty, gracefulExitAllPty, a quit's forced
// kill).
//
// The real pty-manager, close-tab and pty:kill handler on the mock stack of
// process-gone.test.ts (the teardown ledger's); the release table's walks are recorded.
// node-pty records, nothing is started. This file names no provider by its word.
//
// S2.9: the tab's browser view is held under the tab-close row browserView
// (webview-manager.ts holds it when it opens one for a tab the session directory
// knows as open), so a close lets go of it even when the window did not ask.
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

vi.mock('../../../src/main/process-alive', () => ({ processGone: (pid: unknown) => { const rec = typeof pid === 'number' ? h.byPid.get(pid) : undefined; return rec ? rec.kills > 0 : false } }))
const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [], fromWebContents: () => null }),
  // A browser view and its partition, as far as webview-manager.ts uses them here.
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
    markPtySessionGone: (id: string) => { h.push('markPtySessionGone'); return real.markPtySessionGone(id) },
  }
})


// Each walk of the release table and each row it is handed, recorded by name.
vi.mock('../../../src/main/sessions/release-table', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/sessions/release-table')>()
  const tap = <T extends object>(calls: T, tag: string): T =>
    Object.fromEntries(Object.entries(calls).map(([row, fn]) => [row, (...x: unknown[]) => { h.journal.push(`${tag} ${row}`); return (fn as (...y: unknown[]) => unknown)(...x) }])) as T
  return {
    ...real,
    walkRunEnd: ((rows, cleanup, end) => { h.journal.push(`walkRunEnd ${(end as { why?: string }).why}`); return real.walkRunEnd(tap(rows, 'row'), tap(cleanup, 'row'), end) }) as typeof real.walkRunEnd,
    walkTabClose: ((rows, id) => { h.journal.push('walkTabClose'); return real.walkTabClose(tap(rows, 'tab'), id) }) as typeof real.walkTabClose,
  }
})

const pm = await import('../../../src/main/pty-manager')
const { spawnPty, killPty, killAllPty, gracefulExitAllPty, gracefulExitPty, isSessionWritable } = pm
const { closeTab } = await import('../../../src/main/sessions/close-tab')
const { restartPending } = await import('../../../src/main/sessions/session-directory')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { openWebview, closeWebview, webviewOpenForTest } = await import('../../../src/main/webview-manager')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const named = (shape: string): string => shape.replace('{w}', SECOND)
const win = { webContents: { send: (ch: string, d: unknown) => { h.sent.push([ch, d]); if (ch.startsWith('pty:exit:')) h.push('pty:exit') } }, isDestroyed: () => false } as never
let killHandler: (...a: unknown[]) => unknown
let project = ''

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
        ingestSessionTelemetry: () => ({ stop() {}, noteExactRollout: () => null }),
      }
    const session = Object.assign(Object.create(Object.getPrototypeOf(pkg.session) as object), pkg.session, own)
    registerProviderPackage({ ...pkg, session, capabilities: { ...pkg.capabilities, 'session.launch': { state: 'supported' } } } as never)
  }
}

const lease = (tag: string) => ({ id: 1, accountId: `acct-${tag}`, providerId: SECOND, kind: 'session', ownerId: 'close-tab', released: false, releases: 0, release() { this.releases++; h.push('lease') } })
type KindName = 'terminal' | 'Claude Code' | 'second provider'
const OPTIONS: Record<KindName, () => Record<string, unknown>> = {
  'terminal': () => ({ cwd: project, shellOnly: true, plainTerminal: true }),
  'Claude Code': () => ({ cwd: project, provider: DEFAULT_PROVIDER_ID }),
  'second provider': () => ({ cwd: project, provider: SECOND, [named('{w}Launch')]: { lease: lease('x'), executable: path.join(h.root, 'bin', 'agent'), env: { PATH: '/usr/bin' }, sessionsDir: path.join(h.root, 'realm', 'sessions') } }),
}
const started = (id: string): Promise<void> => vi.waitFor(() => { if (!isSessionWritable(id)) throw new Error(`${id} has not started`) }, { interval: 1, timeout: 3000 })
async function start(kind: KindName, id: string): Promise<void> {
  h.settings = { loggingEnabled: false }
  spawnPty(win, id, OPTIONS[kind]() as never)
  if (kind === 'terminal') await started(id)
}
/** What `go` made happen, in order, with the tab id taken out. */
function during(id: string, go: () => void): string[] {
  const from = h.journal.length
  go()
  return h.journal.slice(from).map((l) => l.split(id).join('<id>'))
}

beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'close-tab-')))
  project = path.join(h.root, 'project')
  for (const d of [project, path.join(h.root, 'bin')]) fs.mkdirSync(d, { recursive: true })
  registerPtyHandlers(() => win)
  killHandler = handlers.get('pty:kill')!
  registerStandIns()
})
afterAll(() => {
  _resetProviderRegistryForTest()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(h.root).startsWith('close-tab-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(h.root, { recursive: true, force: true })
})
afterEach(() => {
  killAllPty()
  for (const r of h.runs) r.exit(0)
  h.runs.length = 0
  h.settings = {}
  expect(h.otherChildren).toEqual([])
})

let n = 0
const sid = (tag: string): string => `close-${++n}-${tag}`

describe('closeTab is killPty with close, then the closed mark', () => {
  it('the same rows in the same order as killPty with close, for every kind of tab, then the closed mark once', async () => {
    for (const kind of ['terminal', 'Claude Code', 'second provider'] as KindName[]) {
      const a = sid('kill')
      await start(kind, a)
      const viaKill = during(a, () => killPty(a, { reason: 'close' }))
      const b = sid('close')
      await start(kind, b)
      const viaClose = during(b, () => closeTab(b))
      expect(viaClose[0], kind).toBe('walkTabClose')
      expect(viaClose[1], kind).toBe('tab closeRun')
      expect(viaClose.at(-1), kind).toBe('tab closedMark')
      expect(viaClose.slice(2, -1).map((l) => l.split(b).join('<id>')), kind).toEqual(viaKill.map((l) => l.split(a).join('<id>')))
      expect(viaKill, kind).toContain('walkRunEnd close')
    }
  })

  it('takes a Restart\'s mark, as a close does', async () => {
    const id = sid('mark')
    await start('Claude Code', id)
    killPty(id, { reason: 'restart' })
    expect(restartPending(id)).toBe(true)
    closeTab(id)
    expect(restartPending(id)).toBe(false)
  })
})

// #848, #849: the sandbox setup's Stop ends a run of a tab that stays on screen and may start again.
describe('what the app log keeps of a tab', () => {
  it('a Stop leaves it, so the tab\'s next start is its second; a close keeps nothing of it', async () => {
    const facts = await import('../../../src/main/log-facts')
    const stays = sid('stays')
    facts.noteStart(stays, { config: 'Shop site', machine: 'local' })
    await start('Claude Code', stays)
    closeTab(stays, true)
    expect(facts.lastStartOf(stays)).toBe(1)
    const goes = sid('goes')
    facts.noteStart(goes, { config: 'Shop site', machine: 'local' })
    await start('Claude Code', goes)
    closeTab(goes)
    expect(facts.lastStartOf(goes)).toBeUndefined()
  })
})

describe('the pty:kill handler: a close is closeTab, a Restart is killPty with restart', () => {
  it('a close walks the tab\'s close once; a Restart never does, and marks the Restart', async () => {
    const id = sid('handler')
    await start('Claude Code', id)
    const restart = during(id, () => killHandler({}, id, 'restart'))
    expect(restart.filter((l) => l === 'walkTabClose')).toEqual([])
    expect(restart).toContain('walkRunEnd restart')
    expect(restartPending(id)).toBe(true)
    await start('Claude Code', id)
    const close = during(id, () => killHandler({}, id))
    expect(close.filter((l) => l === 'walkTabClose')).toHaveLength(1)
    expect(close).toContain('walkRunEnd close')
    // Anything but the exact string is a close.
    const other = sid('other')
    await start('terminal', other)
    expect(during(other, () => killHandler({}, other, 'RESTART')).filter((l) => l === 'walkTabClose')).toHaveLength(1)
  })
})

describe('no sweep reaches it', () => {
  it('killAllPty, gracefulExitAllPty and a quit\'s forced kill end runs, never a tab', async () => {
    vi.useFakeTimers()
    const ids = [sid('sweep-a'), sid('sweep-b')]
    for (const id of ids) await start('terminal', id)
    const from = h.journal.length
    killAllPty()
    const quit = sid('quit')
    await start('terminal', quit)
    const forced = gracefulExitPty(quit, 10)
    await vi.advanceTimersByTimeAsync(10)
    await forced
    const graceful = sid('graceful')
    await start('terminal', graceful)
    const all = gracefulExitAllPty(10)
    await vi.advanceTimersByTimeAsync(10)
    await all
    const seen = h.journal.slice(from)
    expect(seen.filter((l) => l.startsWith('walkRunEnd')).length).toBeGreaterThan(0)
    expect(seen.filter((l) => l === 'walkTabClose')).toEqual([])
  })

  it('one caller under src/: the pty:kill handler (read as text)', () => {
    const ROOT = process.cwd()
    const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []))
    const callers = files(path.join(ROOT, 'src')).flatMap((f) => {
      const text = fs.readFileSync(f, 'utf8')
      const calls = (text.match(/\bcloseTab\(/g) ?? []).length - (text.match(/export function closeTab\(/g) ?? []).length
      return calls > 0 ? [[path.relative(ROOT, f).split(path.sep).join('/'), calls] as const] : []
    })
    expect(callers).toEqual([['src/main/ipc/pty-handlers.ts', 1]])
    const handlers = fs.readFileSync(path.join(ROOT, 'src', 'main', 'ipc', 'pty-handlers.ts'), 'utf8')
    expect(handlers).toMatch(/if \(reason === 'restart'\) killPty\(sessionId, \{ reason: 'restart' \}\)\s+else closeTab\(sessionId, reason === 'stop'\)/)
    for (const rel of ['pty-manager.ts', 'index.ts', 'ipc/update-handlers.ts']) {
      const file = path.join(ROOT, 'src', 'main', rel)
      if (fs.existsSync(file)) expect(fs.readFileSync(file, 'utf8'), rel).not.toMatch(/close-tab|\bcloseTab\b/)
    }
  })
})

describe('the tab\'s browser view (S2.9: the tab-close row browserView)', () => {
  const paneWindow = { contentView: { addChildView() {}, removeChildView() {} }, webContents: { send() {} }, isDestroyed: () => false } as never
  const open = (id: string): Promise<boolean> => openWebview(paneWindow, id, 'https://example.com/', { x: 0, y: 0, width: 100, height: 100 })

  it('a tab closed while the window did not ask leaves no view', async () => {
    for (const kind of ['terminal', 'Claude Code', 'second provider'] as KindName[]) {
      const id = sid('view')
      await start(kind, id)
      expect(await open(id), kind).toBe(true)
      expect(webviewOpenForTest(id), `${kind}: the view is open`).toBe(true)
      killHandler({}, id) // the renderer's close of the tab, with no close of its pane
      expect(webviewOpenForTest(id), `${kind}: the tab's close let go of its view`).toBe(false)
    }
  })

  it('only the close lets go of it: a Restart, a natural exit and a sweep leave the view to the tab\'s close', async () => {
    const id = sid('view-kept')
    await start('Claude Code', id)
    await open(id)
    killHandler({}, id, 'restart')
    expect(webviewOpenForTest(id), 'a Restart leaves it').toBe(true)
    await start('Claude Code', id)
    h.runs.at(-1)!.exit(0)
    expect(webviewOpenForTest(id), 'a natural exit leaves it').toBe(true)
    await start('Claude Code', id)
    killAllPty()
    expect(webviewOpenForTest(id), 'a sweep never closes a tab').toBe(true)
    closeTab(id)
    expect(webviewOpenForTest(id), 'the close').toBe(false)
  })

  it('a view whose id the directory does not know as an open tab is not held: a close of that id leaves it to its own pane', async () => {
    const never = sid('never-a-tab')
    expect(await open(never)).toBe(true)
    closeTab(never)
    expect(webviewOpenForTest(never), 'an id that never was a tab').toBe(true)
    closeWebview(never)
    // A tab closed, then a view opened under its id (the close let go of the tab): not held either.
    const id = sid('after-close')
    await start('Claude Code', id)
    closeTab(id)
    expect(await open(id)).toBe(true)
    closeTab(id)
    expect(webviewOpenForTest(id), 'a view opened after the tab\'s close').toBe(true)
    closeWebview(id)
  })
})
