/**
 * A local Claude Code session start whose spawn would make
 * a folder owner-only on the main thread (~/.claude, where it writes its
 * token files, and the canvas plugin's tree) is held by pty:spawn as a
 * prepared spawn while that is done off the main thread
 * (spawn-folders-ahead.ts), and starts only once it is done, so the spawn's
 * writers find their folders done. A close of the tab while it waits starts
 * nothing. A launch over SSH, a terminal-only one, a Codex one, a sign-in tab
 * (a Claude Code launch that writes none of those files), and any launch once
 * nothing is left to do ahead, are not held by this. A session start held for
 * another wait (the start's profile steps, the start's look for Claude Code)
 * asks again once that wait is over, and waits for the folders if they are
 * wanted by then. The launch's own walk of PATH is asked after the
 * folders are done, not before: an answer that was recent when the hold was
 * decided can run out while they are done.
 *
 * Driven through the REAL pty:spawn and pty:kill handlers on a fake ipcMain;
 * spawn-folders-ahead is answered here (its work held on a gate the test
 * opens), pty-manager is faked (a Set of session ids with a PTY, one of
 * spawns it is still preparing, as pty-manager's preparations behave), and so
 * are a Codex launch's account, the start's profile steps, the start's look
 * for Claude Code and the launch's walk of PATH, so nothing spawns and no
 * folder's access list is read or changed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
// The Ask Conductor mod's look-ahead and folder build write under the resources
// folder; this file mocks that folder to a bare path, which on Windows is the
// drive root (C:\res, F:\res). Answered at once here, so nothing is written.
vi.mock('../../../src/main/ask-conductor/ask-mod', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ask-conductor/ask-mod')>()),
  askModAhead: vi.fn(async () => null),
  askModForLaunch: vi.fn(() => null),
}))

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  BrowserWindow: class {},
  app: { getVersion: () => '0.0.0-test' },
}))
const live = new Set<string>()
const pending = new Set<string>()
// The provider's on/off, asked again after a held launch's waits: switched off
// from `off` on, and, with `flipInAsk`, from the end of the help folder's runs.
const gate = vi.hoisted(() => ({ off: false, flipInAsk: false }))
const spawnPty = vi.fn((_win: unknown, sid: string, _o: unknown) => { live.add(sid) })
const beginSpawnPreparation = vi.fn((win: unknown, sid: string) => {
  pending.add(sid)
  return { get current() { return pending.has(sid) }, spawn: (o: unknown) => { pending.delete(sid); spawnPty(win, sid, o) }, abandon: () => { pending.delete(sid) } }
})
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: (w: unknown, s: string, o: unknown) => spawnPty(w, s, o),
  writePty: vi.fn(), resizePty: vi.fn(),
  killPty: (id: string) => { live.delete(id); pending.delete(id) },
  getSshFlow: () => undefined, endSshRemote: vi.fn(),
  beginSpawnPreparation: (w: unknown, s: string) => beginSpawnPreparation(w, s),
  isSessionWritable: (id: string) => live.has(id),
  isSessionLiveOrStarting: (id: string) => live.has(id) || pending.has(id),
  endAgentRunsInFolder: async () => { if (gate.flipInAsk) gate.off = true; return true },
  getKeptCodexConversationSource: () => undefined,
  getKeptCodexConversation: () => undefined,
  holdsCodexLaunchLease: () => false,
  codexLaunchLeaseTaken: () => false,
}))
// The work ahead of the spawn: wanted while `want`, done when the test opens the gate.
const ahead = vi.hoisted(() => ({ want: false, done: Promise.resolve() as Promise<void>, open: () => {}, runs: 0, spawnedBeforeDone: false }))
// Review round 2: the start's token files, set aside now while
// `reserved` (every ask recorded), and whether its batch failed (`without`).
const tokens = vi.hoisted(() => ({ reserved: true, without: false, asked: [] as Array<{ sessionId: string; tokenFiles: number }>, given: [] as unknown[], gaveBack: [] as string[] }))
// A session an update kept for a tab: its start takes it over.
const keptTabs = vi.hoisted(() => new Set<string>())
vi.mock('../../../src/main/sessions/kept-launches', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/sessions/kept-launches')>()),
  keptForItsTab: (id: string) => keptTabs.has(id),
}))
// The bound itself is the real module's (SPAWN_FOLDERS_WAIT_MS); the gate here
// has none, and answers, as the real one does, that the work ended in time.
vi.mock('../../../src/main/spawn-folders-ahead', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/spawn-folders-ahead')>()),
  spawnFoldersWantHardeningAhead: () => ahead.want,
  hardenSpawnFoldersAhead: (_ms: number, start?: unknown) => { ahead.runs++; tokens.given.push(start); return ahead.done.then(() => true) },
  reserveStartTokenFilesNow: (start: { sessionId: string; tokenFiles: number }) => { tokens.asked.push(start); return tokens.reserved },
  startWithoutTokenFiles: () => tokens.without,
  giveBackStartTokenFiles: (sessionId: string) => { tokens.gaveBack.push(sessionId) },
}))
// The launch's own walk of PATH: one to wait for while `pending`, and when it was asked.
const walk = vi.hoisted(() => ({ asked: [] as string[], pending: false }))
vi.mock('../../../src/main/providers/claude/launch-walk', () => ({
  armClaudeLaunchWalk: () => {},
  claudeLaunchWalkPending: () => walk.pending,
  awaitClaudeLaunchWalk: async () => { walk.asked.push(ahead.want ? 'while the folders were being done' : 'after the folders were done') },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn(async () => ({ ok: true })) }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: vi.fn(() => '/res/help'), helpWorkspaceDir: (dir: string) => `${dir}/help` }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res' }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => null,
}))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({
    launchRefusal: () => (gate.off ? { code: 'provider-off', providerId: 'claude', message: 'off' } : null),
    remoteLaunchRefusal: () => null,
    prepareLaunch: async () => ({ ok: true, lease: { accountId: 'acct-1', release: () => {} }, executable: '/proven/codex', env: {}, sessionsDir: '/realm/sessions', home: '/realm' }),
    snapshot: () => ({ accounts: [] }),
  }),
}))
// The start's profile steps: still to run while `pending`, done when the test opens their gate.
const steps = vi.hoisted(() => ({ pending: false, settled: Promise.resolve() as Promise<void>, open: () => {} }))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  startProfileStepsPending: () => steps.pending,
  startProfileStepsSettled: () => steps.settled,
}))
// The start's look for Claude Code (providers/claude/start-lookup.ts): pending while
// `pending`, answered when the test opens its gate.
const lookup = vi.hoisted(() => ({ pending: false, settled: Promise.resolve() as Promise<void>, open: () => {} }))
vi.mock('../../../src/main/providers/claude/start-lookup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers/claude/start-lookup')>()),
  claudeStartLookupPending: () => lookup.pending,
  awaitClaudeStartLookup: () => lookup.settled,
}))

const { beforeLocalNetwork, forgetMacNoticesForTest } = await import('../../../src/main/mac-permission')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!
const kill = handlers.get('pty:kill')!
// Claude Code says its accounts sign in in a tab on this computer
// (SessionProvider.localSignInTab, asked by local-sign-in-tab.ts): the one
// thing asked of it here, so the real rule makes the sign-in tab below a
// Claude Code launch, as it is in the app.
// Its start waits are the real package's too (tests/helpers/claude-start-members.ts).
;(await import('../../helpers/claude-start-members')).registerClaudeStartMembers({ localSignInTab: true })
// pty:spawn asks the session's own package what its start takes: the app's packages, registered.
await (await import('../../helpers/app-packages')).registerAppPackages()

const S = 'c1d2e3f4a5b6c1d2e3f4a5b6'
const outcome = async (p: unknown): Promise<string> => {
  try {
    const r = await p as { refused?: { code?: string }; started?: boolean } | undefined
    return r?.refused?.code ?? (r?.started === false ? 'not-started' : 'started')
  } catch (e) {
    return `threw: ${(e as Error).message}`
  }
}
const settleAllButTheGate = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)) }
/** Folders to do ahead, done only when the test opens the gate. */
function holdTheFolders(): void {
  ahead.want = true
  ahead.done = new Promise<void>((resolve) => {
    ahead.open = () => { ahead.want = false; ahead.spawnedBeforeDone = spawnPty.mock.calls.length > 0; resolve() }
  })
}
/** The start's profile steps still to run, done only when the test opens their gate. */
function holdTheStartSteps(): void {
  steps.pending = true
  steps.settled = new Promise<void>((resolve) => {
    steps.open = () => { steps.pending = false; resolve() }
  })
}
/** The start's look for Claude Code still running, answered only when the test opens its gate. */
function holdTheLookup(): void {
  lookup.pending = true
  lookup.settled = new Promise<void>((resolve) => {
    lookup.open = () => { lookup.pending = false; resolve() }
  })
}
/** A sign-in tab on this computer (useAddAccount, useReauthAccount), as
 *  sign-in-tab-held-counts-as-claude.test.ts builds it: terminal-only, yet a
 *  Claude Code launch. */
