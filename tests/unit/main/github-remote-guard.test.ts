/**
 * A session that runs on another machine reads nothing on this computer: no git,
 * no conversation file, no GitHub request, no registered sync (PARI42 pull
 * request 1, #828 and #829).
 *
 * Before this the GitHub panel ran git in the session's working folder HERE and
 * read the newest conversation of that folder HERE, for a session whose folder is
 * on another machine. A folder of the same name gave a wrong branch, pull request
 * and set of changes; no folder gave the branch name main. Main now asks one
 * question first in every door that does so, runsElsewhere(sessionId), and
 * answers it from its OWN records, never from the window's word: a tab that was
 * started through the helper (the helper's own record of open and failed starts),
 * else the saved session's type. A session that main's records do not know runs
 * here, so a fresh local session that has not been saved yet still finds its
 * repository.
 *
 * Every collaborator below is an inert recording fake. A call is recorded under a
 * word that says what it reached: git.*, conversation.*, github.* or sync.*.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'

interface SavedLike {
  id: string
  sessionType: 'local' | 'ssh'
  workingDirectory?: string
  githubIntegration?: { enabled: boolean; autoDetected: boolean; repoSlug?: string; repoUrl?: string }
}

const h = vi.hoisted(() => {
  const calls: string[] = []
  const rec =
    (name: string, impl: (...a: any[]) => unknown = () => undefined) =>
    (...a: unknown[]) => {
      calls.push(name)
      return impl(...a)
    }
  return {
    handlers: new Map<string, (e: unknown, ...args: unknown[]) => unknown>(),
    listeners: new Map<string, (e: unknown, ...args: unknown[]) => unknown>(),
    calls,
    rec,
    /** The saved sessions, as main's own session-state.json holds them. */
    sessions: [] as unknown[],
    /** The ids the helper's own record names as started on a machine. */
    remoteTabs: new Set<string>(),
    /** How many times main read the saved sessions (a disk read on the main thread). */
    loads: 0,
  }
})

vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (e: unknown, ...args: unknown[]) => unknown) => { h.handlers.set(ch, fn) },
    on: (ch: string, fn: (e: unknown, ...args: unknown[]) => unknown) => { h.listeners.set(ch, fn) },
  },
  BrowserWindow: { fromWebContents: () => null },
}))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {}, logTrace: () => {},
  setVerboseMode: () => {}, isVerboseMode: () => false, setVerboseBaseline: () => {},
  setTraceMode: () => {}, isTraceMode: () => false, installGlobalErrorHandlers: () => {}, closeDebugLogger: () => {},
}))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: h.rec('readConfig', () => null) }))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: h.rec('registry.updateSessionMeta') }))
vi.mock('../../../src/main/channel-emitters', () => ({ emitPrMerged: h.rec('emitPrMerged') }))
vi.mock('../../../src/main/active-session', () => ({ setActiveSessionId: h.rec('setActiveSessionId') }))
vi.mock('../../../src/main/github/github-config-store', () => ({
  GitHubConfigStore: class {
    read = h.rec('config.read', async () => ({ authProfiles: {} }))
    readState = h.rec('config.readState', async () => ({ config: { authProfiles: {} }, readFailed: false }))
    lookupState = h.rec('config.lookupState', async () => ({ config: { authProfiles: {} }, readFailed: false }))
    endFailedReadHold = h.rec('config.endFailedReadHold')
    readForWrite = h.rec('config.readForWrite', async () => ({ authProfiles: {} }))
    write = h.rec('config.write', async () => {})
  },
  GitHubConfigUnreadableError: class extends Error {},
  GitHubConfigWriteError: class extends Error {},
}))
vi.mock('../../../src/main/github/github-config-migrate', () => ({
  migrateGitHubConfig: h.rec('migrateGitHubConfig', (config: unknown) => ({ config, changed: false })),
}))
vi.mock('../../../src/main/github/auth/auth-profile-store', () => ({
  AuthProfileStore: class {
    getToken = h.rec('profiles.getToken', async () => 'fake-token-value')
    editConfig = h.rec('profiles.editConfig', async () => null)
  },
  pickRendererProfilePatch: h.rec('pickRendererProfilePatch', () => ({})),
}))
vi.mock('../../../src/main/github/auth/gh-cli-delegate', () => ({
  ghAuthStatus: h.rec('ghAuthStatus', async () => []),
  ghAuthToken: h.rec('ghAuthToken', async () => 'fake-token-value'),
  defaultGhRun: h.rec('defaultGhRun', () => async () => ''),
}))
vi.mock('../../../src/main/github/auth/oauth-device-flow', () => ({
  requestDeviceCode: h.rec('requestDeviceCode', async () => ({})),
  pollForAccessToken: h.rec('pollForAccessToken', async () => ({})),
}))
vi.mock('../../../src/main/github/auth/pat-verifier', () => ({
  verifyToken: h.rec('verifyToken', async () => null),
  probeRepoAccess: h.rec('probeRepoAccess', async () => true),
}))
vi.mock('../../../src/main/github/auth/capability-mapper', () => ({
  scopesToCapabilities: h.rec('scopesToCapabilities', () => []),
}))
// Git: the runner the app builds throws if it is ever used, and each function that
// would use it records itself as a git start.
vi.mock('../../../src/main/github/session/repo-detector', () => ({
  detectRepoFromCwd: h.rec('git.detectRepoFromCwd', async () => 'octo/repo'),
  defaultGitRun: h.rec('git.defaultGitRun', () => async () => { throw new Error('git must not run for this session') }),
}))
vi.mock('../../../src/main/github/session/branch-from-head', () => ({
  branchOf: h.rec('git.branchOf', async () => 'feature-x'),
}))
vi.mock('../../../src/main/github/session/local-git-look', () => ({
  lookAtLocalGit: h.rec('git.lookAtLocalGit', async () => ({ branch: 'feature-x', staged: [], unstaged: [], untracked: [], recentCommits: [], ahead: 0, behind: 0, stashCount: 0 })),
}))
// The conversation files of a session: the newest one of a folder.
vi.mock('../../../src/main/github/session/transcript-loader', () => ({
  loadTranscriptEvents: h.rec('conversation.loadTranscriptEvents', async () => ({ messages: [], toolCalls: [] })),
  TRANSCRIPT_TAIL: { maxLines: 500, maxBytes: 1_000_000 },
}))
vi.mock('../../../src/main/github/security/slug-validator', () => ({
  validateSlug: h.rec('validateSlug', () => true),
}))
vi.mock('../../../src/main/github/cache/cache-store', () => ({
  CacheStore: class {
    load = h.rec('cache.load', async () => ({ repos: {}, lru: [] }))
    save = h.rec('cache.save', async () => {})
  },
}))
vi.mock('../../../src/main/github/client/etag-cache', () => ({ EtagCache: class {} }))
vi.mock('../../../src/main/github/client/rate-limit-shield', () => ({ RateLimitShield: class {} }))
vi.mock('../../../src/main/github/client/github-fetch', () => ({
  githubFetch: h.rec('github.fetch', async () => ({ ok: true, status: 200, json: async () => ({}) })),
}))
vi.mock('../../../src/main/github/client/rest-fallback', () => ({
  fetchPRByBranch: h.rec('github.fetchPRByBranch'),
  fetchPRReviews: h.rec('github.fetchPRReviews'),
  fetchWorkflowRuns: h.rec('github.fetchWorkflowRuns'),
}))
vi.mock('../../../src/main/github/session/sync-orchestrator', () => ({
  SyncOrchestrator: class {
    constructor(deps: unknown) { (h as unknown as { orchestratorDeps: unknown }).orchestratorDeps = deps }
    registerSession = (input: { sessionId: string }) => { h.calls.push(`sync.registerSession:${input.sessionId}`) }
    unregisterSession = (id: string) => { h.calls.push(`sync.unregisterSession:${id}`) }
    setFocus = h.rec('sync.setFocus')
    syncNow = (id: string) => { h.calls.push(`sync.syncNow:${id}`); return Promise.resolve() }
    pause = h.rec('sync.pause')
    resume = h.rec('sync.resume')
    stop = h.rec('sync.stop')
  },
}))
vi.mock('../../../src/main/github/session/notifications-poller', () => ({
  NotificationsPoller: class {
    syncTo = h.rec('notifications.syncTo')
    pause = h.rec('notifications.pause')
    resume = h.rec('notifications.resume')
    stop = h.rec('notifications.stop')
  },
}))
vi.mock('../../../src/main/github/session/session-context-service', () => ({
  buildSessionContext: h.rec('github.buildSessionContext', async () => ({})),
}))
vi.mock('../../../src/main/github/session/tool-call-inspector', () => ({
  extractFileSignals: h.rec('extractFileSignals', () => []),
}))
vi.mock('../../../src/main/github/session/transcript-scanner', () => ({
  scanTranscriptMessages: h.rec('scanTranscriptMessages', () => []),
}))
vi.mock('../../../src/main/github/copilot-usage', () => ({
  AiUsageScheduler: class {
    start = h.rec('aiUsage.start')
    dispose = h.rec('aiUsage.dispose')
    refresh = h.rec('aiUsage.refresh', async () => null)
    getLatest = h.rec('aiUsage.getLatest', () => null)
    getStatus = h.rec('aiUsage.getStatus', () => 'ok')
    getLatestCycle = h.rec('aiUsage.getLatestCycle', () => null)
  },
}))

