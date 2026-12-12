/**
 * S2.7 PR 2, pins written on the base before any source line: what the five
 * per-session facts PR 2 moves (the Claude Code transcript and projects folder
 * a run named, the resume target a respawn carries, the indexed run and the
 * not-indexed mark) answer by the tab's id at the moments the teardown ledger
 * does not visit; the not-indexed windows the moved bodies open and close; the
 * hook route's Claude Code half; and that a start deferred and cancelled holds
 * no part. Green on the base and unchanged by S2.7.2 (the stores move into the
 * Claude Code run part, its tab slot and the session record; no answer may
 * change).
 *
 * Drives the REAL spawnPty with node-pty, the providers and the rest of main
 * mocked (the hook tests' stack); nothing is started, nothing is written to
 * disk (the not-indexed windows are recorded, not kept).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as os from 'os'
import * as path from 'path'

interface FakePty { cmd: string; exit: Array<(e: { exitCode: number }) => void>; kill: ReturnType<typeof vi.fn> }
type Window = [op: string, sid: string, key: string, ...rest: unknown[]]
const TOKEN = '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60'
const h = vi.hoisted(() => ({
  ptys: [] as Array<{ cmd: string; exit: Array<(e: { exitCode: number }) => void>; kill: (...a: unknown[]) => unknown }>,
  /** The log supervisor's calls, in order; null: no log service this run. */
  sup: [] as unknown[][],
  supOn: true,
  settings: {} as { loggingEnabled?: boolean },
  /** What the spawn's capture finds (the binder's exact resume target). */
  capture: null as null | { uuid: string; cwd: string },
  /** The not-indexed window calls, in order, and the answer a keep gives. */
  windows: [] as Array<[string, string, string, ...unknown[]]>,
  keepAnswer: 'kept' as string,
  failShell: false,
  failWatchdog: false,
  primary: null as null | string,
  sinks: [] as string[],
}))

vi.mock('node-pty', () => ({
  spawn: (cmd: string) => {
    const p = { cmd, exit: [] as Array<(e: { exitCode: number }) => void>, kill: vi.fn() }
    h.ptys.push(p)
    return {
      pid: 7_100_000 + h.ptys.length,
      process: cmd,
      onData: () => ({ dispose: () => {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { p.exit.push(cb); return { dispose: () => {} } },
      write: () => {},
      resize: () => {},
      kill: p.kill,
    }
  },
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => os.tmpdir(), getDataDirectory: () => os.tmpdir(), registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
vi.mock('electron', () => ({
  app: { getPath: () => '/mock/userData', getAppPath: () => process.cwd(), on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
// [host] The real logger keeps its log inside the test's own folder (tests/helpers/test-data-dir.ts).
const TEST_DATA = await vi.hoisted(async () => (await import('../../helpers/test-data-dir')).useTestDataDirectory())
vi.mock('../../../src/main/logging/logging-service', () => ({
  getLogSupervisor: () => (h.supOn ? {
    runStart: (meta: { sessionId: string }) => { h.sup.push(['runStart', meta.sessionId]) },
    runEnd: (sid: string, _at: number, status: string) => { h.sup.push(['runEnd', sid, status]) },
  } : null),
  getTranscriptBinder: () => ({
    registerRun: () => {}, notifyTranscriptPath: () => {}, endRun: () => {}, getExactResumeTarget: () => null, getLatestTranscriptPath: () => null,
  }),
}))
vi.mock('../../../src/main/logging/indexing-gaps', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/logging/indexing-gaps')>()),
  openNotIndexedWindow: (sid: string, key: string, since: number) => { h.windows.push(['open', sid, key, since]) },
  keepNotIndexedWindow: (sid: string, key: string, since: number, _now: number, opts?: { writeNow?: boolean; cover?: boolean }) => {
    h.windows.push(['keep', sid, key, since, opts?.cover === true ? 'cover' : '']); return h.keepAnswer
  },
  closeHeldNotIndexedWindow: (sid: string, key: string) => { h.windows.push(['closeHeld', sid, key]) },
  closeNotIndexedWindow: (sid: string) => { h.windows.push(['close', sid, '']) },
  // A killed run's windows close at its process's end (the kill head's closer).
  releaseNotIndexedWindow: (sid: string) => () => { h.windows.push(['closeAtExit', sid, '']) },
}))
vi.mock('../../../src/main/restart-resume-target', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/restart-resume-target')>()),
  captureResumeTarget: (_sid: string, readable: boolean) => (readable ? h.capture : null),
}))
vi.mock('../../../src/main/claude-direct-launch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/claude-direct-launch')>()
  return { ...actual, claudeShellLine: (...a: Parameters<typeof actual.claudeShellLine>) => { if (h.failShell) throw new Error('the launch line could not be built'); return actual.claudeShellLine(...a) } }
})
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  const stub: Record<string, unknown> = { getConductorMcpPort: () => 0, issueMcpSessionToken: () => 'tok', releaseMcpSessionProvider: () => {} }
  for (const name of Object.keys(real)) if (/^(register|unregister)\w*ReviewSession$|^dispose\w*ReviewUsage$/.test(name)) stub[name] = () => {}
  return stub
})
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({
  providerCapability: () => ({ enabled: true }),
  getProvider: () => ({
    resolveBinary: () => ({ cmd: 'claude', source: 'system' }),
    buildSpawnCommand: () => ({ cmd: 'pwsh', args: [], env: {} }),
    ingestSessionTelemetry: (sid: string) => ({ sid, stop: () => {} }),
  }),
}))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: 'claude', source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({
  getGateway: () => ({
    status: () => ({ enabled: true, listening: true, port: 51234 }),
    registerSession: () => TOKEN,
    unregisterSession: () => {},
  }),
  isExactBindSourceActive: () => true,
}))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => '/nonexistent/settings.json',
  removeLocalSessionSettings: () => {},
  writeLocalSessionMcpConfig: () => '/nonexistent/mcp.json',
  removeLocalSessionMcpConfig: () => {},
  removeLocalSessionStatusUrl: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, getClaudeProfileId: () => undefined,
  startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null, forgetClaudeAccountCapture: () => {},
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, getSessionMeta: () => undefined, isPtySessionLive: () => false }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/watchdog/watchdog-manager', () => ({
  getWatchdogManager: () => ({
    startWatchdog: () => { if (h.failWatchdog) throw new Error('the watchdog could not start') },
    stopWatchdog: () => {}, feedData: () => {}, noteRedrawTrigger: () => {}, noteResize: () => {},
  }),
}))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? h.settings : {}),
  getConfigDir: () => os.tmpdir(),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  isValidProfileId: () => false,
  getPrimaryProfileId: () => h.primary,
  // Only the primary a test sets has a folder (the temp folder): its launch waits on its refresh.
  getProfileConfigDir: (id: string) => (id === h.primary ? os.tmpdir() : path.join(os.tmpdir(), 'ccc-no-such-profile')),
  setupProfileLinks: () => {},
  syncPrimaryCredentialsWithGlobal: () => {},
  backupProfileHomeToCanonical: () => {},
}))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))

