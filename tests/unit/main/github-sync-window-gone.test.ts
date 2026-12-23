/**
 * The GitHub handlers and a window that is gone (2.1.3-beta.40, lane CLIC40).
 *
 * The owner's log of the beta.39 update: "Unhandled rejection: TypeError:
 * Object has been destroyed" from emitSyncState, called by a sync timer after
 * the window was gone. Here the REAL handlers are registered over inert fakes
 * and the deps they hand the sync, the notifications poller and the AI usage
 * meter are called as their timers call them:
 *  - every send goes through the one guard: with the window destroyed (its
 *    webContents throws), gone, or its webContents destroyed, none throws and
 *    none is sent; with the window live each reaches its own channel;
 *  - what stopGitHubSync runs at the app's exit paths: the sync, the poller
 *    and the meter are each stopped, and one that throws skips none;
 *  - the exit paths call it: the quit teardown (index.ts) and the update
 *    install and SIGTERM exits (hard-exit.ts, held in hard-exit.test.ts).
 * tests/unit/github/sync-lifecycle.test.ts holds the guard and the
 * orchestrator's stop on their own.
 *
 * Mutants, each shown red: the guard removed (a bare
 * getWindow()?.webContents.send); the stop not registered.
 *
 * Every collaborator is an inert recording fake: nothing reads disk, spawns a
 * process or opens a connection.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { EventEmitter } from 'node:events'

const h = vi.hoisted(() => {
  const calls: string[] = []
  /** A fake collaborator that records that it was reached, then answers `impl`. */
  const rec =
    (name: string, impl: (...a: any[]) => unknown = () => undefined) =>
    (...a: unknown[]) => {
      calls.push(name)
      return impl(...a)
    }
  return {
    handlers: new Map<string, (e: unknown, ...args: unknown[]) => unknown>(),
    listeners: new Map<string, (e: unknown, ...args: unknown[]) => unknown>(),
    logs: [] as string[],
    calls,
    rec,
    config: { authProfiles: {} } as Record<string, unknown>,
    /** The deps the handlers gave each timer-driven part. */
    orchDeps: null as null | Record<string, (...a: any[]) => unknown>,
    pollDeps: null as null | Record<string, (...a: any[]) => unknown>,
    aiDeps: null as null | Record<string, (...a: any[]) => unknown>,
    stopThrows: '' as string,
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
  logInfo: (...a: unknown[]) => { h.logs.push(['INFO', ...a].map(String).join(' ')) },
  logWarn: (...a: unknown[]) => { h.logs.push(['WARN', ...a].map(String).join(' ')) },
  logError: (...a: unknown[]) => { h.logs.push(['ERROR', ...a].map(String).join(' ')) },
  logDebug: () => {}, logTrace: () => {}, setVerboseMode: () => {}, isVerboseMode: () => false, setVerboseBaseline: () => {},
  setTraceMode: () => {}, isTraceMode: () => false, installGlobalErrorHandlers: () => {}, closeDebugLogger: () => {},
}))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: h.rec('readConfig', () => null) }))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: h.rec('updateSessionMeta') }))
vi.mock('../../../src/main/channel-emitters', () => ({ emitPrMerged: h.rec('emitPrMerged') }))
vi.mock('../../../src/main/active-session', () => ({ setActiveSessionId: h.rec('setActiveSessionId') }))
vi.mock('../../../src/main/github/github-config-store', () => ({
  GitHubConfigStore: class {
    read = h.rec('config.read', async () => h.config)
    readState = h.rec('config.readState', async () => ({ config: h.config, readFailed: false }))
    lookupState = h.rec('config.lookupState', async () => ({ config: h.config, readFailed: false }))
    endFailedReadHold = h.rec('config.endFailedReadHold')
    readForWrite = h.rec('config.readForWrite', async () => h.config)
    write = h.rec('config.write', async () => {})
  },
  GitHubConfigUnreadableError: class extends Error {},
  GitHubConfigWriteError: class extends Error {},
  GITHUB_CONFIG_UNREADABLE: 'the settings file could not be read',
  GITHUB_CONFIG_NOT_SAVED: 'the settings file could not be saved',
}))
vi.mock('../../../src/main/github/github-config-migrate', () => ({
  migrateGitHubConfig: h.rec('migrateGitHubConfig', (config: unknown) => ({ config, changed: false })),
}))
vi.mock('../../../src/main/github/auth/auth-profile-store', () => ({
  AuthProfileStore: class {
    addProfile = h.rec('profiles.add', async () => 'profile-new')
    removeProfile = h.rec('profiles.remove', async () => {})
    updateProfile = h.rec('profiles.update', async () => {})
    getToken = h.rec('profiles.getToken', async () => 'fake-token-value')
    editConfig = h.rec('profiles.editConfig', async () => h.config)
  },
  pickRendererProfilePatch: h.rec('pickRendererProfilePatch', () => ({})),
}))
vi.mock('../../../src/main/github/auth/gh-cli-delegate', () => ({
  ghAuthStatus: h.rec('ghAuthStatus', async () => ['octo-user']),
  ghAuthToken: h.rec('ghAuthToken', async () => 'fake-token-value'),
  defaultGhRun: h.rec('defaultGhRun', () => async () => ''),
}))
vi.mock('../../../src/main/github/auth/oauth-device-flow', () => ({
  requestDeviceCode: h.rec('requestDeviceCode', async () => ({
    device_code: 'device-code-1', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5,
  })),
  pollForAccessToken: h.rec('pollForAccessToken', async () => ({ error: 'authorization_pending' })),
}))
vi.mock('../../../src/main/github/auth/pat-verifier', () => ({
  verifyToken: h.rec('verifyToken', async () => ({ username: 'octo-user', avatarUrl: '', scopes: ['repo'] })),
  probeRepoAccess: h.rec('probeRepoAccess', async () => true),
}))
vi.mock('../../../src/main/github/auth/capability-mapper', () => ({
  scopesToCapabilities: h.rec('scopesToCapabilities', () => []),
}))
vi.mock('../../../src/main/github/session/repo-detector', () => ({
  detectRepoFromCwd: h.rec('detectRepoFromCwd', async () => 'octo/repo'),
  defaultGitRun: h.rec('defaultGitRun', () => async () => 'main'),
}))
vi.mock('../../../src/main/github/session/local-git-reader', () => ({
  readLocalGitState: h.rec('readLocalGitState', async () => ({ branch: 'main' })),
}))
vi.mock('../../../src/main/github/security/slug-validator', () => ({
  validateSlug: h.rec('validateSlug', () => true),
}))
vi.mock('../../../src/main/github/cache/cache-store', () => ({
  CacheStore: class {
    load = h.rec('cache.load', async () => ({ repos: {} }))
    save = h.rec('cache.save', async () => {})
  },
}))
vi.mock('../../../src/main/github/client/etag-cache', () => ({ EtagCache: class {} }))
vi.mock('../../../src/main/github/client/rate-limit-shield', () => ({ RateLimitShield: class {} }))
vi.mock('../../../src/main/github/client/github-fetch', () => ({
  githubFetch: h.rec('githubFetch', async () => ({ ok: true, status: 200, json: async () => ({}) })),
}))
vi.mock('../../../src/main/github/client/rest-fallback', () => ({
  fetchPRByBranch: h.rec('fetchPRByBranch'),
  fetchPRReviews: h.rec('fetchPRReviews'),
  fetchWorkflowRuns: h.rec('fetchWorkflowRuns'),
}))
vi.mock('../../../src/main/github/session/sync-orchestrator', () => ({
  SyncOrchestrator: class {
    constructor(deps: Record<string, (...a: any[]) => unknown>) { h.orchDeps = deps }
    registerSession = h.rec('sync.registerSession')
    unregisterSession = h.rec('sync.unregisterSession')
    setFocus = h.rec('sync.setFocus')
    syncNow = h.rec('sync.syncNow', async () => {})
    pause = h.rec('sync.pause')
    resume = h.rec('sync.resume')
    stop = h.rec('sync.stop', () => { if (h.stopThrows === 'sync.stop') throw new Error('sync.stop failed') })
  },
}))
vi.mock('../../../src/main/github/session/notifications-poller', () => ({
  NotificationsPoller: class {
    constructor(deps: Record<string, (...a: any[]) => unknown>) { h.pollDeps = deps }
    syncTo = h.rec('notifications.syncTo')
    pause = h.rec('notifications.pause')
    resume = h.rec('notifications.resume')
    stop = h.rec('notifications.stop')
  },
}))
vi.mock('../../../src/main/github/session/session-context-service', () => ({
  buildSessionContext: h.rec('buildSessionContext', async () => ({})),
}))
vi.mock('../../../src/main/github/session/tool-call-inspector', () => ({
  extractFileSignals: h.rec('extractFileSignals', () => []),
}))
vi.mock('../../../src/main/github/session/transcript-scanner', () => ({
  scanTranscriptMessages: h.rec('scanTranscriptMessages', () => []),
}))
vi.mock('../../../src/main/github/copilot-usage', () => ({
  AiUsageScheduler: class {
    constructor(deps: Record<string, (...a: any[]) => unknown>) { h.aiDeps = deps }
    dispose = h.rec('aiUsage.dispose')
    start = h.rec('aiUsage.start')
    refresh = h.rec('aiUsage.refresh', async () => null)
    getLatest = h.rec('aiUsage.getLatest', () => null)
    getStatus = h.rec('aiUsage.getStatus', () => 'ok')
    getLatestCycle = h.rec('aiUsage.getLatestCycle', () => null)
  },
}))


