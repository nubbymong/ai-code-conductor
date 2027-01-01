// 2.1.3-beta.17, plan section B1 (S16 step 5): a restored
// Claude Code tab whose session an app update kept running takes it over in
// place of its launch. pty-manager.ts asks the launch bindings once, before
// the provider branches (takeOverKeptLaunch); when the session helper keeps a
// session for the tab, nothing is spawned and no launch line is typed, the
// launch's bindings are made again for the running CLI (the tool host's record
// with no credential, the account capture and the registrations, the status
// line's address file only where its launch wrote one), and the session's
// entry, logging run and transcript binding follow, by the saved conversation
// from the folder it runs in. Its exit ends it as a launch's does. A Codex
// tab (B1.2) asks with the account its launch is prepared on; taken over, its
// kept hook file is written again with this run's port and a new token, and
// its lease, conversation and telemetry are bound with no spawn; one not
// written again has its kept folder removed. A tab the helper keeps nothing
// for, or one prepared on another account (a Codex lease's, or the account a
// Claude Code launch names), launches as before. A take-over whose bindings
// fail removes what its launch left on disk, as a failed launch does. A
// take-over that is not indexed opens its not-indexed windows (indexing-gaps.ts)
// from when the update let go of it, never later than now.
//
// The session helper is a stand-in behind the seam (kept-launches.ts
// setKeptTakeOver); tests/unit/main/session-helper-take-over.test.ts holds the
// manager to the take-over itself. The harness is
// tests/unit/main/launch-bindings-launch.test.ts's.
//
// Not checked here: an SSH launch (its branch is not touched); a terminal tab
// (it starts no provider, so localLaunch is null and nothing is asked).
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  journal: [] as string[],
  ptys: [] as Array<{ exit: Array<(e: { exitCode: number }) => void> }>,
  pushed: [] as Array<[string, boolean]>,
  /** The real Codex run screen, for the cases that read what a new run opens; null: the stand-in alone. */
  real: null as any,
  /** A start that fails between its kill and its take-over's decision (the folder's resolution stands in for any step there). */
  cwdThrows: false,
  removedFiles: [] as string[],
  records: [] as Array<[string, string]>,
  urlWrites: [] as Array<[string, string]>,
  urlDir: '',
  mcpPort: 0,
  logOn: false,
  runStarts: [] as Array<Record<string, unknown>>,
  registered: [] as Array<[string, string]>,
  /** What each registration said of the run: whether anything it was given can report a move to another conversation. */
  reportsMoves: [] as Array<boolean | undefined>,
  /** Whether the kept launch's settings file carried the app's status line, and whether the Hooks Gateway is switched on. */
  keptStatusLine: false,
  /** Whether the kept launch's settings file turns every hook off. */
  keptHooksOff: false,
  gwEnabled: true,
  bound: [] as Array<[string, string]>,
  rewrites: [] as Array<[string, string, number, string]>,
  disposed: [] as string[],
  captureThrows: false,
  recordThrows: false,
  telemetry: [] as Array<Record<string, unknown>>,
  /** The kept hook folders the Codex provider was asked to remove. */
  hookFoldersRemoved: [] as string[],
  /** Whether the Hooks gateway stand-in is listening. */
  gwListening: true,
  /** What the config stand-in answers for the app's settings. */
  settings: {} as Record<string, unknown>,
  /** What the last take-over answered pty-manager.ts (takeOverKeptLaunch). */
  takenOver: null as { since: number } | null,
  /** The CLI version each Codex run screen was opened with. */
  paneVersions: [] as Array<string | null>,
  /** B1d: each review registration ([tool, session, folder]), each MCP record
   *  released, each gateway token unregistered, each canvas root asked for
   *  ([session, folder]), each Codex canvas root pair asked for, each session
   *  whose canvas roots were revoked, each warning logged; and whether the
   *  Codex provider's hook file rewrite (tryGetProvider's) writes nothing. */
  reviews: [] as Array<[string, string, string]>,
  released: [] as string[],
  unregistered: [] as string[],
  canvasRoots: [] as Array<[string, string]>,
  codexRoots: [] as Array<[string, string, string | null]>,
  revoked: [] as string[],
  warns: [] as string[],
  /** The beta.38 merge's follow-up: each info line logged (the take-over's own line among them). */
  infos: [] as string[],
  rewriteFails: false,
  /** What the take-over did with the set of token files its start set aside, in order. */
  tokenSet: [] as string[],
}))

/** The module's functions, each recorded by name, then run as they are; what
 *  a take-over answers is kept. */
vi.mock('../../../src/main/sessions/launch-bindings', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  const wrapped: Record<string, unknown> = {}
  for (const [name, v] of Object.entries(real)) {
    wrapped[name] = typeof v === 'function'
      ? (...a: unknown[]) => {
        h.journal.push(name)
        const r = (v as (...x: unknown[]) => unknown)(...a)
        if (name === 'takeOverKeptLaunch') h.takenOver = r as { since: number } | null
        return r
      }
      : v
  }
  return wrapped
})
/** The version discovery has proved of a program launched here. */
vi.mock('../../../src/main/providers/codex/discovery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers/codex/discovery')>()),
  codexProvenVersionOf: () => '0.179.0',
  codexWindowsSandboxFactsFor: () => ({ windows: true, version: '0.179.0' }),
}))
vi.mock('node-pty', () => ({
  spawn: () => {
    h.journal.push('spawn')
    const p = { exit: [] as Array<(e: { exitCode: number }) => void> }
    h.ptys.push(p)
    return {
      pid: 6000 + h.ptys.length,
      onData: () => ({ dispose: () => {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { p.exit.push(cb); return { dispose: () => {} } },
      write: () => {},
      resize: () => {},
      kill: () => {},
    }
  },
}))
// #906: what the window is told a session waits on.
vi.mock('../../../src/main/ipc/channel-handlers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ipc/channel-handlers')>()),
  pushAttention: (sid: string, waits: boolean) => { h.pushed.push([sid, waits]); h.journal.push(waits ? 'needsYou' : 'needsYouOver') },
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => os.tmpdir(), getDataDirectory: () => os.tmpdir(), registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/path-utils', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/path-utils')>()
  return { ...real, resolveCwd: (cwd: string | undefined) => { if (h.cwdThrows) throw new Error('the stand-in folder failed'); return real.resolveCwd(cwd) } }
})
vi.mock('electron', () => ({
  app: { getPath: () => '/mock/userData', getAppPath: () => process.cwd(), on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
// [host] The real logger keeps its log inside the test's own folder, never the
// installed app's (tests/helpers/test-data-dir.ts).
const TEST_DATA = await vi.hoisted(async () => (await import('../../helpers/test-data-dir')).useTestDataDirectory())
vi.mock('../../../src/main/logging/logging-service', () => ({
  getLogSupervisor: () => (h.logOn ? { runStart: (r: Record<string, unknown>) => { h.runStarts.push(r) }, runEnd: () => {} } : null),
  getTranscriptBinder: () => (h.logOn
    ? {
      registerRun: (sid: string, cwd: string, _at: number, reportsMoves?: boolean) => { h.registered.push([sid, cwd]); h.reportsMoves.push(reportsMoves) },
      notifyTranscriptPath: (sid: string, p: string) => { h.bound.push([sid, p]) },
      endRun: () => {},
      getExactResumeTarget: () => null,
      getLatestTranscriptPath: () => null,
    }
    : null),
}))
vi.mock('../../../src/main/conductor-mcp-server', () => ({
  getConductorMcpPort: () => h.mcpPort,
  issueMcpSessionToken: () => 'tok',
  recordHeldToolSession: (sid: string, provider: string) => { if (h.recordThrows) throw new Error('the stand-in record failed'); h.journal.push('recordHeldToolSession'); h.records.push([sid, provider]) },
  registerCodexReviewSession: (sid: string, cwd: string) => { h.reviews.push(['codex_review', sid, cwd]) },
  registerClaudeReviewSession: (sid: string, cwd: string) => { h.reviews.push(['claude_review', sid, cwd]) },
  unregisterCodexReviewSession: () => {},
  releaseMcpSessionProvider: (sid: string) => { h.released.push(sid) },
}))
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({
  providerCapability: () => ({ enabled: true }),
  tryGetProvider: (id: string) => ({
    statusPostUrl: (sid: string, port: number) => `http://127.0.0.1:${port}/status?cccSessionId=${sid}&token=new-run`,
    // B1d: the registry's Codex provider writes a kept hook file again (a session served while its tab is not shown).
    ...(id === 'codex' ? { rewriteSessionHooks: (dir: string, sid: string, port: number, secret: string) => { if (h.rewriteFails) return null; h.rewrites.push([dir, sid, port, secret]); return { hookFile: path.join(dir, 'hook.json'), dispose: () => { h.disposed.push(dir) } } } } : {}),
  }),
  getProvider: (id: string) => ({
    resolveBinary: () => ({ cmd: 'claude', source: 'system' }),
    buildSpawnCommand: (opts: Record<string, any>) => {
      if (opts.provider !== 'codex') return { cmd: 'pwsh', args: [], env: {} }
      return { cmd: opts.realmLaunch.executable, args: [], env: { ...opts.realmLaunch.env }, hooksInstalled: !!opts.codexHooks }
    },
    ...(id === 'codex' ? {
      prepareSessionHooks: (sid: string) => ({ hookFile: `/tmp/codex-hooks/x/${sid}/hook.json`, dispose: () => {} }),
      rewriteSessionHooks: (dir: string, sid: string, port: number, secret: string) => { h.rewrites.push([dir, sid, port, secret]); return { hookFile: path.join(dir, 'hook.json'), dispose: () => { h.disposed.push(dir) } } },
      removeSessionHookFolder: (dir: string) => { h.hookFoldersRemoved.push(dir) },
      // Its run screen: each open's answer to "which version was this run started with" is kept.
      runScreen: { open: (_sid: string, o: { startedVersion?: () => string | null | undefined }) => { h.paneVersions.push(o.startedVersion?.() ?? null); h.real?.open(_sid, o) }, feed: () => {}, resize: () => {}, close: (_sid: string) => { h.real?.close(_sid) }, has: () => false },
    } : {}),
    ingestSessionTelemetry: (_sid: string, o: Record<string, unknown>) => { h.telemetry.push(o); return { stop: () => {} } },
  }),
}))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: 'claude', source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({
  getGateway: () => ({
    status: () => ({ enabled: h.gwEnabled, listening: h.gwListening, port: 51234 }),
    registerSession: () => { h.journal.push('gatewaySecret'); return '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60' },
    // Unregistering a token is also what drops the events the gateway holds for that session (hooks-gateway.ts and hooks-gateway-proxy.ts unregisterSession).
    unregisterSession: (sid: string) => { h.unregistered.push(sid); h.journal.push('gatewayUnregister') },
  }),
  isExactBindSourceActive: () => true,
}))
// B1d: the canvas roots a session is given, and the warnings logged, recorded on the way through.
vi.mock('../../../src/main/canvas/canvas-store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/canvas/canvas-store')>()
  return {
    ...real,
    registerCanvasUatRoot: (sid: string, dir: string) => { h.canvasRoots.push([sid, dir]); return real.registerCanvasUatRoot(sid, dir) },
    revokeCanvasUatRoots: (sid: string) => { h.revoked.push(sid); real.revokeCanvasUatRoots(sid) },
  }
})
vi.mock('../../../src/main/canvas/codex-canvas-roots', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/canvas/codex-canvas-roots')>()
  return { ...real, registerCodexCanvasRoots: (sid: string, cwd: string, worktree: string | null) => { h.codexRoots.push([sid, cwd, worktree]); real.registerCodexCanvasRoots(sid, cwd, worktree) } }
})
vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  return { ...real, logWarn: (...a: unknown[]) => { h.warns.push(a.map(String).join(' ')); real.logWarn(...a) }, logInfo: (...a: unknown[]) => { h.infos.push(a.map(String).join(' ')); real.logInfo(...a) } }
})
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => { h.journal.push('injectHooks'); return true } }))
// The set of token files a start set
// aside, recorded as the session's end, a failed launch and a take-over
// reach it; the real functions still run (nothing is set aside here).
vi.mock('../../../src/main/hooks/session-token-files', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/hooks/session-token-files')>()
  return {
    ...real,
    forgetSessionTokenFiles: (sid: string) => { h.tokenSet.push(`forget ${sid}`); real.forgetSessionTokenFiles(sid) },
    giveBackSessionTokenFiles: (sid: string) => { h.journal.push('giveBackSessionTokenFiles'); h.tokenSet.push(`give back ${sid}`); real.giveBackSessionTokenFiles(sid) },
  }
})
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => { h.journal.push('writeSettings'); return '/nonexistent/settings.json' },
  removeLocalSessionSettings: (sid: string) => { h.removedFiles.push(`settings:${sid}`) },
  writeLocalSessionMcpConfig: () => { h.journal.push('writeMcpConfig'); return '/nonexistent/mcp.json' },
  removeLocalSessionMcpConfig: (sid: string) => { h.removedFiles.push(`mcp:${sid}`) },
  removeLocalSessionStatusUrl: (sid: string) => { h.removedFiles.push(`status-url:${sid}`) },
  getLocalSessionStatusUrlPath: (sid: string) => path.join(h.urlDir, `ccc-status-${sid}.url`),
  writeLocalSessionStatusUrl: (sid: string, url: string) => { h.urlWrites.push([sid, url]); return path.join(h.urlDir, `ccc-status-${sid}.url`) },
  noteKeptLaunchStatusLine: () => { h.journal.push('noteKeptLaunchStatusLine') },
  sessionLaunchedWithoutAppStatusLine: () => !h.keptStatusLine,
  sessionHooksDisabled: () => h.keptHooksOff,
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: (sid: string, profile: string | undefined) => { if (h.captureThrows) throw new Error('the stand-in capture failed'); h.journal.push(`captureClaudeAccount:${profile ?? 'default'}`) },
  clearClaudeAccount: () => {},
  getAccountIdentity: () => null,
  getClaudeProfileId: () => null,
  pushAccountIdentity: () => {},
  startWatchingAccountIdentity: () => {},
  stopWatchingAccountIdentity: () => {},
  getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {} }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/watchdog/watchdog-manager', () => ({
  getWatchdogManager: () => ({ startWatchdog: () => {}, stopWatchdog: () => {}, feedData: () => {}, noteRedrawTrigger: () => {}, noteResize: () => {} }),
  clampAnsiChunk: (d: string) => d,
}))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? h.settings : {}),
  getConfigDir: () => os.tmpdir(),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  isValidProfileId: () => false,
  getPrimaryProfileId: () => null,
  getProfileConfigDir: () => path.join(os.tmpdir(), 'ccc-no-such-profile'),
  setupProfileLinks: () => {},
  syncPrimaryCredentialsWithGlobal: () => {},
  backupProfileHomeToCanonical: () => {},
}))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))

