// A restored or restarted Claude Code tab keeps ITS conversation with Transcripts
// off, and the late end of an older run never frees the newer one's. Real
// spawnPty, the real logging service and transcript binder, main's real session
// durability; a fake node-pty, a state file kept in memory, and no log service
// worker. Transcripts are real files under the isolated test home.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  procs: [] as Array<{ exit: () => void }>,
  logs: [] as string[],
  settings: {} as Record<string, unknown>,
  configs: [] as unknown[],
  gatewayOn: true,
  saved: [] as Array<{ sessions: Array<{ id: string; resumeUuid?: string; resumeCwd?: string }> }>,
  runStarts: [] as string[],
  searches: 0,
  /** What the search for an unnamed transcript finds ('' for nothing). */
  found: '',
  /** Whether the launch's settings file, and the hooks in it, are written. */
  settingsWritten: true,
  hooksWritten: true,
  /** Whether the write sets up the app's status line when the launch asks for it, and the sessions launched without it. */
  statusLineSet: true,
  withoutStatusLine: new Set<string>(),
  forked: 0,
  /** Where the launch's settings files go (each test's own folder). */
  settingsDir: '',
  /** What the log service was asked to record of a tab's conversation. */
  recorded: [] as string[],
}))

vi.mock('node-pty', () => ({
  spawn: () => {
    const exits: Array<(e: { exitCode: number }) => void> = []
    let ended = false
    const rec = { exit: () => { if (ended) return; ended = true; for (const cb of [...exits]) cb({ exitCode: 1 }) } }
    h.procs.push(rec)
    return {
      pid: process.pid, process: 'x',
      onData: () => ({ dispose: () => {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { exits.push(cb); return { dispose: () => {} } },
      write: () => {}, resize: () => {}, kill: () => {},
    }
  },
}))
vi.mock('electron', () => ({
  app: { getPath: () => '/mock/userData', getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => os.tmpdir(), getDataDirectory: () => os.tmpdir(), registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (m: string) => { h.logs.push(m) }, logWarn: (m: string) => { h.logs.push(m) }, logError: (m: string) => { h.logs.push(m) },
}))
// The log service, stood in: it records the runs it is told of, and forks nothing.
vi.mock('../../../src/main/logging/log-supervisor', () => ({
  LogSupervisor: class {
    start() {}
    runStart(meta: { sessionId: string }) { h.runStarts.push(meta.sessionId) }
    runEnd() {}
    runAccount() {}
    bindTranscript() {}
    persistSessionConversation(sessionId: string) { h.recorded.push(sessionId) }
    notIndexedWindows() {}
    setRetention() {}
    shutdown() {}
    query() { return Promise.resolve([]) }
  },
}))
vi.mock('../../../src/main/logging/fork-transcripts-worker', () => ({ forkTranscriptsWorker: () => { h.forked++; throw new Error('not forked in this test') } }))
// The real transcript discovery, its search for an unnamed transcript counted.
vi.mock('../../../src/main/logging/transcript-discovery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/logging/transcript-discovery')>()),
  makeHeuristicBinder: () => ({ bindOnce: () => { h.searches++; return h.found ? { path: h.found, confidence: 'heuristic' } : null }, forget: () => {} }),
}))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, registerCodexReviewSession: () => {}, registerClaudeReviewSession: () => {}, unregisterCodexReviewSession: () => {}, releaseMcpSessionProvider: () => {} }))
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({
  providerCapability: () => ({ enabled: true }),
  tryGetProvider: () => ({ recordedByTranscriptBinder: true }),
  getProvider: () => ({ resolveBinary: () => ({ cmd: 'claude', source: 'system' }), buildSpawnCommand: () => ({ cmd: 'pwsh', args: [], env: {} }), ingestSessionTelemetry: () => ({ stop: () => {} }) }),
}))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/canvas/codex-canvas-launch', () => ({ prepareCodexCanvasLaunch: () => ({ designatedWorktree: null, guidance: null }) }))
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: 'claude', source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
// The Hooks Gateway: listening while its switch is on.
vi.mock('../../../src/main/hooks', () => ({
  getGateway: () => (h.gatewayOn ? { status: () => ({ enabled: true, listening: true, port: 4545 }), registerSession: () => 'secret', unregisterSession: () => {} } : null),
  isExactBindSourceActive: () => h.gatewayOn,
}))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => h.hooksWritten }))
// The launch's settings file, written; it carries the app's status line when the launch gave it the folder of the app's scripts.
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: (sid: string, o: { resourcesDir?: string }) => {
    const file = path.join(h.settingsDir, `settings-${sid}.json`)
    if (h.settingsWritten) fs.writeFileSync(file, '{}')
    if (o.resourcesDir && h.settingsWritten && h.statusLineSet) h.withoutStatusLine.delete(sid)
    else h.withoutStatusLine.add(sid)
    return file
  },
  sessionLaunchedWithoutAppStatusLine: (sid: string) => h.withoutStatusLine.has(sid),
  removeLocalSessionSettings: () => {}, writeLocalSessionMcpConfig: () => null, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => true }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? h.settings : name === 'configs' ? h.configs : {}),
  getConfigDir: () => os.tmpdir(),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  isValidProfileId: () => false,
  getPrimaryProfileId: () => null,
  getProfileConfigDir: () => path.join(os.tmpdir(), 'ccc-no-such-profile'),
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
}))
vi.mock('../../../src/main/remote-helper', () => ({ remoteTabResumeTarget: () => undefined }))
vi.mock('../../../src/main/session-state', () => ({
  loadSessionState: () => null,
  saveSessionState: (s: unknown) => { h.saved.push(structuredClone(s) as never); return true },
  saveSessionStateDurable: async (s: unknown) => { h.saved.push(structuredClone(s) as never); return true },
  clearSessionState: () => ({ fileRemoved: true, bakRemoved: true }),
}))

