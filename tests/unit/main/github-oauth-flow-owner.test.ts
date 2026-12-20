/**
 * A GitHub sign-in belongs to the window document that
 * started it (ipc/github-handlers.ts).
 *
 * When that document goes (a reload or a navigation commits in its main
 * frame, an error page takes its place, its renderer crashes, or its
 * webContents is destroyed), its sign-ins are cancelled as the card's Cancel
 * cancels one: the poll answers `cancelled`, and a token GitHub hands over
 * meanwhile is neither checked nor saved. A live window's sign-in is
 * untouched: a navigation its own guard stops, an in-page navigation, a
 * sub-frame's failed load, and another window going leave it running, and it
 * saves when GitHub grants it. The re-authorize flow is tied the same way, and
 * every sign-in of a window that goes is cancelled, not only its first. A
 * webContents that is already destroyed starts none. A poll that throws (the
 * code expired, or was denied) ends its flow and frees its window's listeners.
 *
 * GitHub is a fake that answers like the real loop (oauth-device-flow.ts):
 * the poll checks for a cancel, waits a turn, checks again, then asks GitHub.
 * Every other collaborator is an inert recording fake: nothing reads disk,
 * spawns a process or opens a connection. No token is ever logged.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'

const h = vi.hoisted(() => {
  const calls: string[] = []
  const rec =
    (name: string, impl: (...a: any[]) => unknown = () => undefined) =>
    (...a: unknown[]) => {
      calls.push(name)
      return impl(...a)
    }
  /** A promise the test settles by hand. */
  const gate = <T = void>() => {
    let open!: (v: T) => void
    const p = new Promise<T>((r) => { open = r })
    return { p, open }
  }
  return {
    handlers: new Map<string, (e: unknown, ...args: unknown[]) => unknown>(),
    logs: [] as string[],
    calls,
    rec,
    gate,
    config: { authProfiles: {} } as Record<string, unknown>,
    /** Device codes handed out so far. */
    codes: 0,
    /** Held, the device-code request waits for it. */
    startGate: null as null | { p: Promise<void>; open: () => void },
    /** What GitHub answers each code's next poll: a token once granted. */
    granted: new Map<string, string>(),
    /** Held, GitHub's token answer waits for it (the code is mid-exchange). */
    exchangeGate: null as null | { p: Promise<void>; open: () => void },
    /** Held, the account check of a token waits for it. */
    verifyGate: null as null | { p: Promise<void>; open: () => void },
    /** The codes whose poll throws, as GitHub's own answer does: the error it names. */
    pollFails: new Map<string, string>(),
    /** The tokens the account check was asked about. */
    verified: [] as string[],
    /** The tokens the store was asked to save. */
    saved: [] as string[],
  }
})

vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (e: unknown, ...args: unknown[]) => unknown) => { h.handlers.set(ch, fn) },
    on: () => {},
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
    addProfile = h.rec('profiles.add', async (p: { rawToken: string }) => { h.saved.push(p.rawToken); return 'profile-new' })
    removeProfile = h.rec('profiles.remove', async () => {})
    updateProfile = h.rec('profiles.update', async () => {})
    getToken = h.rec('profiles.getToken', async () => null)
    editConfig = h.rec('profiles.editConfig', async () => h.config)
  },
  pickRendererProfilePatch: h.rec('pickRendererProfilePatch', () => ({})),
}))
vi.mock('../../../src/main/github/auth/gh-cli-delegate', () => ({
  ghAuthStatus: h.rec('ghAuthStatus', async () => []),
  ghAuthToken: h.rec('ghAuthToken', async () => null),
  defaultGhRun: h.rec('defaultGhRun', () => async () => ''),
}))
vi.mock('../../../src/main/github/auth/oauth-device-flow', () => ({
  requestDeviceCode: h.rec('requestDeviceCode', async () => {
    h.codes += 1
    const code = `device-code-${h.codes}`
    if (h.startGate) await h.startGate.p
    return { device_code: code, user_code: `CODE-${h.codes}`, verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 }
  }),
  // As the real loop: a cancel check, a wait, a cancel check, then GitHub's answer.
  pollForAccessToken: h.rec('pollForAccessToken', async (code: string, _i: number, _s: unknown, isCancelled: () => boolean) => {
    for (;;) {
      if (isCancelled()) return { error: 'cancelled' }
      await new Promise((r) => setTimeout(r, 0))
      if (isCancelled()) return { error: 'cancelled' }
      const failure = h.pollFails.get(code)
      if (failure) throw new Error(`OAuth error: ${failure}`)
      const token = h.granted.get(code)
      if (token) {
        if (h.exchangeGate) await h.exchangeGate.p
        return { access_token: token, token_type: 'bearer', scope: 'repo' }
      }
    }
  }),
}))
vi.mock('../../../src/main/github/auth/pat-verifier', () => ({
  verifyToken: h.rec('verifyToken', async (token: string) => {
    h.verified.push(token)
    if (h.verifyGate) await h.verifyGate.p
    return { username: 'octo-user', avatarUrl: '', scopes: ['repo'] }
  }),
  probeRepoAccess: h.rec('probeRepoAccess', async () => true),
}))
vi.mock('../../../src/main/github/auth/capability-mapper', () => ({
  scopesToCapabilities: h.rec('scopesToCapabilities', () => []),
}))
vi.mock('../../../src/main/github/session/repo-detector', () => ({
  detectRepoFromCwd: h.rec('detectRepoFromCwd', async () => null),
  defaultGitRun: h.rec('defaultGitRun', () => async () => ''),
}))
vi.mock('../../../src/main/github/session/local-git-reader', () => ({
  readLocalGitState: h.rec('readLocalGitState', async () => ({})),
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
    registerSession = h.rec('sync.registerSession')
    unregisterSession = h.rec('sync.unregisterSession')
    setFocus = h.rec('sync.setFocus')
    syncNow = h.rec('sync.syncNow', async () => {})
    pause = h.rec('sync.pause')
    resume = h.rec('sync.resume')
  },
}))
vi.mock('../../../src/main/github/session/notifications-poller', () => ({
  NotificationsPoller: class {
    syncTo = h.rec('notifications.syncTo')
    pause = h.rec('notifications.pause')
    resume = h.rec('notifications.resume')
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
    start = h.rec('aiUsage.start')
    refresh = h.rec('aiUsage.refresh', async () => null)
    getLatest = h.rec('aiUsage.getLatest', () => null)
    getStatus = h.rec('aiUsage.getStatus', () => 'ok')
    getLatestCycle = h.rec('aiUsage.getLatestCycle', () => null)
  },
}))

const { registerGitHubHandlers } = await import('../../../src/main/ipc/github-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')

/** The events a sign-in's webContents is watched for. */
const WATCHED = ['destroyed', 'render-process-gone', 'did-navigate', 'did-fail-load'] as const

let nextId = 1
/** A window as main sees it: a webContents (an event emitter with an id and
 *  a main frame) inside a BrowserWindow. */
function makeWindow() {
  const mainFrame = { name: `main-${nextId}` }
  const webContents = Object.assign(new EventEmitter(), { id: nextId++, mainFrame, send: vi.fn(), isDestroyed: () => false })
  return { isDestroyed: () => false, webContents }
}
let current = makeWindow()
const appEvent = (w = current) => ({ sender: w.webContents, senderFrame: w.webContents.mainFrame })