const { spawnPty, killPty, writePty, holdsCodexLaunchLease, getKeptCodexConversation, isCodexPtySession, routeHookTranscriptPath } = await import('../../../src/main/pty-manager')
const { REMOVED_ACCOUNT_REFUSAL } = await import('../../../src/main/providers/claude/prepare')
const { setKeptTakeOver, holdKeptLaunch, setKeptTabSignals } = await import('../../../src/main/sessions/kept-launches')
const { setKeptScreenDoor } = await import('../../../src/main/question-watch')
// B1d: read off the module, as a plain copy of what it exports (the mock
// throws on a name it does not have), so each case fails on what it checks on
// the code before it.
const launchBindings: Record<string, unknown> = Object.fromEntries(Object.entries(await import('../../../src/main/sessions/launch-bindings')))
type Unseen = { sessionId: string; provider: 'claude' | 'codex'; hookFolder: string | null; folder: string | null }
const serveUnseen = (k: Unseen, cwd: string | undefined): unknown => (launchBindings.serveKeptLaunchUnseen as ((k: Unseen, cwd: string | undefined) => boolean) | undefined)?.(k, cwd)
const unserveUnseen = (id: string): void => { (launchBindings.unserveKeptLaunchUnseen as ((id: string) => void) | undefined)?.(id) }
const holdsCodexToken = (id: string): unknown => (launchBindings.holdsCodexGatewayToken as ((id: string) => boolean) | undefined)?.(id)
const { notIndexedSnapshot, resetIndexingGapsForTests, conversationKey } = await import('../../../src/main/logging/indexing-gaps')
const { codexFolderKey } = await import('../../../src/main/logging/codex-folder-key')

h.urlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-takeover-url-'))
/** B1d: a restored tab's configured folder, a real one (a launch's folder is resolved: resolveCwd). */
const PROJECT = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-unseen-project-'))
afterAll(() => {
  setKeptTakeOver(null)
  if (path.basename(h.urlDir).startsWith('ccc-takeover-url-')) fs.rmSync(h.urlDir, { recursive: true, force: true })
  if (path.basename(PROJECT).startsWith('ccc-unseen-project-')) fs.rmSync(PROJECT, { recursive: true, force: true })
})

const CODEX_SID = 'cx0000000000000000000008'
const CLAUDE_SID = 'cl0000000000000000000008'
const CONV = '019dd000-0003-7000-8000-00000000003c'
/** The folder the kept CLI was launched in (its conversation's own; not the configured one). */
const LAUNCH_FOLDER = path.join(os.tmpdir(), 'ccc-takeover-launch-folder')
const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]
const codexLaunch = () => ({
  lease: { release: () => {}, accountId: 'acct-b1' },
  executable: '/proven/b1/codex',
  env: { PATH: '/usr/bin', CODEX_HOME: '/res/codex-realms/b1' },
  sessionsDir: '/res/codex-realms/b1/sessions',
})
const TEARDOWN = ['unbindLaunchProvider', 'unbindLaunchTelemetry', 'unbindLaunchRegistrations']
const WATCHED = new Set(['mintCodexHooks', 'keepCodexHooks', 'bindCodexLease', 'bindCodexPane', 'bindLoggingRun', 'unbindLaunchFiles', ...TEARDOWN, 'spawn', 'recordHeldToolSession', 'gatewaySecret', 'injectHooks', 'writeSettings', 'writeMcpConfig', 'noteKeptLaunchStatusLine'])
const seen = (): string[] => h.journal.filter((n) => WATCHED.has(n) || n.startsWith('captureClaudeAccount'))
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))

/** The terminal of the kept session the stand-in helper hands over, and what reached it. */
interface KeptPty { pid: number; kills: number; writes: string[]; data: Array<(d: string) => void>; exit: Array<(e: { exitCode: number }) => void> }
let kept: KeptPty | null
/** Each take-over the stand-in helper was asked for. */
let asked: Array<{ sessionId: string; provider: string; size: { cols: number; rows: number }; account?: string | null }>

function keepFor(sessionId: string, folder: string | null = LAUNCH_FOLDER, rec: { account?: string | null; hookFolder?: string | null; at?: number; hooks?: 'holder'; afterCrash?: true; conversation?: null; run?: { since: number; full?: true; version?: string } } = {}): void {
  setKeptTakeOver((sid, provider, size, account) => {
    asked.push({ sessionId: sid, provider, size, account })
    if (sid !== sessionId) return null
    // As the manager: a launch prepared on another account takes nothing over.
    if (account !== undefined && account !== (rec.account ?? null)) return null
    const p: KeptPty = { pid: 7777, kills: 0, writes: [], data: [], exit: [] }
    kept = p
    const pty = {
      pid: p.pid, cols: size.cols, rows: size.rows, process: 'pwsh', handleFlowControl: false,
      onData: (cb: (d: string) => void) => { p.data.push(cb); return { dispose: () => {} } },
      onExit: (cb: (e: { exitCode: number }) => void) => { p.exit.push(cb); return { dispose: () => {} } },
      write: (d: string) => { p.writes.push(d) },
      resize: () => {}, clear: () => {}, pause: () => {}, resume: () => {}, kill: () => { p.kills++ },
    }
    return { pty: pty as never, kept: { conversation: rec.conversation === null ? null : CONV, account: rec.account ?? null, hookFolder: rec.hookFolder ?? null, folder, at: rec.at ?? 0, ...(rec.run ? { run: rec.run } : {}), ...(rec.hooks ? { hooks: rec.hooks } : {}) }, ...(rec.afterCrash ? { afterCrash: rec.afterCrash } : {}) }
  })
}

