/**
 * aicc_planning#451: a local Claude Code session start whose spawn would make
 * a folder owner-only on the main thread (~/.claude, where it writes its
 * token files, and the canvas plugin's tree) is held by pty:spawn as a
 * prepared spawn while that is done off the main thread
 * (spawn-folders-ahead.ts), and starts only once it is done, so the spawn's
 * writers find their folders done. A close of the tab while it waits starts
 * nothing. A launch over SSH, a terminal-only one, a Codex one, and any launch
 * once nothing is left to do ahead, are not held by this. The launch's own
 * walk of PATH is asked after the folders are done, not before: an answer
 * that was recent when the hold was decided can run out while they are done.
 *
 * Driven through the REAL pty:spawn and pty:kill handlers on a fake ipcMain;
 * spawn-folders-ahead is answered here (its work held on a gate the test
 * opens), pty-manager is faked (a Set of session ids with a PTY, one of
 * spawns it is still preparing, as pty-manager's preparations behave), and so
 * are a Codex launch's account and the launch's walk of PATH, so nothing
 * spawns and no folder's access list is read or changed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  BrowserWindow: class {},
  app: { getVersion: () => '0.0.0-test' },
}))
const live = new Set<string>()
const pending = new Set<string>()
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
  endAgentRunsInFolder: async () => true,
  getKeptCodexConversationSource: () => undefined,
  getKeptCodexConversation: () => undefined,
  holdsCodexLaunchLease: () => false,
  codexLaunchLeaseTaken: () => false,
}))
// The work ahead of the spawn: wanted while `want`, done when the test opens the gate.
const ahead = vi.hoisted(() => ({ want: false, done: Promise.resolve() as Promise<void>, open: () => {}, runs: 0, spawnedBeforeDone: false }))
vi.mock('../../../src/main/spawn-folders-ahead', () => ({
  spawnFoldersWantHardeningAhead: () => ahead.want,
  hardenSpawnFoldersAhead: () => { ahead.runs++; return ahead.done },
}))
// The launch's own walk of PATH: nothing to walk, and when it was asked.
const walk = vi.hoisted(() => ({ asked: [] as string[] }))
vi.mock('../../../src/main/claude-launch-walk', () => ({
  armClaudeLaunchWalk: () => {},
  claudeLaunchWalkPending: () => false,
  awaitClaudeLaunchWalk: async () => { walk.asked.push(ahead.want ? 'while the folders were being done' : 'after the folders were done') },
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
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
    launchRefusal: () => null,
    remoteLaunchRefusal: () => null,
    prepareLaunch: async () => ({ ok: true, lease: { accountId: 'acct-1', release: () => {} }, executable: '/proven/codex', env: {}, sessionsDir: '/realm/sessions', home: '/realm' }),
    snapshot: () => ({ accounts: [] }),
  }),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  startProfileStepsPending: () => false,
  startProfileStepsSettled: () => Promise.resolve(),
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!
const kill = handlers.get('pty:kill')!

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

beforeEach(() => {
  live.clear(); pending.clear()
  spawnPty.mockClear(); beginSpawnPreparation.mockClear()
  ahead.want = false
  ahead.done = Promise.resolve()
  ahead.open = () => {}
  ahead.runs = 0
  ahead.spawnedBeforeDone = false
  walk.asked.length = 0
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

describe('what the folders ahead do not hold', () => {
  // Mutation to prove this can fail: hold every launch (drop localClaudeLaunch or the shellOnly check).
  it('a launch over SSH, a terminal-only one and a Codex one start without waiting for them', async () => {
    holdTheFolders()
    const shapes: Array<Record<string, unknown>> = [
      { cwd: 'C:/w', ssh: { host: 'build-box', port: 22, username: 'dev', remotePath: '~/proj' } },
      { cwd: 'C:/w', shellOnly: true },
      { cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'standard' } },
    ]
    for (const [i, options] of shapes.entries()) {
      const sid = `d${i}d2e3f4a5b6c1d2e3f4a5b6`
      expect(await outcome(spawn({}, sid, options)), JSON.stringify(options)).toBe('started')
      expect(live.has(sid)).toBe(true)
    }
    expect(ahead.runs).toBe(0)
    ahead.open()
  })

  it('with nothing left to do ahead, a local launch starts at once, unheld', async () => {
    expect(await outcome(spawn({}, S, { cwd: 'C:/w' }))).toBe('started')
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(beginSpawnPreparation).not.toHaveBeenCalled()
    expect(ahead.runs).toBe(0)
  })
})