const { spawnPty, killPty, routeHookTranscriptPath, applyLoggingSwitches } = await import('../../../src/main/pty-manager')
const { sessionStoresForTest, describeLaunch } = await import('../../../src/main/sessions/launch-bindings')
const { session, currentRun, pendingStart } = await import('../../../src/main/sessions/session-directory')
const { noteProfileRefreshInFlight } = await import('../../../src/main/profile-consumers')
const { dropResumeAtFreshStart } = await import('../../../src/main/fresh-conversation')
const { claudeProjectDirName } = await import('../../../src/main/logging/transcript-discovery')
const { claudeFolderKey } = await import('../../../src/main/logging/claude-folder-key')
const { conversationKey } = await import('../../../src/main/logging/indexing-gaps')

/** The five facts S2.7 PR 2 moves, under the ledger's names. */
const MOVED = ['claudeTranscripts', 'claudeFolders', 'lastResumeTarget', 'indexedRuns', 'notIndexedSessions'] as const
type Moved = typeof MOVED[number]
const held = (sid: string): Moved[] => { const all = sessionStoresForTest(sid) as Record<string, boolean | null>; return MOVED.filter((f) => all[f] === true) }

const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]
let seq = 0
const fresh = (): string => `cp${String(++seq).padStart(22, '0')}`
const UUID = (n: number): string => `7f3e0c1a-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
/** The projects folder a launch in the temp folder names, and a transcript directly in it. */
const FOLDER = path.join(os.homedir(), '.claude', 'projects', claudeProjectDirName(os.tmpdir()))
const transcript = (n: number): string => path.join(FOLDER, `${UUID(n)}.jsonl`)
const sinks = { attribute: (sid: string) => { h.sinks.push(`attribute ${sid}`) }, bind: (sid: string) => { h.sinks.push(`bind ${sid}`) } }
const start = (sid: string, extra: Record<string, unknown> = {}): FakePty => {
  spawnPty(fakeWin, sid, { cwd: os.tmpdir(), ...extra } as never)
  return h.ptys.at(-1) as FakePty
}
const exitOf = (p: FakePty): void => { for (const cb of [...p.exit]) cb({ exitCode: 0 }) }
const route = (sid: string, p: string): void => routeHookTranscriptPath(sid, p, sinks)
const windowsOf = (sid: string): Window[] => h.windows.filter((w) => w[1] === sid) as Window[]

beforeEach(() => {
  h.ptys = []; h.sup = []; h.supOn = true; h.settings = {}; h.capture = null; h.windows = []; h.keepAnswer = 'kept'
  h.failShell = false; h.failWatchdog = false; h.primary = null; h.sinks = []
})

describe('the transcript and the projects folder a Claude Code run named, by the tab\'s id', () => {
  it('held from the launch (the folder) and the first hook naming one (the transcript), the sinks told after; none after the kill', () => {
    const sid = fresh()
    start(sid)
    expect(held(sid)).toEqual(['claudeFolders', 'indexedRuns'])
    route(sid, transcript(1))
    expect(held(sid)).toEqual(['claudeTranscripts', 'claudeFolders', 'indexedRuns'])
    expect(h.sinks).toEqual([`attribute ${sid}`, `bind ${sid}`])
    expect(describeLaunch(sid).conversation).toBe(UUID(1))
    killPty(sid)
    expect(held(sid), 'between the kill and the next start').toEqual(['indexedRuns'])
    expect(describeLaunch(sid).conversation).toBeNull()
    route(sid, transcript(2))
    expect(held(sid), 'a hook after the kill names nothing of the run').toEqual(['indexedRuns'])
    expect(h.sinks, 'the sinks are told all the same').toEqual([`attribute ${sid}`, `bind ${sid}`, `attribute ${sid}`, `bind ${sid}`])
  })

  it('a path outside the projects folder, or not a conversation\'s name, is not the transcript; the sinks are told', () => {
    const sid = fresh()
    start(sid)
    route(sid, path.join(os.tmpdir(), `${UUID(3)}.jsonl`))
    route(sid, path.join(FOLDER, 'not-a-uuid.jsonl'))
    route(sid, path.join(FOLDER, UUID(3), 'subagents', `${UUID(4)}.jsonl`))
    expect(held(sid)).not.toContain('claudeTranscripts')
    expect(h.sinks.length).toBe(6)
    killPty(sid)
  })

  it('a Restart: the new run holds its own folder and no transcript; the old process\'s late exit touches nothing of it', () => {
    const sid = fresh()
    const old = start(sid)
    route(sid, transcript(5))
    start(sid)
    expect(held(sid)).toEqual(['claudeFolders', 'indexedRuns'])
    expect(describeLaunch(sid).conversation, 'an old run\'s transcript does not answer').toBeNull()
    route(sid, transcript(6))
    exitOf(old)
    expect(held(sid)).toEqual(['claudeTranscripts', 'claudeFolders', 'indexedRuns'])
    expect(describeLaunch(sid).conversation).toBe(UUID(6))
    killPty(sid)
  })

  it('the session\'s end (its own exit) lets go of both, and of the indexed run', () => {
    const sid = fresh()
    const p = start(sid)
    route(sid, transcript(7))
    exitOf(p)
    expect(held(sid)).toEqual([])
    expect(h.sup).toContainEqual(['runEnd', sid, 'exited'])
  })

  it('a start that fails after its process started, before its adoption, holds none; nor does one that fails after it', () => {
    const sid = fresh()
    h.failShell = true
    expect(() => start(sid)).toThrow(/could not be built/)
    expect(held(sid)).toEqual([])
    expect(currentRun(sid)).toBeNull()
    h.failShell = false
    h.failWatchdog = true
    expect(() => start(sid)).toThrow(/watchdog/)
    expect(held(sid)).toEqual([])
    h.failWatchdog = false
  })

  it('a session with no run (served while its tab is not shown, or never started): nothing is held, the sinks are told', () => {
    const sid = fresh()
    route(sid, transcript(8))
    expect(held(sid)).toEqual([])
    expect(h.sinks).toEqual([`attribute ${sid}`, `bind ${sid}`])
    expect(session(sid)).toBeUndefined()
  })

  it('a terminal tab holds none of them', () => {
    const sid = fresh()
    start(sid, { shellOnly: true })
    route(sid, transcript(9))
    expect(held(sid)).toEqual([])
    killPty(sid)
  })
})

describe('the not-indexed windows of a Claude Code run, opened and closed by the moved bodies', () => {
  it('a launch not indexed marks its projects folder; a named transcript then, and the folder\'s held window closes', () => {
    const sid = fresh()
    h.settings = { loggingEnabled: false }
    start(sid)
    expect(held(sid)).toEqual(['claudeFolders', 'notIndexedSessions'])
    const launched = windowsOf(sid)
    // The spawn's own kill closes what the tab held first; then the folder is kept.
    expect(launched.map((w) => [w[0], w[2], w[4]])).toEqual([['close', '', undefined], ['keep', claudeFolderKey(FOLDER), '']])
    route(sid, transcript(10))
    expect(windowsOf(sid).slice(launched.length).map((w) => [w[0], w[2]])).toEqual([['keep', conversationKey(transcript(10))], ['closeHeld', claudeFolderKey(FOLDER)]])
    expect(held(sid)).toEqual(['claudeTranscripts', 'claudeFolders', 'notIndexedSessions'])
    killPty(sid)
    expect(held(sid)).toEqual([])
    expect(windowsOf(sid).at(-1)?.[0]).toBe('close')
  })

  it('past the windows a session holds, a named transcript is covered by its folder\'s window', () => {
    const sid = fresh()
    h.settings = { loggingEnabled: false }
    start(sid)
    const before = windowsOf(sid).length
    h.keepAnswer = 'full'
    route(sid, transcript(11))
    expect(windowsOf(sid).slice(before).map((w) => [w[0], w[2], w[4]])).toEqual([['keep', conversationKey(transcript(11)), ''], ['keep', claudeFolderKey(FOLDER), 'cover']])
    killPty(sid)
  })

  it('an indexed launch marks nothing; a logging switch turned off stops it, and it marks the transcript it named from then', () => {
    const sid = fresh()
    start(sid)
    route(sid, transcript(12))
    expect(windowsOf(sid).map((w) => w[0]), 'only the spawn\'s own kill').toEqual(['close'])
    h.settings = { loggingEnabled: false }
    applyLoggingSwitches()
    expect(h.sup).toContainEqual(['runEnd', sid, 'stopped'])
    expect(held(sid)).toEqual(['claudeTranscripts', 'claudeFolders', 'notIndexedSessions'])
    expect(windowsOf(sid).slice(1).map((w) => [w[0], w[2]])).toEqual([['keep', conversationKey(transcript(12))]])
    killPty(sid)
    expect(held(sid)).toEqual([])
  })
})

describe('the indexed run and the not-indexed mark, by the tab\'s id', () => {
  it('the indexed run outlives the kill until the session\'s end; the not-indexed mark goes at the kill', () => {
    const sid = fresh()
    const p = start(sid)
    killPty(sid)
    expect(held(sid)).toEqual(['indexedRuns'])
    exitOf(p)
    expect(held(sid)).toEqual([])
    const off = fresh()
    h.settings = { loggingEnabled: false }
    start(off)
    expect(held(off)).toEqual(['claudeFolders', 'notIndexedSessions'])
    killPty(off)
    expect(held(off)).toEqual([])
  })

  it('a Restart of a tab not indexed: the old process\'s late exit closes only the windows its kill released; the new run\'s mark stays', () => {
    const sid = fresh()
    h.settings = { loggingEnabled: false }
    const old = start(sid)
    start(sid)
    const before = windowsOf(sid).length
    expect(held(sid)).toEqual(['claudeFolders', 'notIndexedSessions'])
    exitOf(old)
    expect(windowsOf(sid).slice(before).map((w) => w[0])).toEqual(['closeAtExit'])
    expect(held(sid)).toEqual(['claudeFolders', 'notIndexedSessions'])
    killPty(sid)
    expect(held(sid)).toEqual([])
  })

  it('a switch turned off between the kill and the exit stops the killed run: marked not indexed with no run, until the next start\'s kill', () => {
    const sid = fresh()
    start(sid)
    killPty(sid)
    h.settings = { loggingEnabled: false }
    applyLoggingSwitches()
    expect(h.sup).toContainEqual(['runEnd', sid, 'stopped'])
    expect(held(sid)).toEqual(['notIndexedSessions'])
    expect(currentRun(sid)).toBeNull()
    start(sid, { shellOnly: true })
    expect(held(sid)).toEqual([])
    killPty(sid)
  })

  it('a Restart: the new run is the indexed one; the old process\'s late exit leaves it', () => {
    const sid = fresh()
    const old = start(sid)
    start(sid)
    exitOf(old)
    expect(held(sid)).toEqual(['claudeFolders', 'indexedRuns'])
    h.settings = { loggingEnabled: false }
    applyLoggingSwitches()
    expect(h.sup.filter((c) => c[0] === 'runEnd' && c[2] === 'stopped')).toEqual([['runEnd', sid, 'stopped']])
    killPty(sid)
  })

  it('a start that is not indexed lets go of the run the tab still had indexed (its old process exits after it)', () => {
    const sid = fresh()
    const old = start(sid)
    h.supOn = false
    start(sid)
    expect(held(sid)).toEqual(['claudeFolders'])
    exitOf(old)
    expect(held(sid)).toEqual(['claudeFolders'])
    killPty(sid)
  })

  it('the logging switches stop the indexed runs in the order they were first indexed', () => {
    const [a, b, c] = [fresh(), fresh(), fresh()]
    for (const sid of [a, b, c]) start(sid)
    start(a) // a Restart: indexed again, in its place
    h.settings = { loggingEnabled: false }
    applyLoggingSwitches()
    expect(h.sup.filter((x) => x[0] === 'runEnd' && x[2] === 'stopped').map((x) => x[1])).toEqual([a, b, c])
    for (const sid of [a, b, c]) killPty(sid)
  })
})

describe('the resume target a respawn carries', () => {
  it('captured before the spawn\'s kill, consumed by the launch that follows', () => {
    const sid = fresh()
    start(sid)
    h.capture = { uuid: UUID(20), cwd: os.tmpdir() }
    start(sid)
    expect(held(sid)).not.toContain('lastResumeTarget')
    killPty(sid)
  })

  it('held while the launch that follows waits (its own kill did not clear it), let go of by the close', () => {
    const sid = fresh()
    start(sid)
    h.capture = { uuid: UUID(21), cwd: os.tmpdir() }
    h.primary = 'cp-primary'
    noteProfileRefreshInFlight(h.primary, new Promise(() => {}))
    start(sid)
    expect(pendingStart(sid)).toBeDefined()
    expect(held(sid)).toContain('lastResumeTarget')
    killPty(sid)
    expect(held(sid)).not.toContain('lastResumeTarget')
  })

  it('let go of by a start that asks for a new conversation', () => {
    const sid = fresh()
    start(sid)
    h.capture = { uuid: UUID(22), cwd: os.tmpdir() }
    h.primary = 'cp-primary-2'
    noteProfileRefreshInFlight(h.primary, new Promise(() => {}))
    start(sid)
    expect(held(sid)).toContain('lastResumeTarget')
    dropResumeAtFreshStart(sid, { freshConversation: true })
    expect(held(sid)).not.toContain('lastResumeTarget')
    killPty(sid)
  })

  it('a terminal tab captures none', () => {
    const sid = fresh()
    start(sid, { shellOnly: true })
    h.capture = { uuid: UUID(23), cwd: os.tmpdir() }
    h.primary = 'cp-primary-3'
    noteProfileRefreshInFlight(h.primary, new Promise(() => {}))
    start(sid, { shellOnly: true })
    expect(held(sid)).not.toContain('lastResumeTarget')
    killPty(sid)
  })
})

describe('a start deferred before its process, then cancelled', () => {
  it('holds no part while it waits, and leaves no record once the close cancels it', () => {
    const sid = fresh()
    h.primary = 'cp-primary-4'
    noteProfileRefreshInFlight(h.primary, new Promise(() => {}))
    start(sid)
    expect(pendingStart(sid)).toBeDefined()
    expect(currentRun(sid)).toBeNull()
    expect(held(sid)).toEqual([])
    killPty(sid)
    expect(pendingStart(sid)).toBeUndefined()
    expect(session(sid), 'nothing of the start keeps the record').toBeUndefined()
  })
})

describe('the bound of the transcript and the folder (512 tabs each)', () => {
  it('the 513th tab holding one drops the oldest\'s; named again, a tab is the newest', () => {
    const ids = Array.from({ length: 512 }, () => fresh())
    for (const [i, sid] of ids.entries()) { start(sid); route(sid, transcript(100 + i)) }
    route(ids[0], transcript(99))
    const late = fresh()
    start(late)
    route(late, transcript(98))
    expect(held(ids[0]), 'named again: the newest').toContain('claudeTranscripts')
    expect(held(ids[1]), 'the oldest transcript went').not.toContain('claudeTranscripts')
    expect(held(ids[0]), 'the folders have their own order: the oldest folder went').not.toContain('claudeFolders')
    expect(held(ids[1])).toContain('claudeFolders')
    for (const sid of [...ids, late]) killPty(sid)
    expect(TEST_DATA).toBeTruthy()
  })
})
