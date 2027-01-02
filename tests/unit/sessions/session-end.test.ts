// The session's end (T5; plan S2.5.2): pty-manager.ts's
// finishSession, now the session-end rows of the release table
// (src/main/sessions/release-table.ts), walked in finishSession's order with the cleanup
// rows walked again at T3's place, and the tab told last and once.
//
// Each row the walk is handed is recorded as it starts (`row <name>`), and what each
// does is recorded by the call it makes (`fx <name>`), so a row moved, dropped, doubled
// or doing another row's call fails here. The rule that decides whether an exit is the
// session's end is unchanged: a stale exit runs no row and tells the tab nothing; one
// that comes while a start of the tab is pending is parked on it (the first one is
// kept), and runs at a cancel or a failure with no process, once; a start that lands
// drops it. A Restart's mark makes the terminal watch's record restart (resetSession).
//
// The real spawnPty, killPty and beginSpawnPreparation on a mock stack (the teardown
// ledger's): node-pty records, nothing is started. This file names no provider by its
// word (the WP1 gate).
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
    nextPid: 7_000_001,
    fx(name: string): void { state.journal.push(`fx ${name}`) },
    make: (file: string): StandIn => {
      const exitCbs: Array<(e: { exitCode: number }) => void> = []
      const rec: StandIn = { exit: (code = 0) => { for (const cb of [...exitCbs]) cb({ exitCode: code }) }, handle: {} }
      rec.handle = {
        pid: state.nextPid++, cols: 80, rows: 24, process: file,
        onData: () => ({ dispose() {} }),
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
// Each row the session's end is handed, recorded as it starts; the cleanup rows between them too.
vi.mock('../../../src/main/sessions/release-table', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/sessions/release-table')>()
  const tap = <T extends object>(calls: T, tag: string): T =>
    Object.fromEntries(Object.entries(calls).map(([row, fn]) => [row, (x: unknown) => { h.journal.push(`${tag} ${row}`); return (fn as (y: unknown) => unknown)(x) }])) as T
  return { ...real, walkSessionEnd: ((rows, cleanup, end) => real.walkSessionEnd(tap(rows, 'row'), tap(cleanup, 'cleanup'), end)) as typeof real.walkSessionEnd }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({
  getLogSupervisor: () => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : k === 'runEnd' ? () => h.fx('runEnd') : () => undefined) }),
  getTranscriptBinder: () => ({ registerRun() {}, notifyTranscriptPath() {}, endRun: () => h.fx('binderEndRun') }),
}))
vi.mock('../../../src/main/logging/session-name-sidecar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/logging/session-name-sidecar')>()),
  forgetSessionName: () => h.fx('forgetSessionName'),
}))
vi.mock('../../../src/main/canvas/canvas-session-link', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/canvas/canvas-session-link')>()),
  forgetSessionForCanvas: () => h.fx('forgetSessionForCanvas'),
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
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => true }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => path.join(h.root, 'settings.json'), writeLocalSessionMcpConfig: () => path.join(h.root, 'mcp.json'),
  removeLocalSessionSettings: () => {}, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {},
}))
// The watched profile is cleared by the watch's stop: the capture row must read it first.
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => h.fx('clearClaudeAccount'), forgetClaudeAccountCapture: () => h.fx('forgetClaudeAccountCapture'), getAccountIdentity: () => null, pushAccountIdentity: () => {},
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
vi.mock('../../../src/main/providers/account-start', () => ({ withAccountHome: (env: Record<string, string>) => ({ ...env }) }))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  getPrimaryProfileId: () => null,
  assertAccountActive: () => {},
  setupProfileLinks: () => {},
  syncPrimaryCredentialsWithGlobal: () => h.fx('syncPrimaryCredentialsWithGlobal'),
  backupProfileHomeToCanonical: (profileId: string) => h.fx(`backupProfileHomeToCanonical ${profileId}`),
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
vi.mock('../../../src/main/sessions/launch-bindings', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  return { ...real, unbindLaunchFiles: (...a: unknown[]) => { h.fx('unbindLaunchFiles'); return (real.unbindLaunchFiles as (...x: unknown[]) => unknown)(...a) } }
})
vi.mock('../../../src/main/session-registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-registry')>()
  return {
    ...real,
    clearSessionMeta: (id: string) => { h.fx('clearSessionMeta'); return real.clearSessionMeta(id) },
    markPtySessionGone: (id: string) => { h.fx('markPtySessionGone'); return real.markPtySessionGone(id) },
  }
})