const { spawnPty, killPty, routeHookTranscriptPath } = await import('../../../src/main/pty-manager')
const { claudeProjectDirName } = await import('../../../src/main/logging/transcript-discovery')
const { initLogging, getTranscriptBinder, _resetLoggingForTest } = await import('../../../src/main/logging/logging-service')
const { createAppSessionDurability } = await import('../../../src/main/app-session-durability')

const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]
const X = '5a5a5a5a-1111-4111-8111-111111111111'
const Y = '6b6b6b6b-2222-4222-8222-222222222222'
let tmp = ''
let project = ''
let seq = 0
const ids: string[] = []
const newId = (): string => { const id = `offr${String(++seq).padStart(20, '0')}`; ids.push(id); return id }

/** Where Claude Code keeps conversation `uuid` of the project (the isolated test home). */
const transcriptOf = (uuid: string): string => path.join(os.homedir(), '.claude', 'projects', claudeProjectDirName(project), `${uuid}.jsonl`)
function writeConversation(uuid: string): void {
  fs.mkdirSync(path.dirname(transcriptOf(uuid)), { recursive: true })
  fs.writeFileSync(transcriptOf(uuid), `${JSON.stringify({ type: 'user', cwd: project })}\n`)
}
/** The resume the last Claude Code launch went with ('none' or a conversation id), from its launch line. */
const lastResume = (): string | undefined => {
  const all = h.logs.filter((l) => l.startsWith('[pty-manager] Launching Claude')).map((l) => /resume=([^)\s]+)/.exec(l)?.[1] ?? '')
  return all[all.length - 1]
}
let durability: ReturnType<typeof createAppSessionDurability>
function start(): void {
  initLogging({ emit: () => {}, dbPath: path.join(tmp, 'transcripts.db'), onConversationMoved: (id) => { durability.persistOnMove(id) } })
}
/** A tab's spawn, restored on `resume` when given; the debounced bind then settles. */
function spawn(id: string, resume?: string, configId = 'c1'): void {
  spawnPty(fakeWin, id, { cwd: project, cols: 100, rows: 30, configId, ...(resume ? { resume: { uuid: resume, cwd: project } } : {}) })
  vi.advanceTimersByTime(300)
}
/** The window's save of a running tab: its record holds no target any more. */
const save = (id: string): { resumeUuid?: string; resumeCwd?: string } => {
  durability.saveEnriched({ sessions: [{ id, provider: 'claude', configId: 'c1' }], activeSessionId: id, savedAt: 1 } as never)
  return h.saved.at(-1)!.sessions[0]!
}
/** A hook (or status line) of the tab names the conversation `uuid`. */
function named(id: string, uuid: string): void {
  writeConversation(uuid)
  routeHookTranscriptPath(id, transcriptOf(uuid), { attribute: () => {}, bind: (sid, p) => { getTranscriptBinder()?.notifyTranscriptPath(sid, p) } })
  vi.advanceTimersByTime(300)
}