const { registerGitHubHandlers } = await import('../../../src/main/ipc/github-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')

const mainFrame = { name: 'main' }
const webContents = Object.assign(new EventEmitter(), { id: 1, mainFrame, send: vi.fn(), isDestroyed: () => false })
const win = { isDestroyed: () => false, webContents }
const APP = { sender: webContents, senderFrame: mainFrame }

/** A folder that exists on this computer: the case a same-named folder here would be read. */
const FOLDER_HERE = process.cwd()
const SLUG = 'octo/repo'

const local = (id: string, integration = true): SavedLike => ({
  id, sessionType: 'local', workingDirectory: FOLDER_HERE,
  githubIntegration: integration ? { enabled: true, autoDetected: false, repoSlug: SLUG, repoUrl: `https://github.com/${SLUG}` } : undefined,
})
const onMachine = (id: string, integration = true): SavedLike => ({ ...local(id, integration), sessionType: 'ssh' })

const reaches = (prefix: string): string[] => h.calls.filter((c) => c.startsWith(prefix))
/** Everything that would read this computer or reach GitHub, or start a sync. */
const reads = (): string[] => h.calls.filter((c) => /^(git|conversation|github)\./.test(c) || /^sync\.(registerSession|syncNow)/.test(c))

async function boot(sessions: unknown[]): Promise<void> {
  h.handlers.clear()
  h.listeners.clear()
  h.sessions = sessions
  h.calls.length = 0
  registerGitHubHandlers({
    resourcesDir: 'C:/fake/resources',
    getWindow: () => win as never,
    loadSessions: async () => { h.loads++; return h.sessions as never },
    saveSessions: async (s: unknown[]) => { h.sessions = s },
    isRemoteTab: (id: string) => h.remoteTabs.has(id),
  } as never)
  // Registration reads the config and the saved sessions in the background.
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0))
}

const door = (channel: string, ...args: unknown[]): Promise<any> => {
  const fn = h.handlers.get(channel)
  if (!fn) throw new Error(`no handler for ${channel}`)
  return Promise.resolve(fn(APP, ...args))
}
const focus = (id: string | null): void => { h.listeners.get(IPC.GITHUB_FOCUS_CHANGED)!(APP, id) }