beforeEach(() => {
  for (const sid of [CODEX_SID, CLAUDE_SID]) { try { killPty(sid) } catch { /* none */ } }
  for (const p of h.ptys) for (const cb of [...p.exit]) cb({ exitCode: 0 })
  if (kept) for (const cb of [...kept.exit]) cb({ exitCode: 0 })
  kept = null
  asked = []
  setKeptTakeOver(null)
  h.journal.length = 0
  h.ptys.length = 0
  h.pushed.length = 0
  h.removedFiles.length = 0
  h.records.length = 0
  h.urlWrites.length = 0
  h.logOn = false
  h.mcpPort = 0
  h.runStarts.length = 0
  h.registered.length = 0
  h.reportsMoves.length = 0
  h.keptStatusLine = false
  h.keptHooksOff = false
  h.gwEnabled = true
  h.bound.length = 0
  h.rewrites.length = 0
  h.disposed.length = 0
  h.captureThrows = false
  h.recordThrows = false
  h.telemetry.length = 0
  h.hookFoldersRemoved.length = 0
  h.gwListening = true
  h.settings = {}
  h.takenOver = null
  h.paneVersions.length = 0
  h.reviews.length = 0
  h.released.length = 0
  h.unregistered.length = 0
  h.canvasRoots.length = 0
  h.codexRoots.length = 0
  h.revoked.length = 0
  h.warns.length = 0
  h.infos.length = 0
  h.rewriteFails = false
  h.tokenSet.length = 0
  resetIndexingGapsForTests()
  for (const f of fs.readdirSync(h.urlDir)) fs.rmSync(path.join(h.urlDir, f), { force: true })
})

