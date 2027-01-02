// The progress of a quit (2.1.3-beta.42, WAIT42 PR 5, #823): gracefulExitAllPty tells, by one optional callback, how many sessions it ends
// and how many it has ended, so the cover of a close can say "1 of 3 closed, 2 kept". The count goes out BEFORE the first session is asked
// to end; a session its machine keeps (an SSH Persistent tab's, let go of and not ended) is counted apart and never as closed.
//
// The mock stack of pty-quit-removes-session-files.test.ts: the real spawnPty and gracefulExitPty over the real registry, node-pty records
// and nothing is started. A terminal that stands for a kept session is marked by its pid, and says untilEnded as the remote helper's one does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface StandInPty { pid: number; writes: string[]; kills: number; exits: Array<(e: { exitCode: number }) => void> }
const h = vi.hoisted(() => ({
  root: '',
  /** The pids of the stand-in terminals that stand for a session its machine keeps. */
  keptPids: new Set<number>(),
  ptys: [] as StandInPty[],
  /** Any program a child-process call asked for (refused, never run). */
  otherChildren: [] as string[],
}))

vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on() {} },
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('node-pty', () => ({
  spawn: (file: string) => {
    const rec: StandInPty = { pid: 4848 + h.ptys.length, writes: [], kills: 0, exits: [] }
    h.ptys.push(rec)
    // untilEnded is the one flag the remote helper's terminal carries for a session its machine keeps until it is ended.
    return { pid: rec.pid, cols: 80, rows: 24, process: file, get untilEnded() { return h.keptPids.has(rec.pid) },
      onData: () => ({ dispose() {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { rec.exits.push(cb); return { dispose() {} } },
      write(d: string) { rec.writes.push(String(d)) }, resize() {}, kill() { rec.kills++ }, pause() {}, resume() {}, clear() {} }
  },
}))
// No program is started here: every child-process call is recorded and refused
// (afterEach checks there was none).
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const refuse = (file: unknown): never => { h.otherChildren.push(String(file)); throw new Error('no program is started in this test') }
  return {
    ...real,
    execFile: ((file: string, _args: string[], _opts: unknown, cb?: (err: Error | null, stdout: string) => void) => {
      h.otherChildren.push(String(file))
      setTimeout(() => cb?.(new Error('no program is started in this test'), ''), 0)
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
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
// No Claude CLI is asked for its version.
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  ensureClaudeCliVersion: () => {},
  probeClaudeCliVersion: async () => null,
}))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
// The per-session files as plain files in this test's home: written at the
// launch, removed by the same three removals the app makes.
vi.mock('../../../src/main/hooks/per-session-settings', async () => {
  const nodeFs = await import('node:fs')
  const nodePath = await import('node:path')
  const file = (name: string): string => nodePath.join(h.root, 'home', '.claude', name)
  const write = (p: string): string => { nodeFs.mkdirSync(nodePath.dirname(p), { recursive: true }); nodeFs.writeFileSync(p, '{}'); return p }
  const remove = (p: string): void => { try { nodeFs.unlinkSync(p) } catch { /* not there */ } }
  return {
    writeLocalSessionSettings: (sid: string) => { write(file(`ccc-status-${sid}.url`)); return write(file(`settings-${sid}.json`)) },
    writeLocalSessionMcpConfig: (sid: string) => write(file(`mcp-${sid}.json`)),
    sessionLaunchedWithoutAppStatusLine: () => true,
    removeLocalSessionSettings: (sid: string) => remove(file(`settings-${sid}.json`)),
    removeLocalSessionMcpConfig: (sid: string) => remove(file(`mcp-${sid}.json`)),
    removeLocalSessionStatusUrl: (sid: string) => remove(file(`ccc-status-${sid}.url`)),
  }
})
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => true }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  readConfigChecked: () => ({ value: {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
// No account: these launches run outside any account's folders, and nothing of
// a real account is read or changed.
vi.mock('../../../src/main/providers/account-start', () => ({ withAccountHome: (env: Record<string, string>) => ({ ...env }) }))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  getPrimaryProfileId: () => null,
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
  checkProfileCredentialFolders: () => Promise.resolve(),
}))
// Main's accounts service: none.
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))