const { spawnPty, killPty, killAllPty, beginSpawnPreparation, isSessionWritable } = await import('../../../src/main/pty-manager')
const { RELEASE_ROWS } = await import('../../../src/main/sessions/release-table')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')

const win = { webContents: { send: (ch: string, d: unknown) => { h.sent.push([ch, d]); if (ch.startsWith('pty:exit:')) h.journal.push(`fx pty:exit ${String(d)}`) } }, isDestroyed: () => false } as never
let project = ''

beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'session-end-')))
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
  if (path.basename(h.root).startsWith('session-end-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(h.root, { recursive: true, force: true })
})
afterEach(() => {
  killAllPty()
  for (const r of h.runs) r.exit(0)
  h.runs.length = 0
  h.watched.clear()
})

let n = 0
const sid = (tag: string): string => `end-${++n}-${tag}`
const started = (id: string): Promise<void> => vi.waitFor(() => { if (!isSessionWritable(id)) throw new Error(`${id} has not started`) }, { interval: 1, timeout: 3000 })
async function start(id: string): Promise<StandIn> {
  h.settings = { loggingEnabled: true }
  spawnPty(win, id, { cwd: project, provider: DEFAULT_PROVIDER_ID } as never)
  await started(id)
  h.watched.set(id, `profile-${id}`)
  return h.runs[h.runs.length - 1]
}
/** What `go` made happen of the session's end, in order. */
function during(go: () => void): string[] {
  const from = h.journal.length
  go()
  return h.journal.slice(from)
}

/** The rows handed a call: a held row (S2.9) has none (its walk lets go of what a tab holds under it, hold.test.ts). */
const CALLED = RELEASE_ROWS.filter((r) => !('held' in r && r.held))
const SESSION_ROWS = CALLED.filter((r) => r.block === 'session-end').map((r) => r.row as string)
const CLEANUP = CALLED.filter((r) => r.block === 'cleanup').map((r) => r.row as string)
const TAIL_ROWS = CALLED.filter((r) => r.block === 'session-end-tail').map((r) => r.row as string)
/** What each row does here, as the mocks record it (a row with no recorded call: none). */
const EFFECTS = (id: string, services: 'endSession' | 'resetSession', code: number): Record<string, string[]> => ({
  sessionMeta: ['clearSessionMeta'], liveMark: ['markPtySessionGone'], loggingRun: ['runEnd'], transcriptBinder: ['binderEndRun'],
  sessionName: ['forgetSessionName'], servicesRecord: [services], launchFiles: ['unbindLaunchFiles'],
  accountCapture: ['clearClaudeAccount'], accountWatch: ['stopWatchingAccountIdentity'], profileBackup: [`backupProfileHomeToCanonical profile-${id}`],
  credentialSync: ['syncPrimaryCredentialsWithGlobal'], vision: ['teardownVisionSession'], canvasLink: ['forgetSessionForCanvas'], exitNotice: [`pty:exit ${code}`],
})
/** The session's end, row by row with what each does, in T5's order: the cleanup rows between (their own calls left out). */
function t5(id: string, services: 'endSession' | 'resetSession' = 'endSession', code = 0): string[] {
  const fx = EFFECTS(id, services, code)
  const rows = (names: string[]): string[] => names.flatMap((row) => [`row ${row}`, ...(fx[row] ?? []).map((e) => `fx ${e}`)])
  return [...rows(SESSION_ROWS), ...CLEANUP.map((row) => `cleanup ${row}`), ...rows(TAIL_ROWS)]
}
/** The journal with the cleanup rows' own calls left out (each cleanup row is pinned in end-run.test.ts). */
function ownRows(journal: string[]): string[] {
  const out: string[] = []
  let inCleanup = false
  for (const line of journal) {
    if (line.startsWith('cleanup ')) { inCleanup = true; out.push(line); continue }
    if (line.startsWith('row ')) inCleanup = false
    if (!inCleanup) out.push(line)
  }
  return out
}
const exits = (journal: string[]): string[] => journal.filter((l) => l.startsWith('fx pty:exit'))