describe('pty-manager.ts: a restored tab takes over the session an update kept running', () => {
  it('a Claude Code tab the helper keeps a session for: no spawn, no files, no gateway secret, no launch line; the record with no credential, the account capture and registrations, then its logging run', async () => {
    void TEST_DATA
    keepFor(CLAUDE_SID)
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(asked).toEqual([{ sessionId: CLAUDE_SID, provider: 'claude', size: { cols: 120, rows: 30 } }])
    // Its bindings run in Claude Code's lifecycle object (2.1.3-beta.19 section 2; its account capture shows them).
    expect(seen()).toEqual([...TEARDOWN, 'recordHeldToolSession', 'noteKeptLaunchStatusLine', 'captureClaudeAccount:default', 'bindLoggingRun'])
    expect(h.records).toEqual([[CLAUDE_SID, 'claude']])
    // No launch line, past the 300 ms a launch types it at.
    await tick(400)
    expect(kept!.writes).toEqual([])
    // The session's entry is the kept terminal: what the tab types reaches the same CLI.
    writePty(CLAUDE_SID, 'next prompt')
    expect(kept!.writes).toEqual(['next prompt'])
    // No status line address file was written by its launch: none is written now.
    expect(h.urlWrites).toEqual([])
  })

  // A kept tab sets aside a whole
  // start's seven token files (its take-over can be refused), but a take-over
  // that succeeds writes one. The other six go back to the store as soon as
  // the take-over has written it, not at the blanks' ten minutes: a restore
  // after an update (Start the rest) would otherwise make seven blanks a tab
  // instead of one. Mutations to prove these can fail: no give-back after
  // the take-over; a give-back before its status line write (before the
  // lifecycle's takeOver); a give-back at a refused take-over (its start goes
  // on as a fresh launch that writes the rest).
  it('a take-over that succeeded gives back the rest of the set its start set aside, once its own file is written, and forgets nothing', () => {
    keepFor(CLAUDE_SID)
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(h.takenOver).not.toBeNull()
    expect(h.tokenSet.filter((t) => t.startsWith('give back')), 'once').toEqual([`give back ${CLAUDE_SID}`])
    expect(h.tokenSet.filter((t) => t.startsWith('forget')), 'the session\'s mark of a start without its files is kept').toEqual([])
    expect(h.journal.indexOf('giveBackSessionTokenFiles'), 'after its status line\'s address was written').toBeGreaterThan(h.journal.indexOf('noteKeptLaunchStatusLine'))
    expect(h.journal.indexOf('giveBackSessionTokenFiles'), 'and after its bindings').toBeGreaterThan(h.journal.indexOf('captureClaudeAccount:default'))
  })

  // The beta.38 merge's follow-up (crash recovery phase 3): the take-over's own log line names the keep it took over,
  // by the kept entry's afterCrash flag, as the session helper's own line does (session-helper/manager.ts takeOverKept).
  // Mutant: one wording for every take-over: the crash case is red.
  it('its log line after an update says the last update kept the session running', () => {
    keepFor(CLAUDE_SID)
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    const line = `[pty] ${CLAUDE_SID}: took over the session the last update kept running, with no launch (conversation ${CONV})`
    expect(h.infos).toContain(line)
    expect(h.infos.filter((l) => l.includes('took over the session'))).toEqual([line])
  })

  it('its log line after a crash says the last run held the session when it did not quit, not that an update kept it', () => {
    keepFor(CLAUDE_SID, LAUNCH_FOLDER, { afterCrash: true })
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    const line = `[pty] ${CLAUDE_SID}: took over the session the last run held when it did not quit, with no launch (conversation ${CONV})`
    expect(h.infos).toContain(line)
    expect(h.infos.filter((l) => l.includes('took over the session'))).toEqual([line])
  })

  it('a take-over that is refused (the kept session runs on another account) gives nothing back: its start goes on as a fresh launch that writes the rest', () => {
    keepFor(CLAUDE_SID, LAUNCH_FOLDER, { account: 'profile-a' })
    expect(() => spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir(), profileId: 'profile-b' } as never)).toThrow(REMOVED_ACCOUNT_REFUSAL)
    expect(h.takenOver).toBeNull()
    expect(h.tokenSet.filter((t) => t.startsWith('give back'))).toEqual([])
  })

  it('a take-over whose bindings fail forgets the whole set, as a failed launch does, and gives nothing back', () => {
    keepFor(CLAUDE_SID)
    h.captureThrows = true
    expect(() => spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)).toThrow('the stand-in capture failed')
    expect(h.tokenSet.filter((t) => t.startsWith('give back'))).toEqual([])
    expect(h.tokenSet).toContain(`forget ${CLAUDE_SID}`)
  })

  it('a take-over whose bindings fail after it attached: its CLI is ended, nothing is launched in its place, what its launch left on disk goes, and the spawn fails as a launch\'s does', () => {
    keepFor(CLAUDE_SID)
    h.captureThrows = true
    expect(() => spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)).toThrow('the stand-in capture failed')
    expect(kept!.kills).toBe(1)
    expect(seen()).toEqual([...TEARDOWN, 'recordHeldToolSession', 'noteKeptLaunchStatusLine'])
    // No exit handler of this session removes them: the failure does, as a failed launch's does.
    expect(h.removedFiles).toEqual([`settings:${CLAUDE_SID}`, `mcp:${CLAUDE_SID}`, `status-url:${CLAUDE_SID}`])
  })

  it('a Codex take-over whose bindings fail before its hook file is written again: its files and its kept hook folder go', () => {
    const hookFolder = path.join(os.tmpdir(), 'codex-hooks', 'ccc-codex-hook-kept3')
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', hookFolder })
    h.recordThrows = true
    expect(() => spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)).toThrow('the stand-in record failed')
    expect(kept!.kills).toBe(1)
    expect(h.rewrites).toEqual([])
    expect(h.removedFiles).toEqual([`settings:${CODEX_SID}`, `mcp:${CODEX_SID}`, `status-url:${CODEX_SID}`])
    expect(h.hookFoldersRemoved).toEqual([hookFolder])
  })

  it('a Claude Code tab whose launch names another account than the kept session\'s (Ask each time, another account picked): asked with that account, nothing taken over, and the launch goes on as before', () => {
    keepFor(CLAUDE_SID, LAUNCH_FOLDER, { account: 'profile-a' })
    // The launch's own account rule follows (this harness sets up no account, so it refuses: no kept CLI runs on in its place).
    expect(() => spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir(), profileId: 'profile-b' } as never)).toThrow(REMOVED_ACCOUNT_REFUSAL)
    expect(asked).toEqual([{ sessionId: CLAUDE_SID, provider: 'claude', size: { cols: 120, rows: 30 }, account: 'profile-b' }])
    expect(kept).toBeNull()
    expect(seen()).not.toContain('recordHeldToolSession')
  })

  it('a Claude Code tab whose launch names the account the kept session runs on: taken over, on that account', () => {
    keepFor(CLAUDE_SID, LAUNCH_FOLDER, { account: 'profile-a' })
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir(), profileId: 'profile-a' } as never)
    expect(asked).toEqual([{ sessionId: CLAUDE_SID, provider: 'claude', size: { cols: 120, rows: 30 }, account: 'profile-a' }])
    expect(seen()).toEqual([...TEARDOWN, 'recordHeldToolSession', 'noteKeptLaunchStatusLine', 'captureClaudeAccount:profile-a', 'bindLoggingRun'])
    writePty(CLAUDE_SID, 'next prompt')
    expect(kept!.writes).toEqual(['next prompt'])
  })

  it('its logging run and transcript binding: the folder its CLI runs in and its saved conversation, from the take-over', () => {
    h.logOn = true
    keepFor(CLAUDE_SID)
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(h.runStarts).toEqual([expect.objectContaining({ sessionId: CLAUDE_SID, projectCwd: LAUNCH_FOLDER, provider: 'claude' })])
    expect(h.registered).toEqual([[CLAUDE_SID, LAUNCH_FOLDER]])
    expect(h.bound).toHaveLength(1)
    expect(h.bound[0][0]).toBe(CLAUDE_SID)
    expect(path.basename(h.bound[0][1])).toBe(`${CONV}.jsonl`)
  })

  // 2.1.3-beta.43: a kept run holds its hooks through its holder, taken while the Hooks Gateway is switched on; its status line is
  // the one its launch wrote. With neither, the conversation it was kept on is not saved (transcript-binder.ts). A settings file
  // that turns every hook off leaves it with neither.
  for (const [what, gateway, statusLine, hooksOff, reports] of [['neither', false, false, false, false], ['the Hooks Gateway on', true, false, false, true], ['the app\'s status line', false, true, false, true], ['the Hooks Gateway on and every hook turned off', true, false, true, false]] as const) {
    it(`what can report a move, said at its registration: ${what}`, () => {
      h.logOn = true
      h.gwEnabled = gateway
      h.keptStatusLine = statusLine
      h.keptHooksOff = hooksOff
      keepFor(CLAUDE_SID)
      spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
      expect(h.reportsMoves).toEqual([reports])
    })
  }

  it('a record with no folder (an earlier version\'s): the configured folder', () => {
    h.logOn = true
    keepFor(CLAUDE_SID, null)
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(h.registered).toEqual([[CLAUDE_SID, os.tmpdir()]])
  })

  it('not indexed (logging off in Settings): its conversation\'s window opens when the update let go of it, so what its CLI wrote while no app ran is in it', () => {
    h.settings = { loggingEnabled: false }
    const releasedAt = Date.now() - 60_000
    keepFor(CLAUDE_SID, LAUNCH_FOLDER, { at: releasedAt })
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(notIndexedSnapshot().conversations[conversationKey(`${CONV}.jsonl`)]).toEqual([[releasedAt, null]])
  })

  it('a Codex tab not indexed: its launch folder\'s cover window opens when the update let go of it', () => {
    h.settings = { loggingEnabled: false }
    const releasedAt = Date.now() - 60_000
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', at: releasedAt })
    spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)
    expect(notIndexedSnapshot().conversations[codexFolderKey(LAUNCH_FOLDER)]).toEqual([[releasedAt, null]])
  })

  it.each([
    ['does not say when (an earlier version\'s)', () => 0],
    ['says a time later than now (the clock was set back)', () => Date.now() + 3_600_000],
  ])('not indexed, a record that %s: its window opens at the take-over', (_what, at) => {
    h.settings = { loggingEnabled: false }
    keepFor(CLAUDE_SID, LAUNCH_FOLDER, { at: at() })
    const before = Date.now()
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    const after = Date.now()
    // The take-over's own answer, never later than now (indexing-gaps.ts also
    // clamps a window's start to now, so the window alone would not show it).
    expect(h.takenOver!.since).toBeGreaterThanOrEqual(before)
    expect(h.takenOver!.since).toBeLessThanOrEqual(after)
    const windows = notIndexedSnapshot().conversations[conversationKey(`${CONV}.jsonl`)]
    expect(windows).toHaveLength(1)
    expect(windows[0][1]).toBeNull()
    expect(windows[0][0]).toBeGreaterThanOrEqual(before)
    expect(windows[0][0]).toBeLessThanOrEqual(after)
  })

  it('its launch wrote a status line address file: written again with this run\'s address', () => {
    fs.writeFileSync(path.join(h.urlDir, `ccc-status-${CLAUDE_SID}.url`), 'http://127.0.0.1:1/status?cccSessionId=x&token=last-run')
    h.mcpPort = 19333
    keepFor(CLAUDE_SID)
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(h.urlWrites).toEqual([[CLAUDE_SID, `http://127.0.0.1:19333/status?cccSessionId=${CLAUDE_SID}&token=new-run`]])
  })

  it('held for its tab at the start, its status line address file (the last run\'s address and credential, which this run refuses) is emptied, and kept, so the take-over still writes this run\'s address into it', () => {
    fs.writeFileSync(path.join(h.urlDir, `ccc-status-${CLAUDE_SID}.url`), 'http://127.0.0.1:19333/status?cccSessionId=x&token=last-run')
    holdKeptLaunch({ sessionId: CLAUDE_SID, provider: 'claude', hookFolder: null })
    expect(h.urlWrites).toEqual([[CLAUDE_SID, '']])
    expect(h.removedFiles).toEqual([])
    h.urlWrites.length = 0
    h.mcpPort = 19333
    keepFor(CLAUDE_SID)
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(h.urlWrites).toEqual([[CLAUDE_SID, `http://127.0.0.1:19333/status?cccSessionId=${CLAUDE_SID}&token=new-run`]])
  })

  it('the status line reads an emptied address file as no address, so it sends no request (it writes its status file); the last run\'s address it would send as it is', async () => {
    const { SHIM_STATUS_URL_JS } = await import('../../../src/main/providers/claude/statusline-gather')
    const file = path.join(h.urlDir, `ccc-status-${CLAUDE_SID}.url`)
    const addressRead = (): string => new Function('fs', 'process', `${SHIM_STATUS_URL_JS}\nreturn statusUrl;`)(fs, { argv: ['node', 'bridge.js', CLAUDE_SID, file], env: {} }) as string
    fs.writeFileSync(file, 'http://127.0.0.1:19333/status?cccSessionId=x&token=last-run')
    expect(addressRead()).toBe('http://127.0.0.1:19333/status?cccSessionId=x&token=last-run')
    fs.writeFileSync(file, '')
    expect(addressRead()).toBe('')
  })

  it('held for its tab, a session whose launch wrote no status line address file: nothing written', () => {
    holdKeptLaunch({ sessionId: CODEX_SID, provider: 'codex', hookFolder: null })
    expect(h.urlWrites).toEqual([])
    expect(h.removedFiles).toEqual([])
  })

  it('its own exit ends it as a launch\'s exit does: its files once, then the teardown\'s three parts', () => {
    keepFor(CLAUDE_SID)
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    h.journal.length = 0
    for (const cb of [...kept!.exit]) cb({ exitCode: 0 })
    expect(seen()).toEqual(['unbindLaunchFiles', ...TEARDOWN])
    expect(h.removedFiles).toEqual([`settings:${CLAUDE_SID}`, `mcp:${CLAUDE_SID}`, `status-url:${CLAUDE_SID}`])
  })

  it('a Claude Code tab the helper keeps nothing for: asked, then launched as before', () => {
    keepFor('cl0000000000000000000099')
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(asked.map((a) => a.sessionId)).toEqual([CLAUDE_SID])
    expect(seen()).toEqual([...TEARDOWN, 'spawn', 'captureClaudeAccount:default', 'writeSettings', 'gatewaySecret', 'injectHooks', 'writeMcpConfig', 'bindLoggingRun'])
  })

  it('a Codex tab the helper keeps a session for (B1.2), on the account its launch is prepared on: no spawn, no new hook folder; its kept hook file written again with this run\'s port and a new token, its lease, its conversation and its telemetry by the saved conversation; its exit removes the kept folder', () => {
    const hookFolder = path.join(os.tmpdir(), 'codex-hooks', 'ccc-codex-hook-kept1')
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', hookFolder })
    const launch = codexLaunch()
    spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: launch } as never)
    expect(asked).toEqual([{ sessionId: CODEX_SID, provider: 'codex', size: { cols: 120, rows: 30 }, account: 'acct-b1' }])
    // No spawn, no hook folder of a launch (mintCodexHooks), no command built (keepCodexHooks).
    expect(seen()).toEqual([...TEARDOWN, 'recordHeldToolSession', 'gatewaySecret', 'bindLoggingRun'])
    expect(h.records).toEqual([[CODEX_SID, 'codex']])
    expect(h.rewrites).toEqual([[hookFolder, CODEX_SID, 51234, '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60']])
    expect(h.hookFoldersRemoved).toEqual([]) // written again: its folder stays for the CLI's hooks
    expect(holdsCodexLaunchLease(CODEX_SID, launch.lease as never)).toBe(true)
    expect(getKeptCodexConversation(CODEX_SID)).toEqual({ uuid: CONV, cwd: LAUNCH_FOLDER })
    expect(h.telemetry).toEqual([expect.objectContaining({ cwd: LAUNCH_FOLDER, sessionsDir: launch.sessionsDir, resumeId: CONV })])
    // The session's entry is the kept terminal.
    writePty(CODEX_SID, 'next prompt')
    expect(kept!.writes).toEqual(['next prompt'])
    // Its own exit: the rewritten hook file's folder goes with the session's resources.
    for (const cb of [...kept!.exit]) cb({ exitCode: 0 })
    expect(h.disposed).toEqual([hookFolder])
  })

  it('a Codex tab whose kept session has no hook folder: nothing written, no token minted', () => {
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1' })
    spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)
    expect(seen()).toEqual([...TEARDOWN, 'recordHeldToolSession', 'bindLoggingRun'])
    expect(h.rewrites).toEqual([])
    expect(h.hookFoldersRemoved).toEqual([]) // written again: its folder stays for the CLI's hooks
  })

  it('a Codex tab whose kept hook file is not written again (the Hooks gateway not listening): no rewrite, no token, and its kept folder goes now', () => {
    const hookFolder = path.join(os.tmpdir(), 'codex-hooks', 'ccc-codex-hook-kept2')
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', hookFolder })
    h.gwListening = false
    spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)
    expect(seen()).toEqual([...TEARDOWN, 'recordHeldToolSession', 'bindLoggingRun'])
    expect(h.rewrites).toEqual([])
    // Its file names the last run's port and token: the folder is handed to the provider to remove.
    expect(h.hookFoldersRemoved).toEqual([hookFolder])
  })

  it('2.1.3-beta.18 (ADR-030 S12): a Codex tab whose kept session sent its hook events through its holder (its record\'s mark): its hook file is not written again and no token is minted, its kept folder goes now, and its own hooks still name its transcript to it', () => {
    const hookFolder = path.join(os.tmpdir(), 'codex-hooks', 'ccc-codex-hook-kept3')
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', hookFolder, hooks: 'holder' })
    spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)
    // No gatewaySecret: nothing minted, nothing written (the Hooks gateway is listening).
    expect(seen()).toEqual([...TEARDOWN, 'recordHeldToolSession', 'bindLoggingRun'])
    expect(h.rewrites).toEqual([])
    expect(h.hookFoldersRemoved).toEqual([hookFolder])
    // Its hook events come through its holder, so its launch counts as hooked:
    // a transcript its hook names is read by its own watch (here a stand-in
    // with no reading, which says so once), never by a Claude sink.
    const sinks = { attribute: vi.fn(), bind: vi.fn() }
    routeHookTranscriptPath(CODEX_SID, path.join(LAUNCH_FOLDER, 'rollout-held.jsonl'), sinks)
    expect(sinks.attribute).not.toHaveBeenCalled()
    expect(sinks.bind).not.toHaveBeenCalled()
    expect(h.warns.filter((w) => w.includes(`Codex session ${CODEX_SID}: a hook named a transcript`))).toHaveLength(1)
  })

  it('a Codex tab whose launch is prepared on another account: asked with that account, then launched as before', () => {
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-other' })
    spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)
    expect(asked.map((a) => a.account)).toEqual(['acct-b1'])
    expect(seen()).toEqual([...TEARDOWN, 'mintCodexHooks', 'gatewaySecret', 'keepCodexHooks', 'bindCodexLease', 'spawn', 'bindCodexPane', 'bindLoggingRun'])
    // Its conversation's bindings, the Codex lifecycle object's bind (2.1.3-beta.19 section 2): its telemetry.
    expect(h.telemetry).toHaveLength(1)
  })
})