function handler(channel: string) {
  const fn = h.handlers.get(channel)
  if (!fn) throw new Error(`no handler registered for ${channel}`)
  return fn
}
type Flow = { flowId: string } | null
const start = (w = current) => handler(IPC.GITHUB_OAUTH_START)(appEvent(w), 'private') as Promise<Flow>
const poll = (flowId: string, w = current) => handler(IPC.GITHUB_OAUTH_POLL)(appEvent(w), flowId) as Promise<{ ok: boolean; error?: string; profileId?: string }>
const cancel = (flowId: string, w = current) => handler(IPC.GITHUB_OAUTH_CANCEL)(appEvent(w), flowId) as Promise<{ ok: boolean }>
const reauth = (profileId: string, w = current) => handler(IPC.GITHUB_REAUTH_PROFILE)(appEvent(w), profileId) as Promise<{ ok: boolean; flow?: { flowId: string }; error?: string }>
/** Let the fake poll and the handler run their awaits. */
const turns = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)) }
const listeners = (w: ReturnType<typeof makeWindow>) => WATCHED.map((ev) => w.webContents.listenerCount(ev))

/** GitHub grants the sign-in of `flowId`: its next poll gets a token. */
function grant(flowId: string): string {
  const token = `granted-token-for-${flowId}`
  h.granted.set(flowId, token)
  return token
}

beforeEach(async () => {
  h.handlers.clear()
  h.codes = 0
  h.granted.clear()
  h.pollFails.clear()
  h.startGate = null
  h.exchangeGate = null
  h.verifyGate = null
  h.verified.length = 0
  h.saved.length = 0
  h.config = { authProfiles: {} }
  current = makeWindow()
  registerGitHubHandlers({
    resourcesDir: 'C:/fake/resources',
    getWindow: () => current as never,
    loadSessions: async () => [],
    saveSessions: async () => {},
    isRemoteTab: () => false,
  })
  await turns(5)
  h.calls.length = 0
  h.logs.length = 0
})

afterEach(() => {
  // A token is never written to the log, whatever happened to its sign-in.
  for (const line of h.logs) expect(line).not.toContain('granted-token')
})

/** Each way a window's document goes, with the arguments its event carries. */
const DOCUMENT_GONE = [
  ['a reload or navigation commits in its main frame', 'did-navigate', [{}, 'app://reloaded', 200, 'OK']],
  ['its renderer crashes', 'render-process-gone', [{}, { reason: 'crashed', exitCode: 1 }]],
  ['its webContents is destroyed', 'destroyed', []],
  ['an error page takes its main frame', 'did-fail-load', [{}, -105, 'NAME_NOT_RESOLVED', 'app://x', true]],
] as const