const { spawnPty, killPty, gracefulExitAllPty } = await import('../../../src/main/pty-manager')
const { keptRemoteSessions } = await import('../../../src/main/sessions/quit-count')
const { registerProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { createClaudePackage } = await import('../../../src/main/providers/claude')

const win = { webContents: { send: () => {} }, isDestroyed: () => false } as never
const ids = ['quit-prog-a', 'quit-prog-b', 'quit-prog-c']
let project = ''

/** The Claude Code package as the app ships it, with a stand-in session. */
function registerClaude(): void {
  const real = createClaudePackage()
  const session = Object.assign(Object.create(Object.getPrototypeOf(real.session) as object), real.session, {
    resolveBinary: () => ({ cmd: 'claude', args: [] }),
    buildSpawnCommand: () => ({ cmd: 'stand-in-shell', args: [], env: {} }),
    ingestSessionTelemetry: () => ({ stop() {} }),
  })
  _resetProviderRegistryForTest()
  registerProviderPackage({ ...real, session, capabilities: { ...real.capabilities, 'session.launch': { state: 'supported' } } })
}

/** Start a local session; the stand-in pty it made. */
function launch(sid: string, opts: { kept?: boolean } = {}): StandInPty {
  spawnPty(win, sid, { cwd: project })
  vi.advanceTimersByTime(1000)
  const pty = h.ptys[h.ptys.length - 1]
  if (opts.kept) h.keptPids.add(pty.pid)
  return pty
}
/** Report a session's end, as node-pty does when its process has gone. */
const ends = (pty: StandInPty): void => { for (const cb of pty.exits.slice()) cb({ exitCode: 0 }) }

interface Progress { total: number; closed: number; kept: number }

beforeEach(() => {
  vi.useFakeTimers()
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pty-quit-prog-')))
  project = path.join(h.root, 'project')
  fs.mkdirSync(project, { recursive: true })
  h.ptys.length = 0
  h.otherChildren.length = 0
  h.keptPids.clear()
  registerClaude()
})
afterEach(() => {
  for (const id of ids) { try { killPty(id) } catch { /* not started */ } }
  _resetProviderRegistryForTest()
  vi.clearAllTimers()
  vi.useRealTimers()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(h.root).startsWith('pty-quit-prog-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) {
    fs.rmSync(h.root, { recursive: true, force: true })
  }
  expect(h.otherChildren).toEqual([])
})

describe('gracefulExitAllPty tells the progress of a quit (2.1.3-beta.42, WAIT42 PR 5, #823)', () => {
  it('says the whole count once BEFORE the first session is asked to end, then each session as its own end is told', async () => {
    const a = launch('quit-prog-a')
    const b = launch('quit-prog-b')
    const said: Array<Progress & { keysWritten: number }> = []
    const before = a.writes.length + b.writes.length // what the launch itself typed
    const done = gracefulExitAllPty(5000, (p) => said.push({ ...p, keysWritten: a.writes.length + b.writes.length - before }))
    expect(said, 'the count is out before any session got its exit keys').toEqual([{ total: 2, closed: 0, kept: 0, keysWritten: 0 }])
    await vi.advanceTimersByTimeAsync(400)
    ends(a)
    await vi.advanceTimersByTimeAsync(0)
    expect(said.at(-1)).toMatchObject({ total: 2, closed: 1, kept: 0 })
    ends(b)
    await done
    expect(said.map(({ keysWritten: _k, ...p }) => p)).toEqual([
      { total: 2, closed: 0, kept: 0 },
      { total: 2, closed: 1, kept: 0 },
      { total: 2, closed: 2, kept: 0 },
    ])
  })

  it('a session that has not ended at the cap is force killed and told as closed', async () => {
    const a = launch('quit-prog-a')
    const said: Progress[] = []
    const done = gracefulExitAllPty(5000, (p) => said.push({ ...p }))
    await vi.advanceTimersByTimeAsync(5000)
    await done
    expect(a.kills).toBe(1)
    expect(said.at(-1)).toEqual({ total: 1, closed: 1, kept: 0 })
  })

  it('a session its machine keeps is let go of, not closed: it is in neither count of the closing, and is told once as kept', async () => {
    const a = launch('quit-prog-a')
    const k = launch('quit-prog-b', { kept: true })
    const said: Progress[] = []
    const done = gracefulExitAllPty(5000, (p) => said.push({ ...p }))
    expect(said).toEqual([{ total: 1, closed: 0, kept: 1 }])
    await vi.advanceTimersByTimeAsync(300)
    ends(k)
    await vi.advanceTimersByTimeAsync(0)
    expect(said, 'a kept session\'s own end is no closed session').toEqual([{ total: 1, closed: 0, kept: 1 }])
    ends(a)
    await done
    expect(said.at(-1)).toEqual({ total: 1, closed: 1, kept: 1 })
  })

  it('a callback that throws never stops the quit: every session is still ended and the wait still answers', async () => {
    const a = launch('quit-prog-a')
    const b = launch('quit-prog-b')
    const done = gracefulExitAllPty(5000, () => { throw new Error('the cover is gone') })
    await vi.advanceTimersByTimeAsync(300)
    ends(a)
    ends(b)
    await expect(done).resolves.toBeUndefined()
  })

  it('with no callback it is the quit it was: nothing asked, nothing said', async () => {
    const a = launch('quit-prog-a')
    const done = gracefulExitAllPty(5000)
    await vi.advanceTimersByTimeAsync(300)
    ends(a)
    await expect(done).resolves.toBeUndefined()
  })

  it('with no session running it says nothing and answers at once', async () => {
    const said: Progress[] = []
    await gracefulExitAllPty(5000, (p) => said.push({ ...p }))
    expect(said).toEqual([])
  })
})

describe('the sessions their machine keeps, counted while they run (the cover of an update says them: WAIT42 PR 5, #823)', () => {
  it('counts the sessions main holds now whose terminal reads kept, remote ones that a quit or an update lets go of, and no local session', () => {
    launch('quit-prog-a')
    expect(keptRemoteSessions(), 'a local session is never kept by a machine').toBe(0)
    launch('quit-prog-b', { kept: true })
    launch('quit-prog-c', { kept: true })
    expect(keptRemoteSessions()).toBe(2)
  })

  it('is the number a close counts as kept: the same rule, so the cover of an update and the cover of a close agree', async () => {
    launch('quit-prog-a')
    launch('quit-prog-b', { kept: true })
    const said: Progress[] = []
    const done = gracefulExitAllPty(5000, (p) => said.push({ ...p }))
    expect(said[0].kept).toBe(keptRemoteSessions())
    await vi.advanceTimersByTimeAsync(5000)
    await done
  })
})