const { registerGitHubHandlers } = await import('../../../src/main/ipc/github-handlers')
const { stopGitHubSync, setGitHubSyncStopper } = await import('../../../src/main/github/sync-lifecycle')
const { IPC } = await import('../../../src/shared/ipc-channels')

/** A window as Electron has it: destroyed, it still answers isDestroyed() and
 *  its webContents getter throws. */
const sent: Array<{ channel: string; payload: unknown }> = []
let destroyed = false
let contentsDestroyed = false
const win = {
  isDestroyed: () => destroyed,
  get webContents() {
    if (destroyed) throw new TypeError('Object has been destroyed')
    return Object.assign(new EventEmitter(), {
      id: 1,
      mainFrame: {},
      isDestroyed: () => contentsDestroyed,
      send: (channel: string, payload: unknown) => { sent.push({ channel, payload }) },
    })
  },
}
let current: typeof win | null = win

const syncState = { slug: 'octo/repo', state: 'synced', at: 1 }
/** The four sends, as each part's timer makes them. */
const EMITS: Array<[string, () => unknown, string]> = [
  ['the sync data', () => h.orchDeps!.emitData({ slug: 'octo/repo', data: {} }), IPC.GITHUB_DATA_UPDATE],
  ['the sync state', () => h.orchDeps!.emitSyncState(syncState), IPC.GITHUB_SYNC_STATE_UPDATE],
  ['the notifications', () => h.pollDeps!.emitNotifications({ profileId: 'p', items: [] }), IPC.GITHUB_NOTIFICATIONS_UPDATE],
  ['the AI usage meter', () => h.aiDeps!.emit({ report: null, status: 'ok', cycle: null }), IPC.GITHUB_AI_USAGE_UPDATE],
]

