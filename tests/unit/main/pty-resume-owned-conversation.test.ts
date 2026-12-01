// aicc_planning#235, way 2: start the app with two restored tabs in one
// folder. Tab A (saved on conversation X) is not the tab shown, so it has not
// started yet and its target is still on the renderer's record. In tab B,
// /resume X. Click tab A: its launch ran `--resume X` while tab B was live on
// X, so two Claude Code CLIs wrote one transcript. The one-owner rule only
// refused tab A's bind after its CLI had started.
//
// A launch now asks the transcript binder which tab's live run owns the
// conversation it would resume (restart-resume-target.ts resumableTarget). A
// conversation another tab is live on is not resumed: the tab starts without
// it, in its own folder, and the log says why.
//
// Real spawnPty, a fake node-pty, and a fake transcript binder whose owners
// the test sets.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  procs: [] as Array<{ exit: () => void }>,
  logs: [] as string[],
  /** The binder's live owner of each conversation, by conversation id. */
  owners: new Map<string, string>(),
  /** Whether asking the binder for an owner fails. */
  ownerThrows: false,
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
  logInfo: (m: string) => { h.logs.push(m) }, logWarn: (m: string) => { h.logs.push(m) }, logError: (m: string) => { h.logs.push(m) }, logDebug: () => {},
}))
vi.mock('../../../src/main/logging/logging-service', () => ({
  getLogSupervisor: () => null,
  getTranscriptBinder: () => ({
    getExactResumeTarget: () => null,
    getLatestTranscriptPath: () => null,
    registerRun: () => {},
    notifyTranscriptPath: () => {},
    endRun: () => {},
    liveOwnerOf: (uuid: string) => {
      if (h.ownerThrows) throw new Error('binder gone')
      return h.owners.get(uuid) ?? null
    },
  }),
}))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, registerCodexReviewSession: () => {}, registerClaudeReviewSession: () => {}, unregisterCodexReviewSession: () => {}, releaseMcpSessionProvider: () => {} }))
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({
  providerCapability: () => ({ enabled: true }),
  getProvider: () => ({ resolveBinary: () => ({ cmd: 'claude', source: 'system' }), buildSpawnCommand: () => ({ cmd: 'pwsh', args: [], env: {} }), ingestSessionTelemetry: () => ({ stop: () => {} }) }),
}))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/canvas/codex-canvas-launch', () => ({ prepareCodexCanvasLaunch: () => ({ designatedWorktree: null, guidance: null }) }))
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: 'claude', source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => null, removeLocalSessionSettings: () => {}, writeLocalSessionMcpConfig: () => null, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => true }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  getConfigDir: () => os.tmpdir(),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  isValidProfileId: () => false,
  getPrimaryProfileId: () => null,
  getProfileConfigDir: () => path.join(os.tmpdir(), 'ccc-no-such-profile'),
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
}))

const { spawnPty, killPty } = await import('../../../src/main/pty-manager')
const { claudeProjectDirName } = await import('../../../src/main/logging/transcript-discovery')

const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]
const X = '5a5a5a5a-1111-4111-8111-111111111111'
let tmp = ''
let project = ''
let seq = 0
const ids: string[] = []
const newId = (): string => { const id = `ownd${String(++seq).padStart(20, '0')}`; ids.push(id); return id }

/** Conversation X's transcript where Claude Code keeps it (the isolated test home), its first line naming its folder. */
function writeConversation(): void {
  const dir = path.join(os.homedir(), '.claude', 'projects', claudeProjectDirName(project))
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `${X}.jsonl`), `${JSON.stringify({ type: 'user', cwd: project })}\n`)
}
/** A restored tab's first launch, its saved target still on its record. */
function launchRestored(id: string): void {
  spawnPty(fakeWin, id, { cwd: project, cols: 100, rows: 30, resume: { uuid: X, cwd: project } })
}
/** The resume the last Claude Code launch went with ('none' or a conversation id), from its launch line. */
const lastResume = (): string | undefined => {
  const all = h.logs.filter((l) => l.startsWith('[pty-manager] Launching Claude')).map((l) => /resume=([^)\s]+)/.exec(l)?.[1] ?? '')
  return all[all.length - 1]
}

beforeEach(() => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-owned-resume-')))
  project = path.join(tmp, 'project')
  fs.mkdirSync(project, { recursive: true })
  writeConversation()
  h.procs = []
  h.logs = []
  h.owners.clear()
  h.ownerThrows = false
})
afterEach(() => {
  for (const p of h.procs) p.exit()
  for (const id of ids.splice(0)) { try { killPty(id, { reason: 'close' }) } catch { /* not started */ } }
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('a launch never resumes a conversation another live tab is on (aicc_planning#235)', () => {
  it('[host] way 2: a restored tab whose conversation another tab opened with /resume starts without it, and the log says why', () => {
    const a = newId()
    h.owners.set(X, 'tab-b')
    launchRestored(a)
    expect(lastResume()).toBe('none')
    expect(h.logs.some((l) => l.includes(`T8b resume target dropped for ${a}: tab tab-b is live on conversation ${X}`))).toBe(true)
  })

  it('[host] a conversation no live tab is on is resumed as before', () => {
    launchRestored(newId())
    expect(lastResume()).toBe(X)
  })

  it("[host] the tab's own conversation is resumed (its own live run, a Restart's case)", () => {
    const a = newId()
    h.owners.set(X, a)
    launchRestored(a)
    expect(lastResume()).toBe(X)
  })

  it('[host] when the binder cannot say, the conversation is resumed as asked and the log says so', () => {
    const a = newId()
    h.ownerThrows = true
    launchRestored(a)
    expect(lastResume()).toBe(X)
    expect(h.logs.some((l) => l.includes(`T8b could not ask which tab is live on conversation ${X} for ${a}`))).toBe(true)
  })
})