/** One row per door that runs git, reads a conversation, sends a GitHub request for a session or registers a sync. */
interface Door { name: string; run: (id: string) => Promise<any> }
const DOORS: Door[] = [
  { name: 'repo detect', run: (id) => door(IPC.GITHUB_REPO_DETECT, FOLDER_HERE, id) },
  { name: 'local git', run: (id) => door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, id) },
  { name: 'session config update (a repository set by hand)', run: (id) => door(IPC.GITHUB_SESSION_CONFIG_UPDATE, id, { enabled: true, repoSlug: SLUG, repoUrl: `https://github.com/${SLUG}` }) },
  { name: 'sync now', run: (id) => door(IPC.GITHUB_SYNC_NOW, id) },
  { name: 'sync of the focused session', run: async (id) => { focus(id); return door(IPC.GITHUB_SYNC_FOCUSED_NOW) } },
  { name: 'session context', run: (id) => door(IPC.GITHUB_SESSION_CONTEXT_GET, id) },
  // The buttons of the panel act with the focused session's token.
  { name: 're-run (button)', run: async (id) => { focus(id); return door(IPC.GITHUB_ACTIONS_RERUN, SLUG, 42) } },
  { name: 'merge (button)', run: async (id) => { focus(id); return door(IPC.GITHUB_PR_MERGE, SLUG, 7, 'squash') } },
  { name: 'ready for review (button)', run: async (id) => { focus(id); return door(IPC.GITHUB_PR_READY, SLUG, 7) } },
  { name: 'reply to a review (button)', run: async (id) => { focus(id); return door(IPC.GITHUB_REVIEW_REPLY, SLUG, '123', 'thanks-for-the-review') } },
]

/** The doors that answer `{ ok: false, error }`: a panel button draws that text as it comes. */
const ERROR_DOORS = DOORS.filter((d) => /sync now|sync of the focused|\(button\)/.test(d.name))

beforeEach(() => {
  h.remoteTabs.clear()
  h.sessions = []
})

describe('a session on another machine reads nothing here (D1)', () => {
  describe.each([
    ['saved as one on a machine, whose folder exists here', 'machine-saved', () => [onMachine('machine-saved')], () => {}],
    ['started through the helper (saved as a local one), whose folder exists here', 'helper-tab', () => [local('helper-tab')], () => { h.remoteTabs.add('helper-tab') }],
  ] as const)('a session %s', (_label, id, sessions, markTab) => {
    it.each(DOORS.map((d) => [d.name, d] as const))('%s: no git, no conversation file, no GitHub request, no registered sync; the answer is notRead', async (_n, d) => {
      markTab()
      await boot(sessions())
      h.calls.length = 0
      const answer = await d.run(id)
      expect(answer?.notRead, JSON.stringify(answer)).toBe(true)
      expect(reads()).toEqual([])
    })

    it('the sync registered at the start of the app is not made for it', async () => {
      markTab()
      await boot(sessions())
      expect(reads()).toEqual([])
    })

  })

  it('the answers of the doors are the same for both ways a session is known to run elsewhere', async () => {
    h.remoteTabs.add('helper-tab')
    await boot([onMachine('machine-saved'), local('helper-tab')])
    for (const d of DOORS) {
      const a = await d.run('machine-saved')
      const b = await d.run('helper-tab')
      expect(b, d.name).toEqual(a)
    }
  })
})

describe('a local session is read as before (a control: the guard does not blind it)', () => {
  it.each(DOORS.map((d) => [d.name, d] as const))('%s: reaches what it reached', async (_n, d) => {
    await boot([local('local-1')])
    h.calls.length = 0
    const answer = await d.run('local-1')
    expect(answer?.notRead).toBeUndefined()
    expect(reads().length, `${d.name} reached nothing for a local session`).toBeGreaterThan(0)
  })

  it('the sync registered at the start of the app is made for it', async () => {
    await boot([local('local-1')])
    expect(h.calls).toContain('sync.registerSession:local-1')
  })
})