beforeEach(async () => {
  h.handlers.clear()
  h.listeners.clear()
  h.calls.length = 0
  h.stopThrows = ''
  sent.length = 0
  destroyed = false
  contentsDestroyed = false
  current = win
  registerGitHubHandlers({
    resourcesDir: 'C:/fake/resources',
    getWindow: () => current as never,
    loadSessions: async () => [],
    saveSessions: async () => {},
    isRemoteTab: () => false,
  })
  for (let i = 0; i < 20; i++) await Promise.resolve()
  h.calls.length = 0
})

describe('every send the GitHub handlers make goes through one guard', () => {
  it.each(EMITS)('%s: reaches its own channel while the window is live', (_what, emit, channel) => {
    emit()
    expect(sent.map((s) => s.channel)).toEqual([channel])
  })

  it.each(EMITS)('%s: a destroyed window (its webContents throws) neither throws nor sends', (_what, emit) => {
    destroyed = true
    expect(() => win.webContents).toThrow('Object has been destroyed')
    expect(() => emit()).not.toThrow()
    expect(sent).toEqual([])
  })

  it.each(EMITS)('%s: no window, and a window whose webContents is destroyed, send nothing and throw nothing', (_what, emit) => {
    current = null
    expect(() => emit()).not.toThrow()
    current = win
    contentsDestroyed = true
    expect(() => emit()).not.toThrow()
    expect(sent).toEqual([])
  })

  it('the handlers file makes no bare send of its own', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/main/ipc/github-handlers.ts'), 'utf8')
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(code, 'every send is sendToAppWindow').not.toMatch(/webContents\s*\.send\(/)
    expect(code).toMatch(/sendToAppWindow\(deps\.getWindow, channel, payload\)/)
  })
})