// S2.7, second part: a run, its tab's record and its run part each name the provider the run is: the run's agent, the
// record's launch provider and the part's id agree, after a launch's adoption and after a take-over's, for either
// provider (each provider's part is made by its own launch's bind).
// #871: a session an earlier version started has a record with no run start, so nothing says what mode it is in until Codex
// writes a line. The tab is told so as it takes the session over, rather than left to read as started.
// A start for a new conversation: what main kept of the tab's conversation
// goes where the start becomes a run of a new process, and nowhere else.
describe('a start for a new conversation lets go of the kept one only where a new process runs', () => {
  const told: string[] = []
  beforeEach(async () => {
    const { onFreshStart } = await import('../../../src/main/fresh-conversation')
    onFreshStart(tellTold)
    told.length = 0
  })
  const tellTold = (id: string): void => { told.push(id) }
  const start = (extra: Record<string, unknown> = {}): void => spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir(), freshConversation: true, ...extra } as never)

  it('a new process: once', () => {
    keepFor('cl0000000000000000000099')
    start()
    expect(h.journal).toContain('spawn')
    expect(told).toEqual([CLAUDE_SID])
  })

  it('a session the helper kept, taken over, keeps its conversation', () => {
    keepFor(CLAUDE_SID)
    start()
    expect(h.takenOver).not.toBeNull()
    expect(told).toEqual([])
  })

  it('a start that starts nothing keeps it', () => {
    keepFor(CLAUDE_SID, LAUNCH_FOLDER, { account: 'profile-a' })
    expect(() => start({ profileId: 'profile-b' })).toThrow(REMOVED_ACCOUNT_REFUSAL)
    expect(told).toEqual([])
  })
})

describe('a Codex take-over of a session whose record names no run start', () => {
  const recording = () => {
    const sent: Array<[string, unknown]> = []
    const win = { isDestroyed: () => false, webContents: { send: (channel: string, data: unknown) => { sent.push([channel, data]) } } } as unknown as Parameters<typeof spawnPty>[0]
    return { win, status: () => sent.filter(([channel]) => channel === 'statusline:update').map(([, data]) => data) }
  }
  const start = (win: Parameters<typeof spawnPty>[0]) => spawnPty(win, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)
  it.each([['with its conversation', undefined], ['with no conversation in the record', null]] as const)('%s: the first thing the tab hears is that its mode is not known, in the turn of the take-over', (_name, conversation) => {
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', ...(conversation === null ? { conversation } : {}) })
    const tab = recording()
    start(tab.win)
    expect(h.takenOver).not.toBeNull()
    expect(tab.status()).toEqual([{ sessionId: CODEX_SID, rights: { unknown: true } }])
  })

  // The submit rule asks the run screen for the version its run was started with (#881).
  it('a take-over opens the run screen with the version the record names', () => {
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', run: { since: 5, version: '0.157.1' } })
    start(recording().win)
    expect(h.paneVersions).toEqual(['0.157.1'])
  })

  it('a launch here opens the run screen with the version discovery proved of its program', () => {
    start(recording().win)
    expect(h.takenOver).toBeNull()
    expect(h.paneVersions).toEqual(['0.179.0'])
  })

  it('a record that names the version its run was started with keeps it for the next take-over', async () => {
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', run: { since: 5, version: '0.179.0' } })
    start(recording().win)
    const dir = await import('../../../src/main/sessions/session-directory')
    expect((dir.partOf(CODEX_SID)?.part as { rights?: unknown }).rights).toEqual({ since: 5, version: '0.179.0' })
  })

  it('a record that names its run start says nothing of the kind, and nor does a launch this app makes', () => {
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', run: { since: 5 } })
    const taken = recording()
    start(taken.win)
    expect(h.takenOver).not.toBeNull()
    expect(taken.status()).toEqual([])
    killPty(CODEX_SID)
    for (const cb of [...kept!.exit]) cb({ exitCode: 0 })
    setKeptTakeOver(null)
    const launched = recording()
    start(launched.win)
    expect(h.takenOver).toBeNull()
    expect(launched.status()).toEqual([])
  })
})

// #871: what a kept session's screen shows is asked for once its take-over stands, for either assistant.
describe('a take-over asks for the session\'s screen to be read', () => {
  const codex = () => ({ cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() })
  afterAll(() => { setKeptScreenDoor(null) })

  it.each([['Claude Code', CLAUDE_SID, () => ({ cwd: os.tmpdir() }), undefined], ['Codex', CODEX_SID, codex, 'acct-b1']] as const)('%s: once, after the take-over stands; a launch of this app asks for none', (_name, sid, options, account) => {
    const asked: string[] = []
    setKeptScreenDoor((id) => { asked.push(id) })
    keepFor(sid, LAUNCH_FOLDER, account ? { account } : {})
    spawnPty(fakeWin, sid, options() as never)
    expect(h.takenOver).not.toBeNull()
    expect(asked).toEqual([sid])
    killPty(sid)
    for (const cb of [...kept!.exit]) cb({ exitCode: 0 })
    setKeptTakeOver(null)
    spawnPty(fakeWin, sid, options() as never)
    expect(h.takenOver).toBeNull()
    expect(asked).toEqual([sid])
  })

  it('a door that throws does not fail the take-over', () => {
    setKeptScreenDoor(() => { throw new Error('the stand-in door failed') })
    keepFor(CLAUDE_SID)
    expect(() => spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)).not.toThrow()
    expect(h.takenOver).not.toBeNull()
  })
})

describe('one provider, named three ways: the run\'s agent, the record\'s launch provider and the run part\'s id agree', () => {
  const named = async (sid: string): Promise<Array<string | null>> => {
    const dir = await import('../../../src/main/sessions/session-directory')
    return [dir.currentRun(sid)?.agent ?? null, dir.launchProviderOf(sid), dir.partOf(sid)?.id ?? null]
  }

  it('the default provider: a launch adopted, then a take-over of its tab', async () => {
    keepFor('cl0000000000000000000099')
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(kept).toBeNull()
    expect(await named(CLAUDE_SID)).toEqual(['claude', 'claude', 'claude'])
    keepFor(CLAUDE_SID)
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(kept).not.toBeNull()
    expect(await named(CLAUDE_SID)).toEqual(['claude', 'claude', 'claude'])
  })

  it('the second provider: a launch adopted, then a take-over of its tab', async () => {
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-other' })
    spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)
    expect(kept).toBeNull()
    expect(await named(CODEX_SID)).toEqual(['codex', 'codex', 'codex'])
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1' })
    spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)
    expect(kept).not.toBeNull()
    expect(await named(CODEX_SID)).toEqual(['codex', 'codex', 'codex'])
  })
})

/**
 * B1d (review:B1c findings 1 and 2): while its restored
 * tab is not shown, the session kept for it is served its Conductor tool
 * calls (serveKeptLaunchUnseen): the tool host's record and the review and
 * canvas registrations, by its provider's lifecycle object, and a Codex
 * session's hook file written again with a new token so its hook events reach
 * this run; nothing of its account, telemetry, logging run or conversation.
 * The take-over's own teardown clears it and binds again; a session kept no
 * longer is unbound (unserveKeptLaunchUnseen), unless a launch of its tab has
 * cleared that already. The manager's half: session-helper-take-over.test.ts.
 */