describe('a sign-in whose window document goes is cancelled (#504)', () => {
  it.each(DOCUMENT_GONE)('%s: the poll answers cancelled, and a token granted after it saves nothing', async (_what, event, args) => {
    const w = current
    const flow = await start()
    const answer = poll(flow!.flowId)
    await turns()
    w.webContents.emit(event, ...args)
    grant(flow!.flowId)
    expect(await answer).toEqual({ ok: false, error: 'cancelled' })
    await turns()
    expect(h.verified).toEqual([])
    expect(h.saved).toEqual([])
    // The flow is gone: a later poll of it finds nothing.
    expect(await poll(flow!.flowId)).toEqual({ ok: false, error: 'not-found' })
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })

  it('a window that goes before its sign-in is polled leaves nothing to poll', async () => {
    const w = current
    const flow = await start()
    w.webContents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 })
    grant(flow!.flowId)
    expect(await poll(flow!.flowId)).toEqual({ ok: false, error: 'not-found' })
    expect(h.saved).toEqual([])
  })

  it('a window that goes while GitHub answers the start leaves no sign-in behind', async () => {
    const w = current
    h.startGate = h.gate()
    const started = start()
    await turns()
    w.webContents.emit('destroyed')
    h.startGate.open()
    expect(await started).toBeNull()
    grant('device-code-1')
    expect(await poll('device-code-1')).toEqual({ ok: false, error: 'not-found' })
    expect(h.saved).toEqual([])
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })

  it('a token mid-exchange when the window reloads is neither checked nor saved', async () => {
    const w = current
    const flow = await start()
    h.exchangeGate = h.gate()
    grant(flow!.flowId)
    const answer = poll(flow!.flowId)
    await turns()
    w.webContents.emit('did-navigate', {}, 'app://reloaded', 200, 'OK')
    h.exchangeGate.open()
    expect(await answer).toEqual({ ok: false, error: 'cancelled' })
    expect(h.verified).toEqual([])
    expect(h.saved).toEqual([])
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })

  it('a token being checked when the window is destroyed is not saved', async () => {
    const w = current
    const flow = await start()
    h.verifyGate = h.gate()
    const token = grant(flow!.flowId)
    const answer = poll(flow!.flowId)
    await turns()
    expect(h.verified).toEqual([token])
    w.webContents.emit('destroyed')
    h.verifyGate.open()
    expect(await answer).toEqual({ ok: false, error: 'cancelled' })
    expect(h.saved).toEqual([])
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })

  it('the card\'s Cancel still reaches a token being checked: it is not saved', async () => {
    const flow = await start()
    h.verifyGate = h.gate()
    grant(flow!.flowId)
    const answer = poll(flow!.flowId)
    await turns()
    expect(await cancel(flow!.flowId)).toEqual({ ok: true })
    h.verifyGate.open()
    expect(await answer).toEqual({ ok: false, error: 'cancelled' })
    expect(h.saved).toEqual([])
    expect(listeners(current)).toEqual([0, 0, 0, 0])
  })

  it('a re-authorize sign-in is tied to its window the same way', async () => {
    // The handlers keep the config they read at start: the profile is added to it.
    ;(h.config.authProfiles as Record<string, unknown>).p1 = {
      id: 'p1', kind: 'oauth', label: 'octo-user', username: 'octo-user', scopes: ['repo'], capabilities: [], createdAt: 0, lastVerifiedAt: 0, expiryObservable: false,
    }
    const w = current
    const r = await reauth('p1')
    expect(r.ok).toBe(true)
    const flowId = r.flow!.flowId
    const answer = poll(flowId)
    await turns()
    w.webContents.emit('did-navigate', {}, 'app://reloaded', 200, 'OK')
    grant(flowId)
    expect(await answer).toEqual({ ok: false, error: 'cancelled' })
    expect(h.saved).toEqual([])
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })

  it('a webContents whose events cannot be heard starts no sign-in', async () => {
    const w = current
    w.webContents.on = (() => { throw new Error('gone') }) as never
    expect(await start()).toBeNull()
    expect(h.calls).not.toContain('requestDeviceCode')
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })

  it('a webContents that is already destroyed starts no sign-in, and none is watched', async () => {
    ;(h.config.authProfiles as Record<string, unknown>).p1 = {
      id: 'p1', kind: 'oauth', label: 'octo-user', username: 'octo-user', scopes: ['repo'], capabilities: [], createdAt: 0, lastVerifiedAt: 0, expiryObservable: false,
    }
    const w = current
    // The window itself is still there (the sender check passes); its webContents is not.
    w.webContents.isDestroyed = () => true
    expect(await start()).toBeNull()
    expect(await reauth('p1')).toEqual({ ok: false, error: 'cancelled' })
    expect(h.calls).not.toContain('requestDeviceCode')
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })

  it.each(DOCUMENT_GONE)('%s: every sign-in of the window is cancelled, not only the first', async (_what, event, args) => {
    const w = current
    const first = await start()
    const second = await start()
    const answers = [poll(first!.flowId), poll(second!.flowId)]
    await turns()
    w.webContents.emit(event, ...args)
    grant(first!.flowId)
    grant(second!.flowId)
    expect(await Promise.all(answers)).toEqual([{ ok: false, error: 'cancelled' }, { ok: false, error: 'cancelled' }])
    await turns()
    expect(h.verified).toEqual([])
    expect(h.saved).toEqual([])
    expect(await poll(first!.flowId)).toEqual({ ok: false, error: 'not-found' })
    expect(await poll(second!.flowId)).toEqual({ ok: false, error: 'not-found' })
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })

  it('a sign-in and a re-authorize of one window are both cancelled when it goes', async () => {
    ;(h.config.authProfiles as Record<string, unknown>).p1 = {
      id: 'p1', kind: 'oauth', label: 'octo-user', username: 'octo-user', scopes: ['repo'], capabilities: [], createdAt: 0, lastVerifiedAt: 0, expiryObservable: false,
    }
    const w = current
    const signIn = await start()
    const again = await reauth('p1')
    const answers = [poll(signIn!.flowId), poll(again.flow!.flowId)]
    await turns()
    w.webContents.emit('destroyed')
    grant(signIn!.flowId)
    grant(again.flow!.flowId)
    expect(await Promise.all(answers)).toEqual([{ ok: false, error: 'cancelled' }, { ok: false, error: 'cancelled' }])
    await turns()
    expect(h.saved).toEqual([])
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })
})