describe('what the app\'s exit paths stop', () => {
  it('stopGitHubSync stops the sync, the notifications poller and the AI usage meter', () => {
    stopGitHubSync()
    expect(h.calls).toEqual(['sync.stop', 'notifications.stop', 'aiUsage.dispose'])
  })

  it('a stop that throws skips none of the others, and nothing throws out', () => {
    h.stopThrows = 'sync.stop'
    expect(() => stopGitHubSync()).not.toThrow()
    expect(h.calls).toEqual(['sync.stop', 'notifications.stop', 'aiUsage.dispose'])
  })

  it('is safe to run twice (the quit teardown, then an exit through hard-exit)', () => {
    stopGitHubSync()
    expect(() => stopGitHubSync()).not.toThrow()
    setGitHubSyncStopper(null)
  })

  it('index.ts keeps no second guard: its emitToWindow is a call to the one guarded send', () => {
    const index = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    const at = index.indexOf('const emitToWindow = (channel: string, payload: unknown) => {')
    expect(at).toBeGreaterThan(-1)
    const body = index.slice(at, index.indexOf('\n    }\n', at))
    expect(body).toMatch(/sendToAppWindow\(getWindow, channel, payload\)/)
    expect(body, 'no guard of its own').not.toMatch(/webContents|isDestroyed|catch/)
    expect(index).toMatch(/^import \{ [^}]*\bsendToAppWindow\b[^}]* \} from '\.\/github\/sync-lifecycle'$/m)
  })

  it('the quit teardown stops it, and so does the hard-exit teardown the update install and SIGTERM run', () => {
    const index = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    const at = index.indexOf('quitTeardown = () => {')
    expect(at).toBeGreaterThan(-1)
    const body = index.slice(at, index.indexOf('\n  }\n', at))
    expect(body).toMatch(/try \{ stopGitHubSync\(\) \} catch/)
    expect(index).toMatch(/^import \{ [^}]*\bstopGitHubSync\b[^}]* \} from '\.\/github\/sync-lifecycle'$/m)
    const hard = readFileSync(resolve(__dirname, '../../../src/main/hard-exit.ts'), 'utf8').replace(/\r\n/g, '\n')
    const fn = hard.slice(hard.indexOf('export function hardExitTeardown'), hard.indexOf('\n}\n', hard.indexOf('export function hardExitTeardown')))
    expect(fn).toMatch(/try \{ stopGitHubSync\(\) \} catch/)
  })
})