describe('GITHUB_REPO_DETECT and GITHUB_LOCALGIT_GET take the session\'s id beside the folder (D1)', () => {
  it('a local session main has not saved yet still finds its repository: an unknown id runs here', async () => {
    await boot([])
    const answer = await door(IPC.GITHUB_REPO_DETECT, FOLDER_HERE, 'fresh-session-not-saved')
    expect(answer).toEqual({ ok: true, slug: SLUG })
    expect(reaches('git.detectRepoFromCwd')).toHaveLength(1)
  })

  it('a local session main has not saved yet still gets its local changes', async () => {
    await boot([])
    const answer = await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 'fresh-session-not-saved')
    expect(answer.ok).toBe(true)
    expect(answer.state?.branch).toBe('feature-x')
  })

  it('a session on a machine gets notRead, and its folder here is never looked at', async () => {
    await boot([onMachine('machine-saved')])
    expect(await door(IPC.GITHUB_REPO_DETECT, FOLDER_HERE, 'machine-saved')).toEqual({ ok: true, slug: null, notRead: true })
    expect(await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 'machine-saved')).toEqual({ ok: true, state: null, notRead: true })
    expect(reaches('git.')).toEqual([])
  })

  it('a call without a session id is refused, from a session\'s panel: nothing is read', async () => {
    await boot([local('local-1')])
    h.calls.length = 0
    expect(await door(IPC.GITHUB_REPO_DETECT, FOLDER_HERE)).toEqual({ ok: false, slug: null })
    expect(await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE)).toEqual({ ok: false, state: null })
    expect(await door(IPC.GITHUB_REPO_DETECT, FOLDER_HERE, '')).toEqual({ ok: false, slug: null })
    expect(await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 42)).toEqual({ ok: false, state: null })
    expect(reaches('git.')).toEqual([])
  })

  it('main decides by its own record: a window that names a machine\'s session with a local folder is not served, and one that names a local session with a machine\'s folder is read as a local session', async () => {
    await boot([onMachine('machine-saved'), local('local-1')])
    h.calls.length = 0
    expect((await door(IPC.GITHUB_REPO_DETECT, FOLDER_HERE, 'machine-saved')).notRead).toBe(true)
    expect(reaches('git.')).toEqual([])
    const answer = await door(IPC.GITHUB_REPO_DETECT, '/home/someone/project-on-a-machine', 'local-1')
    expect(answer.notRead).toBeUndefined()
  })
})

describe('a session enabled here and then moved to a machine keeps no timer (D1)', () => {
  /** Booted while the session runs here and its sync is registered; then its tab is started on a machine. */
  async function moved(): Promise<void> {
    await boot([local('moving')])
    expect(h.calls).toContain('sync.registerSession:moving')
    h.remoteTabs.add('moving')
    h.calls.length = 0
  }

  it.each(DOORS.map((d) => [d.name, d] as const))('%s: the door drops what the orchestrator holds for it, and registers nothing', async (_n, d) => {
    await moved()
    const answer = await d.run('moving')
    expect(answer?.notRead).toBe(true)
    expect(h.calls).toContain('sync.unregisterSession:moving')
    expect(h.calls.filter((c) => c.startsWith('sync.registerSession') || c.startsWith('sync.syncNow'))).toEqual([])
  })

  it('the orchestrator is asked at each tick whether the session still runs here, and the answer is the helper\'s record', async () => {
    await boot([local('moving')])
    const deps = (h as unknown as { orchestratorDeps: { isElsewhere?: (id: string) => boolean | Promise<boolean> } }).orchestratorDeps
    expect(typeof deps.isElsewhere).toBe('function')
    expect(await deps.isElsewhere!('moving')).toBe(false)
    h.remoteTabs.add('moving')
    expect(await deps.isElsewhere!('moving')).toBe(true)
  })

  it('the branch of a session that has moved is not read for the next tick', async () => {
    await moved()
    const deps = (h as unknown as { orchestratorDeps: { getBranch: (id: string) => Promise<string | null> } }).orchestratorDeps
    expect(await deps.getBranch('moving')).toBeNull()
    expect(reaches('git.')).toEqual([])
  })
})