describe('B1d: a session kept for a restored tab not shown, served its Conductor tools', () => {
  const SECRET = '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60'
  const hookFolder = path.join(os.tmpdir(), 'codex-hooks', 'ccc-codex-hook-unseen1')
  const claudeKept = (): Unseen => ({ sessionId: CLAUDE_SID, provider: 'claude', hookFolder: null, folder: LAUNCH_FOLDER })
  const codexKept = (): Unseen => ({ sessionId: CODEX_SID, provider: 'codex', hookFolder, folder: LAUNCH_FOLDER })
  // The tab's launch, in the folder the other cases launch in (this harness stands in no canvas skills).
  const codexSpawn = { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' } }

  it('a Claude Code session, the tool host serving: the tool host\'s record with no credential, codex_review from the folder its CLI runs in, the canvas root from its tab\'s folder; no account capture, telemetry, logging run or spawn; kept no longer, what it bound goes', () => {
    h.mcpPort = 19333
    expect(serveUnseen(claudeKept(), PROJECT)).toBe(true)
    expect(h.records).toEqual([[CLAUDE_SID, 'claude']])
    expect(h.reviews).toEqual([['codex_review', CLAUDE_SID, LAUNCH_FOLDER]])
    expect(h.canvasRoots).toEqual([[CLAUDE_SID, PROJECT]])
    expect(seen()).toEqual(['recordHeldToolSession'])
    expect(h.journal.filter((n) => n.startsWith('captureClaudeAccount'))).toEqual([])
    expect(h.telemetry).toEqual([])
    expect(h.runStarts).toEqual([])
    unserveUnseen(CLAUDE_SID)
    expect(h.released).toEqual([CLAUDE_SID])
    expect(h.revoked).toEqual([CLAUDE_SID])
  })

  it('the tool host not serving: not served, and nothing is bound', () => {
    h.mcpPort = 0
    expect(serveUnseen(claudeKept(), PROJECT)).toBe(false)
    expect(serveUnseen(codexKept(), PROJECT)).toBe(false)
    expect(h.records).toEqual([])
    expect(h.reviews).toEqual([])
    expect(h.canvasRoots).toEqual([])
    expect(h.rewrites).toEqual([])
    expect(holdsCodexToken(CODEX_SID)).toBe(false)
  })

  it('finding 2, a Codex session with a kept hook folder: its hook file written again with this run\'s port and a new token, so its hook events reach this run as Codex\'s; no transcript is claimed from them; shown, the take-over\'s teardown keeps the folder, and the take-over writes the file again with its own token over that one (B1e: not dropped first, which would drop the events the gateway holds for the tab)', () => {
    h.mcpPort = 19333
    expect(serveUnseen(codexKept(), PROJECT)).toBe(true)
    expect(h.records).toEqual([[CODEX_SID, 'codex']])
    expect(h.rewrites).toEqual([[hookFolder, CODEX_SID, 51234, SECRET]])
    expect(holdsCodexToken(CODEX_SID)).toBe(true)
    expect(isCodexPtySession(CODEX_SID)).toBe(false)
    expect(h.reviews).toEqual([['claude_review', CODEX_SID, PROJECT]])
    expect(h.codexRoots.map(([sid, cwd]) => [sid, cwd])).toEqual([[CODEX_SID, PROJECT]])
    expect(h.telemetry).toEqual([])
    // A hook naming its transcript: Codex's (no Claude sink), and not taken (its launch is not marked hooked).
    const sinks = { attribute: vi.fn(), bind: vi.fn() }
    routeHookTranscriptPath(CODEX_SID, path.join(LAUNCH_FOLDER, 'rollout-unseen.jsonl'), sinks)
    expect(sinks.attribute).not.toHaveBeenCalled()
    expect(sinks.bind).not.toHaveBeenCalled()
    expect(h.warns.filter((w) => w.includes('a hook named a transcript'))).toEqual([])
    // Its tab shown: the take-over.
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', hookFolder })
    spawnPty(fakeWin, CODEX_SID, { ...codexSpawn, codexLaunch: codexLaunch() } as never)
    expect(h.unregistered).toEqual([])
    expect(h.disposed).toEqual([])
    expect(h.hookFoldersRemoved).toEqual([])
    expect(h.rewrites).toHaveLength(2)
    expect(holdsCodexToken(CODEX_SID)).toBe(true)
  })

  it('a Codex session whose hook file is not written again: no token is left for it, and its tools are served all the same', () => {
    h.mcpPort = 19333
    h.rewriteFails = true
    expect(serveUnseen(codexKept(), PROJECT)).toBe(true)
    expect(h.journal).toContain('gatewaySecret')
    expect(h.rewrites).toEqual([])
    expect(holdsCodexToken(CODEX_SID)).toBe(false)
    expect(h.unregistered).toEqual([CODEX_SID])
    expect(h.records).toEqual([[CODEX_SID, 'codex']])
    unserveUnseen(CODEX_SID)
  })

  it('2.1.3-beta.18 (ADR-030 S12): a Codex session whose hook events go through its holder (its record\'s mark): its hook file is not written again and no token is minted (its keeper takes its events); its tools are served all the same', () => {
    h.mcpPort = 19333
    try {
      expect(serveUnseen({ ...codexKept(), hooks: 'holder' } as Unseen, PROJECT)).toBe(true)
      expect(h.journal).not.toContain('gatewaySecret')
      expect(h.rewrites).toEqual([])
      expect(holdsCodexToken(CODEX_SID)).toBe(false)
      expect(h.records).toEqual([[CODEX_SID, 'codex']])
      expect(h.codexRoots.map(([sid, cwd]) => [sid, cwd])).toEqual([[CODEX_SID, PROJECT]])
    } finally {
      // What it bound goes whatever failed above, so the next case starts clean.
      unserveUnseen(CODEX_SID)
    }
  })

  it('kept no longer (its tab closed, its CLI ended, the limit, a quit): its registrations and its token go, once', () => {
    h.mcpPort = 19333
    serveUnseen(codexKept(), PROJECT)
    unserveUnseen(CODEX_SID)
    expect(h.released).toEqual([CODEX_SID])
    expect(h.revoked).toEqual([CODEX_SID])
    expect(h.unregistered).toEqual([CODEX_SID])
    expect(holdsCodexToken(CODEX_SID)).toBe(false)
    unserveUnseen(CODEX_SID)
    expect(h.released).toEqual([CODEX_SID])
  })

  it('its tab starts a new CLI instead (the kept session is on another account): that launch\'s teardown clears what serving bound, so ending the kept session after it leaves the new launch\'s MCP record and gateway token alone', () => {
    h.mcpPort = 19333
    serveUnseen(codexKept(), PROJECT)
    // The launch with the tools off, as the other launch cases run (this harness stands in no canvas skills).
    h.mcpPort = 0
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-other' })
    spawnPty(fakeWin, CODEX_SID, { ...codexSpawn, codexLaunch: codexLaunch() } as never)
    expect(seen()).toContain('spawn')
    expect(holdsCodexToken(CODEX_SID)).toBe(true)
    const before = { released: h.released.length, unregistered: h.unregistered.length, revoked: h.revoked.length }
    // The manager ends the kept session as the new CLI starts (spawnAgent), and unserves it.
    unserveUnseen(CODEX_SID)
    expect({ released: h.released.length, unregistered: h.unregistered.length, revoked: h.revoked.length }).toEqual(before)
    expect(holdsCodexToken(CODEX_SID)).toBe(true)
  })
})

/**
 * B1e (vm:B1d's notes 3 and 4). (1) A transcript named for
 * a session the helper keeps for its tab, before its take-over (a hook event
 * its keeper took while the tab was not shown, or a status its status line
 * wrote to its status file, both through routeHookTranscriptPath), binds
 * nothing: no conversation noted, no account attribution, no transcript
 * binder; the take-over binds its logging run and transcript first, as
 * before, and what follows binds. (2) A Codex session served while its tab was
 * not shown keeps its gateway token through the kill before its take-over
 * (unregistering it is what drops the events the Hooks gateway took for the
 * tab), and the take-over writes its own over it; any other end drops it,
 * before a launch in its place mints its own. The manager's half:
 * session-helper-take-over.test.ts.
 */
describe('B1e: what a session kept for its tab says before its take-over', () => {
  const hookFolder = path.join(os.tmpdir(), 'codex-hooks', 'ccc-codex-hook-unseen2')
  const codexKept = (): Unseen => ({ sessionId: CODEX_SID, provider: 'codex', hookFolder, folder: LAUNCH_FOLDER })
  const codexSpawn = { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' } }

  it('gap 1: a transcript a Claude Code session kept for its tab names (its hook event while the tab is not shown, or its status line\'s file) binds nothing before its take-over: no conversation noted, no account attribution, no transcript binder, no logging run; taken over, the next one binds as before', () => {
    const waiting = new Set([CLAUDE_SID])
    setKeptTabSignals({ restored: () => {}, shown: () => {}, closed: () => {}, waits: (id: string) => waiting.has(id) } as never)
    try {
      h.logOn = true
      const transcript = path.join(os.tmpdir(), 'projects', 'C--work-app', `${CONV}.jsonl`)
      const sinks = { attribute: vi.fn(), bind: vi.fn() }
      routeHookTranscriptPath(CLAUDE_SID, transcript, sinks)
      expect(sinks.attribute).not.toHaveBeenCalled()
      expect(sinks.bind).not.toHaveBeenCalled()
      expect(h.bound).toEqual([])
      expect(h.registered).toEqual([])
      expect(h.runStarts).toEqual([])
      // Its tab shown: the take-over, after which the manager keeps it for its tab no longer.
      keepFor(CLAUDE_SID)
      spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
      waiting.delete(CLAUDE_SID)
      expect(h.runStarts).toHaveLength(1)
      routeHookTranscriptPath(CLAUDE_SID, transcript, sinks)
      expect(sinks.attribute).toHaveBeenCalledWith(CLAUDE_SID, transcript)
      expect(sinks.bind).toHaveBeenCalledWith(CLAUDE_SID, transcript)
    } finally {
      setKeptTabSignals(null)
    }
  })

  it('gap 1: a session no tab waits for (a launch\'s, or none) routes as before', () => {
    setKeptTabSignals({ restored: () => {}, shown: () => {}, closed: () => {}, waits: () => false } as never)
    try {
      const transcript = path.join(os.tmpdir(), 'projects', 'C--work-app', `${CONV}.jsonl`)
      const sinks = { attribute: vi.fn(), bind: vi.fn() }
      routeHookTranscriptPath(CLAUDE_SID, transcript, sinks)
      expect(sinks.attribute).toHaveBeenCalledWith(CLAUDE_SID, transcript)
      expect(sinks.bind).toHaveBeenCalledWith(CLAUDE_SID, transcript)
    } finally {
      setKeptTabSignals(null)
    }
  })

  it('gap 2, a Codex session served while its tab is not shown, then taken over: the kill before the take-over leaves its token, so the events the Hooks gateway holds for the tab stay; the take-over writes its own over it, and its own exit drops that one', () => {
    h.mcpPort = 19333
    expect(serveUnseen(codexKept(), PROJECT)).toBe(true)
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', hookFolder })
    spawnPty(fakeWin, CODEX_SID, { ...codexSpawn, codexLaunch: codexLaunch() } as never)
    expect(h.unregistered).toEqual([])
    expect(h.rewrites).toHaveLength(2)
    expect(holdsCodexToken(CODEX_SID)).toBe(true)
    for (const cb of [...kept!.exit]) cb({ exitCode: 0 })
    expect(h.unregistered).toEqual([CODEX_SID])
  })

  it('gap 2, a Codex session served, then taken over while the Hooks gateway is not listening: no token is written again, so the one it was served with goes too', () => {
    h.mcpPort = 19333
    serveUnseen(codexKept(), PROJECT)
    h.gwListening = false
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1', hookFolder })
    spawnPty(fakeWin, CODEX_SID, { ...codexSpawn, codexLaunch: codexLaunch() } as never)
    expect(h.rewrites).toHaveLength(1)
    expect(h.unregistered).toEqual([CODEX_SID])
    expect(holdsCodexToken(CODEX_SID)).toBe(false)
  })

  it('gap 2, a Codex session served, then its tab\'s launch prepared on another account (no take-over): the token it was served with, and the events the gateway holds for it, go before that launch mints its own, which stays', () => {
    h.mcpPort = 19333
    serveUnseen(codexKept(), PROJECT)
    h.mcpPort = 0
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-other' })
    spawnPty(fakeWin, CODEX_SID, { ...codexSpawn, codexLaunch: codexLaunch() } as never)
    expect(h.unregistered).toEqual([CODEX_SID])
    expect(h.journal.indexOf('gatewayUnregister')).toBeLessThan(h.journal.indexOf('mintCodexHooks'))
    expect(holdsCodexToken(CODEX_SID)).toBe(true)
    unserveUnseen(CODEX_SID)
    expect(h.unregistered).toEqual([CODEX_SID])
    expect(holdsCodexToken(CODEX_SID)).toBe(true)
  })

  it('a Codex session served, then its tab closed (pty:kill: the kill, then the close of the session kept for it): its token goes, and nothing marks the closed tab as a Codex one', () => {
    h.mcpPort = 19333
    serveUnseen(codexKept(), PROJECT)
    killPty(CODEX_SID, { reason: 'close' })
    unserveUnseen(CODEX_SID)
    expect(h.unregistered).toEqual([CODEX_SID])
    expect(holdsCodexToken(CODEX_SID)).toBe(false)
  })
})

// #877: what a tab's card showed is there after an update. A status line posts to the app and writes its file only when that fails, so a session that is
// let go to be kept (idle, and saying nothing until it is used) has no file of its own to read.
const { setKeptLaunchCheck } = await import('../../../src/main/sessions/kept-launches')
const { deliverStatus } = await import('../../../src/main/session-signals/status')
describe('the card\'s status over an update', () => {
  const STATUS = path.join(os.tmpdir(), 'status')
  const fileOf = (id: string): string => path.join(STATUS, `${id}.json`)
  const sent: Array<Record<string, unknown>> = []
  const win = { isDestroyed: () => false, webContents: { send: (channel: string, data: Record<string, unknown>) => { if (channel === 'statusline:update') sent.push(data) } } } as unknown as Parameters<typeof spawnPty>[0]
  const later = new Date(Date.now() + 3 * 3600_000).toISOString()
  const before = new Date(Date.now() - 3600_000).toISOString()
  const status = (extra: Record<string, unknown> = {}) => ({ sessionId: CLAUDE_SID, model: 'Opus', contextUsedPercent: 42, rateLimitCurrent: 30, rateLimitCurrentResets: later, ...extra })
  let waiting = false
  beforeEach(() => {
    fs.mkdirSync(STATUS, { recursive: true })
    fs.rmSync(fileOf(CLAUDE_SID), { force: true })
    sent.length = 0
    waiting = false
    setKeptTabSignals({ restored: () => {}, shown: () => {}, closed: () => {}, waits: () => waiting })
  })
  afterAll(() => {
    setKeptTabSignals(null)
    fs.rmSync(fileOf(CLAUDE_SID), { force: true })
  })

  /** The run before the update: a launch, its status delivered, then the update lets go of the session (its kill walks the release table). */
  const oldRun = async (data: Record<string, unknown>): Promise<void> => {
    spawnPty(win, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    deliverStatus(data as never, () => win as never)
    setKeptLaunchCheck((id) => id === CLAUDE_SID)
    killPty(CLAUDE_SID, { reason: 'quit' })
    // Its terminal's end is reported while the update is still on, as it is before the app goes.
    for (const p of h.ptys) for (const cb of [...p.exit]) cb({ exitCode: 0 })
    setKeptLaunchCheck(null)
    sent.length = 0
  }
  /** The new run: the restored tab starts and takes the kept session over. Its file is read after this returns. */
  const takeOver = (): void => {
    keepFor(CLAUDE_SID)
    waiting = true
    spawnPty(win, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    waiting = false
    expect(h.takenOver).not.toBeNull()
  }
  /** The take-over has sent the card its status. */
  const shownOnce = (): Promise<unknown> => vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 5000 })

  it('is there at the take-over, with no click and no new status, each window with the time it was read', async () => {
    const from = Date.now()
    await oldRun(status())
    takeOver()
    await shownOnce()
    // Read once: nothing of this update is there for a later take-over to show again.
    expect(fs.existsSync(fileOf(CLAUDE_SID))).toBe(false)
    expect(sent[0]).toMatchObject({ sessionId: CLAUDE_SID, model: 'Opus', contextUsedPercent: 42, rateLimitCurrent: 30, rateLimitCurrentResets: later })
    expect(sent[0].rateLimitsAt as number).toBeGreaterThanOrEqual(from)
    expect(sent[0].rateLimitsAt as number).toBeLessThanOrEqual(Date.now())
  })

  it('a newer status the CLI wrote while the app was away is the one shown', async () => {
    await oldRun(status())
    fs.writeFileSync(fileOf(CLAUDE_SID), JSON.stringify(status({ contextUsedPercent: 61, timestamp: Date.now() })))
    takeOver()
    await shownOnce()
    expect(sent[0]).toMatchObject({ contextUsedPercent: 61 })
  })

  it('a window past its reset, and the name and transcript of the run before, are not shown again', async () => {
    await oldRun(status({
      rateLimitCurrentResets: before,
      rateLimitWeekly: 12,
      rateLimitWeeklyResets: later,
      usageBuckets: [{ key: '5h', label: '5h', percent: 30, resetsAt: before }, { key: 'weekly', label: 'Week', percent: 12, resetsAt: later }],
      sessionName: 'an earlier name',
      transcriptPath: path.join(os.tmpdir(), 'x.jsonl'),
    }))
    takeOver()
    await shownOnce()
    expect(sent[0]).toMatchObject({ rateLimitWeekly: 12, contextUsedPercent: 42 })
    expect(sent[0]).not.toHaveProperty('rateLimitCurrent')
    expect(sent[0]).not.toHaveProperty('rateLimitCurrentResets')
    expect((sent[0].usageBuckets as Array<{ key: string }>).map((b) => b.key)).toEqual(['weekly'])
    expect(sent[0]).not.toHaveProperty('sessionName')
    expect(sent[0]).not.toHaveProperty('transcriptPath')
  })

  it('a newer status that reaches the tab before the file is read is the only one shown', async () => {
    await oldRun(status())
    takeOver()
    deliverStatus(status({ contextUsedPercent: 77 }) as never, () => win as never)
    // The file has been read by now, so an older one would have followed.
    await vi.waitFor(() => expect(fs.existsSync(fileOf(CLAUDE_SID))).toBe(false), { timeout: 5000 })
    await tick(60)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ contextUsedPercent: 77 })
  })

  it('nothing is shown once the process taken over is no longer the tab\'s own: a Restart lands while the file is read', async () => {
    await oldRun(status())
    let restarted = false
    const read = fs.promises.readFile.bind(fs.promises) as (...a: unknown[]) => Promise<string>
    const spy = vi.spyOn(fs.promises, 'readFile').mockImplementation((async (...a: unknown[]) => {
      const text = await read(...a)
      if (String(a[0]).endsWith(`${CLAUDE_SID}.taken.json`)) { killPty(CLAUDE_SID, { reason: 'restart' }); restarted = true }
      return text
    }) as never)
    try {
      takeOver()
      await vi.waitFor(() => expect(restarted).toBe(true), { timeout: 5000 })
      await tick(60)
    } finally {
      spy.mockRestore()
    }
    expect(sent).toHaveLength(0)
  })

  it('is kept through a second update when nothing new was said after the first', async () => {
    await oldRun(status())
    takeOver()
    await shownOnce()
    setKeptLaunchCheck((id) => id === CLAUDE_SID)
    killPty(CLAUDE_SID, { reason: 'quit' })
    for (const cb of [...kept!.exit]) cb({ exitCode: 0 })
    setKeptLaunchCheck(null)
    sent.length = 0
    takeOver()
    await shownOnce()
    expect(sent[0]).toMatchObject({ contextUsedPercent: 42 })
  })

  it('a session that really ends leaves no file and nothing to show', async () => {
    spawnPty(win, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    deliverStatus(status() as never, () => win as never)
    killPty(CLAUDE_SID, { reason: 'close' })
    for (const p of h.ptys) for (const cb of [...p.exit]) cb({ exitCode: 0 })
    expect(fs.existsSync(fileOf(CLAUDE_SID))).toBe(false)
    sent.length = 0
    takeOver()
    // Nothing is to come, so there is nothing to wait for but a while.
    await tick(60)
    expect(sent).toHaveLength(0)
  })
})

// #906 (public): an app update's take-over runs the same CLI on, so it is no new run of it: what that session waits on stays
// through it (the mark a finished turn armed, a question that waits). A real new launch lets go of all of it, as a
// Restart and a close do. A session on another machine that comes back to its helper is the same session too.
describe('what a session waits on stays where its run goes on, and goes where a new one starts', () => {
  type Timer = { cb: () => void; cleared: boolean }
  let timers: Timer[] = []
  let attention: typeof import('../../../src/main/attention-source')
  let state: typeof import('../../../src/main/attention-state')
  let facts: Record<'claude' | 'codex', import('../../../src/main/attention-source').AttentionFacts>
  beforeEach(async () => {
    attention = await import('../../../src/main/attention-source')
    state = await import('../../../src/main/attention-state')
    const { CodexProvider } = await import('../../../src/main/providers/codex')
    const { ClaudeProvider } = await import('../../../src/main/providers/claude')
    facts = { claude: new ClaudeProvider(), codex: new CodexProvider() }
    attention._resetAttentionSourceForTest()
    timers = []
    h.pushed.length = 0
  })

  const event = (sid: string, assistant: 'claude' | 'codex', name: string, payload: Record<string, unknown> = {}): void => {
    attention.routeAttentionEvent({ sessionId: sid, event: name, payload, ts: 0 }, {
      assistantOf: () => facts[assistant],
      push: (id, waits) => { h.pushed.push([id, waits]) },
      setTimer: (cb) => { const t = { cb, cleared: false }; timers.push(t); return t as unknown as ReturnType<typeof setTimeout> },
      clearTimer: (t) => { (t as unknown as Timer).cleared = true },
    })
  }
  /** The wait after the turn's end passes. */
  const waitPasses = (): void => { for (const t of timers.splice(0)) if (!t.cleared) t.cb() }
  const codexStart = (): void => spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)
  const remoteStart = (sid: string, extra: Record<string, unknown>): void => spawnPty(fakeWin, sid, { ssh: { host: 'host.example', port: 22, username: 'someone', remotePath: '~' }, ...extra } as never)
  /** The kept session, as the start that kept it says it until its take-over (kept-launches.ts keptForItsTab). */
  const keptNow = (sid: string): void => setKeptTabSignals({ waits: (id: string) => id === sid && h.takenOver === null, shown: () => {}, closed: () => {} } as never)
  afterEach(() => setKeptTabSignals(null))

  it('a turn that ended while the app updated: the take-over keeps the armed mark, and it is raised after its wait', () => {
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1' })
    keptNow(CODEX_SID)
    event(CODEX_SID, 'codex', 'Stop')
    codexStart()
    expect(h.takenOver, 'taken over').not.toBeNull()
    waitPasses()
    expect(h.pushed).toEqual([[CODEX_SID, true]])
  })

  it('a question that waits stays through the take-over, with the call it is about, and the window is told of no end', () => {
    keepFor(CLAUDE_SID)
    keptNow(CLAUDE_SID)
    event(CLAUDE_SID, 'claude', 'PreToolUse', { tool_name: 'Bash', tool_use_id: 'call-1' })
    event(CLAUDE_SID, 'claude', 'PermissionRequest', { tool_name: 'Bash' })
    h.pushed.length = 0
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(h.takenOver, 'taken over').not.toBeNull()
    expect(state.isAsking(CLAUDE_SID)).toBe(true)
    expect(state.openCalls.get(CLAUDE_SID)).toHaveLength(1)
    expect(h.pushed).toEqual([])
  })

  it('a session on another machine, started again with no kill or exit before it (a reload of the window), keeps what it waits on', () => {
    event(CODEX_SID, 'codex', 'Stop')
    remoteStart(CODEX_SID, { provider: 'codex', remoteVia: 'helper' })
    waitPasses()
    expect(h.pushed).toEqual([[CODEX_SID, true]])
  })

  it('a start on another machine that comes back to nothing lets go', () => {
    event(CODEX_SID, 'codex', 'Stop')
    remoteStart(CODEX_SID, { provider: 'codex' })
    waitPasses()
    expect(h.pushed).toEqual([])
  })

  it('a new launch lets go: the armed mark, and a question that waits, which the window is told is over', () => {
    event(CODEX_SID, 'codex', 'Stop')
    codexStart()
    waitPasses()
    expect(h.takenOver).toBeNull()
    expect(h.pushed).toEqual([])
    event(CLAUDE_SID, 'claude', 'PermissionRequest', { tool_name: 'Bash' })
    h.pushed.length = 0
    spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)
    expect(state.isAsking(CLAUDE_SID)).toBe(false)
    expect(h.pushed).toEqual([[CLAUDE_SID, false]])
  })

  it('a take-over that is refused (another account) is a new launch: it lets go', () => {
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-other' })
    keptNow(CODEX_SID)
    event(CODEX_SID, 'codex', 'Stop')
    codexStart()
    waitPasses()
    expect(h.takenOver).toBeNull()
    expect(h.pushed).toEqual([])
  })

  for (const reason of ['restart', 'close'] as const) {
    it(`a ${reason === 'close' ? 'close' : 'Restart'} lets go, also while the session is kept for its tab`, () => {
      keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-b1' })
      keptNow(CODEX_SID)
      event(CODEX_SID, 'codex', 'Stop')
      killPty(CODEX_SID, { reason })
      waitPasses()
      expect(h.pushed).toEqual([])
    })
  }
})