beforeEach(() => {
  vi.useFakeTimers()
  _resetLoggingForTest()
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-off-restore-')))
  project = path.join(tmp, 'project')
  fs.mkdirSync(project, { recursive: true })
  writeConversation(X)
  h.settingsDir = tmp
  h.recorded = []
  h.procs = []
  h.logs = []
  h.settings = { loggingEnabled: false }
  h.configs = []
  h.gatewayOn = true
  h.saved = []
  h.runStarts = []
  h.searches = 0
  h.found = ''
  h.settingsWritten = true
  h.hooksWritten = true
  h.statusLineSet = true
  h.withoutStatusLine.clear()
  h.forked = 0
  durability = createAppSessionDurability()
})
afterEach(() => {
  for (const p of h.procs) p.exit()
  for (const id of ids.splice(0)) { try { killPty(id, { reason: 'close' }) } catch { /* not started */ } }
  vi.useRealTimers()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('a Claude Code tab with Transcripts off', () => {
  it('the move to another conversation is in the saved state, and a Restart starts on it', () => {
    start()
    const id = newId()
    spawn(id, X)
    expect(save(id)).toMatchObject({ resumeUuid: X, resumeCwd: project })
    named(id, Y)
    expect(h.saved.at(-1)!.sessions[0]).toMatchObject({ resumeUuid: Y, resumeCwd: project })
    killPty(id, { reason: 'restart' })
    spawn(id)
    expect(lastResume()).toBe(Y)
  })

  it('a Restart whose old process ends late does not free the new run\'s conversation, and the tab\'s end does', () => {
    start()
    const id = newId()
    spawn(id, X)
    const first = h.procs.at(-1)!
    killPty(id, { reason: 'restart' })
    spawn(id)
    expect(lastResume()).toBe(X)
    first.exit()
    vi.advanceTimersByTime(300)
    expect(getTranscriptBinder()!.liveOwnerOf(X)).toBe(id)
    for (const p of h.procs) p.exit()
    vi.advanceTimersByTime(300)
    expect(getTranscriptBinder()!.liveOwnerOf(X)).toBeNull()
    const other = newId()
    spawn(other, X)
    expect(lastResume()).toBe(X)
  })

  it('with the Hooks Gateway off, a tab started on its conversation comes back on it', () => {
    h.gatewayOn = false
    start()
    const id = newId()
    spawn(id, X)
    expect(save(id)).toMatchObject({ resumeUuid: X, resumeCwd: project })
  })

  it('a new tab, with no conversation to start on and nothing naming one, is not searched for', () => {
    start()
    spawn(newId())
    vi.advanceTimersByTime(200_000)
    expect(h.searches).toBe(0)
  })

  it('no worker is forked and nothing is searched for, told to the log service or written beside the transcript', () => {
    start()
    const id = newId()
    spawn(id, X)
    named(id, Y)
    save(id)
    vi.advanceTimersByTime(200_000)
    expect({ forked: h.forked, runStarts: h.runStarts, searches: h.searches }).toEqual({ forked: 0, runStarts: [], searches: 0 })
    expect(fs.readdirSync(path.dirname(transcriptOf(X))).filter((f) => f.endsWith('.ccc-name.json'))).toEqual([])
    expect(fs.existsSync(path.join(tmp, 'transcripts.db'))).toBe(false)
  })
})

// Where nothing can report a move to another conversation (no Hooks Gateway, no status line of the app), the conversation a tab was
// started on is no proof of where it is now: the tab is saved with none, and the next start shows the resume list.
describe('a Claude Code tab whose run has nothing to report a move', () => {
  const nothing = { statusLineEnabled: false }
  /** The saved tab names no conversation at all. */
  const none = (t: { resumeUuid?: string; resumeCwd?: string }): void => { expect([t.resumeUuid, t.resumeCwd]).toEqual([undefined, undefined]) }

  for (const [transcripts, settings] of [['off', { loggingEnabled: false, ...nothing }], ['on', nothing]] as const) {
    it(`started on a conversation, with nothing reported, it is saved with none and a Restart starts on none (Transcripts ${transcripts})`, () => {
      h.gatewayOn = false
      h.settings = settings
      start()
      const id = newId()
      spawn(id, X)
      expect(lastResume()).toBe(X)
      none(save(id))
      // Nor with the target its own record still holds (a restored tab's).
      durability.saveEnriched({ sessions: [{ id, provider: 'claude', configId: 'c1', resumeUuid: X, resumeCwd: project }], activeSessionId: id, savedAt: 2 } as never)
      none(h.saved.at(-1)!.sessions[0])
      expect(h.recorded).toEqual([])
      killPty(id, { reason: 'restart' })
      spawn(id)
      expect(lastResume()).toBe('none')
    })
  }

  it('a new tab whose search finds a file is saved with none, and a Restart starts on none (Transcripts on)', () => {
    h.gatewayOn = false
    h.settings = nothing
    writeConversation(Y)
    h.found = transcriptOf(Y)
    start()
    const id = newId()
    spawn(id)
    vi.advanceTimersByTime(200_000)
    expect(h.searches).toBeGreaterThan(0)
    none(save(id))
    expect(h.recorded).toEqual([])
    killPty(id, { reason: 'restart' })
    spawn(id)
    expect(lastResume()).toBe('none')
  })

  it('the file a search finds is the tab\'s where something can report a move (the control)', () => {
    h.gatewayOn = false
    writeConversation(Y)
    h.found = transcriptOf(Y)
    h.settings = {}
    start()
    const id = newId()
    spawn(id)
    vi.advanceTimersByTime(200_000)
    expect(save(id)).toMatchObject({ resumeUuid: Y, resumeCwd: project })
  })

  it('the conversation it was started on stays its own while it runs: no other tab takes it', () => {
    h.gatewayOn = false
    h.settings = nothing
    start()
    const id = newId()
    spawn(id, X)
    expect(getTranscriptBinder()!.liveOwnerOf(X)).toBe(id)
  })

  for (const [what, settings, set] of [
    ['the hooks are not written into the settings file', nothing, () => { h.hooksWritten = false }],
    ['no settings file is there for the run to be started with', {}, () => { h.settingsWritten = false }],
  ] as const) {
    it(`the Hooks Gateway on and ${what}: it is saved with none`, () => {
      set()
      h.settings = { loggingEnabled: false, ...settings }
      start()
      const id = newId()
      spawn(id, X)
      none(save(id))
    })
  }

  it('the status line switched on and not set up by the write, the Hooks Gateway off: it is saved with none', () => {
    h.gatewayOn = false
    h.statusLineSet = false
    start()
    const id = newId()
    spawn(id, X)
    none(save(id))
  })

  it('a report that does come is taken', () => {
    h.gatewayOn = false
    h.settings = nothing
    start()
    const id = newId()
    spawn(id, X)
    named(id, Y)
    expect(save(id)).toMatchObject({ resumeUuid: Y, resumeCwd: project })
  })

  it('a Restart with nothing to report does not keep the last run\'s conversation', () => {
    start()
    const id = newId()
    spawn(id, X)
    named(id, Y)
    expect(save(id)).toMatchObject({ resumeUuid: Y })
    h.gatewayOn = false
    h.settings = { loggingEnabled: false, ...nothing }
    killPty(id, { reason: 'restart' })
    spawn(id)
    expect(lastResume()).toBe(Y)
    none(save(id))
  })

  it('the Hooks Gateway on and the status line off: the tab comes back on its conversation', () => {
    h.settings = { loggingEnabled: false, ...nothing }
    start()
    const id = newId()
    spawn(id, X)
    expect(save(id)).toMatchObject({ resumeUuid: X, resumeCwd: project })
  })

  it('what the run was given decides, not the setting at the save: the status line switched on after the launch', () => {
    h.gatewayOn = false
    h.settings = { loggingEnabled: false, ...nothing }
    start()
    const id = newId()
    spawn(id, X)
    h.settings = { loggingEnabled: false }
    none(save(id))
  })

  it('what the run was given decides, not the setting at the save: the status line switched off after the launch', () => {
    h.gatewayOn = false
    start()
    const id = newId()
    spawn(id, X)
    h.settings = { loggingEnabled: false, ...nothing }
    expect(save(id)).toMatchObject({ resumeUuid: X, resumeCwd: project })
  })
})

describe('a Claude Code tab whose own config has Transcripts off', () => {
  const off = [{ id: 'c1', claudeOptions: { loggingEnabled: false } }]

  it('is not indexed or searched for, and its Restart\'s late old process leaves the new run\'s conversation held', () => {
    h.settings = {}
    h.configs = off
    start()
    const id = newId()
    spawn(id, X)
    const first = h.procs.at(-1)!
    killPty(id, { reason: 'restart' })
    spawn(id)
    first.exit()
    vi.advanceTimersByTime(200_000)
    expect({ runStarts: h.runStarts, searches: h.searches }).toEqual({ runStarts: [], searches: 0 })
    expect(getTranscriptBinder()!.liveOwnerOf(X)).toBe(id)
  })

  it('a new tab of it, with nothing naming a conversation, is not searched for', () => {
    h.settings = {}
    h.configs = off
    start()
    spawn(newId())
    vi.advanceTimersByTime(200_000)
    expect(h.searches).toBe(0)
  })

  it('a config with Transcripts on is indexed, and searched for when nothing names its transcript (the control)', () => {
    h.settings = {}
    start()
    const id = newId()
    spawn(id)
    vi.advanceTimersByTime(200_000)
    expect(h.runStarts).toEqual([id])
    expect(h.searches).toBeGreaterThan(0)
  })
})