describe('the saved sessions are not read from disk at each poll (the Local Git read runs every 15 seconds while the panel is open)', () => {
  it('two polls of a local session read them at most once', async () => {
    await boot([local('local-1')])
    h.loads = 0
    await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 'local-1')
    await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 'local-1')
    expect(h.loads).toBeLessThanOrEqual(1)
  })

  it('two asks of the repository detection read them at most once', async () => {
    await boot([local('local-1')])
    h.loads = 0
    await door(IPC.GITHUB_REPO_DETECT, FOLDER_HERE, 'local-1')
    await door(IPC.GITHUB_REPO_DETECT, FOLDER_HERE, 'local-1')
    expect(h.loads).toBeLessThanOrEqual(1)
  })

  it('a session on a machine is answered notRead from the second poll on without a read, too', async () => {
    await boot([onMachine('machine-saved')])
    h.loads = 0
    for (let i = 0; i < 3; i++) expect((await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 'machine-saved')).notRead).toBe(true)
    expect(h.loads).toBeLessThanOrEqual(1)
  })

  it('what is remembered never hides a move: a local session that the helper then starts on a machine is answered notRead', async () => {
    await boot([local('moving')])
    expect((await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 'moving')).notRead).toBeUndefined()
    expect((await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 'moving')).notRead).toBeUndefined()
    h.remoteTabs.add('moving')
    expect((await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 'moving')).notRead).toBe(true)
  })

  it('a session that is not saved yet is looked up again at the next question, and answered by its saved type once it is', async () => {
    await boot([])
    expect((await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 'late')).notRead).toBeUndefined()
    h.sessions = [onMachine('late')]
    expect((await door(IPC.GITHUB_LOCALGIT_GET, FOLDER_HERE, 'late')).notRead).toBe(true)
  })
})

describe('a refusal that a button of the panel draws says Not read, the approved words, and not a code', () => {
  it.each(ERROR_DOORS.map((d) => [d.name, d] as const))('%s', async (_n, d) => {
    await boot([onMachine('machine-saved')])
    const answer = await d.run('machine-saved')
    expect(answer).toEqual({ ok: false, error: 'Not read', notRead: true })
  })

  it('the four buttons are among them', () => {
    expect(ERROR_DOORS.map((d) => d.name).filter((n) => n.includes('(button)'))).toHaveLength(4)
  })
})

describe('the session config door keeps nothing for a session that is switched off or runs elsewhere', () => {
  it('a local session that is switched off is dropped from the orchestrator, once', async () => {
    await boot([local('local-1')])
    h.calls.length = 0
    await door(IPC.GITHUB_SESSION_CONFIG_UPDATE, 'local-1', { enabled: false })
    expect(h.calls.filter((c) => c === 'sync.unregisterSession:local-1')).toHaveLength(1)
    expect(h.calls.filter((c) => c.startsWith('sync.registerSession'))).toEqual([])
  })

  it('a session on a machine is dropped once and not registered, whether the patch enables it or not', async () => {
    await boot([onMachine('machine-saved')])
    for (const patch of [{ enabled: true, repoSlug: SLUG }, { enabled: false }]) {
      h.calls.length = 0
      const answer = await door(IPC.GITHUB_SESSION_CONFIG_UPDATE, 'machine-saved', patch)
      expect(answer.notRead).toBe(true)
      expect(h.calls.filter((c) => c === 'sync.unregisterSession:machine-saved')).toHaveLength(1)
      expect(h.calls.filter((c) => c.startsWith('sync.registerSession'))).toEqual([])
    }
  })
})