// #906 (public): what the session before waited on is let go of where no take-over is made, and before the new process is
// started, so nothing the new run opens as it starts is let go with it. A Codex that asks about its folder before its
// first hook is heard only by the watch its run opens then.
describe('what a tab waited on is let go of before a new run opens anything of its own', () => {
  const TERM_SID = 'tm0000000000000000000008'
  const CHEVRON = String.fromCharCode(0x203a)
  const TRUST = [
    "  Welcome to Codex, OpenAI's command-line coding agent",
    '> You are in /work/project',
    '  Do you trust the contents of this directory? Working with untrusted contents comes with higher risk of prompt',
    '  injection. Trusting the directory allows project-local config, hooks, and exec policies to load.',
    CHEVRON + ' 1. Yes, continue',
    '  2. No, quit',
    '  Press enter to continue',
  ]
  let attention: typeof import('../../../src/main/attention-source')
  let watch: typeof import('../../../src/main/question-watch')
  let out: typeof import('../../../src/main/session-output')
  let state: typeof import('../../../src/main/attention-state')
  let codex: import('../../../src/main/providers/codex').CodexProvider
  let claude: import('../../../src/main/providers/claude').ClaudeProvider

  beforeEach(async () => {
    const { CodexProvider } = await import('../../../src/main/providers/codex')
    const { ClaudeProvider } = await import('../../../src/main/providers/claude')
    attention = await import('../../../src/main/attention-source')
    watch = await import('../../../src/main/question-watch')
    out = await import('../../../src/main/session-output')
    state = await import('../../../src/main/attention-state')
    codex = new CodexProvider()
    claude = new ClaudeProvider()
    attention._resetAttentionSourceForTest()
    attention.startAttentionSource({
      assistantOf: () => codex,
      readScreen: (id: string) => codex.runScreen!.readQuestion!(id),
      screenRuns: (sink: never) => codex.runScreen!.onRun!(sink),
    } as never)
    h.real = codex.runScreen
    h.pushed.length = 0
  })
  afterEach(() => {
    h.real = null
    h.cwdThrows = false
    setKeptTabSignals(null)
    attention._resetAttentionSourceForTest()
    try { killPty(TERM_SID) } catch { /* none */ }
    for (const p of h.ptys) for (const cb of [...p.exit]) cb({ exitCode: 0 })
  })

  const codexStart = (): void => spawnPty(fakeWin, CODEX_SID, { cwd: os.tmpdir(), provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: codexLaunch() } as never)
  /** The kept session, as the start that kept it says it until its take-over (kept-launches.ts keptForItsTab). */
  const keptNow = (sid: string): void => setKeptTabSignals({ waits: (id: string) => id === sid && h.takenOver === null, shown: () => {}, closed: () => {} } as never)
  /** A question of the run before, waiting at the tab. */
  const asked = (sid: string): void => attention.routeAttentionEvent({ sessionId: sid, event: 'PermissionRequest', payload: { tool_name: 'Bash' }, ts: 0 }, {
    assistantOf: () => claude,
    push: (id, waits) => { h.pushed.push([id, waits]) },
  })
  const drawsTrustQuestion = async (): Promise<void> => {
    out.emitSessionOutput(fakeWin as never, CODEX_SID, '\x1b[2J\x1b[H' + TRUST.join('\r\n'), { screen: codex.runScreen })
    await tick(1500)
  }

  it('a new local Codex tab at its trust question reads Needs you', async () => {
    codexStart()
    expect(watch.questionWatchState(CODEX_SID)?.start, "the run's start is watched").toBe(true)
    await drawsTrustQuestion()
    expect(h.pushed).toEqual([[CODEX_SID, true]])
  })

  it('so does one whose take-over was refused (another account)', async () => {
    keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-other' })
    keptNow(CODEX_SID)
    codexStart()
    expect(h.takenOver).toBeNull()
    expect(watch.questionWatchState(CODEX_SID)?.start, "the run's start is watched").toBe(true)
    await drawsTrustQuestion()
    expect(h.pushed).toEqual([[CODEX_SID, true]])
  })

  const STARTS: Array<[string, string, () => void]> = [
    ['Codex, its take-over refused', CODEX_SID, () => { keepFor(CODEX_SID, LAUNCH_FOLDER, { account: 'acct-other' }); codexStart() }],
    ['Claude Code, nothing kept for it', CLAUDE_SID, () => { spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never) }],
    ['a terminal', TERM_SID, () => { spawnPty(fakeWin, TERM_SID, { cwd: os.tmpdir(), shellOnly: true } as never) }],
  ]
  it.each(STARTS)('%s: it is let go of before the new process is started', (_which, sid, start) => {
    keptNow(sid)
    asked(sid)
    h.journal.length = 0
    start()
    expect(h.journal.indexOf('needsYouOver'), 'the question of the run before is over').toBeGreaterThanOrEqual(0)
    expect(h.journal.indexOf('needsYouOver')).toBeLessThan(h.journal.indexOf('spawn'))
  })

  // The kill a start opens with lets go by itself where nothing is kept: a start that fails before its take-over is
  // decided never reaches the other release.
  it('a start that fails before its take-over is decided holds nothing of the run before', () => {
    asked(CLAUDE_SID)
    h.cwdThrows = true
    expect(() => spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)).toThrow('the stand-in folder failed')
    expect(state.isAsking(CLAUDE_SID)).toBe(false)
  })

  it('a take-over that fails after it attached lets go too: the tab waits on nothing', () => {
    keepFor(CLAUDE_SID)
    keptNow(CLAUDE_SID)
    asked(CLAUDE_SID)
    h.recordThrows = true
    expect(() => spawnPty(fakeWin, CLAUDE_SID, { cwd: os.tmpdir() } as never)).toThrow('the stand-in record failed')
    expect(state.isAsking(CLAUDE_SID)).toBe(false)
  })
})