describe('a poll that throws ends its flow (#504)', () => {
  it('an expired or denied code leaves no flow to poll again and no listener on its window', async () => {
    const w = current
    const flow = await start()
    expect(listeners(w)).toEqual([1, 1, 1, 1])
    h.pollFails.set(flow!.flowId, 'expired_token')
    expect(await poll(flow!.flowId)).toEqual({ ok: false, error: 'Error: OAuth error: expired_token' })
    expect(h.saved).toEqual([])
    expect(listeners(w)).toEqual([0, 0, 0, 0])
    expect(await poll(flow!.flowId)).toEqual({ ok: false, error: 'not-found' })
  })

  it("one sign-in of a window failing leaves the window's other sign-in, and its listeners, running", async () => {
    const w = current
    const failing = await start()
    const other = await start()
    h.pollFails.set(failing!.flowId, 'access_denied')
    expect(await poll(failing!.flowId)).toEqual({ ok: false, error: 'Error: OAuth error: access_denied' })
    expect(listeners(w)).toEqual([1, 1, 1, 1])
    const answer = poll(other!.flowId)
    await turns()
    const token = grant(other!.flowId)
    expect(await answer).toEqual({ ok: true, profileId: 'profile-new' })
    expect(h.saved).toEqual([token])
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })
})

describe('a live window\'s sign-in is untouched (#504)', () => {
  it('a stopped navigation, an in-page one, a sub-frame\'s failed load and another window going leave it running, and it saves', async () => {
    const w = current
    const flow = await start()
    const answer = poll(flow!.flowId)
    await turns()
    // The window's will-navigate guard stops every navigation its page starts;
    // did-start-navigation fires before it does.
    w.webContents.emit('did-start-navigation', { url: 'https://example.invalid/', isMainFrame: true, isSameDocument: false })
    w.webContents.emit('did-navigate-in-page', {}, 'app://x#settings', true)
    w.webContents.emit('did-fail-load', {}, -3, 'ABORTED', 'https://example.invalid/frame', false)
    // A window made again later (as macOS does when the app is re-opened)
    // starts its own sign-in, and goes: only its own is cancelled.
    const other = makeWindow()
    current = other
    const otherFlow = await start(other)
    other.webContents.emit('destroyed')
    expect(await poll(otherFlow!.flowId, other)).toEqual({ ok: false, error: 'not-found' })
    current = w
    await turns()
    const token = grant(flow!.flowId)
    expect(await answer).toEqual({ ok: true, profileId: 'profile-new' })
    expect(h.saved).toEqual([token])
    // Its listeners go with its last sign-in.
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })

  it('two sign-ins of one window share one set of listeners, kept until both are over', async () => {
    const w = current
    const first = await start()
    const second = await start()
    expect(listeners(w)).toEqual([1, 1, 1, 1])
    expect(await cancel(first!.flowId)).toEqual({ ok: true })
    expect(listeners(w)).toEqual([1, 1, 1, 1])
    const answer = poll(second!.flowId)
    await turns()
    const token = grant(second!.flowId)
    expect(await answer).toEqual({ ok: true, profileId: 'profile-new' })
    expect(h.saved).toEqual([token])
    expect(listeners(w)).toEqual([0, 0, 0, 0])
  })
})
