// The teardown holes (plan S2 step S2.6, plan 1.5): one block per hole, each red on the
// lane's base for the hole's own reason and green with its fix.
//
//  - H7: the effort entry (effort-tracker.ts) went only at a Stop event: a session that
//    ended mid-turn kept it. It is a session-end row now.
//  - H9: the capture time (canvas/canvas-evidence.ts) was never let go of in production.
//    It is a session-end row now.
//
// The real spawnPty, killPty and the release table on the teardown ledger's mock stack
// (session-end.test.ts's): node-pty records, nothing is started; the neighbour stores
// these holes are about are the real modules. This file names no provider by its word
// (the WP1 gate).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface StandIn { exit(code?: number): void; handle: Record<string, unknown> }
const h = vi.hoisted(() => {
  const state = {
    root: '',
    runs: [] as StandIn[],
    journal: [] as string[],
    sent: [] as Array<[string, unknown]>,
    settings: {} as Record<string, unknown>,
    watched: new Map<string, string>(),
    nextPid: 7_100_001,
    fx(name: string): void { state.journal.push(`fx ${name}`) },
    make: (file: string): StandIn => {
      const exitCbs: Array<(e: { exitCode: number }) => void> = []
      const rec: StandIn = { exit: (code = 0) => { for (const cb of [...exitCbs]) cb({ exitCode: code }) }, handle: {} }
      rec.handle = {
        pid: state.nextPid++, cols: 80, rows: 24, process: file,
        onData: () => ({ dispose() {} }),
        onExit: (cb: (e: { exitCode: number }) => void) => { exitCbs.push(cb); return { dispose() {} } },
        write() {}, resize() {}, pause() {}, resume() {}, clear() {}, on() {}, kill() { state.fx(`kill ${file}`) },
        _agent: { inSocket: { on() {} } },
      }
      state.runs.push(rec)
      return rec
    },
  }
  return state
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
  getTranscriptBinder: () => ({ registerRun() {}, notifyTranscriptPath() {}, endRun: () => h.fx('binderEndRun') }),
}))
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
  getGateway: () => ({ status: () => ({ enabled: true, listening: true, port: 51234 }), registerSession: () => '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60', unregisterSession: () => {} }),
  isExactBindSourceActive: () => true,
}))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => path.join(h.root, 'settings.json'), writeLocalSessionMcpConfig: () => path.join(h.root, 'mcp.json'),
  removeLocalSessionSettings: () => {}, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => h.fx('clearClaudeAccount'), getAccountIdentity: () => null, pushAccountIdentity: () => {},
  startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: (id: string) => { h.watched.delete(id); h.fx('stopWatchingAccountIdentity') },
  getWatchedProfileId: (id: string) => h.watched.get(id),
}))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({
  getPtyIntegrityMonitor: () => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => { if (k === 'resetSession' || k === 'endSession') h.fx(String(k)) }) }),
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
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))

const { spawnPty, killPty, killAllPty, isSessionWritable } = await import('../../../src/main/pty-manager')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
const { effortHeldForTest, _emitForTest: emitEffort } = await import('../../../src/main/effort-tracker')
const { captureSlotHeldForTest, claimCaptureSlot } = await import('../../../src/main/canvas/canvas-evidence')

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
      : {}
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
  vi.useRealTimers()
  killAllPty()
  for (const r of h.runs) r.exit(0)
  h.runs.length = 0
  h.watched.clear()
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