const SIGN_IN_TAB = { cwd: 'C:/w', shellOnly: true, provider: 'claude', localAccountSignIn: true, profileId: 'p1' }

beforeEach(() => {
  live.clear(); pending.clear()
  spawnPty.mockClear(); beginSpawnPreparation.mockClear()
  ahead.want = false
  ahead.done = Promise.resolve()
  ahead.open = () => {}
  ahead.runs = 0
  ahead.spawnedBeforeDone = false
  tokens.reserved = true
  tokens.without = false
  tokens.asked.length = 0
  tokens.given.length = 0
  tokens.gaveBack.length = 0
  gate.off = false
  gate.flipInAsk = false
  keptTabs.clear()
  walk.asked.length = 0
  walk.pending = false
  steps.pending = false
  steps.settled = Promise.resolve()
  steps.open = () => {}
  lookup.pending = false
  lookup.settled = Promise.resolve()
  lookup.open = () => {}
})

describe('a local Claude Code start with its folders still to make owner-only', () => {
  // Mutation to prove this can fail: decide holdForSpawnFolders false (or drop the wait).
  it('is held as a prepared spawn and its spawn runs only once the folders are done', async () => {
    holdTheFolders()
    const started = outcome(spawn({}, S, { cwd: 'C:/w' }))
    await settleAllButTheGate()
    expect(spawnPty, 'no spawn (no token file written) while the folders are being done').not.toHaveBeenCalled()
    expect(beginSpawnPreparation).toHaveBeenCalledTimes(1)
    expect(ahead.runs).toBe(1)
    expect(pending.has(S)).toBe(true)
    ahead.open()
    expect(await started).toBe('started')
    expect(ahead.spawnedBeforeDone).toBe(false)
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(live.has(S)).toBe(true)
  })

  // Mutation to prove this can fail: await the folders after the walk of PATH, not before it.
  it('the launch\'s own walk of PATH is asked once the folders are done, so an answer that ran out meanwhile is asked again', async () => {
    holdTheFolders()
    const started = outcome(spawn({}, S, { cwd: 'C:/w' }))
    await settleAllButTheGate()
    expect(walk.asked, 'not asked while the folders are being done').toEqual([])
    ahead.open()
    expect(await started).toBe('started')
    expect(walk.asked).toEqual(['after the folders were done'])
  })

  it('an Ask Conductor start on Claude Code is held the same way', async () => {
    holdTheFolders()
    const started = outcome(spawn({}, S, { cwd: 'C:/w', isAsk: true }))
    await settleAllButTheGate()
    expect(spawnPty).not.toHaveBeenCalled()
    expect(ahead.runs).toBe(1)
    ahead.open()
    expect(await started).toBe('started')
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  // Mutation to prove this can fail: wait only when the hold was decided for
  // the folders (`if (holdForSpawnFolders) await hardenSpawnFoldersAhead()`).
  it('held for another wait with nothing to do ahead when the hold was decided, it asks again once that wait is over, and waits for the folders wanted by then', async () => {
    // Held for the start's profile steps alone: the folders were all done then.
    holdTheStartSteps()
    const started = outcome(spawn({}, S, { cwd: 'C:/w' }))
    await settleAllButTheGate()
    expect(beginSpawnPreparation).toHaveBeenCalledTimes(1)
    expect(ahead.runs, 'not asked while the profile steps run').toBe(0)
    // Meanwhile the folders came to want doing again (a folder's ten minutes
    // as proven ran out, or another start began the plugin's rebuild).
    holdTheFolders()
    steps.open()
    await settleAllButTheGate()
    expect(ahead.runs, 'asked once the profile steps were done').toBe(1)
    expect(spawnPty, 'no spawn (no token file written) while the folders are being done').not.toHaveBeenCalled()
    ahead.open()
    expect(await started).toBe('started')
    expect(ahead.spawnedBeforeDone).toBe(false)
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  // Mutation to prove this can fail: ask for the folders before the wait for
  // the start's look for Claude Code (one line up).
  it('held for the start\'s look for Claude Code with nothing to do ahead when the hold was decided, it asks for the folders only once that look has answered, and waits for the folders wanted by then', async () => {
    holdTheLookup()
    const started = outcome(spawn({}, S, { cwd: 'C:/w' }))
    await settleAllButTheGate()
    expect(beginSpawnPreparation, 'held, for the look').toHaveBeenCalledTimes(1)
    expect(ahead.runs, 'not asked while the look runs').toBe(0)
    // Meanwhile the folders came to want doing again.
    holdTheFolders()
    lookup.open()
    await settleAllButTheGate()
    expect(ahead.runs, 'asked once the look had answered').toBe(1)
    expect(spawnPty, 'no spawn (no token file written) while the folders are being done').not.toHaveBeenCalled()
    ahead.open()
    expect(await started).toBe('started')
    expect(ahead.spawnedBeforeDone).toBe(false)
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  // Mutation to prove this can fail: wait without holding the launch as a prepared spawn.
  it('a close of the tab while it waits starts nothing', async () => {
    holdTheFolders()
    const started = outcome(spawn({}, S, { cwd: 'C:/w' }))
    await settleAllButTheGate()
    kill({}, S)
    ahead.open()
    expect(await started).toBe('not-started')
    expect(spawnPty).not.toHaveBeenCalled()
    expect(live.has(S)).toBe(false)
  })
})

describe('a local Claude Code start\'s token files', () => {
  /** Its token files not to hand: set aside only once the test opens the gate. */
  function holdTheTokens(): void {
    tokens.reserved = false
    ahead.done = new Promise<void>((resolve) => {
      ahead.open = () => { tokens.reserved = true; ahead.spawnedBeforeDone = spawnPty.mock.calls.length > 0; resolve() }
    })
  }

  // Mutation to prove this can fail: decide the hold on the folders alone
  // (no `|| !reserveStartTokenFilesNow(...)`): the start would spawn with its
  // files still to set aside.
  it('a start whose token files are not to hand is held for them, the hold given its start (seven files), and spawns only once they are set aside', async () => {
    holdTheTokens()
    const started = outcome(spawn({}, S, { cwd: 'C:/w' }))
    await settleAllButTheGate()
    expect(tokens.asked[0]).toEqual({ sessionId: S, tokenFiles: 7 })
    expect(spawnPty, 'no spawn while its files are being made').not.toHaveBeenCalled()
    expect(beginSpawnPreparation).toHaveBeenCalledTimes(1)
    expect(tokens.given).toEqual([{ sessionId: S, tokenFiles: 7 }])
    ahead.open()
    expect(await started).toBe('started')
    expect(ahead.spawnedBeforeDone).toBe(false)
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  // Mutation to prove this can fail: not asked again before the spawn (the
  // pre-spawn check on the folders alone).
  it('held for another wait with its files set aside, and short of them by then, it waits for them again before its spawn', async () => {
    holdTheStartSteps()
    const started = outcome(spawn({}, S, { cwd: 'C:/w' }))
    await settleAllButTheGate()
    expect(ahead.runs, 'not held for its files: they were to hand').toBe(0)
    holdTheTokens()
    steps.open()
    await settleAllButTheGate()
    expect(tokens.given, 'asked again, for a whole start').toEqual([{ sessionId: S, tokenFiles: 7 }])
    expect(spawnPty).not.toHaveBeenCalled()
    ahead.open()
    expect(await started).toBe('started')
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  // Mutations to prove this can fail: no `withoutAppTools` on the answer
  // (claim.withoutAppTools never set, or withWithoutAppTools dropping it).
  it('a start whose batch failed goes on, and its answer says it started without the app tools; one that had its files says nothing', async () => {
    holdTheTokens()
    const pendingStart = spawn({}, S, { cwd: 'C:/w' }) as Promise<unknown>
    await settleAllButTheGate()
    tokens.without = true
    ahead.open()
    expect(await pendingStart).toEqual({ started: true, withoutAppTools: true })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    tokens.without = false
    const other = 'e1d2e3f4a5b6c1d2e3f4a5b6'
    expect(await (spawn({}, other, { cwd: 'C:/w' }) as Promise<unknown>), 'nothing to say').not.toEqual(expect.objectContaining({ withoutAppTools: true }))
  })

  // Review round 3 (MINOR 1): the take-over can be refused (another account,
  // the helper updating), and the start then goes on as a fresh launch, which
  // writes seven token files at most. Mutation to prove this can fail: a
  // take-over's one file asked for a tab whose session the update kept.
  it('a tab whose session the update kept for it asks for a whole start\'s files too: its take-over can be refused, and the start then goes on as a fresh launch', async () => {
    keptTabs.add(S)
    expect(await outcome(spawn({}, S, { cwd: 'C:/w' }))).toBe('started')
    expect(tokens.asked[0]).toEqual({ sessionId: S, tokenFiles: 7 })
  })

  // Review round 3 (NIT 4): a start refused after its set was set aside
  // (its provider switched off while it was held) starts nothing, and gives
  // the set back to the store at once, not at the blanks' ten minutes.
  // Mutation to prove this can fail: no give-back at that refusal.
  it('a start whose provider was switched off while it was held starts nothing and gives its set back', async () => {
    holdTheTokens()
    const started = outcome(spawn({}, S, { cwd: 'C:/w' }))
    await settleAllButTheGate()
    expect(tokens.asked[0]).toEqual({ sessionId: S, tokenFiles: 7 })
    gate.off = true
    ahead.open()
    expect(await started).toBe('provider-off')
    expect(spawnPty).not.toHaveBeenCalled()
    expect(tokens.gaveBack).toEqual([S])
  })

  // Mutation to prove this can fail: no give-back at the refusal after the
  // help folder's runs ended (Ask Conductor's wait, the last of the waits).
  it('an Ask Conductor start whose provider was switched off during the help folder\'s wait starts nothing and gives its set back', async () => {
    holdTheTokens()
    gate.flipInAsk = true
    const started = outcome(spawn({}, S, { cwd: 'C:/w', isAsk: true }))
    await settleAllButTheGate()
    ahead.open()
    expect(await started).toBe('provider-off')
    expect(spawnPty).not.toHaveBeenCalled()
    expect(tokens.gaveBack).toEqual([S])
  })

  // A start closed while it was held, or superseded by a newer start of the
  // same tab, shares its set with that newer start (the set is by session
  // id): it gives nothing back. Mutation to prove this can fail: a give-back
  // at the closed-or-superseded answer.
  it('a start closed while it was held gives nothing back: a newer start of the tab shares its set', async () => {
    holdTheTokens()
    const started = outcome(spawn({}, S, { cwd: 'C:/w' }))
    await settleAllButTheGate()
    kill({}, S)
    ahead.open()
    expect(await started).toBe('not-started')
    expect(tokens.gaveBack).toEqual([])
  })

  it('withWithoutAppTools: only an answer that started something carries it', async () => {
    const { withWithoutAppTools } = await import('../../../src/main/ipc/pty-handlers')
    expect(withWithoutAppTools(undefined, true)).toEqual({ started: true, withoutAppTools: true })
    expect(withWithoutAppTools({ started: true, extraArgsLeftOut: 'x' }, true)).toEqual({ started: true, extraArgsLeftOut: 'x', withoutAppTools: true })
    expect(withWithoutAppTools({ started: false }, true)).toEqual({ started: false })
    expect(withWithoutAppTools({ started: true }, false)).toEqual({ started: true })
  })
})

describe('what the folders ahead do not hold', () => {
  // Mutations to prove this can fail: hold every launch (drop startProvider?.writesTokenFiles);
  // drop the shellOnly check (the sign-in tab is the one launch it decides:
  // the plain terminal tab names no provider, so it is no Claude Code launch).
  it('a launch over SSH, a terminal-only one, a Codex one and a sign-in tab start without waiting for them', async () => {
    // On a Mac, a start over SSH to a machine on the local network waits for a notice, once a run: said already here.
    await beforeLocalNetwork('build-box', null)
    holdTheFolders()
    // Each shape, and whether it is held at all: a Codex launch is, for its
    // account, never for the folders.
    const shapes: Array<[Record<string, unknown>, boolean]> = [
      [{ cwd: 'C:/w', ssh: { host: 'build-box', port: 22, username: 'dev', remotePath: '~/proj' } }, false],
      [{ cwd: 'C:/w', shellOnly: true }, false],
      [{ cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'standard' } }, true],
      [SIGN_IN_TAB, false],
    ]
    try {
      for (const [i, [options, heldForItsAccount]] of shapes.entries()) {
        const sid = `d${i}d2e3f4a5b6c1d2e3f4a5b6`
        const started = outcome(spawn({}, sid, options))
        await settleAllButTheGate()
        expect(live.has(sid), `${JSON.stringify(options)}: started while the folders are being done`).toBe(true)
        expect(ahead.runs, JSON.stringify(options)).toBe(0)
        expect(tokens.asked.filter((t) => t.sessionId === sid), `${JSON.stringify(options)}: no token files asked for`).toEqual([])
        expect(beginSpawnPreparation.mock.calls.some(([, s]) => s === sid), `${JSON.stringify(options)}: held`).toBe(heldForItsAccount)
        expect(await started, JSON.stringify(options)).toBe('started')
      }
    } finally {
      ahead.open()
    }
  })

  // Mutation to prove this can fail: decide it by the assistant's name (`launchProvider === 'claude'`).
  it('an assistant that does not say its start writes those files is not held for them', async () => {
    const { registerClaudeStartMembers } = await import('../../helpers/claude-start-members')
    registerClaudeStartMembers({ localSignInTab: true, writesTokenFiles: undefined })
    holdTheFolders()
    try {
      expect(await outcome(spawn({}, S, { cwd: 'C:/w' }))).toBe('started')
      expect([ahead.runs, tokens.asked.length]).toEqual([0, 0])
    } finally {
      ahead.open()
      registerClaudeStartMembers({ localSignInTab: true })
    }
  })

  it('the first start over SSH to a local machine on a Mac waits for the notice and for nothing else', async () => {
    const real = process.platform
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    forgetMacNoticesForTest()
    try {
      holdTheFolders()
      const options = { cwd: 'C:/w', ssh: { host: 'build-box', port: 22, username: 'dev', remotePath: '~/proj' } }
      expect(await outcome(spawn({}, S, options))).toBe('started')
      expect(beginSpawnPreparation).toHaveBeenCalledTimes(1)
      expect([ahead.runs, tokens.asked.length]).toEqual([0, 0])
      expect(await outcome(spawn({}, 'd1d2e3f4a5b6c1d2e3f4a5b6', options))).toBe('started')
      expect(beginSpawnPreparation, 'the notice is said: the next start is not held').toHaveBeenCalledTimes(1)
    } finally {
      ahead.open()
      Object.defineProperty(process, 'platform', { value: real, configurable: true })
    }
  })

  // Mutation to prove this can fail: wait at the folders' wait for every held
  // Claude Code launch (`if (preparation && startProvider?.writesTokenFiles === true)`).
  it('a sign-in tab held for another wait does not wait for them when that wait is over', async () => {
    holdTheFolders()
    // Held for the launch's walk of PATH (a sign-in tab waits for it as a
    // Claude tab does), with the folders wanted all the while.
    walk.pending = true
    try {
      const started = outcome(spawn({}, S, SIGN_IN_TAB))
      await settleAllButTheGate()
      expect(beginSpawnPreparation, 'held, for the walk').toHaveBeenCalledTimes(1)
      expect(ahead.runs, 'the folders are not asked for').toBe(0)
      expect(live.has(S), 'started while the folders are being done').toBe(true)
      expect(await started).toBe('started')
    } finally {
      ahead.open()
    }
  })

  it('with nothing left to do ahead, a local launch starts at once, unheld', async () => {
    expect(await outcome(spawn({}, S, { cwd: 'C:/w' }))).toBe('started')
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(beginSpawnPreparation).not.toHaveBeenCalled()
    expect(ahead.runs).toBe(0)
  })
})