describe('the session\'s end: every row once, in T5\'s order, the cleanup rows at T3\'s place, the tab told last and once', () => {
  it('a natural exit', async () => {
    const id = sid('natural')
    const run = await start(id)
    const seen = during(() => run.exit(3))
    expect(ownRows(seen)).toEqual(t5(id, 'endSession', 3))
    expect(exits(seen)).toEqual(['fx pty:exit 3'])
    expect(seen.at(-1)).toBe('fx pty:exit 3')
  })

  it('a close, then its exit', async () => {
    const id = sid('close')
    const run = await start(id)
    killPty(id, { reason: 'close' })
    const seen = during(() => run.exit(0))
    expect(ownRows(seen)).toEqual(t5(id))
    expect(exits(seen)).toHaveLength(1)
  })

  it('a Restart\'s mark makes the terminal watch\'s record restart (resetSession), and its exit before the next spawn is the end', async () => {
    const id = sid('restart')
    const run = await start(id)
    killPty(id, { reason: 'restart' })
    const seen = during(() => run.exit(0))
    expect(ownRows(seen)).toEqual(t5(id, 'resetSession'))
  })
})

describe('the rule that decides it is unchanged', () => {
  it('a stale exit (a newer run took over) runs no row and tells the tab nothing', async () => {
    const id = sid('stale')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    await start(id)
    const seen = during(() => old.exit(0))
    expect(seen.filter((l) => l.startsWith('row ') || l.startsWith('cleanup '))).toEqual([])
    expect(exits(seen)).toEqual([])
  })

  it('an exit while a start is pending is parked: no row until the start is cancelled, then every row once', async () => {
    const id = sid('parked-cancel')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    beginSpawnPreparation(win, id, DEFAULT_PROVIDER_ID as never)
    expect(during(() => old.exit(5)), 'parked: nothing yet').toEqual([])
    // The cancel takes the Restart mark first (a close), so the terminal watch's record ends.
    const seen = during(() => killPty(id, { reason: 'close' }))
    const end = seen.slice(0, seen.indexOf('fx pty:exit 5') + 1)
    expect(ownRows(end)).toEqual(t5(id, 'endSession', 5))
    expect(exits(seen)).toEqual(['fx pty:exit 5'])
  })

  it('a parked end runs when its start fails with no process (abandoned), once', async () => {
    const id = sid('parked-fail')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    const prep = beginSpawnPreparation(win, id, DEFAULT_PROVIDER_ID as never)
    old.exit(6)
    const seen = during(() => prep.abandon())
    expect(ownRows(seen)).toEqual(t5(id, 'resetSession', 6))
    expect(during(() => prep.abandon()), 'once').toEqual([])
  })

  it('a start that lands drops the parked end: the replaced process\'s exit never ends the session', async () => {
    const id = sid('parked-lands')
    const old = await start(id)
    killPty(id, { reason: 'restart' })
    const prep = beginSpawnPreparation(win, id, DEFAULT_PROVIDER_ID as never)
    old.exit(7)
    const seen = during(() => prep.spawn({ cwd: project, provider: DEFAULT_PROVIDER_ID } as never))
    expect(seen.filter((l) => l.startsWith('row '))).toEqual([])
    expect(exits(seen)).toEqual([])
    await started(id)
    // The new run's own exit is the session's end, once.
    const next = h.runs[h.runs.length - 1]
    const end = during(() => next.exit(0))
    expect(exits(end)).toEqual(['fx pty:exit 0'])
  })

  it('the first parked end is kept: a second stale exit while the start waits does not replace it (S2.6 H1: its run\'s keys wait for the end, not for the pending start)', async () => {
    const id = sid('parked-first')
    const first = await start(id)
    killPty(id, { reason: 'restart' })
    const second = await start(id)
    killPty(id, { reason: 'restart' })
    beginSpawnPreparation(win, id, DEFAULT_PROVIDER_ID as never)
    expect(during(() => first.exit(11))).toEqual([])
    // No row of a run's end or the session's end, no release of a key, and the tab is not told: the pending start has not
    // claimed anything yet, so what the second run took (it took each again from the first) is let go of with the end.
    expect(during(() => second.exit(22))).toEqual([])
    const seen = during(() => killPty(id, { reason: 'close' }))
    expect(seen.slice(0, 5), 'the second run\'s keys, first, then the end').toEqual(['fx binderEndRun', 'fx forgetClaudeAccountCapture', 'fx stopWatchingAccountIdentity', `fx backupProfileHomeToCanonical profile-${id}`, 'fx syncPrimaryCredentialsWithGlobal'])
    expect(exits(seen), 'the first exit\'s code, once').toEqual(['fx pty:exit 11'])
    expect(seen.filter((l) => l === 'row exitNotice')).toHaveLength(1)
  })
})
